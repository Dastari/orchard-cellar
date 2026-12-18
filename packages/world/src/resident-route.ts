import {
  FIXED_UNITS_PER_PIXEL as pixel,
  movementPositionAllowed,
  PLAYER_HITBOX_FOOT_OFFSET as foot,
  SIM_STEPS_PER_AUTHORITY_TICK,
  TILE_SIZE_FIXED as tile,
  type CollisionMap,
} from '@orchard/sim';

export type Point = { x: number; y: number };
export type Site = Point & { spaceId: number };
export function site(spaceId: number, x: number, y: number): Site {
  return { spaceId, x: (x + 0.5) * tile, y: (y + 0.5) * tile + foot };
}
export const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
export const present = (a: Site, b: Site) => a.spaceId === b.spaceId && same(a, b);

// Use identical substeps when planning and walking. Revalidate the next step
// against this tick's dynamic geometry even when following a saved itinerary.
export function advance(map: CollisionMap, from: Point, to: Point, steps = SIM_STEPS_PER_AUTHORITY_TICK) {
  let p = from;
  const clamp = (d: number) => Math.max(-pixel, Math.min(pixel, d));
  for (let i = 0; i < steps && !same(p, to); i++) {
    const next = { x: p.x + clamp(to.x - p.x), y: p.y + (p.x === to.x ? clamp(to.y - p.y) : 0) };
    if (!movementPositionAllowed(p, next, map)) return null;
    p = next;
  }
  return { x: p.x, y: p.y };
}

// Bounded best-first search. Only the remaining turns survive the reducer.
// Seed nearby grid points so a legacy wanderer or interrupted walker can join
// the route without snapping to a tile centre.
export function route(map: CollisionMap, from: Point, goal: Point): Point[] {
  interface Node extends Point {
    parent: Node | null;
    cost: number;
  }
  const open: Node[] = [];
  const seen = new Set<string>();
  function add(parent: Node | null, p: Point) {
    const key = p.x + '/' + p.y;
    if (seen.has(key) || !advance(map, parent ?? from, p, (2 * tile) / pixel)) return;
    seen.add(key);
    const cost = Math.abs(goal.x - p.x) + Math.abs(goal.y - p.y);
    open.push({ x: p.x, y: p.y, parent, cost });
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
  for (let count = 0; open.length && count < 768; count++) {
    let best = open.length - 1;
    for (let i = 0; i < open.length; i++) if (open[i]!.cost < open[best]!.cost) best = i;
    const n = open.splice(best, 1)[0]!;
    if (same(n, goal)) {
      const path: Point[] = [];
      for (let p: Node | null = n; p; p = p.parent) {
        const last = path[path.length - 1];
        if (last && p.parent && ((last.x === p.x && p.x === p.parent.x) || (last.y === p.y && p.y === p.parent.y)))
          continue;
        if (!same(p, from)) path.push({ x: p.x, y: p.y });
      }
      return path.reverse();
    }
    for (const [dx, dy] of offsets) add(n, { x: n.x + dx * tile, y: n.y + dy * tile });
  }
  return [];
}
