import { burstArt, flameArt, orbArt, puffArt, ringArt, scorchArt, starArt } from './spell-effect-art.js';
import { helixArt, iceArt, shardArt, sigilArt, sproutArt } from './spell-effect-shapes.js';
import { SPELL_RAMPS } from './spell-effect-ramps.js';
import type { SpellEffect, SpellRamp } from './spell-effects.js';

/** The spells of the roads Fire, Storm, Rain and Light that come after the first three, and what spells leave on someone. */
const { fire: FIRE, water: WATER, bolt: BOLT, ice: ICE, rime: RIME, scar: SCAR, mend: MEND, leaf: LEAF } = SPELL_RAMPS;
export const FIRE_LIGHT = [255, 172, 88] as const, BOLT_LIGHT = [186, 208, 255] as const, ICE_LIGHT = [150, 216, 255] as const, MEND_LIGHT = [255, 236, 176] as const;
/** A player's soles lie this far above the anchor that a spell is aimed at. */
export const SOLES = -8;
export const effect = (id: string, ramp: SpellRamp, after: number, layers: SpellEffect['layers'], lights: SpellEffect['lights'], more: Partial<SpellEffect> = {}): SpellEffect => ({ id, ramp, path: 'straight', aimLift: 8, after, layers, lights, ...more });
/** Broken off: the seed goes out and its sparks fall. */
const choke = (id: string, tones: readonly [number, number]): SpellEffect['layers'] => [
  { kind: 'sprite', phase: 'cancel', at: 'tip', depth: 'front', art: puffArt(`${id}-choke`, 3, tones, 5, 73), to: 5 },
  { kind: 'motes', phase: 'cancel', at: 'tip', depth: 'front', count: 8, life: 11, burst: true, radius: [1, 7], rise: -9, sway: 2, tone: [tones[1], tones[0]], size: [1.5, .5] }];
/** Gathering at the tip: motes that are drawn in and a seed that swells. */
export const gather = (id: string, tones: readonly [number, number], size = 2.8, swirl = .5): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 12, life: 5, radius: [15, 1], swirl, tone: [Math.max(1, tones[0]), tones[1]], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, size, tones, .9, 4, 71), every: 1.2 }, ...choke(id, tones)];
export const glow = (colour: SpellEffect['lights'][number]['colour'], tiles = 3): SpellEffect['lights'][number] => ({ phase: 'charge', at: 'tip', colour, tiles, curve: [0, .2, 6, .95, 400, .95], flicker: .08 });

export const kindle = effect('kindle', FIRE, 60, [...gather('kindle', [1, 7], 2.2),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('kindle-release', 7, [2, 7], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('kindle-trail', 2.6, [1, 7], 6, 151), spacing: 4, life: 5, jitter: 2, rise: 4 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('kindle-head', 3, [2, 7], 1.2, 4, 153), every: 1 },
  // It catches: a tongue shoots up, then falls back to the fire that burns there.
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: burstArt('kindle-burst', 8, [1, 7], 7, 8, 155), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('kindle-rise', 25, 7, [1, 7], 8, 157), every: 1.2, from: 2, to: 13, fade: 4 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 15, life: 20, burst: true, radius: [2, 12], squash: .5, rise: 24, sway: 3, tone: [6, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 8, life: 18, from: 6, to: 54, radius: [1, 6], squash: .5, rise: 26, sway: 3, tone: [5, 1], size: [1, .5], decorative: true },
], [glow(FIRE_LIGHT, 3), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 3.4, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'aim', colour: FIRE_LIGHT, tiles: 5.6, curve: [0, 1.5, 4, 1.2, 16, .7, 40, 0], flicker: .1 }], { aimLift: 4, aim: 'point' });

export const crackle = (id: string): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 9, life: 3, radius: [3, 13], tone: [4, 1], size: [1, .5], look: 'star', decorative: true },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, 2.5, [1, 4], 2, 4, 111), every: 1 }, ...choke(id, [1, 4])];
export const struck = (from: number, cells: boolean): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells, count: cells ? 26 : 15, life: 11, burst: true, from, radius: [2, 17], squash: .7, hop: 7, rise: -5, tone: [4, 1], size: [1.5, .5] }];

export const spark = effect('spark', BOLT, 70, [...crackle('spark'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('spark-release', 9, [1, 4], 4), to: 4 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', bend: 7, every: 2, width: 1, branches: 3, tone: [1, 4], to: 5 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', endDy: -8, depth: 'front', bend: 6, every: 2, width: 1, branches: 0, tone: [1, 4], hop: 1, from: 3, to: 9 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('spark-hit', 13, [1, 4], 5, .5), to: 5 },
  { kind: 'cells', phase: 'impact', at: 'aim', depth: 'front', art: starArt('spark-jump', 11, [1, 4], 5, .3), stagger: 0, life: 5, scatter: 0, from: 5, dy: -8 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('spark-scar', 7, [0, 5], 8, 113), ramp: SCAR, lit: true, from: 1, to: 60, fade: 24 },
  ...struck(0, false), ...struck(4, true),
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', depth: 'front', dx: -6, dy: 5, endDx: 6, endDy: -7, bend: 5, every: 3, width: .5, branches: 0, tone: [1, 3], from: 9, to: 26, decorative: true },
], [glow(BOLT_LIGHT, 3), { phase: 'release', at: 'origin', colour: BOLT_LIGHT, tiles: 4.6, curve: [0, 1.3, 3, .8, 7, 0] }, { phase: 'impact', at: 'aim', colour: [214, 228, 255], tiles: 6.6, curve: [0, 1.9, 3, 1.1, 10, .5, 26, 0], flash: true }, { phase: 'impact', at: 'aim', cell: 0, dy: -8, colour: BOLT_LIGHT, tiles: 5, curve: [3, 0, 4, 1.2, 9, .6, 18, 0] }], { aim: 'point', jumps: true });

export const frostShard = effect('frost_shard', ICE, 120, [...gather('frost', [1, 5], 2.6, -.4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('frost-release', 9, [1, 5], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('frost-trail', 3.4, [0, 4], 7, 131), spacing: 5, life: 8, jitter: 3, rise: -3, alpha: .8 },
  { kind: 'motes', phase: 'flight', at: 'head', depth: 'front', count: 12, life: 7, radius: [2, 20], cone: -.45, rise: -4, tone: [5, 2], size: [1, .5], decorative: true },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: shardArt('frost-shard', 9.5, [0, 5]), turn: true },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('frost-rime', 19, [0, 4], 9, 133), ramp: RIME, lit: true, alpha: .85, from: 1, to: 118, fade: 40 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('frost-ring', 24, [1, 5], 7, 1.8), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('frost-hit', 15, [1, 5], 5, .4), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: iceArt('frost-ice-back', 27, [0, 5], 'back', 10), to: 34 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: iceArt('frost-ice-front', 21, [0, 5], 'front', 10), to: 34 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 20, life: 16, burst: true, radius: [3, 25], squash: .6, hop: 11, rise: -7, tone: [5, 1], size: [2, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', from: 26, count: 18, life: 13, burst: true, radius: [3, 19], squash: .5, hop: 9, tone: [5, 1], size: [2, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 9, life: 24, from: 6, to: 90, radius: [4, 21], squash: .5, rise: 5, sway: 3, tone: [4, 5], size: [1, 1], look: 'star', decorative: true },
], [glow(ICE_LIGHT, 3), { phase: 'flight', at: 'head', colour: ICE_LIGHT, tiles: 3.8, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'aim', colour: [196, 236, 255], tiles: 6, curve: [0, 1.7, 4, 1, 12, .75], flash: true }, { phase: 'impact', at: 'aim', colour: ICE_LIGHT, tiles: 3.8, curve: [10, .75, 24, .6, 34, .2, 50, 0] }], { aim: 'point' });

export const mend = effect('mend', MEND, 74, [...gather('mend', [1, 5], 2.6),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('mend-release', 9, [1, 5], 5), to: 5 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('mend-trail', 2.2, [1, 5], 6, 167), spacing: 4, life: 9, jitter: 3, rise: 4 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('mend-head', 3, [1, 5], .8, 4, 169), every: 1.2 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: sigilArt('mend-sign', 17, [1, 5], 6, 14, .5, .16), to: 54 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, count: 16, life: 17, from: 2, to: 62, radius: [4, 15], squash: .5, rise: 36, sway: 2, tone: [4, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, count: 7, life: 15, from: 6, to: 70, radius: [3, 13], squash: .5, rise: 30, tone: [5, 3], size: [2, 1], decorative: true },
], [glow(MEND_LIGHT, 2.8), { phase: 'flight', at: 'head', colour: MEND_LIGHT, tiles: 3, curve: [0, .7, 60, .7] }, { phase: 'impact', at: 'ground', dy: -20, colour: MEND_LIGHT, tiles: 5, curve: [0, .9, 6, 1.2, 20, .4, 54, .3, 70, 0] }], { aimLift: 12, aim: 'point' });

/** Leaves unroll upwards, with a few light green specks and no glow. */
export const quicken = effect('quicken', LEAF, 60, [...gather('quicken', [1, 5], 2.4, -.5),
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 10, life: 10, burst: true, radius: [2, 12], rise: 4, sway: 2, tone: [5, 2], size: [1.5, .5], lit: true, decorative: true },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('quicken-trail', 2.2, [1, 5], 6, 161), spacing: 5, life: 8, jitter: 4, rise: 2, lit: true },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('quicken-head', 2.8, [1, 5], .5, 4, 163), every: 1.5, lit: true },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('quicken-ring', 9, [1, 5], 7, 1.2, .5), stagger: 8, life: 9, scatter: 0, dy: 3 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'behind', art: sproutArt('quicken-back', 21, [0, 5], 14, 5), stagger: 8, life: 34, scatter: 0, dx: 4, dy: 3, from: 1, lit: true },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: sproutArt('quicken-front', 17, [0, 5], 14, 2), stagger: 8, life: 30, scatter: 0, dx: -4, dy: 6, from: 3, lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 16, life: 20, from: 6, to: 44, radius: [2, 9], squash: .5, rise: 22, sway: 3, tone: [5, 2], size: [1.5, .5], lit: true },
], [{ phase: 'charge', at: 'tip', colour: [214, 240, 160], tiles: 2.4, curve: [0, .1, 12, .7, 400, .7] }, { phase: 'flight', at: 'head', colour: [214, 240, 160], tiles: 2.6, curve: [0, .7, 60, .7] }, { phase: 'impact', at: 'ground', dy: -8, colour: [220, 240, 166], tiles: 3.4, curve: [0, 0, 6, .7, 24, .5, 44, 0] }], { aimLift: 4, aim: 'area' });

// ---- what stays on someone: `caster` is the ground under them ----
export const state = (id: string, ramp: SpellEffect['ramp'], layers: SpellEffect['layers'], lights: SpellEffect['lights'] = []): SpellEffect => ({ id, ramp, path: 'none', aimLift: 0, after: Number.POSITIVE_INFINITY, layers, lights });
export const wet = state('wet', WATER, [
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -13, count: 6, life: 11, radius: [4, 7], squash: .6, rise: -12, tone: [5, 3], size: [1.5, 1], lit: true },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('wet-ring', 9, [1, 5], 12, .8, .45), every: 2 },
]);
export const slowed = state('slowed', ICE, [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: scorchArt('slowed-rime', 12, [0, 4], 6, 171), ramp: RIME, lit: true, alpha: .85, to: 1e9 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -8, count: 7, life: 18, radius: [5, 10], squash: .7, rise: -7, sway: 2, tone: [5, 3], size: [1.5, 1], look: 'star' },
]);
export const mending = state('mending', MEND, [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: helixArt('mend-back', 13, 40, 'back', [0, 4]), every: 1.7 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: helixArt('mend-front', 13, 40, 'front', [1, 5]), every: 1.7 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 12, life: 17, radius: [4, 15], squash: .5, rise: 36, sway: 2, tone: [4, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', dy: -16, count: 9, life: 12, burst: true, radius: [4, 14], rise: 12, tone: [5, 1], size: [1.5, .5], decorative: true },
], [{ phase: 'impact', at: 'caster', dy: -18, colour: MEND_LIGHT, tiles: 4, curve: [0, .5, 8, .9, 1e9, .9] }, { phase: 'end', at: 'caster', dy: -18, colour: MEND_LIGHT, tiles: 4, curve: [0, .9, 10, 0] }]);
