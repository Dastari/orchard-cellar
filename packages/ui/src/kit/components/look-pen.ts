import { drawHearthLine, hearthMetrics, hearthWidth, type HearthFace } from '../../hearth-font.js';
import { screenMatrix } from '../../device-pixels.js';
import type { UiRect } from '../../geometry.js';

/** What the slot family is drawn with (owner's choice of 26 December 2026, wiki Roadmap/Slots and Bar New Look): the
 * ramps, a pen that keeps every edge on the screen's own pixels, and a store of finished pictures. */

// Ramps of the Art Bible (packages/assets/art-bible/ramps.json), dark to light.
export const WAL = ['#1c0d18', '#38191f', '#5a2a26', '#7e4030', '#a65c40', '#d08a5c'], TIMBER = ['#1c0d18', '#38191f', '#58291f', '#7a3f2c', '#a05e3e', '#c98a5a', '#ecbc88'];
export const BRASS = ['#3a1c18', '#6b3d1c', '#a26a24', '#d49c36', '#f2cb5e', '#fff0ac'], IRON = ['#10111e', '#20222f', '#363a48', '#535968', '#7a8290', '#a9b0b6', '#dfe2de'];
export const CANVAS = ['#34222c', '#634a48', '#957663', '#c4a582', '#e2cba4', '#f5e7c8', '#fffaea'], NIGHT = ['#10142e', '#1b2650', '#294072', '#3d6196', '#5f8dba', '#9cc4dc'];
export const MOSSY = ['#0c2830', '#174536', '#2a6a3c', '#478a42', '#76b052', '#aed070', '#d8e8a0'];
export const BERRY = ['#3a0c1c', '#7a1c2c', '#b43838', '#dc6a50', '#f6b088'], SEA = ['#0b2f68', '#0d5598', '#1078c6', '#1a96e2', '#34a8ec', '#64c6f4', '#b4eafb', '#f2fdff'];
export const IRIS = ['#241a4c', '#443484', '#6c5cb8', '#a090dc'], CHALK = ['#26303c', '#485462', '#727c82', '#a09f98', '#c9c1ae', '#e4dcc4', '#faf4e0'];
export const BASALT = ['#0d0c18', '#1b1a2b', '#2e2d42', '#46465e', '#65677e', '#8b8fa0', '#bcc0c6'], CREAM = '#f6ecd2', INK = '#1c0d18';

/** Draws in art pixels (half a logical pixel) on the screen's own pixels. What is measured from the right or the foot is
 * rounded from there, so both sides of a frame are always equally thick, also at an interface size of 3. */
export class LookPen {
  private readonly X: number; private readonly Y: number; private readonly W: number; private readonly H: number; readonly u: number;
  /** One art pixel as whole screen pixels, for letters and signs. */ readonly p: number;
  readonly w: number; readonly h: number;
  constructor(private readonly c: CanvasRenderingContext2D, r: UiRect, at: { readonly s: number; readonly X: number; readonly Y: number; readonly W: number; readonly H: number }, k = 1) {
    this.X = at.X; this.Y = at.Y; this.W = at.W; this.H = at.H; this.u = at.s * k / 2; this.p = Math.max(1, Math.round(this.u)); this.w = r.width * 2 / k; this.h = r.height * 2 / k;
  }
  x(v: number): number { return v <= this.w / 2 ? this.X + Math.round(v * this.u) : this.X + this.W - Math.round((this.w - v) * this.u); }
  y(v: number): number { return v <= this.h / 2 ? this.Y + Math.round(v * this.u) : this.Y + this.H - Math.round((this.h - v) * this.u); }
  box(x0: number, y0: number, x1: number, y1: number, ink: string): void { this.device(this.x(x0), this.y(y0), this.x(x1), this.y(y1), ink); }
  device(l: number, t: number, r: number, b: number, ink: string): void { if (r > l && b > t) { this.c.fillStyle = ink; this.c.fillRect(l, t, r - l, b - t); } }
  /** A box with stepped corners: `cut[i]` is how far row i stands in. */
  plate(x0: number, y0: number, x1: number, y1: number, cut: readonly number[], ink: string, foot: readonly number[] = cut): void {
    cut.forEach((inset, row) => this.box(x0 + inset, y0 + row, x1 - inset, y0 + row + 1, ink));
    foot.forEach((inset, row) => this.box(x0 + inset, y1 - row - 1, x1 - inset, y1 - row, ink));
    this.box(x0, y0 + cut.length, x1, y1 - foot.length, ink);
  }
  /** Disc round (cx, cy) in art pixels, one row at a time. The row through the middle is no longer than its neighbours,
   * or it would stand out as a spike. */
  disc(cx: number, cy: number, radius: number, ink: string, from = -1, to = 1): void {
    const X = this.X + Math.round(cx * this.u), Y = this.Y + Math.round(cy * this.u), R = radius * this.u;
    for (let row = Math.round(from * R); row < Math.round(to * R); row += this.p) { const half = Math.round(Math.sqrt(Math.max(0, R * R - Math.max(this.p, Math.abs(row + this.p / 2)) ** 2)) / this.p) * this.p; this.device(X - half, Y + row, X + half, Y + row + this.p, ink); }
  }
  /** Part of a ring lit from the upper left. */
  bevelRing(cx: number, cy: number, inner: number, outer: number, light: string, face: string, shade: string): void {
    const X = this.X + Math.round(cx * this.u), Y = this.Y + Math.round(cy * this.u), R = outer * this.u, r = inner * this.u, p = this.p;
    for (let y = -Math.ceil(R / p) * p; y < R; y += p) for (let x = -Math.ceil(R / p) * p; x < R; x += p) {
      const q = Math.hypot(x + p / 2, y + p / 2); if (q > R || q <= r) continue; const turn = (x + y) / R;
      this.device(X + x, Y + y, X + x + p, Y + y + p, turn < -.55 ? light : turn > .6 ? shade : face);
    }
  }
  /** A ring in one see-through ink, every screen pixel once. */
  ringShade(cx: number, cy: number, inner: number, outer: number, ink: string): void { this.bevelRing(cx, cy, inner, outer, ink, ink, ink); }
  /** A picture, one ink for each art pixel. */
  bitmap(rows: readonly (readonly (string | null)[])[], x: number, y: number): void {
    const X = this.X + Math.round(x * this.u), Y = this.Y + Math.round(y * this.u);
    rows.forEach((row, j) => row.forEach((ink, i) => { if (ink) this.device(X + Math.round(i * this.u), Y + Math.round(j * this.u), X + Math.round((i + 1) * this.u), Y + Math.round((j + 1) * this.u), ink); }));
  }
  /** The digits keep the same share of a slot at every interface size: 11 letter pixels where an art pixel is whole, the
   * smaller face with larger pixels at 3, and the tiny face at 1. */
  digits(): { readonly face: HearthFace; readonly z: number; readonly cap: number } {
    const face: HearthFace = this.u < .75 ? 'tiny' : Math.abs(this.u - Math.round(this.u)) > .1 ? 'small' : 'text';
    return { face, z: this.p, cap: hearthMetrics(face).cap * this.p };
  }
  textWidth(text: string): number { const { face, z } = this.digits(); return hearthWidth(text, face) * z; }
  /** Letters from a screen pixel, `rim` all round or `shadow` one letter pixel below and to the right. */
  text(text: string, X: number, Y: number, ink: string, options: { readonly rim?: string; readonly shadow?: string } = {}): void {
    const { face, z } = this.digits();
    if (options.rim) drawHearthLine(this.c, text, X, Y, z, face, options.rim, z, true);
    if (options.shadow) { drawHearthLine(this.c, text, X + z, Y + z, z, face, options.shadow, z); }
    drawHearthLine(this.c, text, X, Y, z, face, ink, z);
  }
}

// ---------------------------------------------------------------------------------------------- finished pictures
type Canvas = HTMLCanvasElement | OffscreenCanvas;
function newCanvas(width: number, height: number): Canvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
/** Enough for every state of several full bags at an interface size of 3; at most 16 MB. */
const KEPT_PIXELS = 4_000_000;
const kept = new Map<string, Canvas>();
let keptPixels = 0;
/** How far a picture may stand out of its box, in logical pixels: the key's seal, the ring of a mark, a shadow. */
const ROOM = 5;
const near = (value: number): number => Math.floor(value + .5001);
/** Where a box lies on the screen. A part of the interface is drawn once for its state and size, and from then on it is
 * one picture; without a canvas to keep it on (tests) it is drawn directly, pixel for pixel the same. */
export class LookPlace {
  readonly s: number; readonly X: number; readonly Y: number; readonly W: number; readonly H: number;
  private readonly e: number; private readonly f: number;
  constructor(readonly context: CanvasRenderingContext2D, readonly r: UiRect, readonly k = 1) {
    const m = screenMatrix(context); this.s = m.a; this.e = m.e; this.f = m.f;
    this.X = near(r.x * m.a + m.e); this.Y = near(r.y * m.a + m.f); this.W = near((r.x + r.width) * m.a + m.e) - this.X; this.H = near((r.y + r.height) * m.a + m.f) - this.Y;
  }
  /** Draws what `key` names. The key says everything the picture depends on, except its size. */
  draw(key: string, paint: (pen: LookPen) => void): void { this.drawRaw(key, (context, at) => paint(new LookPen(context, this.r, at, this.k))); }
  /** The same with the bare canvas, whose own pixels are the screen's. */
  drawRaw(key: string, paint: (context: CanvasRenderingContext2D, at: { readonly s: number; readonly X: number; readonly Y: number; readonly W: number; readonly H: number }) => void): void {
    if (this.W <= 0 || this.H <= 0) return;
    const { context, s } = this, room = Math.ceil(ROOM * s), width = this.W + 2 * room, height = this.H + 2 * room, name = `${key}|${this.W}|${this.H}|${s}`;
    let canvas = kept.get(name);
    if (canvas === undefined) {
      const made = newCanvas(width, height), pen = made?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
      if (!made || !pen) { context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.imageSmoothingEnabled = false; paint(context, this); context.restore(); return; }
      pen.imageSmoothingEnabled = false; paint(pen, { s, X: room, Y: room, W: this.W, H: this.H }); canvas = made;
      if (keptPixels + width * height > KEPT_PIXELS) { kept.clear(); keptPixels = 0; }
      kept.set(name, canvas); keptPixels += width * height;
    }
    if (context.imageSmoothingEnabled) context.imageSmoothingEnabled = false;
    context.drawImage(canvas, (this.X - room - this.e) / s, (this.Y - room - this.f) / s, width / s, height / s);
  }
  /** A plain box of screen pixels, for what changes with every tick. */
  fill(left: number, top: number, right: number, bottom: number, ink: string): void {
    if (right <= left || bottom <= top) return; const { context, s } = this;
    context.fillStyle = ink; context.fillRect((left - this.e) / s, (top - this.f) / s, (right - left) / s, (bottom - top) / s);
  }
}
/** What is kept now, for tests and the measure of what the interface holds. */
export const lookPictures = (): { readonly pictures: number; readonly pixels: number } => ({ pictures: kept.size, pixels: keptPixels });
