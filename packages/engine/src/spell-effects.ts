import { markCanvasDensity, worldDetailScale } from './world-detail.js';
import { groundSpriteSource } from './ground-light-source.js';
import type { RgbColor } from './lighting.js';
import { receiverColor, receiverFrameSource } from './receiver-frame-source.js';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * Spell effects are data. One `SpellEffect` says what a spell looks like in each phase, which light it gives and what
 * it leaves on the ground; this file samples and paints any of them. The catalogue is `spell-effect-catalogue.ts`.
 *
 * Times are authority ticks (20 a second) and may be fractional. Lengths are native world pixels. Everything follows
 * from the cast and the time alone, so every viewer sees the same picture and nothing has to be stored between frames.
 */
export type SpellPhase =
  /** Gathering, from the start of the cast to its release. */ | 'charge'
  /** The charge was interrupted. */ | 'cancel'
  /** From the release on, also while the bolt is under way. */ | 'release'
  /** From the release to the impact only. */ | 'flight'
  /** From the impact on. */ | 'impact'
  /** What lasts took a blow: a ward. */ | 'hit'
  /** A lasting effect was taken away early. */ | 'end';
export type SpellPlace =
  /** Tip of the staff or wand. */ | 'tip'
  /** Where the tip was at the release. */ | 'origin'
  /** The travelling head. */ | 'head'
  /** The point that is hit. */ | 'aim'
  /** The ground below it. */ | 'ground'
  /** The feet of the caster. */ | 'caster'
  /** The creature that is hit, if it still moves. */ | 'target'
  /** What follows the caster, such as a wisp. */ | 'follower';
/** Painter order: flat on the ground, behind the thing at that place, in front of it. */
export type SpellDepth = 'ground' | 'behind' | 'front';
/** Dark to light. An index picks one colour; there are no blends. */
export type SpellRamp = readonly string[];

/** One drawing with its frames. `shade` answers with a ramp index for a pixel, or -1 for nothing. */
export interface SpellArt {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** The pixel that lies on the place. */
  readonly anchorX: number;
  readonly anchorY: number;
  readonly frames: number;
  /** `x`, `y`: native pixels from the anchor. `p`: 0 at the first frame, just below 1 at the last. */
  readonly shade?: (x: number, y: number, p: number, frame: number) => number;
  /** For drawings with colours of their own: 0xRRGGBB, or -1. */
  readonly colour?: (x: number, y: number, p: number, frame: number) => number;
}
interface LayerBase {
  readonly phase: SpellPhase;
  readonly at: SpellPlace;
  readonly depth: SpellDepth;
  /** First and last tick within the phase. */
  readonly from?: number;
  readonly to?: number;
  /** Only for spells that stay as long as their row says. `stays`: `to` counts from the moment they go. `goes`: `from` too. */
  readonly span?: 'stays' | 'goes';
  /** Once for each strike of the view, in the time of that strike. `cell`: where it falls. `place`: at the layer's own
   * place. An arc begins above, halfway from its place to the strike, and ends on it. */
  readonly strikes?: 'cell' | 'place';
  readonly dx?: number;
  readonly dy?: number;
  readonly ramp?: SpellRamp;
  /** The world lights this layer. Without it the layer shines by itself. */
  readonly lit?: boolean;
  /** Not needed to follow the spell: left out for reduced motion. */
  readonly decorative?: boolean;
  /** Of something that goes about: only while it walks, or only while it stands. A blow of its own hides both for a moment. */
  readonly gait?: 'walk' | 'stand';
  /** Seen through: smoke, mist, a shade on the ground. */
  readonly alpha?: number;
}
export interface SpellSpriteLayer extends LayerBase {
  readonly kind: 'sprite';
  /** The second drawing is for a cast of the wide kind. */
  readonly art: SpellArt | readonly [SpellArt, SpellArt];
  /** Ticks per frame. Without it the frames are spread over `from`..`to` once. */
  readonly every?: number;
  /** The frames are directions, from the right and clockwise: the one of the flight is shown. */
  readonly turn?: boolean;
  /** The first half of the frames looks right, the second left. */
  readonly sides?: boolean;
  /** Fades in four steps over the last ticks. */
  readonly fade?: number;
}
/** Drawings shed along the flight path. They stay where they were born. */
export interface SpellTrailLayer extends LayerBase {
  readonly kind: 'trail';
  readonly art: SpellArt;
  readonly spacing: number;
  readonly life: number;
  readonly jitter: number;
  readonly rise: number;
}
export interface SpellMotesLayer extends LayerBase {
  readonly kind: 'motes';
  readonly count: number;
  readonly life: number;
  /** All at once instead of a steady stream. */
  readonly burst?: boolean;
  /** Distance from the place at birth and at the end. */
  readonly radius: readonly [number, number];
  /** Height of the ring as a part of its width; .5 lies on the ground. */
  readonly squash?: number;
  /** Turns while living. */
  readonly swirl?: number;
  /** Pixels upwards at the end of life; negative falls. */
  readonly rise?: number;
  /** Height of a hop between birth and end. */
  readonly hop?: number;
  readonly sway?: number;
  /** Only within this half angle round the flight direction; negative = away from it. */
  readonly cone?: number;
  /** Ramp index at birth and at the end. */
  readonly tone: readonly [number, number];
  /** Native pixels at birth and at the end. */
  readonly size: readonly [number, number];
  readonly look?: 'dot' | 'star' | 'streak';
  /** Born on every cell of the target area instead of at one point. */
  readonly cells?: boolean;
}
/** A jagged line that is drawn anew every few ticks. */
export interface SpellArcLayer extends LayerBase {
  readonly kind: 'arc';
  readonly end: SpellPlace;
  readonly endDx?: number;
  readonly endDy?: number;
  readonly bend: number;
  readonly every: number;
  readonly width: number;
  readonly branches: number;
  /** Goes on from `end` to each cell of the view in turn, this many ticks apart: a bolt that jumps. */
  readonly hop?: number;
  readonly tone: readonly [number, number];
}
/** One drawing on every cell of the target area, each a little later than the one before. */
export interface SpellCellsLayer extends LayerBase {
  readonly kind: 'cells';
  readonly art: SpellArt;
  readonly stagger: number;
  readonly life: number;
  /** Repeats until `to`; each time at another spot of the cell. */
  readonly repeat?: number;
  /** Each cell this many ticks after the one before, instead of all in a jumble. */
  readonly inTurn?: number;
  /** Only every other cell: the even or the odd ones, so that neighbours can have art of their own. */
  readonly half?: 0 | 1;
  /** This many of them on each cell, each in its own time. */
  readonly lanes?: number;
  readonly scatter: number;
}
export type SpellLayer = SpellSpriteLayer | SpellTrailLayer | SpellMotesLayer | SpellArcLayer | SpellCellsLayer;

export interface SpellLight {
  readonly phase: SpellPhase;
  readonly at: SpellPlace;
  readonly dx?: number;
  readonly dy?: number;
  /** On this cell of the view instead of at the place. */
  readonly cell?: number;
  readonly colour: readonly [number, number, number];
  readonly tiles: number;
  /** tick, strength, tick, strength ... within the phase. 1 is a torch, above 1 is a flash. */
  readonly curve: readonly number[];
  readonly flicker?: number;
  /** Shines with the last value until the spell goes, or begins when it goes. */
  readonly span?: 'stays' | 'goes';
  /** On each strike of the view, in its own time. */
  readonly strikes?: boolean;
  /** Counts as a bright flash: at most three a second are shown, and none with reduced flashes. */
  readonly flash?: boolean;
  /** Swallows light instead of giving it. */
  readonly dark?: boolean;
}
export interface SpellEffect {
  /** How long it gathers, if that is not the usual time of a spell. Motes that would outlive the gathering are not born. */
  readonly chargeTicks?: number;
  readonly id: string;
  readonly ramp: SpellRamp;
  readonly path: 'straight' | 'lob' | 'none';
  /** Height above the ground of the point that is hit, and of the top of a lob. */
  readonly aimLift: number;
  readonly lobLift?: number;
  /** Where the path begins; the tip if not said. */
  readonly start?: 'tip' | 'caster';
  /** It goes on from one creature to the next: they are the cells of the view. */
  readonly jumps?: boolean;
  /** It goes on from one friend to the next: these are the cells of the view. */
  readonly friends?: boolean;
  /** Its place walks about while it stays; `hit` is a blow that it gives. */
  readonly roams?: boolean;
  /** It lies on whole tiles, which the cast names one after the other: they are the cells of the view. */
  readonly tiles?: boolean;
  /** It falls in strikes, each at its own place and time. */
  readonly strikes?: boolean;
  /** Some of it is shown for as long as the row lasts. */
  readonly stays?: boolean;
  /** How the target is marked while the spell gathers: one spot, a square of tiles, a ring as wide as the spell reaches,
   * or a line across the way. */
  readonly aim?: 'point' | 'area' | 'ring' | 'line';
  readonly layers: readonly SpellLayer[];
  readonly lights: readonly SpellLight[];
  /** Ticks after the impact, or after the time that it stays, until the last trace is gone. */
  readonly after: number;
}

export interface SpellPoint { x: number; y: number }
/** One cast as the painter sees it. The stage owns these and uses them again. Points are projected world pixels. */
export interface SpellView {
  id: number;
  effect: SpellEffect;
  tick: number;
  start: number;
  /** -1 = not yet. */
  release: number;
  impact: number;
  cancelled: number;
  ended: number;
  /** When it last took a blow. */
  hit: number;
  /** How long the cast gathers, and how long it stays after the impact. */
  charge: number;
  stay: number;
  /** World pixels round the middle, for a ring. */
  reach: number;
  wide: boolean;
  /** Which way something looks that goes about, and whether it walks. */
  heading: -1 | 1;
  walking: boolean;
  readonly places: Readonly<Record<SpellPlace, SpellPoint>>;
  /** x, y of each cell that is touched. */
  readonly cells: Float32Array;
  /** For strikes: ticks after the impact at which each begins. */
  readonly cellAt: Float32Array;
  cellCount: number;
}
export const MAX_SPELL_CELLS = 25;
export function createSpellView(effect: SpellEffect): SpellView {
  const point = (): SpellPoint => ({ x: 0, y: 0 });
  return { id: 0, effect, tick: 0, start: 0, release: -1, impact: -1, cancelled: -1, ended: -1, hit: -1, charge: SPELL_CHARGE_TICKS, stay: 0, reach: 0, wide: false, heading: 1, walking: false,
    places: { tip: point(), origin: point(), head: point(), aim: point(), ground: point(), caster: point(), target: point(), follower: point() },
    cells: new Float32Array(MAX_SPELL_CELLS * 2), cellAt: new Float32Array(MAX_SPELL_CELLS), cellCount: 0 };
}
/** Ticks since the phase began, or -1 while it is not running. */
export function spellPhaseTime(view: SpellView, phase: SpellPhase): number {
  const { tick, start, release, impact, cancelled, ended } = view;
  const released = release >= 0 && tick >= release;
  switch (phase) {
    case 'charge': return released || cancelled >= 0 || tick < start ? -1 : tick - start;
    case 'cancel': return cancelled >= 0 && tick >= cancelled ? tick - cancelled : -1;
    case 'release': return released ? tick - release : -1;
    case 'flight': return released && (impact < 0 || tick < impact) ? tick - release : -1;
    case 'impact': return released && impact >= 0 && tick >= impact && (ended < 0 || tick < ended) ? tick - impact : -1;
    case 'hit': return view.hit >= 0 && tick >= view.hit && ended < 0 ? tick - view.hit : -1;
    case 'end': return ended >= 0 && tick >= ended ? tick - ended : -1;
  }
}
/** Places the head on its way. Call it after `origin`, `aim` and the times are set. */
export function placeSpellHead(view: SpellView): void {
  const { release, impact, tick } = view;
  const p = release < 0 || tick < release ? 0 : impact <= release ? 1 : Math.min(1, (tick - release) / (impact - release));
  pathPoint(view, p, view.places.head);
}
function pathPoint(view: SpellView, p: number, out: SpellPoint): void {
  const { origin, aim } = view.places, { path, lobLift = 0 } = view.effect;
  const end = path === 'lob' ? aim.y - lobLift : aim.y;
  out.x = origin.x + (aim.x - origin.x) * p;
  // A lob leaves steeply and arrives flat at its height.
  out.y = path === 'lob' ? origin.y + (end - origin.y) * (1 - (1 - p) ** 2) : origin.y + (end - origin.y) * p;
}

// ---- chance: the same for every viewer, without a string or an object -------------------------------------------------
export function spellChance(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul((c | 0) + 0x165667b1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// ---- drawings: every frame is painted once, then copied ---------------------------------------------------------------
interface Strip { readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D; readonly done: Uint8Array; readonly density: number; bytes: number; used: number; revision: number }
/** Paints frames when they are first needed, a few per picture, and forgets the drawings that nobody used for longest. */
export class SpellArtCache {
  private readonly strips = new Map<SpellArt, Map<SpellRamp, [Strip | undefined, Strip | undefined]>>();
  private bytes = 0;
  private clock = 0;
  private left = 0;
  baked = 0;
  constructor(private readonly perFrame = 6, private readonly budget = 6 * 1024 * 1024) {}
  beginFrame(): void { this.clock += 1; this.left = this.perFrame; }
  get retainedBytes(): number { return this.bytes; }
  clear(): void { for (const ramps of this.strips.values()) for (const pair of ramps.values()) for (const strip of pair) if (strip) strip.canvas.width = strip.canvas.height = 0; this.strips.clear(); this.bytes = 0; }
  /** The strip with this frame painted, or the nearest earlier frame while this picture has painted enough. */
  frame(art: SpellArt, ramp: SpellRamp, density: 1 | 2, frame: number): { readonly canvas: HTMLCanvasElement; readonly frame: number } | null {
    let ramps = this.strips.get(art); if (ramps === undefined) this.strips.set(art, ramps = new Map());
    let pair = ramps.get(ramp); if (pair === undefined) ramps.set(ramp, pair = [undefined, undefined]);
    let strip = pair[density - 1];
    if (strip === undefined) {
      const canvas = document.createElement('canvas');
      canvas.width = art.width * art.frames * density; canvas.height = art.height * density;
      const context = canvas.getContext('2d'); if (context === null) return null;
      if (density > 1) markCanvasDensity(canvas, density);
      strip = { canvas, context, done: new Uint8Array(art.frames), density, bytes: canvas.width * canvas.height * 4, used: 0, revision: 0 };
      pair[density - 1] = strip; this.bytes += strip.bytes; this.trim(strip);
    }
    strip.used = this.clock;
    if (strip.done[frame] === 0) {
      if (this.left > 0) { this.left -= 1; this.baked += 1; bake(art, ramp, strip, frame); }
      else { while (frame > 0 && strip.done[frame] === 0) frame -= 1; if (strip.done[frame] === 0) return null; }
    }
    found.canvas = strip.canvas; found.frame = frame; return found;
  }
  private trim(keep: Strip): void {
    while (this.bytes > this.budget) {
      let oldest: Strip | undefined, home: [Strip | undefined, Strip | undefined] | undefined;
      for (const ramps of this.strips.values()) for (const pair of ramps.values()) for (const strip of pair)
        if (strip && strip !== keep && strip.used < this.clock && (oldest === undefined || strip.used < oldest.used)) { oldest = strip; home = pair; }
      if (oldest === undefined || home === undefined) return;
      this.bytes -= oldest.bytes; oldest.canvas.width = oldest.canvas.height = 0; home[oldest.density - 1] = undefined;
    }
  }
}
const found: { canvas: HTMLCanvasElement; frame: number } = { canvas: null as unknown as HTMLCanvasElement, frame: 0 };
const packed = new WeakMap<SpellRamp, Uint32Array>();
function rampBytes(ramp: SpellRamp): Uint32Array {
  let list = packed.get(ramp);
  if (list === undefined) packed.set(ramp, list = Uint32Array.from(ramp, (hex) => parseInt(hex.slice(1), 16)));
  return list;
}
function bake(art: SpellArt, ramp: SpellRamp, strip: Strip, frame: number): void {
  const { density, context } = strip, w = art.width * density, h = art.height * density;
  const image = context.createImageData(w, h), { data } = image, colours = rampBytes(ramp), p = frame / art.frames;
  for (let j = 0, at = 0; j < h; j += 1) for (let i = 0; i < w; i += 1, at += 4) {
    const x = (i + .5) / density - art.anchorX, y = (j + .5) / density - art.anchorY;
    let rgb: number;
    if (art.colour !== undefined) rgb = art.colour(x, y, p, frame);
    else { const tone = art.shade!(x, y, p, frame); rgb = tone < 0 ? -1 : colours[Math.min(colours.length - 1, Math.floor(tone))]!; }
    if (rgb < 0) continue;
    data[at] = rgb >> 16; data[at + 1] = rgb >> 8 & 255; data[at + 2] = rgb & 255; data[at + 3] = 255;
  }
  context.putImageData(image, frame * w, 0);
  strip.done[frame] = 1; strip.revision += 1; markCanvasRevision(strip.canvas, strip.revision);
}

// ---- painting ---------------------------------------------------------------------------------------------------------
export interface SpellCamera { x: number; y: number; scale: number }
export interface SpellPaintOptions {
  /** No drifting, swirling and repeated movement. The bolt, the hit and the marks stay. */
  readonly calm: boolean;
  /** How many loose motes this picture may still draw. The painter counts it down. */
  motes: number;
  /** How far the ground of lit layers is lifted on the screen, for light that is worked out per piece of ground. */
  lift?: number;
}
/** Loose motes in one picture, for all casts together. Shapes and heads are never left out. */
export const SPELL_MOTE_BUDGET = 640;

export class SpellPainter {
  private lit = false;
  private lift = 0;
  constructor(readonly art = new SpellArtCache()) {}
  /** Whether anything of this view lies at that depth now. */
  has(view: SpellView, depth: SpellDepth, lit: boolean, options: SpellPaintOptions): boolean {
    for (const layer of view.effect.layers) if (layer.depth === depth && (layer.lit === true) === lit && layerTime(view, layer, options) >= 0) return true;
    return false;
  }
  paint(context: CanvasRenderingContext2D, view: SpellView, depth: SpellDepth, lit: boolean, camera: SpellCamera, options: SpellPaintOptions): void {
    const density = worldDetailScale(context) > 1 ? 2 : 1, light = lit ? receiverColor(context) : undefined; this.lit = lit; this.lift = options.lift ?? 0;
    for (const layer of view.effect.layers) {
      if (layer.depth !== depth || (layer.lit === true) !== lit) continue;
      const place = view.places[layer.at], x = place.x + (layer.dx ?? 0), y = place.y + (layer.dy ?? 0), ramp = layer.ramp ?? view.effect.ramp;
      if (layer.strikes !== undefined) {
        for (let cell = 0; cell < view.cellCount; cell += 1) {
          const t = layerTime(view, layer, options, cell); if (t < 0) continue;
          const cellX = view.cells[cell * 2]!, cellY = view.cells[cell * 2 + 1]!, own = layer.strikes === 'cell';
          if (layer.kind === 'arc') { context.globalAlpha = layer.alpha ?? 1; this.arc(context, view, layer, t, x + (cellX - place.x) * .5, y, ramp, camera, density, options, cellX, cellY, cell); }
          else if (own) this.layer(context, view, layer, t, cellX + (layer.dx ?? 0), cellY + (layer.dy ?? 0), ramp, light, camera, density, options, cell); else this.layer(context, view, layer, t, x, y, ramp, light, camera, density, options, cell);
        }
        continue;
      }
      const t = layerTime(view, layer, options); if (t >= 0) this.layer(context, view, layer, t, x, y, ramp, light, camera, density, options, 0);
    }
    context.globalAlpha = 1;
  }
  private layer(context: CanvasRenderingContext2D, view: SpellView, layer: SpellLayer, t: number, x: number, y: number, ramp: SpellRamp, light: RgbColor | undefined, camera: SpellCamera, density: 1 | 2, options: SpellPaintOptions, strike: number): void {
    context.globalAlpha = layer.alpha ?? 1;
    switch (layer.kind) {
      case 'sprite': this.sprite(context, view, layer, t, x, y, ramp, camera, density); break;
      case 'trail': this.trail(context, view, layer, t, ramp, camera, density); break;
      case 'motes': this.motes(context, view, layer, t, x, y, light === undefined ? ramp : litRamp(ramp, light), camera, density, options, strike * 977); break;
      case 'arc': { const end = view.places[layer.end]; this.arc(context, view, layer, t, x, y, ramp, camera, density, options, end.x, end.y, 0); break; }
      case 'cells': this.cells(context, view, layer, t, ramp, camera, density); break;
    }
  }
  private draw(context: CanvasRenderingContext2D, art: SpellArt, ramp: SpellRamp, frame: number, x: number, y: number, camera: SpellCamera, density: 1 | 2): void {
    const strip = this.art.frame(art, ramp, density, Math.max(0, Math.min(art.frames - 1, Math.floor(frame)))); if (strip === null) return;
    const { scale } = camera;
    // World and camera are rounded apart, as for every figure, so both share one pixel grid.
    const left = Math.round(x * scale) - Math.round(camera.x * scale) - art.anchorX * scale, top = Math.round(y * scale) - Math.round(camera.y * scale) - art.anchorY * scale;
    if (this.lit) {
      const own = { image: strip.canvas, x: strip.frame * art.width, y: 0, width: art.width, height: art.height }, source = groundSpriteSource(context, receiverFrameSource(context, own), x - art.anchorX, y + this.lift - art.anchorY);
      context.drawImage(source.image, source.x, source.y, source.width, source.height, left, top, art.width * scale, art.height * scale);
    } else context.drawImage(strip.canvas, strip.frame * art.width, 0, art.width, art.height, left, top, art.width * scale, art.height * scale);
  }
  private sprite(context: CanvasRenderingContext2D, view: SpellView, layer: SpellSpriteLayer, t: number, x: number, y: number, ramp: SpellRamp, camera: SpellCamera, density: 1 | 2): void {
    const art = 'id' in layer.art ? layer.art : layer.art[view.wide ? 1 : 0], from = layerFrom(view, layer), to = layerTo(view, layer);
    const { origin, aim } = view.places;
    const half = art.frames / 2, frame = layer.sides ? (view.heading < 0 ? half : 0) + (layer.every === undefined ? Math.min(half - 1, (t - from) / Math.max(.001, to - from) * half) : Math.floor((t - from) / layer.every) % half) : layer.turn ? Math.round(Math.atan2(aim.y - origin.y, aim.x - origin.x) / (Math.PI * 2) * art.frames + art.frames) % art.frames : layer.every === undefined ? (t - from) / Math.max(.001, to - from) * art.frames : Math.floor((t - from) / layer.every + view.id) % art.frames;
    const alpha = (layer.alpha ?? 1) * (layer.fade === undefined ? 1 : Math.min(1, Math.ceil((to - t) / layer.fade * 4) / 4));
    if (alpha <= 0) return;
    context.globalAlpha = alpha; this.draw(context, art, ramp, frame, x, y, camera, density); context.globalAlpha = 1;
  }
  private trail(context: CanvasRenderingContext2D, view: SpellView, layer: SpellTrailLayer, t: number, ramp: SpellRamp, camera: SpellCamera, density: 1 | 2): void {
    const { origin, aim } = view.places, flight = Math.max(.001, view.impact - view.release), length = Math.hypot(aim.x - origin.x, aim.y - origin.y);
    const speed = Math.max(.001, length / flight), count = Math.floor(length / layer.spacing);
    const newest = Math.min(count, Math.floor(t * speed / layer.spacing)), oldest = Math.max(0, Math.ceil((t - layer.life) * speed / layer.spacing));
    for (let i = oldest; i <= newest; i += 1) {
      const along = i * layer.spacing, age = (t - along / speed) / layer.life; if (age < 0 || age >= 1) continue;
      pathPoint(view, Math.min(1, along / Math.max(1, length)), scratch);
      const side = (spellChance(view.id, i, 3) - .5) * layer.jitter, drift = age * layer.rise * (.6 + spellChance(view.id, i, 4) * .8);
      this.draw(context, layer.art, ramp, age * layer.art.frames, scratch.x + side, scratch.y + (spellChance(view.id, i, 5) - .5) * layer.jitter - drift, camera, density);
    }
  }
  private motes(context: CanvasRenderingContext2D, view: SpellView, layer: SpellMotesLayer, t: number, x: number, y: number, ramp: SpellRamp, camera: SpellCamera, density: 1 | 2, options: SpellPaintOptions, more = 0): void {
    const { count, life, burst, radius, squash = 1, swirl = 0, rise = 0, hop = 0, sway = 0, cone, tone, size, look, cells } = layer;
    const from = layerFrom(view, layer), last = layerTo(view, layer) - life, { scale } = camera, unit = scale / density;
    const heading = cone === undefined ? 0 : Math.atan2(view.places.aim.y - view.places.origin.y, view.places.aim.x - view.places.origin.x) + (cone < 0 ? Math.PI : 0);
    const baseX = Math.round(x * scale) - Math.round(camera.x * scale), baseY = Math.round(y * scale) - Math.round(camera.y * scale);
    for (let i = 0; i < count && options.motes > 0; i += 1) {
      // A stream: each mote starts again when its life is over, at its own moment.
      const offset = burst ? 0 : i / count * life, turn = burst ? 0 : Math.floor((t - from - offset) / life), born = from + offset + turn * life;
      if (turn < 0 || born > last + .001 && !burst) continue;
      const age = (t - born) / (burst ? life * (.6 + .4 * spellChance(view.id, i, 9)) : life); if (age < 0 || age >= 1) continue;
      const seed = i + turn * 131 + more, a = spellChance(view.id, seed, 1), b = spellChance(view.id, seed, 2), c = spellChance(view.id, seed, 7);
      const angle = (cone === undefined ? a * Math.PI * 2 : heading + (a - .5) * 2 * Math.abs(cone)) + swirl * age * Math.PI * 2;
      const reach = radius[0] * (radius[1] < radius[0] ? .7 + b * .3 : b) + (radius[1] * (.45 + b * .55) - radius[0] * (radius[1] < radius[0] ? .7 + b * .3 : b)) * (radius[1] < radius[0] ? age * age : 1 - (1 - age) ** 2);
      let u = Math.cos(angle) * reach + (sway === 0 ? 0 : Math.sin(age * 5 + c * 6.3) * sway), v = Math.sin(angle) * reach * squash - rise * age * (.6 + c * .6) - hop * (.5 + c * .7) * 4 * age * (1 - age);
      if (cells) { if (view.cellCount === 0) return; const cell = seed % view.cellCount; u += view.cells[cell * 2]! - x; v += view.cells[cell * 2 + 1]! - y; }
      const px = baseX + Math.round(Math.round(u * density) * unit), py = baseY + Math.round(Math.round(v * density) * unit);
      const shade = Math.max(0, Math.min(ramp.length - 1, Math.round(tone[0] + (tone[1] - tone[0]) * age))), wide = Math.max(1, Math.round((size[0] + (size[1] - size[0]) * age) * density)), side = Math.max(1, Math.round(wide * unit));
      context.fillStyle = ramp[shade]!; options.motes -= 1;
      if (look === 'streak') context.fillRect(px, py - side * 2, side, side * 4);
      else if (look === 'star') { const arm = Math.max(1, Math.round(side * (1.5 - Math.abs(age - .5) * 2))), thin = Math.max(1, Math.round(unit)); context.fillRect(px - arm, py, arm * 2 + thin, thin); context.fillRect(px, py - arm, thin, arm * 2 + thin); }
      else context.fillRect(px - (side >> 1), py - (side >> 1), side, side);
    }
  }
  private arc(context: CanvasRenderingContext2D, view: SpellView, layer: SpellArcLayer, t: number, x: number, y: number, ramp: SpellRamp, camera: SpellCamera, density: 1 | 2, options: SpellPaintOptions, endX: number, endY: number, strike: number): void {
    const x2 = endX + (layer.endDx ?? 0), y2 = endY + (layer.endDy ?? 0), turn = (options.calm ? 0 : Math.floor(t / layer.every)) + strike * 31;
    this.jagged(context, x, y, x2, y2, layer.bend, layer.width, ramp, layer.tone, view.id * 7 + turn, camera, density);
    if (layer.hop !== undefined) for (let k = 0, fromX = x2, fromY = y2; k < view.cellCount && t >= (layer.from ?? 0) + (k + 1) * layer.hop; k += 1) {
      const toX = view.cells[k * 2]! + (layer.endDx ?? 0), toY = view.cells[k * 2 + 1]! + (layer.endDy ?? 0);
      this.jagged(context, fromX, fromY, toX, toY, layer.bend, layer.width, ramp, layer.tone, view.id * 7 + turn + 200 + k, camera, density); fromX = toX; fromY = toY;
    }
    const length = Math.hypot(x2 - x, y2 - y);
    for (let k = 0; k < layer.branches; k += 1) {
      const p = .2 + spellChance(view.id + turn, k, 21) * .55, side = spellChance(view.id + turn, k, 22) - .5, reach = length * (.12 + spellChance(view.id + turn, k, 23) * .16);
      const angle = Math.atan2(y2 - y, x2 - x) + Math.sign(side) * (.5 + Math.abs(side) * 1.1);
      const bx = x + (x2 - x) * p + bendAt(p, layer.bend, view.id * 7 + turn, x, y, x2, y2, 0), by = y + (y2 - y) * p + bendAt(p, layer.bend, view.id * 7 + turn, x, y, x2, y2, 1);
      this.jagged(context, bx, by, bx + Math.cos(angle) * reach, by + Math.sin(angle) * reach, layer.bend * .5, layer.width * .5, ramp, layer.tone, view.id * 7 + turn + k + 50, camera, density);
    }
  }
  /** Two passes of square steps: a dark, wide one and a bright, thin one. */
  private jagged(context: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number, bend: number, width: number, ramp: SpellRamp, tone: readonly [number, number], seed: number, camera: SpellCamera, density: 1 | 2): void {
    const { scale } = camera, unit = scale / density, length = Math.hypot(x2 - x, y2 - y), steps = Math.max(2, Math.ceil(length * density));
    const left = Math.round(camera.x * scale), top = Math.round(camera.y * scale);
    for (let pass = 0; pass < 2; pass += 1) {
      const wide = Math.max(1, Math.round((pass === 0 ? width + 1 : width) * density)), side = Math.max(1, Math.round(wide * unit));
      context.fillStyle = ramp[tone[pass]!]!;
      for (let i = 0; i <= steps; i += 1) {
        const p = i / steps, u = x + (x2 - x) * p + bendAt(p, bend, seed, x, y, x2, y2, 0), v = y + (y2 - y) * p + bendAt(p, bend, seed, x, y, x2, y2, 1);
        context.fillRect(Math.round(Math.round(u * density) * unit) - left - (side >> 1), Math.round(Math.round(v * density) * unit) - top - (side >> 1), side, side);
      }
    }
  }
  private cells(context: CanvasRenderingContext2D, view: SpellView, layer: SpellCellsLayer, t: number, ramp: SpellRamp, camera: SpellCamera, density: 1 | 2): void {
    const from = layerFrom(view, layer), to = layerTo(view, layer), { repeat, lanes = 1 } = layer, life = layer.life + (layer.span === 'stays' && repeat === undefined ? view.stay : 0);
    for (let n = 0; n < view.cellCount * lanes; n += 1) {
      const i = n % view.cellCount; if (layer.half !== undefined && i % 2 !== layer.half) continue;
      const wait = from + (layer.inTurn === undefined ? spellChance(view.id, n, 31) * layer.stagger : i * layer.inTurn), turn = repeat === undefined ? 0 : Math.floor((t - wait) / repeat); if (t < wait || turn < 0) continue;
      const born = wait + turn * (repeat ?? 0), age = (t - born) / life; if (age >= 1 || born + life > to + .001) continue;
      const x = view.cells[i * 2]! + (spellChance(view.id + turn, n, 32) - .5) * layer.scatter + (layer.dx ?? 0), y = view.cells[i * 2 + 1]! + (spellChance(view.id + turn, n, 33) - .5) * layer.scatter + (layer.dy ?? 0);
      this.draw(context, layer.art, ramp, age * layer.art.frames, x, y, camera, density);
    }
  }
}
const scratch: SpellPoint = { x: 0, y: 0 };
const litRamps = new WeakMap<SpellRamp, Map<number, SpellRamp>>();
/** A ramp as it looks in that light, in 16 steps of each colour. */
function litRamp(ramp: SpellRamp, light: RgbColor): SpellRamp {
  const r = light.r >> 4, g = light.g >> 4, b = light.b >> 4, key = r << 8 | g << 4 | b; let known = litRamps.get(ramp); if (known === undefined) litRamps.set(ramp, known = new Map());
  let out = known.get(key);
  if (out === undefined) {
    if (known.size >= 64) known.clear();
    const dim = (value: number, by: number): string => Math.round(value * by / 15).toString(16).padStart(2, '0');
    known.set(key, out = Array.from(rampBytes(ramp), rgb => `#${dim(rgb >> 16, r)}${dim(rgb >> 8 & 255, g)}${dim(rgb & 255, b)}`));
  }
  return out;
}
/** Sideways step of a jagged line: five to nine corners, joined by straight pieces, zero at both ends. */
function bendAt(p: number, bend: number, seed: number, x: number, y: number, x2: number, y2: number, axis: 0 | 1): number {
  const length = Math.hypot(x2 - x, y2 - y) || 1, corners = Math.max(3, Math.min(14, Math.round(length / 14))), at = p * corners, k = Math.floor(at), f = at - k;
  const side = (n: number): number => n <= 0 || n >= corners ? 0 : (spellChance(seed, n, 41) - .5) * 2 * bend;
  const step = side(k) * (1 - f) + side(k + 1) * f;
  return axis === 0 ? -(y2 - y) / length * step : (x2 - x) / length * step;
}
function phaseLength(view: SpellView, phase: SpellPhase): number {
  switch (phase) {
    case 'charge': return view.release >= 0 ? view.release - view.start : view.effect.chargeTicks ?? view.charge;
    case 'flight': return Math.max(0, view.impact - view.release);
    case 'impact': case 'release': return view.effect.after + view.stay;
    case 'cancel': case 'hit': case 'end': return SPELL_END_TICKS;
  }
}
/** Most casts gather for this many ticks. */
export const SPELL_CHARGE_TICKS = 6;
/** A blow that something gives which goes about. */
export const STRIDE_TICKS = 9;
/** The longest a cancelled or a taken away spell needs to go out. */
export const SPELL_END_TICKS = 14;
const layerFrom = (view: SpellView, layer: SpellLayer): number => (layer.span === 'goes' ? view.stay : 0) + (layer.from ?? 0);
const layerTo = (view: SpellView, layer: SpellLayer): number => layer.to === undefined ? phaseLength(view, layer.phase) : (layer.span === undefined ? 0 : view.stay) + layer.to;
/** Ticks within the phase, or within that strike, or -1 while the layer is not shown. */
function layerTime(view: SpellView, layer: SpellLayer, options: SpellPaintOptions, strike = -1): number {
  if (options.calm && layer.decorative || layer.gait !== undefined && (layer.gait === 'walk' !== view.walking || view.hit >= 0 && view.tick - view.hit < STRIDE_TICKS)) return -1;
  let t = spellPhaseTime(view, layer.phase);
  // What was shed under way still burns out after the hit.
  if (layer.kind === 'trail' && layer.phase === 'flight') { t = spellPhaseTime(view, 'release'); if (t < 0 || view.impact < 0 || t > view.impact - view.release + layer.life) return -1; return t; }
  if (layer.strikes !== undefined && t >= 0) {
    if (strike < 0) { for (let cell = 0; cell < view.cellCount; cell += 1) if (layerTime(view, layer, options, cell) >= 0) return t; return -1; }
    t -= view.cellAt[strike]!;
  }
  return t < layerFrom(view, layer) || layer.to !== undefined && t >= layerTo(view, layer) ? -1 : t;
}

// ---- light ------------------------------------------------------------------------------------------------------------
/** Value of a `tick, value, tick, value` curve; 0 outside of it. */
export function spellCurve(curve: readonly number[], t: number): number {
  const last = curve.length - 2; if (t < curve[0]! || t > curve[last]!) return 0;
  for (let i = 0; i < last; i += 2) {
    const a = curve[i]!, b = curve[i + 2]!; if (t > b) continue;
    return curve[i + 1]! + (curve[i + 3]! - curve[i + 1]!) * (b === a ? 1 : (t - a) / (b - a));
  }
  return curve[last + 1]!;
}
