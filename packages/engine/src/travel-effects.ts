import { PORTAL_AFTER_TICKS, PORTAL_BEATS, PORTAL_CLOSING_TICKS, PORTAL_MIDDLE, PORTAL_OPENING_TICKS, TRAVEL_RAMP } from './portal-art.js';
import { burstArt, ringArt, starArt } from './spell-effect-art.js';
import { spellChance, type SpellArt, type SpellEffect, type SpellLayer, type SpellRamp } from './spell-effects.js';

/** A picture in the air that no spell row stands for, so it names its own sounds. */
export interface TravelEffect extends SpellEffect { readonly sounds?: { readonly charge?: string; readonly impact?: string } }
/** What the air of a land carries. A door draws it in on one side and lets it out on the other. */
export type TravelLand = 'grass' | 'sand' | 'fern' | 'falls' | 'ash';
interface Air { readonly loose: SpellRamp; readonly dust: SpellRamp; /** Falls (1) or climbs (-1). */ readonly sinks: 1 | -1 }
const AIR: Record<TravelLand, Air> = {
  grass: { loose: ['#2f6b2c', '#5f9a34', '#a9cf3e', '#e8e27a'], dust: ['#7a5a34', '#a8824c', '#cbab74', '#e6d2a2'], sinks: 1 },
  fern: { loose: ['#1f4a30', '#2f7040', '#58a048', '#c0823a'], dust: ['#4c3a28', '#75603c', '#9c8a5a', '#c0b48a'], sinks: 1 },
  falls: { loose: ['#3a7fb0', '#6cc0dc', '#b8ecf4', '#ffffff'], dust: ['#5f7a86', '#8fb0ba', '#bcd8de', '#e6f6f8'], sinks: 1 },
  sand: { loose: ['#a8743e', '#cc9a58', '#e6bf7c', '#f6dca4'], dust: ['#a8743e', '#cc9a58', '#e6bf7c', '#f6dca4'], sinks: 1 },
  ash: { loose: ['#8a2416', '#e2551e', '#ffa234', '#ffe08a'], dust: ['#2a2024', '#4a3c3e', '#6e5e5c', '#96867e'], sinks: -1 },
};
const TRAVEL_LIGHT = [176, 230, 232] as const, WHITE_LIGHT = [224, 246, 246] as const;
const DOOR: Pick<SpellLayer, 'at' | 'dy'> = { at: 'ground', dy: -PORTAL_MIDDLE };

/** Three seconds: a door is torn, a stone is woken, a traveller gathers. */
const GATHER = 60;
const effects = new Map<string, TravelEffect>();
/** The air and the light of a door that stands for `life` ticks: `here` is the land round it, `there` the one behind it. */
export function portalEffect(here: TravelLand, there: TravelLand, life: number): TravelEffect {
  const id = `portal:${here}:${there}:${life}`, known = effects.get(id); if (known !== undefined) return known;
  if (effects.size > 24) effects.clear();
  const near = AIR[here], far = AIR[there], settled = PORTAL_OPENING_TICKS, end = life - PORTAL_CLOSING_TICKS;
  // The light breathes with the door: it dips at every beat of the warning.
  const curve = [0, .5, 3, .8, 11, .9, 13, 2.1, 20, 1.5, settled + 4, 1.12];
  if (life > 160) for (const beat of PORTAL_BEATS) curve.push(life - beat, 1.1, life - beat + 4, .62, life - beat + 8, 1.05);
  curve.push(end, .9, end + 6, 1.9, life - 1, 1.2, life + 5, .25, life + 14, 0);
  const effect: TravelEffect = { id, ramp: TRAVEL_RAMP, path: 'straight', aimLift: PORTAL_MIDDLE, chargeTicks: GATHER, after: life + PORTAL_AFTER_TICKS,
    sounds: { charge: 'travel_portal_charge', impact: 'travel_portal_open' },
    layers: [
      // Before: the air begins to run to one point.
      { ...DOOR, kind: 'motes', phase: 'charge', depth: 'front', count: 24, life: 16, radius: [42, 1], squash: .85, swirl: .45, tone: [1, 5], size: [1, 1.5] },
      { kind: 'motes', phase: 'charge', at: 'ground', depth: 'front', lit: true, ramp: near.loose, count: 12, life: 26, from: 14, radius: [50, 4], squash: .5, swirl: .4, rise: 20, sway: 3, tone: [0, 3], size: [2, 1.5], decorative: true },
      { ...DOOR, kind: 'sprite', phase: 'charge', depth: 'front', art: starArt('portal-seed', 9, [2, 5], 6), every: 1.6, from: 30 },
      // The moment it tears.
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', count: 34, life: 20, burst: true, radius: [5, 54], squash: .9, tone: [5, 1], size: [1.5, .5], look: 'dot', from: 12 },
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', count: 12, life: 12, burst: true, radius: [1, 26], squash: 1.3, tone: [5, 2], size: [1, .5], look: 'star', from: 3 },
      { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('portal-gust', 58, [1, 4], 8, 1.6), from: 12, to: 23 },
      { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', lit: true, ramp: near.dust, count: 30, life: 24, burst: true, from: 12, radius: [8, 50], squash: .45, hop: 5, tone: [1, 3], size: [1.5, 1], decorative: true },
      // While it stands: leaves and dust run in along the ground, and the air of the far land comes out.
      { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', lit: true, ramp: near.loose, count: 9, life: 46, from: 16, to: life - 12, radius: [58, 3], squash: .42, swirl: .3, rise: 24, sway: 4, tone: [0, 3], size: [2, 1], decorative: true },
      { kind: 'motes', phase: 'impact', at: 'ground', depth: 'ground', lit: true, ramp: near.dust, count: 16, life: 30, from: 16, to: life - 12, radius: [46, 9], squash: .5, swirl: .22, tone: [1, 3], size: [1.5, 1], decorative: true },
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', lit: there !== 'ash', ramp: far.loose, count: 11, life: 34, from: settled, to: life - 10, radius: [3, 34], squash: .75, swirl: .08, rise: -14 * far.sinks, sway: 4, tone: [3, 1], size: [1.5, 1], decorative: true },
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', count: 13, life: 22, from: settled, to: life - 6, radius: [17, 31], squash: 1.35, swirl: .16, rise: 5, tone: [5, 1], size: [1.5, .5], decorative: true },
      // It shuts.
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', count: 26, life: 12, from: end - 12, to: life, radius: [38, 2], squash: 1, swirl: .3, tone: [1, 5], size: [1, 1.5], decorative: true },
      { ...DOOR, kind: 'sprite', phase: 'impact', depth: 'front', art: starArt('portal-last', 21, [1, 5], 7), from: life - 2, to: life + 8 },
      { ...DOOR, kind: 'sprite', phase: 'impact', depth: 'front', art: burstArt('portal-pop', 11, [1, 5], 6, 9, 7), from: life - 1, to: life + 5 },
      { ...DOOR, kind: 'motes', phase: 'impact', depth: 'front', count: 26, life: 26, burst: true, from: life - 1, radius: [2, 34], squash: .9, rise: -12, tone: [5, 1], size: [1.5, .5] },
      { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('portal-shut', 40, [1, 4], 8, 1.2), from: life - 1, to: life + 9 },
    ],
    lights: [
      { phase: 'charge', at: 'ground', dy: -PORTAL_MIDDLE, colour: TRAVEL_LIGHT, tiles: 4, curve: [0, .1, 40, .7, 60, .95] },
      { phase: 'impact', at: 'ground', dy: -PORTAL_MIDDLE + 5, colour: TRAVEL_LIGHT, tiles: 5.8, curve: curve.map((v, i) => i % 2 ? v * .92 : v), flicker: .05, flash: true },
      { phase: 'impact', at: 'ground', dy: 6, colour: WHITE_LIGHT, tiles: 3, curve: curve.map((v, i) => i % 2 ? v * .7 : v) },
    ] };
  effects.set(id, effect); return effect;
}

// ---- lodestones and the people who go by them ----------------------------------------------------------------------------
/** The spiral in the face of a lodestone, seen from the middle of its foot. */
export const lodestoneEye = (land: TravelLand): { readonly x: number; readonly y: number } => land === 'sand' ? SUNK_EYE : EYE_AT;
const EYE_AT = { x: -3, y: -41 } as const, /** The desert has taken its foot. */ SUNK_EYE = { x: -3, y: -28 } as const;
const eyeOf = (land: TravelLand): Pick<SpellLayer, 'at' | 'dx' | 'dy'> => ({ at: 'ground', dx: lodestoneEye(land).x, dy: lodestoneEye(land).y });
/** Two rings on the ground with twelve strokes between them that turn: the sign under somebody who is about to go. */
const signArt: SpellArt = { id: 'travel-sign', width: 60, height: 32, anchorX: 30, anchorY: 16, frames: 20, shade: (x, y, p) => {
  const far = Math.hypot(x, y * 2), turn = (Math.atan2(y * 2, x) / (Math.PI * 2) + 1 + p / 12) * 12 % 1;
  if (Math.abs(far - 26) < 1.1) return 3; if (Math.abs(far - 16) < 1.1) return 2;
  return far > 18 && far < 24 && turn < .28 ? 4 : -1;
} };
/** A shaft of light as high as two people. It opens quickly and thins out to a thread. */
const shaftArt: SpellArt = { id: 'travel-shaft', width: 30, height: 92, anchorX: 15, anchorY: 86, frames: 12, shade: (x, y, p) => {
  const wide = p < .2 ? 3 + p * 45 : 12 * (1 - p) ** 1.5, up = -y / 84, side = Math.abs(x + .5); if (up < -.04 || up > 1 || side > wide * (1 - up * .35)) return -1;
  if (spellChance(Math.floor(x), Math.floor((y + p * 60) / 5), 2) < up * 1.15 - .1 + p * .35) return -1;
  return side < wide * .35 ? 5 : side < wide * .7 ? 4 : 2;
} };
const wakes = new Map<string, TravelEffect>();
const once = (id: string, make: () => TravelEffect): TravelEffect => { let effect = wakes.get(id); if (effect === undefined) wakes.set(id, effect = make()); return effect; };
const EYE_LIGHT = (curve: readonly number[], phase: 'charge' | 'impact'): SpellEffect['lights'][number] => ({ phase, at: 'ground', dy: 4, colour: TRAVEL_LIGHT, tiles: 4.6, curve });
/** A hand on a sleeping stone: light runs into the eye until it opens. The place `caster` is the one who wakes it. */
export function wakingEffect(land: TravelLand): TravelEffect {
  return once(`wake:${land}`, () => ({ id: `lodestone-wake:${land}`, ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, chargeTicks: GATHER, after: 46, sounds: { charge: 'travel_stone_touch', impact: 'travel_stone_wake' },
    layers: [
      { ...eyeOf(land), kind: 'motes', phase: 'charge', depth: 'front', count: 18, life: 24, radius: [34, 2], squash: .9, swirl: .35, tone: [1, 5], size: [1, 1.5] },
      { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 7, life: 20, from: 6, radius: [9, 5], squash: .5, swirl: .5, rise: 22, tone: [2, 4], size: [1, .5], decorative: true },
      { ...eyeOf(land), kind: 'sprite', phase: 'charge', depth: 'front', art: starArt('stone-seed', 7, [1, 4], 6), every: 2, from: 34 },
      { ...eyeOf(land), kind: 'sprite', phase: 'impact', depth: 'front', art: starArt('stone-open', 19, [2, 5], 8), from: 0, to: 9 },
      { ...eyeOf(land), kind: 'motes', phase: 'impact', depth: 'front', count: 30, life: 26, burst: true, radius: [3, 46], squash: .9, tone: [5, 1], size: [1.5, .5] },
      { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('stone-wave', 62, [1, 4], 10, 1.6), from: 1, to: 15 },
      { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('stone-wave-2', 44, [1, 3], 9, 1.2), from: 8, to: 21 },
      { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', lit: true, ramp: AIR[land].loose, count: 26, life: 40, burst: true, from: 2, radius: [9, 52], squash: .5, hop: 9, sway: 3, tone: [0, 3], size: [2, 1], decorative: true },
      { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 14, life: 26, from: 4, to: 44, radius: [17, 13], squash: .5, swirl: .25, rise: 40, tone: [4, 1], size: [1, .5], decorative: true },
    ],
    lights: [EYE_LIGHT([0, .05, 40, .45, 60, .7], 'charge'), { ...EYE_LIGHT([0, 2, 6, 1.5, 24, .7, 46, 0], 'impact'), flash: true }] }));
}
/** The moments before a journey. The stone hums, and a sign turns on the ground under the traveller. */
export function channelEffect(land: TravelLand): TravelEffect {
  return once(`channel:${land}`, () => ({ id: `travel-channel:${land}`, ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, chargeTicks: 600, after: 1, sounds: { charge: 'travel_channel' },
    layers: [
      { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: signArt, every: 1, from: 3 },
      { ...eyeOf(land), kind: 'motes', phase: 'charge', depth: 'front', count: 12, life: 22, radius: [4, 20], squash: .9, swirl: .4, tone: [5, 2], size: [1.5, 1], decorative: true },
      { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 15, life: 22, from: 4, radius: [15, 6], squash: .5, swirl: .55, rise: 40, tone: [2, 5], size: [1, 1.5] },
      { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', lit: true, ramp: AIR[land].loose, count: 9, life: 30, from: 10, radius: [40, 8], squash: .5, swirl: .4, rise: 12, sway: 3, tone: [0, 3], size: [2, 1], decorative: true },
    ],
    lights: [{ phase: 'charge', at: 'caster', colour: TRAVEL_LIGHT, tiles: 3.6, curve: [0, 0, 20, .35, 50, .8, 60, 1.1] }] }));
}
/** Somebody has gone, or stands here all of a sudden. */
export function passageEffect(land: TravelLand, coming: boolean): TravelEffect {
  return once(`${coming ? 'come' : 'go'}:${land}`, () => ({ id: `travel-${coming ? 'come' : 'go'}:${land}`, ramp: TRAVEL_RAMP, path: 'none', aimLift: 0, after: 44, sounds: { impact: coming ? 'travel_arrive' : 'travel_depart' },
    layers: [
      { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: shaftArt, to: coming ? 13 : 10 },
      { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('travel-ring', 40, [1, 4], 9, 1.6), from: 0, to: 11 },
      { kind: 'motes', phase: 'impact', at: 'caster', dy: -14, depth: 'front', count: 22, life: 26, burst: true, radius: coming ? [26, 5] : [4, 24], squash: 1.1, swirl: .3, rise: coming ? -4 : 34, tone: coming ? [1, 5] : [5, 1], size: [1.5, .5] },
      { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', lit: true, ramp: AIR[land].dust, count: 20, life: 22, burst: true, from: 1, radius: [6, 32], squash: .45, hop: 4, tone: [1, 3], size: [1.5, 1], decorative: true },
      { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', lit: true, ramp: AIR[land].loose, count: 12, life: 40, burst: true, from: 2, radius: [5, 36], squash: .5, hop: 14, sway: 4, tone: [0, 3], size: [2, 1], decorative: true },
    ],
    lights: [{ phase: 'impact', at: 'caster', dy: 2, colour: WHITE_LIGHT, tiles: 4.6, curve: [0, 1.7, 5, 1.4, 16, .5, 34, 0], flash: true }] }));
}
