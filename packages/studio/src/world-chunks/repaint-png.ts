import { zlibSync } from 'fflate';
import type { PackedSquare } from '@orchard/terrain-painter';

// The workshop encoder uses Node. In the worker write straight RGBA scanlines so that
// translucent edges never pass through a canvas's premultiplied colour conversion.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

export function squarePng({ width, height, data }: Pick<PackedSquare, 'width' | 'height' | 'data'>): Uint8Array {
  const stride = width * 4;
  if (data.length !== height * stride) throw new Error('terrain_picture_dimensions');
  const rows = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const compressed = zlibSync(rows, { level: 9 });
  const header = new Uint8Array(13), size = new DataView(header.buffer);
  size.setUint32(0, width); size.setUint32(4, height);
  header.set([8, 6], 8);
  const png = new Uint8Array(8 + 3 * 12 + header.length + compressed.length), view = new DataView(png.buffer);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8;
  function chunk(tag: string, body: Uint8Array) {
    view.setUint32(offset, body.length);
    png.set(new TextEncoder().encode(tag), offset + 4);
    png.set(body, offset + 8);
    let crc = 0xffffffff;
    for (let i = offset + 4; i < offset + 8 + body.length; i++) crc = crcTable[(crc ^ png[i]!) & 255]! ^ (crc >>> 8);
    view.setUint32(offset + 8 + body.length, ~crc);
    offset += body.length + 12;
  }
  chunk('IHDR', header); chunk('IDAT', compressed); chunk('IEND', new Uint8Array());
  return png;
}
