// N E S W in the low nibble, NE SE SW NW in the high nibble.
// A diagonal needs a quarter turn only when neither incident edge is solid.
export function canonicalShore(mask: number) {
  return (
    (mask & 15) |
    (mask & 3 ? 0 : mask & 16) |
    (mask & 6 ? 0 : mask & 32) |
    (mask & 12 ? 0 : mask & 64) |
    (mask & 9 ? 0 : mask & 128)
  );
}
export const shoreMasks = Array.from({ length: 256 }, (_, i) => i).filter(
  (i) => canonicalShore(i) === i,
);
export function shoreFrame(
  x: number,
  y: number,
  solid: (x: number, y: number) => boolean,
) {
  const ring = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ] as const;
  const mask = ring.reduce(
    (bits, [dx, dy], i) => bits | (+solid(x + dx, y + dy) << i),
    0,
  );
  const index = shoreMasks.indexOf(canonicalShore(mask));
  return index < 16 ? 35 + index : 381 + index - 16;
}
export function shoreClip(frame: number) {
  if (frame >= 36 && frame <= 50) return frame - 36;
  if (frame >= 381 && frame < 381 + shoreMasks.length - 16)
    return 15 + frame - 381;
  return null;
}
