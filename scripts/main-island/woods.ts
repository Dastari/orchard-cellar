/**
 * The first dense woods of the main island, as a map change: dark pines behind the hill of the tower and east of it, and four mixed woods that shut a region
 * off. They stay for ever and nobody walks through them, but for thin paths below the crowns. The outlines are drawn by hand and frayed here; everything the
 * wood has to keep away from comes from the map and the rows of the day.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/woods.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it. Whole tiles are closed here; afterwards
 * `scripts/ground-pictures/paint.ts --map candidate-map.json --close FILE` paints the woods and opens the quarters of their edge that no trunk takes.
 * Refuses for every reason of scripts/map-change-make.ts: above all when a tile people walk to today is cut off.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRows, buildContentRegistry, wildKindOf, type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { countKinds, makeWoodRoom, type WoodRoom, type WoodRow } from '../../packages/studio/src/world-chunks/wood-room.js';
import { makeMapChange } from '../map-change-make.js';
import { rowPlaces, solidTiles } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';
import { createIslandWalker } from '../native-island-validation.js';
import { GroundPlan, inMainIsland, key, MAIN_PLACE } from './ground.js';

type Tile = readonly [x: number, y: number];
export interface Wood { readonly name: string; /** Kinds of trees; several of them take turns in large patches. */ readonly kinds: readonly string[]; readonly outline: readonly Tile[] }
export const WOODS: readonly Wood[] = [
  { name: 'behind the tower hill', kinds: ['pine'], outline: [[430, 376], [444, 377], [458, 376], [470, 379], [488, 376], [506, 380], [509, 394], [500, 399], [497, 390], [488, 384], [462, 383], [452, 390], [451, 405], [440, 409], [429, 403], [426, 390]] },
  { name: 'east of the tower hill', kinds: ['pine'], outline: [[500, 397], [512, 396], [533, 394], [542, 402], [543, 418], [533, 428], [512, 429], [502, 427], [494, 419], [499, 412], [494, 405]] },
  { name: 'behind the quarry', kinds: ['birch', 'mixed'], outline: [[342, 303], [358, 299], [376, 303], [390, 307], [391, 316], [376, 317], [362, 316], [346, 320], [338, 313]] },
  { name: 'between lake and moor', kinds: ['ash', 'mixed'], outline: [[446, 306], [456, 312], [466, 322], [470, 336], [462, 344], [454, 338], [452, 326], [444, 316]] },
  { name: 'south of the meadows', kinds: ['oak', 'mixed'], outline: [[326, 427], [338, 424], [350, 428], [363, 427], [361, 436], [358, 451], [348, 449], [338, 442], [328, 436]] },
  { name: 'south-west', kinds: ['mixed', 'oak'], outline: [[350, 497], [364, 500], [377, 505], [381, 516], [380, 527], [372, 533], [359, 533], [351, 527], [358, 520], [350, 512], [356, 504]] },
  { name: 'south-west, over the path', kinds: ['oak', 'mixed'], outline: [[384, 502], [398, 501], [404, 512], [404, 528], [396, 533], [385, 531], [382, 516]] },
];
/** Lines people walk, or will. A thin path runs below the crowns; beside the wider ones the wood stands back. */
export const WAYS: readonly { readonly room: 'road' | 'path' | 'thin'; readonly line: readonly Tile[] }[] = [
  { room: 'road', line: [[386, 400], [392, 401], [398, 402], [406, 402], [416, 405], [426, 412], [440, 415], [454, 420], [466, 421], [475, 419], [475, 416]] },
  { room: 'road', line: [[386, 400], [386, 408], [391, 418], [400, 430], [402, 442], [399, 456], [396, 468], [394, 480], [396, 492], [401, 500], [404, 502]] },
  { room: 'path', line: [[405, 324], [400, 321], [396, 316], [394, 308], [395, 302], [400, 300]] },
  { room: 'path', line: [[442, 322], [443, 332], [442, 342], [440, 349]] },
  { room: 'path', line: [[340, 361], [334, 368], [327, 380], [322, 394], [316, 408], [313, 420], [318, 430], [318, 446], [308, 454]] },
  { room: 'path', line: [[433, 316], [442, 322], [448, 334], [452, 348], [462, 353], [474, 355], [482, 351], [490, 352], [497, 348], [502, 342], [512, 343], [516, 352], [514, 366], [516, 380], [518, 392]] },
  { room: 'path', line: [[453, 356], [453, 365], [446, 371], [434, 372], [424, 377], [419, 388], [418, 398], [417, 405]] },
  { room: 'path', line: [[501, 440], [499, 434], [496, 428], [492, 422], [482, 421], [475, 419]] },
  { room: 'thin', line: [[395, 301], [386, 299], [376, 296], [360, 293], [342, 298], [326, 303]] },
  { room: 'thin', line: [[516, 380], [521, 387], [521, 396], [521, 414], [514, 424], [500, 428]] },
  { room: 'thin', line: [[521, 408], [513, 405], [506, 407]] },
  { room: 'thin', line: [[440, 415], [442, 405], [444, 394]] },
  { room: 'thin', line: [[396, 492], [384, 498], [380, 508], [382, 530], [366, 534], [348, 526], [348, 506], [346, 494]] },
  { room: 'thin', line: [[380, 508], [387, 513], [393, 518]] },
  { room: 'thin', line: [[381, 520], [374, 517], [366, 516]] },
  { room: 'thin', line: [[360, 293], [364, 301], [366, 309]] },
  { room: 'thin', line: [[448, 332], [454, 327], [459, 326]] },
  { room: 'thin', line: [[352, 405], [354, 420], [350, 430], [350, 438], [346, 450], [346, 467]] },
];
/** Glades: middle, half width, half height. */
export const GLADES: readonly (readonly [x: number, y: number, halfWidth: number, halfHeight: number])[] = [
  [521, 414, 5, 4], [444, 394, 3, 3], [506, 407, 3, 3], [366, 309, 4, 3], [459, 326, 3, 3], [350, 438, 3, 3], [366, 516, 5, 4], [393, 518, 4, 3],
  // At the edge, room for something to look at.
  [432, 411, 2, 2], [427, 377, 2, 2], [524, 392, 2, 2], [381, 497, 2, 2], [379, 511, 3, 3], [382, 533, 2, 2], [350, 505, 2, 2], [396, 487, 3, 3], [376, 297, 2, 2], [343, 300, 3, 3],
  // A bay round the mossy boulder.
  [361, 502, 2, 5],
];
/** Ground that other plans are drawn for. No wood of this change goes there. */
export const LEFT_OUT: readonly { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }[] = [{ minX: 411, minY: 430, maxX: 495, maxY: 500 }, { minX: 440, minY: 455, maxX: 575, maxY: 575 },
  // The head of the moor wall.
  { minX: 451, minY: 334, maxX: 478, maxY: 352 }];
const ROOM = { road: 4.5, path: 2.6, thin: .9 } as const, TENT_ROOM = 9, ROW_ROOM = 4, PLACE_ROOM = 7, BUILT_ROOM = 2, STONE_ROOM = 1, SHORE = 2;
/** Stones and herbs of the world: a map cannot move them, and nobody should lose them. */
const STAYS: ReadonlySet<string> = new Set(['rock_large', 'loose_stone', 'fallen_branch', 'wild_graveroot', 'wild_moonwort', 'cactus', 'fish_pool']);
/** A corner nobody could walk to any more becomes part of the wood, up to this many tiles. A larger one is a fault of the plan. */
const POCKET = 24;

const hash = (x: number, y: number, s: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (px: number, py: number, size: number, s: number): number => {
  const x = px / size, y = py / size, a = Math.floor(x), b = Math.floor(y), ease = (t: number) => t * t * (3 - 2 * t), mix = (p: number, q: number, t: number) => p + (q - p) * t;
  return mix(mix(hash(a, b, s), hash(a + 1, b, s), ease(x - a)), mix(hash(a, b + 1, s), hash(a + 1, b + 1, s), ease(x - a)), ease(y - b));
};
const inside = (outline: readonly Tile[], x: number, y: number): boolean => outline.reduce((is, [ax, ay], i) => { const [bx, by] = outline.at(i - 1)!; return ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !is : is; }, false);
/** Points along a softly bent line, one each half tile. */
export function bent(line: readonly Tile[]): readonly Tile[] {
  return line.slice(0, -1).flatMap((b, i) => {
    const a = line[i - 1] ?? b, c = line[i + 1]!, d = line[i + 2] ?? c, steps = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 2);
    return Array.from({ length: steps }, (_, k): Tile => { const t = k / steps, at = (n: 0 | 1) => .5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t); return [at(0), at(1)]; });
  });
}

export interface WoodPlan {
  /** Every tile of the woods: its kind of trees, or `under` for a path below the crowns. */ readonly cells: ReadonlyMap<string, string>;
  /** Tiles nobody could have walked to any more, now wood. */ readonly pockets: number;
}
export function planWoods(map: MapDocumentV3, tables: RowTables): WoodPlan {
  const plan = new GroundPlan(map);
  const free = new Set<string>(), under = new Set<string>();
  const round = (x: number, y: number, room: number, into = free): void => { for (let b = Math.floor(y - room); b <= y + room; b += 1) for (let a = Math.floor(x - room); a <= x + room; a += 1) if (Math.hypot(a + .5 - x, b + .5 - y) <= room + .3) into.add(key(a, b)); };
  for (const { room, line } of WAYS) for (const [x, y] of bent(line)) round(x + .5, y + .5, ROOM[room], room === 'thin' ? under : free);
  for (const [x, y, w, h] of GLADES) for (let b = y - h; b <= y + h; b += 1) for (let a = x - w; a <= x + w; a += 1) if (((a - x) / (w + .4)) ** 2 + ((b - y) / (h + .4)) ** 2 <= 1) free.add(key(a, b));
  // What belongs to somebody, and what somebody built.
  for (const { table, row, tileX, tileY } of rowPlaces(tables)) {
    if (table === 'world_resource') { if (STAYS.has(String(row.kind))) round(tileX + .5, tileY + .5, STONE_ROOM); } else if (table !== 'world_npc' && table !== 'player_position') round(tileX + .5, tileY + .5, table === 'homestead' ? TENT_ROOM : ROW_ROOM);
  }
  for (const { kind, tileX, tileY } of map.anchors) if (kind !== 'label') round(tileX + .5, tileY + .5, PLACE_ROOM);
  for (const { tileX, tileY, enabled } of map.landmarks) if (enabled) round(tileX + .5, tileY + .5, ROW_ROOM);
  const names = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title]));
  for (const { prefabId, tileX, tileY, enabled, layer } of map.objects) if (enabled && layer !== 'ground' && inMainIsland(tileX, tileY) && wildKindOf(names.get(prefabId) ?? '') === null) round(tileX + .5, tileY + .5, BUILT_ROOM);
  // Paving, trodden trails, ramps, and ground that is shut already.
  for (const [at, { feature, parts, collision, ledge }] of Object.entries(map.cells)) if (feature !== undefined || collision === 'force_block' || ledge === true || parts?.some(({ slot }) => slot !== 'surface') === true) { const [x, y] = at.split(',').map(Number) as [number, number]; if (inMainIsland(x, y)) round(x + .5, y + .5, 1); }
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of plan.transitions) for (const [x, y] of [[lowerTileX, lowerTileY], [upperTileX, upperTileY]] as const) if (inMainIsland(x, y)) round(x + .5, y + .5, 3);

  const wet = (x: number, y: number) => ['sea', 'fresh_water'].includes(plan.ground(x, y)) || plan.biome(x, y) === 'oasis_water';
  const near = (x: number, y: number, is: (a: number, b: number) => boolean, reach: number, up = reach, down = reach) => { for (let b = -up; b <= down; b += 1) for (let a = -reach; a <= reach; a += 1) if (is(x + a, y + b)) return true; return false; };
  /** Level green ground, away from water, from the foot of a wall and from its edge, where nothing keeps the wood off. */
  const known = new Map<string, boolean>(), fits = (x: number, y: number): boolean => { const at = key(x, y); let is = known.get(at); if (is === undefined) { const level = plan.level(x, y);
    is = !free.has(at) && ['grass', 'dry_grass'].includes(plan.ground(x, y)) && !near(x, y, (a, b) => wet(a, b) || plan.ground(a, b) === 'beach', SHORE) && !near(x, y, (a, b) => plan.level(a, b) !== level, 1, 2, 1) && !LEFT_OUT.some(area => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY); known.set(at, is); } return is; };
  const kindAt = (x: number, y: number): string | undefined => { const a = x + .5 + (noise(x, y, 5, 3) - .5) * 5, b = y + .5 + (noise(x, y, 5, 4) - .5) * 5, wood = WOODS.find(({ outline }) => inside(outline, a, b)); return wood?.kinds[Math.min(wood.kinds.length - 1, Math.floor(noise(x, y, 8, 13) * wood.kinds.length))]; };
  const cells = new Map<string, string>(), box = WOODS.flatMap(({ outline }) => outline), xs = box.map(([x]) => x), ys = box.map(([, y]) => y), all: Tile[] = [];
  for (let y = Math.min(...ys) - 4; y <= Math.max(...ys) + 4; y += 1) for (let x = Math.min(...xs) - 4; x <= Math.max(...xs) + 4; x += 1) all.push([x, y]);
  const at = (x: number, y: number) => cells.get(key(x, y)), tree = (x: number, y: number) => { const kind = at(x, y); return kind !== undefined && kind !== 'under'; };
  for (const [x, y] of all) { const kind = fits(x, y) && !under.has(key(x, y)) ? kindAt(x, y) : undefined; if (kind !== undefined) cells.set(key(x, y), kind); }
  // No gap of one tile that looks like a way, no single row, no lone tree.
  for (let pass = 0; pass < 3; pass += 1) for (const [x, y] of all) {
    const left = tree(x - 1, y), right = tree(x + 1, y), up = tree(x, y - 1), down = tree(x, y + 1);
    if (tree(x, y)) { if (!(left || right) || !(up || down)) cells.delete(key(x, y)); } else if (fits(x, y) && !under.has(key(x, y)) && (left && right || up && down)) cells.set(key(x, y), at(x - 1, y) ?? at(x, y - 1) ?? at(x + 1, y)!);
  }
  // A corner that the wood shuts off becomes wood.
  const reach = (closed: boolean): ReadonlySet<string> => {
    const { walk } = createIslandWalker(closed ? withWoods(map, cells) : map), { minX, minY, maxX, maxY, arrival } = MAIN_PLACE, seen = new Set([key(arrival.tileX, arrival.tileY)]), queue: Tile[] = [[arrival.tileX, arrival.tileY]];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = key(x + a, y + b); if (seen.has(next) || x + a < minX || x + a > maxX || y + b < minY || y + b > maxY || !walk(x, y, a, b)) continue; seen.add(next); queue.push([x + a, y + b]); }
    return seen;
  };
  const before = reach(false), solid = solidTiles(map); let pockets = 0;
  for (let round_ = 0; round_ < 3; round_ += 1) {
    const after = reach(true), lost = new Set([...before].filter(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return !after.has(tile) && !tree(x, y) && !solid(x, y); })); if (lost.size === 0) break;
    let filled = 0;
    while (lost.size > 0) {
      const first = lost.values().next().value!, pocket: Tile[] = [first.split(',').map(Number) as unknown as Tile]; lost.delete(first);
      for (const [x, y] of pocket) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) if (lost.delete(key(x + a, y + b))) pocket.push([x + a, y + b]);
      if (pocket.length > POCKET) throw new Error(`the woods shut off ${pocket.length} tiles around ${pocket[0]!.join()}`);
      for (const [x, y] of pocket) { cells.set(key(x, y), [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([a, b]) => at(x + a!, y + b!)).find(kind => kind !== undefined && kind !== 'under') ?? WOODS[0]!.kinds[0]!); filled += 1; }
    }
    pockets += filled;
  }
  // A thin path lies below the crowns wherever trees stand close on both sides of it.
  for (const name of under) { const [x, y] = name.split(',').map(Number) as [number, number]; if (!free.has(name) && plan.ground(x, y) !== 'beach' && !wet(x, y) && ([[1, 0], [0, 1]] as const).some(([a, b]) => [1, 2].some(d => tree(x - a * d, y - b * d)) && [1, 2].some(d => tree(x + a * d, y + b * d)))) cells.set(name, 'under'); }
  return { cells, pockets };
}
/** The map with these woods, their ground closed tile by tile. */
export function withWoods(map: MapDocumentV3, woods: ReadonlyMap<string, string>): MapDocumentV3 {
  const cells = { ...map.cells };
  for (const [at, family] of woods) { const { parts = [], ...rest } = cells[at] ?? {}, own: CellPart = { slot: 'forest', family }; cells[at] = { ...rest, ...(family === 'under' ? {} : { collision: 'force_block', collisionReason: WOOD_REASON }), parts: [...parts.filter(({ slot }) => slot !== 'forest'), own] }; }
  return { ...map, cells };
}

export function plantWoods(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry): { readonly document: MapDocumentV3; readonly plan: WoodPlan; readonly room: WoodRoom } {
  const plan = planWoods(map, tables), room = makeWoodRoom(withWoods(map, plan.cells), registry, (tables.world_resource ?? []) as unknown as readonly WoodRow[]);
  return { document: room.document, plan, room };
}

export function main(words: readonly string[]): void {
  const { contentRows } = JSON.parse(readFileSync(join(resolve(words[0] ?? ''), 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  let made: ReturnType<typeof plantWoods> | undefined;
  const xs = WOODS.flatMap(({ outline }) => outline.map(([x]) => x)), ys = WOODS.flatMap(({ outline }) => outline.map(([, y]) => y));
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: Math.min(...xs) - 8, minY: Math.min(...ys) - 8, maxX: Math.max(...xs) + 8, maxY: Math.max(...ys) + 8 },
    // Every glade in the middle of a wood can be reached over its path.
    reaches: GLADES.slice(0, 8).map(([x, y]) => [x, y]),
    change: (map, tables) => (made = plantWoods(map, tables, registry)).document,
    says: () => { const { plan: { cells, pockets }, room: { gone, moves, left } } = made!, trees = [...cells.values()].filter(kind => kind !== 'under');
      return [`the woods: ${trees.length} tiles with trees (${countKinds(trees.map(kind => ({ kind })))}), ${cells.size - trees.length} tiles of path below the crowns; ${pockets} of the trees fill corners that would have been shut off`,
        `off the map: ${countKinds(gone.filter(({ of }) => of === 'world'))}; drawn or small growth ${gone.filter(({ of }) => of !== 'world').length}`, `ore that finds another place: ${countKinds(moves) || 'none'}`,
        ...left.map(({ kind, tileX, tileY }) => `NEEDS A DECISION: ${kind} at ${tileX},${tileY}`)].join('\n'); } });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
