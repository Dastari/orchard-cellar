/* global console, process */
/**
 * Bakes the paintings of the Cellar Delve's screens into small picture sheets (wiki: Systems/Cellar Delve).
 *
 *   node scripts/bake-delve-pictures.mjs <art checkout>/art/hd [sheet ...]
 *   node scripts/bake-delve-pictures.mjs <art checkout>/art/hd join
 *   node scripts/bake-delve-pictures.mjs <art checkout>/art/hd letters     the great letters, for title-face.ts
 *
 * The drawings are in families/uinext/delve of the art checkout. Every sheet is one indexed PNG in
 * packages/ui/src/kit/delve/pictures; `join` writes where each picture lies into delve-sheets.json. Sheets named on the
 * command line are baked again and the others stay, so several can be baked at once in processes of their own.
 */
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { indexed, pack } from './picture-sheets.mjs';

const [, , artRoot, ...wanted] = process.argv;
if (!artRoot) throw new Error('Say where the art lies: node scripts/bake-delve-pictures.mjs <art checkout>/art/hd [sheet ...]');
const target = resolve(import.meta.dirname, '../packages/ui/src/kit/delve'), pictures = resolve(target, 'pictures'), parts = resolve(pictures, '.parts');
mkdirSync(parts, { recursive: true });

if (wanted[0] === 'join') {
  const file = resolve(target, 'delve-sheets.json');
  let known = {};
  try { known = JSON.parse(readFileSync(file, 'utf8')); } catch { /* the first bake */ }
  for (const name of readdirSync(parts)) known[name.replace('.json', '')] = JSON.parse(readFileSync(resolve(parts, name), 'utf8'));
  const sorted = Object.entries(known).sort(([a], [b]) => a.localeCompare(b));
  writeFileSync(file, `{\n${sorted.map(([name, sheet]) => `  ${JSON.stringify(name)}: ${JSON.stringify(sheet)}`).join(',\n')}\n}\n`);
  rmSync(parts, { recursive: true });
  process.exit(0);
}

if (wanted[0] === 'letters') {
  const { faces } = await import(pathToFileURL(resolve(artRoot, 'families/fonts/hearth/font.mjs')).href), f = faces.display;
  const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', one = v => { if (!Number.isInteger(v) || v < 0 || v > 63) throw new Error(`Does not fit: ${v}`); return digits[v]; };
  const glyphs = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), '’'].filter(c => f.glyphs[c]).map(c => {
    const g = f.glyphs[c], per = Math.ceil(g.w / 6);
    return c + one(g.w) + one(g.top + 8) + one(g.l + 8) + one(g.r + 8) + one((g.inkShift ?? 0) + 8) + one(g.rows.length)
      + g.rows.map(row => Array.from({ length: per }, (_, k) => one(Number.parseInt(Array.from({ length: 6 }, (_, i) => row[k * 6 + i] === '#' ? '1' : '0').join(''), 2))).join('')).join('');
  });
  const text = glyphs.join(' \n').replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n');
  writeFileSync(resolve(target, 'title-face.ts'), `import type { HearthFaceData } from '../../hearth-font-data.js';\n\n/** Hearth's great letters, for the titles of whole screens. Written by \`scripts/bake-delve-pictures.mjs letters\`; the\n * format is explained in \`hearth-font.ts\`. */\nexport const HEARTH_DISPLAY_FACE: HearthFaceData = {\n  cap: ${f.cap}, ascent: ${f.asc}, descent: ${f.desc}, gap: ${f.gap}, least: ${f.least}, kern: ${f.kern}, kernMore: ${f.kernMore ?? 1}, tight: ${Boolean(f.tight)}, pairs: ${JSON.stringify(f.pairs ?? {})},\n  glyphs: '${text}',\n};\n`);
  process.exit(0);
}

const load = name => import(pathToFileURL(resolve(artRoot, 'families/uinext/delve', name)).href);
const { art, OUT: _out } = await load('card.mjs'); void _out;
const { place } = await load('places.mjs');
await load('hud.mjs'); // adds the signs over the doors and the planter to the paintings
const { REACH, shaft } = await load('shaft.mjs');
const { Wide } = await load('painter.mjs');

const BOONS = ['keen_edge', 'fletchers_eye', 'quick_hands', 'fleet_foot', 'lucky_strike', 'heavy_blows', 'iron_heart', 'field_dressing'];
const DOORS = ['combat', 'elite', 'shop', 'recovery', 'treasure', 'boss'];
const crop = (img, x, y, w, h) => { const data = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j += 1) data.set(img.data.subarray(((y + j) * img.width + x) * 4, ((y + j) * img.width + x + w) * 4), j * w * 4); return { width: w, height: h, data }; };
const dark = ({ width, height, data }, [r, g, b]) => { const out = new Uint8ClampedArray(data); for (let o = 0; o < out.length; o += 4) { out[o] *= r; out[o + 1] *= g; out[o + 2] *= b; } return { width, height, data: out }; };
/** Only what is there, without its empty edge; `at` is where that piece lies. */
const trimmed = img => {
  let a = img.width, b = img.height, c = 0, d = 0;
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) if (img.data[(y * img.width + x) * 4 + 3]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x + 1); d = Math.max(d, y + 1); }
  return c > a ? { ...crop(img, a, b, c - a, d - b), at: [a, b] } : null;
};

// The desk pictures are larger than the window they were composed for (1280 x 720), so they are laid by their middle.
// The phone pictures hang from their upper edge; the lying ones also from the left where the composition leans on it.
const DESK = [1920, 1200], UPRIGHT = [430, 932], FLAT = [932, 430];
const hall = {
  desk: arg => ({ back: place('alcove', ...DESK, { arg, zoom: 2, cx: 320, cy: 180 }) }),
  upright: arg => ({ back: place('alcove', ...UPRIGHT, { arg, zoom: 1.7, cx: 320, cy: 176 + (932 - 844) / 2 / 1.7 }) }),
  flat: arg => ({ back: place('alcove', ...FLAT, { arg, zoom: 1.32, cx: 320, cy: 170 + 20 / 1.32 }) }),
};
const stall = {
  desk: arg => ({ back: place('stall', ...DESK, { arg, zoom: 2, cx: 320, cy: 180 }) }),
  upright: arg => ({ back: place('stall', 430, 250, { arg, zoom: 1.24, cx: 160, cy: 166 }), counter: dark(place('stall', 430, 682, { arg, zoom: 1.24, cx: 480, cy: 400 + 44 / 1.24 }), [.5, .46, .5]) }),
  flat: arg => ({ back: place('stall', ...FLAT, { arg, zoom: 1.12, cx: 382 + 44 / 1.12, cy: 196 + 20 / 1.12 }) }),
};
const SHAFT = {
  desk: { size: DESK, zoom: 1.7, cx: 229, cy: 162 },
  upright: { size: UPRIGHT, zoom: 1, cx: 24, cy: 158 - 210 + 466 },
  flat: { size: FLAT, zoom: .93, cx: 304 + 44 / .93, cy: 158 + 20 / .93 },
};
const DAWN = {
  desk: { size: DESK, zoom: 3.4, cx: 100, cy: -12 },
  upright: { size: UPRIGHT, zoom: 2.5, cx: 0, cy: 72 + 44 / 2.5 },
  flat: { size: FLAT, zoom: 2.4, cx: 100 + 44 / 2.4, cy: 4 + 20 / 2.4 },
};
/** The Delve on a grey day with every room dark, and for every room what its light changes. `glow` pieces are laid with
 * the brighter pixel winning, because the light of two rooms meets in the rock; `room` pieces cover. `here` is the room
 * a run ended in. */
function greyShaft(form) {
  const { size: [W, H], zoom, cx, cy } = SHAFT[form], x0 = cx - W / 2 / zoom, y0 = cy - H / 2 / zoom;
  const sprites = { back: place('shaft', W, H, { arg: 'grey,0,13', zoom, cx, cy }) }, at = {};
  for (let r = 1; r <= 12; r += 1) {
    const [x, y] = REACH[r], reach = r % 4 === 0 ? 116 : 76;
    const a = Math.max(0, Math.floor((x - reach / .72 - x0) * zoom)), b = Math.max(0, Math.floor((y - reach - y0) * zoom));
    const c = Math.min(W, Math.ceil((x + reach / .72 - x0) * zoom)), d = Math.min(H, Math.ceil((y + reach - y0) * zoom)), w = c - a, h = d - b;
    const paint = arg => { const p = new Wide(w, h, { zoom, cx: x0 + (a + w / 2) / zoom, cy: y0 + (b + h / 2) / zoom }); shaft(p, arg); return p.finish().image(); };
    const off = paint('grey,0,13');
    for (const [key, arg] of [['won', `grey,0,0,${r}`], ['here', `grey,0,${r},${r}`]]) {
      const on = paint(arg), glow = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }, room = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      for (let o = 0; o < on.data.length; o += 4) {
        const [p, q] = [on.data, off.data];
        if (p[o] === q[o] && p[o + 1] === q[o + 1] && p[o + 2] === q[o + 2]) continue;
        const i = o / 4 % w, j = Math.floor(o / 4 / w);
        if (i < 3 || j < 3 || i > w - 4 || j > h - 4) continue;
        (p[o] >= q[o] && p[o + 1] >= q[o + 1] && p[o + 2] >= q[o + 2] ? glow : room).data.set(p.subarray(o, o + 4), o);
      }
      for (const [kind, img] of [['glow', glow], ['room', room]]) { const cut = trimmed(img); if (cut) { sprites[`${key}${r}${kind}`] = cut; at[`${key}${r}${kind}`] = [a + cut.at[0], b + cut.at[1]]; } }
    }
  }
  return { sprites, at };
}
const square = (id, s) => art(id, s, s, { zoom: s / 64 });
const each = (ids, sizes) => Object.fromEntries(ids.flatMap(id => sizes.map(s => [`${id}:${s}`, square(id, s)])));

const SHEETS = {
  'boons-tall': () => ({ sprites: Object.fromEntries(BOONS.flatMap(id => [[id, art(id, 238, 164)], [`${id}:high`, art(id, 238, 202)]])), wide: 238 * 4 }),
  'boons-row': () => ({ sprites: Object.fromEntries(BOONS.map(id => [id, art(id, 128, 152)])), wide: 128 * 8 }),
  'boons-flat': () => ({ sprites: Object.fromEntries(BOONS.map(id => [id, art(id, 190, 92, { zoom: 2.2, cx: 32, cy: 31 })])), wide: 190 * 4 }),
  emblems: () => ({ sprites: each(BOONS, [24, 26, 32, 36, 38, 40, 46, 52]), wide: 440 }),
  signs: () => ({ sprites: { ...each(DOORS, [72, 48]), 'recovery:64': square('recovery', 64) }, wide: 72 * 6 }),
  planter: () => ({ sprites: { ...Object.fromEntries([154, 118, 104, 82, 58, 50].map(s => [`planter:${s}`, art('planter', s, s)])), ...each(['combat', 'quick_hands', 'treasure', 'boss'], [64]) }, wide: 330 }),
};
for (const form of ['desk', 'upright', 'flat']) {
  for (const act of ['cavern', 'caldera', 'crypt']) {
    SHEETS[`hall-${act}-${form}`] = () => ({ sprites: hall[form](act) });
    SHEETS[`stall-${act}-${form}`] = () => ({ sprites: stall[form](act) });
  }
  const whole = (sky, { size, ...view }) => ({ back: place('shaft', ...size, { arg: sky, ...view }) });
  SHEETS[`shaft-night-${form}`] = () => ({ sprites: whole('night,0,0', SHAFT[form]) });
  SHEETS[`shaft-dawn-${form}`] = () => ({ sprites: whole('dawn,12,0', DAWN[form]) });
  SHEETS[`shaft-grey-${form}`] = () => greyShaft(form);
}
for (const name of wanted.length > 0 ? wanted : Object.keys(SHEETS)) {
  const { sprites, at: places = {}, wide } = SHEETS[name](), { sheet, at } = pack(sprites, wide ? { width: wide } : {}), { png, colours, moved } = indexed(sheet);
  writeFileSync(resolve(pictures, `${name}.png`), png);
  writeFileSync(resolve(parts, `${name}.json`), JSON.stringify(Object.fromEntries(Object.entries(at).map(([key, rect]) => [key, [...rect, ...(places[key] ?? [])]]))));
  console.log(name, `${sheet.width}x${sheet.height}`, `${colours} colours (${moved} px moved)`, `${(png.length / 1024).toFixed(1)} KB`);
}
