/**
 * The Tide House of Willowharbour (wiki: World/Village Rooms): one more small house, where the quay ends and the beach begins.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/tide-house.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change village-tide-house` runs this against a world.
 * Refuses when somebody has settled there, when something else stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRows, buildContentRegistry, HEARTH_ISLANDS, resolvedMapBiomeAt, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride } from '../../packages/sim/src/index.js';
import { GroundPlan, key } from '../main-island/ground.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type PlacedThing, type SmallPlace, type Tile } from '../small-place.js';
import { PLANKS, PLANKS_ON_SAND } from './jetty.js';

/** Stepping onto the tile before the house leads in; coming out puts you one tile further from it. */
export const TIDE: Tile = [202, 413];
export const TIDE_DOOR: Tile = [202, 414];
/** The lamp of the quay stood right behind the roof; now it stands where the lane meets the quay. */
export const LAMP = { id: 'village-prop-village-lamp-quay-200-411', to: [196, 411] as Tile };
/** One crate stood on the ground of the slate. Its neighbour on the quay stays. */
export const CRATE = 'village-prop-cf-quay-freight-base-0-199-412';
export const TIDE_THINGS: readonly PlacedThing[] = [{ art: 'building_willow_tide', at: TIDE }, { art: 'prop_tide_slate', at: [199, 413] }];
export const TIDE_PIECES: readonly string[] = TIDE_THINGS.map(({ art }) => art);
/** Boards from the lane to the door. */
export const BOARDS: readonly Tile[] = [[199, 414], [200, 414], [201, 414], TIDE_DOOR];
/** The beach comes up to the boards: one row of grass between them would be too thin to draw. */
export const SAND: readonly Tile[] = [[200, 415], [201, 415], [202, 415]];
/** Where people fish from the beach: sand beside the water, south of the house. */
export const SHORE: readonly Tile[] = [[203, 414], [203, 415], [203, 416], [204, 417], [205, 417], [206, 417], [207, 417]];
/** Places people must be able to walk to: the door and the way there, the quay behind the house and the beach. */
export const TIDE_GOALS: readonly Tile[] = [...BOARDS, [202, 415], [198, 413], [200, 413], [200, 412], [198, 411], [202, 411], [204, 411], [198, 410], [196, 412], [214, 400], ...SHORE];

const inSite = (x: number, y: number): boolean => x >= 201 && x <= 205 && y >= 412 && y <= 413 || x === 199 && y === 413;
export const TIDE_HOUSE: SmallPlace = { mark: 'village-tide-house-', name: 'the Tide House', collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, things: TIDE_THINGS, site: inSite, clear: (x, y) => BOARDS.some(([a, b]) => a === x && b === y) };

export function buildTideHouse(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltPlace {
  if (map.objects.some(({ id }) => id.startsWith(TIDE_HOUSE.mark))) throw new Error(`${TIDE_HOUSE.name} is already built`);
  for (const id of [LAMP.id, CRATE]) if (!map.objects.some(thing => thing.id === id)) throw new Error(`${id} is not where this step knows it`);
  const plan = new GroundPlan(map), cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells };
  // Three tiles of the house stand on land, and its stern stands on posts in the water.
  for (const [x, y] of [TIDE, ...BOARDS, ...SAND]) if (plan.level(x, y) !== 0 || plan.ground(x, y) === 'water') throw new Error(`there is no level land at ${key(x, y)}`);
  for (const [x, y] of SHORE) if (![[1, 0], [0, -1]].some(([a, b]) => /water|ocean|sea/u.test(resolvedMapBiomeAt(map, x + a!, y + b!)))) throw new Error(`there is no water beside the beach at ${key(x, y)}`);
  // The first board lies in the yard, the others on the beach.
  for (const [index, [x, y]] of BOARDS.entries()) cells[key(x, y)] = index === 0 ? { elevation: 0, ...PLANKS } : PLANKS_ON_SAND;
  for (const [x, y] of SAND) cells[key(x, y)] = { elevation: 0, surface: 'sand', biome: 'beach' };
  const objects = map.objects.flatMap(thing => thing.id === CRATE ? [] : thing.id === LAMP.id ? [{ ...thing, tileX: LAMP.to[0], tileY: LAMP.to[1] }] : [thing]);
  return buildSmallPlace({ ...map, objects }, cells, tables, registry, artOf, assetRegistryRevision, TIDE_HOUSE);
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 188, minY: 400, maxX: 216, maxY: 426 }, reaches: TIDE_GOALS,
    change: (map, tables) => buildTideHouse(map, tables, registry, artOf, art.revision).document,
    says: () => 'the Tide House at the end of the quay with its slate and its boards; a lamp of the quay moves and one crate is away' });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
