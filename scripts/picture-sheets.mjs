/* global Buffer */
/** Packs painted pictures into one sheet and writes it as a small indexed PNG. Shared by the scripts that bake whole
 * screens out of the art checkout. A picture is `{ width, height, data }` with whole, opaque or absent pixels. */
import { deflateSync, crc32 } from 'node:zlib';

/** Shelves: the highest pictures first, each shelf as wide as the widest picture. */
export function pack(sprites, { width = Math.max(...Object.values(sprites).map(sprite => sprite.width)) } = {}) {
  const list = Object.entries(sprites).sort(([, a], [, b]) => b.height - a.height || b.width - a.width);
  const shelves = []; let bottom = 0; const at = {};
  for (const [key, s] of list) {
    let shelf = shelves.find(q => q.x + s.width <= width && q.height >= s.height);
    if (!shelf) { shelf = { x: 0, y: bottom, height: s.height }; shelves.push(shelf); bottom += s.height; }
    at[key] = [shelf.x, shelf.y, s.width, s.height]; shelf.x += s.width;
  }
  const sheet = { width, height: bottom, data: new Uint8ClampedArray(width * bottom * 4) };
  for (const [key, s] of list) for (let y = 0; y < s.height; y += 1) {
    sheet.data.set(s.data.subarray(y * s.width * 4, (y + 1) * s.width * 4), ((at[key][1] + y) * width + at[key][0]) * 4);
  }
  return { sheet, at };
}
/** At most 255 colours: the frequent ones stay exactly, a rare one becomes its nearest neighbour. */
export function indexed(img) {
  const count = new Map(), n = img.width * img.height, key = o => img.data[o] << 16 | img.data[o + 1] << 8 | img.data[o + 2];
  for (let p = 0; p < n; p += 1) if (img.data[p * 4 + 3] === 255) count.set(key(p * 4), (count.get(key(p * 4)) ?? 0) + 1);
  const all = [...count].sort((a, b) => b[1] - a[1]), palette = all.slice(0, 255).map(([c]) => c), index = new Map(palette.map((c, i) => [c, i + 1]));
  let moved = 0;
  for (const [c, uses] of all.slice(255)) {
    let best = 1e9, which = 0;
    palette.forEach((q, i) => { const r = (c >> 16) - (q >> 16), g = (c >> 8 & 255) - (q >> 8 & 255), b = (c & 255) - (q & 255), d = 3 * r * r + 4 * g * g + 2 * b * b; if (d < best) { best = d; which = i + 1; } });
    index.set(c, which); moved += uses;
  }
  const bits = palette.length < 16 ? 4 : 8, row = Math.ceil(img.width * bits / 8), raw = Buffer.alloc((row + 1) * img.height);
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const p = y * img.width + x, v = img.data[p * 4 + 3] === 255 ? index.get(key(p * 4)) : 0, o = y * (row + 1) + 1;
    if (bits === 8) raw[o + x] = v; else raw[o + (x >> 1)] |= x % 2 ? v : v << 4;
  }
  const chunk = (type, data) => { const head = Buffer.from(type, 'latin1'), body = Buffer.concat([head, data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(img.width, 0); header.writeUInt32BE(img.height, 4); header[8] = bits; header[9] = 3;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('PLTE', Buffer.from([0, 0, 0, ...palette.flatMap(c => [c >> 16, c >> 8 & 255, c & 255])])), chunk('tRNS', Buffer.from([0])), chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
  return { png, colours: all.length, moved };
}
