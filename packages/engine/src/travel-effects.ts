import { PORTAL_AFTER_TICKS, PORTAL_BEATS, PORTAL_CLOSING_TICKS, PORTAL_MIDDLE, PORTAL_OPENING_TICKS, TRAVEL_RAMP } from './portal-art.js';
import { burstArt, ringArt, starArt } from './spell-effect-art.js';
import type { SpellEffect, SpellLayer, SpellRamp } from './spell-effects.js';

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

const effects = new Map<string, SpellEffect>();
/** The air and the light of a door that stands for `life` ticks: `here` is the land round it, `there` the one behind it. */
export function portalEffect(here: TravelLand, there: TravelLand, life: number): SpellEffect {
  const id = `portal:${here}:${there}:${life}`, known = effects.get(id); if (known !== undefined) return known;
  if (effects.size > 24) effects.clear();
  const near = AIR[here], far = AIR[there], settled = PORTAL_OPENING_TICKS, end = life - PORTAL_CLOSING_TICKS;
  // The light breathes with the door: it dips at every beat of the warning.
  const curve = [0, .5, 3, .8, 11, .9, 13, 2.1, 20, 1.5, settled + 4, 1.12];
  if (life > 160) for (const beat of PORTAL_BEATS) curve.push(life - beat, 1.1, life - beat + 4, .62, life - beat + 8, 1.05);
  curve.push(end, .9, end + 6, 1.9, life - 1, 1.2, life + 5, .25, life + 14, 0);
  const effect: SpellEffect = { id, ramp: TRAVEL_RAMP, path: 'straight', aimLift: PORTAL_MIDDLE, after: life + PORTAL_AFTER_TICKS,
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
