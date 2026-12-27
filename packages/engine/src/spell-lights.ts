import type { PointLight, RgbColor } from './lighting.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { spellChance, spellCurve, spellPhaseTime, type SpellCamera, type SpellLight, type SpellView } from './spell-effects.js';

/** Lights of spells in one picture, for all casts together. A flood costs by its area, so this bounds the whole price. */
export const MAX_SPELL_LIGHTS = 8;
/** Pools of darkness in one picture. */
export const MAX_SPELL_SHADES = 4;
/** WCAG 2.3.1: no more than three flashes in any second. */
export const MAX_FLASHES_PER_SECOND = 3;
const SECOND = 20;

/** Lets the first three flashes of any second through; the others only glow. The answer for one flash never changes. */
export class SpellFlashGate {
  private readonly casts = new Float64Array(24);
  private readonly ticks = new Float64Array(24).fill(-1e9);
  private readonly shown = new Uint8Array(24);
  private next = 0;
  allows(key: number, tick: number): boolean {
    let recent = 0;
    for (let i = 0; i < this.casts.length; i += 1) {
      if (this.casts[i] === key && Math.abs(this.ticks[i]! - tick) < SECOND * 4) return this.shown[i] === 1;
      if (this.shown[i] === 1 && Math.abs(tick - this.ticks[i]!) < SECOND) recent += 1;
    }
    const allowed = recent < MAX_FLASHES_PER_SECOND;
    this.casts[this.next] = key; this.ticks[this.next] = tick; this.shown[this.next] = allowed ? 1 : 0; this.next = (this.next + 1) % this.casts.length;
    return allowed;
  }
  clear(): void { this.casts.fill(0); this.ticks.fill(-1e9); this.shown.fill(0); }
}
interface Mutable { worldX: number; worldY: number; receiverDirectionWorldY: number; radiusTiles: number; color: RgbColor; strengthPerMille: number; intensityPerMille: number; profile: 'steady'; elevationLayer: number }
interface Candidate extends Mutable { rank: number; glow: number; dark: boolean; colour: SpellLight['colour'] | null }
const colours = new WeakMap<SpellLight['colour'], RgbColor>();
const rgb = (colour: SpellLight['colour']): RgbColor => { let value = colours.get(colour); if (value === undefined) colours.set(colour, value = { r: colour[0], g: colour[1], b: colour[2] }); return value; };

export interface SpellLightOptions {
  /** Reduced flashes: no flash and no flicker; a light swells and fades instead. */
  readonly calm: boolean;
  /** Middle of the view, in projected world pixels. */
  readonly centreX: number;
  readonly centreY: number;
  /** Height of the ground on which the lit thing stands. */
  readonly elevation: number;
  /** The viewer's own casts come first. */
  readonly own: boolean;
}
/** Collects the lights of all casts, keeps the most important and hands them to the game's own light system. */
export class SpellLights {
  readonly gate = new SpellFlashGate();
  private readonly pool: Candidate[] = Array.from({ length: MAX_SPELL_LIGHTS + MAX_SPELL_SHADES }, () => ({ worldX: 0, worldY: 0, receiverDirectionWorldY: 0, radiusTiles: 0,
    color: { r: 0, g: 0, b: 0 }, strengthPerMille: 0, intensityPerMille: 1000, profile: 'steady', elevationLayer: 0, rank: 0, glow: 0, dark: false, colour: null }));
  count = 0;
  shades = 0;
  /** How many wanted to shine; for the debug panel and the cost test. */
  wanted = 0;
  begin(): void { this.count = this.shades = this.wanted = 0; }
  add(view: SpellView, options: SpellLightOptions): void {
    const { lights } = view.effect;
    for (let i = 0; i < lights.length; i += 1) {
      const light = lights[i]!, t = spellPhaseTime(view, light.phase); if (t < 0) continue;
      if (light.strikes) for (let cell = 0; cell < view.cellCount; cell += 1) this.shine(view, light, i, t - view.cellAt[cell]!, cell, options);
      else this.shine(view, light, i, light.span === 'goes' ? t - view.stay : light.span === 'stays' && t < view.stay ? Math.min(t, light.curve[light.curve.length - 2]!) : t, light.cell, options);
    }
  }
  private shine(view: SpellView, light: SpellLight, i: number, t: number, cell: number | undefined, options: SpellLightOptions): void {
    let strength = spellCurve(light.curve, t); if (strength <= .02) return;
    // Without its flash a light still answers the hit, but only as bright as a torch and rising over a few ticks.
    if (light.flash && (options.calm || !this.gate.allows(view.id * 1024 + (light.strikes ? cell! + 1 : 0) * 32 + i, view.tick - t))) strength = Math.min(strength, .8) * Math.min(1, (t + 1) / 4);
    if (light.flicker && !options.calm) strength *= 1 - light.flicker * spellChance(view.id, Math.floor(view.tick / 2), i);
    const place = view.places[light.at]; if (cell !== undefined && cell >= view.cellCount) return;
    const x = (cell === undefined ? place.x : view.cells[cell * 2]!) + (light.dx ?? 0), y = (cell === undefined ? place.y : view.cells[cell * 2 + 1]!) + (light.dy ?? 0); this.wanted += 1;
    // The row on which the light stands. What stands there or behind it is lit from the front: the caster by the staff, the victim by the blast.
    const { caster, ground } = view.places, p = light.at === 'head' && view.impact > view.release ? Math.max(0, Math.min(1, (view.tick - view.release) / (view.impact - view.release))) : light.at === 'aim' || light.at === 'ground' || light.at === 'target' ? 1 : 0;
    const row = Math.round(cell === undefined ? caster.y + (ground.y - caster.y) * p : view.cells[cell * 2 + 1]!) + (p === 1 && view.effect.aim === 'area' ? view.wide ? 44 : 28 : 12);
    // Whole pixels: a light that hovers in place leaves the prepared light field alone.
    const far = Math.hypot(x - options.centreX, y - options.centreY) / 16;
    this.offer(light, Math.round(x), Math.round(y), row, strength, (options.own ? 100 : 0) + (light.flash ? 3 : 0) + light.tiles * Math.min(1.3, strength) - far * .35, options);
  }
  private offer(light: SpellLight, x: number, y: number, row: number, strength: number, rank: number, options: SpellLightOptions): void {
    const dark = light.dark === true, first = dark ? MAX_SPELL_LIGHTS : 0, used = dark ? this.shades : this.count, room = dark ? MAX_SPELL_SHADES : MAX_SPELL_LIGHTS;
    let slot = -1;
    // Many bolts on one target are one light: the brighter one, for a cast may fade while the state it left still shines.
    for (let i = first; i < first + used; i += 1) { const other = this.pool[i]!; if (other.colour === light.colour && Math.abs(other.worldX - x) < 14 && Math.abs(other.worldY - y) < 14) { rank = Math.max(rank, other.rank); if (other.glow * other.radiusTiles >= strength * light.tiles) { other.rank = rank; return; } slot = i; break; } }
    if (slot < 0 && used < room) { slot = first + used; if (dark) this.shades += 1; else this.count += 1; }
    if (slot < 0) { let least = rank; for (let i = first; i < first + used; i += 1) if (this.pool[i]!.rank < least) { least = this.pool[i]!.rank; slot = i; } }
    if (slot < 0) return;
    const out = this.pool[slot]!;
    out.worldX = x; out.worldY = y; out.receiverDirectionWorldY = row; out.radiusTiles = light.tiles; out.colour = light.colour; out.color = rgb(light.colour); out.rank = rank; out.dark = dark;
    // Up to 1 the pool grows; above it, only its heart gets brighter. The heart is always fully lit, because the glowing
    // drawing itself is dimmed by the same light layer as everything else.
    out.strengthPerMille = Math.round((.35 + Math.min(1, strength) * .65) * 40) * 25; out.intensityPerMille = 1400 + Math.round(Math.max(0, strength - 1) * 20) * 45;
    out.glow = strength; out.elevationLayer = options.elevation;
  }
  /** Adds the kept lights to the frame's own list. */
  pushTo(lights: PointLight[]): void { for (let i = 0; i < this.count; i += 1) lights.push(this.pool[i]!); }

  /**
   * After the light pass. The light system can only take darkness away, never add to full daylight, so by day a spell
   * would light nothing; a stepped, faint pool of its colour on top is seen at noon as well. Then the pools that swallow
   * light: they multiply the finished picture, in every lighting mode alike, for the price of one copied drawing each.
   * Firelight first takes some green and blue out of what it falls on: grass is so green that orange light alone turns it olive.
   */
  compose(context: CanvasRenderingContext2D, camera: SpellCamera, ambient: RgbColor, smooth: boolean): void {
    if (this.count + this.shades === 0) return;
    const day = (ambient.r * .3 + ambient.g * .59 + ambient.b * .11) / 255;
    context.save(); context.imageSmoothingEnabled = smooth;
    context.globalCompositeOperation = 'multiply';
    for (let i = 0; i < this.count; i += 1) { const light = this.pool[i]!; if (!isWarm(light.colour!)) continue; context.globalAlpha = Math.min(1, light.glow) * (1 - day * .22); drawSpellPool(context, camera, light, 'warmth'); }
    context.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.count; i += 1) { const light = this.pool[i]!; context.globalAlpha = Math.min(1, light.glow) * (.55 + day * .45); drawSpellPool(context, camera, light, 'glow'); }
    context.globalCompositeOperation = 'multiply';
    for (let i = MAX_SPELL_LIGHTS; i < MAX_SPELL_LIGHTS + this.shades; i += 1) { const light = this.pool[i]!; context.globalAlpha = Math.min(1, light.glow); drawSpellPool(context, camera, light, 'dark'); }
    context.restore();
  }
}

/** The same stepped pool for a spell in the scenery. Keep the colour tuple stable to share the cached disc. */
export function drawSpellPool(context: CanvasRenderingContext2D, camera: SpellCamera,
  light: Pick<Candidate, 'worldX' | 'worldY' | 'radiusTiles' | 'glow' | 'colour'>, kind: PoolKind): void {
  // The same 4 px grid as the light system, pinned to the world.
  const texels = Math.max(3, Math.round(light.radiusTiles * (kind === 'glow' ? 3 : 4) * Math.min(1.15, .55 + light.glow * .45))), disc = poolDisc(light.colour!, texels, kind); if (disc === null) return;
  const left = Math.round(light.worldX / 4) * 4 - texels * 4, top = Math.round(light.worldY / 4) * 4 - texels * 4, { scale } = camera, side = texels * 8;
  context.drawImage(disc, 0, 0, texels * 2, texels * 2, Math.round((left - camera.x) * scale), Math.round((top - camera.y) * scale), side * scale, side * scale);
}
type PoolKind = 'glow' | 'dark' | 'warmth';
/** The colour of flames. */
const isWarm = (colour: SpellLight['colour']): boolean => colour[0] > colour[1] * 1.2 && colour[1] > colour[2];
const discs: Readonly<Record<PoolKind, Map<SpellLight['colour'], (HTMLCanvasElement | undefined)[]>>> = { glow: new Map(), dark: new Map(), warmth: new Map() };
/** What is left of green and blue in the heart of a fire's light. */
const WARMTH = [1, .58, .48] as const;
function poolDisc(colour: SpellLight['colour'], texels: number, kind: PoolKind): HTMLCanvasElement | null {
  const ofKind = discs[kind], dark = kind === 'dark'; let sizes = ofKind.get(colour); if (sizes === undefined) ofKind.set(colour, sizes = []);
  const known = sizes[texels]; if (known !== undefined) return known;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = texels * 2; const context = canvas.getContext('2d'); if (context === null) return null;
  const image = context.createImageData(texels * 2, texels * 2);
  for (let j = 0, at = 0; j < texels * 2; j += 1) for (let i = 0; i < texels * 2; i += 1, at += 4) {
    const d = Math.hypot(i + .5 - texels, j + .5 - texels) / texels; if (d >= 1) continue;
    // Light in five steps. Darkness comes on softly: its first step would draw a hard rim round the pool.
    const band = dark ? (Math.ceil((1 - d) * 12) / 12) ** 1.5 : Math.ceil((1 - d) * 5) / 5;
    for (let k = 0; k < 3; k += 1) image.data[at + k] = kind === 'warmth' ? Math.round(255 * (1 - (1 - WARMTH[k]!) * band)) : dark ? Math.round(255 + (colour[k]! - 255) * Math.min(1, band * 1.6)) : Math.round(colour[k]! * band * band * .24);
    image.data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0); markCanvasRevision(canvas); sizes[texels] = canvas;
  return canvas;
}
