/** Contact sheet: node contact.mjs out.png scale columnWidth file.png[:frames] ... — first frame of each strip, on grass. */
import { basename } from 'node:path';
import process from 'node:process';
import { existsSync, readFileSync } from 'node:fs';
import console from 'node:console';
import { readPng, writePng } from './png.mjs';
const [out, scaleText, wide, ...files] = process.argv.slice(2), scale = Number(scaleText), W = Number(wide);
let x = 0, y = 0, row = 0; const placed = [];
for (const file of files) {
  const image = readPng(file), side = file.replace(/(\.hd2)?\.png$/, '.json');
  let w = image.width;
  if (existsSync(side)) { const meta = JSON.parse(readFileSync(side, 'utf8')); if (meta.size) w = meta.size[0] * 2; }
  if (x + w * scale + 8 > W) { x = 0; y += row + 8; row = 0; }
  placed.push({ image, w, x, y }); console.log(`${basename(file).replace('.hd2.png', '')} @${x},${y} ${w / 2}x${image.height / 2} frames ${image.width / w}`);
  x += w * scale + 8; row = Math.max(row, image.height * scale);
}
const H = y + row, data = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) data.set([46, 125, 57, 255], i * 4);
for (const { image, w, x: px, y: py } of placed) for (let j = 0; j < image.height * scale; j++) for (let i = 0; i < w * scale; i++) {
  if (px + i >= W) continue;
  const from = (Math.floor(j / scale) * image.width + Math.floor(i / scale)) * 4, a = image.data[from + 3] / 255, to = ((py + j) * W + px + i) * 4;
  for (let c = 0; c < 3; c++) data[to + c] = image.data[from + c] * a + data[to + c] * (1 - a);
}
writePng(out, { width: W, height: H, data });
