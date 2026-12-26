/**
 * What a new map does to what stands on it. Rows of the world (chests, crops, wake-up places, players) keep their tile when a map is
 * published: nothing moves them. One rule says whether such a place is lost, and everybody asks it: the world before it takes a map,
 * Studio while somebody paints, and the release scripts. Each brings its own two pictures of the ground, before and after.
 */
import { stepped, type Standing } from './deck.js';
import { deckTileKey } from './map-decks.js';
import { runtimeHearthFerryNetwork, type HearthFerryRegistry } from './hearth-travel.js';
import { findClimbDownLanding } from './climb.js';
import { movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from './state.js';
import { STREETLAMP_DEFINITION, type StreetlampPlan } from './streetlamp.js';
import { lodestoneArrival, lodestoneNetwork } from './travel.js';

export interface MapChangeBox { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
export type MapTile = readonly [tileX: number, tileY: number];
export type MapChangeRow = Readonly<Record<string, unknown>>;
export type MapChangeRowTables = Readonly<Record<string, readonly MapChangeRow[]>>;

interface MapChangePlace {
  /** The columns of the place; `fixed`: in the units of movement, not in tiles. */
  readonly x: string; readonly y: string; readonly fixed?: true;
  /** The column that says which space it is in; null: always the island. */
  readonly space?: string | null;
  /** Needs the ground it is on, not just room. */
  readonly field?: true;
  /** What a player calls it. */
  readonly label: string;
}
/** Every table with a place on the island that somebody would miss, and where it keeps that place. */
export const MAP_CHANGE_TABLES = {
  world_placeable: [{ x: 'tileX', y: 'tileY', label: 'placed object' }],
  world_chest: [{ x: 'tileX', y: 'tileY', label: 'chest' }],
  world_item: [{ x: 'x', y: 'y', fixed: true, label: 'dropped goods' }],
  world_crop: [{ x: 'tileX', y: 'tileY', field: true, label: 'crop' }],
  world_soil: [{ x: 'tileX', y: 'tileY', field: true, label: 'tilled soil' }],
  crop_patch: [{ x: 'tileX', y: 'tileY', field: true, label: 'crop patch' }],
  farm_parcel: [{ x: 'originX', y: 'originY', space: null, label: 'old field' }],
  world_tree: [{ x: 'x', y: 'y', fixed: true, label: 'tended tree' }],
  world_hive: [{ x: 'tileX', y: 'tileY', label: 'hive' }],
  world_campfire_state: [{ x: 'tileX', y: 'tileY', label: 'campfire' }],
  world_surface: [{ x: 'tileX', y: 'tileY', label: 'table for quest goods' }],
  world_combat_target: [{ x: 'x', y: 'y', fixed: true, label: 'training target' }],
  world_resource: [{ x: 'tileX', y: 'tileY', label: 'tree, rock or bush' }],
  world_npc: [{ x: 'x', y: 'y', fixed: true, label: 'person, animal or boat' }],
  player_position: [{ x: 'x', y: 'y', fixed: true, label: 'player' }],
  player_spawn: [{ x: 'tileX', y: 'tileY', label: 'place a player wakes up' }],
  memory_mark: [{ x: 'tileX', y: 'tileY', label: 'place in a memory stone' }],
  rogue_run_member: [{ x: 'returnX', y: 'returnY', fixed: true, space: 'returnSpaceId', label: 'place a player comes back to' }],
  homestead: [{ x: 'overworldTileX', y: 'overworldTileY', space: null, label: 'homestead entrance' }],
  space_portal: [{ x: 'fromTileX', y: 'fromTileY', space: 'fromSpace', label: 'door' }, { x: 'toTileX', y: 'toTileY', space: 'toSpace', label: 'place in front of a door' }],
} as const satisfies Record<string, readonly MapChangePlace[]>;
export type MapChangeTable = keyof typeof MAP_CHANGE_TABLES;

/** `stays`: as before. `ground`: the field under it is gone. `blocked`: something solid stands there now. `cut-off`: nobody can walk up to it any more. `number`: a new
 * street lamp needs the number this row has, so the world would refuse the map. */
export type MapChangeRowFate = 'stays' | 'ground' | 'blocked' | 'cut-off' | 'number';
export interface MapChangeVerdict { readonly fate: MapChangeRowFate; readonly because: string }

/** One map as the rule sees it. */
export interface MapChangeGround {
  /** What keeps a thing from standing on this tile, in words, or ''. */
  blocked(tileX: number, tileY: number): string;
  /** What the ground is made of; a field needs the same ground as before. */
  kind(tileX: number, tileY: number): string;
  /** Can a boat be on this tile? */
  floats?(tileX: number, tileY: number): boolean;
  /** Is there the floor of a deck above this tile? */
  deck?(tileX: number, tileY: number): boolean;
  /** Every tile a player can walk to from `starts`, one byte a tile of the map. */
  reach(starts: readonly MapTile[]): Uint8Array;
  readonly width: number; readonly height: number;
}

const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
/** Where a player stands who stands on a tile. */
const standing = (tileX: number, tileY: number) => ({ x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET + 1 });

/** Walks from the middle of a tile to the middle of the next one, pixel by pixel, by the movement rules of the game. */
export function createTileWalker(map: CollisionMap, obstacles: readonly CollisionObstacle[] = map.obstacles ?? []) {
  const { width, height, elevations, blocked } = map, size = width * height, bare = { ...map, obstacles: [] as readonly CollisionObstacle[] };
  const buckets = new Map<number, CollisionObstacle[]>();
  for (const obstacle of obstacles) {
    const right = Math.min(width - 1, Math.floor(obstacle.right / TILE_SIZE_FIXED)), bottom = Math.min(height - 1, Math.floor(obstacle.bottom / TILE_SIZE_FIXED));
    for (let y = Math.max(0, Math.floor(obstacle.top / TILE_SIZE_FIXED)); y <= bottom; y += 1) for (let x = Math.max(0, Math.floor(obstacle.left / TILE_SIZE_FIXED)); x <= right; x += 1) {
      const index = y * width + x, bucket = buckets.get(index); if (bucket === undefined) buckets.set(index, [obstacle]); else bucket.push(obstacle);
    }
  }
  // A tile is plain when nothing at all can stop a step on it. From one plain tile to the next, all round plain and level, no pixel needs a look.
  const uneven = new Uint8Array(size), planes = map.terrainPlaneBlocked;
  for (let index = 0; index < size; index += 1) if (blocked[index] !== 0) uneven[index] = 1;
  if (planes !== undefined) for (let index = 0; index < planes.length; index += 1) if (planes[index] !== 0) uneven[index % size] = 1;
  for (const index of buckets.keys()) uneven[index] = 1;
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of map.terrainTransitions ?? [])
    for (let y = Math.max(0, Math.min(lowerTileY, upperTileY)); y <= Math.min(height - 1, Math.max(lowerTileY, upperTileY)); y += 1)
      for (let x = Math.max(0, Math.min(lowerTileX, upperTileX)); x <= Math.min(width - 1, Math.max(lowerTileX, upperTileX)); x += 1) uneven[y * width + x] = 1;
  // On a deck and before its ends a step can lead to another level: only there every pixel needs a look. Whoever starts on any other tile stays on the ground.
  const byDeck = map.decks === undefined ? undefined : new Uint8Array(size);
  if (byDeck !== undefined) for (const key of [...map.decks!.tiles.keys(), ...map.decks!.outer]) { const index = Math.floor(key / 65_536) * width + key % 65_536; byDeck[index] = 1; uneven[index] = 1; }
  const calm = new Uint8Array(size);
  for (let y = 1; y < height - 1; y += 1) for (let x = 1; x < width - 1; x += 1) {
    const index = y * width + x, level = elevations?.[index]; let plain = true;
    for (let dy = -width; plain && dy <= width; dy += width) for (let dx = -1; dx <= 1; dx += 1) if (uneven[index + dy + dx] !== 0 || elevations?.[index + dy + dx] !== level) { plain = false; break; }
    if (plain) calm[index] = 1;
  }
  const near = new Map<number, CollisionMap>();
  const around = (tileX: number, tileY: number): CollisionMap => {
    const index = tileY * width + tileX; let known = near.get(index);
    if (known === undefined) {
      const found = new Set<CollisionObstacle>();
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (tileX + dx >= 0 && tileX + dx < width) for (const obstacle of buckets.get(index + dy * width + dx) ?? []) found.add(obstacle);
      known = found.size === 0 ? bare : { ...map, obstacles: [...found] }; near.set(index, known);
    }
    return known;
  };
  type Point = Standing;
  const allowed = (from: Point, to: Point): boolean =>
    movementPositionAllowed(from, to, around(Math.floor(to.x / TILE_SIZE_FIXED), Math.floor((to.y - PLAYER_HITBOX_FOOT_OFFSET) / TILE_SIZE_FIXED)));
  const stands = new Uint8Array(size); // 0 not asked, 1 yes, 2 no
  const stand = (tileX: number, tileY: number): boolean => {
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return false;
    const index = tileY * width + tileX;
    if (stands[index] === 0) { const point = standing(tileX, tileY); stands[index] = calm[index] !== 0 || allowed(point, point) ? 1 : 2; }
    return stands[index] === 1;
  };
  /** From one level to the next tile, and to which level there: null where nobody gets. Only a deck over open ground makes two of a tile. */
  const cross = (tileX: number, tileY: number, dx: number, dy: number, up: boolean): boolean | null => {
    if (byDeck === undefined || !up && byDeck[tileY * width + tileX] === 0) return walk(tileX, tileY, dx, dy) ? false : null;
    let from: Standing = { ...standing(tileX, tileY), deck: up };
    if (!allowed(from, from)) return null;
    for (let pixel = 0; pixel < TILE_SIZE_FIXED / FIXED_UNITS_PER_PIXEL; pixel += 1) { const to = { x: from.x + dx * FIXED_UNITS_PER_PIXEL, y: from.y + dy * FIXED_UNITS_PER_PIXEL }; if (!allowed(from, to)) return null; from = stepped(from, to, map); }
    return from.deck === true && blocked[(tileY + dy) * width + tileX + dx] === 0;
  };
  const walk = (tileX: number, tileY: number, dx: number, dy: number): boolean => {
    if (byDeck !== undefined && byDeck[tileY * width + tileX] !== 0) return cross(tileX, tileY, dx, dy, false) !== null;
    if (!stand(tileX, tileY) || !stand(tileX + dx, tileY + dy)) return false;
    if (calm[tileY * width + tileX] !== 0 && calm[(tileY + dy) * width + tileX + dx] !== 0) return true;
    let from = standing(tileX, tileY);
    for (let pixel = 0; pixel < TILE_SIZE_FIXED / FIXED_UNITS_PER_PIXEL; pixel += 1) { const to = { x: from.x + dx * FIXED_UNITS_PER_PIXEL, y: from.y + dy * FIXED_UNITS_PER_PIXEL }; if (!allowed(from, to)) return false; from = to; }
    return true;
  };
  /** The tile somebody comes to who climbs down from here, or null. */
  const climb = (tileX: number, tileY: number, dx: number, dy: number): MapTile | null => {
    const index = tileY * width + tileX, next = index + dy * width + dx;
    if (elevations === undefined || tileX + dx < 0 || tileX + dx >= width || tileY + dy < 0 || tileY + dy >= height || elevations[next]! >= elevations[index]! || !stand(tileX, tileY)) return null;
    // Whatever stands up to two tiles ahead may be in the way.
    const found = new Set<CollisionObstacle>();
    for (let far = 0; far <= 2; far += 1) { const x = tileX + dx * far, y = tileY + dy * far; if (x >= 0 && y >= 0 && x < width && y < height) for (const obstacle of around(x, y).obstacles ?? []) found.add(obstacle); }
    const landing = findClimbDownLanding(standing(tileX, tileY), dy > 0 ? 'down' : dy < 0 ? 'up' : dx < 0 ? 'left' : 'right', { ...bare, obstacles: [...found] });
    return landing === null ? null : [Math.floor(landing.x / TILE_SIZE_FIXED), Math.floor((landing.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED)];
  };
  return { allowed, stand, walk, cross, climb, obstaclesOn: (tileX: number, tileY: number): readonly CollisionObstacle[] => buckets.get(tileY * width + tileX) ?? [] };
}

/** One stretch of ground on which everybody can walk everywhere, by its tiles. */
export interface WalledGround { readonly tiles: readonly MapTile[]; readonly level: number }
/**
 * Ground nobody gets away from. Down any wall one can climb, up only with a skill or a rope, so a hollow without a way up is a trap, and so is high
 * ground that ends in water all round. `entered`: people get there on foot or by climbing down from where they arrive.
 */
export function groundWithoutWayOut({ width, height, elevations }: CollisionMap, walker: Pick<ReturnType<typeof createTileWalker>, 'stand' | 'walk' | 'climb'>, starts: readonly MapTile[]): readonly (WalledGround & { readonly entered: boolean })[] {
  const part = new Int32Array(width * height).fill(-1), parts: number[][] = [];
  for (let first = 0; first < part.length; first += 1) {
    if (part[first] !== -1 || !walker.stand(first % width, Math.floor(first / width))) continue;
    const id = parts.length, tiles = [first]; part[first] = id; parts.push(tiles);
    for (let at = 0; at < tiles.length; at += 1) {
      const index = tiles[at]!, x = index % width, y = (index - x) / width;
      for (const [dx, dy] of STEPS) {
        const next = index + dy * width + dx;
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || part[next] !== -1 || !walker.walk(x, y, dx, dy)) continue;
        part[next] = id; tiles.push(next);
      }
    }
  }
  const down = parts.map(() => new Set<number>()), up = parts.map(() => new Set<number>());
  for (const [id, tiles] of parts.entries()) for (const index of tiles) for (const [dx, dy] of STEPS) {
    const x = index % width, landing = walker.climb(x, (index - x) / width, dx, dy), to = landing === null ? -1 : part[landing[1] * width + landing[0]]!;
    if (to >= 0 && to !== id) { down[id]!.add(to); up[to]!.add(id); }
  }
  const home = starts.map(([x, y]) => x < 0 || y < 0 || x >= width || y >= height ? -1 : part[y * width + x]!).filter(id => id >= 0);
  const closure = (next: readonly ReadonlySet<number>[]): Set<number> => { const seen = new Set(home); for (const id of seen) for (const other of next[id]!) seen.add(other); return seen; };
  const entered = closure(down), leaves = closure(up);
  return parts.flatMap((tiles, id) => leaves.has(id) ? [] : [{ entered: entered.has(id), level: elevations?.[tiles[0]!] ?? 0, tiles: tiles.map((index): MapTile => [index % width, Math.floor(index / width)]) }]);
}

/** `within`: only walk inside this box (a release looks at one island). Without it the whole map is walked. */
export function createMapChangeGround(map: CollisionMap, kind: (tileX: number, tileY: number) => string, within?: MapChangeBox, floats?: (tileX: number, tileY: number) => boolean): MapChangeGround {
  const { width, height } = map, walker = createTileWalker(map);
  const { minX, minY, maxX, maxY } = within ?? { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };
  // A tile counts as taken when its middle ten pixels are no longer free; a wall that only brushes its edge leaves room.
  const inset = 3 * FIXED_UNITS_PER_PIXEL;
  return {
    width, height, kind, ...(floats === undefined ? {} : { floats }), ...(map.decks === undefined ? {} : { deck: (x: number, y: number) => map.decks!.tiles.get(deckTileKey(x, y))?.floor === true }),
    blocked: (x, y) => x < 0 || y < 0 || x >= width || y >= height || map.blocked[y * width + x] !== 0 ? 'water, a cliff or a wall'
      : walker.obstaclesOn(x, y).some(o => o.left < (x + 1) * TILE_SIZE_FIXED - inset && o.right > x * TILE_SIZE_FIXED + inset && o.top < (y + 1) * TILE_SIZE_FIXED - inset && o.bottom > y * TILE_SIZE_FIXED + inset)
        ? 'something solid' : '',
    reach(starts) {
      // Behind the tiles of the ground lie those of the decks that hang over open ground.
      const size = width * height, seen = new Uint8Array(size), above = map.decks === undefined ? undefined : new Uint8Array(size), queue: number[] = [];
      for (const [x, y] of starts) { if (x < 0 || y < 0 || x >= width || y >= height || seen[y * width + x] !== 0) continue; seen[y * width + x] = 1; queue.push(y * width + x); }
      for (let at = 0; at < queue.length; at += 1) {
        const up = queue[at]! >= size, index = queue[at]! - (up ? size : 0), x = index % width, y = (index - x) / width;
        for (const [dx, dy] of STEPS) {
          const nextX = x + dx, nextY = y + dy, next = index + dy * width + dx;
          if (nextX < minX || nextY < minY || nextX > maxX || nextY > maxY) continue;
          if (above === undefined) { if (seen[next] !== 0 || !walker.walk(x, y, dx, dy)) continue; seen[next] = 1; queue.push(next); continue; }
          if (seen[next] !== 0 && (above[next] !== 0 || !map.decks!.tiles.has(nextY * 65_536 + nextX))) continue;
          const to = walker.cross(x, y, dx, dy, up);
          if (to === null || (to ? above : seen)[next] !== 0) continue;
          (to ? above : seen)[next] = 1; queue.push(to ? next + size : next);
        }
      }
      above?.forEach((there, index) => { if (there !== 0) seen[index] = 1; });
      return seen;
    },
  };
}

/** Is this place, or a tile beside it, one that somebody can walk to? */
export function besideReach({ width, height }: Pick<MapChangeGround, 'width' | 'height'>, reached: Uint8Array, tileX: number, tileY: number): boolean {
  return [[0, 0], ...STEPS].some(([dx, dy]) => { const x = tileX + dx!, y = tileY + dy!; return x >= 0 && y >= 0 && x < width && y < height && reached[y * width + x] !== 0; });
}

/** The rule. `to` is where a map that moves this thing puts it. */
export function createMapChangeRule(before: MapChangeGround, after: MapChangeGround, starts: readonly MapTile[]) {
  let reached: readonly [Uint8Array, Uint8Array] | undefined;
  return (tileX: number, tileY: number, field = false, [toX, toY]: MapTile = [tileX, tileY]): MapChangeVerdict => {
    const is = after.blocked(toX, toY);
    if (is !== '' && before.blocked(tileX, tileY) === '') return { fate: 'blocked', because: is };
    if (field) { const was = before.kind(tileX, tileY), now = after.kind(tileX, tileY); if (was !== now) return { fate: 'ground', because: `${was} is now ${now}` }; }
    reached ??= [before.reach(starts), after.reach(starts)];
    return besideReach(before, reached[0], tileX, tileY) && !besideReach(after, reached[1], toX, toY) ? { fate: 'cut-off', because: 'no way there on foot' } : { fate: 'stays', because: '' };
  };
}

/** May this only wait a moment? Whoever stands there walks on. */
export const walksOn = ({ label }: Pick<MapChangeRowReport, 'label'>): boolean => label === MAP_CHANGE_TABLES.player_position[0].label || label === MAP_CHANGE_TABLES.world_npc[0].label;

/** Where players set foot on the island from somewhere else: the landings of the ferry and the ground below the travel stones. */
export function mapArrivals(registry: HearthFerryRegistry & Parameters<typeof lodestoneNetwork>[0], spaceId: number): MapTile[] {
  const ferry = runtimeHearthFerryNetwork(registry), stones = lodestoneNetwork(registry);
  return [...(ferry?.spaceId === spaceId ? ferry.destinations.map(({ arrival }) => arrival) : []), ...(stones?.spaceId === spaceId ? stones.stones.map(lodestoneArrival) : [])].map(({ tileX, tileY }) => [tileX, tileY] as const);
}

export interface MapChangeRowReport {
  readonly table: MapChangeTable; readonly label: string; readonly key: string; readonly what: string; readonly owner: string;
  readonly tileX: number; readonly tileY: number; readonly fate: MapChangeRowFate; readonly because: string;
}
export interface MapChangeReport { readonly box: MapChangeBox; readonly rows: readonly MapChangeRowReport[]; readonly missingTables: readonly string[] }

export const camelCase = (name: string): string => name.replace(/_([a-z0-9])/gu, (_, letter: string) => letter.toUpperCase());
const plain = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  return Object.values(value).map(plain).filter(Boolean).join(' ');
};
const first = (row: MapChangeRow, ...names: string[]): string => names.map(name => plain(row[name])).find(text => text !== '') ?? '';
/** Tables of a snapshot under one spelling; columns too. */
function normalise(tables: MapChangeRowTables): ReadonlyMap<string, readonly MapChangeRow[]> {
  return new Map(Object.entries(tables).map(([name, rows]) => [camelCase(name), rows.some(row => Object.keys(row).some(key => key.includes('_')))
    ? rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [camelCase(key), value]))) : rows]));
}

/** Who moves about by itself: a boat needs its water, a wild animal finds its own way (`wild` on its row). */
const MOBILE: ReadonlySet<MapChangeTable> = new Set(['player_position', 'world_npc']);
/** Who and what may be on a deck: over closed ground they are held by it alone. */
const HELD: ReadonlySet<MapChangeTable> = new Set(['player_position', 'world_npc', 'world_item']);

/** Every row inside the box, with what the new map does to it. A row may bring `what` (its name), `wild` and `tiles` (all it covers). `starts`: tiles that everyone can get to on both maps. */
export function rowsOnChangedGround({ before, after, tables, box, starts, lamps, moved, landings = [], spaceId = 0 }: {
  /** Rows already read through a by-space index may omit their space. */
  readonly spaceId?: number;
  readonly before: MapChangeGround; readonly after: MapChangeGround; readonly tables: MapChangeRowTables; readonly box: MapChangeBox; readonly starts: readonly MapTile[];
  /** The street lamps of the new map: each needs its own number among the placed objects. */
  readonly lamps: readonly StreetlampPlan[];
  /** Tiles where people arrive; they must stay open, whether anybody is there or not. */
  readonly landings?: readonly MapTile[];
  /** Where a map puts the wild trees it moves, by number. */
  readonly moved?: ReadonlyMap<string, MapTile>;
}): MapChangeReport {
  const rule = createMapChangeRule(before, after, starts), numbers = new Map(lamps.map(plan => [String(plan.id), plan]));
  const given = normalise(tables), missingTables: string[] = [];
  const rows = landings.filter(([x, y]) => before.blocked(x, y) === '' && after.blocked(x, y) !== '').map(([tileX, tileY]): MapChangeRowReport =>
    ({ table: 'space_portal', label: 'place where people arrive', key: `${tileX},${tileY}`, what: '', owner: '', tileX, tileY, fate: 'blocked', because: after.blocked(tileX, tileY) }));
  for (const [table, places] of Object.entries(MAP_CHANGE_TABLES) as [MapChangeTable, readonly MapChangePlace[]][]) {
    const list = given.get(camelCase(table));
    if (list === undefined) { missingTables.push(table); continue; }
    for (const row of list) for (const place of places) {
      if (place.space !== null && Number(row[place.space ?? 'spaceId'] ?? spaceId) !== spaceId) continue;
      const at = (value: unknown): number => place.fixed ? Math.floor(Number(value) / TILE_SIZE_FIXED) : Number(value), tileX = at(row[place.x]), tileY = at(row[place.y]);
      if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) throw new Error(`${table}: a row without a place (${place.x}, ${place.y})`);
      const lamp = table === 'world_placeable' && row.definitionId !== STREETLAMP_DEFINITION ? numbers.get(String(row.id)) : undefined;
      if (lamp === undefined && (tileX < box.minX || tileX > box.maxX || tileY < box.minY || tileY > box.maxY)) continue;
      let verdict: MapChangeVerdict = lamp === undefined ? rule(tileX, tileY, place.field, table === 'world_resource' ? moved?.get(String(row.id)) : undefined)
        : { fate: 'number', because: `the new street lamp at ${lamp.tileX},${lamp.tileY} has the same number` };
      if (HELD.has(table) && lamp === undefined) {
        if (after.deck?.(tileX, tileY)) { if (verdict.fate === 'blocked') verdict = { fate: 'stays', because: '' }; }
        else if (before.deck?.(tileX, tileY) && after.blocked(tileX, tileY) !== '') verdict = { fate: 'blocked', because: after.blocked(tileX, tileY) };
      }
      if (MOBILE.has(table) && before.blocked(tileX, tileY) !== '' && before.floats?.(tileX, tileY) && !after.floats?.(tileX, tileY)) verdict = { fate: 'blocked', because: 'there is land now' };
      // An animal at the edge of a new wall walks out of it, and wherever it lives is where it lives. Only one with no free tile beside it is stuck.
      if (row.wild === true && verdict.fate !== 'stays' && (verdict.fate !== 'blocked' || STEPS.some(([dx, dy]) => after.blocked(tileX + dx, tileY + dy) === ''))) verdict = { fate: 'stays', because: '' };
      if (verdict.fate === 'stays') for (const [x, y] of (row.tiles ?? []) as readonly MapTile[]) { const is = after.blocked(x, y); if (is !== '' && before.blocked(x, y) === '') { verdict = { fate: 'blocked', because: is }; break; } }
      rows.push({ table, label: place.label, key: first(row, 'id', 'identity', 'npcId', 'spaceId', 'claimKey') || `${tileX},${tileY}`,
        what: first(row, 'what', 'definitionId', 'kind', 'itemKind', 'cropKind', 'resourceKind', 'name', 'npcKind'), owner: first(row, 'owner', 'placedBy', 'identity', 'ownerName'),
        tileX, tileY, ...verdict });
    }
  }
  return { box, rows, missingTables };
}

/** What the world refuses a map for, as Studio reads it: how many things, and the first of them. */
export interface MapChangeRefusal { readonly total: number; readonly rows: readonly Pick<MapChangeRowReport, 'label' | 'what' | 'tileX' | 'tileY' | 'fate' | 'because'>[] }
export const MAP_CHANGE_REFUSED = 'map_change_refused:';
/** Enough to see what is wrong; the rest is counted. */
const REFUSAL_ROWS = 40;
export function mapChangeRefusal(rows: readonly MapChangeRowReport[]): string {
  return MAP_CHANGE_REFUSED + JSON.stringify({ total: rows.length, rows: rows.slice(0, REFUSAL_ROWS).map(({ label, what, tileX, tileY, fate, because }) => ({ label, what, tileX, tileY, fate, because })) } satisfies MapChangeRefusal);
}
/** Reads the refusal back out of an error of the world, or null when it says something else. */
export function readMapChangeRefusal(message: string): MapChangeRefusal | null {
  const at = message.indexOf(MAP_CHANGE_REFUSED); if (at < 0) return null;
  try { const value = JSON.parse(message.slice(at + MAP_CHANGE_REFUSED.length)) as Partial<MapChangeRefusal> | null; return typeof value?.total === 'number' && Array.isArray(value.rows) ? value as MapChangeRefusal : null; } catch { return null; }
}
