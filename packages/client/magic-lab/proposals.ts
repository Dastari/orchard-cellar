/** Spells that are only proposed: definitions in the same language as the live ones. Nothing here is part of the game. */
import { burstArt, cloudArt, flameArt, orbArt, puffArt, ringArt, scorchArt, starArt } from '@orchard/engine/spell-effect-art';
import { SPELL_RAMPS } from '@orchard/engine/spell-effect-catalogue';
import type { SpellArt, SpellEffect, SpellRamp } from '@orchard/engine/spell-effects';
import { ashArt, blotArt, boneRing, dentArt, flameRing, graveArt, helixArt, iceArt, meteorArt, mistArt, ribsArt, shadeArt, shaftArt, shardArt, shellArt, shroudArt, sigilArt, sliverArt, strandArt } from './proposal-art.js';

const { fire: FIRE, ember: EMBER, smoke: SMOKE } = SPELL_RAMPS;
const BOLT: SpellRamp = ['#2a2f78', '#4a62d8', '#7fa4ff', '#c4dcff', '#ffffff'], ICE: SpellRamp = ['#1c3a66', '#2f6ba6', '#58a6d8', '#94d6f0', '#d2f4fb', '#ffffff'], MEND: SpellRamp = ['#2f5a1e', '#5f9a2a', '#a9cf3e', '#f0e06a', '#fff6bc', '#ffffff'],
  WARD: SpellRamp = ['#5a3a14', '#a8701c', '#e8b03a', '#ffdf86', '#fff6d2', '#ffffff'], TRAVEL: SpellRamp = ['#0f3a44', '#1f6f74', '#3fb3a8', '#7ff0d8', '#c9fff0', '#ffffff'], THUNDER: SpellRamp = ['#10131f', '#1b2033', '#2a3148', '#3d4762', '#586482', '#7d8aa6'], LIT: SpellRamp = ['#39426e', '#5a6aa6', '#8ea4e0', '#bcd0ff', '#e4efff', '#ffffff'],
  SCAR: SpellRamp = ['#14141c', '#262838', '#3a4a86', '#5f86e8', '#a8c8ff', '#e6f0ff'], RIME: SpellRamp = ['#5f8fb4', '#86b8d4', '#aad6e8', '#cdeef6', '#ecfcff', '#ffffff'];
/** Ichor has one tone and no light of its own. What it touches keeps a pale edge. */
const INK: SpellRamp = Array.from({ length: 6 }, () => '#010201'), PALE: SpellRamp = ['#3d3c32', '#6e6b59', '#a29d84', '#d2ccb0', '#f3eed6'], FOG: SpellRamp = ['#434d42', '#5f6b5c', '#83907c', '#aab59e', '#d6decb'], BONE: SpellRamp = ['#1a1a15', '#7b7261', '#b9b196', '#efe8cc'], SOIL: SpellRamp = ['#17110f', '#33241d', '#523a2a', '#765640', '#010201'];
const FIRE_LIGHT = [255, 172, 88] as const, BOLT_LIGHT = [186, 208, 255] as const, ICE_LIGHT = [150, 216, 255] as const, MEND_LIGHT = [255, 236, 176] as const, WARD_LIGHT = [255, 210, 120] as const, TRAVEL_LIGHT = [178, 232, 236] as const, DRINK = [104, 107, 112] as const, ASH_LIGHT = [214, 222, 204] as const;
/** A player's soles lie this far above the anchor that a spell is aimed at. */
const SOLES = -8;
const effect = (id: string, ramp: SpellRamp, after: number, layers: SpellEffect['layers'], lights: SpellEffect['lights'], more: Partial<SpellEffect> = {}): SpellEffect => ({ id, ramp, path: 'straight', aimLift: 8, after, layers, lights, ...more });
/** Gathering at the tip: motes that are drawn in and a seed that swells. */
const gather = (id: string, tones: readonly [number, number], size = 2.8, swirl = .5): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 12, life: 5, radius: [15, 1], swirl, tone: [Math.max(1, tones[0]), tones[1]], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, size, tones, .9, 4, 71), every: 1.2 }];
const glow = (colour: SpellEffect['lights'][number]['colour'], tiles = 3): SpellEffect['lights'][number] => ({ phase: 'charge', at: 'tip', colour, tiles, curve: [0, .2, 6, .95], flicker: .08 });

// ---- fire ----
export const flameBurst = effect('flame_burst', FIRE, 130, [...gather('burst', [1, 7], 3.4),
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'ground', count: 16, life: 5, radius: [26, 5], squash: .5, tone: [1, 5], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: scorchArt('burst-scorch', 36, [0, 5], 9, 81), ramp: EMBER, lit: true, from: 4, to: 130, fade: 50 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('burst-ring', 47, [2, 7], 8, 2.6), to: 9 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: flameRing('burst-back', 42, 'back', [0, 7]), to: 14 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: flameRing('burst-front', 42, 'front', [0, 7]), to: 14 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 34, life: 22, burst: true, radius: [8, 54], squash: .5, hop: 12, rise: 6, tone: [6, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 14, life: 22, from: 11, to: 70, radius: [12, 38], squash: .5, rise: 24, sway: 3, tone: [3, 1], size: [2.5, 1], ramp: SMOKE, lit: true, decorative: true },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 14, life: 18, from: 12, to: 96, radius: [10, 38], squash: .5, rise: 13, sway: 2, tone: [5, 1], size: [1, .5], decorative: true },
], [glow(FIRE_LIGHT, 3.6), { phase: 'impact', at: 'caster', dy: -6, colour: [255, 206, 128], tiles: 8, curve: [0, 1.9, 4, 1.4, 14, .8], flash: true }, { phase: 'impact', at: 'caster', colour: [255, 150, 74], tiles: 5.4, curve: [12, .8, 40, .5, 80, 0], flicker: .14 }], { path: 'none' });

export const flameWall = effect('flame_wall', FIRE, 150, [...gather('wall', [1, 7]),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('wall-trail', 3.4, [1, 6], 6, 83), spacing: 5, life: 6, jitter: 3, rise: 3 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('wall-scorch', 12, [0, 5], 8, 85), ramp: EMBER, lit: true, stagger: 5, life: 140, scatter: 3, from: 2 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: burstArt('wall-burst', 9, [1, 7], 8, 8, 87), stagger: 5, life: 8, scatter: 2, dy: -5 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'behind', art: flameArt('wall-back', 27, 7.5, [0, 6], 8, 89), stagger: 5, life: 8, repeat: 8, scatter: 0, dy: -3, dx: 6, from: 3, to: 88 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('wall-front', 21, 8, [1, 7], 8, 91), stagger: 5, life: 8, repeat: 8, scatter: 0, dy: 2, from: 3, to: 96 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('wall-low', 8, 4, [1, 6], 8, 93), stagger: 7, life: 9, repeat: 9, scatter: 0, dy: 2, from: 90, to: 132 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 34, life: 22, from: 4, to: 124, radius: [1, 9], squash: .4, rise: 42, sway: 4, tone: [6, 1], size: [1.5, .5], decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'behind', cells: true, count: 14, life: 26, from: 10, to: 140, radius: [1, 9], squash: .4, rise: 52, sway: 5, tone: [3, 1], size: [3, 1.5], ramp: SMOKE, lit: true, decorative: true },
], [glow(FIRE_LIGHT, 3.4), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 4, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'ground', dy: -8, colour: [255, 206, 128], tiles: 7.4, curve: [0, 1.7, 5, 1.2, 12, .6], flash: true },
  ...[0, 2, 4].map(cell => ({ phase: 'impact', at: 'ground', cell, dy: -8, colour: FIRE_LIGHT, tiles: 5.4, curve: [3, .7, 8, 1.15, 84, 1.05, 130, .3, 145, 0], flicker: .12 }) as const)]);

export const emberStorm = effect('ember_storm', FIRE, 160, [...gather('storm', [1, 7], 3.4),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('storm-trail', 3.6, [1, 6], 6, 95), spacing: 5, life: 7, jitter: 3, rise: 3 },
  { kind: 'cells', phase: 'impact', at: 'aim', depth: 'ground', art: scorchArt('storm-scorch', 11, [0, 5], 9, 97), ramp: EMBER, lit: true, stagger: 44, life: 90, scatter: 11, from: 12 },
  { kind: 'cells', phase: 'impact', at: 'aim', depth: 'front', art: meteorArt('storm-stone', 96, 34, [0, 7], 9), stagger: 44, life: 9, scatter: 11, from: 3 },
  { kind: 'cells', phase: 'impact', at: 'aim', depth: 'front', art: burstArt('storm-burst', 14, [0, 7], 12, 11, 99), stagger: 44, life: 9, scatter: 11, from: 12, dy: -3 },
  { kind: 'cells', phase: 'impact', at: 'aim', depth: 'front', art: flameArt('storm-after', 9, 3.6, [1, 6], 8, 101), stagger: 44, life: 30, scatter: 11, from: 20 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 30, life: 20, from: 14, to: 110, radius: [1, 13], squash: .5, hop: 8, rise: 16, sway: 3, tone: [6, 1], size: [1.5, .5], decorative: true },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 13, life: 26, from: 20, to: 130, radius: [1, 9], squash: .5, rise: 34, sway: 5, tone: [3, 1], size: [3, 1.5], ramp: SMOKE, lit: true, decorative: true },
], [glow(FIRE_LIGHT, 3.6), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 4.2, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'aim', dy: -52, dx: 16, colour: [255, 190, 120], tiles: 6, curve: [0, .3, 5, 1.1, 46, 1.1, 58, 0], flicker: .2 }, { phase: 'impact', at: 'ground', colour: [255, 186, 104], tiles: 7.4, curve: [8, .3, 14, 1.5, 20, 1.1, 54, 1.25, 80, .6, 120, 0], flicker: .22 }], { path: 'lob', lobLift: 60, aimLift: 0, aim: 'area' });

// ---- lightning ----
const crackle = (id: string): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 9, life: 3, radius: [3, 13], tone: [4, 1], size: [1, .5], look: 'star', decorative: true },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, 2.5, [1, 4], 2, 4, 111), every: 1 }];
const struck = (from: number, cells: boolean): SpellEffect['layers'] => [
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
], [glow(BOLT_LIGHT, 3), { phase: 'release', at: 'origin', colour: BOLT_LIGHT, tiles: 4.6, curve: [0, 1.3, 3, .8, 7, 0] }, { phase: 'impact', at: 'aim', colour: [214, 228, 255], tiles: 6.6, curve: [0, 1.9, 3, 1.1, 10, .5, 26, 0], flash: true }, { phase: 'impact', at: 'aim', cell: 0, dy: -8, colour: BOLT_LIGHT, tiles: 5, curve: [3, 0, 4, 1.2, 9, .6, 18, 0] }]);

export const chainLightning = effect('chain_lightning', BOLT, 90, [...crackle('chain'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('chain-release', 11, [1, 4], 4), to: 4 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', bend: 8, every: 2, width: 1, branches: 4, tone: [1, 4], to: 9 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', endDy: -8, depth: 'front', bend: 8, every: 2, width: 1, branches: 0, tone: [1, 4], hop: 2.5, to: 19 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('chain-hit', 15, [1, 4], 5, .5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('chain-scar', 9, [0, 5], 8, 115), ramp: SCAR, lit: true, from: 1, to: 80, fade: 30 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('chain-scar-more', 7, [0, 5], 8, 117), ramp: SCAR, lit: true, stagger: 6, life: 70, scatter: 0, from: 4 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 40, life: 9, from: 3, to: 34, radius: [2, 15], squash: .7, hop: 7, tone: [4, 1], size: [1.5, .5] }, ...struck(0, false),
], [glow(BOLT_LIGHT, 3.2), { phase: 'release', at: 'origin', colour: BOLT_LIGHT, tiles: 4.6, curve: [0, 1.3, 9, 1, 14, 0] }, { phase: 'impact', at: 'aim', colour: [214, 228, 255], tiles: 7, curve: [0, 1.9, 3, 1.1, 16, .7, 30, 0], flash: true }, ...[0, 1, 2, 3].map(cell => ({ phase: 'impact', at: 'aim', cell, dy: -8, colour: BOLT_LIGHT, tiles: 4.6, curve: [cell * 2.5 + 2, 0, cell * 2.5 + 3, 1.15, 18, .8, 28, 0] }) as const)]);

const BOLTS = [[10, -17, 3], [27, 15, -4], [47, 0, 0]] as const;
export const thunderhead = effect('thunderhead', BOLT, 130, [...crackle('thunder'),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('thunder-trail', 3, [1, 4], 6, 119), spacing: 5, life: 6, jitter: 3, rise: 0 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('thunder-shade', 44), ramp: ['#000000'], alpha: .2, from: 2, to: 66 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -72, lit: true, ramp: THUNDER, to: 7, art: cloudArt('thunder-gather', 44, [0, 5], 'gather', 6) },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -72, lit: true, ramp: THUNDER, from: 7, to: 62, every: 3.2, art: cloudArt('thunder-cloud', 44, [0, 5], 'hang', 4) },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -72, lit: true, ramp: THUNDER, from: 62, to: 74, art: cloudArt('thunder-part', 44, [0, 5], 'part', 6) },
  ...BOLTS.flatMap(([at, dx, dy], k): SpellEffect['layers'] => [
    // The cloud is lit from within, then the bolt falls.
    { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -72, ramp: LIT, from: at - 1, to: at + 4, every: 3.2, art: cloudArt('thunder-cloud-lit', 44, [0, 5], 'hang', 4) },
    { kind: 'arc', phase: 'impact', at: 'aim', end: 'ground', dx: dx * .5, dy: -64, endDx: dx, endDy: dy, depth: 'front', bend: 11, every: 2.5, width: k === 2 ? 2.5 : 1.5, branches: k === 2 ? 5 : 3, tone: [1, 4], from: at, to: at + 6 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dx, dy, art: scorchArt(`thunder-scar-${k}`, k === 2 ? 14 : 9, [0, 5], 9, 123 + k), ramp: SCAR, lit: true, from: at + 1, to: at + 78, fade: 30 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dx, dy, art: ringArt('thunder-ring', 25, [1, 4], 6, 1.8), from: at, to: at + 7 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dx, dy: dy - 2, art: starArt('thunder-hit', 17, [1, 4], 5, .2), from: at, to: at + 5 },
    { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dx, dy, count: 16, life: 14, burst: true, from: at, radius: [2, 22], squash: .5, hop: 13, tone: [4, 1], size: [1.5, .5] }]),
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', dy: -56, count: 26, life: 7, from: 8, to: 68, radius: [0, 38], squash: .15, rise: -62, tone: [2, 1], size: [.5, .5], look: 'streak', ramp: SPELL_RAMPS.water, decorative: true },
], [glow(BOLT_LIGHT, 3), { phase: 'flight', at: 'head', colour: BOLT_LIGHT, tiles: 3.6, curve: [0, 1, 60, 1] },
  ...BOLTS.flatMap(([at, dx, dy]) => [{ phase: 'impact', at: 'ground', dx, dy: dy - 4, colour: [214, 228, 255], tiles: 8, curve: [at, 1.9, at + 3, 1.2, at + 8, .5, at + 16, 0], flash: true }, { phase: 'impact', at: 'aim', dy: -66, colour: BOLT_LIGHT, tiles: 6, curve: [at - 1, 1.3, at + 4, .7, at + 9, 0] }] as const)], { path: 'lob', lobLift: 72, aimLift: 0, aim: 'point' });

// ---- frost ----
export const frostShard = effect('frost_shard', ICE, 120, [...gather('frost', [1, 5], 2.6, -.4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('frost-release', 9, [1, 5], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('frost-trail', 3.4, [0, 4], 7, 131), spacing: 5, life: 8, jitter: 3, rise: -3, alpha: .8 },
  { kind: 'motes', phase: 'flight', at: 'head', depth: 'front', count: 12, life: 7, radius: [2, 20], cone: -.45, rise: -4, tone: [5, 2], size: [1, .5], decorative: true },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: shardArt('frost-shard', 9.5, [0, 5]), turn: true },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('frost-rime', 19, [0, 4], 9, 133), ramp: RIME, lit: true, alpha: .85, from: 1, to: 118, fade: 40 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('frost-ring', 24, [1, 5], 7, 1.8), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('frost-hit', 15, [1, 5], 5, .4), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: iceArt('frost-ice-back', 27, [0, 5], 'back'), to: 70 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: iceArt('frost-ice-front', 21, [0, 5], 'front'), to: 70 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 20, life: 16, burst: true, radius: [3, 25], squash: .6, hop: 11, rise: -7, tone: [5, 1], size: [2, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', from: 50, count: 18, life: 13, burst: true, radius: [3, 19], squash: .5, hop: 9, tone: [5, 1], size: [2, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 9, life: 24, from: 6, to: 90, radius: [4, 21], squash: .5, rise: 5, sway: 3, tone: [4, 5], size: [1, 1], look: 'star', decorative: true },
], [glow(ICE_LIGHT, 3), { phase: 'flight', at: 'head', colour: ICE_LIGHT, tiles: 3.8, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'aim', colour: [196, 236, 255], tiles: 6, curve: [0, 1.7, 4, 1, 12, .75], flash: true }, { phase: 'impact', at: 'aim', colour: ICE_LIGHT, tiles: 3.8, curve: [10, .75, 48, .65, 70, .2, 90, 0] }], { aim: 'point' });

// ---- care ----
export const mend = effect('mend', MEND, 74, [...gather('mend', [1, 5], 2.6),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('mend-trail', 2.6, [1, 5], 6, 141), spacing: 5, life: 8, jitter: 4, rise: 3 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('mend-head', 3.4, [1, 5], .7, 4, 143), every: 1 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: sigilArt('mend-sign', 17, [1, 5], 6, 14, .5, .16), to: 54 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', dy: SOLES, art: helixArt('mend-back', 13, 40, 'back', [0, 4]), every: 1.7, from: 2, to: 44 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, art: helixArt('mend-front', 13, 40, 'front', [1, 5]), every: 1.7, from: 2, to: 44 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, count: 16, life: 17, from: 2, to: 62, radius: [4, 15], squash: .5, rise: 36, sway: 2, tone: [4, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, count: 7, life: 15, from: 6, to: 70, radius: [3, 13], squash: .5, rise: 30, tone: [5, 3], size: [1, 1], look: 'star', decorative: true },
], [glow(MEND_LIGHT, 2.8), { phase: 'flight', at: 'head', colour: MEND_LIGHT, tiles: 3, curve: [0, .9, 60, .9] }, { phase: 'impact', at: 'ground', dy: -20, colour: MEND_LIGHT, tiles: 5, curve: [0, .7, 8, 1.2, 40, 1, 70, 0] }], { aimLift: 20 });

export const ward = effect('ward', WARD, 104, [...gather('ward', [1, 5], 2.6),
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: sigilArt('ward-sign', 25, [1, 5], 10, 18, .4, .08), to: 100 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-pane-close', 22, 37, 'pane', [0, 5], 'close'), alpha: .2, to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-pane', 22, 37, 'pane', [0, 5], 'hold', 16), alpha: .2, every: 2, from: 7, to: 84 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-pane-break', 22, 37, 'pane', [0, 5], 'break', 9), alpha: .2, from: 84, to: 93 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-edge-close', 22, 37, 'edge', [0, 5], 'close'), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-edge', 22, 37, 'edge', [0, 5], 'hold', 16), every: 2, from: 7, to: 84 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: 2, art: shellArt('ward-edge-break', 22, 37, 'edge', [0, 5], 'break', 9), from: 84, to: 93 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dx: 15, dy: -15, art: dentArt('ward-hit', 15, [1, 5]), from: 38, to: 47 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dx: 17, dy: -16, count: 14, life: 12, burst: true, from: 38, radius: [2, 16], tone: [5, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -18, count: 24, life: 18, burst: true, from: 84, radius: [17, 31], squash: 1, rise: -13, tone: [4, 0], size: [2, .5] },
], [glow(WARD_LIGHT, 2.8), { phase: 'impact', at: 'caster', dy: -16, colour: WARD_LIGHT, tiles: 4.6, curve: [0, .5, 6, 1.25, 12, .85, 37, .85, 38, 1.5, 46, .85, 84, .8, 96, 0] }], { path: 'none' });

// ---- travel ----
export const travelRamp = TRAVEL;
/** `blank` and `marked` are the memory stone before and after. */
export const markPlace = (blank: SpellArt, marked: SpellArt): SpellEffect => effect('mark', TRAVEL, 100, [...gather('mark', [1, 5], 2.4),
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: sigilArt('mark-sign', 24, [1, 5], 8, 20), to: 84 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('mark-ring', 31, [1, 5], 8, 1.4), from: 40, to: 50 },
  // The place itself comes up in threads and goes into the stone.
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'behind', count: 54, life: 14, from: 4, to: 46, radius: [23, 1], squash: .5, swirl: .35, rise: 41, tone: [2, 5], size: [1, 1] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 34, life: 14, from: 7, to: 46, radius: [24, 1], squash: .5, swirl: .35, rise: 41, tone: [2, 5], size: [1.5, 1], decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: -42, art: blank, to: 40 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: -42, art: marked, from: 40, to: 90 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', dy: -42, art: starArt('mark-flash', 19, [1, 5], 6), from: 38, to: 46 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -42, count: 14, life: 18, burst: true, from: 40, radius: [4, 20], tone: [5, 1], size: [1.5, .5] },
], [glow(TRAVEL_LIGHT, 2.8), { phase: 'impact', at: 'caster', colour: TRAVEL_LIGHT, tiles: 4, curve: [0, .3, 20, .9, 40, 1, 80, 0] }, { phase: 'impact', at: 'caster', dy: -42, colour: [214, 244, 244], tiles: 4.4, curve: [2, .4, 38, .8, 40, 1.5, 46, .8, 90, 0] }], { path: 'none' });

export const recall = effect('recall', TRAVEL, 90, [...gather('recall', [1, 5]),
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: sigilArt('recall-sign', 21, [1, 5], 8, 20, .5, .16), to: 64 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'behind', count: 18, life: 11, to: 40, radius: [27, 9], squash: .5, swirl: .3, rise: 14, tone: [2, 5], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: shaftArt('recall-grow-back', 15, 96, 'back', [0, 5], 'grow'), from: 12, to: 20 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: shaftArt('recall-grow', 15, 96, 'front', [0, 5], 'grow'), from: 12, to: 20 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', alpha: .55, art: shaftArt('recall-back', 15, 96, 'back', [0, 5], 'hold'), every: 1.3, from: 20, to: 42 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: shaftArt('recall-front', 15, 96, 'front', [0, 5], 'hold'), every: 1.3, from: 20, to: 42 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: sliverArt('recall-body', [2, 5], 8), from: 30, to: 42 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: shaftArt('recall-thin', 15, 96, 'front', [1, 5], 'thin', 7), from: 42, to: 50 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 24, life: 13, from: 14, to: 52, radius: [2, 13], squash: .4, rise: 80, tone: [5, 2], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 9, life: 24, from: 46, to: 90, radius: [2, 15], squash: .5, rise: 24, sway: 3, tone: [4, 1], size: [1, .5] },
], [glow(TRAVEL_LIGHT), { phase: 'impact', at: 'caster', dy: -8, colour: TRAVEL_LIGHT, tiles: 6, curve: [0, .4, 12, .7, 20, 1.35, 40, 1.45, 48, .7, 80, 0] }, { phase: 'impact', at: 'caster', dy: -60, colour: TRAVEL_LIGHT, tiles: 4, curve: [16, 0, 22, 1.1, 40, 1.1, 50, 0] }], { path: 'none' });

export const blink = effect('blink', TRAVEL, 50, [
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'behind', dy: -13, count: 16, life: 4, radius: [23, 3], tone: [2, 5], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: sliverArt('blink-out', [1, 5], 7), to: 9 },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'ground', art: ringArt('blink-ring', 18, [1, 5], 6, 1.5), to: 8 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: sliverArt('blink-ghost', [0, 4], 5), spacing: 26, life: 7, jitter: 0, rise: 0 },
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', dy: -14, count: 16, life: 14, burst: true, radius: [3, 17], rise: 7, tone: [4, 1], size: [1.5, .5] },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, art: sliverArt('blink-in', [1, 5], 6, true), to: 6 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: ringArt('blink-land', 23, [1, 5], 7, 1.8), from: 3, to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES - 14, art: starArt('blink-glint', 14, [1, 5], 5), from: 3, to: 9 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES - 12, count: 20, life: 18, burst: true, from: 3, radius: [5, 25], rise: 5, tone: [5, 1], size: [1.5, .5] },
], [{ phase: 'charge', at: 'caster', dy: -14, colour: TRAVEL_LIGHT, tiles: 3, curve: [0, .2, 6, .9] }, { phase: 'release', at: 'origin', dy: -14, colour: TRAVEL_LIGHT, tiles: 4.6, curve: [0, 1.4, 4, .9, 14, 0] }, { phase: 'flight', at: 'head', dy: -14, colour: TRAVEL_LIGHT, tiles: 3.4, curve: [0, 1, 40, 1] }, { phase: 'impact', at: 'ground', dy: -22, colour: [206, 242, 244], tiles: 5.4, curve: [0, 1.2, 4, 1.6, 9, .9, 26, 0] }], { start: 'caster', aimLift: -SOLES });

export const portal = (opening: SpellArt, open: SpellArt, closing: SpellArt): SpellEffect => effect('portal', TRAVEL, 170, [...gather('portal', [1, 5], 3),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('portal-trail', 2.8, [1, 5], 6, 151), spacing: 5, life: 7, jitter: 3, rise: 2 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: sigilArt('portal-sign', 33, [0, 4], 12, 20, .5, .1), to: 160 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: -26, art: starArt('portal-seed', 20, [1, 5], 6), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: opening, from: 4, to: 16 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: open, every: 2.2, from: 16, to: 132 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: closing, from: 132, to: 142 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: -26, count: 22, life: 18, from: 6, to: 132, radius: [37, 14], squash: 1.1, swirl: .4, tone: [1, 5], size: [1, 1.5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 12, life: 22, from: 10, to: 140, radius: [6, 27], squash: .4, rise: 22, sway: 2, tone: [4, 1], size: [1, .5], decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: -26, count: 26, life: 18, burst: true, from: 139, radius: [2, 28], tone: [5, 1], size: [1.5, .5] },
], [glow(TRAVEL_LIGHT), { phase: 'flight', at: 'head', colour: TRAVEL_LIGHT, tiles: 3, curve: [0, .9, 60, .9] }, { phase: 'impact', at: 'ground', dy: -22, colour: TRAVEL_LIGHT, tiles: 6.6, curve: [0, .8, 14, 1.4, 20, 1.15, 132, 1.15, 144, 1.4, 156, 0], flicker: .05 }], { aimLift: 26 });

export const lodestoneWake = effect('lodestone_wake', TRAVEL, 170, [...gather('lode', [1, 5]),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('lode-trail', 2.8, [1, 5], 6, 153), spacing: 5, life: 7, jitter: 3, rise: 2 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('lode-hit', 13, [1, 5], 5), to: 5 },
  ...[14, 26, 38].map(from => ({ kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('lode-wave', 66, [0, 5], 11, 2), from, to: from + 17 }) as const),
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: 4, count: 40, life: 20, from: 4, to: 130, radius: [10, 40], squash: .45, rise: 42, sway: 3, tone: [4, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 28, life: 24, burst: true, from: 34, radius: [5, 48], squash: .8, rise: 7, tone: [5, 1], size: [2, .5] },
], [glow(TRAVEL_LIGHT), { phase: 'flight', at: 'head', colour: TRAVEL_LIGHT, tiles: 3, curve: [0, .9, 60, .9] }, { phase: 'impact', at: 'aim', colour: TRAVEL_LIGHT, tiles: 8, curve: [0, .3, 12, .5, 24, .9, 34, 1.7, 44, 1.2, 160, 1.15], flicker: .04 }], { aimLift: 40 });

// ---- dark ----
const seep = (id: string): SpellEffect['layers'] => [
  { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: blotArt(`${id}-pool`, 9, 7, 160, 1.4, 2) },
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'front', count: 13, life: 5, radius: [15, 1], swirl: -.4, tone: [0, 0], size: [2, 1], ramp: INK },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-rim`, 3.9, [2, 3], 1.5, 4, 161), every: 1.6, ramp: PALE },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, 3, [0, 1], 1.5, 4, 161), every: 1.6 }];
/** Dark first, so that a lamp nearby goes dim; then a little cold light, which only the pale ground answers. */
const ashLight = (at: 'ground' | 'caster' | 'head', tiles: number, curve: readonly number[], phase: 'impact' | 'flight' = 'impact'): SpellEffect['lights'][number] => ({ phase, at, dy: -6, colour: ASH_LIGHT, tiles, curve });
const drink = (tiles: number): SpellEffect['lights'][number] => ({ phase: 'charge', at: 'tip', colour: DRINK, tiles, curve: [0, .2, 6, .85], dark: true });
export const ichorBolt = effect('ichor_bolt', INK, 150, [...seep('ichor'),
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ashArt('ichor-ash', 38), ramp: FOG, lit: true, alpha: .82, from: 0, to: 150 },
  // Threads stay tied to the hand.
  { kind: 'arc', phase: 'flight', at: 'origin', end: 'head', depth: 'front', bend: 2.5, every: 3, width: 1.5, branches: 0, tone: [0, 0] },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('ichor-trail', 4, [0, 1], 7, 163), spacing: 3.6, life: 9, jitter: 5, rise: -5 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('ichor-rim', 6.4, [2, 3], 3, 5, 165), every: 1.4, ramp: PALE },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('ichor-head', 5.4, [0, 1], 3, 5, 165), every: 1.4 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', bend: 3, every: 4, width: 1, branches: 0, tone: [0, 0], to: 14 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', dy: 1, endDy: 6, bend: 5, every: 5, width: .5, branches: 0, tone: [0, 0], to: 18 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: blotArt('ichor-blot', 20, 22, 167, .12, .55), to: 130 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: burstArt('ichor-splash', 12, [0, 1], 8, 9, 169, .7), to: 9 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 20, life: 15, burst: true, radius: [3, 24], squash: .5, hop: 11, rise: -8, tone: [0, 0], size: [2.5, 1] },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: strandArt('ichor-hold-back', 23, 'back', 14), from: 6, to: 82 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: strandArt('ichor-hold-front', 19, 'front', 14), from: 6, to: 82 },
  // What it took drifts off: pale, few, slow.
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 7, life: 34, from: 10, to: 100, radius: [3, 14], rise: 25, sway: 4, tone: [4, 1], size: [1, 1], ramp: PALE },
], [drink(3), { phase: 'flight', at: 'head', colour: DRINK, tiles: 4.4, curve: [0, .9, 60, 1], dark: true }, { phase: 'impact', at: 'aim', colour: DRINK, tiles: 8, curve: [0, 1, 40, .9, 80, .6, 130, 0], dark: true }, ashLight('head', 3.6, [0, 1, 60, 1], 'flight'), ashLight('ground', 5, [0, 1, 10, 1.3, 70, 1, 140, 0])], { aimLift: 11 });

export const bell = effect('bell', INK, 130, [...seep('bell'),
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ashArt('bell-ash', 74), ramp: FOG, lit: true, alpha: .82, from: 0, to: 130 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: blotArt('bell-blot', 14, 16, 171, .1, .5), to: 100 },
  // Rings go out over the ground, slowly, and nothing sounds.
  ...[0, 14, 28].flatMap((from, k): SpellEffect['layers'] => [
    { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('bell-edge', 74, [0, 2], 20, 3.1, .5, 173), ramp: FOG, from, to: from + 26 },
    { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt(`bell-ring-${k}`, 74, [0, 1], 20, 2.2 - k * .4, .5, 173), from, to: from + 26 }]),
  { kind: 'cells', phase: 'impact', at: 'caster', depth: 'ground', art: blotArt('bell-under', 13, 16, 175, .15, .7), stagger: 6, life: 84, scatter: 0, from: 14 },
  { kind: 'cells', phase: 'impact', at: 'caster', depth: 'behind', art: strandArt('bell-back', 28, 'back', 18, 7), stagger: 6, life: 80, scatter: 0, from: 15 },
  { kind: 'cells', phase: 'impact', at: 'caster', depth: 'front', art: strandArt('bell-front', 23, 'front', 18, 7), stagger: 6, life: 80, scatter: 0, from: 15 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', cells: true, count: 12, life: 30, from: 24, to: 110, radius: [2, 9], squash: .5, rise: 32, sway: 4, tone: [4, 1], size: [1, 1], ramp: PALE },
], [drink(3), { phase: 'impact', at: 'caster', colour: DRINK, tiles: 11, curve: [0, .3, 14, 1, 60, .9, 120, 0], dark: true }, ashLight('caster', 7, [0, .6, 16, 1.3, 90, 1.1, 125, 0])], { path: 'none' });

export const raise = effect('raise', INK, 170, [...seep('raise'),
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'ground', art: blotArt('raise-crawl', 5, 9, 177, .2, .5), spacing: 5, life: 22, jitter: 5, rise: 0 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ashArt('raise-ash', 48), ramp: FOG, lit: true, alpha: .82, from: 0, to: 165 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: blotArt('raise-blot', 25, 22, 179, .1, .5), to: 130 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: mistArt('raise-mist', 46, [1, 3], 16), ramp: FOG, lit: true, alpha: .7, from: 4, to: 150 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: graveArt('raise-back', [0, 3], 'back'), ramp: SOIL, lit: true, from: 5, to: 112 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: graveArt('raise-front', [0, 3], 'front'), ramp: SOIL, lit: true, from: 5, to: 112 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 16, life: 13, from: 7, to: 66, radius: [6, 21], squash: .45, hop: 12, tone: [3, 1], size: [2, 1.5], ramp: SOIL, lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 8, life: 34, from: 14, to: 140, radius: [4, 21], squash: .4, rise: 34, sway: 5, tone: [4, 1], size: [1, 1], ramp: PALE },
], [drink(3), { phase: 'impact', at: 'ground', dy: -8, colour: DRINK, tiles: 9, curve: [0, .4, 12, 1, 90, .8, 150, 0], dark: true }, ashLight('ground', 5.6, [0, .5, 14, 1.3, 110, 1.2, 160, 0])], { aimLift: 0 });

export const boneArmour = effect('bone_armour', BONE, 130, [...seep('bones').map(layer => ({ ...layer, ramp: layer.ramp ?? INK })),
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ashArt('bones-ash', 34), ramp: FOG, lit: true, alpha: .82, from: 0, to: 120 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: blotArt('bones-blot', 17, 18, 181, .1, .5), ramp: INK, to: 90 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: boneRing('bones-back', 'back', [0, 3]), lit: true, to: 26 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: boneRing('bones-front', 'front', [0, 3]), lit: true, to: 26 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: ribsArt('bones-ribs', [0, 3]), lit: true, every: 3, from: 24, to: 122 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -9, count: 13, life: 10, burst: true, from: 24, radius: [6, 16], tone: [3, 1], size: [1, 1] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 14, life: 12, from: 0, to: 26, radius: [10, 24], squash: .45, hop: 8, tone: [3, 1], size: [1.5, 1], ramp: SOIL, lit: true },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -9, count: 18, life: 14, burst: true, from: 120, radius: [4, 18], hop: 4, rise: -12, tone: [3, 1], size: [2, 1] },
], [drink(3), { phase: 'impact', at: 'caster', dy: -8, colour: DRINK, tiles: 7, curve: [0, .8, 24, .9, 70, 0], dark: true }, ashLight('caster', 4.6, [0, .7, 20, 1.3, 100, 1, 130, 0])], { path: 'none' });

export const wraithStep = effect('wraith_step', INK, 90, [
  { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', art: blotArt('wraith-pool', 14, 7, 183, 1.4, 2) },
  { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'front', art: shroudArt('wraith-rise', 8, true), to: 6 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'ground', art: ashArt('wraith-way', 17, 12, 6, .15, .4), ramp: FOG, lit: true, alpha: .8, spacing: 11, life: 50, jitter: 4, rise: 0 },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'ground', art: blotArt('wraith-left', 15, 14, 185, .01, .1), to: 40 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'ground', art: blotArt('wraith-smear', 7, 10, 187, .1, .2), spacing: 4.5, life: 24, jitter: 3, rise: 0 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: shroudArt('wraith-rags', 7), spacing: 11, life: 9, jitter: 3, rise: 0, alpha: .75 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: shroudArt('wraith-edge', 1, false, 1.2), ramp: FOG },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: shroudArt('wraith-body', 1) },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: blotArt('wraith-land', 16, 14, 189, .1, .4), to: 56 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, art: shroudArt('wraith-fall', 9), to: 13 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES - 10, count: 15, life: 22, burst: true, from: 2, radius: [3, 21], squash: .7, rise: 9, sway: 4, tone: [0, 0], size: [2.5, 1] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES - 8, count: 5, life: 34, burst: true, from: 6, radius: [3, 17], rise: 24, sway: 4, tone: [4, 1], size: [1, 1], ramp: PALE },
], [{ phase: 'charge', at: 'caster', dy: -12, colour: DRINK, tiles: 4, curve: [0, .3, 6, 1], dark: true }, { phase: 'release', at: 'origin', dy: -8, colour: DRINK, tiles: 4, curve: [0, 1, 30, 0], dark: true }, { phase: 'flight', at: 'head', dy: -12, colour: DRINK, tiles: 4.4, curve: [0, 1, 40, 1], dark: true }, { phase: 'impact', at: 'ground', dy: -16, colour: DRINK, tiles: 6, curve: [0, 1, 14, .8, 50, 0], dark: true }, ashLight('head', 4, [0, 1.3, 40, 1.3], 'flight'), ashLight('ground', 3.6, [0, 1.3, 14, 1.1, 50, 0])], { start: 'caster', aimLift: -SOLES });
