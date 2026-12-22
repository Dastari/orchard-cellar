/** Small shapes of the camp's screens. Everything is counted in design pixels and answered pixel by pixel, so edges
 * stay hard at every size (wiki: Decisions/UI-D2). */
export type Colour = string;
/** Depth from the outline inwards (0 is the outline) and how much that edge faces the light, -1 to 1. */
export interface Edge { readonly d: number; readonly l: number }
export type Corner = { readonly cut: number } | { readonly r: number } | 0;
export type Mask = (x: number, y: number) => boolean;

export const cut = (n: number): Corner => ({ cut: n });
export const round = (r: number): Corner => ({ r });
const alongCut = (q: number): number => q < 3 ? q : Math.floor(q * .72 + .6);

/** A plate of `width` by `height` with the same corner everywhere. */
export function plate(width: number, height: number, corner: Corner = 0): (x: number, y: number) => Edge | null {
  return (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const left = x, right = width - 1 - x, top = y, bottom = height - 1 - y;
    let d = Math.min(left, right, top, bottom);
    let l = d === top ? 1 : d === left ? .6 : d === bottom ? -1 : -.6;
    if (corner === 0) return { d, l };
    for (const [i, j, light] of [[left, top, 1], [right, top, .4], [right, bottom, -1], [left, bottom, -.3]] as const) {
      if ('cut' in corner) {
        const q = i + j - corner.cut;
        if (q < 0) return null;
        const e = alongCut(q);
        if (e < d) { d = e; l = light; }
      } else if (i < corner.r && j < corner.r) {
        const e = Math.floor(corner.r + .35 - Math.hypot(corner.r - i - .5, corner.r - j - .5));
        if (e < 0) return null;
        if (e < d) { d = e; l = light; }
      }
    }
    return { d, l };
  };
}

export function mix(a: Colour, b: Colour, q: number): Colour {
  return `#${[1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - q) + parseInt(b.slice(i, i + 2), 16) * q)
    .toString(16).padStart(2, '0')).join('')}`;
}
const wrapped = (a: number, n: number): number => ((a % n) + n) % n;
/** The same number from 0 to 1 for the same place, so grain never moves. */
export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Long broken strokes of wood: -1 dark, 1 light, 0 plain. */
export function grain(along: number, across: number, seed: number, period: number): number {
  const n = hash(across, seed, 3);
  if (n < .35) return 0;
  const length = Math.floor(period * (.3 + hash(across, seed, 5) * .4)), offset = Math.floor(hash(across, seed, 7) * period);
  return wrapped(along - offset, period) < length ? (n > .8 ? 1 : -1) : 0;
}

export const disc = (cx: number, cy: number, r: number): Mask => (x, y) => Math.hypot(x + .5 - cx, y + .5 - cy) <= r;
export const oval = (cx: number, cy: number, rx: number, ry: number): Mask => (x, y) => Math.hypot((x + .5 - cx) / rx, (y + .5 - cy) / ry) <= 1;
export const box = (x0: number, y0: number, x1: number, y1: number): Mask => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
export const seg = (x0: number, y0: number, x1: number, y1: number, r: number): Mask => (x, y) => {
  const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x + .5 - x0) * dx + (y + .5 - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x + .5 - x0 - dx * t, y + .5 - y0 - dy * t) <= r;
};
export const shape = (...points: readonly (readonly [number, number])[]): Mask => (x, y) => {
  let on = false;
  const X = x + .5, Y = y + .5;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [a, b] = points[i]!, [c, d] = points[j]!;
    if (b > Y !== d > Y && X < (c - a) * (Y - b) / (d - b) + a) on = !on;
  }
  return on;
};
export const any = (...masks: readonly Mask[]): Mask => (x, y) => masks.some(mask => mask(x, y));
export const but = (mask: Mask, ...holes: readonly Mask[]): Mask => (x, y) => mask(x, y) && !holes.some(hole => hole(x, y));
