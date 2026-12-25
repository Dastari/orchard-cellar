/**
 * Hills of a plan: a ring with a flat top, and gaps in it where one gets up. The game draws a ramp only on a cliff that faces us, so a gap at the side
 * or at the back gets a small bay cut into the hill, with the ramp at the back wall of that bay.
 */
import { fillRing, type Box, type Corner } from './plan.js';

export interface HillPlan { readonly id: string; readonly steps: number; readonly ring: readonly Corner[]; readonly gaps: readonly (readonly [number, number, number])[] }
/** `high` and `low` are blocks of tiles [x0, y0, x1, y1]; the ramp's foot is its left tile of two; `route` leads from outside to the top. */
export interface HillGate { readonly hill: number; readonly at: Corner; readonly high: readonly Rect[]; readonly low: readonly Rect[]; readonly foot: Corner; readonly route: readonly Corner[] }
type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/** By tile: the hill it belongs to, or -1. The ring bends with `stray`. */
export function hillsOf(hills: readonly HillPlan[], box: Box, stray: (x: number, y: number) => Corner): Int16Array {
  const { left, top, width, height } = box, of = new Int16Array(width * height).fill(-1);
  hills.forEach(({ ring, gaps }, n) => {
    const plain = new Uint8Array(width * height); fillRing(ring, box, (i) => { plain[i] = 1; });
    for (let i = 0; i < of.length; i += 1) {
      const x = left + i % width, y = top + Math.floor(i / width), still = Math.min(1, Math.min(99, ...gaps.map(([gx, gy]) => Math.hypot(x - gx, y - gy))) / 12), [dx, dy] = stray(x, y);
      const sx = Math.round(x + dx * still) - left, sy = Math.round(y + dy * still) - top; if (sx >= 0 && sy >= 0 && sx < width && sy < height && plain[sy * width + sx] === 1) of[i] = n;
    }
  });
  return of;
}

/** How one gets up at a gap. `inside` says whether a tile is part of the hill. */
export function hillGate(hill: number, [x, y]: Corner, inside: (x: number, y: number) => boolean): HillGate {
  const opens = (dx: number, dy: number): boolean => !inside(x + dx * 5, y + dy * 5) && inside(x - dx * 6, y - dy * 6), at: Corner = [x, y];
  if (opens(0, 1)) return { hill, at, high: [[x - 5, y - 5, x + 6, y - 1]], low: [[x - 5, y, x + 6, y + 5]], foot: [x, y], route: [[x + .5, y + 5], [x + .5, y - 4]] };
  const side = opens(1, 0) ? 1 : opens(-1, 0) ? -1 : 0;
  if (side !== 0) {
    const foot = x - side * 5, span = (a: number, b: number): readonly [number, number] => a < b ? [a, b] : [b, a], [l0, l1] = span(x - side * 9, x + side * 4);
    return { hill, at, high: [[foot - 4, y - 6, foot + 5, y - 1]], low: [[l0, y, l1, y + 3]], foot: [foot, y], route: [[x + side * 5, y + 2], [foot + .5, y + 2], [foot + .5, y - 4]] };
  }
  // From behind: in along a gully, round the corner, and up towards us from there.
  const turn = inside(x + 9, y + 9) ? 1 : -1, foot = x + turn * 7, [r0, r1] = turn > 0 ? [x - 2, x + 11] : [x - 10, x + 2];
  return { hill, at, high: [[Math.min(foot - 3, x - 3), y + 3, Math.max(foot + 4, x + 3), y + 15]], low: [[x - 2, y - 4, x + 1, y + 12], [r0, y + 9, r1, y + 12]], foot: [foot, y + 9], route: [[x, y - 5], [x, y + 11], [foot + .5, y + 11], [foot + .5, y + 5]] };
}

/** A way that goes into or out of a hill goes through its gate: the points near the gate give place to its route. */
export function throughGates(line: readonly Corner[], inside: (x: number, y: number) => number, gates: HillGate[], gateAt: (hill: number, at: Corner) => HillGate): Corner[] {
  const parts: Corner[][] = [[line[0]!]], cuts: { gate: HillGate; into: boolean }[] = [];
  for (let n = 1; n < line.length; n += 1) {
    const before = inside(...line[n - 1]!), now = inside(...line[n]!);
    if (before !== now) for (const [hill, into] of [[before, false], [now, true]] as const) {
      if (hill < 0) continue;
      const [x, y] = line[n]!, near = gates.filter((gate) => gate.hill === hill).map((gate) => ({ gate, far: Math.hypot(gate.at[0] - x, gate.at[1] - y) })).sort((a, b) => a.far - b.far)[0];
      let gate = near !== undefined && near.far < 16 ? near.gate : undefined; if (gate === undefined) { gate = gateAt(hill, [Math.round(x), Math.round(y)]); gates.push(gate); }
      cuts.push({ gate, into }); parts.push([]);
    }
    parts.at(-1)!.push(line[n]!);
  }
  const out: Corner[] = [];
  parts.forEach((part, n) => {
    const close = (cut: { gate: HillGate } | undefined, [x, y]: Corner): boolean => cut !== undefined && Math.hypot(cut.gate.at[0] - x, cut.gate.at[1] - y) < 15, before = cuts[n - 1], after = cuts[n];
    if (before !== undefined) out.push(...(before.into ? before.gate.route : [...before.gate.route].reverse()));
    out.push(...part.filter((point, m) => (m === 0 && n === 0) || (m === part.length - 1 && n === parts.length - 1) || !(close(before, point) || close(after, point))));
  });
  return out;
}
