/**
 * The wood lodge on the main island, in the old wood between the oasis pond and the eastern beach (wiki: World/Main Island): a hall of logs in a small glade, a
 * lookout in the tall pine beside it, and a trail from the open strip along the beach.
 * The glade is cut out of the wood, a few trees more close it towards the beach, and the trees round it are lower ones that hide neither door nor table.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/wood-lodge.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it. What the painter said of the trunks is kept in <directory>/forest-edges.json.
 * Refuses when somebody has settled there, when something else stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, parseMapDocumentV3, TOPSIDE_SPACE_ID, type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride } from '../../packages/sim/src/index.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type PlacedThing, type SmallPlace, type Tile } from '../small-place.js';
import { GroundPlan, key, MAIN_PLACE } from './ground.js';
import { closeAsPainted, FIRST_WOODS, takeTreesUnderTrunks } from './woods.js';

export const WOOD_LODGE_FRAME = { minX: 516, minY: 486, maxX: 547, maxY: 513 } as const;
export const WOOD_LODGE: Tile = [531, 498];
/** The door is the open tile before the doorstep; leaving puts you on the next one. */
export const WOOD_LODGE_DOOR: Tile = [530, 499];
export const WOOD_LODGE_DOORSTEP: Tile = [530, 500];

export const WOOD_LODGE_THINGS: readonly PlacedThing[] = [
  { art: 'building_wood_lodge', at: WOOD_LODGE }, { art: 'building_wood_lodge_lookout', at: [537, 498] },
  { art: 'prop_wood_lodge_hides_1', at: [525, 497] }, { art: 'prop_wood_lodge_hides_2', at: [536, 500] },
  { art: 'prop_wood_lodge_kennel', at: [526, 501] }, { art: 'prop_wood_lodge_log_seat', at: [528, 503] }, { art: 'prop_wood_lodge_split_table', at: [531, 503] }, { art: 'prop_wood_lodge_target', at: [538, 502] },
];
export const WOOD_LODGE_PIECES: readonly string[] = [...new Set(WOOD_LODGE_THINGS.map(({ art }) => art))];
export const WOOD_LODGE_GOALS: readonly { readonly at: Tile; readonly what: string }[] = [
  { at: WOOD_LODGE_DOOR, what: 'the door' }, { at: WOOD_LODGE_DOORSTEP, what: 'the ground before the door' }, { at: [531, 501], what: 'the table' }, { at: [534, 499], what: 'the open bay' },
  { at: [537, 499], what: 'the ladder of the lookout' }, { at: [526, 499], what: 'the west side' }, { at: [536, 503], what: 'before the straw target' }, { at: [543, 500], what: 'the end of the trail' }, { at: [545, 497], what: 'the strip along the beach' },
];

const hash = (x: number, y: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** How far a tile lies from the middle of an ellipse, 1 at its edge, with an edge that is not quite even. */
const from = (x: number, y: number, middleX: number, middleY: number, wide: number, deep: number): number => Math.hypot((x + 0.5 - middleX) / wide, (y + 0.5 - middleY) / deep) + (hash(x >> 1, y >> 1) - 0.5) * 0.12;
const box = (x: number, y: number, left: number, top: number, right: number, bottom: number): boolean => x >= left && x <= right && y >= top && y <= bottom;
/** Open ground round the hall. */
export const inGlade = (x: number, y: number): boolean => y >= 493 && (from(x, y, 532, 499.6, 8.6, 6.2) < 1 || box(x, y, 525, 495, 539, 503));
/** Two tiles wide, below the crowns, from the glade to the strip along the beach. */
export const isTrail = (x: number, y: number): boolean => !inGlade(x, y) && box(x, y, 539, 500, 541, 501);
/** South of the glade grow only ferns: a pine there would stand over the table and the straw target. */
export const isLow = (x: number, y: number): boolean => !inGlade(x, y) && !isTrail(x, y) && box(x, y, 524, 502, 540, 509);
/** Trees that close the glade towards the beach. */
const isPlanted = (x: number, y: number): boolean => !isLow(x, y) && from(x, y, 533, 500, 10.8, 9.2) < 1 && x <= 541;
/** Bare trodden earth between the trail, the door and the table. */
const isTrodden = (x: number, y: number): boolean => inGlade(x, y) && (box(x, y, 525, 499, 543, 501) || box(x, y, 529, 502, 534, 504));

export const PLACE: SmallPlace = {
  mark: 'wood-lodge-', name: 'the wood lodge', collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, things: WOOD_LODGE_THINGS,
  site: (x, y) => inGlade(x, y) || isTrail(x, y), clear: (x, y) => isPlanted(x, y) || isLow(x, y),
};

export interface BuiltLodge extends BuiltPlace { readonly glade: number; readonly planted: number; readonly lowered: number }
/** The map with the lodge. The ground is closed under whole trees; `closeAsPainted` opens what the trunks leave free. */
export function buildWoodLodge(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltLodge {
  const plan = new GroundPlan(map), cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells };
  const ofForest = (x: number, y: number) => cells[key(x, y)]?.parts?.find(({ slot }) => slot === 'forest')?.family, isTree = (kind: string | undefined) => kind !== undefined && kind !== 'under';
  let glade = 0, planted = 0, lowered = 0;
  const lay = (x: number, y: number, wood: 'pine' | 'under' | null, trodden = false): void => {
    const own: CellPart[] = [...(wood === null ? [] : [{ slot: 'forest', family: wood }]), ...(trodden ? [{ slot: 'ground', family: 'path' }] : [])] as CellPart[];
    cells[key(x, y)] = { elevation: 0, surface: trodden ? 'dirt' : 'grass', biome: 'forest', ...(wood === 'pine' ? { collision: 'force_block' as const, collisionReason: WOOD_REASON } : {}), ...(own.length === 0 ? {} : { parts: own }) };
  };
  const { minX, minY, maxX, maxY } = WOOD_LODGE_FRAME;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
    const site = PLACE.site(x, y);
    if (!site && !isPlanted(x, y) && !isLow(x, y)) continue;
    const green = plan.level(x, y) === 0 && plan.ground(x, y) === 'grass';
    if (!green && !site) continue;
    if (!green) throw new Error(`the ground of the wood lodge is not level grass at ${key(x, y)}`);
    if (inGlade(x, y)) { lay(x, y, null, isTrodden(x, y)); glade += 1; } else if (isTrail(x, y)) lay(x, y, 'under', true); else if (isLow(x, y)) lay(x, y, 'under'); else if (!isTree(ofForest(x, y))) { lay(x, y, 'pine'); planted += 1; }
  }
  // Old giants hide eight rows behind them; close to open ground stand lower trees.
  for (let y = minY; y <= maxY + 4; y += 1) for (let x = minX; x <= maxX; x += 1) if (ofForest(x, y) === 'pine_old' && Array.from({ length: 9 }, (_, up) => [-2, -1, 0, 1, 2].some(a => PLACE.site(x + a, y - up))).some(Boolean)) {
    const { parts = [], ...rest } = cells[key(x, y)]!; cells[key(x, y)] = { ...rest, parts: parts.map(part => part.slot === 'forest' ? { slot: 'forest', family: 'pine' } : part) }; lowered += 1;
  }
  return { ...buildSmallPlace(map, cells, tables, registry, artOf, assetRegistryRevision, PLACE), glade, planted, lowered };
}

const OUTLINE = [[WOOD_LODGE_FRAME.minX, WOOD_LODGE_FRAME.minY], [WOOD_LODGE_FRAME.maxX, WOOD_LODGE_FRAME.maxY]] as const;
/** What `closeAsPainted` has to look at: only this corner of the wood. */
const SCHEME = { ...FIRST_WOODS, woods: [{ name: 'round the lodge', kinds: ['pine', 'pine_old'], outline: OUTLINE }], ways: [], glades: [], label: 'the wood round the lodge' };
export async function main(words: readonly string[]): Promise<void> {
  const directory = resolve(words[0] ?? ''), rows = words.indexOf('--rows'); if (rows < 0 || words[rows + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null; mapRow: { documentJson: string } }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[rows + 1]!), 'utf8')) as { tables: RowTables }, landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  const base = parseMapDocumentV3(mapRow.documentJson, landmarks), built = buildWoodLodge(base, tables, registry, artOf, art.revision);
  const { document: target, gone } = takeTreesUnderTrunks(base, await closeAsPainted(parseMapDocumentV3(JSON.stringify(built.document), landmarks), contentRows, directory, SCHEME), tables);
  const { minX, minY, maxX, maxY } = WOOD_LODGE_FRAME, trees: Tile[] = [];
  for (let y = minY - 4; y <= maxY + 4; y += 1) for (let x = minX - 4; x <= maxX + 4; x += 1) { const kind = target.cells[key(x, y)]?.parts?.find(({ slot }) => slot === 'forest')?.family; if (kind !== undefined && kind !== 'under') trees.push([x, y]); }
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: minX - 8, minY: minY - 8, maxX: maxX + 8, maxY: maxY + 8 }, change: () => target, reaches: WOOD_LODGE_GOALS.map(({ at }) => at), closes: () => trees,
    says: () => `the wood lodge: ${WOOD_LODGE_THINGS.length} things in a glade of ${built.glade} tiles; ${built.planted} tiles of trees more, ${built.lowered} with lower trees; ${built.gone.length + gone.length} wild trees and loose stones and ${built.grown.length} drawn plants and rocks went` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2)).then(() => process.exit(0), (error: unknown) => { console.error(error instanceof Error ? error.stack : String(error)); process.exit(1); });
