import {
  aboveStreets,
  FIXED_UNITS_PER_PIXEL as pixel,
  movementPositionAllowed,
  playerHitboxBounds,
  PLAYER_HITBOX_FOOT_OFFSET as foot,
  SIM_STEPS_PER_AUTHORITY_TICK,
  stairPacedPosition,
  TILE_SIZE_FIXED as tile,
  runtimeTraversalPolicy,
  standsUp,
  stepped,
  traversalSolidGeometry,
  type CollisionMap,
  type ContentRegistry,
} from '@orchard/sim';

/** `deck`: on a deck above open ground. */
export type Point = { x: number; y: number; deck?: boolean };
export type Site = Point & { spaceId: number };
export function site(spaceId: number, x: number, y: number): Site {
  return { spaceId, x: (x + 0.5) * tile, y: (y + 0.5) * tile + foot };
}
export const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
export const present = (a: Site, b: Site) => a.spaceId === b.spaceId && same(a, b);

/**
 * What a resident may walk on, by the same rule as a player on foot (`movementPlanes`): what is solid only for boats counts only once the abilities of
 * the traversal policy decide. A dock is solid in the water below it. Residents took it for a wall, so nobody reached the ferry (BUG-205).
 */
export const residentGround = (registry: ContentRegistry, ground: CollisionMap, water: () => CollisionMap): CollisionMap =>
  runtimeTraversalPolicy(registry)?.mode === 'active' ? traversalSolidGeometry(ground, water()) : ground;

// Use identical substeps when planning and walking. Revalidate the next step
// against this tick's dynamic geometry even when following a saved itinerary.
// `reach` in fixed units: whole pixels, and what is left over in a last shorter one.
export function advance(map: CollisionMap, from: Point, to: Point, steps = SIM_STEPS_PER_AUTHORITY_TICK, reach = steps * pixel) {
  // A walk follows monotone axes. Cull once for the entire tick, including
  // the starting overlap, before checking each pixel against live geometry.
  if (map.obstacles && map.obstacles.length > 16) {
    const { left, top } = playerHitboxBounds({
      x: Math.max(from.x - reach, Math.min(from.x, to.x)),
      y: Math.max(from.y - reach, Math.min(from.y, to.y)),
    });
    const { right, bottom } = playerHitboxBounds({
      x: Math.min(from.x + reach, Math.max(from.x, to.x)),
      y: Math.min(from.y + reach, Math.max(from.y, to.y)),
    });
    map = {
      ...map,
      obstacles: map.obstacles.filter(
        (o) => o.right >= left && o.left <= right && o.bottom >= top && o.top <= bottom,
      ),
    };
  }
  let p = from;
  for (let left = reach; left > 0 && !same(p, to); left -= pixel) {
    const most = Math.min(pixel, left);
    const clamp = (d: number) => Math.max(-most, Math.min(most, d));
    const next = { x: p.x + clamp(to.x - p.x), y: p.y + (p.x === to.x ? clamp(to.y - p.y) : 0) };
    if (!movementPositionAllowed(p, next, map)) return null;
    p = stepped<Point>(p, next, map);
  }
  return map.decks === undefined && from.deck !== true ? { x: p.x, y: p.y } : { x: p.x, y: p.y, deck: p.deck === true };
}

// Each search sees one collision snapshot. Lazily narrow the obstacle list
// for nearby edges, never retaining geometry (or reachability) between calls.
function edgeMaps(map: CollisionMap) {
  const maps = new Map<string, CollisionMap>();
  const span = 4 * tile;
  return (to: Point) => {
    if (!map.obstacles?.length) return map;
    const x = Math.floor(to.x / span) * span;
    const y = Math.floor(to.y / span) * span;
    const key = x + '/' + y;
    let local = maps.get(key);
    if (!local) {
      // Even off-grid seeds travel at most two tiles, monotonically in
      // each axis. Include the whole swept footprint and both endpoints
      // so escape from existing overlaps still uses every relevant depth.
      const { left, top } = playerHitboxBounds({ x: x - 2 * tile, y: y - 2 * tile });
      const { right, bottom } = playerHitboxBounds({ x: x + span + 2 * tile, y: y + span + 2 * tile });
      const obstacles = map.obstacles.filter(
        (o) => o.right >= left && o.left <= right && o.bottom >= top && o.top <= bottom,
      );
      local = { ...map, obstacles };
      maps.set(key, local);
    }
    return local;
  };
}

/** One tick of a walk, in the same whole pixels as the plan. On a stair it takes fewer of them, so people keep their pace there as players do. */
export function walk(map: CollisionMap, from: Point, to: Point, full = SIM_STEPS_PER_AUTHORITY_TICK * pixel) {
  const go = (reach: number) => advance(map, from, to, undefined, reach);
  const ahead = { x: from.x, y: from.y + Math.max(-full, Math.min(full, to.y - from.y)) };
  if (from.x !== to.x || ahead.y === from.y) return go(full);
  const paced = Math.abs(stairPacedPosition(from, ahead, map).y - from.y);
  if (paced === Math.abs(ahead.y - from.y)) return go(full);
  return go(Math.max(1, Math.round(paced)));
}

/** The way from one place to another. From street to street nobody climbs a stair and goes over a wall, though it may look nearer: only when there is
 * no way round. */
export function route(map: CollisionMap, from: Point, goal: Point): Point[] {
  if (map.decks === undefined || aboveStreets(from, map) || aboveStreets(goal, map)) return search(map, from, goal);
  let climbs = false;
  const round = search(map, from, goal, p => { const up = p.deck === true && aboveStreets(p, map); climbs ||= up; return !up; });
  return round.length === 0 && climbs ? search(map, from, goal) : round;
}

// Bounded best-first search. Only the remaining turns survive the reducer.
// Seed nearby grid points so a legacy wanderer or interrupted walker can join
// the route without snapping to a tile centre.
function search(map: CollisionMap, from: Point, goal: Point, allowed?: (p: Point) => boolean): Point[] {
  interface Node extends Point {
    parent: Node | null;
    key: string;
  }
  const edgeMap = edgeMaps(map);
  const open = new Map<number, Node[]>();
  const seen = new Set<string>();
  let best = Infinity;
  // On and below a deck are two places, and only one of them is the goal.
  const goalUp = standsUp(goal, goal.deck, map);
  function add(parent: Node | null, to: Point) {
    const p = stepped<Point>(parent ?? from, to, map);
    const key = p.x + '/' + p.y + (p.deck === true ? '/up' : '');
    if (seen.has(key) || allowed?.(p) === false) return;
    const cost = Math.abs(goal.x - p.x) + Math.abs(goal.y - p.y);
    let bucket = open.get(cost);
    if (!bucket) open.set(cost, (bucket = []));
    bucket.push(map.decks === undefined ? { x: p.x, y: p.y, parent, key } : { x: p.x, y: p.y, deck: p.deck === true, parent, key });
    best = Math.min(best, cost);
  }
  const x = Math.floor(from.x / tile),
    y = Math.floor((from.y - foot) / tile);
  const start = site(0, x, y);
  add(null, start);
  const offsets = [
    [0, -1],
    [-1, 0],
    [1, 0],
    [0, 1],
  ] as const;
  if (!same(from, start)) for (const [dx, dy] of offsets) add(null, site(0, x + dx, y + dy));
  // Check edges only when selected. A blocked approach must leave the
  // same tile available from other directions. At most five seeds plus
  // four edges per expanded centre, even when many approaches fail.
  while (open.size && seen.size < 768) {
    const bucket = open.get(best)!;
    const n = bucket.pop()!;
    if (!bucket.length) {
      open.delete(best);
      best = Infinity;
      for (const cost of open.keys()) best = Math.min(best, cost);
    }
    if (seen.has(n.key) || !advance(edgeMap(n), n.parent ?? from, n, (2 * tile) / pixel)) continue;
    seen.add(n.key);
    if (same(n, goal) && (n.deck === true) === goalUp) {
      const path: Point[] = [];
      for (let p: Node | null = n; p; p = p.parent) {
        const last = path[path.length - 1];
        if (
          last &&
          p.parent &&
          ((last.x === p.x && p.x === p.parent.x) || (last.y === p.y && p.y === p.parent.y))
        )
          continue;
        if (!same(p, from)) path.push({ x: p.x, y: p.y });
      }
      return path.reverse();
    }
    for (const [dx, dy] of offsets) add(n, { x: n.x + dx * tile, y: n.y + dy * tile });
  }
  return [];
}
