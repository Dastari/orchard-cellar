import { TRAVEL_RAMP } from './portal-art.js';
import { HEARTH_RAMP } from './travel-ramps.js';
import { spellChance } from './spell-effects.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { markCanvasDensity } from './world-detail.js';

/**
 * A figure that comes apart into light, and together again. The figure is drawn once onto a small canvas of its own, as
 * it stands at that moment with its own hair, clothes and tool; every picture after that is worked out from those pixels.
 * So it is really that person who goes, and drawing it costs one small canvas for the half second that it lasts.
 */
export type FigureShift =
  /** Strips that shoot off along the way. */ | 'blink'
  /** What hangs in the air behind somebody who has gone by: all light, and thinning. */ | 'ghost'
  /** Drawn into the middle of a door of light, turning a little. */ | 'door'
  /** Crumbles from the feet up and rises. */ | 'rise';
const WIDTH = 80, HEIGHT = 84, FOOT_X = 40, FOOT_Y = 72;
export const TRAVEL_FIGURE = { width: WIDTH, height: HEIGHT, footX: FOOT_X, footY: FOOT_Y } as const;
/** Height of the middle of a door above the soles of somebody who stands in it. */
const INTO = 23;

const words = (hex: string): number => { const v = parseInt(hex.slice(1), 16); return (0xff000000 | (v & 255) << 16 | v & 0xff00 | v >> 16) >>> 0; };
const COLD = Uint32Array.from(TRAVEL_RAMP, words), WARM = Uint32Array.from(HEARTH_RAMP, words);
const clamp = (v: number): number => v < 0 ? 0 : v > 1 ? 1 : v;
const ease = (v: number): number => { const t = clamp(v); return t * t * (3 - 2 * t); };

export class TravelFigure {
  private readonly canvas: HTMLCanvasElement = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D | null;
  private readonly from: Uint32Array; private readonly image: ImageData | undefined; private readonly to: Uint32Array | undefined;
  /** The rows and columns that hold anything. */ private top = 0; private bottom = -1; private first = 0; private last = -1;
  private revision = 0;
  captured = false;
  constructor(readonly density: 1 | 2) {
    const { canvas } = this, W = canvas.width = WIDTH * density, H = canvas.height = HEIGHT * density;
    this.context = canvas.getContext('2d'); this.from = new Uint32Array(W * H);
    if (density > 1) markCanvasDensity(canvas, density);
    if (this.context !== null) { this.image = this.context.createImageData(W, H); this.to = new Uint32Array(this.image.data.buffer, this.image.data.byteOffset, W * H); }
  }
  /** `draw` paints the figure with its soles at (`footX`, `footY`) native pixels, `density` pixels for each. */
  capture(draw: (context: CanvasRenderingContext2D, density: number) => void): void {
    const canvas = document.createElement('canvas'), W = canvas.width = this.canvas.width, H = canvas.height = this.canvas.height, context = canvas.getContext('2d', { willReadFrequently: true }); if (context === null) return;
    context.imageSmoothingEnabled = false; draw(context, this.density);
    this.read(context.getImageData(0, 0, W, H).data);
  }
  read(data: Uint8ClampedArray): void {
    const { from } = this, W = this.canvas.width, H = this.canvas.height; let top = H, bottom = -1, first = W, last = -1;
    for (let j = 0, i = 0; j < H; j += 1) for (let k = 0; k < W; k += 1, i += 1) {
      if (data[i * 4 + 3]! < 128) { from[i] = 0; continue; }
      from[i] = (0xff000000 | data[i * 4 + 2]! << 16 | data[i * 4 + 1]! << 8 | data[i * 4]!) >>> 0;
      if (j < top) top = j; if (j > bottom) bottom = j; if (k < first) first = k; if (k > last) last = k;
    }
    this.top = top; this.bottom = bottom; this.first = first; this.last = last; this.captured = bottom >= 0;
  }
  /** The figure at `p` of its way: 0 whole, 1 gone. Coming back is the same with `p` running down. (`side`, `down`): where
   * it goes, each from -1 to 1. `warm`: in the light of a hearth. */
  paint(kind: FigureShift, p: number, side = 1, down = 0, warm = false): HTMLCanvasElement | null {
    const { context, image, to, from, density: s } = this; if (context === null || image === undefined || to === undefined || !this.captured) return null;
    const W = this.canvas.width, H = this.canvas.height, cell = s === 2 ? 3 : 2, light = warm ? WARM : COLD, upright = Math.abs(down) > Math.abs(side); to.fill(0);
    /** The colour of a pixel that has turned to light: its own brightness picks the tone, so the face can still be told. */
    const shine = (c: number, more: number): number => { const l = ((c & 255) * .3 + (c >> 8 & 255) * .59 + (c >> 16 & 255) * .11) / 255; return light[Math.max(1, Math.min(5, Math.floor(1.2 + l * 4.4 + more)))]!; };
    if (kind === 'door') {
      // Read backwards: for each pixel of the picture, where it was before the door drew it in.
      const pull = ease(p), wide = 1 - .8 * pull, tall = 1 - .72 * pull, turn = pull * pull * 1.1 * side, cos = Math.cos(turn), sin = Math.sin(turn), my = (FOOT_Y - INTO) * s, mx = FOOT_X * s, melt = clamp((p - .76) / .24), shone = clamp(p / .6);
      for (let j = 0, i = 0; j < H; j += 1) for (let k = 0; k < W; k += 1, i += 1) {
        const x = k + .5 - mx, y = j + .5 - my, u = Math.floor((x * cos + y * sin) / wide + mx), v = Math.floor((-x * sin + y * cos) / tall + my); if (u < this.first || u > this.last || v < this.top || v > this.bottom) continue;
        const c = from[v * W + u]!; if (c === 0) continue; const a = spellChance(Math.floor(u / s), Math.floor(v / s), 3); if (a < melt) continue;
        to[i] = a * .3 + .5 * (v - this.top) / (this.bottom - this.top + 1) + .1 < shone ? shine(c, p * 1.8 - .9) : c;
      }
    } else for (let v = this.top; v <= this.bottom; v += 1) for (let u = this.first; u <= this.last; u += 1) {
      const c = from[v * W + u]!; if (c === 0) continue;
      const col = Math.floor(u / cell), row = Math.floor(v / cell); let x = u, y = v, tone: number, lit: boolean;
      if (kind === 'blink') {
        // The side that leads goes first; each strip keeps its row (its column, up or down) and thins out while it flies.
        const strip = upright ? col : row, wide = upright ? this.bottom - this.top + 1 : this.last - this.first + 1, ahead = upright ? down > 0 ? this.bottom - v : v - this.top : side > 0 ? this.last - u : u - this.first;
        const lane = spellChance(strip, 5), go = clamp((p - .12 - ahead / wide * .3 - lane * .12) / .46), fly = go * go * (20 + lane * 22) * s; lit = p > .04 + spellChance(col, row, 9) * .16;
        if (spellChance(col, row, 4) < go * 1.02 || go > .1 && spellChance(strip, 8) < go * .75) continue;
        x += Math.round(side * fly); y += Math.round(down * fly); const spread = Math.round((spellChance(strip, 6) - .5) * go * 7 * s); if (upright) x += spread; else y += spread; tone = go * 2.2;
      } else if (kind === 'ghost') {
        const strip = upright ? col : row, lane = spellChance(strip, 5), lag = Math.round((lane - .3) * (1 + p * p * 26) * s); lit = true;
        if (spellChance(strip, 8) < .1 + p * .55 || spellChance(col, row, 4) < p * 1.02) continue;
        x -= Math.round(side * lag); y -= Math.round(down * lag); tone = .5 - p * 3.4;
      } else {
        const up = (this.bottom - v) / (this.bottom - this.top + 1), go = clamp((p * 1.5 - up * .62 - spellChance(col, row, 2) * .16) / .72); lit = p * 1.6 > up * .8 + spellChance(col, row, 9) * .3;
        if (spellChance(col, row, 4) < go ** 1.6) continue;
        y -= Math.round(go * go * (24 + spellChance(col, 6) * 30) * s); x += Math.round(((FOOT_X * s - u) * .5 * go) + Math.sin(go * 5 + col) * go * 1.5 * s); tone = go * 2.4;
      }
      if (x < 0 || y < 0 || x >= W || y >= H) continue; to[y * W + x] = lit ? shine(c, .3 + tone) : c;
    }
    context.putImageData(image, 0, 0); this.revision += 1; markCanvasRevision(this.canvas, this.revision);
    return this.canvas;
  }
}
