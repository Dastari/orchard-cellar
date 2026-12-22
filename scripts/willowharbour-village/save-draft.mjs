/* global console */
/**
 * Keeps the drafted island as a file: its cells, slopes, objects and the prefabs those use. The rest of the world is as in the source map.
 * A draft for review: nothing reads it and nothing publishes it.   node scripts/willowharbour-village/save-draft.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { BOX, inBox } from './draft.mjs';
const map = JSON.parse(readFileSync('output/village/draft.json', 'utf8')), here = (x, y) => inBox(x, y);
const objects = map.objects.filter((o) => here(o.tileX, o.tileY)), used = new Set(objects.map((o) => o.prefabId));
const island = { note: 'Willowharbour redesign, draft for approval, never published.', baseMap: map.id, baseRevision: map.revision, box: BOX,
  cells: Object.fromEntries(Object.entries(map.cells).filter(([q]) => here(...q.split(',').map(Number)))),
  transitions: map.transitions.filter((t) => here(t.lowerTileX, t.lowerTileY)), prefabs: map.prefabs.filter((p) => used.has(p.id)), objects };
writeFileSync('scripts/willowharbour-village/island-draft.json.gz', gzipSync(JSON.stringify(island), { level: 9 }));
console.log(Object.keys(island.cells).length, 'cells', objects.length, 'objects', island.prefabs.length, 'prefabs', island.transitions.length, 'slopes');
