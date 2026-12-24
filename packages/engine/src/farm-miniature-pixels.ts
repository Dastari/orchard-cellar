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

/* ---- The whole farm ---- */

/** Picture pixels of a farm tile, and farm tiles each way: the farm stands on three island tiles at the island's double detail. */
export const MINIATURE_CELL = 3, MINIATURE_TILES = 32, MINIATURE_WIDTH = MINIATURE_CELL * MINIATURE_TILES;
/** Rows above the land for what stands at its back, and below it for the way from the gate to where one enters. */
export const MINIATURE_HEAD = 12, MINIATURE_WAY = 32, MINIATURE_HEIGHT = MINIATURE_HEAD + MINIATURE_WIDTH + MINIATURE_WAY;
const PATH_COLOUR = [184, 121, 79], SOIL_COLOUR = [125, 74, 52], PATH_LEFT = 15, PATH_RIGHT = 17, PATH_TOP = 28;
const isPath = (x: number, y: number): boolean => y >= PATH_TOP && x >= PATH_LEFT && x <= PATH_RIGHT;

export interface MiniatureStanding { readonly picture: MiniaturePicture; /** Farm tile. */ readonly x: number; readonly y: number }
/**
 * Lays a farm out: the path, the dug soil (`y * 32 + x`) and what stands on it, from the back to the front. The ground
 * itself stays clear, so grass, snow or sand of the island shows through, which is also what the farm itself stands on.
 */
export function paintFarmMiniature(soil: ReadonlySet<number>, standing: Iterable<MiniatureStanding>): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(MINIATURE_WIDTH * MINIATURE_HEIGHT * 4), cell = MINIATURE_CELL;
  const isSoil = (x: number, y: number): boolean => x >= 0 && x < MINIATURE_TILES && soil.has(y * MINIATURE_TILES + x);
  const put = (x: number, y: number, colour: readonly number[], light: number): void => {
    const o = ((y + MINIATURE_HEAD) * MINIATURE_WIDTH + x) * 4;
    if (y + MINIATURE_HEAD >= MINIATURE_HEIGHT) return;
    for (let c = 0; c < 3; c += 1) rgba[o + c] = colour[c]! * light;
    rgba[o + 3] = 255;
  };
  for (let y = 0; y * cell < MINIATURE_WIDTH + MINIATURE_WAY; y += 1) for (let x = 0; x < MINIATURE_TILES; x += 1) {
    const path = isPath(x, y);
    if (!path && !isSoil(x, y)) continue;
    for (let j = 0; j < cell; j += 1) for (let i = 0; i < cell; i += 1) {
      const first = i === 0, last = i === cell - 1, top = j === 0, bottom = j === cell - 1;
      const light = path
        ? (first && !isPath(x - 1, y)) || (last && !isPath(x + 1, y)) || (top && !isPath(x, y - 1)) ? .62 : (x * 7 + i * 3 + y * 5 + j) % 11 === 0 ? 1.12 : 1
        : (first && !isSoil(x - 1, y)) || (top && !isSoil(x, y - 1)) ? .62 : (last && !isSoil(x + 1, y)) || (bottom && !isSoil(x, y + 1)) ? .74 : top ? 1.14 : bottom ? .82 : 1;
      put(x * cell + i, y * cell + j, path ? PATH_COLOUR : SOIL_COLOUR, light);
    }
  }
  for (const { picture, x, y } of standing) layMiniature(rgba, MINIATURE_WIDTH, MINIATURE_HEIGHT, picture, x * cell + (cell >> 1), (y + 1) * cell + MINIATURE_HEAD);
  return rgba;
}

/* ---- The plot of a farm on the land of the island ---- */

/** A farm tile is an eighth of an island tile, so the plot shows the farm in its true size: four picture pixels, at the island's double detail. */
export const PLOT_CELL = 4, PLOT_TILES = 40, PLOT_SIDE = 5;
const BLOCK_TILES = PLOT_TILES / PLOT_SIDE, BLOCK = BLOCK_TILES * PLOT_CELL;
/** Each of the 25 island tiles has a picture of its own, with room round it for what is larger, because each lies at its own height. */
export const PLOT_ROOM = { side: 24, head: 44, foot: 8 } as const;
export const PLOT_BLOCK_WIDTH = BLOCK + 2 * PLOT_ROOM.side, PLOT_BLOCK_HEIGHT = BLOCK + PLOT_ROOM.head + PLOT_ROOM.foot;
export const PLOT_WIDTH = PLOT_BLOCK_WIDTH * PLOT_SIDE, PLOT_HEIGHT = PLOT_BLOCK_HEIGHT * PLOT_SIDE;
/** What grows and stands on the plot, without its ground: that is the island's own. `filled` names the tiles that show anything, row by row. */
export function paintFarmPlot(soil: ReadonlySet<number>, standing: readonly MiniatureStanding[]): { readonly rgba: Uint8ClampedArray; readonly filled: readonly number[] } {
  const rgba = new Uint8ClampedArray(PLOT_WIDTH * PLOT_HEIGHT * 4), filled: number[] = [], cell = PLOT_CELL;
  const isSoil = (x: number, y: number): boolean => x >= 0 && x < PLOT_TILES && soil.has(y * PLOT_TILES + x);
  for (let n = 0; n < PLOT_SIDE * PLOT_SIDE; n += 1) {
    const column = n % PLOT_SIDE, row = Math.floor(n / PLOT_SIDE), left = column * BLOCK_TILES, top = row * BLOCK_TILES;
    const here = standing.filter(({ x, y }) => x >= left && x < left + BLOCK_TILES && y >= top && y < top + BLOCK_TILES), block = new Uint8ClampedArray(PLOT_BLOCK_WIDTH * PLOT_BLOCK_HEIGHT * 4);
    let any = here.length > 0;
    for (let y = top; y < top + BLOCK_TILES; y += 1) for (let x = left; x < left + BLOCK_TILES; x += 1) {
      if (!isSoil(x, y)) continue;
      any = true;
      for (let j = 0; j < cell; j += 1) for (let i = 0; i < cell; i += 1) {
        const first = i === 0, last = i === cell - 1, up = j === 0, down = j === cell - 1, o = (((y - top) * cell + j + PLOT_ROOM.head) * PLOT_BLOCK_WIDTH + (x - left) * cell + i + PLOT_ROOM.side) * 4;
        const light = (first && !isSoil(x - 1, y)) || (up && !isSoil(x, y - 1)) ? .62 : (last && !isSoil(x + 1, y)) || (down && !isSoil(x, y + 1)) ? .74 : up ? 1.14 : down ? .82 : 1;
        for (let c = 0; c < 3; c += 1) block[o + c] = SOIL_COLOUR[c]! * light;
        block[o + 3] = 255;
      }
    }
    if (!any) continue;
    filled.push(n);
    for (const { picture, x, y } of here) layMiniature(block, PLOT_BLOCK_WIDTH, PLOT_BLOCK_HEIGHT, picture, (x - left) * cell + (cell >> 1) + PLOT_ROOM.side, (y - top + 1) * cell + PLOT_ROOM.head);
    for (let line = 0; line < PLOT_BLOCK_HEIGHT; line += 1) rgba.set(block.subarray(line * PLOT_BLOCK_WIDTH * 4, (line + 1) * PLOT_BLOCK_WIDTH * 4), ((row * PLOT_BLOCK_HEIGHT + line) * PLOT_WIDTH + column * PLOT_BLOCK_WIDTH) * 4);
  }
  return { rgba, filled };
}

/** Half as large, for a world shown at one screen pixel for each native one: four pixels become one, solid or clear. */
export function halveMiniature(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const w = width >> 1, h = height >> 1, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    let r = 0, g = 0, b = 0, solid = 0, shadow = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const i = ((y * 2 + dy) * width + x * 2 + dx) * 4;
      if (rgba[i + 3] === 255) { r += rgba[i]!; g += rgba[i + 1]!; b += rgba[i + 2]!; solid += 1; } else shadow += rgba[i + 3]!;
    }
    const o = (y * w + x) * 4;
    if (solid >= 2) { out[o] = r / solid; out[o + 1] = g / solid; out[o + 2] = b / solid; out[o + 3] = 255; } else if (shadow > 0) out[o + 3] = shadow / 4;
  }
  return out;
}
