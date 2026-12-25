/**
 * New homes of Willowharbour (wiki: World/Willowharbour): the bakery beside the sawmill yard and the schoolhouse in the grove north of the inn, with what stands round them.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/homes-two.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change village-homes` runs this against a world.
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
export const BAKERY: Tile = [148, 385];
export const BAKERY_DOOR: Tile = [148, 386];
export const SCHOOL: Tile = [163, 377];
export const SCHOOL_DOOR: Tile = [163, 378];
/** The big log of the carpenter lay where the yard of the bakery is; now it lies below the saw. */
export const LOG = { id: 'village-scenery-village-giant-log-147-389', to: [147, 395] as Tile };
/** One lamp of the yard would stand in the middle of the log there; it goes to the end of it. */
export const LAMP = { id: 'village-prop-village-lamp-yard-149-396', to: [151, 396] as Tile };

const BUNK: Tile = [218, 400];

export const HOMES_THINGS: readonly PlacedThing[] = [
  { art: 'building_willow_bakery', at: BAKERY }, { art: 'prop_bakery_wood', at: [144, 386] }, { art: 'prop_bakery_rack', at: [145, 388] }, { art: 'prop_bakery_sacks', at: [151, 386], moves: true },
  { art: 'prop_bakery_cart', at: [146, 390] }, { art: 'prop_bakery_pigeons', at: [150, 387], flat: true, moves: true },
  { art: 'building_willow_school', at: SCHOOL }, { art: 'prop_school_hopscotch', at: [159, 380], flat: true }, { art: 'prop_school_easel', at: [160, 378] }, { art: 'prop_school_beds', at: [170, 378] },
  { art: 'prop_school_swing', at: [170, 380], moves: true }, { art: 'prop_school_dial', at: [159, 375] }, { art: 'prop_school_kite', at: [157, 373], moves: true }, { art: 'prop_garden_bench', at: [166, 379] },
  // Whoever stands on the long landing stage at night sleeps there too, at the end of it.
  { art: 'prop_home_truckle_bed', at: BUNK },
];
export const HOMES_PIECES: readonly string[] = [...new Set(HOMES_THINGS.map(({ art }) => art))];
/** Places people must be able to walk to. */
export const HOMES_GOALS: readonly Tile[] = [BAKERY_DOOR, [148, 387], [146, 387], [152, 387], [152, 390], [146, 391], SCHOOL_DOOR, [163, 379], [159, 380], [170, 381], [159, 376], [157, 374], [168, 379], [155, 379], [217, 400]];

const box = (x: number, y: number, left: number, top: number, right: number, bottom: number): boolean => x >= left && x <= right && y >= top && y <= bottom;
/** Ground of the bakery, without the two lamps that stay. */
const inBakery = (x: number, y: number): boolean => box(x, y, 143, 382, 152, 390) && !(x === 152 && (y === 382 || y === 389));
/** Ground of the school; the boat and the pots of the hut beside it stay where they are, and so do the trees towards the archive. */
const inSchool = (x: number, y: number): boolean => box(x, y, 158, 372, 169, 381) || box(x, y, 156, 372, 157, 375) || box(x, y, 155, 379, 157, 380) || box(x, y, 170, 376, 171, 381);
export const inHomesSite = (x: number, y: number): boolean => inBakery(x, y) || inSchool(x, y) || (x === BUNK[0] && y === BUNK[1]);
/** Trodden earth: the yard of the bakery, and the way from the street to the school with room for a game. */
export const isWorn = (x: number, y: number): boolean => box(x, y, 145, 386, 152, 388) || box(x, y, 155, 379, 167, 380) || box(x, y, 162, 378, 164, 378);
/** Trees of the grove that make room for the school. All others stay. */
const FELLED = /^(?:tree_cf_|nature_cf_|scenery_village_rock)/u;

export const HOMES: SmallPlace = { mark: 'village-homes-', name: 'the new homes', collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, things: HOMES_THINGS, site: inHomesSite, clear: () => false };

export interface BuiltHomes extends BuiltPlace { readonly felled: readonly string[] }
export function buildHomes(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltHomes {
  const plan = new GroundPlan(map), cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells }, felled: string[] = [];
  const shown = new Map(map.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title]));
  if (map.objects.some(({ id }) => id.startsWith(HOMES.mark))) throw new Error('the new homes are already built');
  for (const { id } of [LOG, LAMP]) if (!map.objects.some(thing => thing.id === id)) throw new Error(`${id} is not where this step knows it`);
  const objects = map.objects.flatMap(thing => {
    const moved = [LOG, LAMP].find(({ id }) => id === thing.id);
    if (moved !== undefined) return [{ ...thing, tileX: moved.to[0], tileY: moved.to[1] }];
    if (!thing.enabled || !inHomesSite(thing.tileX, thing.tileY) || !FELLED.test(shown.get(thing.prefabId) ?? '')) return [thing];
    felled.push(thing.id); return [];
  });
  for (const { at: [x, y] } of HOMES_THINGS) if (plan.level(x, y) !== 0) throw new Error(`the ground is not level at ${key(x, y)}`);
  for (let y = 372; y <= 390; y += 1) for (let x = 143; x <= 171; x += 1) if (isWorn(x, y)) {
    if (cells[key(x, y)]?.parts?.some(({ family }) => family === 'village_yard')) continue; // the yard of the carpenter is there already
    if (plan.level(x, y) !== 0 || plan.ground(x, y) !== 'grass') throw new Error(`there is no level grass at ${key(x, y)}`);
    cells[key(x, y)] = { elevation: 0, surface: 'stone', parts: [{ slot: 'surface', family: 'village_worn' }], biome: 'paving' };
  }
  return { ...buildSmallPlace({ ...map, objects }, cells, tables, registry, artOf, assetRegistryRevision, HOMES), felled };
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  let built: BuiltHomes | undefined;
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 138, minY: 364, maxX: 222, maxY: 406 }, reaches: HOMES_GOALS,
    change: (map, tables) => { built = buildHomes(map, tables, registry, artOf, art.revision); return built.document; },
    says: () => `new homes: a bakery and a schoolhouse with ${HOMES_THINGS.length - 3} things round them, and a mattress on the landing stage; ${built?.felled.length ?? 0} trees, tufts and stones of the grove went, the big log lies below the saw and a lamp stands at its end` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
