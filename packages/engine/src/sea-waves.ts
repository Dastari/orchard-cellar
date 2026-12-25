import { TERRAIN_PICTURE_SQUARE } from '@orchard/sim/terrain-pictures';
import { seaPictureRecord } from './ground-pictures.js';
import { SEA_FAR, SEA_FOAM, SEA_TURN_MS, seaField, seaHash, seaNoise, type SeaField, type SeaWind } from './sea-field.js';
import type { TerrainArray } from './terrain-array.js';

/**
 * Crests that run over a painted sea with the wind of the day, and still glints where there is none. Nothing is stored: where a crest rises follows from
 * its place and the time. Each kind of crest is drawn once for the wind of the day and then copied, so a full screen of them costs about a hundred small copies.
 */
const SIDE = TERRAIN_PICTURE_SQUARE, TILE = 32, NATIVE = 16, CELL = 2, CELLS = SIDE / CELL, POSES = 10, LIVES = .84;
const DARK = [0x14, 0x4c, 0x7d] as const;
/** The ordinary wind of the game is weak, and the sea should move on a quiet day too. */
export const seaStrength = (wind: number): number => .3 + .7 * Math.max(0, Math.min(1, wind));

export interface Crest {
  /** Place in map tiles. */
  readonly x: number; readonly y: number;
  /** Place in its life, 0..1. */
  readonly life: number;
  /** Kinds of length and of force, each a small number: only a few different pictures are needed. */
  readonly size: number; readonly force: number;
  /** White on top. */
  readonly cap: boolean;
}
const SIZES = 3, FORCES = 5;
const forceOf = (step: number): number => step / (FORCES - 1);
/** Half its length in picture pixels, and how far it runs in a life. */
const lengthOf = (size: number, force: number): number => 12 + size / (SIZES - 1) * 9 + forceOf(force) * 17;
const wayOf = (force: number): number => 9 + forceOf(force) * 30;

/** The crest of one cell of two by two tiles at a time, or null. The next one in the cell rises at another place. */
export function crestAt(field: SeaField, squareX: number, squareY: number, cellX: number, cellY: number, turn: number, strength: number): Crest | null {
  const x = squareX * CELLS + cellX, y = squareY * CELLS + cellY, time = turn + seaHash(x, y, 953), round = Math.floor(time), life = (time - round) / LIVES;
  if (life >= 1) return null;
  const seed = 7 * (round % 4_096), left = (cellX + seaHash(x, y, 951 + seed)) * CELL, top = (cellY + seaHash(x, y, 952 + seed)) * CELL, depth = field.depth(left, top);
  if (depth < 1.7) return null;
  const open = strength * (1 - field.shelter(left, top)) * Math.max(.35, Math.min(1, depth / 5));
  if (seaHash(x, y, 954 + seed) >= .11 + open * .57) return null;
  const force = Math.round(open * (FORCES - 1)), size = Math.floor(seaHash(x, y, 955 + seed) * SIZES);
  // Near land only as long as the water there is wide.
  if (depth < SEA_FAR - .5 && (lengthOf(size, force) + wayOf(force) * .5) / TILE > depth - .5) return null;
  return { x: squareX * SIDE + left, y: squareY * SIDE + top, life, size, force, cap: open > .42 && seaHash(x, y, 956 + seed) < open * .95 - .32 };
}

interface Pose { readonly canvas: HTMLCanvasElement; readonly x: number; readonly y: number; readonly left: number; readonly top: number; readonly width: number; readonly height: number }
type Pixels = { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray };

/** One pose of a crest, in picture pixels round its middle. Exported for tests. */
export function crestPose(angle: number, size: number, force: number, cap: boolean, pose: number): Pixels & { readonly middle: number } {
  const swell = Math.sin((pose + .5) / POSES * Math.PI), n = lengthOf(size, force) * (.5 + .5 * swell), turn = angle + (size - 1) * .09, ca = Math.cos(turn), sa = Math.sin(turn);
  const high = (2.6 + forceOf(force) * 7) * (.45 + .55 * swell), tone = .13 + forceOf(force) * .1, bow = n * .26, middle = Math.ceil(n * 1.1 + 10), width = middle * 2 + 1, data = new Uint8ClampedArray(width * width * 4);
  const [bright, thin] = SEA_FOAM[0]!;
  const put = (i: number, j: number, [r, g, b]: readonly [number, number, number], strength: number): void => {
    const at = ((j + middle) * width + i + middle) * 4, under = data[at + 3]! / 255, all = strength + under * (1 - strength);
    [r, g, b].forEach((value, c) => { data[at + c] = (value * strength + data[at + c]! * under * (1 - strength)) / all; });
    data[at + 3] = all * 255;
  };
  for (let j = -middle; j <= middle; j += 1) for (let i = -middle; i <= middle; i += 1) {
    const u = (-sa * i + ca * j / .8) / n;
    if (u < -1 || u > 1) continue;
    const v = ca * i + sa * j / .8 + bow * u * u + Math.sin(u * 4 + size * 2.3 + force) * 1.1, m = high * (1 - u * u) ** .7;
    if (v > 2.2 || v < -m - 7) continue;
    if (v > 0) { if (v < 1.8 * (1 - u * u) + .3) put(i, j, DARK, .3 * swell); continue; }
    if (v >= -m) {
      put(i, j, thin, v > -1.3 ? tone + .2 * swell : tone * .62);
      if (cap && Math.abs(u) < .66 && v > -1.4 - m * .7 * (1 - Math.abs(u) / .66) * swell) put(i, j, bright, seaNoise(i + 400, j + size * 90, 4, 989) > .36 ? .92 : .5);
    } else if (cap && Math.abs(u) < .5 && seaNoise(i + 400, j + size * 90, 5, 1002) > .66 + (-m - v) * .02) put(i, j, thin, .42 * swell);
  }
  return { width, height: width, data, middle };
}

/** Joins the poses of a crest in one picture, each cut to what it shows. */
function crestPicture(angle: number, size: number, force: number, cap: boolean, createCanvas: () => HTMLCanvasElement): readonly Pose[] | null {
  const cut = Array.from({ length: POSES }, (_, pose) => {
    const { width, height, data, middle } = crestPose(angle, size, force, cap, pose);
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (data[(y * width + x) * 4 + 3]! > 0) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    // Even places and sizes, so that a world at half the size keeps them whole.
    left -= left - middle & 1; top -= top - middle & 1;
    return { width, data, middle, left, top, w: Math.max(2, right - left + 2 & ~1), h: Math.max(2, bottom - top + 2 & ~1) };
  });
  const canvas = createCanvas(); canvas.width = cut.reduce((sum, { w }) => sum + w, 0); canvas.height = Math.max(...cut.map(({ h }) => h));
  const context = canvas.getContext('2d');
  if (context === null) return null;
  const image = new ImageData(canvas.width, canvas.height);
  let x = 0;
  const poses = cut.map(({ width, data, middle, left, top, w, h }): Pose => {
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
      if (left + i >= width || top + j >= width || left + i < 0 || top + j < 0) continue;
      const from = ((top + j) * width + left + i) * 4;
      image.data.set(data.subarray(from, from + 4), (j * canvas.width + x + i) * 4);
    }
    const pose = { canvas, x, y: 0, left: left - middle, top: top - middle, width: w, height: h };
    x += w;
    return pose;
  });
  context.putImageData(image, 0, 0);
  return poses;
}

/** What lies on the sea besides the wind of the day, by map tiles. */
export interface SeaOver {
  /** Where a wind stream draws its own waves. */ quiet(x: number, y: number): boolean;
  /** 0..1, how high the waves run here on top of the wind. */ swell(x: number, y: number): number;
}
interface Place { field: SeaField; terrain: TerrainArray; seen: number }

export class SeaWaves {
  readonly #fields = new Map<string, Place>();
  readonly #pictures = new Map<string, readonly Pose[] | null>();
  #wind = '';
  #space: number | null = null;
  constructor(private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  /** Bytes of the pictures of crests. */
  get bytes(): number { let sum = 0; for (const poses of this.#pictures.values()) if (poses?.[0] !== undefined) sum += poses[0].canvas.width * poses[0].canvas.height * 4; return sum; }

  /** Something in sight was not ready in the last frame. */
  busy = false;

  /** After the ground and before anything that floats or stands on it. Returns the number of crests drawn. */
  draw(context: CanvasRenderingContext2D, terrain: TerrainArray, cameraX: number, cameraY: number, scale: number, viewportWidth: number, viewportHeight: number, nowMs: number, wind: SeaWind, over?: SeaOver): number {
    this.busy = false;
    if (terrain.seaPictures === undefined) return 0;
    const angle = Math.atan2(wind.y, wind.x), name = angle.toFixed(3);
    if (name !== this.#wind) { this.#wind = name; this.#fields.clear(); this.#pictures.clear(); }
    if (terrain.spaceId !== this.#space) { this.#space = terrain.spaceId; this.#fields.clear(); }
    const strength = seaStrength(wind.strength), turn = nowMs / SEA_TURN_MS, size = SIDE * NATIVE, smooth = context.imageSmoothingEnabled;
    let drawn = 0, work = 1;
    context.imageSmoothingEnabled = scale * NATIVE < TILE;
    for (let squareY = Math.floor((cameraY - TILE) / size); squareY * size < cameraY + viewportHeight + TILE; squareY += 1) for (let squareX = Math.floor((cameraX - TILE) / size); squareX * size < cameraX + viewportWidth + TILE; squareX += 1) {
      if (seaPictureRecord(terrain, squareX, squareY) === null) continue;
      const key = `${squareX},${squareY}`;
      let place = this.#fields.get(key);
      // The land round a square is read once, one square a frame; when the map under it is a new one, again.
      if ((place === undefined || place.terrain !== terrain) && work > 0) { work -= 1; place = { field: seaField(terrain, squareX, squareY, wind.x, wind.y), terrain, seen: nowMs }; this.#fields.set(key, place); }
      if (place === undefined) { this.busy = true; continue; }
      place.seen = nowMs;
      for (let cellY = 0; cellY < CELLS; cellY += 1) for (let cellX = 0; cellX < CELLS; cellX += 1) {
        const cellTileX = (squareX * CELLS + cellX + .5) * CELL, cellTileY = (squareY * CELLS + cellY + .5) * CELL;
        if (over?.quiet(cellTileX, cellTileY) === true) continue;
        const swell = over?.swell(cellTileX, cellTileY) ?? 0, crest = crestAt(place.field, squareX, squareY, cellX, cellY, turn, strength + (1 - strength) * swell);
        if (crest === null) continue;
        const pose = this.#picture(angle, crest)?.[Math.min(POSES - 1, Math.floor(crest.life * POSES))];
        if (pose === undefined) continue;
        const run = wayOf(crest.force) * (crest.life * LIVES - .4), left = Math.round((crest.x * TILE + Math.cos(angle) * run + pose.left) / 2 * scale - cameraX * scale), top = Math.round((crest.y * TILE + Math.sin(angle) * run * .8 + pose.top) / 2 * scale - cameraY * scale);
        const width = pose.width / 2 * scale, height = pose.height / 2 * scale;
        if (left + width <= 0 || top + height <= 0 || left >= viewportWidth * scale || top >= viewportHeight * scale) continue;
        context.drawImage(pose.canvas, pose.x, pose.y, pose.width, pose.height, left, top, width, height);
        drawn += 1;
      }
    }
    context.imageSmoothingEnabled = smooth;
    if (this.#fields.size > 64) for (const [key, { seen }] of this.#fields) if (seen !== nowMs) this.#fields.delete(key);
    return drawn;
  }

  #madeAt = -1;
  /** At most one new picture a frame: until then the crest is left out. */
  #picture(angle: number, { size, force, cap }: Crest): readonly Pose[] | undefined {
    const key = `${size},${force},${cap ? 1 : 0}`, known = this.#pictures.get(key);
    if (known !== undefined) return known ?? undefined;
    const now = performance.now();
    if (now - this.#madeAt < 8) { this.busy = true; return undefined; }
    this.#madeAt = now;
    const made = crestPicture(angle, size, force, cap, this.createCanvas);
    this.#pictures.set(key, made);
    return made ?? undefined;
  }
}
