/** A moving picture with one palette (the 255 most used colours). What did not change since the picture before is left out. */
export function encodeGif(width: number, height: number, frames: readonly Uint8ClampedArray[], frameMs: number): Buffer {
  const count = new Map<number, number>(), words = frames.map(frame => new Uint32Array(frame.buffer, frame.byteOffset, frame.length / 4));
  for (const frame of words) for (const word of frame) { const colour = word & 0xffffff; count.set(colour, (count.get(colour) ?? 0) + 1); }
  const palette = [...count].sort((a, b) => b[1] - a[1]).slice(0, 255).map(([colour]) => colour), near = new Map(palette.map((colour, index) => [colour, index] as const)), SAME = 255;
  const index = (colour: number): number => {
    const known = near.get(colour); if (known !== undefined) return known; let best = 0, least = Infinity;
    palette.forEach((other, at) => { const far = ((other & 255) - (colour & 255)) ** 2 + ((other >> 8 & 255) - (colour >> 8 & 255)) ** 2 + ((other >> 16) - (colour >> 16)) ** 2; if (far < least) { least = far; best = at; } });
    near.set(colour, best); return best;
  };
  const u16 = (value: number): readonly number[] => [value & 255, value >> 8], hundredths = Math.round(frameMs / 10);
  const out = [Buffer.from('GIF89a'), Buffer.from([...u16(width), ...u16(height), 0xf7, 0, 0]), Buffer.from(Array.from({ length: 256 }, (_, at) => { const colour = palette[at] ?? 0; return [colour & 255, colour >> 8 & 255, colour >> 16]; }).flat()), Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0, 0])];
  let before: Uint8Array | undefined;
  for (const frame of words) {
    const now = Uint8Array.from(frame, word => index(word & 0xffffff)), bytes: number[] = []; let acc = 0, bits = 0, size = 9, next = 258, table = new Map<number, number>(), current = -1;
    const emit = (code: number): void => { acc |= code << bits; bits += size; while (bits >= 8) { bytes.push(acc & 255); acc >>>= 8; bits -= 8; } };
    emit(256);
    for (let at = 0; at < now.length; at += 1) {
      const colour = before?.[at] === now[at] ? SAME : now[at]!; if (current < 0) { current = colour; continue; }
      const key = current * 256 + colour, known = table.get(key); if (known !== undefined) { current = known; continue; }
      emit(current); if (next < 4096) { table.set(key, next); next += 1; if (next > 1 << size && size < 12) size += 1; } else { emit(256); table = new Map(); next = 258; size = 9; } current = colour;
    }
    emit(current); emit(257); if (bits > 0) bytes.push(acc & 255);
    out.push(Buffer.from([0x21, 0xf9, 4, 5, ...u16(hundredths), SAME, 0, 0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0, 8]));
    for (let at = 0; at < bytes.length; at += 255) { const part = bytes.slice(at, at + 255); out.push(Buffer.from([part.length, ...part])); }
    out.push(Buffer.from([0])); before = now;
  }
  out.push(Buffer.from([0x3b])); return Buffer.concat(out);
}
