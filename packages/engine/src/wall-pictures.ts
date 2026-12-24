import { TILE_SIZE_PIXELS } from '@orchard/sim';
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import { glowIndex, groundPicturesVersion, pictureImages, terrainPictureKey } from './ground-pictures.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainBaseDatum, terrainBiomeAt, terrainVisualProjectionRowsPerLevel } from './terrain-sampling.js';
import type { WorldDepthItem } from './renderer.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { denseCanvas, worldDetailScale } from './world-detail.js';

/**
 * Painted cliffs (wiki: Roadmap/Cliffs). A square of 16 x 16 screen tiles may carry a finished picture of every wall, rim, stair and stone in it. While
 * that picture is here, raised-terrain-depth.ts draws it in place of the cliff tiles, in the same painter order. Without one the square shows its tiles.
 */
const WALL_PAINTER = 'wall';
export const isWallPicture = ({ painter }: Pick<TerrainPicture, 'painter'>): boolean => painter === WALL_PAINTER;

/** What a strip is, from below to above within one row: ground at the foot of a wall, the rim of the high ground, rock, falling water, steps, and what stands on the edge. */
type WallLayer = 'foot' | 'cap' | 'face' | 'fall' | 'stair' | 'stand';
const ORDER: Readonly<Record<WallLayer, number>> = { foot: 0, cap: 1, face: 2, fall: 3, stair: 4, stand: 5 };
const isWallLayer = (layer: string): layer is WallLayer => Object.hasOwn(ORDER, layer);

/** A part of the picture that takes one place in the painter order. Pixels are native ones of the world. */
export interface WallStrip {
  readonly layer: WallLayer;
  /** The wall between this height and the one below it. */
  readonly level: number;
  readonly image: number;
  /** Moments of moving water, side by side in the picture. */
  readonly frames: number;
  readonly sourceX: number; readonly sourceY: number;
  /** Place on the screen grid: ground on level l lies l rows further north than on the map. */
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
  /** The height whose people it can cover, and its place among them. */
  readonly elevationLayer: number;
  readonly depthPhase: NonNullable<WorldDepthItem['depthPhase']>;
  readonly footY: number;
  /** Breaks ties within one row: a whole number is a height, a part of one a layer over it. */
  readonly order: number;
  /** The top step lies on the rim of the high ground and has its light. */
  readonly onRim?: true;
}

/** Steps take their light in parts of a tile, or it would show as columns on them. */
const STEP_PARTS = 4;
const tileKey = (level: number, x: number, y: number): number => (level + 128) * 256 + y * TERRAIN_PICTURE_SQUARE + x;
interface Tile { readonly piece: TerrainPicturePiece; readonly layer: WallLayer; readonly x: number; readonly y: number; readonly underStair: boolean }

/** The painter order of a picture's pieces. Exported for tests. */
export function wallStrips(picture: Pick<TerrainPicture, 'squareX' | 'squareY' | 'density' | 'pieces'>): readonly WallStrip[] {
  const left = picture.squareX * TERRAIN_PICTURE_SQUARE, top = picture.squareY * TERRAIN_PICTURE_SQUARE, size = TILE_SIZE_PIXELS;
  // Steps lie on the ground below them and nobody is ever behind them. Rock and rim in the same tile go below the steps, or they would cover them.
  const stairs = new Set<number>(), rims = new Set<number>();
  for (const { layer, level, x, y, w, h } of picture.pieces) {
    const tiles = layer === 'stair' ? stairs : layer === 'cap' ? rims : undefined;
    if (tiles !== undefined) for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) tiles.add(tileKey(level, i, j));
  }
  // Water falls over everything in its tile: over the rim of the high ground at the top, over the rock below it.
  const over = new Map<number, { level: number; rim: boolean; rank: number }>();
  for (const { layer, level, x, y, w, h } of picture.pieces) {
    if (layer !== 'cap' && layer !== 'face' && layer !== 'foot') continue;
    // At one height the rim lies over the ground at the foot, and the rock of the next wall stands on it.
    const rim = layer === 'cap', own = rim ? level : level - 1, rank = own * 3 + (layer === 'foot' ? 0 : rim ? 1 : 2);
    for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) {
      const at = tileKey(0, i, j), before = over.get(at);
      if (before === undefined || rank > before.rank) over.set(at, { level: own, rim, rank });
    }
  }
  const strips: WallStrip[] = [];
  const add = ({ piece, layer, x, y, underStair }: Tile, w: number, h: number): void => {
    const { level } = piece, water = layer === 'fall' ? over.get(tileKey(0, x, y)) : undefined, onRim = water?.rim === true && water.level >= level, high = (layer === 'cap' && !underStair) || layer === 'stand', bottom = (top + y + h) * size;
    const elevationLayer = high ? level : Math.max(level - 1, water?.level ?? level - 1);
    strips.push({ layer, level, image: piece.image ?? 0, frames: piece.frames ?? 1, sourceX: (piece.sheetX + x - piece.x) * size, sourceY: (piece.sheetY + y - piece.y) * size,
      left: (left + x) * size, top: (top + y) * size, width: w * size, height: h * size,
      elevationLayer,
      depthPhase: layer === 'stand' ? 'entity' : (layer === 'face' && !underStair) || (layer === 'fall' && !onRim) ? 'boundary' : 'surface',
      footY: layer === 'stand' && piece.foot !== undefined ? top * size + piece.foot * size / picture.density : bottom,
      // The rim of a hill lies below the foot of the next wall on it.
      order: high || onRim ? elevationLayer + (onRim ? .5 : 0) : elevationLayer + 1 + (layer === 'face' && !underStair ? 0 : (1 + ORDER[layer]) / 16),
      ...(layer === 'stair' && rims.has(tileKey(level, Math.floor(x), y)) ? { onRim: true as const } : {}) });
  };
  for (const piece of picture.pieces) {
    const { layer, x, y, w, h, level } = piece;
    if (!isWallLayer(layer)) continue;
    if (layer === 'stand') { add({ piece, layer, x, y, underStair: false }, w, h); continue; }
    for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w;) {
      const underStair = layer !== 'stair' && layer !== 'fall' && stairs.has(tileKey(level, i, j));
      let end = i + 1;
      if (layer === 'stair' && !rims.has(tileKey(level, i, j))) { for (let part = 0; part < STEP_PARTS; part += 1) add({ piece, layer, x: i + part / STEP_PARTS, y: j, underStair }, 1 / STEP_PARTS, 1); i = end; continue; }
      // Rock and falling water take one light for each tile; everything else lies flat and may be one long strip.
      if (layer !== 'face' && layer !== 'fall') while (end < x + w && (layer === 'stair' ? rims.has(tileKey(level, end, j)) : stairs.has(tileKey(level, end, j)) === underStair)) end += 1;
      add({ piece, layer, x: i, y: j, underStair }, end - i, 1);
      i = end;
    }
  }
  return strips;
}

export class PaintedWallSquare {
  readonly strips: readonly WallStrip[];
  readonly #caps = new Set<number>();
  readonly #falls = new Set<number>();
  readonly #sheets: readonly HTMLCanvasElement[];
  readonly #native: HTMLCanvasElement[] = [];
  constructor(readonly picture: TerrainPicture, images: readonly CanvasImageSource[], private readonly createCanvas: () => HTMLCanvasElement) {
    this.strips = wallStrips(picture);
    for (const { layer, level, x, y, w, h } of picture.pieces) {
      if (layer === 'cap') for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) this.#caps.add(tileKey(level, i, j));
      if (layer === 'fall') for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) this.#falls.add(tileKey(0, i, j));
    }
    this.#sheets = images.map((image, at) => this.#copy(image, picture.images[at]!.width, picture.images[at]!.height, 1));
    for (const sheet of this.#sheets) denseCanvas(sheet, this.#density);
  }
  get #density(): number { return this.picture.density / TILE_SIZE_PIXELS; }
  #copy(image: CanvasImageSource, width: number, height: number, part: number): HTMLCanvasElement {
    const canvas = this.createCanvas(); canvas.width = width * part; canvas.height = height * part;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('wall_picture_surface_unavailable');
    context.imageSmoothingEnabled = part !== 1; context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // It never changes again: one upload to the graphics card is enough for all its pieces.
    markCanvasRevision(canvas);
    return canvas;
  }
  /** The picture holds the high ground of this tile of the square, with its rim: the game leaves out its own. */
  hasCap(level: number, x: number, y: number): boolean { return this.#caps.has(tileKey(level, x, y)); }
  hasFall(x: number, y: number): boolean { return this.#falls.has(tileKey(0, x, y)); }
  /** The same picture with nothing but the fire in it; null when none burns there. */
  glow(context: CanvasRenderingContext2D, image: number): HTMLCanvasElement | null {
    const at = glowIndex(this.picture, image);
    return at < 0 ? null : this.sheet(context, at);
  }
  /** The picture for a world pass: as painted, or averaged for one that shows a single pixel for each native one. */
  sheet(context: CanvasRenderingContext2D, image: number): HTMLCanvasElement {
    if (this.#density === 1 || worldDetailScale(context) > 1) return this.#sheets[image]!;
    const { width, height } = this.picture.images[image]!;
    return this.#native[image] ??= this.#copy(this.#sheets[image]!, width, height, 1 / this.#density);
  }
}

interface Ready { readonly version: number; readonly square: PaintedWallSquare }
/** Pictures live as long as the chunk that names them, so a moving window does not build them again. */
const ready = new WeakMap<TerrainPicture, Ready>();

/** Heights must be drawn one row a level, as the painter draws them. */
export const wallPicturesFit = (terrain: TerrainArray): boolean => terrain.wallPictures !== undefined && terrain.wallPictures.size > 0
  && terrainVisualProjectionRowsPerLevel(terrain) === 1 && terrainBaseDatum(terrain) === 0;

/** Null while there is no picture, or while it is on its way: the square then shows its tiles. */
export function wallPictureAt(terrain: Pick<TerrainArray, 'wallPictures'>, squareX: number, squareY: number,
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')): PaintedWallSquare | null {
  const picture = terrain.wallPictures?.get(terrainPictureKey(squareX, squareY));
  if (picture === undefined) return null;
  const known = ready.get(picture), version = groundPicturesVersion();
  if (known !== undefined && known.version === version) return known.square;
  const images = pictureImages(picture);
  if (images === null || images === 'pending') return null;
  const square = new PaintedWallSquare(picture, images, createCanvas);
  ready.set(picture, { version, square });
  return square;
}

/** Falls that stand on the map as an object, made for the old walls. */
const PLACED_FALLS: ReadonlySet<string> = new Set(['prop_cf_cliff_waterfall', 'prop_cf_willow_waterfall']);
/** Rows between the foot of such an object and the water of the wall it stands on. */
const FALL_REACH = 4;
/** One-tile pieces of the old look of Cinderwake: its ash, lava, cliffs, coast and the foam round it. Roads, bridges, plants and rocks are not among them. */
const LAND_STAMPS: ReadonlySet<string> = new Set(['tile_cf_cinder_geology', 'tile_cf_cinder_escarpment', 'tile_cf_volcano_design_sheet', 'tile_cf_cinder_flow_shelf', 'prop_cf_cinder_flow_lavafall', 'prop_cf_cinder_lavafall_flow']);
/** What of them lies on water and belongs to the land: the rock, and lava that hisses where it falls into the sea. The others are the sea and its foam. */
const ROCK_STAMP = 'tile_cf_cinder_escarpment', FIRE_STAMP = 'tile_cf_cinder_geology', HISS = [131, 140] as const;
/** Such a piece is left out while painted ground or a painted wall shows in its place, and comes back with the tiles. */
export function underPaintedLand(terrain: TerrainArray, assetName: string, tileX: number, tileY: number, frame = 0): boolean {
  if (!LAND_STAMPS.has(assetName) || (terrain.groundPictures === undefined && terrain.wallPictures === undefined)) return false;
  const landOwn = !assetName.startsWith('tile_') || assetName === ROCK_STAMP || (assetName === FIRE_STAMP && frame >= HISS[0] && frame <= HISS[1]);
  if (!landOwn && terrainBiomeAt(terrain, tileX, tileY) === 'water') return false;
  const squareX = Math.floor(tileX / TERRAIN_PICTURE_SQUARE), squareY = Math.floor(tileY / TERRAIN_PICTURE_SQUARE);
  return picturesShown(terrain.groundPictures?.get(terrainPictureKey(squareX, squareY))) || picturesShown(terrain.wallPictures?.get(terrainPictureKey(squareX, squareY)));
}
/** Pictures that were all here once stay here as long as the switch is on. */
const seen = new WeakMap<TerrainPicture, number>();
function picturesShown(picture: TerrainPicture | undefined): boolean {
  if (picture === undefined) return false;
  if (seen.get(picture) === groundPicturesVersion()) return true;
  const images = pictureImages(picture);
  if (images === null || images === 'pending') return false;
  seen.set(picture, groundPicturesVersion());
  return true;
}

/** An old fall is left out while a painted one shows in its place, and comes back with the tiles. */
export function underPaintedFall(terrain: Pick<TerrainArray, 'wallPictures'>, assetName: string, tileX: number, tileY: number): boolean {
  if (!PLACED_FALLS.has(assetName) || terrain.wallPictures === undefined) return false;
  const size = TERRAIN_PICTURE_SQUARE, squareX = Math.floor(tileX / size);
  for (let y = tileY - FALL_REACH; y <= tileY + FALL_REACH; y += 1) {
    const squareY = Math.floor(y / size);
    if (wallPictureAt(terrain, squareX, squareY)?.hasFall(tileX - squareX * size, y - squareY * size)) return true;
  }
  return false;
}
