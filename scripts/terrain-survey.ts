/**
 * Lists the places of a map that no tile set can draw properly (packages/sim/src/terrain-survey.ts), by kind and by tile.
 *
 *   npx tsx scripts/terrain-survey.ts --map live-map.json [--box 224,224,607,607] [--out report.json] [--at-most 0]
 *
 * Reads a map document, or a file with one in `mapRow.documentJson`; writes nothing but the report.
 * Exit code: 0, or 2 when `--at-most` is given and the map has more faults than that which the map itself can mend.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { activeSurvivalLandmarks, bootstrapContentRegistry, parseMapDocumentV3, surveyMapDocument, TERRAIN_FAULT_KINDS, terrainFaultMessage, TOPSIDE_SPACE_ID } from '../packages/sim/src/index.js';

const option = (name: string) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
const file = JSON.parse(readFileSync(option('map') ?? '', 'utf8')) as { mapRow?: { documentJson: string } };
const registry = bootstrapContentRegistry();
const map = parseMapDocumentV3(file.mapRow?.documentJson ?? JSON.stringify(file), activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID));
const [minX = 0, minY = 0, maxX = map.width - 1, maxY = map.height - 1] = option('box')?.split(',').map(Number) ?? [];
// Without a box also the places nobody gets out of.
const faults = surveyMapDocument(map, option('box') === undefined ? undefined : { minX, minY, maxX, maxY }, registry);
for (const kind of TERRAIN_FAULT_KINDS) {
  const list = faults.filter(fault => fault.kind === kind);
  console.log(`${kind}: ${list.length} places, ${list.reduce((sum, { tiles }) => sum + tiles.length, 0)} tiles`);
  for (const detail of new Set(list.map(fault => fault.detail))) {
    const same = list.filter(fault => fault.detail === detail);
    console.log(`  ${terrainFaultMessage(same[0]!)}, ${same[0]!.source}: ${same.length} at ${same.slice(0, 12).map(({ tileX, tileY, tiles }) => `${tileX},${tileY}${tiles.length > 1 ? ` (${tiles.length})` : ''}`).join('; ')}${same.length > 12 ? '; ...' : ''}`);
  }
}
const out = option('out'); if (out !== undefined) writeFileSync(out, `${JSON.stringify({ box: { minX, minY, maxX, maxY }, faults }, null, 1)}\n`);
const most = option('at-most'); if (most !== undefined && faults.filter(({ source }) => source === 'map').length > Number(most)) process.exitCode = 2;
