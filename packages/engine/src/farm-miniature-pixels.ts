/**
 * Shrinks one drawing of the game to toy size, for the small picture of a farm on the island. Pure pixel work without a
 * canvas, so the game, the tests and the review pictures share it.
 *
 * A farm tile becomes `cell` picture pixels (three, where the island shows 32 for a tile), about one tenth. Averaging alone
 * turns that into mush. So each thing is shrunk on its own: a pixel is solid or clear, never half; the colours are drawn
 * apart again; what stands up is drawn a little larger than true and gets a dark edge.
 */
export interface MiniatureSource {
  readonly width: number; readonly height: number;
  /** Pixels of `rgba` for one native pixel. */
  readonly density: number;
  /** Where the middle of the tile and its foot line fall, in native pixels. */
  readonly anchorX: number; readonly anchorY: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}
export interface MiniaturePicture {
  readonly width: number; readonly height: number;
  /** The pixel of the picture that stands on the anchor. */
  readonly left: number; readonly top: number;
  readonly rgba: Uint8ClampedArray;
}
export type MiniatureRole = 'building' | 'tree' | 'fence' | 'crop' | 'thing' | 'flat';
interface Look { readonly wide: number; readonly tall: number; /** Share of a pixel that must be drawn to make it solid. */ readonly solid: number; readonly crisp: number; readonly light: number; readonly edge: number; readonly shade: boolean;
  /** Fruit and blossom: from this share on, the warm pixels win over the leaves around them. */ readonly fruit: number }
const LOOKS: Readonly<Record<MiniatureRole, Look>> = {
  building: { wide: 1.4, tall: 1.4, solid: .5, crisp: .9, light: 1.06, edge: .34, shade: true, fruit: 1 },
  tree: { wide: 1.7, tall: 1.55, solid: .42, crisp: .8, light: 1.32, edge: .34, shade: true, fruit: .16 },
  fence: { wide: 1.7, tall: 1.7, solid: .34, crisp: .5, light: 1.12, edge: 0, shade: true, fruit: 1 },
  crop: { wide: 1.15, tall: 1.15, solid: .32, crisp: .7, light: 1.12, edge: 0, shade: false, fruit: .2 },
  thing: { wide: 1.6, tall: 1.6, solid: .45, crisp: .8, light: 1.1, edge: .34, shade: true, fruit: 1 },
  flat: { wide: 1, tall: 1, solid: .5, crisp: .4, light: 1.1, edge: 0, shade: false, fruit: 1 },
};
const NATIVE_TILE = 16, SHADOW_ALPHA = 100, SOLID_ALPHA = 200;

/** Averages the drawing over each picture pixel. Baked ground shadows do not count as part of the thing. */
export function shrinkForMiniature(source: MiniatureSource, role: MiniatureRole, cell: number): MiniaturePicture {
  const look = LOOKS[role], { rgba, width, height, density } = source;
  // Drawing pixels that fall into one picture pixel.
  const stepX = NATIVE_TILE * density / (cell * look.wide), stepY = NATIVE_TILE * density / (cell * look.tall);
  const anchorX = source.anchorX * density, anchorY = source.anchorY * density;
  const pad = look.edge > 0 ? 1 : 0;
  const half = cell % 2 === 0 ? 0 : .5; // the anchor is the middle of a tile, which is the middle of a pixel in an odd cell
  const left = Math.floor(-anchorX / stepX + half) - pad, right = Math.ceil((width - anchorX) / stepX + half) + pad;
  const top = Math.floor(-anchorY / stepY) - pad, bottom = Math.ceil((height - anchorY) / stepY) + pad + (look.shade ? 1 : 0);
  const w = right - left + (look.shade ? 2 : 0), h = bottom - top, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const x0 = (x + left - half) * stepX + anchorX, y0 = (y + top) * stepY + anchorY;
    const fromX = Math.max(0, Math.round(x0)), toX = Math.min(width, Math.max(Math.round(x0) + 1, Math.round(x0 + stepX)));
    const fromY = Math.max(0, Math.round(y0)), toY = Math.min(height, Math.max(Math.round(y0) + 1, Math.round(y0 + stepY)));
    let r = 0, g = 0, b = 0, n = 0, fr = 0, fg = 0, fb = 0, fruit = 0;
    for (let sy = fromY; sy < toY; sy += 1) for (let sx = fromX, i = (sy * width + fromX) * 4; sx < toX; sx += 1, i += 4) {
      if (rgba[i + 3]! < SOLID_ALPHA) continue;
      r += rgba[i]!; g += rgba[i + 1]!; b += rgba[i + 2]!; n += 1;
      if (rgba[i]! > rgba[i + 1]! + 50 && rgba[i]! > 150) { fr += rgba[i]!; fg += rgba[i + 1]!; fb += rgba[i + 2]!; fruit += 1; }
    }
    if (fruit > 0 && look.fruit < 1 && fruit >= n * look.fruit) { r = fr / fruit * n; g = fg / fruit * n; b = fb / fruit * n; }
    if (n === 0 || n < look.solid * stepX * stepY) continue;
    const o = (y * w + x) * 4;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  crisp(out, w, h, look.crisp, look.light);
  if (look.edge > 0) edge(out, w, h, look.edge);
  if (look.shade) shade(out, w, h, -top, cell);
  return { width: w, height: h, left, top, rgba: out };
}
/** Draws every pixel away from the mean of its solid neighbours, and its colour a little away from grey. */
function crisp(rgba: Uint8ClampedArray, w: number, h: number, amount: number, light: number): void {
  const from = rgba.slice();
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const o = (y * w + x) * 4;
    if (from[o + 3] !== 255) continue;
    let n = 0; const mean = [0, 0, 0];
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const nx = x + dx, ny = y + dy, i = (ny * w + nx) * 4;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || from[i + 3] !== 255) continue;
      for (let c = 0; c < 3; c += 1) mean[c]! += from[i + c]!;
      n += 1;
    }
    const sharp = [0, 1, 2].map(c => from[o + c]! + (from[o + c]! - mean[c]! / n) * amount);
    const grey = sharp[0]! * .3 + sharp[1]! * .59 + sharp[2]! * .11;
    for (let c = 0; c < 3; c += 1) rgba[o + c] = (grey + (sharp[c]! - grey) * 1.18) * light;
  }
}
/** A dark pixel all round, in the thing's own colour. Corners stay soft. */
function edge(rgba: Uint8ClampedArray, w: number, h: number, dark: number): void {
  const from = rgba.slice();
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const o = (y * w + x) * 4;
    if (from[o + 3] === 255) continue;
    let n = 0, r = 0, g = 0, b = 0;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const nx = x + dx, ny = y + dy, i = (ny * w + nx) * 4;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || from[i + 3] !== 255) continue;
      r += from[i]!; g += from[i + 1]!; b += from[i + 2]!; n += 1;
    }
    if (n === 0) continue;
    rgba[o] = r / n * dark; rgba[o + 1] = g / n * dark * .92; rgba[o + 2] = b / n * dark + 12; rgba[o + 3] = 255;
  }
}
/** The flat shadow on the ground, to the right of and below the foot. */
function shade(rgba: Uint8ClampedArray, w: number, h: number, foot: number, cell: number): void {
  const solid = rgba.slice();
  for (let y = Math.max(0, foot - cell); y < Math.min(h - 1, foot + 1); y += 1) for (let x = 0; x < w; x += 1) {
    if (solid[(y * w + x) * 4 + 3] !== 255) continue;
    for (const [dx, dy] of [[1, 0], [2, 0], [0, 1], [1, 1], [2, 1]] as const) {
      const nx = x + dx, ny = y + dy, i = (ny * w + nx) * 4;
      if (nx < w && ny < h && rgba[i + 3] === 0) { rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = SHADOW_ALPHA; }
    }
  }
}

/** Lays a picture on another. Two shadows on one pixel stay one shadow. */
export function layMiniature(target: Uint8ClampedArray, width: number, height: number, picture: MiniaturePicture, x: number, y: number): void {
  for (let row = 0; row < picture.height; row += 1) for (let column = 0; column < picture.width; column += 1) {
    const i = (row * picture.width + column) * 4, alpha = picture.rgba[i + 3]!;
    const tx = x + picture.left + column, ty = y + picture.top + row;
    if (alpha === 0 || tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
    const o = (ty * width + tx) * 4;
    if (alpha === 255) { target[o] = picture.rgba[i]!; target[o + 1] = picture.rgba[i + 1]!; target[o + 2] = picture.rgba[i + 2]!; target[o + 3] = 255; continue; }
    if (target[o + 3] === 0) { target[o + 3] = alpha; continue; }
    if (target[o + 3] !== 255) continue;
    for (let c = 0; c < 3; c += 1) target[o + c] = target[o + c]! * (1 - alpha / 255);
  }
}
