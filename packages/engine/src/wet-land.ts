/** Lays the wet of the rain over the painted ground, and its puddles (wiki: Roadmap/Rain and Cloud Shadows). Each square of the ground has a
 * see-through picture of its own that a worker paints once (`paintWetGround`); wetter or drier is only how strongly it is drawn. So a frame pays for
 * one more picture a square, and a square that comes into sight without its wet gets it a moment later. Nothing is kept when the land is dry. */
import type { RgbColor } from './lighting.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainIndexAt } from './terrain-index.js';
import { terrainBiomeAt, terrainElevationAt } from './terrain-sampling.js';
import { PUDDLE_HEIGHT, PUDDLE_SHAPES, PUDDLE_SIZES, PUDDLE_WIDTH, WET_RING, WET_SQUARE, WetTile, puddleSize, type HouseRoofOrder, type Puddle } from './weather-paint.js';
import { canvasRevision, markCanvasRevision } from './webgl/hooks.js';
import { canvasDensity, denseCanvas, drawDense } from './world-detail.js';

export interface WetPicture { readonly image: CanvasImageSource; readonly close: () => void }
/** What the worker does for the weather. Null: it cannot, and the weather goes without that part. */
export interface WeatherPainter {
  ground(canvas: HTMLCanvasElement, order: { readonly squareX: number; readonly squareY: number; readonly tiles: Uint8Array; readonly open: Uint8Array }): Promise<(WetPicture & { readonly puddles: readonly Puddle[] }) | null>;
  roof(canvas: HTMLCanvasElement, order: HouseRoofOrder): Promise<(WetPicture & { readonly landing: readonly number[] }) | null>;
  puddles(): Promise<WetPicture | null>;
  cloud(kind: number): Promise<WetPicture | null>;
}
/** What the painted ground does not know by itself. */
export interface WetPlace {
  /** No rain falls here: the ground below a high deck. */
  readonly covered: (tileX: number, tileY: number) => boolean;
  /** Something stands here, or a stair goes up: no place for a puddle. */
  readonly closed: (tileX: number, tileY: number) => boolean;
}
const WATER = new Set<string>(['water', 'freshwater', 'oasis_water', 'waterfall']), CLIFF = new Set<string>(['ridge', 'desert_ridge', 'coastal_cliff']);
/** Ground without a cover of plants. It gets darker in the rain than a meadow. */
const HARD = new Set<string>(['paving', 'dirt_terrace', 'dirt_ridge', 'beach', 'black_beach', 'desert', 'desert_shore', 'volcanic_ash']);
/** Rain runs away in sand and ash. */
const POOLS = new Set<string>(['paving', 'dirt_terrace']);
/** A trodden trail is only a soft line in the colours of the ground it crosses. */
const isPath = (slot: string): boolean => slot.startsWith('path') && slot !== 'path:trodden';

export function wetTileAt(terrain: TerrainArray, tileX: number, tileY: number): WetTile {
  const index = terrainIndexAt(terrain, tileX, tileY);
  if (index < 0) return WetTile.Dry;
  const biome = terrainBiomeAt(terrain, tileX, tileY);
  if (biome === 'lava') return WetTile.Fire;
  if (WATER.has(biome)) return WetTile.Water;
  let hard = HARD.has(biome);
  for (const { slot, family } of terrain.cellParts?.get(index) ?? []) if (isPath(slot) || slot === 'ground' && family === 'path') hard = true; else if (slot === 'surface' && family === 'village_mown') hard = false;
  return hard ? WetTile.Hard : WetTile.Soft;
}
/** Where the splash of a drop can be seen: on level ground and on water. */
export const splashesAt = (terrain: TerrainArray, tileX: number, tileY: number): boolean => { const kind = wetTileAt(terrain, tileX, tileY); return kind !== WetTile.Dry && kind !== WetTile.Fire && !CLIFF.has(terrainBiomeAt(terrain, tileX, tileY)); };
/** The picture of a bank reaches into the tile of the water: a ring needs a little water on all sides. In native pixels of the world. */
export const ringHasRoom = (terrain: TerrainArray, x: number, y: number): boolean => [[-9, 0], [9, 0], [0, -9], [0, 7]].every(([dx, dy]) => wetTileAt(terrain, Math.floor((x + dx!) / 16), Math.floor((y + dy!) / 16)) === WetTile.Water);
/** A puddle lies on open, level ground that has room for it. */
function poolsAt(terrain: TerrainArray, tileX: number, tileY: number, { closed }: WetPlace): boolean {
  const index = terrainIndexAt(terrain, tileX, tileY), parts = terrain.cellParts?.get(index) ?? [];
  if (index < 0 || closed(tileX, tileY) || !(POOLS.has(terrainBiomeAt(terrain, tileX, tileY)) || parts.some(({ slot }) => isPath(slot)))) return false;
  if (parts.some(({ slot, family }) => slot === 'path:boards' || slot === 'surface' && family === 'village_deck')) return false;
  const level = terrainElevationAt(terrain, tileX, tileY);
  for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) if (terrainElevationAt(terrain, tileX + x, tileY + y) !== level) return false;
  return true;
}
export function wetTilesOf(terrain: TerrainArray, squareX: number, squareY: number, place: WetPlace): { readonly tiles: Uint8Array; readonly open: Uint8Array } {
  const tiles = new Uint8Array(WET_RING * WET_RING), open = new Uint8Array(WET_SQUARE * WET_SQUARE), left = squareX * WET_SQUARE, top = squareY * WET_SQUARE;
  for (let y = 0; y < WET_RING; y += 1) for (let x = 0; x < WET_RING; x += 1) if (!place.covered(left + x - 1, top + y - 1)) tiles[y * WET_RING + x] = wetTileAt(terrain, left + x - 1, top + y - 1);
  for (let y = 0; y < WET_SQUARE; y += 1) for (let x = 0; x < WET_SQUARE; x += 1) if (tiles[(y + 1) * WET_RING + x + 1] === WetTile.Hard && poolsAt(terrain, left + x, top + y, place)) open[y * WET_SQUARE + x] = 1;
  return { tiles, open };
}

/** Painted ground as it was at one time. Painting again gives a new canvas today; the revision also catches one that is painted over. */
interface Ground { readonly canvas: HTMLCanvasElement; readonly revision: number }
const isOf = (ground: Ground | null, canvas: HTMLCanvasElement): boolean => ground?.canvas === canvas && Object.is(ground.revision, canvasRevision(canvas));
/** The ground with its wet already in it: one picture to draw instead of two that lie on each other. */
interface Mixed { readonly canvas: HTMLCanvasElement; ground: Ground; picture: WetPicture; strength: number; seen: number }
interface Square { ground: Ground | null; asked: Ground | null; picture: WetPicture | null; mixed: Mixed | null; puddles: readonly Puddle[]; since: number; seen: number }
export interface WetLook {
  readonly wet: number; readonly pools: number;
  /** 0 at night to 1 by day. Wet ground is darker because it takes daylight away; a night stays as dark as it is. */
  readonly day: number;
  readonly nowMs: number;
  /** The light of the hour, where raised ground is lit as it is drawn and not with the whole picture. */
  readonly light: RgbColor | null;
}
const SIDE = WET_SQUARE * 16, FADE_MS = 500, KEEP_MS = 20_000, MOST = 48, AT_ONCE = 2;
/** The wet is mixed into the ground again when its strength is this far off, which is less than one step of a colour; twice as far off, the two are drawn apart. */
const MIX_STEP = 1 / 128, MIX_KEEP_MS = 4_000;
const DRYLAND: WetLook = { wet: 0, pools: 0, day: 0, nowMs: 0, light: null };
/** How strongly the wet of the ground is drawn: it shows early, and most of it is there after two thirds of the time. */
export const wetStrength = ({ wet, day }: Pick<WetLook, 'wet' | 'day'>): number => Math.min(1, wet * 1.4) * day;

export class WetLand {
  private readonly squares = new Map<string, Square>();
  private look: WetLook = DRYLAND;
  private place: WetPlace = { covered: () => false, closed: () => false };
  private sheet: WetPicture | null = null;
  private sheetAsked = false;
  private waiting = 0;
  private round = 0;
  private lit: { readonly colour: string; readonly canvas: HTMLCanvasElement } | null = null;
  private revision = 0;
  private strength = 0;
  private mixedIn = -1;
  constructor(private readonly painter: WeatherPainter, private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  get squareCount(): number { return this.squares.size; }
  /** Pictures that are ordered and not here yet. */
  get busy(): number { return this.waiting; }
  get active(): boolean { return this.look.wet > 0 || this.look.pools > 0; }

  /** Once a frame, before the ground is drawn. Null where no rain falls or the player wants no puddles: everything is given back. */
  begin(look: WetLook | null, place: WetPlace): void {
    this.look = look ?? DRYLAND; this.place = place; this.strength = wetStrength(this.look);
    if (!this.active) { if (this.squares.size > 0) this.clear(); return; }
    if (!this.sheetAsked) { this.sheetAsked = true; void this.painter.puddles().then(sheet => { this.sheet = sheet; }, () => {}); }
    if ((this.round += 1) % 64 === 0 || this.squares.size > MOST) for (const [key, square] of [...this.squares].sort(([, a], [, b]) => a.seen - b.seen))
      if (look!.nowMs - square.seen > KEEP_MS || this.squares.size > MOST) { this.forget(square); this.squares.delete(key); }
      else if (square.mixed !== null && look!.nowMs - square.mixed.seen > MIX_KEEP_MS) this.unmix(square);
  }
  /** Other ground: another map, or the same one drawn again. */
  clear(): void { for (const square of this.squares.values()) this.forget(square); this.squares.clear(); }
  private forget(square: Square): void { square.picture?.close(); this.unmix(square); }
  private unmix(square: Square): void { if (square.mixed !== null) { square.mixed.canvas.width = square.mixed.canvas.height = 0; square.mixed = null; } }

  /** Orders the wet of a square unless it is here. True when it did, so that the caller stops for this frame. `surf`: the sea paints its foam into this
   * ground all the time, and what lies below it stays the same. */
  order(terrain: TerrainArray, squareX: number, squareY: number, canvas: HTMLCanvasElement, surf = false): boolean {
    if (!this.active || this.waiting >= AT_ONCE) return false;
    const key = `${squareX},${squareY}`, known = this.squares.get(key), square: Square = known ?? { ground: null, asked: null, picture: null, mixed: null, puddles: [], since: 0, seen: this.look.nowMs };
    if (isOf(square.ground, canvas) || isOf(square.asked, canvas) || surf && (square.asked ?? square.ground)?.canvas === canvas) return false;
    if (known === undefined) this.squares.set(key, square);
    const asked: Ground = { canvas, revision: canvasRevision(canvas) };
    square.asked = asked; this.waiting += 1;
    void this.painter.ground(canvas, { squareX, squareY, ...wetTilesOf(terrain, squareX, squareY, this.place) }).then(made => {
      this.waiting -= 1;
      // The land may have dried or the ground may have been painted again in the meantime.
      if (this.squares.get(key) !== square || square.asked !== asked) { made?.close(); return; }
      if (square.picture === null) square.since = this.look.nowMs;
      square.picture?.close(); square.picture = made; square.puddles = made?.puddles ?? []; square.ground = asked;
    }, () => { this.waiting -= 1; square.ground = asked; });
    return true;
  }

  /** What to draw for this ground: the ground itself, or the same with its wet in it. A browser paints a list of pictures as soon as they are 32 MB together,
   * and the wet of the squares in sight would take 6 MB of that: the ground was painted in the middle of a frame, for as long as all else in the rain. */
  over(squareX: number, squareY: number, canvas: HTMLCanvasElement): HTMLCanvasElement {
    const square = this.active && this.strength > .004 ? this.squares.get(`${squareX},${squareY}`) : undefined, { nowMs } = this.look;
    if (square === undefined || square.picture === null || nowMs - square.since < FADE_MS || !isOf(square.ground, canvas)) return canvas;
    const { picture, ground } = square, fits = square.mixed !== null && square.mixed.picture === picture && square.mixed.ground === ground, off = fits ? Math.abs(square.mixed!.strength - this.strength) : 1;
    // One in a frame.
    if (off > MIX_STEP && this.mixedIn !== this.round && this.mix(square, picture, ground!)) this.mixedIn = this.round;
    else if (off > MIX_STEP * 2) return canvas;
    square.mixed!.seen = nowMs;
    return square.mixed!.canvas;
  }
  private mix(square: Square, picture: WetPicture, ground: Ground): boolean {
    const { width, height } = ground.canvas, wet = picture.image as ImageBitmap;
    if (!(width > 0) || wet.width !== width || wet.height !== height) return false;
    const canvas = square.mixed?.canvas ?? this.createCanvas(), context = canvas.getContext('2d');
    if (context === null) return false;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    context.globalAlpha = 1; context.globalCompositeOperation = 'copy'; context.drawImage(ground.canvas, 0, 0);
    context.globalAlpha = this.strength; context.globalCompositeOperation = 'source-over'; context.drawImage(wet, 0, 0);
    denseCanvas(canvas, canvasDensity(ground.canvas)); markCanvasRevision(canvas, this.revision += 1);
    square.mixed = { canvas, ground, picture, strength: this.strength, seen: this.look.nowMs };
    return true;
  }

  /** Over a whole square of flat ground, that was drawn at `left`, `top` just now. `mixed`: its wet was in it, and only the puddles are missing. */
  draw(context: CanvasRenderingContext2D, squareX: number, squareY: number, left: number, top: number, scale: number, mixed = false): number {
    const square = this.active ? this.squares.get(`${squareX},${squareY}`) : undefined;
    if (square === undefined) return 0;
    square.seen = this.look.nowMs;
    return this.part(context, square, this.sheet?.image, squareX, squareY, 0, 0, SIDE, SIDE, left, top, SIDE * scale, SIDE * scale, mixed);
  }
  /** Over a run of tiles that lies higher: `x`, `y`, `width`, `height` in the square, in native pixels. */
  drawRun(context: CanvasRenderingContext2D, squareX: number, squareY: number, x: number, y: number, width: number, height: number, at: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, mixed = false): number {
    const square = this.active ? this.squares.get(`${squareX},${squareY}`) : undefined;
    if (square === undefined) return 0;
    square.seen = this.look.nowMs;
    return this.part(context, square, this.litSheet(), squareX, squareY, x, y, width, height, at.x, at.y, at.width, at.height, mixed);
  }
  private part(context: CanvasRenderingContext2D, { picture, puddles, since }: Square, sheet: CanvasImageSource | undefined, squareX: number, squareY: number, x: number, y: number, width: number, height: number, left: number, top: number, wide: number, high: number, mixed: boolean): number {
    if (picture === null) return 0;
    const come = Math.min(1, (this.look.nowMs - since) / FADE_MS), strength = mixed ? 0 : this.strength * come, size = Number((picture.image as ImageBitmap).width) / SIDE, before = context.globalAlpha;
    let draws = 0;
    if (strength > .004) { context.globalAlpha = before * strength; drawDense(context, picture.image, size, x, y, width, height, left, top, wide, high); context.globalAlpha = before; draws += 1; }
    if (sheet === undefined || this.look.pools <= 0 || puddles.length === 0 || come < 1) return draws;
    const scaleX = wide / width, scaleY = high / height;
    for (const puddle of puddles) {
      const grown = puddleSize(puddle, this.look.pools);
      if (grown < 0) continue;
      const px = (puddle.x - PUDDLE_WIDTH / 2) / 2 - squareX * SIDE, py = (puddle.y - PUDDLE_HEIGHT / 2) / 2 - squareY * SIDE;
      const l = Math.max(x, px), t = Math.max(y, py), r = Math.min(x + width, px + PUDDLE_WIDTH / 2), b = Math.min(y + height, py + PUDDLE_HEIGHT / 2);
      if (r <= l || b <= t) continue;
      const dx = Math.round(left + (l - x) * scaleX), dy = Math.round(top + (t - y) * scaleY);
      drawDense(context, sheet, 2, puddle.shape * PUDDLE_WIDTH / 2 + l - px, grown * PUDDLE_HEIGHT / 2 + t - py, r - l, b - t, dx, dy, Math.round(left + (r - x) * scaleX) - dx, Math.round(top + (b - y) * scaleY) - dy);
      draws += 1;
    }
    return draws;
  }
  /** The puddles as the hour lights them. */
  private litSheet(): CanvasImageSource | undefined {
    const { light } = this.look, sheet = this.sheet?.image;
    if (light === null || sheet === undefined || this.look.pools <= 0) return sheet;
    const near = (value: number): number => Math.round(value / 8) * 8, colour = `rgb(${near(light.r)},${near(light.g)},${near(light.b)})`;
    if (this.lit?.colour === colour) return this.lit.canvas;
    const canvas = this.lit?.canvas ?? this.createCanvas(), context = canvas.getContext('2d');
    if (context === null) return sheet;
    canvas.width = PUDDLE_WIDTH * PUDDLE_SHAPES; canvas.height = PUDDLE_HEIGHT * PUDDLE_SIZES;
    context.fillStyle = colour; context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'multiply'; context.drawImage(sheet, 0, 0);
    context.globalCompositeOperation = 'destination-in'; context.drawImage(sheet, 0, 0);
    markCanvasRevision(canvas, this.revision += 1);
    this.lit = { colour, canvas };
    return canvas;
  }
  /** The middles of the grown puddles in these squares, in native pixels of the world: rings of drops show on them. */
  *puddles(minX: number, minY: number, maxX: number, maxY: number): Generator<{ readonly x: number; readonly y: number; readonly rank: number }> {
    if (this.look.pools <= 0) return;
    for (let squareY = minY; squareY <= maxY; squareY += 1) for (let squareX = minX; squareX <= maxX; squareX += 1)
      for (const puddle of this.squares.get(`${squareX},${squareY}`)?.puddles ?? []) if (puddleSize(puddle, this.look.pools) >= 3) yield { x: puddle.x / 2, y: puddle.y / 2, rank: puddle.rank };
  }
}
