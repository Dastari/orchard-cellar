/**
 * The old drains of Willowharbour (wiki: World/Willowharbour): an open hatch in the paving of the quay and one beside the green, and a great barrel between the cargo.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/old-drains.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change old-drains` runs this against a world.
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

/** Stepping onto a hatch leads down; climbing out puts you on the tile below it. */
export const QUAY_HATCH: Tile = [203, 401];
export const GREEN_HATCH: Tile = [162, 396];
export const GREAT_BARREL: Tile = [206, 403];
export const OLD_DRAINS_THINGS: readonly PlacedThing[] = [
  { art: 'prop_old_drains_hatch', at: QUAY_HATCH, flat: true }, { art: 'prop_old_drains_hatch', at: GREEN_HATCH, flat: true }, { art: 'prop_old_drains_great_barrel', at: GREAT_BARREL },
];
export const OLD_DRAINS_PIECES: readonly string[] = [...new Set(OLD_DRAINS_THINGS.map(({ art }) => art))];
export const OLD_DRAINS_GOALS: readonly Tile[] = [QUAY_HATCH, GREEN_HATCH, [QUAY_HATCH[0], QUAY_HATCH[1] + 1], [GREEN_HATCH[0], GREEN_HATCH[1] + 1], [206, 404], [204, 402]];
/** Each hatch with its lid, and the ground of the barrel. */
export const inDrainsSite = (x: number, y: number): boolean => [QUAY_HATCH, GREEN_HATCH].some(([a, b]) => y === b && (x === a || x === a + 1)) || (Math.abs(x - GREAT_BARREL[0]) <= 1 && (y === GREAT_BARREL[1] || y === GREAT_BARREL[1] - 1));
export const DRAINS: SmallPlace = { mark: 'old-drains-', name: 'the old drains', collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, things: OLD_DRAINS_THINGS, site: inDrainsSite, clear: () => false };

export function buildOldDrains(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, assetRegistryRevision: string): BuiltPlace {
  const plan = new GroundPlan(map);
  for (const [a, b] of [QUAY_HATCH, GREEN_HATCH, GREAT_BARREL]) for (const x of [a, a + 1]) if (plan.level(x, b) !== 0 || map.cells[key(x, b)]?.surface !== 'stone') throw new Error(`there is no level paving at ${key(x, b)}`);
  return buildSmallPlace(map, map.cells, tables, registry, artOf, assetRegistryRevision, DRAINS);
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 155, minY: 388, maxX: 214, maxY: 410 }, reaches: OLD_DRAINS_GOALS,
    change: (map, tables) => buildOldDrains(map, tables, registry, artOf, art.revision).document, says: () => 'the old drains: two hatches in the paving and a great barrel between the cargo' });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
