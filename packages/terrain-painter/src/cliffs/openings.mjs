/**
 * Ramps, falls and cave mouths in a wall: where they stand and where one can walk there. Only numbers, no drawing (that is pieces.mjs and meetpieces.mjs), so the wall painter can use it.
 * A piece: { kind: 'ramp' | 'fall' | 'mouth', x, y, w, from, to }: w tiles wide from map tile x on; y: last row on top, on level `from`; below it row y + 1 on level `to`. A ramp is at least three tiles wide, a mouth two.
 */
/** Place on the picture, in map px of the screen (row = y - level): left, right, lip, foot. */
export const placeOf = p => ({ x0: p.x * 32, x1: (p.x + p.w) * 32, lip: (p.y - p.from) * 32 + 10, foot: (p.y + 1 - p.to) * 32 - 8 });
/** Does nothing else of the wall (stones, bushes, vines) stand here? x, y: screen px. */
export const inPiece = (p, x, y) => { const q = placeOf(p); return x > q.x0 - 30 && x < q.x1 + 30 && y > q.lip - 26 && y < q.foot + 34; };
/** Stones that belong to a fall: [x, y of the foot, width], as drawn. */
export const stonesOf = p => { if (p.kind !== 'fall') return []; const { x0, x1, lip, foot } = placeOf(p); return [[x0 - 2, lip + 8, 24], [x1 + 3, lip + 10, 22], [x0 - 6, foot + 12, 26], [x1 + 6, foot + 14, 30]]; };
/** A quarter tile (8 px) on level l, its middle at screen px x, y: true closed, false open, null: ask the wall. */
export function closedAt(p, x, y, l) {
  const { x0, x1, foot } = placeOf(p), row = y >> 5;
  for (const [a, b, z] of stonesOf(p)) if (Math.abs(x - a) < z / 2 + 1 && y < b && y > b - 14 && (l === p.from || l === p.to)) return true;
  if (x < x0 || x > x1) return null; const top = l === p.from && row === p.y - p.from, low = l === p.to && row === p.y + 1 - p.to; if (!top && !low) return null;
  if (p.kind === 'ramp') return low && (x < x0 + 8 || x > x1 - 8) ? null : false;
  if (p.kind === 'mouth') return low ? false : null;
  return top && y >= placeOf(p).lip - 9 || low && y < foot + 14;
}
