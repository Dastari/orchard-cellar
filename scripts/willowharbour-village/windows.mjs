/* global URL, console, process */
/**
 * The lit window panes of the lived-in houses: the glass of the native drawing, and the redrawn night art for detail. They are drawn over a house whose own
 * drawing stays as it is. Prints the table for packages/engine/src/house-windows.ts.
 *   nice node scripts/willowharbour-village/windows.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng, writePng } from './png.mjs';
const ART = process.env.VILLAGE_ART ?? '/home/toby/projects/orchard-art-revamp/art/hd/out';
const root = new URL('../../packages/assets/', import.meta.url).pathname, CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const HOUSES = ['hearth_inn', 'hearth_guild', 'hearth_garden_cottage', 'hearth_orchard_cottage', 'hearth_general_store', 'hearth_furnisher', 'hearth_smith', 'hearth_carpenter', 'fisherman_hut', 'farmhouse'];
const table = {};
for (const house of HOUSES) {
  const from = `building_cf_${house}`, name = `building_windows_${house.replace('hearth_', '')}`, png = readPng(`${ART}/structures/new/${from}_lit.hd2.png`);
  const native = JSON.parse(readFileSync(`${root}buildings/${from}.sprite.json`, 'utf8')), { size } = native, W = png.width / 2, H = png.height / 2;
  if (W !== size[0] || H !== size[1]) throw new Error(`${from}: ${W}x${H} is not ${size}`);
  const at = (x, y) => { const o = (y * png.width + x) * 4; return png.data[o + 3] ? '#' + [0, 1, 2].map(i => png.data[o + i].toString(16).padStart(2, '0')).join('') : null; };
  // At native size the houses are another drawing: there the panes are its own blue glass, lit.
  // (Below row 102 the same blue is water in a barrel.)
  const glass = { '#0098dc': '#ffa23a', '#00cdf9': '#ffe08a' }, cells = native.frames.base[0].map((row, y) => [...row].map(c => y > 102 ? null : glass[native.sourcePalette[c]] ?? null));
  let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) if (at(x, y) || cells[y >> 1][x >> 1]) { x0 = Math.min(x0, x >> 1); x1 = Math.max(x1, x >> 1); y0 = Math.min(y0, y >> 1); y1 = Math.max(y1, y >> 1); }
  const w = Math.ceil((x1 - x0 + 1) / 16) * 16, h = Math.ceil((y1 - y0 + 1) / 16) * 16, colours = [...new Set(cells.flat().filter(Boolean))].sort(), rows = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => { const c = cells[y0 + y]?.[x0 + x]; return c ? CHARS[colours.indexOf(c)] : '.'; }).join(''));
  const data = new Uint8ClampedArray(w * h * 16); for (let y = 0; y < h * 2 && y0 * 2 + y < png.height; y++) data.set(png.data.subarray(((y0 * 2 + y) * png.width + x0 * 2) * 4, ((y0 * 2 + y) * png.width + Math.min(png.width, (x0 + w) * 2)) * 4), y * w * 8);
  const detail = `detail/village/${name}.hd2.png`; writePng(root + detail, { width: w * 2, height: h * 2, data });
  writeFileSync(`${root}buildings/${name}.sprite.json`, JSON.stringify({ name, category: 'buildings', size: [w, h], anchor: [0, 0], frameKinds: { base: 'state' }, approved: true, tags: ['village', 'windows'],
    placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false }, importedFrom: `${name}.hd2.png`, sourcePath: 'packages/assets/' + detail, sourcePaletteMode: 'exact', sourcePalette: Object.fromEntries(colours.map((c, i) => [CHARS[i], c])), frames: { base: [rows] } }) + '\n');
  // Windows closer than five pixels are one window for the light they throw.
  const groups = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (![cells[y][x], at(x * 2, y * 2), at(x * 2 + 1, y * 2), at(x * 2, y * 2 + 1), at(x * 2 + 1, y * 2 + 1)].some(Boolean)) continue; const near = groups.filter(g => x >= g[0] - 5 && x <= g[2] + 5 && y >= g[1] - 5 && y <= g[3] + 5); const all = [[x, y, x, y], ...near]; for (const g of near) groups.splice(groups.indexOf(g), 1); groups.push([Math.min(...all.map(g => g[0])), Math.min(...all.map(g => g[1])), Math.max(...all.map(g => g[2])), Math.max(...all.map(g => g[3]))]); }
  table[from] = { art: name, panes: groups.map(g => [g[0], g[1], g[2] - g[0] + 1, g[3] - g[1] + 1]).sort((a, b) => a[0] - b[0]), x: x0, y: y0 };
}
for (const [house, row] of Object.entries(table)) console.log(`  ${house}: ${JSON.stringify(row)},`);
