import { TERRAIN_PICTURE_SQUARE, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { groundPicturesVersion, pictureImages, seaPictureRecord } from './ground-pictures.js';
import { SEA_FOAM, SEA_TURN_MS, seaField, seaNoise, type SeaField, type SeaWind } from './sea-field.js';
import { terrainBiomeAt } from './terrain-sampling.js';
import type { TerrainArray } from './terrain-array.js';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * The wash along a painted shore. A second picture of each square says how far every pixel is from land; from that this makes a few moments of foam and
 * paints one after the other into the baked ground of the square. So a shore costs no draw call of its own: one square is brought up to date a frame.
 * The moments are made a little at a time, for the squares in sight only, and are given back when a square has been out of sight for a while.
 */
export const WASH_FRAMES = 12;
const SIDE = TERRAIN_PICTURE_SQUARE, TILE = 32, PIXELS = TILE * TILE, KEEP_MS = 3_000, SANDY = 64, FURTHEST = 32;
/** Time for making moments in one frame of the game. */
const WORK_MS = 1.5;

/** What a pixel keeps through all moments: way to land, place in the turn, two patterns of gaps, two sizes of noise, and how open to the wind it lies. */
const enum Part { Reach = 0, Phase = 1, GapsA = 2, GapsB = 3, Fine = 4, Wide = 5, Open = 6, Parts = 7 }

/** Foam of a pixel: how strong the bright one, or below zero how strong the thin one. `phase`: place in the turn, in turns. */
export function washAt(sandy: boolean, reach: number, phase: number, gapsA: number, gapsB: number, fine: number, wide: number, open: number): number {
  const force = .35 + .65 * open;
  if (!sandy) {
    // Rock and walls: a white seam that breathes, and a thin line before it where the wind stands on the shore.
    const sway = Math.sin((phase + wide) * Math.PI * 2), seam = 1.4 + (fine * 2.6 + sway * 1.3) * force;
    if (reach < seam) return .95;
    if (reach < seam + 1.4) return -.6;
    return Math.abs(reach - 9 - sway * 2) < .9 && wide > .5 && open > .35 ? -.55 : 0;
  }
  // Sand: two lines that run in one behind the other, and the last water that runs up and back.
  for (let n = 0; n < 2; n += 1) {
    const cycle = phase + n / 2, p = cycle - Math.floor(cycle);
    if (p < .22 || (n === 0 ? gapsA : gapsB) < .74 - p * .5 * force) continue;
    const off = reach - 29 * (1 - p);
    if (off > -.5 && off < .6 + p * 1.6) return .35 + p * .6;
    if (off >= .6 + p * 1.6 && off < 2 + p * 5 && p > .45) return -.26 * p;
  }
  const back = 2.6 + 2.6 * Math.sin(phase * Math.PI * 2) * open;
  return reach < back ? reach > back - 1.5 ? .92 : -.5 : 0;
}

interface Run { readonly x: number; readonly y: number; readonly length: number; readonly sheetX: number; readonly sheetY: number }
interface Build { readonly wind: string; readonly field: SeaField; readonly parts: Float32Array; read: number; moment: number; tile: number; readonly image: ImageData }
interface Shore {
  /** The baked ground it is painted into. */
  readonly target: HTMLCanvasElement;
  readonly record: TerrainPicture;
  readonly version: number;
  readonly tiles: readonly (readonly [x: number, y: number])[];
  readonly runs: readonly Run[];
  readonly rows: number;
  /** Canvas pixels in a tile. */
  readonly size: number;
  /** Red: way to land; green: climate. Tile after tile, in the order of `tiles`. */
  readonly map: Uint8ClampedArray;
  /** The ground without foam, then the moments below each other. */
  readonly sheet: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  build: Build | null;
  wind: string;
  /** Moments that are finished. */
  made: number;
  shown: number;
  seen: number;
}
export interface SeenSquare { readonly squareX: number; readonly squareY: number; readonly canvas: HTMLCanvasElement }

/** Eight winds are enough for a shore: it is made anew only when the wind turns. */
const windName = ({ x, y }: SeaWind): string => `${Math.round(Math.atan2(y, x) / Math.PI * 4)}`;

export class SeaWash {
  readonly #shores = new Map<string, Shore>();
  #scratch: { readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D } | null = null;
  #revision = 0;
  constructor(private readonly createCanvas: () => HTMLCanvasElement, private readonly now: () => number = () => performance.now(), private readonly workMs = WORK_MS) {}

  /** Bytes of the moments that are kept. */
  get bytes(): number { let sum = 0; for (const { sheet } of this.#shores.values()) sum += sheet.width * sheet.height * 4; return sum; }
  get busy(): boolean { for (const { build } of this.#shores.values()) if (build !== null) return true; return false; }

  /** Whether the sea paints its foam into this square of ground. */
  washes(squareX: number, squareY: number): boolean { return this.#shores.has(`${squareX},${squareY}`); }

  clear(): void { for (const key of [...this.#shores.keys()]) this.#drop(key); }

  /** Once a frame, with the baked squares in sight, before they are drawn. */
  frame(terrain: TerrainArray, seen: readonly SeenSquare[], nowMs: number, wind: SeaWind): void {
    const started = this.now(), name = windName(wind);
    for (const { squareX, squareY, canvas } of seen) {
      const key = `${squareX},${squareY}`, record = seaPictureRecord(terrain, squareX, squareY), known = this.#shores.get(key);
      // Ground that was baked again is a new canvas, and its shore may be another one.
      if (known !== undefined && known.target === canvas && known.record === record && known.version === groundPicturesVersion()) { known.seen = started; continue; }
      if (known !== undefined) this.#drop(key, known.target === canvas);
      const next = record === null || this.now() - started > this.workMs ? null : this.#read(terrain, record, canvas, squareX, squareY, started);
      if (next !== null) this.#shores.set(key, next);
    }
    let late: Shore | null = null;
    const moment = Math.floor(nowMs / SEA_TURN_MS * WASH_FRAMES) % WASH_FRAMES;
    for (const [key, shore] of this.#shores) {
      if (shore.seen !== started) { if (started - shore.seen > KEEP_MS) this.#drop(key); continue; }
      if (shore.build === null && shore.wind !== name) shore.build = this.#begin(terrain, shore, name, wind);
      if (shore.made === WASH_FRAMES && shore.shown !== moment) late ??= shore;
    }
    if (late !== null) {
      const key = `${late.record.squareX},${late.record.squareY}`;
      this.#paint(late, moment + 1);
      late.shown = moment;
      // To the end of the line.
      this.#shores.delete(key); this.#shores.set(key, late);
    }
    for (const shore of this.#shores.values()) while (shore.build !== null && shore.seen === started) { if (this.now() - started > this.workMs) return; this.#work(shore, shore.build); }
  }

  #drop(key: string, clean = true): void {
    const shore = this.#shores.get(key);
    if (shore === undefined) return;
    // The next one to read this ground must find it without foam.
    if (clean && shore.shown >= 0) this.#paint(shore, 0);
    shore.sheet.width = shore.sheet.height = 0;
    this.#shores.delete(key);
  }

  /** `row`: 0 for the ground without foam, or 1 and the moment. */
  #paint({ target, sheet, runs, rows, size }: Shore, row: number): void {
    const context = target.getContext('2d');
    if (context === null) return;
    context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.imageSmoothingEnabled = false;
    for (const { x, y, length, sheetX, sheetY } of runs) context.drawImage(sheet, sheetX * size, (row * rows + sheetY) * size, length * size, size, x * size, y * size, length * size, size);
    context.restore();
    markCanvasRevision(target, this.#revision += 1);
  }

  /** Null where the square has no shore, or its pictures are not here. */
  #read(terrain: TerrainArray, record: TerrainPicture, target: HTMLCanvasElement, squareX: number, squareY: number, seen: number): Shore | null {
    if (!record.pieces.some(({ layer }) => layer === 'shore')) return null;
    const images = pictureImages(record);
    if (images === null || images === 'pending') return null;
    const tiles: (readonly [number, number])[] = [], from: (readonly [number, number, number])[] = [];
    for (const { layer, x, y, w, h, sheetX, sheetY, image } of record.pieces) {
      if (layer !== 'shore') continue;
      for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
        // Quay stones and planks lie over the water.
        if (terrainBiomeAt(terrain, squareX * SIDE + x + i, squareY * SIDE + y + j) === 'paving') continue;
        tiles.push([x + i, y + j]); from.push([image ?? 0, sheetX + i, sheetY + j]);
      }
    }
    if (tiles.length === 0) return null;
    const rows = Math.ceil(tiles.length / SIDE), size = target.width / SIDE, map = new Uint8ClampedArray(tiles.length * PIXELS * 4);
    const reader = this.createCanvas(); reader.width = SIDE * TILE; reader.height = rows * TILE;
    const reading = reader.getContext('2d', { willReadFrequently: true }), sheet = this.createCanvas();
    sheet.width = SIDE * size; sheet.height = rows * (WASH_FRAMES + 1) * size;
    const context = sheet.getContext('2d');
    if (reading === null || context === null) return null;
    from.forEach(([image, x, y], n) => { reading.drawImage(images[image]!, x * TILE, y * TILE, TILE, TILE, n % SIDE * TILE, Math.floor(n / SIDE) * TILE, TILE, TILE); });
    const { data } = reading.getImageData(0, 0, reader.width, reader.height), wide = SIDE * TILE * 4;
    tiles.forEach((_, n) => { for (let j = 0; j < TILE; j += 1) { const at = (Math.floor(n / SIDE) * TILE + j) * wide + n % SIDE * TILE * 4; map.set(data.subarray(at, at + TILE * 4), (n * TILE + j) * TILE * 4); } });
    const runs: Run[] = [];
    tiles.forEach(([x, y], n) => {
      const last = runs.at(-1), sheetX = n % SIDE, sheetY = Math.floor(n / SIDE);
      if (last !== undefined && last.y === y && last.x + last.length === x && last.sheetY === sheetY) runs[runs.length - 1] = { ...last, length: last.length + 1 };
      else runs.push({ x, y, length: 1, sheetX, sheetY });
    });
    context.imageSmoothingEnabled = false;
    for (const { x, y, length, sheetX, sheetY } of runs) context.drawImage(target, x * size, y * size, length * size, size, sheetX * size, sheetY * size, length * size, size);
    return { target, record, version: groundPicturesVersion(), tiles, runs, rows, size, map, sheet, context, build: null, wind: '', made: 0, shown: -1, seen };
  }

  #begin(terrain: TerrainArray, { record: { squareX, squareY }, tiles, rows }: Shore, name: string, { x, y }: SeaWind): Build {
    return { wind: name, field: seaField(terrain, squareX, squareY, x, y), parts: new Float32Array(tiles.length * PIXELS * Part.Parts), read: 0, moment: 0, tile: 0, image: new ImageData(SIDE * TILE, rows * TILE) };
  }

  /** One tile further: first what its pixels keep, then its foam in each moment. */
  #work(shore: Shore, build: Build): void {
    const { tiles, map, record: { squareX, squareY } } = shore, { parts, field } = build;
    if (build.read < tiles.length) {
      const n = build.read, [tileX, tileY] = tiles[n]!, left = (squareX * SIDE + tileX) * TILE, top = (squareY * SIDE + tileY) * TILE;
      for (let j = 0, pixel = n * PIXELS; j < TILE; j += 1) for (let i = 0; i < TILE; i += 1, pixel += 1) {
        const far = map[pixel * 4]! % SANDY, at = pixel * Part.Parts, x = left + i, y = top + j;
        if (far === 0 || far > FURTHEST) continue;
        parts[at + Part.Reach] = far + (seaNoise(x, y, 21, 974) - .5) * 3.6;
        parts[at + Part.Phase] = seaNoise(x, y, 230, 972) * 2.2;
        parts[at + Part.Open] = 1 - .8 * field.shelter(tileX + (i + .5) / TILE, tileY + (j + .5) / TILE);
        if (map[pixel * 4]! >= SANDY) {
          parts[at + Part.GapsA] = seaNoise(x, y, 34, 973) * .75 + seaNoise(x, y, 9, 974) * .25;
          parts[at + Part.GapsB] = seaNoise(x, y, 34, 976) * .75 + seaNoise(x, y, 9, 975) * .25;
        } else { parts[at + Part.Fine] = seaNoise(x, y, 9, 985); parts[at + Part.Wide] = seaNoise(x, y, 30, 987); }
      }
      build.read += 1;
      return;
    }
    const n = build.tile, { data, width } = build.image, turn = build.moment / WASH_FRAMES;
    for (let j = 0, pixel = n * PIXELS; j < TILE; j += 1) for (let i = 0; i < TILE; i += 1, pixel += 1) {
      const land = map[pixel * 4]!, far = land % SANDY, at = pixel * Part.Parts, to = ((Math.floor(n / SIDE) * TILE + j) * width + n % SIDE * TILE + i) * 4;
      const foam = far === 0 || far > FURTHEST ? 0
        : washAt(land >= SANDY, parts[at + Part.Reach]!, parts[at + Part.Phase]! + turn, parts[at + Part.GapsA]!, parts[at + Part.GapsB]!, parts[at + Part.Fine]!, parts[at + Part.Wide]!, parts[at + Part.Open]!);
      if (foam === 0) { data[to + 3] = 0; continue; }
      const colour = (SEA_FOAM[map[pixel * 4 + 1]!] ?? SEA_FOAM[0]!)[foam > 0 ? 0 : 1];
      data[to] = colour[0]; data[to + 1] = colour[1]; data[to + 2] = colour[2]; data[to + 3] = Math.abs(foam) * 255;
    }
    build.tile += 1;
    if (build.tile < tiles.length) return;
    build.tile = 0;
    this.#moment(shore, build);
    build.moment += 1;
    if (build.moment === WASH_FRAMES) { shore.build = null; shore.wind = build.wind; shore.made = WASH_FRAMES; }
  }

  /** Puts the finished foam over the bare ground, in its place on the sheet. */
  #moment({ sheet, context, rows, size }: Shore, { image, moment }: Build): void {
    if (this.#scratch === null) {
      const canvas = this.createCanvas(), made = canvas.getContext('2d');
      if (made === null) return;
      this.#scratch = { canvas, context: made };
    }
    const { canvas, context: over } = this.#scratch, width = SIDE * size, height = rows * size, top = (moment + 1) * height;
    canvas.width = image.width; canvas.height = image.height; over.putImageData(image, 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(sheet, 0, 0, width, height, 0, top, width, height);
    // A world drawn at one pixel for each native one gets the average of the finer foam.
    context.imageSmoothingEnabled = size < TILE;
    context.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, top, width, height);
  }
}
