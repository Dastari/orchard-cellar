/**
 * Ways that bend like ways. A plan finds its ways tile by tile, so its lines know eight directions only and turn at hard corners; drawn as they are, a road looks
 * folded. Here every line becomes a soft one that stays near the planned one, and ways that met still meet.
 */
import type { Corner } from './plan.js';

/** Tiles each way over which a corner is spread, the furthest a way may leave its planned line, and the tiles over which a way swings to where it joins another. */
const SPREAD = 9, STRAY = 2.6, JOIN = 10;

const apart = ([ax, ay]: Corner, [bx, by]: Corner): number => Math.hypot(ax - bx, ay - by);
/** The same line with a point on every tile of it. */
function walked(line: readonly Corner[]): Corner[] {
  const points: Corner[] = [line[0]!];
  for (let n = 1; n < line.length; n += 1) { const [ax, ay] = line[n - 1]!, [bx, by] = line[n]!, steps = Math.ceil(apart(line[n - 1]!, line[n]!)); for (let k = 1; k <= steps; k += 1) points.push([ax + (bx - ax) * k / steps, ay + (by - ay) * k / steps]); }
  return points;
}

/** `fixed` are places a way has to hit: it comes back to its planned line there. */
export function curvedWays(lines: readonly (readonly Corner[])[], fixed: readonly Corner[] = []): Corner[][] {
  const planned = lines.map(walked), soft = planned.map((line) => line.map((point, n): Corner => {
    const held = Math.min(SPREAD, ...fixed.map((place) => Math.max(0, apart(place, point) - 1))), reach = Math.floor(Math.min(held, n, line.length - 1 - n)); let x = 0, y = 0, all = 0;
    for (let d = -reach; d <= reach; d += 1) { const weight = reach + 1 - Math.abs(d), [px, py] = line[n + d]!; x += px * weight; y += py * weight; all += weight; }
    const far = Math.hypot(x / all - point[0], y / all - point[1]), share = far > STRAY ? STRAY / far : 1; return [point[0] + (x / all - point[0]) * share, point[1] + (y / all - point[1]) * share];
  }));
  // A way that ends on another one follows it to where it runs now.
  return soft.map((line, own) => {
    const moved = [...line];
    for (const last of [false, true]) {
      const end = last ? line.length - 1 : 0, at = planned[own]![end]!; let best = 1.6, by: Corner | null = null;
      planned.forEach((other, n) => { if (n !== own) other.forEach((point, k) => { const far = apart(point, at); if (far < best) { best = far; const to = soft[n]![k]!; by = [to[0] - point[0], to[1] - point[1]]; } }); });
      if (by === null) continue; const [dx, dy] = by as Corner, long = Math.min(JOIN, line.length - 1);
      for (let k = 0; k <= long; k += 1) { const n = last ? end - k : k, share = long === 0 ? 1 : 1 - k / long, [x, y] = moved[n]!; moved[n] = [x + dx * share, y + dy * share]; }
    }
    return moved;
  });
}
