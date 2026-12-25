function mix32(value: number): number {
  let mixed = value | 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** Stable world-cell noise; exported so weather placement cannot silently become client-random. */
export function weatherCellNoise(cellX: number, cellY: number, salt = 0): number {
  return mix32(Math.imul(cellX | 0, 0x1f123bb5) ^ Math.imul(cellY | 0, 0x5f356495) ^ salt)
    / 0x1_0000_0000;
}
