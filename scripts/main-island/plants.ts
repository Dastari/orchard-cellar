/**
 * Takes wild grass, flowers and mushrooms off the water of the live map of the day. They follow from the seed of the world, so where a river or a shore
 * has moved they still stand at their old places. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/plants.ts <directory with live-state.json> --rows rows.json
 * Writes candidate-map.json, candidate-delta.json, way-back-map.json (the map as it was, for an undo) and hidden-plants.json beside it.
 * `scripts/willowharbour-village/publish.ts --change plants` runs this against a world, with a dry run and an undo.
 * The ground, all things of players and all wild trees stay as they are. Refuses when nothing is left to do.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRows, buildContentRegistry, createMapDocumentDelta, generateSurvivalProceduralDecorations, mapDocumentSemanticHash, normalizeMapDocumentV3, parseMapDocumentV3, resolvedMapBiomeAt, SURVIVAL_WORLD_SEED, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import type { RowTables } from '../map-change-rows.js';

const WATER: ReadonlySet<string> = new Set(['water', 'freshwater', 'oasis_water', 'waterfall']);
/** What belongs into the water or does not mind it. */
const AT_HOME = /cattail|lily|water|rock|driftwood|shell/u;
export interface WetPlant { readonly id: string; readonly kind: string; readonly tileX: number; readonly tileY: number }

/** Plants of the land that the map still shows on a water tile. */
export function wetPlants(map: MapDocumentV3, registry: ContentRegistry): WetPlant[] {
  const gone = new Set(map.generatedSuppressions);
  return generateSurvivalProceduralDecorations(map.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry).map(({ id, kind, tileX, tileY }) => ({ id: `decoration-${id}`, kind, tileX, tileY }))
    .filter(({ id, kind, tileX, tileY }) => !gone.has(id) && !AT_HOME.test(kind) && WATER.has(resolvedMapBiomeAt(map, tileX, tileY)));
}
export const withoutPlants = (map: MapDocumentV3, plants: readonly WetPlant[]): MapDocumentV3 => normalizeMapDocumentV3({ ...map, generatedSuppressions: [...map.generatedSuppressions, ...plants.map(({ id }) => id)] });
/** Wild trees with their foot in water. No map since the mended coasts leaves one there; if one turns up, it needs a move and not this. */
export const wetTrees = (map: MapDocumentV3, tables: RowTables): string[] => (tables.world_resource ?? []).filter(row => Number(row.spaceId ?? 0) === 0 && /^tree_/u.test(String(row.kind)) && WATER.has(resolvedMapBiomeAt(map, Number(row.tileX), Number(row.tileY)))).map(row => `${String(row.kind)} at ${row.tileX},${row.tileY}`);

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const { registry, report } = buildContentRegistry([...state.contentRows ?? bootstrapContentRows()]); if (!report.valid) throw new Error('the live content is not valid');
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks), plants = wetPlants(base, registry), trees = wetTrees(base, tables);
  if (plants.length === 0) throw new Error('no plant of the land stands in water; there is nothing to do');
  const target = parseMapDocumentV3(JSON.stringify(withoutPlants(base, plants)), landmarks), delta = createMapDocumentDelta(base, target);
  if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
  for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base], ['hidden-plants.json', plants]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
  const kinds = new Map<string, number>(); for (const { kind } of plants) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) without plants in the water -> ${mapDocumentSemanticHash(target)}\n${plants.length} plants go: ${[...kinds].map(([kind, count]) => `${count} ${kind}`).join(', ')}`);
  if (trees.length > 0) console.log(`${trees.length} wild trees stand in water and stay: ${trees.slice(0, 20).join('; ')}`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
