/**
 * Three more houses of Willowharbour (wiki: World/Village Rooms): one on the square beside the bare oak, one in the wood by the river, and the rope walk on the way to the mill.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/homes-three.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change village-houses` runs this against a world.
 * Refuses when somebody has settled there, when something else stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRows, buildContentRegistry, HEARTH_ISLANDS, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapDocumentV3CellOverride } from '../../packages/sim/src/index.js';
import { GroundPlan, key } from '../main-island/ground.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type PlacedThing, type SmallPlace, type Tile } from '../small-place.js';

/** Stepping onto the tile before a house leads in; coming out puts you one tile further from it. */
export const SQUARE: Tile = [159, 403];
export const SQUARE_DOOR: Tile = [159, 404];
export const RIVER: Tile = [148, 413];
export const RIVER_DOOR: Tile = [148, 414];
export const ROPE_WALK: Tile = [157, 438];
export const ROPE_WALK_DOOR: Tile = [157, 439];
/** The stocks stood where the house on the square is; now they stand below the bare oak. */
export const STOCKS = { id: 'village-willow-stocks-159-401', to: [156, 400] as Tile };
/** The way down below the square with its lid, the place where one climbs out, and the way on from there. Nothing of a house may stand there or hang over it. */
export const WAY_DOWN: readonly Tile[] = [[162, 396], [163, 396], [162, 397], [163, 397], [162, 398]];

export const HOUSES_THINGS: readonly PlacedThing[] = [
  { art: 'building_willow_square', at: SQUARE }, { art: 'prop_square_pears', at: [156, 403], moves: true },
  { art: 'building_willow_river', at: RIVER }, { art: 'prop_river_tea', at: [145, 415], moves: true }, { art: 'prop_river_herbs', at: [151, 414] }, { art: 'prop_river_washing', at: [151, 417], moves: true },
  { art: 'building_willow_ropewalk', at: ROPE_WALK }, { art: 'prop_rope_tar', at: [162, 441], moves: true }, { art: 'prop_rope_dryer', at: [167, 441] }, { art: 'prop_rope_hemp', at: [171, 439] },
];
export const HOUSES_PIECES: readonly string[] = [...new Set(HOUSES_THINGS.map(({ art }) => art))];
/** Places people must be able to walk to. */
export const HOUSES_GOALS: readonly Tile[] = [SQUARE_DOOR, [156, 404], [155, 402], [162, 397], [162, 398], [163, 397], RIVER_DOOR, [148, 415], [145, 416], [143, 414], [151, 415], [151, 418], ROPE_WALK_DOOR, [157, 440], [162, 440], [167, 440], [167, 442], [171, 440]];

const box = (x: number, y: number, left: number, top: number, right: number, bottom: number): boolean => x >= left && x <= right && y >= top && y <= bottom;
/** Ground of the house on the square, without the street lamp that stays. */
const inSquare = (x: number, y: number): boolean => box(x, y, 155, 401, 161, 403) && !(x === 157 && y === 403);
const inRiver = (x: number, y: number): boolean => box(x, y, 143, 408, 153, 417);
/** Ground of the rope walk, without the lamp beside its door. */
const inRopeWalk = (x: number, y: number): boolean => box(x, y, 155, 435, 171, 441) && !(x === 156 && y === 440);
export const inHousesSite = (x: number, y: number): boolean => inSquare(x, y) || inRiver(x, y) || inRopeWalk(x, y);
/** Trodden earth: from the street to the house by the river and its table, and along the open side of the rope walk. */
export const isWorn = (x: number, y: number): boolean => box(x, y, 144, 414, 154, 415) || box(x, y, 156, 439, 170, 440);
/** Trees that make room. Those whose crowns would hang before a door go too, all others stay. */
const FELLED = /^(?:tree_cf_|nature_cf_|scenery_village_(?:rock|pine))/u;
const isFelled = (x: number, y: number): boolean => inRiver(x, y) || inRopeWalk(x, y) || box(x, y, 142, 408, 154, 419) || box(x, y, 155, 435, 172, 446);

export const HOUSES: SmallPlace = { mark: 'village-houses-', name: 'the three houses', collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, things: HOUSES_THINGS, site: inHousesSite, clear: () => false };

export interface BuiltHouses extends BuiltPlace { readonly felled: readonly string[] }
export function buildHouses(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltHouses {
  const plan = new GroundPlan(map), cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells }, felled: string[] = [];
  const shown = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title]));
  if (map.objects.some(({ id }) => id.startsWith(HOUSES.mark))) throw new Error('the three houses are already built');
  if (!map.objects.some(({ id }) => id === STOCKS.id)) throw new Error(`${STOCKS.id} is not where this step knows it`);
  const objects = map.objects.flatMap(thing => {
    if (thing.id === STOCKS.id) return [{ ...thing, tileX: STOCKS.to[0], tileY: STOCKS.to[1] }];
    if (!thing.enabled || !isFelled(thing.tileX, thing.tileY) || !FELLED.test(shown.get(thing.prefabId) ?? '')) return [thing];
    felled.push(thing.id); return [];
  });
  for (const { at: [x, y] } of HOUSES_THINGS) if (plan.level(x, y) !== 0) throw new Error(`the ground is not level at ${key(x, y)}`);
  for (let y = 414; y <= 440; y += 1) for (let x = 144; x <= 170; x += 1) if (isWorn(x, y)) {
    // An undo leaves the trodden way at a door that is open already (`wayBackFrom`): the step can be made again on it.
    const trodden = cells[key(x, y)]?.parts?.some(({ family }) => family === 'village_worn') === true;
    if (plan.level(x, y) !== 0 || (plan.ground(x, y) !== 'grass' && !trodden)) throw new Error(`there is no level grass at ${key(x, y)}`);
    cells[key(x, y)] = { elevation: 0, surface: 'stone', parts: [{ slot: 'surface', family: 'village_worn' }], biome: 'paving' };
  }
  return { ...buildSmallPlace({ ...map, objects }, cells, tables, registry, artOf, assetRegistryRevision, HOUSES), felled };
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  let built: BuiltHouses | undefined;
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 138, minY: 390, maxX: 178, maxY: 450 }, reaches: HOUSES_GOALS,
    change: (map, tables) => { built = buildHouses(map, tables, registry, artOf, art.revision); return built.document; },
    says: () => `three houses: on the square, by the river and the rope walk, with ${HOUSES_THINGS.length - 3} things round them; ${built?.felled.length ?? 0} trees, tufts and stones went and the stocks stand below the bare oak` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
