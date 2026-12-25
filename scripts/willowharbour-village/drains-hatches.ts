/**
 * Two more hatches of the old drains (wiki: World/Willowharbour): one in the grass by the road over the brook, one behind the smithy.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/drains-hatches.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change drains-hatches` runs this against a world.
 * Refuses when somebody has settled there, when something else stands there, or for any reason of map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRows, buildContentRegistry, HEARTH_ISLANDS, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { GroundPlan, key } from '../main-island/ground.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type PlacedThing, type SmallPlace, type Tile } from '../small-place.js';

export const BROOK_HATCH: Tile = [133, 376];
export const SMITHY_HATCH: Tile = [198, 427];
const HATCHES = [BROOK_HATCH, SMITHY_HATCH] as const, HATCH = 'prop_old_drains_hatch';
export const DRAINS_HATCHES: readonly PlacedThing[] = HATCHES.map(at => ({ art: HATCH, at, flat: true }));
export const DRAINS_HATCHES_PIECES: readonly string[] = [HATCH];
export const DRAINS_HATCHES_GOALS: readonly Tile[] = HATCHES.flatMap(([x, y]): readonly Tile[] => [[x, y], [x, y + 1]]);
/** Each hatch with its lid. */
export const inHatchesSite = (x: number, y: number): boolean => HATCHES.some(([a, b]) => y === b && (x === a || x === a + 1));
/** The tile one climbs out onto stays free as well. */
const nearHatches = (x: number, y: number): boolean => HATCHES.some(([a, b]) => (y === b || y === b + 1) && x >= a - 1 && x <= a + 2);
export const HATCHES_PLACE: SmallPlace = { mark: 'drains-hatches-', name: 'the two hatches', collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, things: DRAINS_HATCHES, site: inHatchesSite, clear: nearHatches };

export function buildDrainsHatches(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltPlace {
  const plan = new GroundPlan(map);
  for (const [a, b] of HATCHES) for (const [x, y] of [[a, b], [a + 1, b], [a, b + 1]] as const) if (plan.level(x, y) !== 0 || !['grass', 'dirt'].includes(map.cells[key(x, y)]?.surface ?? '')) throw new Error(`there is no level ground at ${key(x, y)}`);
  return buildSmallPlace(map, map.cells, tables, registry, artOf, assetRegistryRevision, HATCHES_PLACE);
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 125, minY: 368, maxX: 205, maxY: 436 }, reaches: DRAINS_HATCHES_GOALS,
    change: (map, tables) => buildDrainsHatches(map, tables, registry, artOf, art.revision).document, says: () => 'two more hatches of the old drains, by the brook and behind the smithy' });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
