import { flameArt, orbArt, starArt } from './spell-effect-art.js';
import { SPELL_RAMPS } from './spell-effect-ramps.js';
import { state } from './spell-effects-roads.js';
import type { SpellEffect } from './spell-effects.js';

/**
 * What a higher staff or wand adds to every spell that is gathered in it: its own sign at the tip, over the colours of the
 * spell. Only for show, so reduced motion leaves the specks away. It gives no light of its own: the spell does.
 */
const { fire: FIRE, bolt: BOLT, star: STAR, dawn: DAWN } = SPELL_RAMPS;
type Layers = SpellEffect['layers'];
/** Sparks that fly up from a coal; `more` of them from the big one. */
const embers = (id: string, more: number, seed: number): Layers => [
  { kind: 'motes', phase: 'charge', at: 'tip', dy: -1, depth: 'front', count: 4 + more * 3, life: 15, radius: [1, 4 + more], squash: .6, rise: 15 + more * 5, sway: 3, tone: [6, 1], size: [1.5, .5], to: 1e9, decorative: true },
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 7 + more * 5, life: 13, burst: true, radius: [2, 11 + more * 4], hop: 5, tone: [6, 2], size: [1.5, .5], decorative: true },
  ...(more > 1 ? [{ kind: 'sprite', phase: 'charge', at: 'tip', dy: 2, depth: 'behind', art: flameArt(`${id}-tongue`, 9, 3.4, [1, 7], 8, seed), every: 1.4 } as const] : []),
];
/** Small stars that go round the tip, and one that opens over it when the spell leaves. */
const stars = (id: string, count: number, reach: number): Layers => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'front', count, life: 20, radius: [reach, reach - 2], squash: .55, swirl: .9, tone: [5, 3], size: [1.5, 1], look: 'star', to: 1e9, decorative: true },
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: Math.ceil(count / 2), life: 16, radius: [reach + 2, reach], squash: .55, swirl: .9, tone: [3, 1], size: [1, 1], to: 1e9, decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt(`${id}-open`, reach + 4, [1, 5], 6, .35), to: 6 },
];
export const FOCUS_SIGNS: ReadonlyMap<string, SpellEffect> = new Map<string, SpellEffect>([
  ['wand_ember', state('wand_ember', FIRE, embers('focus-ember', 1, 301))],
  ['staff_brazier', state('staff_brazier', FIRE, embers('focus-brazier', 2, 303))],
  ['staff_storm', state('staff_storm', BOLT, [
    { kind: 'arc', phase: 'charge', at: 'tip', end: 'tip', dx: -4, dy: 1, endDx: 4, endDy: -3, depth: 'front', bend: 4, every: 2, width: .5, branches: 1, tone: [2, 4], decorative: true },
    { kind: 'arc', phase: 'charge', at: 'tip', end: 'tip', dx: 3, dy: 3, endDx: -2, endDy: -7, depth: 'front', bend: 5, every: 3, width: .5, branches: 0, tone: [1, 4], decorative: true },
    { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 9, life: 9, burst: true, radius: [2, 14], tone: [4, 1], size: [1.5, .5], look: 'streak', decorative: true },
  ])],
  ['wand_moon', state('wand_moon', STAR, stars('focus-moon', 4, 6))],
  ['staff_star', state('staff_star', DAWN, [...stars('focus-star', 7, 9), { kind: 'sprite', phase: 'charge', at: 'tip', dy: -8, depth: 'front', art: orbArt('focus-star-seed', 1.8, [2, 5], .4, 4, 305), every: 1.6, decorative: true }])],
]);
