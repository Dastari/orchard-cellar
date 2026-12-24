/**
 * The first dense woods of the main island, as a map change: dark pines behind the hill of the tower and east of it, five mixed woods that shut a region
 * off, and old giants in the south-east with wide open ways between them. They stay for ever and nobody walks through them, but for thin paths below the crowns. The outlines are drawn by hand and frayed here; everything the
 * wood has to keep away from comes from the map and the rows of the day.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/woods.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it. The ground is closed as the painter paints
 * the trunks: what the painter said is kept in <directory>/forest-edges.json, so a second run is quick.
 * `scripts/willowharbour-village/publish.ts --change woods` runs this against a world, with a dry run and an undo. The map needs its pictures at once
 * (`scripts/ground-pictures/paint.ts`): until then its trees are walls that nobody sees. Plants people can stand in (`--change hides`) come after it;
 * those that stand here already and would be swallowed go.
 * Refuses for every reason of scripts/map-change-make.ts: above all when a tile people walk to today is cut off.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, isPlantedFruitTreeId, parseMapDocumentV3, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, wildKindOf, type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { woodPainter, woodSquares } from '@orchard/engine/map-painting/wood-pictures';
import { countKinds, makeWoodRoom, type WoodRoom, type WoodRow } from '../../packages/studio/src/world-chunks/wood-room.js';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, writeEdges } from '../ground-pictures/forest.js';
import { terrainOf } from '../ground-pictures/paint.js';
import { makeMapChange } from '../map-change-make.js';
import { isBoat, isWildAnimal, NEEDS_NO_GROUND, rowPlaces, solidTiles } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { createIslandWalker } from '../native-island-validation.js';
import { GroundPlan, inMainIsland, key, MAIN_PLACE } from './ground.js';
import { FRAME as TOWER_HILL } from './tower-hill.js';

type Tile = readonly [x: number, y: number];
export interface Wood { readonly name: string; /** Kinds of trees; several of them take turns in large patches. */ readonly kinds: readonly string[]; /** A lower kind, where open ground lies close behind the trees: they would hide it. */ readonly lower?: string; /** Nothing keeps a hole open in it: small stones and rocks go. */ readonly closed?: true; /** How far its edge wanders, in tiles; 5 when it does not say. A narrow belt wanders less, or it would have gaps. */ readonly fray?: number; readonly outline: readonly Tile[] }
/** Old giants, and dark pines beside the ways. */
const OLD = { kinds: ['pine_old'], lower: 'pine' } as const;
export const WOODS: readonly Wood[] = [
  { name: 'behind the tower hill', kinds: ['pine'], outline: [[430, 376], [444, 377], [458, 376], [470, 379], [488, 376], [506, 380], [509, 394], [500, 399], [497, 390], [488, 384], [462, 383], [452, 390], [451, 405], [440, 409], [429, 403], [426, 390]] },
  { name: 'east of the tower hill', kinds: ['pine'], outline: [[500, 397], [512, 396], [533, 394], [542, 402], [543, 418], [533, 428], [512, 429], [502, 427], [494, 419], [499, 412], [494, 405]] },
  { name: 'behind the quarry', kinds: ['birch', 'mixed'], outline: [[342, 303], [358, 299], [376, 303], [390, 307], [391, 316], [376, 317], [362, 316], [346, 320], [338, 313]] },
  { name: 'between lake and moor', kinds: ['ash', 'mixed'], outline: [[446, 306], [456, 312], [466, 322], [470, 336], [462, 344], [454, 338], [452, 326], [444, 316]] },
  { name: 'south of the meadows', kinds: ['oak', 'mixed'], outline: [[326, 427], [338, 424], [350, 428], [363, 427], [361, 436], [358, 451], [348, 449], [338, 442], [328, 436]] },
  { name: 'south-west', kinds: ['mixed', 'oak'], outline: [[350, 497], [364, 500], [377, 505], [381, 516], [380, 527], [372, 533], [359, 533], [351, 527], [358, 520], [350, 512], [356, 504]] },
  { name: 'south-west, over the path', kinds: ['oak', 'mixed'], outline: [[384, 502], [398, 501], [404, 512], [404, 528], [396, 533], [385, 531], [382, 516]] },
  { name: 'old trees north of the open way', ...OLD, outline: [[508, 461], [513, 456], [523, 454], [531, 456], [533, 462], [531, 466], [523, 467], [515, 465], [509, 467]] },
  { name: 'old trees east of the glade', ...OLD, outline: [[540, 457], [549, 458], [557, 465], [560, 474], [559, 486], [553, 491], [551, 483], [547, 473], [541, 467]] },
  { name: 'old trees at the pond', ...OLD, closed: true, outline: [[507, 482], [514, 479], [524, 480], [536, 479], [541, 484], [543, 497], [541, 504], [527, 514], [514, 513], [504, 506], [503, 499], [509, 494]] },
  { name: 'old trees in the south', ...OLD, outline: [[488, 508], [496, 510], [503, 514], [509, 522], [510, 527], [506, 535], [494, 543], [478, 544], [466, 541], [463, 529], [468, 524], [476, 526], [483, 524], [486, 518]] },
  { name: 'old trees below the southern hill', ...OLD, outline: [[452, 502], [463, 502], [470, 507], [466, 514], [458, 511], [448, 505]] },
];
/** Lines people walk, or will. A thin path runs below the crowns; beside the wider ones the wood stands back. */
export interface Way { readonly room: 'road' | 'open' | 'path' | 'thin'; /** No wild tree on it, nor on so many rows south of it, where a crown would hide it. */ readonly clear?: number; readonly line: readonly Tile[] }
export const WAYS: readonly Way[] = [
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
  // Between the old trees in the south-east. Crowns hide eight or nine rows behind their trunks, so the wood stands further back from the south of a way.
  { room: 'road', clear: 1, line: [[479, 498], [478.6, 502], [478, 508], [478, 514]] },
  { room: 'path', clear: 1, line: [[434, 501], [444, 502], [456, 501], [466, 502], [474, 508], [478, 514]] },
  { room: 'path', clear: 1, line: [[478, 514], [484, 508], [492, 500], [493, 484], [496, 470], [498, 458], [499, 450]] },
  { room: 'open', clear: 5, line: [[497, 473], [510, 471], [524, 471], [536, 470], [543, 473], [547, 481], [547, 488], [551, 493], [557, 497]] },
  { room: 'open', clear: 2, line: [[528, 470], [534, 467], [537, 460], [537, 452], [531, 445]] },
  { room: 'open', clear: 5, line: [[492, 500], [499, 504], [506, 510], [512, 516], [519, 520]] },
  { room: 'path', clear: 1, line: [[478, 514], [484, 521], [488, 527], [486, 533]] },
  { room: 'path', clear: 1, line: [[474, 508], [470, 518], [462, 520], [452, 512], [444, 509]] },
];
/** Glades: middle, half width, half height. */
export const GLADES: readonly (readonly [x: number, y: number, halfWidth: number, halfHeight: number])[] = [
  [521, 414, 5, 4], [444, 394, 3, 3], [506, 407, 3, 3], [366, 309, 4, 3], [459, 326, 3, 3], [350, 438, 3, 3], [366, 516, 5, 4], [393, 518, 4, 3],
  // At the edge, room for something to look at.
  [432, 411, 2, 2], [427, 377, 2, 2], [524, 392, 2, 2], [381, 497, 2, 2], [379, 511, 3, 3], [382, 533, 2, 2], [350, 505, 2, 2], [396, 487, 3, 3], [376, 297, 2, 2], [343, 300, 3, 3],
  // A bay round the mossy boulder.
  [361, 502, 2, 5],
  // The open glades of the south-east.
  [524, 471, 5, 4], [537, 463, 4, 3], [547, 488, 4, 4], [486, 533, 4, 3], [478, 516, 7, 7],
];
/** Drawn rocks that a closed wood would swallow: they lie at the glade beside it. */
export const ROCKS: Readonly<Record<string, Tile>> = { 'main-island-rock-538-489': [543, 490], 'main-island-rock-532-490': [544, 492], 'main-island-rock-535-491': [550, 484] };
/** Ground that other plans are drawn for. No wood of this change goes there. */
export const LEFT_OUT: readonly { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }[] = [{ minX: 411, minY: 430, maxX: 495, maxY: 500 },
  // The head of the moor wall.
  { minX: 451, minY: 334, maxX: 478, maxY: 352 },
  // The hill of the mage tower.
  TOWER_HILL];
/** One planting: its woods, and what they keep open. `shore`: tiles between the trees and a beach. */
export interface WoodScheme {
  readonly woods: readonly Wood[]; readonly ways: readonly Way[]; readonly glades: typeof GLADES; readonly rocks: typeof ROCKS; readonly leftOut: typeof LEFT_OUT; readonly shore: number;
  /** What the line of the report calls it. */ readonly label: string;
}
/** Tiles between the trees and the water. */
const SHORE = 2;
export const FIRST_WOODS: WoodScheme = { woods: WOODS, ways: WAYS, glades: GLADES, rocks: ROCKS, leftOut: LEFT_OUT, shore: SHORE, label: 'the woods' };
const isLeftOut = ({ leftOut }: WoodScheme, x: number, y: number): boolean => leftOut.some(area => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY);
const ROOM = { road: 4.5, open: 3.4, path: 2.6, thin: .9 } as const, TENT_ROOM = 9, ROW_ROOM = 4, PLACE_ROOM = 7, BUILT_ROOM = 2, STONE_ROOM = 1, HERD_ROOM = 4;
/** Animals that keep together around their home. */
const HERDS: ReadonlySet<string> = new Set(['pig', 'cow', 'sheep', 'capybara', 'chicken', 'rooster']);
/** Stones and herbs of the world: a map cannot move them, and nobody should lose them. */
const STAYS: ReadonlySet<string> = new Set(['rock_large', 'loose_stone', 'fallen_branch', 'wild_graveroot', 'wild_moonwort', 'cactus', 'fish_pool', 'tree_apple', 'tree_pear', 'tree_peach', 'tree_cherry']);
/** Plants people can stand in. A wood takes those it would swallow. */
const HIDE = /^prop_hide_/u;
/** Rocks that a closed wood takes with it. */
const TAKES: ReadonlySet<string> = new Set(['rock_large', 'loose_stone', 'fallen_branch']);
/** A corner nobody could walk to any more becomes part of the wood, up to this many tiles. A larger one is a fault of the plan. */
const POCKET = 24;

const hash = (x: number, y: number, s: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (px: number, py: number, size: number, s: number): number => {
  const x = px / size, y = py / size, a = Math.floor(x), b = Math.floor(y), ease = (t: number) => t * t * (3 - 2 * t), mix = (p: number, q: number, t: number) => p + (q - p) * t;
  return mix(mix(hash(a, b, s), hash(a + 1, b, s), ease(x - a)), mix(hash(a, b + 1, s), hash(a + 1, b + 1, s), ease(x - a)), ease(y - b));
};
const inside = (outline: readonly Tile[], x: number, y: number): boolean => outline.reduce((is, [ax, ay], i) => { const [bx, by] = outline.at(i - 1)!; return ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !is : is; }, false);
const isInClosed = ({ woods }: WoodScheme, x: number, y: number): boolean => woods.some(({ closed, outline }) => closed === true && inside(outline, x + .5, y + .5));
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
export function planWoods(map: MapDocumentV3, tables: RowTables, scheme: WoodScheme = FIRST_WOODS): WoodPlan {
  const plan = new GroundPlan(map), { woods, ways, glades, shore } = scheme, inClosed = (x: number, y: number) => isInClosed(scheme, x, y), leftOut = (x: number, y: number) => isLeftOut(scheme, x, y);
  const free = new Set<string>(), under = new Set<string>();
  const round = (x: number, y: number, room: number, into = free): void => { for (let b = Math.floor(y - room); b <= y + room; b += 1) for (let a = Math.floor(x - room); a <= x + room; a += 1) if (Math.hypot(a + .5 - x, b + .5 - y) <= room + .3) into.add(key(a, b)); };
  for (const { room, line } of ways) for (const [x, y] of bent(line)) round(x + .5, y + .5, ROOM[room], room === 'thin' ? under : free);
  for (const [x, y, w, h] of glades) for (let b = y - h; b <= y + h; b += 1) for (let a = x - w; a <= x + w; a += 1) if (((a - x) / (w + .4)) ** 2 + ((b - y) / (h + .4)) ** 2 <= 1) free.add(key(a, b));
  // What belongs to somebody, and what somebody built.
  for (const { table, row, tileX, tileY } of rowPlaces(tables)) {
    if (table === 'world_resource') { if (STAYS.has(String(row.kind)) && !(TAKES.has(String(row.kind)) && inClosed(tileX, tileY))) round(tileX + .5, tileY + .5, String(row.kind).startsWith('tree_') ? 0 : STONE_ROOM); } else if (table !== 'world_npc' && table !== 'player_position') round(tileX + .5, tileY + .5, table === 'homestead' ? TENT_ROOM : ROW_ROOM);
  }
  for (const { kind, tileX, tileY } of map.anchors) if (kind !== 'label') round(tileX + .5, tileY + .5, PLACE_ROOM);
  for (const { tileX, tileY, enabled } of map.landmarks) if (enabled) round(tileX + .5, tileY + .5, ROW_ROOM);
  const names = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title]));
  for (const { prefabId, tileX, tileY, enabled, layer } of map.objects) if (enabled && layer !== 'ground' && inMainIsland(tileX, tileY) && wildKindOf(names.get(prefabId) ?? '') === null && !HIDE.test(names.get(prefabId) ?? '') && !inClosed(tileX, tileY)) round(tileX + .5, tileY + .5, BUILT_ROOM);
  // Paving, trodden trails, ramps, and ground that is shut already.
  for (const [at, { feature, parts, collision, ledge }] of Object.entries(map.cells)) if (feature !== undefined || collision === 'force_block' || ledge === true || parts?.some(({ slot }) => slot !== 'surface') === true) { const [x, y] = at.split(',').map(Number) as [number, number]; if (inMainIsland(x, y)) round(x + .5, y + .5, 1); }
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of plan.transitions) for (const [x, y] of [[lowerTileX, lowerTileY], [upperTileX, upperTileY]] as const) if (inMainIsland(x, y)) round(x + .5, y + .5, 3);

  const wet = (x: number, y: number) => ['sea', 'fresh_water'].includes(plan.ground(x, y)) || plan.biome(x, y) === 'oasis_water';
  const near = (x: number, y: number, is: (a: number, b: number) => boolean, reach: number, up = reach, down = reach) => { for (let b = -up; b <= down; b += 1) for (let a = -reach; a <= reach; a += 1) if (is(x + a, y + b)) return true; return false; };
  /** Level green ground, away from water, from the foot of a wall and from its edge, where nothing keeps the wood off. */
  const known = new Map<string, boolean>(), fits = (x: number, y: number): boolean => { const at = key(x, y); let is = known.get(at); if (is === undefined) { const level = plan.level(x, y);
    is = !free.has(at) && ['grass', 'dry_grass'].includes(plan.ground(x, y)) && !near(x, y, wet, SHORE) && !near(x, y, (a, b) => plan.ground(a, b) === 'beach', shore) && !near(x, y, (a, b) => plan.level(a, b) !== level, 1, 2, 1) && !leftOut(x, y); known.set(at, is); } return is; };
  const kindAt = (x: number, y: number): string | undefined => { const a = noise(x, y, 5, 3) - .5, b = noise(x, y, 5, 4) - .5, wood = woods.find(({ outline, fray = 5 }) => inside(outline, x + .5 + a * fray, y + .5 + b * fray)); return wood?.kinds[Math.min(wood.kinds.length - 1, Math.floor(noise(x, y, 8, 13) * wood.kinds.length))]; };
  /** No map may wall a living thing in. Herds keep a clearing around their home, and a trail leads out of it, and out from under whoever stands deep in a
   * wood to be. The closed wood stays closed: there the publication waits until they have gone. */
  const wooded = (x: number, y: number) => fits(x, y) && !under.has(key(x, y)) && kindAt(x, y) !== undefined;
  const trail = (start: Tile, own: ReadonlySet<string>, least: number): void => {
    const from = new Map<string, Tile | null>([[key(...start), null]]), queue: Tile[] = [start], way: Tile[] = [];
    for (const [x, y] of queue) {
      if (!wooded(x, y) && !own.has(key(x, y))) { for (let at: Tile | null = [x, y]; at !== null; at = from.get(key(...at)) ?? null) way.push(at); break; }
      for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next: Tile = [x + a, y + b]; if (!from.has(key(...next)) && !inClosed(...next) && plan.level(...next) === plan.level(x, y)) { from.set(key(...next), [x, y]); queue.push(next); } }
    }
    if (way.length > least) for (const [x, y] of way) round(x + .5, y + .5, ROOM.thin, under);
  };
  const living = rowPlaces(tables).filter(({ table, row }) => (table === 'world_npc' || table === 'player_position') && !isBoat(row) && !NEEDS_NO_GROUND.has(String(row.kind)));
  for (const { row } of living) if (isWildAnimal(row)) {
    const x = Math.floor(Number(row.homeX) / TILE_SIZE_FIXED), y = Math.floor(Number(row.homeY) / TILE_SIZE_FIXED), clearing = new Set<string>(); if (!wooded(x, y) || inClosed(x, y)) continue;
    round(x + .5, y + .5, HERDS.has(String(row.kind)) ? HERD_ROOM : 1, clearing); for (const at of clearing) free.add(at);
    known.clear(); trail([x, y], clearing, 0);
  }
  // A wild animal with an open tile beside it goes there by itself.
  for (const { row, tileX, tileY } of living) if (wooded(tileX, tileY) && !inClosed(tileX, tileY)) trail([tileX, tileY], new Set(), isWildAnimal(row) ? 2 : 0);

  const cells = new Map<string, string>(), box = woods.flatMap(({ outline }) => outline), xs = box.map(([x]) => x), ys = box.map(([, y]) => y), all: Tile[] = [];
  for (let y = Math.min(...ys) - 4; y <= Math.max(...ys) + 4; y += 1) for (let x = Math.min(...xs) - 4; x <= Math.max(...xs) + 4; x += 1) all.push([x, y]);
  const at = (x: number, y: number) => cells.get(key(x, y)), tree = (x: number, y: number) => { const kind = at(x, y); return kind !== undefined && kind !== 'under'; };
  for (const [x, y] of all) { const kind = fits(x, y) && !under.has(key(x, y)) ? kindAt(x, y) : undefined; if (kind !== undefined) cells.set(key(x, y), kind); }
  // No gap of one tile that looks like a way, no single row, no lone tree.
  for (let pass = 0; pass < 3; pass += 1) for (const [x, y] of all) {
    const left = tree(x - 1, y), right = tree(x + 1, y), up = tree(x, y - 1), down = tree(x, y + 1);
    if (tree(x, y)) { if (!(left || right) || !(up || down)) cells.delete(key(x, y)); } else if (fits(x, y) && !under.has(key(x, y)) && (left && right || up && down)) cells.set(key(x, y), at(x - 1, y) ?? at(x, y - 1) ?? at(x + 1, y)!);
  }
  // Lower trees where somebody walks close behind them, or beside them.
  const behind = [...Array.from({ length: 8 }, (_, i) => [-2, -1, 0, 1, 2].map((a): Tile => [a, -i - 1])).flat(), [-2, 0], [-1, 0], [1, 0], [2, 0]] as const;
  for (const [tile, kind] of [...cells].filter(([tile, kind]) => { const lower = woods.find(({ kinds }) => kinds.includes(kind))?.lower; const [x, y] = tile.split(',').map(Number) as [number, number]; return lower !== undefined && behind.some(([a, b]) => at(x + a, y + b) === undefined); })) cells.set(tile, woods.find(({ kinds }) => kinds.includes(kind))!.lower!);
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
      for (const [x, y] of pocket) { cells.set(key(x, y), [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([a, b]) => at(x + a!, y + b!)).find(kind => kind !== undefined && kind !== 'under') ?? woods[0]!.kinds[0]!); filled += 1; }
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

/** Wild trees on the open ways step aside, up to this many tiles; where no place is free they go. */
const ASIDE = 16;
interface Planted { readonly document: MapDocumentV3; readonly plan: WoodPlan; readonly room: WoodRoom; /** Wild trees that found a place beside a way. */ readonly aside: number; /** Plants to stand in that went. */ readonly hides: number }
export function plantWoods(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, scheme: WoodScheme = FIRST_WOODS): Planted {
  const { ways, rocks } = scheme, inClosed = (x: number, y: number) => isInClosed(scheme, x, y), leftOut = (x: number, y: number) => isLeftOut(scheme, x, y), plan = planWoods(map, tables, scheme), placed = new Map((map.resourcePlacements ?? []).map(entry => [entry.id, entry])), ground = new GroundPlan(map), solid = solidTiles(map);
  const rows = ((tables.world_resource ?? []) as unknown as readonly WoodRow[]).map(row => { const to = placed.get(String(row.id)); return to === undefined ? row : { ...row, kind: to.kind ?? row.kind, tileX: to.tileX, tileY: to.tileY }; });
  const closed = (x: number, y: number) => { const kind = plan.cells.get(key(x, y)); return kind !== undefined && kind !== 'under'; };
  const hidePrefabs = new Set(map.prefabs.filter(({ placements }) => HIDE.test(placements[0]?.assetName ?? '')).map(({ id }) => id)), kept = map.objects.filter(({ prefabId, tileX, tileY }) => !hidePrefabs.has(prefabId) || ![-1, 0, 1].some(b => [-1, 0, 1].some(a => closed(tileX + a, tileY + b))));
  const room = makeWoodRoom({ ...withWoods(map, plan.cells), objects: kept.map(object => { const to = rocks[object.id]; return to === undefined ? object : { ...object, tileX: to[0], tileY: to[1] }; }) }, registry, rows);
  const taken = room.left.filter(({ of, kind, tileX, tileY }) => of === 'world' && TAKES.has(kind) && inClosed(tileX, tileY)), hidden = new Set([...room.document.generatedSuppressions, ...taken.map(({ id }) => `resource-${id}`)]);
  const clear = new Set<string>(); for (const { clear: south, room: wide, line } of ways) if (south !== undefined) for (const [x, y] of bent(line)) { const half = wide === 'path' ? 1.6 : 2.6; for (let b = Math.floor(y - half); b <= y + half + south; b += 1) for (let a = Math.floor(x - half); a <= x + half; a += 1) if (Math.hypot(a - x, b > y ? Math.max(0, b - y - south) : y - b) <= half) clear.add(key(a, b)); }
  // Room for a tree: level green ground, nothing beside it.
  const full = new Set<string>(), fill = (x: number, y: number, by: number) => { for (let b = -by; b <= by; b += 1) for (let a = -by; a <= by; a += 1) full.add(key(x + a, y + b)); };
  for (const { table, tileX, tileY } of rowPlaces(tables)) if (table !== 'world_resource') fill(tileX, tileY, 3);
  for (const { id, tileX, tileY, spaceId = 0 } of rows) if (spaceId === 0 && !hidden.has(`resource-${String(id)}`)) fill(tileX, tileY, 1);
  for (const { tileX, tileY, enabled, layer } of room.document.objects) if (enabled && layer !== 'ground') fill(tileX, tileY, 1);
  for (const { tileX, tileY } of [...map.anchors, ...map.landmarks]) fill(tileX, tileY, 3);
  const free = (x: number, y: number) => ['grass', 'dry_grass'].includes(ground.ground(x, y)) && !full.has(key(x, y)) && !clear.has(key(x, y)) && !solid(x, y) && map.cells[key(x, y)]?.feature === undefined && !leftOut(x, y)
    && [-1, 0, 1].every(b => [-1, 0, 1].every(a => !closed(x + a, y + b) && ground.level(x + a, y + b) === ground.level(x, y))) && ground.level(x, y - 2) === ground.level(x, y);
  const gone = [...room.gone, ...taken]; for (const { of, id } of gone) if (of === 'world') placed.delete(id); let aside = 0;
  const near = Array.from({ length: (2 * ASIDE + 1) ** 2 }, (_, i): Tile => [i % (2 * ASIDE + 1) - ASIDE, Math.floor(i / (2 * ASIDE + 1)) - ASIDE]).map((at): readonly [number, Tile] => [Math.hypot(...at) * (.6 + hash(...at, 21) * .8), at]).sort(([a], [b]) => a - b).map(([, at]) => at);
  for (const row of [...rows].sort((a, b) => Number(a.tileY) - Number(b.tileY) || Number(a.tileX) - Number(b.tileX))) {
    const { kind, tileX, tileY, spaceId = 0 } = row, id = String(row.id); if (spaceId !== 0 || !/^tree_/u.test(kind) || STAYS.has(kind) || !clear.has(key(tileX, tileY)) || leftOut(tileX, tileY) || hidden.has(`resource-${id}`)) continue;
    const to = near.find(([a, b]) => free(tileX + a, tileY + b)), was = placed.get(id);
    if (to === undefined) { hidden.add(`resource-${id}`); placed.delete(id); gone.push({ of: 'world', id, kind, tileX, tileY }); continue; }
    const [x, y] = [tileX + to[0], tileY + to[1]]; fill(x, y, 1); aside += 1; placed.set(id, { ...was, id, originTileX: was?.originTileX ?? tileX, originTileY: was?.originTileY ?? tileY, tileX: x, tileY: y });
  }
  return { plan, aside, hides: map.objects.length - kept.length, room: { ...room, gone, left: room.left.filter(thing => !taken.includes(thing)) }, document: { ...room.document, generatedSuppressions: [...hidden].sort(), resourcePlacements: [...placed.values()].sort((a, b) => a.id < b.id ? -1 : 1) } };
}

/** The ground of the island closed as the painter paints the trunks. `directory` keeps what the painter said. */
export async function closeAsPainted(map: MapDocumentV3, contentRows: readonly ContentDefinitionRow[] | null, directory: string, { woods }: WoodScheme = FIRST_WOODS): Promise<MapDocumentV3> {
  // Only the squares its trees reach: the ground of the other woods is closed already.
  const xs = woods.flatMap(({ outline }) => outline.map(([x]) => x)), ys = woods.flatMap(({ outline }) => outline.map(([, y]) => y)), REACH = 16;
  const minX = Math.max(MAIN_PLACE.minX, Math.min(...xs) - REACH), minY = Math.max(MAIN_PLACE.minY, Math.min(...ys) - REACH), maxX = Math.min(MAIN_PLACE.maxX, Math.max(...xs) + REACH), maxY = Math.min(MAIN_PLACE.maxY, Math.max(...ys) + REACH), here = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }) => squareX * 16 + 16 > minX && squareX * 16 <= maxX && squareY * 16 + 16 > minY - 16 && squareY * 16 <= maxY;
  const terrain = terrainOf(map, contentRows === null ? null : [...contentRows]), squares = woodSquares(terrain), edges = { ...readEdges(directory) }, missing = squares.filter(square => here(square) && edges[square.key] === undefined);
  if (missing.length > 0) { const { square: paint } = woodPainter(await woodSets(woodKinds(terrain))); for (const square of missing) edges[square.key] = paint(square)?.edges ?? []; writeEdges(directory, edges); }
  return withCells(map, groundToClose(map.cells, terrain, squares, edges, here));
}

/** The painter draws trunks past the edge of the plan. A wild tree whose tile such a trunk closes goes too, like those inside the wood; anything else
 * that is blocked stays for somebody to decide. */
export function takeTreesUnderTrunks(before: MapDocumentV3, map: MapDocumentV3, tables: RowTables): { readonly document: MapDocumentV3; readonly gone: WoodRoom['gone'] } {
  const { minX, minY, maxX, maxY, arrival } = MAIN_PLACE, kinds = new Map((tables.world_resource ?? []).map(row => [String(row.id), String(row.kind)]));
  const gone = rowsUnderMapChange(before, map, { world_resource: tables.world_resource ?? [] }, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.flatMap(({ key: id, fate, tileX, tileY }) => {
    // Closed whole, or only the quarters that the trunk fills.
    const kind = kinds.get(id) ?? '', cell = map.cells[key(tileX, tileY)], closed = cell?.collisionReason === WOOD_REASON || cell?.parts?.some(({ slot }) => slot === 'solid') === true;
    return fate === 'blocked' && closed && /^tree_/u.test(kind) && !STAYS.has(kind) && !isPlantedFruitTreeId(BigInt(id)) ? [{ of: 'world' as const, id, kind, tileX, tileY }] : []; });
  if (gone.length === 0) return { document: map, gone };
  const ids = new Set(gone.map(({ id }) => id));
  return { gone, document: { ...map, generatedSuppressions: [...map.generatedSuppressions, ...gone.map(({ id }) => `resource-${id}`)].sort(), resourcePlacements: (map.resourcePlacements ?? []).filter(({ id }) => !ids.has(id)) } };
}

export async function main(words: readonly string[], scheme: WoodScheme = FIRST_WOODS): Promise<void> {
  const directory = resolve(words[0] ?? ''), rows = words.indexOf('--rows'); if (rows < 0 || words[rows + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null; mapRow: { documentJson: string } }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[rows + 1]!), 'utf8')) as { tables: RowTables }, landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const base = parseMapDocumentV3(mapRow.documentJson, landmarks), { document, plan: { cells, pockets }, room: { gone: inside, moves, left }, aside, hides } = plantWoods(base, tables, registry, scheme);
  const { document: target, gone: edge } = takeTreesUnderTrunks(base, await closeAsPainted(parseMapDocumentV3(JSON.stringify(document), landmarks), contentRows, directory, scheme), tables), gone = [...inside, ...edge];
  const xs = scheme.woods.flatMap(({ outline }) => outline.map(([x]) => x)), ys = scheme.woods.flatMap(({ outline }) => outline.map(([, y]) => y)), trees = [...cells].filter(([, kind]) => kind !== 'under');
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: Math.min(...xs) - 8, minY: Math.min(...ys) - 8, maxX: Math.max(...xs) + 8, maxY: Math.max(...ys) + 8 }, change: () => target,
    // Every glade in the middle of a wood can be reached. Behind a trunk a corner may stay open that nobody gets to.
    reaches: scheme.glades.filter(([, , width, height]) => width > 2 && height > 2).map(([x, y]) => [x, y]), closes: () => trees.map(([at]) => at.split(',').map(Number) as unknown as Tile),
    says: () => {
      const hidden = new Set((JSON.parse(mapRow.documentJson) as MapDocumentV3).generatedSuppressions);
      const all = (tables.world_resource ?? []).filter(row => Number(row.spaceId ?? 0) === 0 && /^tree_/u.test(String(row.kind)) && inMainIsland(Number(row.tileX), Number(row.tileY)) && !hidden.has(`resource-${String(row.id)}`)).length, felled = gone.filter(({ of, kind }) => of === 'world' && kind.startsWith('tree_')).length;
      return [`${scheme.label}: ${trees.length} tiles with trees (${countKinds(trees.map(([, kind]) => ({ kind })))}), ${cells.size - trees.length} tiles of path below the crowns; ${pockets} of the trees fill corners that would have been shut off`,
        `wild trees that can be felled on the island before: ${all}, after: ${all - felled}; ${aside} of them step aside from the open ways, ${edge.length} stood where a trunk at the edge is painted`,
        `off the map: ${countKinds(gone.filter(({ of }) => of === 'world'))}; drawn or small growth ${gone.filter(({ of }) => of !== 'world').length}; plants to stand in ${hides}`, `ore that finds another place: ${countKinds(moves) || 'none'}`,
        ...left.map(({ kind, tileX, tileY }) => `NEEDS A DECISION: ${kind} at ${tileX},${tileY}`)].join('\n');
    } });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
