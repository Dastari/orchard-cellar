/** node art/custom/memory-stones/bake.mjs <art/hd folder of the art workshop>
 * The memory stone in all its states: the 64 and 32 px drawings, a 16 px sprite made from the small one and the sheet of
 * those sprites beside this file. */
import { copyFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import process from 'node:process';
import { URL } from 'node:url';

const shop = process.argv[2]; if (!shop) throw new Error('Name the art/hd folder');
const { createCanvas, loadImage } = createRequire(import.meta.url)('@napi-rs/canvas'), assets = new URL('../../../packages/assets/', import.meta.url), SHEET = 'memory-stones.png';
const STATES = ['empty', 'home', 'desert', 'forest', 'falls', 'ash', 'worn'], sheet = createCanvas(STATES.length * 16, 16), paper = sheet.getContext('2d'), LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz';
const hex = (data, at) => data[at + 3] < 128 ? null : `#${[0, 1, 2].map(k => data[at + k].toString(16).padStart(2, '0')).join('')}`;
const bright = colour => colour === null ? -1 : [1, 3, 5].reduce((sum, at, k) => sum + parseInt(colour.slice(at, at + 2), 16) * [3, 6, 1][k], 0);
for (const [place, state] of STATES.entries()) {
  const name = `icon_memory_stone_${state}`, small = await loadImage(`${shop}/out/spellbook/${name}.hd2.png`), canvas = createCanvas(32, 32), context = canvas.getContext('2d'); context.drawImage(small, 0, 0); const { data } = context.getImageData(0, 0, 32, 32);
  for (const size of ['hd2', 'hd4']) copyFileSync(`${shop}/out/spellbook/${name}.${size}.png`, new URL(`detail/icons/${name}.${size}.png`, assets));
  // Every pixel takes the colour most of its four have, the brightest of equals.
  const pixels = Array.from({ length: 256 }, (_, index) => { const x = index % 16 * 2, y = Math.floor(index / 16) * 2, four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => hex(data, ((y + b) * 32 + x + a) * 4));
    return four.sort((a, b) => four.filter(c => c === b).length - four.filter(c => c === a).length || bright(b) - bright(a))[0]; });
  const colours = [...new Set(pixels.filter(colour => colour !== null))].sort((a, b) => bright(a) - bright(b));
  pixels.forEach((colour, index) => { if (colour !== null) { paper.fillStyle = colour; paper.fillRect(place * 16 + index % 16, Math.floor(index / 16), 1, 1); } });
  writeFileSync(new URL(`ui/${name}.sprite.json`, assets), `${JSON.stringify({ name, category: 'ui', size: [16, 16], anchor: [8, 15],
    frames: { base: [Array.from({ length: 16 }, (_, y) => pixels.slice(y * 16, y * 16 + 16).map(colour => colour === null ? '.' : LETTERS[colours.indexOf(colour)]).join(''))] }, frameKinds: { base: 'state' },
    sourcePalette: Object.fromEntries(colours.map((colour, index) => [LETTERS[index], colour])), sourcePaletteMode: 'exact', approved: true,
    importedFrom: SHEET, sourcePath: `art/custom/memory-stones/${SHEET}`, sourceRegion: [place * 16, 0, 16, 16], tags: ['ui.icon', 'item.magic', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false } }, null, 2)}\n`);
}
writeFileSync(new URL(SHEET, import.meta.url), sheet.toBuffer('image/png'));
