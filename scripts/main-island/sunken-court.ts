/**
 * The sunken court on the main island, in the desert west of the southern hills (wiki: World/Main Island): a court of dressed stone cut into the ground, raked sand
 * round it, a few old stones and two trees with ribbons, and a trail that comes from the south-west and the south-east.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/sunken-court.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it.
 * Refuses when somebody has settled there, when something else stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, TOPSIDE_SPACE_ID, type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type PlacedThing, type SmallPlace, type Tile } from '../small-place.js';
import { GroundPlan, key, MAIN_PLACE } from './ground.js';

export const SUNKEN_COURT_FRAME = { minX: 291, minY: 437, maxX: 317, maxY: 466 } as const;
/** The middle of the front edge of the court. Everything in it stands left and right of this column. */
export const SUNKEN_COURT: Tile = [303, 451];
/** The door is the open tile before the doorway, down in the court; leaving puts you on the next one. */
export const SUNKEN_COURT_DOOR: Tile = [303, 445];
export const SUNKEN_COURT_DOORSTEP: Tile = [303, 446];
const [MIDDLE, FRONT] = SUNKEN_COURT;
/** The same thing on both sides; the drawings are those of the right side. */
const pair = (name: string, aside: number, row: number, more: Partial<PlacedThing> = {}): readonly PlacedThing[] =>
  [{ art: `prop_sunken_court_${name}`, at: [MIDDLE + aside, FRONT + row], ...more }, { art: `prop_sunken_court_${name}`, at: [MIDDLE - aside, FRONT + row], flipX: true, ...more }];
export const SUNKEN_COURT_THINGS: readonly PlacedThing[] = [
  { art: 'building_sunken_court', at: SUNKEN_COURT, flat: true },
  { art: 'prop_sunken_court_ripples', at: [MIDDLE + 3, FRONT], flat: true, moves: true }, { art: 'prop_sunken_court_ripples', at: [MIDDLE - 4, FRONT], flat: true, moves: true },
  { art: 'prop_sunken_court_rim_back', at: [MIDDLE, FRONT - 11] }, ...pair('rim_side', 7, 0), ...pair('rim_front', 4, 1),
  ...pair('lamp', 3, -6, { moves: true }), ...pair('lamp', 2, -4, { moves: true }), ...pair('obelisk', 6, 2),
  { art: 'prop_sunken_court_candles', at: [MIDDLE + 3, FRONT + 2], moves: true },
  { art: 'prop_sunken_court_ribbon_tree', at: [294, 447], moves: true }, { art: 'prop_sunken_court_ribbon_tree', at: [313, 451], moves: true },
  ...[0, 1, 2].flatMap(row => [0, 1, 2, 3].slice(0, row === 2 ? 3 : 4).map((at): PlacedThing => ({ art: `prop_sunken_court_stone_${(at + row) % 4 + 1}`, at: [308 + at * 2 - (row === 1 ? 1 : 0), 456 + row * 2] }))),
];
export const SUNKEN_COURT_PIECES: readonly string[] = [...new Set(SUNKEN_COURT_THINGS.map(({ art }) => art))];
export const SUNKEN_COURT_GOALS: readonly { readonly at: Tile; readonly what: string }[] = [
  { at: SUNKEN_COURT_DOOR, what: 'the door' }, { at: SUNKEN_COURT_DOORSTEP, what: 'the floor of the court' }, { at: [298, 446], what: 'the left side of the court' }, { at: [308, 446], what: 'the right side of the court' },
  { at: [303, 453], what: 'the head of the stair' }, { at: [303, 438], what: 'behind the court' }, { at: [294, 448], what: 'the western tree' }, { at: [311, 457], what: 'between the old stones' },
  { at: [293, 456], what: 'the end of the western trail' }, { at: [307, 463], what: 'the end of the southern trail' },
];

const box = (x: number, y: number, left: number, top: number, right: number, bottom: number): boolean => x >= left && x <= right && y >= top && y <= bottom;
/** The court with its raked sand, and the ground of the old stones. */
export const inCourtSite = (x: number, y: number): boolean => box(x, y, 295, 438, 311, 454) || box(x, y, 306, 455, 315, 460) || (x === 294 && y === 447) || (x === 313 && y === 451);
/** Trodden sand from the head of the stair to the west and to the south. */
export const isCourtTrail = (x: number, y: number): boolean => box(x, y, 302, 455, 304, 456) || box(x, y, 293, 456, 304, 457) || (y > 456 && y <= 463 && Math.abs(x - (302 + (y - 456) * 0.7)) < 1.1);
export const COURT: SmallPlace = {
  mark: 'sunken-court-', name: 'the sunken court', collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, things: SUNKEN_COURT_THINGS,
  // Crowns south of the court would hang over its front edge, and those south of the old stones over the stones.
  site: inCourtSite, clear: (x, y) => isCourtTrail(x, y) || box(x, y, 293, 437, 313, 458) || box(x, y, 305, 455, 317, 466),
};

export interface BuiltCourt extends BuiltPlace { readonly trail: number }
export function buildSunkenCourt(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltCourt {
  const plan = new GroundPlan(map), cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells }, { minX, minY, maxX, maxY } = SUNKEN_COURT_FRAME, trodden: CellPart = { slot: 'path:trodden', family: 'any' };
  let trail = 0;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
    if (!COURT.clear(x, y) && !inCourtSite(x, y)) continue;
    if (plan.level(x, y) !== 0 || plan.ground(x, y) === 'water') throw new Error(`the ground of the sunken court is not level and dry at ${key(x, y)}`);
    if (!isCourtTrail(x, y)) continue;
    const { parts = [], ...rest } = cells[key(x, y)] ?? { elevation: 0 }; cells[key(x, y)] = { ...rest, parts: [...parts.filter(({ slot }) => !slot.startsWith('path')), trodden] }; trail += 1;
  }
  return { ...buildSmallPlace(map, cells, tables, registry, artOf, assetRegistryRevision, COURT), trail };
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), rows = words.indexOf('--rows'); if (rows < 0 || words[rows + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[rows + 1]!), 'utf8')) as { tables: RowTables };
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  void activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const { minX, minY, maxX, maxY } = SUNKEN_COURT_FRAME; let built: BuiltCourt | undefined;
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: minX - 6, minY: minY - 6, maxX: maxX + 6, maxY: maxY + 6 }, reaches: SUNKEN_COURT_GOALS.map(({ at }) => at),
    change: map => (built = buildSunkenCourt(map, tables, registry, artOf, art.revision)).document,
    says: () => `the sunken court: ${SUNKEN_COURT_THINGS.length} things and ${built!.trail} tiles of trail; ${built!.gone.length} wild trees and loose stones and ${built!.grown.length} drawn plants and rocks went` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
