/**
 * Burnt forest at nine places of Cinderwake, as marks on the map of the day: a border nobody can cross. Pure: reads and writes nothing.
 * Each place is a rough shape with a ragged edge. The rules cut it back, so that no wood closes or covers what has to stay free.
 */
import type { MapDocumentV3 } from '../../packages/sim/src/index.js';
import { inIsland, ISLAND, isQuay, key, PAVING, readCinderGround, type Tile, tileOf } from './ground.js';
import { onFoot } from './on-foot.js';

export const KIND = 'charred';
/** Why the ground behind a wood is closed. Not `forest`: the painter opens ground again that is closed for a forest and has no tree. */
export const BEHIND = 'behind the forest';
/** So many tiles of the picture a burnt pine covers to the north. */
const TALL = 8;

type Shape = (x: number, y: number) => number;
const oval = (cx: number, cy: number, rx: number, ry: number): Shape => (x, y) => 1 - Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
const any = (...shapes: Shape[]): Shape => (x, y) => Math.max(...shapes.map(shape => shape(x, y)));
export interface WoodPlace {
  readonly id: number; readonly name: string; readonly shape: Shape;
  /** Free ground inside the wood: middle and half axes. */
  readonly clearing?: readonly [x: number, y: number, rx: number, ry: number];
  /** The way to the clearing below the crowns: one column, from and to a row, and its mouth at the foot of the cliff. */
  readonly way?: { readonly x: number; readonly from: number; readonly to: number; readonly mouth: readonly Tile[] };
}
export const WOODS: readonly WoodPlace[] = [
  { id: 1, name: 'the north-west heights', shape: any(oval(664, 90, 19, 20), oval(648, 108, 20, 15), oval(676, 76, 14, 13), oval(666, 116, 14, 13)) },
  { id: 2, name: 'the north-east heights', shape: any(oval(756, 80, 13, 15), oval(760, 95, 9, 12)) },
  { id: 3, name: 'the east coast', shape: any(oval(778, 112, 9, 22), oval(782, 136, 7, 14)) },
  { id: 4, name: 'behind the town', shape: oval(671, 148, 9, 8) },
  { id: 5, name: 'the island in the river bend', shape: oval(667, 138, 13, 9) },
  { id: 6, name: 'the middle terrace', shape: any(oval(697, 149, 10, 9), oval(712, 151, 12, 5)) },
  { id: 7, name: 'below the terrace', shape: any(oval(711, 188, 18, 8), oval(694, 181, 7, 6)), clearing: [708.5, 189.5, 3.2, 2], way: { x: 708, from: 176, to: 189, mouth: [[711, 183], [710, 184], [709, 184]] } },
  { id: 8, name: 'the south-west coast', shape: any(oval(684, 216, 16, 8), oval(692, 210, 8, 8)) },
  { id: 9, name: 'the south coast', shape: oval(720, 218, 14, 7) },
];
/** Ground of other places, in tiles of the picture (a tile stands one row higher for each level): left, top, width, height. They bring their own trees. */
const KEPT: readonly (readonly [number, number, number, number])[] = [[632, 152, 52, 56], [632, 208, 36, 18], [731, 180, 41, 44], [734, 128, 41, 44], [701, 88, 41, 50]];
/** Ground the woods left free for the bright old road, whose crowns could not hang over it: left, top, right, bottom. It stays free now that the road lies elsewhere: the woods keep
 * the outline that was approved, and the lane at the foot of the terrace to the hidden clearing stays open. */
const OLD_ROAD: readonly (readonly [number, number, number, number])[] = [[704, 150, 724, 155], [711, 178, 734, 182], [703, 182, 703, 184], [670, 211, 697, 212], [670, 213, 688, 215], [670, 216, 673, 217], [709, 214, 718, 216]];
/** On the west coast the edge of the wood follows the drawn plan: picture row, first and last column. */
const WEST = { left: 620, top: 107, width: 46, height: 43, rows: new Map<number, readonly Tile[]>([
  [107, [[636, 665]]], [108, [[637, 665]]], [109, [[637, 665]]], [110, [[638, 665]]], [111, [[639, 665]]], [112, [[639, 665]]],
  [113, [[640, 665]]], [114, [[640, 665]]], [115, [[641, 665]]], [116, [[642, 665]]], [117, [[642, 665]]], [118, [[643, 661]]],
  [119, [[643, 659]]], [120, [[644, 655]]], [121, [[644, 655]]], [122, [[645, 655]]], [123, [[645, 655]]], [124, [[651, 655]]],
  [125, [[652, 655]]], [126, [[653, 655]]], [127, [[653, 655], [665, 665]]], [128, [[654, 655], [664, 665]]], [129, [[655, 655], [664, 665]]], [130, [[664, 665]]],
  [136, [[665, 665]]], [137, [[665, 665]]], [138, [[665, 665]]], [139, [[665, 665]]], [140, [[665, 665]]], [141, [[665, 665]]],
  [142, [[665, 665]]],
]) };

const hash = (x: number, y: number, seed: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise from 0 to 1, for the ragged edge. */
function noise(x: number, y: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), soft = (t: number) => t * t * (3 - 2 * t), u = soft(x - i), v = soft(y - j), row = (at: number) => { const a = hash(i, at, seed); return a + (hash(i + 1, at, seed) - a) * u; };
  const a = row(j); return a + (row(j + 1) - a) * v;
}

/** What the wood keeps away from. */
export interface KeepOff {
  /** Fights, with the room they need. */
  readonly camps: readonly { readonly tileX: number; readonly tileY: number; readonly radiusTiles: number }[];
  /** Things to gather: no crown may hide them. */
  readonly sites: readonly Tile[];
  /** Whatever else stands in the world, above all things of players. */
  readonly rows?: readonly Tile[];
}
export interface Wood {
  /** Tile to number of the place. */
  readonly trees: ReadonlyMap<string, number>;
  /** Below the crowns: one walks here. */
  readonly under: ReadonlySet<string>;
  readonly clearing: ReadonlySet<string>;
}

export function woodOf(map: MapDocumentV3, keep: KeepOff): Wood {
  const ground = readCinderGround(map), level = (x: number, y: number) => ground.kind(x, y) === 'sea' ? -1 : ground.level(x, y), heights = [...new Set(Object.entries(map.cells).filter(([at]) => inIsland(...tileOf(at))).flatMap(([, { elevation }]) => elevation === undefined ? [] : [elevation]))];
  const memo = <T>(read: (x: number, y: number) => T) => { const known = new Map<string, T>(); return (x: number, y: number): T => { const at = key(x, y); if (!known.has(at)) known.set(at, read(x, y)); return known.get(at)!; }; };
  const lava = (x: number, y: number) => ground.kind(x, y) === 'lava', stony = memo((x, y) => ground.laid(x, y).some(({ asset }) => asset === PAVING || isQuay(asset)) || (map.cells[key(x, y)]?.parts ?? []).some(({ slot }) => slot.startsWith('path:')));
  const near = (x: number, y: number, reach: number, is: (x: number, y: number) => boolean) => { const n = Math.ceil(reach); for (let dy = -n; dy <= n; dy += 1) for (let dx = -n; dx <= n; dx += 1) if (dx * dx + dy * dy <= reach * reach && is(x + dx, y + dy)) return true; return false; };
  const free = memo((x, y): boolean => {
    if (!inIsland(x, y) || ground.kind(x, y) !== 'ash' || stony(x, y)) return false;
    const own = level(x, y), row = y - own; if (near(x, y, 2.3, lava) || near(x, y, 1.5, (a, b) => level(a, b) !== own) || near(x, y, 2, stony)) return false;
    for (let up = 1; up <= TALL + 1; up += 1) for (let dx = -1; dx <= 1; dx += 1) for (const height of heights) if (stony(x + dx, row - up + height) && level(x + dx, row - up + height) === height) return false; // A crown over a road.
    if (ground.stairs.some(stair => Math.abs(stair.x - x) < 5 && y > stair.y - 6 && y < stair.y + 15)) return false;
    if (keep.camps.some(({ tileX, tileY, radiusTiles }) => (x - tileX) ** 2 + (y - tileY) ** 2 < (radiusTiles + 2) ** 2) || keep.sites.some(([a, b]) => Math.abs(x - a) < 4 && y > b - 3 && y < b + TALL + 2) || keep.rows?.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 <= 16) === true) return false;
    if (OLD_ROAD.some(([left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom)) return false;
    return !KEPT.some(([left, top, width, height]) => x >= left && x < left + width && row >= top && row < top + height) && (!west(x, row) || planned(x, row));
  });
  const trees = new Map<string, number>(), under = new Set<string>(), clearing = new Set<string>(), around = [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dx => [dx, dy] as const));
  for (const place of WOODS) {
    const rough = new Set<string>(), whole = new Set<string>();
    for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1)
      if ((place.id === 1 && west(x, y - level(x, y)) || place.shape(x, y) + (noise(x / 5, y / 5, 40 + place.id) - .5) * .5 > .06) && free(x, y)) rough.add(key(x, y));
    // No thin strips and no specks: what a block of three by three cannot reach goes, and so does a wood of less than 36 tiles.
    for (const at of rough) { const [x, y] = tileOf(at); if (around.every(([dx, dy]) => rough.has(key(x + dx, y + dy)))) for (const [dx, dy] of around) whole.add(key(x + dx, y + dy)); }
    const seen = new Set<string>();
    for (const start of whole) {
      if (seen.has(start)) continue;
      const wood = [start]; seen.add(start); for (const at of wood) { const [x, y] = tileOf(at); for (const next of [key(x + 1, y), key(x - 1, y), key(x, y + 1), key(x, y - 1)]) if (whole.has(next) && !seen.has(next)) { seen.add(next); wood.push(next); } }
      if (wood.length >= 36) for (const at of wood) {
        if (trees.has(at)) continue;
        const [x, y] = tileOf(at), { clearing: open, way } = place;
        if (open !== undefined && ((x - open[0]) / open[2]) ** 2 + ((y - open[1]) / open[3]) ** 2 < 1) clearing.add(at); else if (way !== undefined && (x === way.x && y >= way.from && y <= way.to || way.mouth.some(([a, b]) => a === x && b === y))) under.add(at); else trees.set(at, place.id);
      }
    }
  }
  return { trees, under, clearing };
}
const west = (x: number, row: number) => x >= WEST.left && x < WEST.left + WEST.width && row >= WEST.top && row < WEST.top + WEST.height;
const planned = (x: number, row: number) => WEST.rows.get(row)?.some(([from, to]) => x >= from && x <= to) === true;

/** Everything on the island that somebody on foot has to reach with the wood standing. */
export const woodGoals = (wood: Wood): { readonly at: Tile; readonly what: string }[] => [...[...wood.under].map(at => ({ at: tileOf(at), what: 'the way below the crowns' })), ...[...wood.clearing].map(at => ({ at: tileOf(at), what: 'the hidden clearing' }))];

export interface GrownWood extends Wood {
  readonly document: MapDocumentV3; readonly dropped: readonly string[];
  /** Strips between a wood and a cliff that the trees shut off, with the open quarters of the trees beside them. They are closed as well: nobody sees that, and nobody can be left standing there. */
  readonly behind: ReadonlySet<string>;
}
/** A strip behind a wood is no larger than this, and no tile of it is further from a tree. */
const STRIP = { tiles: 30, reach: 3 };
function behindWood(before: MapDocumentV3, after: MapDocumentV3, { trees, under, clearing }: Wood): Set<string> {
  const old = onFoot(before).reached, now = onFoot(after), shut = new Set([...old].filter(at => !now.reached.has(at) && now.stand(...tileOf(at))));
  const hidden = [...under, ...clearing].filter(at => old.has(at) && !now.reached.has(at)); if (hidden.length > 0) throw new Error(`nobody gets to the clearing in the wood: ${hidden.slice(0, 6).join('; ')}`);
  const left = new Set(shut);
  for (const start of left) {
    left.delete(start); const strip = [start]; for (const at of strip) { const [x, y] = tileOf(at); for (const next of [key(x + 1, y), key(x - 1, y), key(x, y + 1), key(x, y - 1)]) if (left.delete(next)) strip.push(next); }
    const far = strip.some(at => { const [x, y] = tileOf(at); for (let dy = -STRIP.reach; dy <= STRIP.reach; dy += 1) for (let dx = -STRIP.reach; dx <= STRIP.reach; dx += 1) if (trees.has(key(x + dx, y + dy))) return false; return true; });
    if (far || strip.length > STRIP.tiles) throw new Error(`the wood cuts off ${strip.length} tiles at ${start}`);
  }
  return shut;
}
/**
 * Plants the wood. `close` closes the ground as the painter paints the trunks and answers with that map; without it a tree closes its whole tile.
 * The ground behind the wood is judged after that, because a person walks round a trunk at the edge.
 */
export async function growWood(map: MapDocumentV3, keep: KeepOff, close: (planted: MapDocumentV3) => MapDocumentV3 | Promise<MapDocumentV3> = planted => planted): Promise<GrownWood> {
  if (Object.values(map.cells).some(({ parts }) => parts?.some(({ slot, family }) => slot === 'forest' && family === KIND))) throw new Error('the burnt forest is already on the map');
  const wood = woodOf(map, keep), { trees, under } = wood, cells = { ...map.cells };
  for (const at of [...trees.keys(), ...under]) {
    const tree = trees.has(at), cell = cells[at]; if (cell === undefined) throw new Error(`${at} is not on the map`);
    if (cell.parts?.some(({ slot }) => slot === 'solid')) throw new Error(`${at} is closed in part already`);
    cells[at] = { ...cell, ...(tree ? { collision: 'force_block' as const, collisionReason: 'forest' } : {}), parts: [...cell.parts ?? [], { slot: 'forest', family: tree ? KIND : 'under' }] };
  }
  // What stands where the trees come goes, and so does what stands in the way below them. The ground stays as it is.
  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), dropped = map.objects.filter(({ layer, tileX, tileY }) => layer !== 'ground' && (trees.has(key(tileX, tileY)) || under.has(key(tileX, tileY))));
  const strange = dropped.filter(({ prefabId }) => !prefabs.get(prefabId)?.placements.every(({ assetName }) => /^prop_cf_(?:quay_(?:crown|sedge)|cinder_(?:blossom|column_cluster|detail)_?)/u.test(assetName))); if (strange.length > 0) throw new Error(`more than plants and stones would go: ${strange.map(({ id }) => id).join(', ')}`);
  const buried = map.landmarks.filter(({ tileX, tileY }) => trees.has(key(tileX, tileY))); if (buried.length > 0) throw new Error(`the wood would cover ${buried.map(({ id }) => id).join(', ')}`);
  const gone = new Set(dropped.map(({ id }) => id)), document = await close({ ...map, cells, objects: map.objects.filter(({ id }) => !gone.has(id)) }), behind = behindWood(map, document, wood);
  // A new list of cells, not a change of the old one: the walk remembers a map that it has seen.
  return { ...wood, dropped: [...gone], behind, document: { ...document, cells: { ...document.cells, ...Object.fromEntries([...behind].map(at => [at, { ...document.cells[at]!, collision: 'force_block' as const, collisionReason: BEHIND }])) } } };
}
