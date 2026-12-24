import { TILE_SIZE_PIXELS } from '@orchard/sim';
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { snapRectForContext, type AssetFrameSource } from '@orchard/ui';
import { outsideWorldCircle, type VisibleWorldBounds, type VisibleWorldCircle } from './camera.js';
import { groundPicturesVersion, pictureImages, terrainPictureKey } from './ground-pictures.js';
import { groundSpriteSource } from './ground-light-source.js';
import type { RgbColor } from './lighting.js';
import type { PaintedCover } from './player-cover.js';
import type { WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainBaseDatum, terrainElevationCacheRevision, terrainLaidMapY, terrainProjectedSortOffset, terrainVisualProjectionRowsPerLevel } from './terrain-sampling.js';
import { webglWorldBackend } from './webgl/hooks.js';
import { NEAR, WHITE, WoodSheet, alike, blue, green, lampLight, red } from './wood-sheet.js';
import { canvasDensity, markCanvasDensity } from './world-detail.js';

/**
 * Painted forest (wiki: Roadmap/Biomes and Terrain Sets). A square of 16 x 16 screen tiles may carry a finished picture of the dense forest in it. All
 * trees with their foot on one line are one item of the painter order, so people walk before and behind them, and what covers the player opens like
 * any other crown (player-cover.ts). The marked ground blocks; the picture only covers.
 */
const WOOD_PAINTER = 'wood', SHADE = 'foot', TREES = 'stand', SIZE = TILE_SIZE_PIXELS;
export const isWoodPicture = ({ painter }: Pick<TerrainPicture, 'painter'>): boolean => painter === WOOD_PAINTER;

export interface WoodPart { readonly sheet: WoodSheet; readonly sourceX: number; readonly sourceY: number; readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly right: number; readonly bottom: number;
  /** The piece it was cut from. */ readonly whole?: WoodPart }
/** What one item of the painter order draws: trees with one foot, or the shade that lies on one height. */
export interface WoodRow {
  readonly shade: boolean; readonly level: number; readonly footY: number; readonly tie: string;
  readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
  readonly parts: readonly WoodPart[];
  readonly opaque: (x: number, y: number) => boolean;
}

function woodRows(picture: TerrainPicture, sheets: readonly WoodSheet[]): readonly WoodRow[] {
  const squareLeft = picture.squareX * TERRAIN_PICTURE_SQUARE * SIZE, squareTop = picture.squareY * TERRAIN_PICTURE_SQUARE * SIZE;
  const groups = new Map<string, { shade: boolean; level: number; foot: number; parts: WoodPart[] }>();
  for (const { layer, level, x, y, w, h, sheetX, sheetY, image, foot = TERRAIN_PICTURE_SQUARE * picture.density } of picture.pieces) {
    if (layer !== SHADE && layer !== TREES) continue;
    const shade = layer === SHADE, name = shade ? `${level}` : `${level}:${foot}`;
    let group = groups.get(name + layer);
    if (group === undefined) { group = { shade, level, foot, parts: [] }; groups.set(name + layer, group); }
    const left = squareLeft + x * SIZE, top = squareTop + y * SIZE, width = w * SIZE, height = h * SIZE;
    group.parts.push({ sheet: sheets[image ?? 0]!, sourceX: sheetX * SIZE, sourceY: sheetY * SIZE, left, top, width, height, right: left + width, bottom: top + height });
  }
  return [...groups.values()].map(({ shade, level, foot, parts }): WoodRow => {
    const left = Math.min(...parts.map(part => part.left)), top = Math.min(...parts.map(part => part.top));
    const right = Math.max(...parts.map(part => part.right)), bottom = Math.max(...parts.map(part => part.bottom));
    const opaque = (x: number, y: number): boolean => parts.some(part => x >= part.left && y >= part.top && x < part.right && y < part.bottom
      && part.sheet.opaque(Math.floor(x - part.left) + part.sourceX, Math.floor(y - part.top) + part.sourceY));
    return { shade, level, footY: squareTop + foot * SIZE / picture.density, tie: `0-wood:${picture.squareX}:${picture.squareY}:${level}:${shade ? SHADE : foot}`, left, top, right, bottom, parts, opaque };
  }).sort((a, b) => a.level - b.level || Number(b.shade) - Number(a.shade) || a.footY - b.footY);
}

/** The same picture in many squares is one sheet: one texture, read once. */
const sheets = new Map<string, WeakRef<WoodSheet>>();
function sheetOf({ hash, width, height, outline }: TerrainPicture['images'][number] & { readonly outline?: unknown }, image: CanvasImageSource, density: number): WoodSheet {
  const known = sheets.get(hash)?.deref();
  if (known !== undefined) return known;
  for (const [name, sheet] of sheets) if (sheet.deref() === undefined) sheets.delete(name);
  const sheet = new WoodSheet(image, width, height, density, outline);
  sheets.set(hash, new WeakRef(sheet));
  return sheet;
}

interface Ready { readonly version: number; readonly rows: readonly WoodRow[] }
/** Rows live as long as the chunk that names the picture, so a moving window does not build them again. */
const ready = new WeakMap<TerrainPicture, Ready>();
function rowsAt(terrain: Pick<TerrainArray, 'woodPictures'>, squareX: number, squareY: number): readonly WoodRow[] | null {
  const picture = terrain.woodPictures?.get(terrainPictureKey(squareX, squareY));
  if (picture === undefined) return null;
  const known = ready.get(picture), version = groundPicturesVersion();
  if (known !== undefined && known.version === version) return known.rows;
  const images = pictureImages(picture);
  if (images === null || images === 'pending') return null;
  const rows = woodRows(picture, images.map((image, at) => sheetOf(picture.images[at]!, image, picture.density / SIZE)));
  ready.set(picture, { version, rows });
  return rows;
}

export interface WoodView {
  readonly context: CanvasRenderingContext2D;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** What is on screen, in world pixels. */
  readonly visible: VisibleWorldBounds;
  readonly circle?: VisibleWorldCircle | undefined;
  readonly light?: WoodLight | undefined;
}
export interface WoodLight {
  /** Lights what `draw` draws with the light that lies on the ground of this height, pixel for pixel. Only for the graphics card: on a Canvas it costs a copy for every piece. */
  readonly ground: (level: number, draw: () => void) => void;
  /** The light on something that stands at a place of the world. */
  readonly at: (x: number, y: number, level: number) => RgbColor | undefined;
}

/** The lamp in a hand shines on the branches above it: a crown takes the light of the ground this far south of it. */
const LIFT = 12;
interface LampLight { readonly image: CanvasImageSource; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
/** The piece whose lamp light was made last: there is one canvas for it. */
let last: { readonly part: WoodPart; readonly lit: LampLight | null } | null = null;
type Cut = (part: WoodPart, image: CanvasImageSource, x: number, y: number, width: number, height: number, source?: AssetFrameSource) => void;
/**
 * Trees take the light of the ground they are drawn over, and not one colour from their foot as a single tree does. A line of trees may be sixteen tiles
 * long and its crowns hang ten tiles north of their feet: one colour would light a scrap of a far crown as brightly as the lamp below it.
 */
export class WoodPen {
  readonly #tiles = new Map<number, number>();
  readonly #blocks = new Map<number, boolean>();
  readonly #hours = new Map<number, number>();
  #turns = 2;
  constructor(readonly view: WoodView) { last = null; }

  draw({ shade, level, parts }: Pick<WoodRow, 'shade' | 'level' | 'parts'>): void {
    const { context, cameraX, cameraY, scale, visible, light } = this.view, height = shade ? level - 1 : level;
    const cut: Cut = ({ left, top, sourceX, sourceY }, image, x, y, w, h, source) => {
      const from = source ?? { image, x: sourceX + x - left, y: sourceY + y - top, width: w, height: h };
      const place = snapRectForContext(context, { x: (x - cameraX) * scale, y: (y - cameraY) * scale, width: w * scale, height: h * scale });
      context.drawImage(from.image, from.x, from.y, from.width, from.height, place.x, place.y, place.width, place.height);
    };
    const seen = parts.filter(part => part.left < visible.right && part.right > visible.left && part.top < visible.bottom && part.bottom > visible.top);
    const whole = (image: (part: WoodPart) => CanvasImageSource): void => { for (const part of seen) cut(part, image(part), part.left, part.top, part.width, part.height); };
    if (light === undefined) whole(({ sheet }) => sheet.for(context));
    else if (webglWorldBackend(context) !== undefined) light.ground(height, () => {
      for (const part of seen) {
        const { sheet, sourceX, sourceY, left, top, width, height: tall } = part, image = sheet.for(context);
        cut(part, image, left, top, width, tall, groundSpriteSource(context, { image, x: sourceX, y: sourceY, width, height: tall }, left, top + height * SIZE + (shade ? 0 : LIFT)));
      }
    });
    // Shade is dark in every light.
    else if (shade) whole(({ sheet }) => sheet.hour(context, this.#hour(height), this.#turn));
    else for (const part of seen) this.#stand(part, height, cut);
  }

  /** At most two pictures a frame change to a new light of the hour. */
  readonly #turn = (): boolean => { this.#turns -= 1; return this.#turns >= 0; };
  #colour(x: number, y: number, level: number): number {
    const rgb = this.view.light!.at(x, y + level * SIZE + LIFT, level);
    return rgb === undefined ? WHITE : Math.round(rgb.r) << 16 | Math.round(rgb.g) << 8 | Math.round(rgb.b);
  }
  /** The light of the hour: the one that most of nine places in view have. */
  #hour(level: number): number {
    let hour = this.#hours.get(level);
    if (hour === undefined) {
      const { left, top, right, bottom } = this.view.visible;
      const nine = Array.from({ length: 9 }, (_, at) => this.#colour(left + (right - left) * (at % 3 + .5) / 3, top + (bottom - top) * (Math.floor(at / 3) + .5) / 3, level));
      const votes = nine.map(one => nine.filter(other => alike(one, other)).length);
      hour = nine[votes.indexOf(Math.max(...votes))]!;
      this.#hours.set(level, hour);
    }
    return hour;
  }
  #tile(column: number, row: number, level: number): number {
    const key = ((level + 128) * 65536 + (row & 65535)) * 65536 + (column & 65535);
    let colour = this.#tiles.get(key);
    if (colour === undefined) { colour = this.#colour((column + .5) * SIZE, (row + .5) * SIZE, level); this.#tiles.set(key, colour); }
    return colour;
  }
  /** Does a block of 4 x 4 tiles lie in the light of the hour? Its corners and its middle tell: every lamp is larger than that. */
  #plain(column: number, row: number, level: number): boolean {
    const key = ((level + 128) * 65536 + (row & 65535)) * 65536 + (column & 65535);
    let plain = this.#blocks.get(key);
    if (plain === undefined) {
      const hour = this.#hour(level);
      plain = [[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]].every(([x, y]) => alike(this.#tile(column * 4 + x!, row * 4 + y!, level), hour));
      this.#blocks.set(key, plain);
    }
    return plain;
  }
  /** The Canvas painter: a piece is drawn in the light of the hour, and what lamps add is laid over it in one go. */
  #stand(part: WoodPart, level: number, cut: Cut): void {
    const { context } = this.view, { sheet, whole = part } = part;
    cut(part, sheet.hour(context, this.#hour(level), this.#turn), part.left, part.top, part.width, part.height);
    // A crown that opens is drawn in several cuts, one after another. The light is made once for all of them.
    if (last === null || last.part !== whole) last = { part: whole, lit: this.#lamps(whole, level) };
    if (last.lit === null) return;
    const { image, left: x, top: y } = last.lit, left = Math.max(part.left, x), top = Math.max(part.top, y), width = Math.min(part.right, last.lit.right) - left, height = Math.min(part.bottom, last.lit.bottom) - top;
    if (width <= 0 || height <= 0) return;
    const { globalCompositeOperation } = context;
    context.globalCompositeOperation = 'lighter';
    cut(part, image, left, top, width, height, { image, x: left - x, y: top - y, width, height });
    context.globalCompositeOperation = globalCompositeOperation;
  }
  /** What lamps add to a piece, as far as their light reaches. */
  #lamps({ sheet, sourceX, sourceY, left, top, width, height }: WoodPart, level: number): LampLight | null {
    const hour = this.#hour(level), x0 = left / SIZE, y0 = top / SIZE, x1 = x0 + width / SIZE, y1 = y0 + height / SIZE;
    // The blocks beside the piece count as well: light runs smoothly from the middle of one tile to the next.
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (let row = y0 - 1 >> 2; row <= y1 >> 2; row += 1) for (let column = x0 - 1 >> 2; column <= x1 >> 2; column += 1) if (!this.#plain(column, row, level)) {
      l = Math.min(l, column * 4 - 1); t = Math.min(t, row * 4 - 1); r = Math.max(r, column * 4 + 5); b = Math.max(b, row * 4 + 5);
    }
    l = Math.max(x0, l); t = Math.max(y0, t); r = Math.min(x1, r); b = Math.min(y1, b);
    if (l >= r || t >= b) return null;
    const columns = r - l, rows = b - t, colours = new Uint8ClampedArray((columns + 2) * (rows + 2) * 4);
    let at = 0, bright = false;
    for (let row = t - 1; row <= b; row += 1) for (let column = l - 1; column <= r; column += 1) {
      const colour = this.#tile(column, row, level);
      colours[at] = red(colour) - red(hour); colours[at + 1] = green(colour) - green(hour); colours[at + 2] = blue(colour) - blue(hour); colours[at + 3] = 255;
      bright ||= Math.max(colours[at]!, colours[at + 1]!, colours[at + 2]!) >= NEAR; at += 4;
    }
    if (!bright) return null;
    const own = sheet.for(this.view.context), density = canvasDensity(own);
    const image = lampLight(own, (sourceX + l * SIZE - left) * density, (sourceY + t * SIZE - top) * density, columns, rows, SIZE * density, colours);
    if (image === null) return null;
    if (density > 1) markCanvasDensity(image, density);
    return { image, left: l * SIZE, top: t * SIZE, right: r * SIZE, bottom: b * SIZE };
  }
}

type Box = Pick<WoodPart, 'left' | 'top' | 'right' | 'bottom'>;
const cutPart = (part: WoodPart, left: number, top: number, right: number, bottom: number): WoodPart =>
  ({ sheet: part.sheet, sourceX: part.sourceX + left - part.left, sourceY: part.sourceY + top - part.top, left, top, right, bottom, width: right - left, height: bottom - top, whole: part.whole ?? part });
/** A line of trees, or several one after another. Only the tiles that touch the opening round the player have to go through its mask. */
export function woodCover(row: WoodRow, pen: WoodPen): PaintedCover {
  const { left, top, right, bottom, opaque, shade, level } = row;
  return { left, top, right, bottom, opaque, open: (touches, masked) => {
    let x0 = right, y0 = bottom, x1 = left, y1 = top;
    for (let y = top; y < bottom; y += SIZE) for (let x = left; x < right; x += SIZE) if (touches({ left: x, top: y, right: x + SIZE, bottom: y + SIZE })) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + SIZE); y1 = Math.max(y1, y + SIZE);
    }
    const near: WoodPart[] = [], rest: WoodPart[] = [];
    const add = (to: WoodPart[], part: WoodPart, box: Box): void => {
      const l = Math.max(part.left, box.left), t = Math.max(part.top, box.top), r = Math.min(part.right, box.right), b = Math.min(part.bottom, box.bottom);
      if (l < r && t < b) to.push(cutPart(part, l, t, r, b));
    };
    // The same cuts through every piece, so that pieces over each other stay in their order.
    for (const part of row.parts) {
      add(near, part, { left: x0, top: y0, right: x1, bottom: y1 });
      if (x0 >= x1 || part.right <= x0 || part.left >= x1 || part.bottom <= y0 || part.top >= y1) { rest.push(part); continue; }
      add(rest, part, { left, top, right, bottom: y0 }); add(rest, part, { left, top: y1, right, bottom });
      add(rest, part, { left, top: y0, right: x0, bottom: y1 }); add(rest, part, { left: x1, top: y0, right, bottom: y1 });
    }
    pen.draw({ shade, level, parts: rest }); masked(() => { pen.draw({ shade, level, parts: near }); });
  } };
}

/** What wood-join.ts has to know of a line of trees in the painter order. `rows`: everything of its square, by height, then from back to front. */
export interface QueuedWood { readonly row: WoodRow; readonly rows: readonly WoodRow[]; readonly pen: WoodPen }
export const queued = new WeakMap<WorldDepthItem, QueuedWood>();
/** Shade on a hill comes between the lines of trees. This is all it covers. */
export const laidOnHills = new WeakMap<WorldDepthItem, WoodRow>();

/** Shade on a hill is laid like the ground there (`terrainLaidMapY`): over the ground of its own tile and below everybody on it. One piece of shade is up to
 * sixteen rows deep, so it is cut into what takes the same place in the painter order. That place may be a little later, so that few cuts are enough. */
const SHADE_STEP = 4 * SIZE;
interface LaidShade { readonly terrain: TerrainArray; readonly revision: number; readonly strips: readonly { readonly row: WoodRow; readonly mapY: number }[] }
const laidShades = new WeakMap<WoodRow, LaidShade>();
export function woodShadeStrips(terrain: TerrainArray, row: WoodRow): LaidShade['strips'] {
  const known = laidShades.get(row), revision = terrainElevationCacheRevision(terrain), height = row.level - 1;
  if (known !== undefined && known.terrain === terrain && known.revision === revision) return known.strips;
  const places = new Map<number, WoodPart[]>();
  for (const part of row.parts) {
    /** What the row above ended with, to go on downwards. */
    let above: { left: number; right: number; mapY: number; top: number }[] = [];
    const close = ({ left, right, mapY, top }: typeof above[number], bottom: number): void => { const list = places.get(mapY) ?? []; list.push(cutPart(part, left, top, right, bottom)); places.set(mapY, list); };
    for (let y = part.top; y < part.bottom; y += SIZE) {
      const runs: typeof above = [], tileY = y / SIZE + height;
      for (let x = part.left; x < part.right; x += SIZE) {
        const laid = terrainLaidMapY(terrain, x / SIZE, tileY, height), later = Math.ceil(laid / SHADE_STEP) * SHADE_STEP, mapY = later <= tileY * SIZE ? later : laid, last = runs.at(-1);
        if (last?.mapY === mapY) last.right = x + SIZE; else runs.push({ left: x, right: x + SIZE, mapY, top: y });
      }
      const kept = runs.map(run => above.find(({ left, right, mapY }) => left === run.left && right === run.right && mapY === run.mapY) ?? run);
      for (const run of above) if (!kept.includes(run)) close(run, y);
      above = kept;
    }
    for (const run of above) close(run, part.bottom);
  }
  const strips = [...places].sort(([one], [other]) => one - other).map(([mapY, parts]) => ({ mapY, row: { ...row, tie: `${row.tie}:${mapY}`, parts,
    left: Math.min(...parts.map(part => part.left)), top: Math.min(...parts.map(part => part.top)), right: Math.max(...parts.map(part => part.right)), bottom: Math.max(...parts.map(part => part.bottom)) } }));
  laidShades.set(row, { terrain, revision, strips });
  return strips;
}

/** Puts the forest in view into the painter order. Squares whose picture is still on its way stay empty. */
export function enqueueWoodPictures(target: WorldDepthItem[], terrain: TerrainArray, view: WoodView): number {
  if (terrain.woodPictures === undefined || terrain.woodPictures.size === 0 || terrainVisualProjectionRowsPerLevel(terrain) !== 1 || terrainBaseDatum(terrain) !== 0) return 0;
  const { visible: { left, top, right, bottom }, circle } = view, pen = new WoodPen(view), square = TERRAIN_PICTURE_SQUARE * SIZE;
  const startX = Math.floor(left / square), endX = Math.floor(right / square), startY = Math.floor(top / square), endY = Math.floor(bottom / square), before = target.length;
  // One square further than the view, so that the pictures are here before the player is.
  for (let squareY = startY - 1; squareY <= endY + 1; squareY += 1) for (let squareX = startX - 1; squareX <= endX + 1; squareX += 1) {
    const rows = rowsAt(terrain, squareX, squareY);
    if (rows === null || squareX < startX || squareX > endX || squareY < startY || squareY > endY) continue;
    for (const row of rows) {
      if (row.right <= left || row.left >= right || row.bottom <= top || row.top >= bottom) continue;
      if (circle !== undefined && outsideWorldCircle(circle, row.left, row.top, row.right, row.bottom)) continue;
      const draw = (): void => { pen.draw(row); }, height = row.level - 1;
      const cover = woodCover(row, pen);
      // Shade lies over all ground of its height. The lowest ground is not in this order, so its shade comes first of all, and rain keeps falling before the trees.
      if (row.shade && height === 0) target.push({ footY: top, depthOffset: terrainProjectedSortOffset(height + 1.5, true), elevationLayer: height, depthPhase: 'surface', tie: row.tie, draw });
      else if (row.shade) for (const { row: strip, mapY } of woodShadeStrips(terrain, row)) {
        if (strip.right <= left || strip.left >= right || strip.bottom <= top || strip.top >= bottom) continue;
        const item: WorldDepthItem = { footY: (squareY + 1) * square, mapY, depthOffset: terrainProjectedSortOffset(height + 1.5, true), elevationLayer: height, depthPhase: 'surface', tie: strip.tie, draw: () => { pen.draw(strip); } };
        laidOnHills.set(item, strip); target.push(item);
      }
      else {
        const item: WorldDepthItem = { footY: row.footY, depthOffset: terrainProjectedSortOffset(row.level, true), elevationLayer: row.level, depthPhase: 'entity', tie: row.tie, cover: () => cover, place: { x: (row.left + row.right) / 2, projection: 0 }, draw };
        queued.set(item, { row, rows, pen }); target.push(item);
      }
    }
  }
  return target.length - before;
}
