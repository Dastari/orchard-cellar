/** node art/custom/skill-window/bake.mjs <art/hd folder of the art workshop>
 * Bakes the pictures of the skill window from the approved drawings: one landscape for each road, one scene for each
 * kind of work (desktop and phone width), the pictures of the trades that come later, and the two recoloured frames.
 * The ichor road is left out: its look is being drawn again. */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL, URL } from 'node:url';

const shop = process.argv[2]; if (!shop) throw new Error('Name the art/hd folder');
const skills = file => import(pathToFileURL(`${shop}/families/uinext/skills/${file}`));
const [{ K, FRAMES, GROUND }, { ROADS }, { readPng }] = await Promise.all([skills('parts.mjs'), skills('window.mjs'), import(pathToFileURL(`${shop}/engine/png.mjs`))]);
const pictures = new URL('../../../packages/ui/public/ui/skills/', import.meta.url), detail = new URL('../../../packages/assets/detail/ui/', import.meta.url), assets = new URL('../../../packages/assets/ui/', import.meta.url);

const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), sum = Buffer.alloc(4); n.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([n, body, sum]); };
/** An indexed PNG. Beyond 256 colours the rarest ones take the nearest that stays. */
function indexed({ width, height, data }) {
  const count = new Map(), key = o => data[o + 3] === 0 ? -1 : data[o] << 16 | data[o + 1] << 8 | data[o + 2];
  for (let o = 0; o < data.length; o += 4) { if (data[o + 3] !== 0 && data[o + 3] !== 255) throw new Error('hard pixels only'); const k = key(o); count.set(k, (count.get(k) ?? 0) + 1); }
  const all = [...count].sort((a, b) => (b[0] === -1) - (a[0] === -1) || b[1] - a[1]).map(([k]) => k), keep = all.slice(0, 256), at = new Map(keep.map((k, i) => [k, i]));
  for (const k of all.slice(256)) { let best = 1e9, pick = 0; keep.forEach((q, i) => { if (q < 0) return; const d = [16, 8, 0].reduce((s, n) => s + ((k >> n & 255) - (q >> n & 255)) ** 2, 0); if (d < best) { best = d; pick = i; } }); at.set(k, pick); }
  const rows = Buffer.alloc((width + 1) * height); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = at.get(key((y * width + x) * 4));
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(keep.flatMap(k => k < 0 ? [0, 0, 0] : [k >> 16 & 255, k >> 8 & 255, k & 255]))),
    ...(keep[0] === -1 ? [chunk('tRNS', Buffer.from([0]))] : []), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const save = (folder, name, c) => { const file = indexed(c); writeFileSync(new URL(name, folder), file); console.log(name, `${c.width}x${c.height}`, Math.round(file.length / 1024), 'KiB'); };
/** A painter of the workshop with one of its steps left out. */
async function without(name, step, other) {
  const source = readFileSync(`${shop}/families/uinext/skills/${name}`, 'utf8'); if (!source.includes(step)) throw new Error(`${name} paints differently now`);
  const folder = mkdtempSync(join(tmpdir(), 'skill-art-')), file = join(folder, name);
  try { writeFileSync(file, source.replace(step, other).replace(/from '(\.[^']+)'/g, (_, path) => `from '${new URL(path, pathToFileURL(`${shop}/families/uinext/skills/`))}'`)); return await import(pathToFileURL(file)); } finally { rmSync(folder, { recursive: true }); }
}
// The land of magic as it was before the first ichor drawing grew into its far end, and the scenes without their words:
// what a skill gives is written beside them, from the skill data.
ROADS.magic.world = (await without('worlds.mjs', 'corrupt(c, x, y, w, h, 968);', '')).sanctumRoad;
const { SCENES } = await without('scenes.mjs', "K.text(c, x, y, t, { face, colour, outline: '#180a10', align: 'center' })", '0');
if (!process.argv.includes('--frames')) { for (const [name, road] of Object.entries(ROADS)) { if (name === 'ichor') continue; const c = K.canvas(1196, 410); road.world(c, 0, 0, 1196, 410, road.part); save(pictures, `road-${name}.png`, c); }
for (const [name, scene] of Object.entries(SCENES)) { if (name === 'bones') continue; for (const [size, w, h] of [['', 242, 136], ['-wide', 348, 110]]) { const c = K.canvas(w, h); scene(c, 0, 0, w, h); save(pictures, `scene-${name}${size}.png`, c); } }
const trades = ['icon_cf_hammer', 'item_cf_leather', 'icon_craft_linen_cloth', 'item_cf_plank', 'item_cf_ruby_gem'], sheet = K.canvas(trades.length * 32, 32);
trades.forEach((name, i) => K.blit(sheet, readPng(`${shop}/out/icons/${name}.hd2.png`), i * 32, 0)); save(pictures, 'trades.png', sheet); }
// The two frames: the drawing at twice the size, and the native one every second pixel of it, as the kit's other frames are.
const letters = [...'0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'];
for (const name of ['war', 'forge']) {
  const c = FRAMES[name].make(), w = c.width / 2, h = c.height / 2; save(detail, `ui_orchard_kit_frame_${name}.hd2.png`, c);
  const like = JSON.parse(readFileSync(new URL('ui_orchard_kit_frame_workshop.sprite.json', assets), 'utf8')), workshop = FRAMES.workshop.make(), colours = new Map(), palette = {};
  const hex = (d, o) => '#' + [0, 1, 2].map(k => d[o + k].toString(16).padStart(2, '0')).join('');
  // Each native pixel keeps the place its workshop colour has among the four pixels it stands for.
  const frame = like.frames.base[0].map((row, y) => [...row].map((letter, x) => { if (letter === '.') return '.'; const was = like.sourcePalette[letter]; let from = ((y * 2) * c.width + x * 2) * 4; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((y * 2 + j) * c.width + x * 2 + i) * 4; if (hex(workshop.data, o) === was) { from = o; break; } }
    const colour = hex(c.data, from); if (!colours.has(colour)) { const next = letters[colours.size]; if (!next) throw new Error('too many colours'); colours.set(colour, next); palette[next] = colour; } return colours.get(colour); }).join(''));
  if (frame.length !== h || frame[0].length !== w) throw new Error('frame size');
  const native = K.canvas(w, h); frame.forEach((row, y) => [...row].forEach((letter, x) => letter !== '.' && K.set(native, x, y, palette[letter]))); save(new URL('../ui-kit/', import.meta.url), `ui_orchard_kit_frame_${name}.png`, native);
  writeFileSync(new URL(`ui_orchard_kit_frame_${name}.sprite.json`, assets), `${JSON.stringify({ ...like, name: `ui_orchard_kit_frame_${name}`, importedFrom: `ui_orchard_kit_frame_${name}.png`, sourcePath: `art/custom/ui-kit/ui_orchard_kit_frame_${name}.png`, frames: { base: [frame] }, sourcePalette: palette }, null, 2)}\n`);
}
// Cards on the two grounds: sunk for what is only read, raised for what can be chosen.
{
  const like = JSON.parse(readFileSync(new URL('ui_orchard_kit_card.sprite.json', assets), 'utf8')), name = 'ui_orchard_kit_card_skills', groups = {}, shown = {}, colours = new Map(), palette = {};
  for (const ground of ['war', 'forge']) for (const kind of ['sunk', 'plank']) { const c = K.canvas(40, 40); K.card(c, GROUND[ground], 0, 0, 40, 40, { kind }); shown[`${kind}_${ground}`] = c; }
  const strip = K.canvas(160, 40), native = K.canvas(80, 20);
  Object.entries(shown).forEach(([group, c], index) => { K.blit(strip, c, index * 40, 0);
    groups[group] = [Array.from({ length: 20 }, (_, y) => Array.from({ length: 20 }, (_, x) => { const o = (y * 2 * 40 + x * 2) * 4; if (c.data[o + 3] === 0) return '.'; const colour = '#' + [0, 1, 2].map(k => c.data[o + k].toString(16).padStart(2, '0')).join(''); if (!colours.has(colour)) { const next = letters[colours.size]; colours.set(colour, next); palette[next] = colour; } K.set(native, index * 20 + x, y, colour); return colours.get(colour); }).join(''))]; });
  save(detail, `${name}.hd2.png`, strip); save(new URL('../ui-kit/', import.meta.url), `${name}.png`, native);
  writeFileSync(new URL(`${name}.sprite.json`, assets), `${JSON.stringify({ ...like, name, frames: groups, frameKinds: Object.fromEntries(Object.keys(groups).map(group => [group, 'state'])), sourcePalette: palette, importedFrom: `${name}.png`, sourcePath: `art/custom/ui-kit/${name}.png` }, null, 2)}\n`);
}
