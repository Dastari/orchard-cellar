import { crc32, deflateSync } from 'node:zlib';

const SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunk(type: string, body: Uint8Array): Buffer {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
}

/** Exact PNG of a painted picture. Up to 256 colours it keeps a list of colours and one byte a pixel, a third of the size; the same picture always gives the same bytes. */
export function pictureBytes(width: number, height: number, data: Uint8ClampedArray): Uint8Array {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height), names = new Map<number, number>();
  for (const pixel of pixels) if (!names.has(pixel) && names.size <= 256) names.set(pixel, names.size);
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8;
  if (names.size > 256) {
    head[9] = 6;
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y += 1) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    return Buffer.concat([SIGN, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
  }
  head[9] = 3;
  // Clear colours first: the list of opacities then ends with them.
  const colours = [...names.keys()].map(pixel => [pixel & 255, pixel >>> 8 & 255, pixel >>> 16 & 255, pixel >>> 24] as const).sort((a, b) => a[3] - b[3] || a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  colours.forEach(([r, g, b, a], at) => names.set((r | g << 8 | b << 16 | a << 24) >>> 0, at));
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) raw[y * (width + 1) + 1 + x] = names.get(pixels[y * width + x]!)!;
  const clear = colours.filter(([, , , a]) => a < 255).map(([, , , a]) => a);
  return Buffer.concat([SIGN, chunk('IHDR', head), chunk('PLTE', Uint8Array.from(colours.flatMap(([r, g, b]) => [r, g, b]))),
    ...(clear.length === 0 ? [] : [chunk('tRNS', Uint8Array.from(clear))]), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}
