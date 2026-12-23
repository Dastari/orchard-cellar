/* global URL, console */
/**
 * Three houses for the river homes, made from cottages the game already draws, each with a roof of its own colour.
 * Their anchor is the foot of the door, as with every other house of the village.   node scripts/willowharbour-village/homes.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng, writePng } from './png.mjs';
const root = new URL('../../packages/assets/', import.meta.url).pathname;
/** [source, new name, anchor, the eave (native row), roof hue from..to, new hue, saturation, lightness] */
const HOMES = [
  ['building_cf_fisherman_hut', 'building_village_river_hut', [40, 95], 68, 130, 215, 28, .30, 1.12],
  ['building_cf_hearth_orchard_cottage', 'building_village_river_cottage', [40, 79], 57, 150, 215, 8, .48, 1.12],
  ['building_cf_farmhouse', 'building_village_farmhouse', [40, 111], 82, 300, 366, 212, .34, 1.12],
];
const hsl = (r, g, b) => { r /= 255; g /= 255; b /= 255; const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo; return [d === 0 ? 0 : 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4), d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l]; };
const rgb = (h, s, l) => [0, 8, 4].map(n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
for (const [from, name, anchor, eave, low, high, hue, sat, light] of HOMES) {
  const dye = (r, g, b) => { const [h, s, l] = hsl(r, g, b), at = h < 10 ? h + 360 : h; return s < .15 || at < low || at > high ? null : rgb(hue, sat, Math.min(.9, l * light)); };
  const source = JSON.parse(readFileSync(`${root}buildings/${from}.sprite.json`, 'utf8')), palette = { ...source.sourcePalette }, swap = new Map(), free = [...'0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(c => !(c in palette));
  for (const [key, hex] of Object.entries(source.sourcePalette)) { if (hex.length !== 7) continue; const to = dye(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))); if (to) { const next = free.shift(); palette[next] = '#' + to.map(v => v.toString(16).padStart(2, '0')).join(''); swap.set(key, next); } }
  const frames = { base: source.frames.base.map(rows => rows.map((row, y) => y >= eave ? row : [...row].map(c => swap.get(c) ?? c).join(''))) }, seen = new Set(frames.base.flat().join(''));
  writeFileSync(`${root}buildings/${name}.sprite.json`, JSON.stringify({ name, category: 'buildings', size: source.size, anchor, frameKinds: { base: 'state' }, approved: true, tags: ['village'],
    placement: { layer: 'object', footprint: [5, 3], blocksMovement: true, builderAvailable: false }, sourcePalette: Object.fromEntries(Object.entries(palette).filter(([k]) => seen.has(k))), sourcePaletteMode: 'exact', frames }) + '\n');
  const png = readPng(`${root}detail/structures/${from}.hd2.png`), data = png.data.slice();
  for (let i = 0; i < data.length; i += 4) { if (data[i + 3] !== 255 || i / 4 / png.width >= eave * 2) continue; const to = dye(data[i], data[i + 1], data[i + 2]); if (to) data.set(to, i); }
  writePng(`${root}detail/village/${name}.hd2.png`, { ...png, data }); console.log(name, png.width / 2, png.height / 2, swap.size, 'colours');
}
