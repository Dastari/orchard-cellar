/* global Buffer */
/** Exact 8-bit RGBA PNG read and write (no colour management, no premultiplied alpha, so #00000064 survives). */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
const chunk = (type, body) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, body.length + 8)), body.length + 8); return b; };
export function writePng(path, { width, height, data }) {
  const raw = Buffer.alloc((width * 4 + 1) * height), head = Buffer.alloc(13);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + '.tmp', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  renameSync(path + '.tmp', path);
}
export function readPng(path) {
  const f = (typeof path === "string" ? readFileSync(path) : path), idat = []; let width, height;
  for (let o = 8; o < f.length;) { const n = f.readUInt32BE(o), t = f.toString('latin1', o + 4, o + 8), b = f.subarray(o + 8, o + 8 + n);
    if (t === 'IHDR') { width = b.readUInt32BE(0); height = b.readUInt32BE(4); if (b[8] !== 8 || b[9] !== 6 || b[12]) throw new Error(path + ': only 8-bit RGBA, not interlaced'); }
    if (t === 'IDAT') idat.push(b); o += n + 12; }
  const raw = inflateSync(Buffer.concat(idat)), W = width * 4, data = new Uint8ClampedArray(W * height);
  for (let y = 0; y < height; y++) { const filter = raw[y * (W + 1)];
    for (let i = 0; i < W; i++) { const a = i > 3 ? data[y * W + i - 4] : 0, b = y ? data[(y - 1) * W + i] : 0, c = y && i > 3 ? data[(y - 1) * W + i - 4] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      data[y * W + i] = (raw[y * (W + 1) + 1 + i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255; } }
  return { width, height, data };
}
