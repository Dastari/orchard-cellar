/** The rain in the air and where it lands (wiki: Roadmap/Rain and Cloud Shadows). A drop is nothing but a number and a moment, so nothing is kept
 * of it: its place follows from the clock and belongs to the world, not to the screen, and the rain stands still when the camera moves.
 * What stands on the ground is drawn with it in one order, so a splash behind a house or a tree is covered like anything else. */
import type { LoadedAsset } from '@orchard/ui';
import { SIM_TICKS_PER_SECOND } from '@orchard/sim/state';
import type { RainLook } from '@orchard/sim/rain-look';
import { isLoadingArt } from './lazy-art.js';
import type { RgbColor } from './lighting.js';
import { ParticlePool } from './particles.js';
import { weatherHash as hash } from './weather-paint.js';
import { drawDense } from './world-detail.js';
import { markCanvasRevision } from './webgl/hooks.js';

/** For light rain, steady rain and a downpour, on 640 by 360 native pixels: drops in the air (in sheets of twelve), splashes at a time, and the length and width of a drop. */
export const RAIN_LEVELS = [{ fall: 12, land: 64, long: 11, broad: 1 }, { fall: 27, land: 140, long: 15, broad: 2 }, { fall: 45, land: 230, long: 21, broad: 2 }] as const;
const AREA = 640 * 360, DIM = '#74b4dc', MID = '#a8d8ec', TOP = '#e2f6fa';
/** Art pixels: one sheet of drops, the picture of a splash, and how far a drop falls while it is seen. */
const ART = 2, WIDE = 96, TALL = 192, SHEETS = 6, CELL = 24, CELL_HIGH = 14, FALL = 300;
const FALL_MS = 520, OPACITY = .92;

export const enum Landing { None = 0, Ground = 1, Water = 2 }
export interface LandingSpot { readonly kind: Landing; /** How far the ground is lifted there, in native pixels. */ readonly lift: number }
const NOWHERE: LandingSpot = { kind: Landing.None, lift: 0 };

type Dot = readonly [number, number, string];
/** Four moments of a drop that lands on the ground, on a roof, and in water. */
const GROUND: readonly (readonly Dot[])[] = [
  [[12, 9, TOP], [11, 10, MID], [12, 10, TOP], [13, 10, MID]],
  [[12, 6, TOP], [9, 8, MID], [15, 8, MID], [10, 9, TOP], [14, 9, TOP], [10, 10, MID], [11, 11, DIM], [12, 11, DIM], [13, 11, DIM], [14, 10, MID]],
  [[8, 6, TOP], [16, 6, TOP], [12, 4, MID], [8, 9, MID], [16, 9, MID], [9, 11, DIM], [10, 11, MID], [14, 11, MID], [15, 11, DIM]],
  [[6, 8, MID], [18, 8, MID], [7, 11, DIM], [17, 11, DIM], [10, 12, DIM], [11, 12, DIM], [13, 12, DIM]]];
const ROOF: readonly (readonly Dot[])[] = [
  [[12, 9, TOP], [11, 10, TOP], [12, 10, TOP], [13, 10, TOP]],
  [[12, 6, TOP], [12, 7, MID], [9, 8, TOP], [15, 8, TOP], [10, 9, MID], [14, 9, MID], [11, 10, MID], [12, 10, MID], [13, 10, MID]],
  [[8, 7, TOP], [16, 7, TOP], [12, 5, MID], [9, 10, MID], [15, 10, MID]],
  [[8, 10, DIM], [16, 10, DIM]]];
const RING: readonly (readonly Dot[])[] = ([[2, 1], [4, 2], [7, 3], [10, 4]] as const).map(([wide, high], moment) => {
  const dots: Dot[] = [], seen = new Set<string>();
  for (let n = 0; n < 64; n += 1) {
    const turn = n / 32 * Math.PI, x = Math.round(12 + Math.cos(turn) * wide), y = Math.round(8 + Math.sin(turn) * high);
    // The last ring breaks up.
    if (seen.has(`${x},${y}`) || moment === 3 && n % 16 > 9) continue;
    seen.add(`${x},${y}`); dots.push([x, y, y <= 8 ? moment > 2 ? MID : TOP : moment > 1 ? DIM : MID]);
  }
  if (moment === 0) dots.push([12, 5, TOP], [12, 4, MID]);
  return dots;
});
export type RainMark = 'ground' | 'roof' | 'ring';
const MARKS = { ground: 0, roof: 1, ring: 2 } as const;
/** How long each of them is seen. */
export const MARK_MS = { ground: 300, roof: 240, ring: 620 } as const;

/** Only for the splash of a watering can. */
export interface RainArt { readonly rainSplash: LoadedAsset }
export interface RainView {
  readonly look: RainLook; readonly nowMs: number;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  /** The view, in canvas pixels. */
  readonly width: number; readonly height: number;
  /** The most that any ground in sight is lifted, in native pixels. */
  readonly highest: number;
  readonly landingAt: (worldX: number, worldY: number) => LandingSpot;
  readonly puddles: Iterable<{ readonly x: number; readonly y: number; readonly rank: number }>;
  /** The light of the hour, where the drops are not lit later with the whole picture. */
  readonly light: RgbColor | null;
}
/** `phase`, `partX`, `partY`: worked out once and once a cycle, not in every frame. */
interface Slot { readonly phase: number; cycle: number; partX: number; partY: number; x: number; y: number; spot: LandingSpot }
interface Mark { depth: number; x: number; y: number; column: number }

const between = (values: readonly number[], force: number): number => { const low = Math.min(1, Math.floor(force)); return values[low]! + (values[low + 1]! - values[low]!) * (force - low); };
const daylight = ({ r, g, b }: RgbColor): number => Math.max(0, Math.min(1, ((r * .3 + g * .59 + b * .11) / 255 - .2) / .3));
/** By day a drop catches the sky and stands out; at night it has only the light that is there. */
function dropLight({ r, g, b }: RgbColor): RgbColor {
  const k = 1 + .55 * daylight({ r, g, b });
  return { r: Math.min(255, r * k), g: Math.min(255, g * k), b: Math.min(255, b * k) };
}
const lit = (hex: string, { r, g, b }: RgbColor): string => `rgb(${[r, g, b].map((part, n) => Math.round(parseInt(hex.slice(1 + n * 2, 3 + n * 2), 16) * part / 255)).join(',')})`;
const WHITE: RgbColor = { r: 255, g: 255, b: 255 };

export class RainFall {
  private readonly tools = new ParticlePool(16);
  private readonly slots: Slot[] = [];
  private marks: Mark[] = [];
  private next = 0;
  private reached = Number.NaN;
  private view: RainView | null = null;
  private art: { readonly key: string; readonly drops: HTMLCanvasElement; readonly marks: HTMLCanvasElement } | null = null;
  /** How often the drops have fallen, and when that was. The speed changes with the rain, so the time is counted on and not worked out. */
  private fallen = 0;
  private last = Number.NaN;
  private revision = 0;
  constructor(private readonly pictures: RainArt | null = null, private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  /** Where the drops are lit as they are drawn, they know the night but not the lamps. They then add their light, so that they are never dark on lit ground. */
  private get blend(): 'lighter' | 'source-over' { const light = this.view?.light ?? null; return light !== null && daylight(light) <= 0 ? 'lighter' : 'source-over'; }

  get enabled(): boolean { return (this.view?.look.amount ?? 0) > 0; }
  /** Splashes in sight. */
  get activeCount(): number { return this.marks.length + this.tools.activeCount; }
  get splashCount(): number { return this.activeCount; }

  /** A tool that spills water shows the same splash, also when it does not rain. */
  spawnWorldSplash(worldX: number, worldY: number): void { this.tools.spawnValues('world', worldX, worldY, 0, 0, this.splashSeconds(), 'rain_splash', worldY); }
  /** Once a step of the simulation. */
  update(): void { this.tools.update(1 / SIM_TICKS_PER_SECOND); }

  /** Once a frame, before anything of it is drawn. Null without rain. */
  begin(view: RainView | null): void {
    this.view = view; this.marks = []; this.next = 0; this.reached = Number.NaN;
    if (view === null || view.look.amount <= 0) { this.last = Number.NaN; return; }
    const { look, nowMs, cameraX, cameraY, scale } = view, passed = nowMs - this.last;
    // After a break the rain simply goes on.
    this.fallen += passed > 0 && passed < 250 ? passed * (1 + look.force * .12) / FALL_MS : 0; this.last = nowMs;
    const wide = view.width / scale + 24, high = view.height / scale + view.highest + 24, left = cameraX - 12, top = cameraY - 12;
    const count = Math.round(between(RAIN_LEVELS.map(({ land }) => land), look.force) * look.amount * wide * high / AREA);
    for (let n = 0; n < count * 2.7; n += 1) {
      // The first ones land on the ground, and the rest on water. A ring is seen longer, and it shows better.
      const water = n >= count, slot = this.slots[n] ??= { phase: hash(n, 0, 11), cycle: Number.NaN, partX: 0, partY: 0, x: Number.NaN, y: Number.NaN, spot: NOWHERE };
      const time = nowMs / MARK_MS[water ? 'ring' : 'ground'] + slot.phase, cycle = Math.floor(time), fresh = slot.cycle !== cycle;
      if (fresh) { slot.cycle = cycle; slot.partX = hash(n, cycle, 13); slot.partY = hash(n, cycle, 14); }
      const atX = slot.partX * wide, atY = slot.partY * high, x = atX + Math.ceil((left - atX) / wide) * wide, y = atY + Math.ceil((top - atY) / high) * high;
      if (fresh || Math.abs(slot.x - x) > 1 || Math.abs(slot.y - y) > 1) { slot.x = x; slot.y = y; slot.spot = view.landingAt(x, y); }
      if (slot.spot.kind !== (water ? Landing.Water : Landing.Ground)) continue;
      this.mark(water ? 'ring' : 'ground', time - cycle, slot.x, slot.y - slot.spot.lift);
    }
    for (const puddle of view.puddles) {
      const time = nowMs / MARK_MS.ring + puddle.rank * 7, cycle = Math.floor(time), n = Math.floor(puddle.rank * 1e6);
      if (hash(n, cycle, 15) > .35 + look.force * .3) continue;
      const lift = view.landingAt(puddle.x, puddle.y).lift;
      this.mark('ring', time - cycle, puddle.x + (hash(n, cycle, 16) - .5) * 14, puddle.y + (hash(n, cycle, 17) - .5) * 4 - lift);
    }
    this.marks.sort((a, b) => a.depth - b.depth);
  }
  private mark(kind: RainMark, part: number, x: number, y: number): void {
    const { cameraX, cameraY, scale } = this.view!;
    this.marks.push({ depth: (y - cameraY) * scale, x: Math.round((x - cameraX) * scale - 6 * scale), y: Math.round((y - cameraY) * scale - 5 * scale), column: MARKS[kind] * 4 + Math.min(3, Math.floor(part * 4)) });
  }

  /** Whether anything of the rain lies before this depth. */
  due(maximumDepth: number): boolean { return this.next < this.marks.length && this.marks[this.next]!.depth < maximumDepth || this.tools.activeCount > 0; }
  /** The painter calls this once for every thing it draws, from the back to the front, hundreds of times a frame. A call with no splash between two things costs
   * next to nothing. `lit` puts the light of the hour on the splash of a tool. */
  drawDepthRange(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, minimumDepth = Number.NEGATIVE_INFINITY, maximumDepth = Number.POSITIVE_INFINITY,
    light: (draw: () => void) => void = draw => { draw(); }): number {
    const { marks, tools } = this;
    if (tools.activeCount > 0 && minimumDepth !== this.reached) tools.queue(cameraY, scale, scale, minimumDepth);
    this.reached = maximumDepth;
    let draws = 0;
    if (this.next < marks.length && marks[this.next]!.depth < maximumDepth) {
      const sheet = this.sheets().marks, wide = CELL / 2 * scale, high = CELL_HIGH / 2 * scale, before = context.globalCompositeOperation;
      context.globalCompositeOperation = this.blend;
      for (; this.next < marks.length && marks[this.next]!.depth < maximumDepth; this.next += 1) {
        const { x, y, column } = marks[this.next]!;
        drawDense(context, sheet, ART, column * CELL / ART, 0, CELL / ART, CELL_HIGH / ART, x, y, wide, high); draws += 1;
      }
      context.globalCompositeOperation = before;
    }
    const splash = this.pictures?.rainSplash;
    // Nothing is drawn of a picture that is still on its way.
    if (tools.activeCount > 0 && tools.due(maximumDepth) && !isLoadingArt(splash)) light(() => { draws += tools.draw(context, cameraX, cameraY, scale, '#b7e6ed80', scale, scale, splash ?? null, null, maximumDepth); });
    return draws;
  }

  /** One moment of a drop on a roof, drawn with the roof itself. `x`, `y`: where it lands, on the canvas as it is set now. */
  drawOnRoof(context: CanvasRenderingContext2D, part: number, x: number, y: number, scale: number): void {
    const before = context.globalCompositeOperation; context.globalCompositeOperation = this.blend;
    drawDense(context, this.sheets().marks, ART, (MARKS.roof * 4 + Math.min(3, Math.floor(part * 4))) * CELL / ART, 0, CELL / ART, CELL_HIGH / ART, Math.round(x - 6 * scale), Math.round(y - 5 * scale), CELL / ART * scale, CELL_HIGH / ART * scale);
    context.globalCompositeOperation = before;
  }

  /** The falling drops, after everything that stands on the ground. */
  drawFalling(context: CanvasRenderingContext2D): number {
    const view = this.view;
    if (view === null || view.look.amount <= 0) return 0;
    const { look, scale, cameraX, cameraY, width, height } = view, k = scale / 2, drops = this.sheets().drops, drop = FALL * k, wide = width + (WIDE + FALL / 2) * k, high = height + TALL * k;
    const count = Math.round(between(RAIN_LEVELS.map(({ fall }) => fall), look.force) * look.amount * wide * high / (AREA * scale * scale)), low = Math.min(1, Math.floor(look.force)), before = context.globalAlpha, blended = context.globalCompositeOperation;
    let draws = 0;
    context.globalAlpha = before * OPACITY; context.globalCompositeOperation = this.blend;
    for (let n = 0; n < count; n += 1) {
      const time = this.fallen + hash(n, 0, 17), cycle = Math.floor(time), left = 1 - (time - cycle), level = low + (hash(n, 1, 18) < look.force - low ? 1 : 0);
      // The place where it ends belongs to the world.
      const endX = ((hash(n, cycle, 19) * wide - cameraX * scale) % wide + wide) % wide, endY = ((hash(n, cycle, 20) * high - cameraY * scale) % high + high) % high;
      const x = Math.round(endX + drop * .5 * left - WIDE * k), y = Math.round(endY - drop * left);
      if (x >= width || y >= height || x <= -WIDE * k || y <= -TALL * k) continue;
      drawDense(context, drops, ART, (n % SHEETS) * WIDE / ART, level * TALL / ART, WIDE / ART, TALL / ART, x, y, WIDE * k, TALL * k); draws += 1;
    }
    context.globalAlpha = before; context.globalCompositeOperation = blended;
    return draws;
  }

  private sheets(): { readonly drops: HTMLCanvasElement; readonly marks: HTMLCanvasElement } {
    const wanted = this.view?.light ?? null, near = (value: number): number => Math.round(value / 8) * 8, light = wanted === null ? WHITE : { r: near(wanted.r), g: near(wanted.g), b: near(wanted.b) };
    const key = `${light.r},${light.g},${light.b}`;
    if (this.art?.key === key) return this.art;
    const drops = this.art?.drops ?? this.createCanvas(), marks = this.art?.marks ?? this.createCanvas(), shown = dropLight(light), colours: Readonly<Record<string, string>> = { [DIM]: lit(DIM, shown), [MID]: lit(MID, shown), [TOP]: lit(TOP, shown) };
    drops.width = WIDE * SHEETS; drops.height = TALL * RAIN_LEVELS.length; marks.width = CELL * 12; marks.height = CELL_HIGH;
    const air = drops.getContext('2d')!, land = marks.getContext('2d')!;
    for (const [level, { long, broad }] of RAIN_LEVELS.entries()) for (let sheet = 0; sheet < SHEETS; sheet += 1) for (let n = 0; n < 12; n += 1) {
      // Twelve drops, one in each part of the sheet, so that no two lie on each other.
      const length = long + Math.round((hash(sheet, n, 5) - .5) * 5), cellX = n % 4 * 21, cellY = Math.floor(n / 4) * 64;
      const x = 1 + cellX + Math.floor(hash(sheet, n, 1) * 11), y = cellY + length + Math.floor(hash(sheet, n, 2) * (63 - length));
      for (let i = 0; i < length; i += 1) {
        air.fillStyle = colours[i < length * .3 ? TOP : i < length * .75 ? MID : DIM]!;
        air.fillRect(sheet * WIDE + x + (i >> 1), level * TALL + y - i, broad === 2 && i < length * (long > 18 ? .6 : .34) ? 2 : 1, 1);
      }
    }
    for (const [kind, moments] of [GROUND, ROOF, RING].entries()) for (const [moment, dots] of moments.entries()) for (const [x, y, colour] of dots) { land.fillStyle = colours[colour]!; land.fillRect((kind * 4 + moment) * CELL + x, y, 1, 1); }
    markCanvasRevision(drops, this.revision += 1); markCanvasRevision(marks, this.revision);
    this.art = { key, drops, marks };
    return this.art;
  }

  private splashSeconds(): number {
    const loading = this.pictures?.rainSplash, asset = isLoadingArt(loading) ? undefined : loading, frames = asset?.metadata.animations['splash']?.length ?? 0;
    return Math.max(1 / SIM_TICKS_PER_SECOND, frames > 0 ? frames / (asset?.metadata.animationMeta?.['splash']?.fps ?? 30) : .12);
  }
}
