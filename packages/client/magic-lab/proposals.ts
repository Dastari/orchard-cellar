/** Spells that are only proposed: definitions in the same language as the live ones. Nothing here is part of the game. */
import { burstArt, orbArt, puffArt, ringArt, starArt } from '@orchard/engine/spell-effect-art';
import { sigilArt } from '@orchard/engine/spell-effect-shapes';
import { chainLightning, emberStorm, flameBurst, flameWall, thunderhead, warded } from '@orchard/engine/spell-effects-late';
import { frostShard, mend, spark } from '@orchard/engine/spell-effects-roads';
import type { SpellArt, SpellEffect, SpellRamp } from '@orchard/engine/spell-effects';

import { ashArt, blotArt, boneRing, graveArt, mistArt, ribsArt, shaftArt, shroudArt, sliverArt, strandArt } from './proposal-art.js';

export { chainLightning, emberStorm, flameBurst, flameWall, frostShard, mend, spark, thunderhead };
/** On show for as long as the sample runs. */
export const ward: SpellEffect = { ...warded, id: 'ward', after: 104 };

const TRAVEL: SpellRamp = ['#0f3a44', '#1f6f74', '#3fb3a8', '#7ff0d8', '#c9fff0', '#ffffff'];
/** Ichor has one tone and no light of its own. What it touches keeps a pale edge. */
const INK: SpellRamp = Array.from({ length: 6 }, () => '#010201'), PALE: SpellRamp = ['#3d3c32', '#6e6b59', '#a29d84', '#d2ccb0', '#f3eed6'], FOG: SpellRamp = ['#434d42', '#5f6b5c', '#83907c', '#aab59e', '#d6decb'], BONE: SpellRamp = ['#1a1a15', '#7b7261', '#b9b196', '#efe8cc'], SOIL: SpellRamp = ['#17110f', '#33241d', '#523a2a', '#765640', '#010201'];
const TRAVEL_LIGHT = [178, 232, 236] as const, DRINK = [104, 107, 112] as const, ASH_LIGHT = [214, 222, 204] as const;
/** A player's soles lie this far above the anchor that a spell is aimed at. */
const SOLES = -8;
const effect = (id: string, ramp: SpellRamp, after: number, layers: SpellEffect['layers'], lights: SpellEffect['lights'], more: Partial<SpellEffect> = {}): SpellEffect => ({ id, ramp, path: 'straight', aimLift: 8, after, layers, lights, ...more });
/** Gathering at the tip: motes that are drawn in and a seed that swells. */
const gather = (id: string, tones: readonly [number, number], size = 2.8, swirl = .5): SpellEffect['layers'] => [
  { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 12, life: 5, radius: [15, 1], swirl, tone: [Math.max(1, tones[0]), tones[1]], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt(`${id}-seed`, size, tones, .9, 4, 71), every: 1.2 }];
const glow = (colour: SpellEffect['lights'][number]['colour'], tiles = 3): SpellEffect['lights'][number] => ({ phase: 'charge', at: 'tip', colour, tiles, curve: [0, .2, 6, .95], flicker: .08 });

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
