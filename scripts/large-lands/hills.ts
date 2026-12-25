/**
 * Hills of a plan: a ring with a flat top, and gaps in it where one gets up. The game draws a ramp only on a cliff that faces us, so a gap at the side
 * or at the back gets a small bay cut into the hill, with the ramp at the back wall of that bay.
 */
import { fillRing, type Box, type Corner } from './plan.js';

export interface HillPlan { readonly id: string; readonly steps: number; readonly ring: readonly Corner[]; readonly gaps: readonly (readonly [number, number, number])[] }
/** One way up a cliff, for a hill and for the border of two lands. `high` and `low` are blocks of tiles; `mid` is the landing between two flights, `up` steps above the low side; the foot of a flight is its left tile of two; `route` leads from the low side to the high one. */
export interface HillGate { readonly hill: number; readonly at: Corner; readonly high: readonly Rect[]; readonly low: readonly Rect[]; readonly mid: { readonly rect: Rect; readonly up: number } | null; readonly feet: readonly Corner[]; readonly route: readonly Corner[] }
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

/** The most steps of one ramp, and the depth of a landing in tiles. */
const MOST = 4, LANDING = 4;
export type Facing = 'south' | 'north' | 'east' | 'west';
/** The side to which a cliff falls away at a place: where most of the low ground lies. In doubt it faces us. */
export function facingOf([x, y]: Corner, inside: (x: number, y: number) => boolean): Facing {
  let dx = 0, dy = 0; for (let v = -8; v <= 8; v += 1) for (let u = -8; u <= 8; u += 1) if (u * u + v * v <= 64 && !inside(x + u, y + v)) { dx += u; dy += v; }
  return Math.abs(dx) > Math.abs(dy) * 1.3 ? dx > 0 ? 'east' : 'west' : dy >= 0 ? 'south' : 'north';
}

/** How one gets up at a gap, over `steps`. `reach` is how far the low ground is kept low in front of it, `half` how wide the cliff is made straight. */
export function hillGate(hill: number, [x, y]: Corner, inside: (x: number, y: number) => boolean, { steps = 2, half = 5, reach = 5, facing = facingOf([x, y], inside) }: { readonly steps?: number; readonly half?: number; readonly reach?: number; readonly facing?: Facing } = {}): HillGate {
  // One ramp climbs four steps at most: above that two flights with a landing between them.
  const at: Corner = [x, y], first = steps > MOST ? Math.ceil(steps / 2) : steps, deep = steps > MOST ? steps + LANDING : steps;
  const flights = (foot: number, row: number): Pick<HillGate, 'hill' | 'at' | 'mid' | 'feet'> => ({ hill, at, feet: steps > MOST ? [[foot, row], [foot, row - first - LANDING]] : [[foot, row]], mid: steps > MOST ? { rect: [foot - 3, row - first - LANDING, foot + 4, row - 1], up: first } : null });
  if (facing === 'south') return { ...flights(x, y), high: [[x - half, y - deep - 3, x + half + 1, y - 1]], low: [[x - half, y, x + half + 1, y + reach]], route: [[x + .5, y + reach], [x + .5, y - deep - 2]] };
  if (facing !== 'north') {
    const side = facing === 'east' ? 1 : -1, foot = x - side * 5, [l0, l1] = side > 0 ? [x - 9, x + reach] : [x - reach, x + 9];
    return { ...flights(foot, y), high: [[foot - 4, y - deep - 4, foot + 5, y - 1]], low: [[l0, y, l1, y + 3]], route: [[x + side * reach, y + 1.5], [foot + .5, y + 1.5], [foot + .5, y - deep - 2]] };
  }
  // From behind: in along a gully, round the corner, and up towards us from there.
  const turn = inside(x + 9, y + 9) ? 1 : -1, foot = x + turn * 7, row = y + 7 + deep, [r0, r1] = turn > 0 ? [x - 2, x + 11] : [x - 10, x + 2];
  return { ...flights(foot, row), high: [[Math.min(foot - 3, x - 3), y + 3, Math.max(foot + 4, x + 3), row + 6]], low: [[x - 2, y - reach, x + 1, row + 3], [r0, row, r1, row + 3]], route: [[x, y - reach], [x, row + 1.5], [foot + .5, row + 1.5], [foot + .5, row - deep - 2]] };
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
