import { PORTAL_MIDDLE, PORTAL_RY, TRAVEL_RAMP } from './portal-art.js';
import { ringArt, spellNoise, starArt } from './spell-effect-art.js';
import { spellChance, type SpellArt, type SpellEffect } from './spell-effects.js';
import type { TravelEffect } from './travel-effects.js';
import { HEARTH_RAMP } from './travel-ramps.js';

/** What the spells of the road Ways look like besides the figure that goes (`travel-figure.ts`). */
const TRAVEL_LIGHT = [176, 230, 232] as const, WARM_LIGHT = [255, 186, 104] as const;

// ---- Blink ---------------------------------------------------------------------------------------------------------------
/** From the ring at the start to the light at the end. */
const ARRIVE = 3;
const streak = (dy: number, from: number, to: number, tone: readonly [number, number]): SpellEffect['layers'][number] =>
  ({ kind: 'arc', phase: 'impact', at: 'caster', end: 'ground', depth: 'behind', dy, endDy: dy, bend: 0, every: 1, width: .5, branches: 0, from, to, tone });
/** The spell itself shows nothing: what is seen follows from where its caster really came out. */
export const BLINK_SPELL: SpellEffect = { id: 'blink', ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, layers: [], lights: [], after: 1 };
/** The place `caster` is where somebody was, `ground` where they are now; both at the soles. */
export const BLINK_PASSAGE: TravelEffect = { id: 'travel-blink', ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, after: 34,
  layers: [
    { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('blink-off', 19, [1, 4], 8, 1.2), to: 11 },
    streak(-5, 0, 4, [1, 3]), streak(-12, 1, 6, [2, 5]), streak(-18, 0, 5, [1, 4]), streak(-24, 1, 5, [1, 3]),
    { kind: 'motes', phase: 'impact', at: 'caster', dy: -13, depth: 'front', count: 16, life: 16, burst: true, radius: [3, 26], squash: 1, cone: .7, rise: 6, tone: [5, 1], size: [1.5, .5] },
    { kind: 'motes', phase: 'impact', at: 'caster', dy: -13, depth: 'front', count: 9, life: 28, burst: true, from: 3, radius: [3, 12], squash: 1.4, rise: -8, sway: 2, tone: [4, 0], size: [1, .5], decorative: true },
    { kind: 'sprite', phase: 'impact', at: 'ground', dy: -13, depth: 'front', art: starArt('blink-on', 13, [2, 5], 6), from: ARRIVE, to: ARRIVE + 6 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('blink-land', 25, [1, 4], 8, 1.4), from: ARRIVE + 1, to: ARRIVE + 12 },
    { kind: 'motes', phase: 'impact', at: 'ground', dy: -13, depth: 'front', count: 18, life: 18, burst: true, from: ARRIVE, radius: [4, 25], squash: 1, cone: 1.1, tone: [5, 1], size: [1.5, .5] },
  ],
  lights: [
    { phase: 'impact', at: 'caster', dy: 2, colour: TRAVEL_LIGHT, tiles: 3.2, curve: [0, 1.1, 5, .7, 14, 0] },
    { phase: 'impact', at: 'ground', dy: 2, colour: TRAVEL_LIGHT, tiles: 3.8, curve: [ARRIVE - 1, 0, ARRIVE + 1, 1.35, ARRIVE + 8, .7, 26, 0], flash: true },
  ] };

// ---- Portal ----------------------------------------------------------------------------------------------------------------
/** Three seconds, in which the air at one place begins to give way. The door itself is a thing of its own (`portal-art.ts`)
 * and tears open where the seam stands. A cast names the anchor of a tile, which lies this far below the soles. */
const PORTAL_CHARGE = 60, BELOW_SOLES = 8, SEAM = { at: 'ground', dy: -PORTAL_MIDDLE - BELOW_SOLES } as const;
/** A crack of light that grows up and down from the middle of the door and trembles more and more. */
const seamArt: SpellArt = { id: 'portal-seam', width: 9, height: 48, anchorX: 4, anchorY: 24, frames: 20, shade: (x, y, p, frame) => {
  const reach = 2 + (PORTAL_RY - 1) * p ** 1.6, far = Math.abs(y) / reach; if (far > 1) return -1;
  const bent = Math.round((spellNoise(3.5, y * .3 + (frame >> 1) * 1.7, 9) - .5) * (1.5 + p * 4)), side = Math.abs(x - bent);
  return side < 1 ? far > .8 ? 3 : 5 : side < 2 && p > .45 && far < .7 ? 2 : -1;
} };
const footArt: SpellArt = { id: 'portal-foot', width: 46, height: 24, anchorX: 23, anchorY: 12, frames: 30, shade: (x, y, p) => {
  const far = Math.hypot(x, y * 2), turn = (Math.atan2(y * 2, x) / (Math.PI * 2) + 1.25) % 1;
  return Math.abs(far - 19) > 1.1 || turn > p ? -1 : p - turn < .08 ? 5 : 2.4;
} };
export const PORTAL_SPELL: SpellEffect = { id: 'portal', ramp: TRAVEL_RAMP, path: 'none', aimLift: PORTAL_MIDDLE + BELOW_SOLES, chargeTicks: PORTAL_CHARGE, after: 1,
  layers: [
    { kind: 'sprite', phase: 'charge', at: 'ground', dy: -BELOW_SOLES, depth: 'ground', art: footArt, to: PORTAL_CHARGE },
    { ...SEAM, kind: 'motes', phase: 'charge', depth: 'front', count: 26, life: 16, radius: [42, 1], squash: .85, swirl: .45, tone: [1, 5], size: [1, 1.5] },
    { kind: 'motes', phase: 'charge', at: 'ground', dy: -BELOW_SOLES, depth: 'front', count: 14, life: 26, from: 14, radius: [50, 4], squash: .45, swirl: .4, rise: 20, sway: 3, tone: [0, 3], size: [1.5, 1], decorative: true },
    { ...SEAM, kind: 'sprite', phase: 'charge', depth: 'front', art: seamArt, from: 16, to: PORTAL_CHARGE },
    { ...SEAM, kind: 'sprite', phase: 'charge', depth: 'front', art: starArt('portal-seed', 9, [2, 5], 6), every: 1.6, to: 26 },
    { kind: 'motes', phase: 'charge', at: 'tip', depth: 'front', count: 8, life: 14, radius: [9, 1], squash: 1, swirl: .4, tone: [2, 5], size: [1, 1] },
    { ...SEAM, kind: 'motes', phase: 'cancel', depth: 'front', count: 20, life: 13, burst: true, radius: [2, 22], squash: 1.2, rise: -10, tone: [4, 0], size: [1.5, .5] },
  ],
  lights: [
    { phase: 'charge', at: 'tip', colour: TRAVEL_LIGHT, tiles: 2.6, curve: [0, .1, 10, .7, 40, .6, PORTAL_CHARGE, .4] },
    { phase: 'charge', at: 'ground', dy: -PORTAL_MIDDLE - BELOW_SOLES, colour: TRAVEL_LIGHT, tiles: 4, curve: [0, .1, 40, .7, PORTAL_CHARGE, 1] },
    { phase: 'cancel', at: 'ground', dy: -PORTAL_MIDDLE - BELOW_SOLES, colour: TRAVEL_LIGHT, tiles: 4, curve: [0, .6, 9, 0] },
  ] };

// ---- Hearth Recall ---------------------------------------------------------------------------------------------------------
export const HEARTH_TICKS = 160;
/** The door stands this far beside the one who calls it. */
export const HEARTH_DOOR = 23;
const ARCH_W = 11, ARCH_H = 35;
/** An arched door of warm light that is not there. `open` 0..1: how much of it has come; `shut` 0..1: how narrow it has become. */
function arch(x: number, y: number, open: number, shut: number, stir: number): number {
  const wide = ARCH_W * (1 - shut) + .4, up = -y / ARCH_H, side = Math.abs(x + .5); if (up < 0 || up > 1 || side > wide) return -1;
  const round = -y > ARCH_H - ARCH_W ? Math.hypot(side * ARCH_W / wide, -y - (ARCH_H - ARCH_W)) : side * ARCH_W / wide; if (round > ARCH_W) return -1;
  if (round > ARCH_W - 1.1) return up < open * 1.5 ? 4.2 : -1; if (round > ARCH_W - 2.1 && shut < .4 && open > .5) return 1.5 + up;
  if (spellChance(Math.floor(x), Math.floor(y), 3) + up * .5 > open * 1.6) return -1;
  // Bands as in the light of an open oven: white at the top, embers at the sill, and it breathes.
  return Math.max(1.2, Math.min(5.4, 1.3 + up * 4.5 + (spellNoise(x * .22, y * .16 + stir, 5) - .5) * 1.5 + (1 - round / ARCH_W) * .5 + shut));
}
const FRAMES = 40;
const archArt = (id: string, frames: number, shade: SpellArt['shade']): SpellArt => ({ id, width: 28, height: 40, anchorX: 14, anchorY: 38, frames, shade: shade! });
const archComes = archArt('hearth-comes', FRAMES, (x, y, p) => arch(x, y, p * 1.15, 0, p * 9));
const archStands = archArt('hearth-stands', 6, (x, y, _p, frame) => arch(x, y, 1, 0, Math.abs(frame - 3) * .6));
const archShuts = archArt('hearth-shuts', 8, (x, y, p) => arch(x, y, 1, p ** 1.4, p * 3));
/** Two rings on the ground; the outer one is drawn round once while the spell gathers. */
const roundArt: SpellArt = { id: 'hearth-round', width: 60, height: 32, anchorX: 30, anchorY: 16, frames: FRAMES, shade: (x, y, p) => {
  const far = Math.hypot(x, y * 2), turn = (Math.atan2(y * 2, x) / (Math.PI * 2) + 1.25) % 1; if (Math.abs(far - 25) > 1.15) return Math.abs(far - 18) < .8 && spellChance(Math.floor(turn * 40), 3) > .35 ? 1 : -1;
  return turn > p ? 1 : p - turn < .07 ? 5 : 2.4;
} };
const embers = { kind: 'motes', lit: false, look: 'dot' } as const;
/** Eight seconds. The way out is `homeEffect(false)`, because it also has to be seen when the spell itself is gone. */
export const HEARTH_SPELL: SpellEffect = { id: 'hearth', ramp: HEARTH_RAMP, path: 'none', aimLift: 0, chargeTicks: HEARTH_TICKS, after: 1,
  layers: [
    { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: roundArt, to: HEARTH_TICKS },
    { kind: 'sprite', phase: 'charge', at: 'caster', dx: HEARTH_DOOR, dy: 1, depth: 'behind', art: archComes, to: HEARTH_TICKS },
    { ...embers, phase: 'charge', at: 'caster', depth: 'front', count: 11, life: 34, radius: [25, 20], squash: .5, swirl: .12, rise: 30, sway: 3, tone: [4, 1], size: [1.5, .5], decorative: true },
    { ...embers, phase: 'charge', at: 'caster', dx: HEARTH_DOOR, dy: -4, depth: 'front', count: 9, life: 40, from: 50, radius: [9, 11], squash: .4, rise: 40, sway: 4, tone: [5, 1], size: [1.5, .5], decorative: true },
    { ...embers, phase: 'cancel', at: 'caster', dx: HEARTH_DOOR, dy: -16, depth: 'front', count: 22, life: 12, burst: true, radius: [3, 17], squash: 1.3, rise: -12, tone: [3, 0], size: [1.5, .5] },
  ],
  lights: [
    { phase: 'charge', at: 'caster', dy: 2, colour: WARM_LIGHT, tiles: 3.4, curve: [0, 0, 20, .4, HEARTH_TICKS, .7], flicker: .06 },
    { phase: 'charge', at: 'caster', dx: HEARTH_DOOR, dy: -9, colour: WARM_LIGHT, tiles: 4.6, curve: [10, 0, 80, .7, HEARTH_TICKS, 1.15], flicker: .07 },
  ] };
const homes = [false, true].map((coming): TravelEffect => ({ id: `travel-hearth-${coming ? 'come' : 'go'}`, ramp: HEARTH_RAMP, path: 'none', aimLift: 0, after: 46, sounds: { impact: coming ? 'travel_hearth_home' : 'travel_hearth_go' },
  layers: [
    { kind: 'sprite', phase: 'impact', at: 'caster', dx: HEARTH_DOOR, dy: 1, depth: 'behind', art: archShuts, from: coming ? 10 : 0, to: coming ? 19 : 9 },
    ...(coming ? [{ kind: 'sprite', phase: 'impact', at: 'caster', dx: HEARTH_DOOR, dy: 1, depth: 'behind', art: archStands, to: 10, every: 3 } as const] : []),
    { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('hearth-ring', 30, [1, 4], 9, 1.5), to: 12 },
    { ...embers, phase: 'impact', at: 'caster', dx: HEARTH_DOOR, dy: -16, depth: 'front', count: 26, life: 30, burst: true, from: coming ? 16 : 7, radius: [2, 22], squash: 1.2, rise: 12, sway: 3, tone: [5, 1], size: [1.5, .5] },
    { ...embers, phase: 'impact', at: 'caster', depth: 'front', count: 12, life: 40, burst: true, from: 2, radius: [6, 24], squash: .5, rise: 26, sway: 3, tone: [4, 0], size: [1.5, .5], decorative: true },
  ],
  lights: [{ phase: 'impact', at: 'caster', dx: coming ? HEARTH_DOOR / 2 : HEARTH_DOOR, dy: -7, colour: WARM_LIGHT, tiles: 5, curve: coming ? [0, 1.5, 10, 1.2, 20, .6, 46, 0] : [0, 1.3, 7, 1.7, 14, .6, 34, 0], flash: true }] }));
export const homeEffect = (coming: boolean): TravelEffect => homes[coming ? 1 : 0]!;
