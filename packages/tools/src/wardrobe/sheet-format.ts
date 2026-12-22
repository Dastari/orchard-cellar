import { deflateSync } from 'node:zlib';
import type { Cell } from './reduce.js';

/** Cells per row of a wardrobe sheet. 16 cells of 64 px at 2x are 2048 px, which every device can decode. */
export const WARDROBE_COLUMNS = 16;

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), length = Buffer.alloc(4), sum = Buffer.alloc(4);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC[(crc ^ byte) & 255]! ^ crc >>> 8;
  length.writeUInt32BE(data.length); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, sum]);
}

/** Packs cells of one size into rows, as a PNG with a palette. The sheets have few colours, so this is far smaller than RGBA. */
export function encodeSheet(cells: readonly Cell[]): Buffer {
  const { width: cellWidth, height: cellHeight } = cells[0]!, columns = Math.min(WARDROBE_COLUMNS, cells.length);
  const width = columns * cellWidth, height = Math.ceil(cells.length / columns) * cellHeight;
  const palette = new Map<number, number>([[0, 0]]), pixels = new Uint8Array(width * height);
  for (const [index, cell] of cells.entries()) for (let y = 0; y < cellHeight; y += 1) for (let x = 0; x < cellWidth; x += 1) {
    const colour = cell.rgba[y * cellWidth + x]!; if (colour >>> 24 === 0) continue;
    if (colour >>> 24 !== 255) throw new Error('A wardrobe sheet has no half-transparent pixels');
    if (!palette.has(colour)) palette.set(colour, palette.size);
    pixels[(Math.floor(index / columns) * cellHeight + y) * width + index % columns * cellWidth + x] = palette.get(colour)!;
  }
  if (palette.size > 256) throw new Error(`${palette.size} colours do not fit a palette`);
  const depth = palette.size <= 4 ? 2 : palette.size <= 16 ? 4 : 8, perByte = 8 / depth, stride = Math.ceil(width / perByte);
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    raw[y * (stride + 1) + 1 + Math.floor(x / perByte)]! |= pixels[y * width + x]! << 8 - depth * (x % perByte + 1);
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = depth; header[9] = 3;
  const colours = Buffer.from([...palette.keys()].flatMap(colour => [colour & 255, colour >>> 8 & 255, colour >>> 16 & 255]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('PLTE', colours),
    chunk('tRNS', Buffer.from([0])), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
