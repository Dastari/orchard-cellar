/* global URL, console, process */
/**
 * Brings the painted sheets of the Delves into the game's assets:
 *   packages/assets/{props,tiles}/delves/<name>.{sprite,tile}.json   native drawing made from the painted one
 *   packages/assets/detail/delves/<name>.hd2.png                     the painted frames
 * DELVE_ART=<folder of the sheets> node scripts/import-delve-art.mjs [name...]
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readPng } from './willowharbour-village/png.mjs';
const ART = process.env.DELVE_ART ?? '/home/toby/projects/orchard-art-revamp/art/hd/out/delves/new/';
const root = new URL('../packages/assets/', import.meta.url).pathname, only = process.argv.slice(2);
for (const dir of ['props/delves', 'tiles/delves', 'detail/delves']) mkdirSync(root + dir, { recursive: true });
const CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', COLOURS = 40;
/** Frames a second of what moves by itself. */
const FPS = { torch: 8, lamp: 8, eye: 6, fire: 8, spring: 7, glint: 5, drip: 9, bat: 12, source: 5, stall: 3, door: 7, rime: 5, amber: 5, spore: 5, dune: 5, mouth: 6, shaft: 5, board: 1, rack: 8, monument: 6 };
/** Native pixel = the most frequent of its four; then the rarest colours join their nearest neighbour until the palette fits. */
function native(png, width, height, count) {
  const frames = Array.from({ length: count }, (_, f) => Array.from({ length: width * height }, (_, cell) => {
    const x = (cell % width) * 2 + f * width * 2, y = Math.floor(cell / width) * 2, seen = new Map();
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const o = ((y + b) * png.width + x + a) * 4, alpha = png.data[o + 3], key = alpha === 0 ? -1 : alpha < 255 ? -2 : (png.data[o] << 16) | (png.data[o + 1] << 8) | png.data[o + 2];
      seen.set(key, (seen.get(key) ?? 0) + (key >= 0 ? 1.01 : 1));
    }
    return [...seen].sort((p, q) => q[1] - p[1])[0][0];
  }));
  const uses = new Map(); for (const key of frames.flat()) if (key >= 0) uses.set(key, (uses.get(key) ?? 0) + 1);
  const becomes = new Map([...uses.keys()].map(key => [key, key]));
  const far = (a, b) => ((a >> 16) - (b >> 16)) ** 2 + (((a >> 8) & 255) - ((b >> 8) & 255)) ** 2 * 1.4 + ((a & 255) - (b & 255)) ** 2;
  while (uses.size > COLOURS) {
    const [rare, n] = [...uses].sort((p, q) => p[1] - q[1])[0]; uses.delete(rare);
    const near = [...uses.keys()].sort((p, q) => far(p, rare) - far(q, rare))[0]; uses.set(near, uses.get(near) + n);
    for (const [from, to] of becomes) if (to === rare) becomes.set(from, near);
  }
  const keys = [...uses.keys()].sort((a, b) => a - b), letter = new Map(keys.map((key, k) => [key, CHARS[k]])), shaded = frames.some(frame => frame.includes(-2)), shade = CHARS[keys.length];
  return {
    shaded, palette: { ...Object.fromEntries(keys.map((key, k) => [CHARS[k], '#' + key.toString(16).padStart(6, '0')])), ...(shaded ? { [shade]: '#00000064' } : {}) },
    rows: frames.map(frame => Array.from({ length: height }, (_, y) => frame.slice(y * width, (y + 1) * width).map(key => key === -1 ? '.' : key === -2 ? shade : letter.get(becomes.get(key))).join(''))),
  };
}
let done = 0;
for (const file of readdirSync(ART).filter(name => name.endsWith('.json')).sort()) {
  const info = JSON.parse(readFileSync(ART + file, 'utf8')), short = info.name;
  if (only.length > 0 && !only.some(word => short.includes(word))) continue;
  const icon = short.startsWith('icon_');
  const tile = !icon && /_(?:wall|floor|patch|shallow|deep|shade)$/u.test(short), name = icon ? short : `${tile ? 'tile' : 'prop'}_${short}`, [width, height] = info.size, groups = Object.entries(info.frames);
  const png = readPng(`${ART}${short}.hd2.png`), art = native(png, width, height, groups.reduce((sum, [, n]) => sum + n, 0)), fps = icon ? undefined : FPS[short.split('_')[1]];
  let from = 0;
  const document = {
    name, category: icon ? 'ui' : tile ? 'tiles' : 'props', size: info.size, anchor: info.anchor, frameKinds: Object.fromEntries(groups.map(([group, n]) => [group, n === 1 ? 'state' : fps !== undefined && !tile ? 'animation' : 'variant'])),
    ...(fps === undefined || tile ? {} : { animationFps: Object.fromEntries(groups.filter(([, n]) => n > 1).map(([group]) => [group, fps])) }),
    approved: true, tags: icon ? ['ui.icon', 'source.orchard_original'] : tile ? ['delve', 'variant.sheet', ...(short.endsWith('_wall') ? ['terrain.cliff', 'terrain.structural'] : [])] : ['delve'],
    placement: icon ? { layer: 'ui', builderAvailable: false } : { layer: tile ? 'ground' : 'object', footprint: [Math.max(1, Math.round(width / 16)), 1], blocksMovement: tile && /_(?:wall|deep)$/u.test(short), builderAvailable: false },
    importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/${icon ? 'icons' : 'delves'}/${name}.hd2.png`, sourcePaletteMode: 'exact', sourcePalette: art.palette, ...(art.shaded && !tile && !icon ? { bakedShadowColor: '#00000064' } : {}),
    frames: Object.fromEntries(groups.map(([group, n]) => { const rows = art.rows.slice(from, from + n); from += n; return [group, rows]; })),
  };
  writeFileSync(icon ? `${root}ui/${name}.sprite.json` : `${root}${tile ? 'tiles' : 'props'}/delves/${name}.${tile ? 'tile' : 'sprite'}.json`, JSON.stringify(document) + '\n');
  copyFileSync(`${ART}${short}.hd2.png`, `${root}detail/${icon ? 'icons' : 'delves'}/${name}.hd2.png`);
  if (icon) copyFileSync(`${ART}${short}.hd4.png`, `${root}detail/icons/${name}.hd4.png`);
  done += 1;
}
console.log(`${done} sheets`);
