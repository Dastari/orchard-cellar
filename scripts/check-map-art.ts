import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MapDocumentV3 } from '@orchard/sim';
import type { AtlasMetadata } from '@orchard/ui';
import { missingMapArt } from '../packages/engine/src/map-art-check.js';

/** Lists every kind of thing on a map that would show as the missing picture.
 *   npx tsx scripts/check-map-art.ts <map.json> [folder of the built art]
 * The map is a copy of the published one; nothing is read from a world. Ends with 1 when something is missing. */
const [file, art = 'packages/assets/generated'] = process.argv.slice(2);
if (file === undefined) throw new Error('usage: check-map-art <map.json> [folder of the built art]');
const map = JSON.parse(readFileSync(file, 'utf8')) as MapDocumentV3;
const drawings = new Map<string, AtlasMetadata>();
for (const name of readdirSync(art)) if (/^atlas_.*\.meta\.json$/u.test(name)) {
  for (const [asset, record] of Object.entries((JSON.parse(readFileSync(join(art, name), 'utf8')) as { assets: Record<string, AtlasMetadata> }).assets)) drawings.set(asset, record);
}
const missing = missingMapArt(map, name => drawings.get(name));
console.log(`${map.objects.length} things of ${map.prefabs.length} kinds, ${map.landmarks.length} landmarks, ${drawings.size} pieces of art: ${missing.length} kinds missing`);
for (const { asset, drawing, why, things, first } of missing) console.log(`  ${asset} (${drawing}): ${why}, ${things} things, the first is ${first}`);
process.exitCode = missing.length === 0 ? 0 : 1;
