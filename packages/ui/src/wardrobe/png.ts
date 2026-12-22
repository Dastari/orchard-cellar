import type { SheetPixels } from './compose.js';

/**
 * Reads the wardrobe's own PNG files: one palette, no row filters. The game reads the palette indices themselves,
 * because recolouring needs exact colours and some browsers change the pixels a canvas gives back.
 */
export async function decodeSheetPng(bytes: Uint8Array): Promise<SheetPixels> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG file');
  let width = 0, height = 0, depth = 0, palette = new Uint32Array(0), clear = new Uint8Array(0); const data: Uint8Array[] = [];
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8)), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = view.getUint32(at + 8); height = view.getUint32(at + 12); depth = body[8]!; if (body[9] !== 3 || body[12] !== 0) throw new Error('Wardrobe sheets have a palette'); }
    else if (type === 'PLTE') palette = Uint32Array.from({ length: length / 3 }, (_, index) => (0xff000000 | body[index * 3 + 2]! << 16 | body[index * 3 + 1]! << 8 | body[index * 3]!) >>> 0);
    else if (type === 'tRNS') clear = body.slice();
    else if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  clear.forEach((alpha, index) => { if (alpha === 0) palette[index] = 0; });
  if (width === 0 || height === 0 || palette.length === 0) throw new Error('Damaged wardrobe sheet');
  const stream = new Blob(data as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer()), perByte = 8 / depth, line = Math.ceil(width / perByte) + 1, mask = (1 << depth) - 1;
  if (raw.length !== line * height) throw new Error('Damaged wardrobe sheet');
  const indices = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    if (raw[y * line] !== 0) throw new Error('Wardrobe sheets have no row filters');
    for (let x = 0; x < width; x += 1) indices[y * width + x] = raw[y * line + 1 + Math.floor(x / perByte)]! >> 8 - depth * (x % perByte + 1) & mask;
  }
  return { width, indices, palette };
}
