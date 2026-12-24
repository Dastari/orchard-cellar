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
import { terrainBaseDatum, terrainProjectedSortOffset, terrainVisualProjectionRowsPerLevel } from './terrain-sampling.js';
import { markCanvasRevision, webglWorldBackend } from './webgl/hooks.js';
import { canvasDensity, markCanvasDensity, worldDetailScale } from './world-detail.js';

/**
 * Painted forest (wiki: Roadmap/Biomes and Terrain Sets). A square of 16 x 16 screen tiles may carry a finished picture of the dense forest in it. All
 * trees with their foot on one line are one item of the painter order, so people walk before and behind them, and what covers the player opens like
 * any other crown (player-cover.ts). The marked ground blocks; the picture only covers.
 */
const WOOD_PAINTER = 'wood', SHADE = 'foot', TREES = 'stand', SIZE = TILE_SIZE_PIXELS;
/** A terrain with finished pictures of dense forest, by square of the screen grid like the cliffs. */
export type WoodTerrain = TerrainArray & { readonly woodPictures?: ReadonlyMap<string, TerrainPicture> };
export const isWoodPicture = ({ painter }: Pick<TerrainPicture, 'painter'>): boolean => painter === WOOD_PAINTER;

/** A colour as one number. */
const WHITE = 0xffffff, red = (colour: number): number => colour >> 16, green = (colour: number): number => colour >> 8 & 255, blue = (colour: number): number => colour & 255;
/** Closer than this nobody can tell two lights apart. */
const NEAR = 5;
const apart = (a: number, b: number): number => a === b ? 0 : Math.max(Math.abs(red(a) - red(b)), Math.abs(green(a) - green(b)), Math.abs(blue(a) - blue(b)));
const alike = (a: number, b: number): boolean => apart(a, b) < NEAR;
/** The light of one lamp turns this much in colour between near and far, and one copy serves all of it. */
const HUE = 64;

interface LitCopy { readonly image: CanvasImageSource; readonly colour: number; readonly density: number }
/** One finished picture. Many squares share one, such as the closed roof of a forest. */
class WoodSheet {
  #native: HTMLCanvasElement | null = null;
  #opaque: Uint8Array | null | undefined;
  #hour: LitCopy | null = null;
  readonly #lamps: LitCopy[] = [];
  readonly width: number; readonly height: number;
  /** `density`: picture pixels in one native pixel. */
  constructor(readonly image: CanvasImageSource, width: number, height: number, private readonly density: number) {
    this.width = width / density; this.height = height / density;
    if (density > 1) markCanvasDensity(image, density);
  }
  /** Averaged to one pixel for each native one. */
  #average(read: boolean): CanvasRenderingContext2D | null {
    const canvas = document.createElement('canvas'); canvas.width = this.width; canvas.height = this.height;
    const context = canvas.getContext('2d', { willReadFrequently: read });
    if (context !== null) { context.imageSmoothingEnabled = true; context.drawImage(this.image, 0, 0, this.width, this.height); }
    return context;
  }
  for(context: CanvasRenderingContext2D): CanvasImageSource {
    if (this.density === 1 || worldDetailScale(context) > 1) return this.image;
    if (this.#native === null) { this.#native = this.#average(false)?.canvas ?? null; if (this.#native !== null) markCanvasRevision(this.#native); }
    return this.#native ?? this.image;
  }
  /** For the Canvas painter: the whole picture in the light of the hour. It is made again when that light has changed visibly; until its turn comes it keeps the one before. */
  hour(context: CanvasRenderingContext2D, colour: number, turn: () => boolean): CanvasImageSource {
    const own = this.for(context), density = canvasDensity(own);
    if (alike(colour, WHITE)) { this.#hour = null; return own; }
    if (this.#hour === null || this.#hour.density !== density || (!alike(this.#hour.colour, colour) && turn())) {
      if (this.#hour !== null && 'close' in this.#hour.image) this.#hour.image.close();
      this.#hour = this.#lit(own, density, colour);
    }
    return this.#hour?.image ?? own;
  }
  /** For the Canvas painter: the whole picture in the colour of a lamp, to be laid over the one of the hour as light. The nearest colour serves until a new one has its turn. */
  lamp(context: CanvasRenderingContext2D, colour: number, weak: boolean, turn: () => boolean): CanvasImageSource {
    const own = this.for(context), density = canvasDensity(own);
    let best: LitCopy | undefined;
    for (const one of this.#lamps) if (one.density === density && (best === undefined || apart(one.colour, colour) < apart(best.colour, colour))) best = one;
    // Weak light has no sure colour. It takes the copy that is there.
    if (best !== undefined && (weak || apart(best.colour, colour) <= HUE || !turn())) return best.image;
    const lit = this.#lit(own, density, colour);
    if (lit === null) return own;
    // Lamps have few colours, and a picture rarely sees more than one.
    this.#lamps.push(lit); if (this.#lamps.length > 3) this.#lamps.shift();
    return lit.image;
  }
  #lit(own: CanvasImageSource, density: number, colour: number): LitCopy | null {
    const width = this.width * density, height = this.height * density;
    // A finished bitmap is drawn many times faster than a canvas, of which the browser takes a new snapshot for every piece.
    const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(width, height);
    if (!('transferToImageBitmap' in canvas)) { canvas.width = width; canvas.height = height; }
    const pen = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (pen === null) return null;
    pen.imageSmoothingEnabled = false;
    // On black, so that a see-through shadow stays dark; the last step takes away what the picture leaves open.
    pen.globalCompositeOperation = 'source-over'; pen.fillStyle = '#000'; pen.fillRect(0, 0, width, height); pen.drawImage(own, 0, 0, width, height);
    pen.globalCompositeOperation = 'multiply'; pen.fillStyle = `rgb(${red(colour)},${green(colour)},${blue(colour)})`; pen.fillRect(0, 0, width, height);
    pen.globalCompositeOperation = 'destination-in'; pen.drawImage(own, 0, 0, width, height);
    const image = 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : canvas;
    if (density > 1) markCanvasDensity(image, density);
    return { image, colour, density };
  }
  /** Read once, and only for pictures that hang over the player. */
  opaque(x: number, y: number): boolean {
    if (this.#opaque === undefined) {
      const data = this.#average(true)?.getImageData(0, 0, this.width, this.height).data;
      this.#opaque = data === undefined ? null : Uint8Array.from({ length: data.length / 4 }, (_, at) => data[at * 4 + 3]! >> 7);
    }
    return this.#opaque === null || this.#opaque[y * this.width + x] === 1;
  }
}

interface WoodPart { readonly sheet: WoodSheet; readonly sourceX: number; readonly sourceY: number; readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly right: number; readonly bottom: number }
/** What one item of the painter order draws: trees with one foot, or the shade that lies on one height. */
interface WoodRow {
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
  });
}

/** The same picture in many squares is one sheet: one texture, read once. */
const sheets = new Map<string, WeakRef<WoodSheet>>();
function sheetOf({ hash, width, height }: TerrainPicture['images'][number], image: CanvasImageSource, density: number): WoodSheet {
  const known = sheets.get(hash)?.deref();
  if (known !== undefined) return known;
  for (const [name, sheet] of sheets) if (sheet.deref() === undefined) sheets.delete(name);
  const sheet = new WoodSheet(image, width, height, density);
  sheets.set(hash, new WeakRef(sheet));
  return sheet;
}

interface Ready { readonly version: number; readonly rows: readonly WoodRow[] }
/** Rows live as long as the chunk that names the picture, so a moving window does not build them again. */
const ready = new WeakMap<TerrainPicture, Ready>();
function rowsAt(terrain: Pick<WoodTerrain, 'woodPictures'>, squareX: number, squareY: number): readonly WoodRow[] | null {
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
type Cut = (part: WoodPart, image: CanvasImageSource, x: number, y: number, width: number, height: number, source?: AssetFrameSource) => void;
/**
 * Trees take the light of the ground they are drawn over, and not one colour from their foot as a single tree does. A line of trees may be sixteen tiles
 * long and its crowns hang ten tiles north of their feet: one colour would light a scrap of a far crown as brightly as the lamp below it.
 */
class WoodPen {
  readonly #tiles = new Map<number, number>();
  readonly #blocks = new Map<number, boolean>();
  readonly #hours = new Map<number, number>();
  #turns = 2;
  constructor(private readonly view: WoodView) {}

  draw({ shade, level, parts }: WoodRow, wanted: (part: WoodPart) => boolean = () => true): void {
    const { context, cameraX, cameraY, scale, visible, light } = this.view, height = shade ? level - 1 : level;
    const cut: Cut = ({ left, top, sourceX, sourceY }, image, x, y, w, h, source) => {
      const from = source ?? { image, x: sourceX + x - left, y: sourceY + y - top, width: w, height: h };
      const place = snapRectForContext(context, { x: (x - cameraX) * scale, y: (y - cameraY) * scale, width: w * scale, height: h * scale });
      context.drawImage(from.image, from.x, from.y, from.width, from.height, place.x, place.y, place.width, place.height);
    };
    const seen = parts.filter(part => part.left < visible.right && part.right > visible.left && part.top < visible.bottom && part.bottom > visible.top && wanted(part));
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
  /** The Canvas painter: a piece is drawn in the light of the hour, and what a lamp adds is laid over it tile by tile. */
  #stand(part: WoodPart, level: number, cut: Cut): void {
    const { context } = this.view, { sheet } = part, hour = this.#hour(level), image = sheet.hour(context, hour, this.#turn);
    const x0 = part.left / SIZE, y0 = part.top / SIZE, x1 = x0 + part.width / SIZE, y1 = y0 + part.height / SIZE;
    let plain = true;
    for (let row = y0 >> 2; plain && row <= y1 - 1 >> 2; row += 1) for (let column = x0 >> 2; plain && column <= x1 - 1 >> 2; column += 1) plain = this.#plain(column, row, level);
    cut(part, image, part.left, part.top, part.width, part.height);
    if (plain) return;
    const { globalAlpha, globalCompositeOperation } = context;
    context.globalCompositeOperation = 'lighter';
    for (let row = y0; row < y1; row += 1) for (let column = x0; column < x1; column += 1) {
      const colour = this.#tile(column, row, level), r = red(colour) - red(hour), g = green(colour) - green(hour), b = blue(colour) - blue(hour), most = Math.max(r, g, b);
      if (most < NEAR) continue;
      context.globalAlpha = globalAlpha * most / 255;
      cut(part, sheet.lamp(context, share(r, most) << 16 | share(g, most) << 8 | share(b, most), most < WEAK, this.#turn), column * SIZE, row * SIZE, SIZE, SIZE);
    }
    context.globalAlpha = globalAlpha; context.globalCompositeOperation = globalCompositeOperation;
  }
}
/** The colour of a lamp without its strength. */
const share = (channel: number, most: number): number => Math.round(Math.max(0, channel) / most * 255), WEAK = 48;

/** Puts the forest in view into the painter order. Squares whose picture is still on its way stay empty. */
export function enqueueWoodPictures(target: WorldDepthItem[], terrain: WoodTerrain, view: WoodView): number {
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
      // The trees of one line do not overlap, and only those round the player need to go through the mask.
      const cover: PaintedCover = { left: row.left, top: row.top, right: row.right, bottom: row.bottom, opaque: row.opaque,
        open: (touches, masked) => { pen.draw(row, part => !touches(part)); masked(() => { pen.draw(row, touches); }); } };
      // Shade lies over all ground of its height. The lowest ground is not in this order, so its shade comes first of all, and rain keeps falling before the trees.
      if (row.shade) target.push({ footY: height === 0 ? top : (squareY + 1) * square, depthOffset: terrainProjectedSortOffset(height + 1.5, true), elevationLayer: height, depthPhase: 'surface', tie: row.tie, draw });
      else target.push({ footY: row.footY, depthOffset: terrainProjectedSortOffset(row.level, true), elevationLayer: row.level, depthPhase: 'entity', tie: row.tie, cover: () => cover, place: { x: (row.left + row.right) / 2, projection: 0 }, draw });
    }
  }
  return target.length - before;
}
