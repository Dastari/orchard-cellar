import { TRAVEL_RAMP } from './portal-art.js';
import { ringArt, spellNoise, starArt } from './spell-effect-art.js';
import { spellChance, type SpellArt, type SpellEffect, type SpellLayer } from './spell-effects.js';
import type { TravelEffect, TravelLand } from './travel-effects.js';

/** What Mark and Recall look like: a river stone with a hole hangs beside its owner and takes a place in, or gives it back. */
const TRAVEL_LIGHT = [176, 230, 232] as const;
export const MARK_TICKS = 60, RECALL_TICKS = 120;
/** Where the stone hangs, from the soles. */
const HANGS = { at: 'caster', dx: 14, dy: -25 } as const;
const rgb = (hex: string): number => parseInt(hex.slice(1), 16);
const mix = (a: number, b: number, k: number): number => [16, 8, 0].reduce((sum, at) => sum | Math.round((a >> at & 255) * (1 - k) + (b >> at & 255) * k) << at, 0);
interface Ground { readonly base: number; readonly dark: number; readonly light: number; readonly sky: number; /** What stands on it here and there. */ readonly blooms: readonly number[] }
/** The ground of each land in the colours of the world itself. */
const GROUND: Record<TravelLand, Ground> = {
  grass: { base: rgb('#3a9943'), dark: rgb('#318338'), light: rgb('#5fb84c'), sky: rgb('#8fd4f0'), blooms: [rgb('#fff6e0'), rgb('#f2a7a0')] },
  sand: { base: rgb('#f4b56c'), dark: rgb('#d8924a'), light: rgb('#ffd79a'), sky: rgb('#f4a45c'), blooms: [rgb('#c07c40')] },
  fern: { base: rgb('#32a750'), dark: rgb('#1d652f'), light: rgb('#62c878'), sky: rgb('#6fb8c8'), blooms: [rgb('#c0823a'), rgb('#8a5a34')] },
  falls: { base: rgb('#3d9071'), dark: rgb('#2c6c5c'), light: rgb('#67b894'), sky: rgb('#b8ecf4'), blooms: [rgb('#d8f4ff'), rgb('#7fc4e4')] },
  ash: { base: rgb('#5c484a'), dark: rgb('#402f33'), light: rgb('#7c6462'), sky: rgb('#4a1e2c'), blooms: [rgb('#e23e1a'), rgb('#ffb73e')] },
};
const [, DIM, , BRIGHT, PALE, WHITE] = TRAVEL_RAMP.map(rgb) as [number, number, number, number, number, number];

// ---- the stone -----------------------------------------------------------------------------------------------------------
const ROCK = ['#28304a', '#5a688c', '#93a5c2', '#c4d3e2', '#eef6fa'].map(rgb) as [number, number, number, number, number], INK = rgb('#04121c');
/** It rises and sinks by a pixel. `place`: the land in its hole; `light`: only light so far; neither: one sees through it. */
function stoneArt(id: string, place: TravelLand | 'light' | null): SpellArt {
  return { id, width: 18, height: 16, anchorX: 9, anchorY: 8, frames: 8, colour: (px, py, p) => {
    const y = py - Math.sin(p * Math.PI * 2) * 1.2, u = px / 5.6, v = (y + px * .06) / 4.8, far = Math.hypot(u, v) + Math.sin(Math.atan2(v, u) * 3 + 1) * .035; if (far > 1.14) return -1; if (far > 1) return INK;
    const hole = Math.hypot(px + .3, y + .2) / 2.7;
    if (hole < 1) { if (place === null) return hole > .72 ? INK : -1; if (place === 'light') return hole > .6 ? BRIGHT : WHITE; const land = GROUND[place]; return hole > .84 ? PALE : y < -.2 + Math.sin(px) * .5 ? land.sky : y < 1 ? land.dark : land.base; }
    if (hole < 1.3) return px + y > 0 && place !== null ? BRIGHT : ROCK[0];
    const shine = -(u * .6 + v * .8) + (spellNoise(px * .5, y * .5, 5) - .5) * .5; return ROCK[shine > .62 ? 4 : shine > .22 ? 3 : shine > -.25 ? 2 : shine > -.7 ? 1 : 0];
  } };
}
const stoneLayer = (art: SpellArt, more: Partial<SpellLayer> = {}): SpellLayer => ({ ...HANGS, kind: 'sprite', phase: 'charge', depth: 'front', every: 5, art, ...more } as SpellLayer);
const EMPTY = stoneArt('stone-empty', null), GLOWING = stoneArt('stone-light', 'light');

// ---- Mark -----------------------------------------------------------------------------------------------------------------
/** A ring that is drawn round once. */
const markRound: SpellArt = { id: 'mark-round', width: 72, height: 36, anchorX: 36, anchorY: 18, frames: 40, shade: (x, y, p) => {
  const far = Math.hypot(x, y * 2.1), turn = (Math.atan2(y * 2.1, x) / (Math.PI * 2) + 1.25) % 1; return Math.abs(far - 32) > 1.1 || turn > p ? -1 : p - turn < .06 ? 5 : 3;
} };
/** Threads that leave the things around, in high bows, and run into the stone. */
const SOURCES = [[-58, -28, 24], [-60, 14, 40], [62, -20, 15], [56, 21, 22]] as const;
const threads: SpellArt = { id: 'mark-threads', width: 132, height: 110, anchorX: 66, anchorY: 80, frames: 16, shade: (x, y, p) => {
  for (const [n, [fromX, fromY, high]] of SOURCES.entries()) {
    const t = (x - fromX) / (HANGS.dx - fromX); if (t < 0 || t > .97) continue;
    const at = fromY + (HANGS.dy - fromY) * t - Math.sin(t * Math.PI) * high, slope = ((HANGS.dy - fromY) - Math.cos(t * Math.PI) * Math.PI * high) / (HANGS.dx - fromX);
    if (Math.abs(y - at) > .62 * Math.hypot(1, slope)) continue; const run = ((t * 3 - p + n * .3) % 1 + 1) % 1; return run < .14 ? 5 : run < .5 ? 3 : run < .72 ? 1 : -1;
  }
  return -1;
} };
/** The second ring stands for a moment in broken strokes when the stone has taken the place in. */
const kept: SpellArt = { id: 'mark-kept', width: 84, height: 42, anchorX: 42, anchorY: 21, frames: 8, shade: (x, y, p) => {
  const far = Math.hypot(x, y * 2.1), turn = (Math.atan2(y * 2.1, x) / (Math.PI * 2) + 1) * 14 % 1; if (Math.abs(far - 32) < 1.1) return 4.5 - p * 3; return Math.abs(far - 38) < 1 && turn < .55 ? 3 - p * 2 : -1;
} };
export const MARK_SPELL: SpellEffect = { id: 'mark', ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, chargeTicks: MARK_TICKS, after: 34,
  layers: [
    { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: markRound, to: MARK_TICKS },
    { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'front', art: threads, every: 1.5, from: 10 },
    stoneLayer(EMPTY, { to: 34 }), stoneLayer(GLOWING, { from: 34 }), stoneLayer(GLOWING, { phase: 'impact', to: 24 }),
    ...SOURCES.map(([dx, dy]): SpellLayer => ({ kind: 'motes', phase: 'charge', at: 'caster', dx, dy, depth: 'front', count: 4, life: 16, from: 6, radius: [8, 1], squash: .7, tone: [2, 5], size: [1.5, 1], decorative: true })),
    { ...HANGS, kind: 'motes', phase: 'charge', depth: 'front', count: 9, life: 14, from: 14, radius: [15, 2], squash: 1, swirl: .5, tone: [2, 5], size: [1, 1] },
    { ...HANGS, kind: 'motes', phase: 'cancel', depth: 'front', count: 14, life: 13, burst: true, radius: [2, 18], squash: 1, rise: -10, tone: [4, 0], size: [1.5, .5] },
    { ...HANGS, kind: 'sprite', phase: 'impact', depth: 'front', art: starArt('mark-star', 17, [2, 5], 7), to: 8 },
    { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: kept, to: 22 },
    { ...HANGS, kind: 'motes', phase: 'impact', depth: 'front', count: 20, life: 24, burst: true, radius: [4, 26], squash: .9, rise: 6, tone: [5, 1], size: [1.5, .5], look: 'star' },
  ],
  lights: [
    { ...HANGS, phase: 'charge', colour: TRAVEL_LIGHT, tiles: 3.6, curve: [0, .15, 10, .6, MARK_TICKS, 1] },
    // The threads come from all around: without a wide, faint light they would be lost at night.
    { phase: 'charge', at: 'caster', dy: 2, colour: TRAVEL_LIGHT, tiles: 6, curve: [0, 0, 14, .45, MARK_TICKS, .6] },
    { ...HANGS, phase: 'impact', colour: TRAVEL_LIGHT, tiles: 4.4, curve: [0, 1.6, 6, 1.1, 30, 0], flash: true },
    { ...HANGS, phase: 'cancel', colour: TRAVEL_LIGHT, tiles: 3, curve: [0, .6, 8, 0] },
  ] };

// ---- Recall ----------------------------------------------------------------------------------------------------------------
const RX = 34, FLAT = 2.1;
/** The ground of the other place comes round like the hand of a clock, so that everyone sees how long it still takes. */
function clockArt(land: TravelLand): SpellArt {
  const { base, dark, light, blooms } = GROUND[land];
  return { id: `recall-clock:${land}`, width: 76, height: 40, anchorX: 38, anchorY: 20, frames: 60, colour: (x, y, time) => {
    // Whole just before the caster comes apart, which begins twelve ticks before they leave.
    const p = time * RECALL_TICKS / (RECALL_TICKS - 14), far = Math.hypot(x, y * FLAT), turn = (Math.atan2(y * FLAT, x) / (Math.PI * 2) + 1.25) % 1, full = turn < p; if (far > RX + 1.1) return -1;
    if (far > RX - 1.1) return !full ? DIM : p - turn < .05 && p < 1 ? WHITE : BRIGHT; if (!full) return -1;
    if (p < 1 && (p - turn) * far * 6.3 < 1.5) return WHITE;
    // Flat ground with a tuft or a flower here and there, as everywhere in the world, and the light of the ring on its edge.
    const cellX = Math.floor(x / 7), cellY = Math.floor(y / 5), inX = x - cellX * 7 - 2 - spellChance(cellX, cellY, 3) * 3, inY = y - cellY * 5 - 2, luck = spellChance(cellX, cellY, 9);
    const tuft = luck < .2 && Math.abs(inX) < .5 && Math.abs(inY) < 1 || luck < .2 && Math.abs(inX - 1) < .5 && inY > -.5 && inY < 1, bloom = luck > .86 && Math.hypot(inX, inY) < 1.3;
    const paint = bloom ? land !== 'sand' && land !== 'fern' && Math.hypot(inX, inY) < .5 ? light : blooms[Math.floor(luck * 100) % blooms.length]! : tuft ? dark : spellNoise(x * .16, y * .3, 4) > .66 ? light : base;
    return far > RX - 4.5 ? mix(paint, PALE, far > RX - 2.6 ? .5 : .25) : paint;
  } };
}
const clocks = new Map<TravelLand, TravelEffect>();
/** What only shows once one knows where the way leads: the ground in the ring and the picture in the stone. */
export function recallEffect(land: TravelLand): TravelEffect {
  let effect = clocks.get(land);
  if (effect === undefined) clocks.set(land, effect = { id: `travel-recall:${land}`, ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, chargeTicks: 600, after: 1,
    layers: [{ kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: clockArt(land), to: RECALL_TICKS }, stoneLayer(stoneArt(`stone:${land}`, land))], lights: [] });
  return effect;
}
/** The rest of it, the same for every land. */
export const RECALL_SPELL: SpellEffect = { id: 'recall', ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, chargeTicks: RECALL_TICKS, after: 1,
  layers: [
    { ...HANGS, kind: 'motes', phase: 'charge', depth: 'front', count: 7, life: 22, radius: [5, 15], squash: 1, swirl: .4, tone: [5, 2], size: [1, .5], decorative: true },
    { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 12, life: 34, from: 12, radius: [33, 28], squash: .48, swirl: .12, rise: 34, sway: 2, tone: [4, 1], size: [1.5, .5] },
    { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 16, life: 26, from: 70, radius: [31, 12], squash: .48, swirl: .3, rise: 52, tone: [3, 5], size: [1, 1.5] },
    { kind: 'sprite', phase: 'cancel', at: 'caster', depth: 'ground', art: ringArt('recall-lost', 34, [0, 3], 8, 1.4), to: 10 },
    { kind: 'motes', phase: 'cancel', at: 'caster', depth: 'front', count: 24, life: 13, burst: true, radius: [30, 40], squash: .48, rise: -6, tone: [3, 0], size: [1.5, .5] },
  ],
  lights: [
    { phase: 'charge', at: 'caster', dy: 2, colour: TRAVEL_LIGHT, tiles: 4, curve: [0, .15, 12, .65, 80, .85, RECALL_TICKS, 1.25] },
    { phase: 'cancel', at: 'caster', dy: 2, colour: TRAVEL_LIGHT, tiles: 3.4, curve: [0, .6, 9, 0] },
  ] };
