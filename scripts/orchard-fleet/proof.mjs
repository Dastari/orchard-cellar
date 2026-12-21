import { URL } from 'node:url';
import { createCanvas, GifEncoder } from '@napi-rs/canvas';
import { writeFileSync, mkdirSync } from 'node:fs';
import { bake, finish, finishes, ids, out, sheets } from './fleet.mjs';
import { readAsset, colors, headings } from './raster.mjs';
const font = readAsset('fonts/font_5x7.sprite.json');
function label(ctx, text, x, y, color, scale = 1) {
  ctx.fillStyle = color;
  for (const letter of text) {
    const [u, v, w, h] = font.glyphs[letter];
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (font.frames.base[0][j + v][i + u] !== '.')
          ctx.fillRect(x + i * scale, y + j * scale, scale, scale);
    x += 6 * scale;
  }
}
function sea(w, h) {
  const ctx = createCanvas(w, h).getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#468cab';
  ctx.fillRect(0, 0, w, h);
  let seed = 177;
  const next = (n) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  for (let j = 0; j < (w * h) / 310; j++) {
    const x = next(w),
      y = next(h),
      l = next(8) + 3;
    ctx.fillStyle = ['#498faf', '#549bb4', '#4086a5'][next(3)];
    ctx.fillRect(x, y, l, 1);
    ctx.fillRect(x + l, y - 1, 3, 1);
  }
  return ctx;
}
function draw(ctx, art, heading, x, y, pose = 'sailing', tick = 0) {
  const { sprites, manifest: plan } = art;
  function layer(sprite, key) {
    const [ax, ay] = sprite.anchor;
    const frames = sprite.frames[key];
    const grid = frames[tick % frames.length];
    grid.forEach((line, j) => {
      for (let i = 0; i < line.length; i++)
        if (line[i] !== '.') {
          ctx.fillStyle = colors[line[i]];
          ctx.fillRect(x - ax + i, y - ay + j, 1, 1);
        }
    });
  }
  if (!plan) {
    const key =
      heading === 'n' ? 'up' : heading === 's' ? 'down' : heading.includes('w') ? 'left' : 'base';
    layer(sprites[0], key);
    return;
  }
  const entry = plan.headings[heading];
  for (const key of plan.drawOrder) {
    if (key === 'helm' || key.startsWith('cargo') || (key === 'foam' && pose !== 'sailing')) continue;
    const rig = key.startsWith('rig');
    const name = entry.layers[rig ? pose + '_' + key : key];
    if (!name) continue;
    const sprite = plan.sheetByFrame
      ? sprites.find((s) => s.name === plan.sheetByFrame[name])
      : sprites[rig ? 1 : 0];
    layer(sprite, name);
  }
}
function save(ctx, name, scale = 1, dir = out) {
  const { width, height } = ctx.canvas;
  const dest = createCanvas(width * scale, height * scale).getContext('2d');
  dest.imageSmoothingEnabled = false;
  dest.drawImage(ctx.canvas, 0, 0, width * scale, height * scale);
  writeFileSync(new URL(name + '.png', dir), dest.canvas.toBuffer('image/png'));
}
function band(ctx, title) {
  ctx.fillStyle = '#153042';
  ctx.fillRect(0, 0, ctx.canvas.width, 46);
  ctx.fillStyle = colors.q;
  ctx.fillRect(0, 45, ctx.canvas.width, 1);
  label(ctx, title, 16, 15, colors.I, 2);
}
mkdirSync(out, { recursive: true });
const plate = sea(1014, 1060);
const turns = sea(8 * 284, 1276);
const details = sea(866, 632);
const names = ['ROWBOAT', 'ORCHARD SLOOP', 'CUTTER', 'SCHOONER', 'BRIG', 'FRIGATE', 'SHIP OF THE LINE'];
const heights = [68, 94, 112, 130, 153, 187, 220];
const top = [80];
for (const h of heights) top.push(top.at(-1) + h);
band(plate, 'ORCHARD  &  CELLAR   /   THE FLEET');
band(turns, 'ORCHARD  &  CELLAR   /   HEADINGS');
band(details, 'ORCHARD  &  CELLAR   /   SHIP OF THE LINE');
function legend(ctx, entries, offset, pitch) {
  ctx.fillStyle = '#21485b';
  ctx.fillRect(0, 46, ctx.canvas.width, 29);
  entries.forEach((s, i) => label(ctx, s, offset + pitch * i - s.length * 3, 57, colors.I));
}
legend(plate, ['WARM OAK', 'DARK WALNUT', 'BLACKENED'], 281, 292);
legend(
  turns,
  headings.map((h) => h.toUpperCase()),
  142,
  284,
);
legend(details, ['WARM OAK', 'DARK WALNUT', 'BLACKENED'], 144, 288);
plate.fillStyle = '#21485b';
plate.fillRect(0, 74, 138, plate.canvas.height);
plate.fillStyle = colors.p;
plate.fillRect(137, 75, 1, plate.canvas.height);
const cycle = Array.from({ length: 4 }, () => sea(712, 234));
const turnY = [109, 210, 336, 489, 663, 886, 1154];
for (const [j, id] of ids.entries()) {
  const source = bake(id);
  const y = top[j + 1] - 24;
  const center = top[j] + Math.floor(heights[j] / 2);
  label(plate, '0' + (j + 1), 18, center - 15, colors.s);
  label(plate, names[j], 18, center + 1, colors.I);
  plate.fillStyle = '#5699b4';
  plate.fillRect(138, top[j + 1], 876, 1);
  plate.fillStyle = '#376075';
  plate.fillRect(16, top[j + 1], 104, 1);
  for (const [i, wood] of finishes.entries()) {
    const art = sheets(finish(source, id, wood));
    draw(plate, art, 'e', 281 + 292 * i - [0, 3, 8, 10, 11, 14, 18][j], y - (j === 0 ? 16 : 0));
    if (i === 0) headings.forEach((h, k) => draw(turns, art, h, 142 + 284 * k, turnY[j]));
    if (j === 4 + i)
      cycle.forEach((ctx, tick) => draw(ctx, art, 'e', [90, 304, 558][i], 193, 'sailing', tick));
    if (j === 6) {
      draw(details, art, 'se', 144 + i * 288, 273, 'sailing', 1);
      draw(details, art, 'nw', 144 + i * 288, 521, 'docked');
    }
  }
}
save(plate, 'fleet');
save(plate, 'fleet-2x', 2);
save(turns, 'headings');
save(details, 'detail', 2);

const gif = new GifEncoder(1424, 468, { repeat: 0, quality: 1 });
for (const frame of cycle) {
  const ctx = createCanvas(1424, 468).getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(frame.canvas, 0, 0, 1424, 468);
  gif.addFrame(ctx.canvas.data(), 1424, 468, { delay: 250 });
}
writeFileSync(new URL('under-sail.gif', out), gif.finish());
