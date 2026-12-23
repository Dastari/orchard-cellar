/* global console, process */
/**
 * Keeps the new island as a file: its cells, slopes, objects, prefabs and anchors, with a fingerprint of the island it replaces.
 *   node scripts/willowharbour-village/save-island.mjs [old map] [new map]
 * `apply.ts` puts it into a live map. Everything outside the island stays as that map has it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { BOX, fingerprint, inIsland } from './island.mjs';
const read = path => { const file = JSON.parse(readFileSync(path, 'utf8')); return file.document ?? file; };
const base = read(process.argv[2] ?? '/home/toby/.local/state/orchard-release/20261218-bca1d920/readback/live-map.json'), map = read(process.argv[3] ?? 'output/village/draft.json');
const objects = map.objects.filter(o => inIsland(o.tileX, o.tileY)), known = new Set(base.prefabs.map(p => p.id)), slope = t => inIsland(t.lowerTileX, t.lowerTileY);
const island = { note: 'The island of Willowharbour, World-D1. apply.ts puts it into a live map.', box: BOX, base: fingerprint(base),
  cells: Object.fromEntries(Object.entries(map.cells).filter(([k]) => inIsland(...k.split(',').map(Number)))),
  transitions: map.transitions.filter(slope), prefabs: map.prefabs.filter(p => !known.has(p.id)), objects, anchors: map.anchors.filter(a => inIsland(a.tileX, a.tileY)) };
writeFileSync('scripts/willowharbour-village/island.json.gz', gzipSync(JSON.stringify(island), { level: 9 }));
console.log(Object.keys(island.cells).length, 'cells', objects.length, 'objects', island.prefabs.length, 'new prefabs', island.transitions.length, 'slopes');
