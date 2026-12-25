import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import type { TerrainArray } from './terrain-array.js';
import { terrainBiomeAt } from './terrain-sampling.js';
import { TILE_SIZE_PIXELS } from '@orchard/sim';
import { markCanvasRevision } from './webgl/hooks.js';
import { denseCanvas } from './world-detail.js';

/**
 * Painted ground (wiki: Roadmap/Cliffs). A map square of 16 x 16 tiles may carry a finished picture of its ground, with banks and seams. The ground
 * cache bakes it into its chunk in place of the ground tiles: water below, then the picture, then paths, fields and paving as before. Raised ground
 * lifts the same baked tiles. Without a picture, or while it is on its way, the square shows its tiles.
 */
export type PictureSquare = Pick<TerrainPicture, 'squareX' | 'squareY'>;
export interface GroundPictureStore {
  /** The picture with this name; asking for it starts loading it. Null when it cannot be had: the square then keeps its tiles. `square` tells where on the map it lies. */
  image(hash: string, square?: PictureSquare): CanvasImageSource | 'pending' | null;
}
/** Painters whose picture shows the whole ground of a square. */
const GROUND_PAINTERS: ReadonlySet<string> = new Set(['ground', 'land']);

let store: GroundPictureStore | null = null, version = 0;
/** Null is the switch back to tiles: every picture of the map is ignored. */
export function setGroundPictures(next: GroundPictureStore | null): void { if (next !== store) { store = next; version += 1; } }
export function groundPicturesOn(): boolean { return store !== null; }
/** Goes up when pictures are switched on or off: baked ground is then out of date. */
export function groundPicturesVersion(): number { return version; }
let arrived = 0;
/** The store calls this for every picture that has come or has failed. */
export function groundPictureArrived(): void { arrived += 1; }
export function groundPictureArrivals(): number { return arrived; }

/** Images of pictures that were painted on this machine and are nowhere to be loaded from: a map that somebody is working on. */
const brought = new WeakMap<object, readonly CanvasImageSource[]>();
/** Pixels as an image, with the colours exactly as painted, whatever the screen's profile. Works in a worker. */
export const paintedImage = (width: number, height: number, data: Uint8ClampedArray): Promise<ImageBitmap> => createImageBitmap(new ImageData(new Uint8ClampedArray(data), width, height), { colorSpaceConversion: 'none' });
export function bringPictureImages(picture: Pick<TerrainPicture, 'images'>, images: readonly CanvasImageSource[]): void { brought.set(picture, images); }

export const terrainPictureKey = (squareX: number, squareY: number): string => `${squareX},${squareY}`;
export const isGroundPicture = ({ painter }: Pick<TerrainPicture, 'painter'>): boolean => GROUND_PAINTERS.has(painter);

/** Painted sea (wiki: Roadmap/Oceans): it covers the open water of a square, over whatever ground the square has. */
export const isSeaPicture = ({ painter }: Pick<TerrainPicture, 'painter'>): boolean => painter === 'sea';
let sea = true;
/** False is the switch back to the old water: the sea pictures of the map are ignored, and nothing moves over them. */
export function setSeaPictures(on: boolean): void { if (on !== sea) { sea = on; version += 1; } }
/** The open sea far from land. The painter of the sea has this colour too; a test in Studio holds the two together. */
export const DEEP_SEA_COLOR = '#144c7d';
export const seaPicturesOn = (): boolean => sea && store !== null;
export const seaPictureRecord = (terrain: Pick<TerrainArray, 'seaPictures'>, squareX: number, squareY: number): TerrainPicture | null => {
  const picture = sea ? terrain.seaPictures?.get(terrainPictureKey(squareX, squareY)) : undefined;
  return picture !== undefined && (store !== null || brought.has(picture)) ? picture : null;
};
export const seaPaintedAt = (terrain: Pick<TerrainArray, 'seaPictures'>, tileX: number, tileY: number): boolean =>
  seaPictureRecord(terrain, Math.floor(tileX / TERRAIN_PICTURE_SQUARE), Math.floor(tileY / TERRAIN_PICTURE_SQUARE)) !== null;
/** `pending`: the picture is still on its way, and the square shows its old water. */
export function seaPictureAt(terrain: Pick<TerrainArray, 'seaPictures'>, squareX: number, squareY: number): PaintedGroundSquare | 'pending' | null {
  const picture = seaPictureRecord(terrain, squareX, squareY);
  if (picture === null) return null;
  const images = pictureImages(picture);
  return images === null || images === 'pending' ? images : new PaintedGroundSquare(picture, images, 'sea');
}

/** The images of a picture once all of them are here; null when one cannot be had or pictures are off. */
export function pictureImages(picture: Pick<TerrainPicture, 'images'> & Partial<PictureSquare>): readonly CanvasImageSource[] | 'pending' | null {
  const here = brought.get(picture);
  if (here !== undefined) return here;
  if (store === null) return null;
  // Every picture is asked for at once, so that the second does not wait for the first.
  const { squareX, squareY } = picture, square = squareX === undefined || squareY === undefined ? undefined : { squareX, squareY };
  const images = picture.images.map(({ hash }) => store!.image(hash, square));
  if (images.includes(null)) return null;
  return images.includes('pending') ? 'pending' : images as CanvasImageSource[];
}

/** `pending`: the square has a picture that is still on its way. */
export function groundPictureAt(terrain: Pick<TerrainArray, 'groundPictures'>, squareX: number, squareY: number): PaintedGroundSquare | 'pending' | null {
  const picture = terrain.groundPictures?.get(terrainPictureKey(squareX, squareY));
  if (picture === undefined) return null;
  const images = pictureImages(picture);
  return images === null || images === 'pending' ? images : new PaintedGroundSquare(picture, images);
}

export class PaintedGroundSquare {
  readonly #pieces = new Map<number, TerrainPicturePiece[]>();
  constructor(readonly picture: TerrainPicture, readonly images: readonly CanvasImageSource[], only?: string) {
    for (const piece of picture.pieces) if (only === undefined || piece.layer === only) for (let y = piece.y; y < piece.y + piece.h; y += 1) for (let x = piece.x; x < piece.x + piece.w; x += 1) {
      const at = y * TERRAIN_PICTURE_SQUARE + x, here = this.#pieces.get(at);
      if (here === undefined) this.#pieces.set(at, [piece]); else here.push(piece);
    }
  }
  has(x: number, y: number): boolean { return this.#pieces.has(y * TERRAIN_PICTURE_SQUARE + x); }
  /** Water shows through: there is no picture on this tile, or one with gaps. */
  open(x: number, y: number): boolean { return this.#pieces.get(y * TERRAIN_PICTURE_SQUARE + x)?.some(({ solid }) => solid === true) !== true; }
  /** Draws one tile of the square at native place `x, y` of the canvas. `shown` is the number of canvas pixels in a native one. */
  drawTile(context: CanvasRenderingContext2D, x: number, y: number, tileSize: number, shown: number): void {
    const pieces = this.#pieces.get(y * TERRAIN_PICTURE_SQUARE + x);
    if (pieces === undefined) return;
    const { density } = this.picture, smooth = context.imageSmoothingEnabled;
    // Fewer pixels than the picture has: average them, rather than dropping every other one.
    context.imageSmoothingEnabled = density > tileSize * shown;
    for (const piece of pieces) {
      context.drawImage(this.images[piece.image ?? 0]!, (piece.sheetX + x - piece.x) * density, (piece.sheetY + y - piece.y) * density, density, density,
        x * tileSize, y * tileSize, tileSize, tileSize);
    }
    context.imageSmoothingEnabled = smooth;
  }
}

/** Which picture of the list holds the light in picture `image`: fire that the night does not dim. */
export const glowIndex = ({ images }: Pick<TerrainPicture, 'images'>, image = 0): number => images.findIndex(({ glowOf }) => glowOf === image);

interface Glow { readonly version: number; readonly shown: number; readonly canvas: HTMLCanvasElement }
const glows = new WeakMap<TerrainPicture, Glow>();
/** The light of a square's ground, laid out like the square: 16 x 16 native tiles with `shown` canvas pixels in a native one. Null where nothing shines, or not yet. */
export function groundGlowAt(terrain: Pick<TerrainArray, 'groundPictures'>, squareX: number, squareY: number, shown: number, createCanvas: () => HTMLCanvasElement): HTMLCanvasElement | null {
  const picture = terrain.groundPictures?.get(terrainPictureKey(squareX, squareY)), image = picture === undefined ? -1 : glowIndex(picture);
  if (picture === undefined || image < 0) return null;
  const known = glows.get(picture);
  if (known !== undefined && known.version === version && known.shown === shown) return known.canvas;
  const images = pictureImages(picture);
  if (images === null || images === 'pending') return null;
  const { density } = picture, tile = TILE_SIZE_PIXELS * shown, canvas = createCanvas();
  canvas.width = canvas.height = TERRAIN_PICTURE_SQUARE * tile;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.imageSmoothingEnabled = density > tile;
  for (const { x, y, w, h, sheetX, sheetY } of picture.pieces) context.drawImage(images[image]!, sheetX * density, sheetY * density, w * density, h * density, x * tile, y * tile, w * tile, h * tile);
  denseCanvas(canvas, shown);
  markCanvasRevision(canvas);
  glows.set(picture, { version, shown, canvas });
  return canvas;
}

const WATERS: ReadonlySet<string> = new Set(['water', 'freshwater', 'waterfall', 'oasis_water']);
const AROUND = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/** The water under a tile of a painted square: its own, or for a bank with gaps that of the nearest tile. Null on dry land. */
export function waterUnder(terrain: TerrainArray, tileX: number, tileY: number): 'sea' | 'fresh' | null {
  for (const [x, y] of AROUND) {
    const biome = terrainBiomeAt(terrain, tileX + x, tileY + y);
    if (WATERS.has(biome)) return biome === 'water' ? 'sea' : 'fresh';
  }
  return null;
}
