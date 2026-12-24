/**
 * Puts the first painting of the named regions into the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/map-regions/apply.ts <directory with live-state.json> [--again]
 * Writes candidate-map.json and candidate-delta.json beside it, and `candidate-delta.json` holds names only: no tile, thing or rule changes.
 * Refuses a map that has regions already, because somebody may have painted them by hand; `--again` puts this painting over them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, mapDocumentSemanticHash, mapRegionTileCount, mapRegionWarnings, normalizeMapDocumentV3,
  parseMapDocumentV3, parseMapRegions, resolvedMapBiomeAt, TOPSIDE_SPACE_ID, type ContentDefinitionRow } from '../../packages/sim/src/index.js';

const directory = resolve(process.argv[2] ?? '');
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] };
const { registry, report } = buildContentRegistry([...state.contentRows]);
if (!report.valid) throw new Error('the live content is not valid');
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
if ((base.regions?.length ?? 0) > 0 && !process.argv.includes('--again')) throw new Error(`the map has ${base.regions!.length} regions already; pass --again to replace them`);
const regions = parseMapRegions(JSON.parse(readFileSync(new URL('./regions.json', import.meta.url), 'utf8')), base.width, base.height);
const target = normalizeMapDocumentV3({ ...base, regions }), delta = createMapDocumentDelta(base, target);
if (Object.keys(delta.collections ?? {}).some(name => name !== 'regions') || delta.metadata !== undefined) throw new Error('the change touches more than the regions');
if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
writeFileSync(join(directory, 'candidate-map.json'), JSON.stringify(target)); writeFileSync(join(directory, 'candidate-delta.json'), JSON.stringify(delta));
console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ${regions.length} names -> ${mapDocumentSemanticHash(target)}, change of ${JSON.stringify(delta).length} characters`);
for (const region of regions) if (region.kind !== 'island') console.log(`  ${region.name}: ${mapRegionTileCount(region)} tiles`);
for (const warning of mapRegionWarnings(regions, base.width, base.height, (x, y) => resolvedMapBiomeAt(base, x, y) !== 'water')) console.log(`  warning: ${JSON.stringify(warning)}`);
