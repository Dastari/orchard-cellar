import { flameArt, orbArt, puffArt, ringArt, scorchArt, starArt } from './spell-effect-art.js';
import { bloomArt, crackArt, heaveArt, fallingStarArt, foxArt, glintArt, gustArt, lampArt, mirrorArt, mistArt, slabArt, wovenArt } from './spell-effect-forms.js';
import { iceArt, shadeArt, shellArt, sigilArt } from './spell-effect-shapes.js';
import { SPELL_RAMPS } from './spell-effect-ramps.js';
import { crackle, effect, gather, glow, ICE_LIGHT, MEND_LIGHT, SOLES, state } from './spell-effects-roads.js';
import { STRIDE_TICKS, type SpellEffect } from './spell-effects.js';

/** The spells that are written down in books of charms: as much for a day's work as for a fight. And what happens when elements meet. */
const { wind: WIND, breeze: BREEZE, bloom: BLOOM, stone: STONE, glass: GLASS, mist: MIST, star: STAR, dawn: DAWN, root: ROOT, soil: SOIL, leaf: LEAF, spirit: SPIRIT, ice: ICE, rime: RIME, bolt: BOLT, fire: FIRE, ember: EMBER, smoke: SMOKE } = SPELL_RAMPS;
const AIR_LIGHT = [206, 232, 236] as const, WARM_LIGHT = [255, 214, 140] as const, LAMP_LIGHT = [255, 216, 150] as const, BLOOM_LIGHT = [255, 210, 224] as const, LEAF_LIGHT = [220, 240, 166] as const,
  STONE_LIGHT = [214, 206, 190] as const, GLASS_LIGHT = [210, 236, 255] as const, STAR_LIGHT = [214, 218, 255] as const, SPIRIT_LIGHT = [170, 238, 234] as const, FLASH_BOLT = [214, 228, 255] as const;
const NEVER = 1e9, both = (['behind', 'front'] as const).map(depth => ({ depth, half: depth === 'behind' ? 'back' : 'front' }) as const);
type Layers = SpellEffect['layers'];

// ---- wind ----
/** Wind that runs round a group: a wide ribbon over the ground and a narrow one at the height of a face. */
const round = (id: string, long: number): Layers => both.flatMap(({ depth, half }) => [
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth, art: gustArt(`${id}-low-${half}`, 34, 10, half, [0, 4], 2), every: 1.5, to: long, fade: 12 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth, art: gustArt(`${id}-high-${half}`, 17, 30, half, [1, 4], 3), every: 1.2, to: long - 8, fade: 10 }] as const);
export const warmBreeze = effect('warm_breeze', BREEZE, 60, [...gather('breeze', [1, 4], 2.4, .7),
  ...both.map(({ depth, half }) => ({ kind: 'sprite', phase: 'charge', at: 'caster', depth, art: gustArt(`breeze-rise-${half}`, 15, 24, half, [0, 3], 2), every: 1.6, from: 3 }) as const),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('breeze-release', 8, [1, 4], 4), to: 4 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('breeze-ring', 52, [1, 4], 9, 1.6), to: 11 }, ...round('breeze', 46),
  // Dry leaves go with it, and what was wet goes up as steam.
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES - 4, depth: 'front', count: 16, life: 26, from: 1, to: 54, radius: [10, 46], squash: .5, swirl: .8, rise: 12, sway: 3, tone: [3, 1], size: [2, 1], ramp: LEAF, lit: true, decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 18, life: 20, from: 3, to: 56, radius: [6, 36], squash: .5, rise: 30, sway: 2, tone: [4, 2], size: [1.5, .5] },
], [glow(WARM_LIGHT, 2.8), { phase: 'impact', at: 'ground', dy: -14, colour: WARM_LIGHT, tiles: 5.4, curve: [0, .8, 8, 1.1, 26, .8, 52, 0] }], { path: 'none', aim: 'ring' });

export const fairWind = effect('fair_wind', WIND, 74, [...gather('fair', [1, 4], 2.8, .9),
  ...both.map(({ depth, half }) => ({ kind: 'sprite', phase: 'charge', at: 'caster', depth, art: gustArt(`fair-rise-${half}`, 20, 34, half, [0, 4], 3), every: 1.2, from: 6 }) as const),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('fair-release', 11, [1, 4], 5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('fair-ring', 68, [1, 4], 9, 2), to: 12 }, ...round('fair', 60),
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES - 12, depth: 'front', count: 30, life: 15, to: 66, radius: [8, 70], squash: .5, swirl: .55, rise: 8, tone: [4, 1], size: [1.5, .5] },
  // Three white feathers go up.
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES - 8, depth: 'front', count: 6, life: 40, from: 2, to: 74, radius: [4, 30], squash: .5, swirl: 1.1, rise: 46, sway: 5, tone: [4, 3], size: [2, 1.5], decorative: true },
], [glow(AIR_LIGHT, 3), { phase: 'impact', at: 'ground', dy: -16, colour: AIR_LIGHT, tiles: 6, curve: [0, 1.1, 10, .8, 60, 0] }], { path: 'none', aim: 'ring' });

export const lift = effect('lift', WIND, 40, [...gather('lift', [1, 4], 2.4, .6),
  { kind: 'motes', phase: 'charge', at: 'ground', depth: 'front', count: 10, life: 9, radius: [16, 5], squash: .5, rise: 10, tone: [1, 4], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('lift-release', 8, [1, 4], 4), to: 4 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('lift-shade', 13), ramp: ['#000000'], alpha: .25, to: 24, fade: 8 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('lift-ring', 27, [1, 4], 8, 1.6), to: 9 },
  ...both.map(({ depth, half }) => ({ kind: 'sprite', phase: 'impact', at: 'ground', depth, art: gustArt(`lift-${half}`, 21, 26, half, [0, 4], 4), every: 1, to: 30, fade: 8 }) as const),
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 22, life: 15, to: 32, radius: [16, 6], squash: .5, swirl: .7, rise: 32, tone: [3, 1], size: [1.5, 1], ramp: SOIL, lit: true },
], [glow(AIR_LIGHT, 2.8), { phase: 'impact', at: 'ground', dy: -10, colour: AIR_LIGHT, tiles: 4, curve: [0, 1, 14, .8, 32, 0] }], { aimLift: 0, path: 'none', aim: 'area' });

/** Six-sided panes of air over a whole camp. Arrows from outside stop at them. */
const SHELL = { at: 'ground', dy: 4 } as const, DOME = [40, 45] as const;
export const arrowShell = effect('arrow_shell', GLASS, 1, [...crackle('shell'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('shell-release', 10, [1, 4], 4), to: 4, ramp: BOLT },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('shell-trail', 2.6, [1, 5], 6, 201), spacing: 5, life: 6, jitter: 3, rise: 2 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('shell-seed', 3.2, [1, 5], .7, 4, 203), every: 1.2 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('shell-ring', 48, [1, 5], 8, 1.8, .4), to: 9 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('shell-floor', 40), ramp: ['#bfe4f6'], alpha: .12, from: 4 },
  { kind: 'sprite', phase: 'impact', depth: 'front', ...SHELL, art: shellArt('shell-pane-close', ...DOME, 'pane', [0, 5], 'close'), alpha: .16, to: 9 },
  { kind: 'sprite', phase: 'impact', depth: 'front', ...SHELL, art: shellArt('shell-pane', ...DOME, 'pane', [0, 5], 'hold', 10), alpha: .16, every: 4, from: 9 },
  { kind: 'sprite', phase: 'impact', depth: 'front', ...SHELL, art: shellArt('shell-edge-close', ...DOME, 'edge', [0, 5], 'close'), to: 9 },
  { kind: 'sprite', phase: 'impact', depth: 'front', ...SHELL, art: shellArt('shell-edge', ...DOME, 'edge', [0, 5], 'hold', 10), alpha: .75, every: 4, from: 9 },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: -4, depth: 'front', count: 8, life: 24, radius: [34, 40], squash: .4, swirl: .4, rise: 26, tone: [5, 2], size: [1, .5], look: 'star', decorative: true },
  { kind: 'sprite', phase: 'end', depth: 'front', ...SHELL, art: shellArt('shell-edge-break', ...DOME, 'edge', [0, 5], 'break', 9), to: 11 },
  { kind: 'motes', phase: 'end', at: 'ground', dy: -18, depth: 'front', count: 30, life: 14, burst: true, radius: [30, 50], squash: .7, rise: -14, tone: [5, 1], size: [2, .5] },
], [glow([196, 224, 255], 3), { phase: 'flight', at: 'head', colour: GLASS_LIGHT, tiles: 3.4, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'ground', dy: -14, colour: GLASS_LIGHT, tiles: 5.6, curve: [0, 1.5, 7, .9, 14, .6, NEVER, .6] }, { phase: 'end', at: 'ground', dy: -14, colour: GLASS_LIGHT, tiles: 5.6, curve: [0, .9, 12, 0] }], { after: Number.POSITIVE_INFINITY, path: 'lob', lobLift: 30, aimLift: 0, aim: 'ring' });

// ---- rain, roots and ground ----
export const rootBridge = effect('root_bridge', LEAF, 40, [...gather('bridge', [1, 5], 2.6, -.5),
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 12, life: 12, radius: [20, 6], squash: .5, tone: [1, 3], size: [1.5, 1.5], ramp: ROOT, lit: true, decorative: true },
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 10, life: 10, burst: true, radius: [2, 12], rise: 4, sway: 2, tone: [5, 2], size: [1.5, .5], lit: true },
  ...([0, 1] as const).flatMap(half => { const mat = { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', lit: true, half, scatter: 0, ramp: ROOT } as const; return [
    { ...mat, art: wovenArt(`bridge-grow${half}`, [0, 5], 'grow', half), inTurn: 3, stagger: 0, life: 7, to: 40 },
    { ...mat, art: wovenArt(`bridge${half}`, [0, 5], 'hold', half), inTurn: 3, stagger: 0, life: 4, repeat: 4, from: 7, to: -36, span: 'stays' },
    { ...mat, art: wovenArt(`bridge-sink${half}`, [0, 5], 'sink', half, 9), stagger: 0, life: 52, from: -40, to: 14, span: 'goes' },
  ] as const; }),
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('bridge-ring', 15, [1, 5], 6, 1.2, .6), ramp: RIME, inTurn: 3, stagger: 0, life: 7, scatter: 0, to: 40 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 26, life: 13, to: 28, radius: [2, 11], squash: .7, hop: 9, tone: [5, 2], size: [1.5, .5], ramp: RIME, lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 10, life: 26, from: 14, to: 40, radius: [1, 9], squash: .7, rise: 12, sway: 3, tone: [5, 3], size: [1.5, 1], lit: true, decorative: true },
], [{ phase: 'charge', at: 'tip', colour: LEAF_LIGHT, tiles: 2.6, curve: [0, .1, 12, .8, 400, .8] }, ...[1, 4].map(cell => ({ phase: 'impact', at: 'ground', cell, dy: -6, colour: LEAF_LIGHT, tiles: 3.6, curve: [cell * 3, 0, cell * 3 + 4, .9, 40, 0] }) as const)], { path: 'none', aim: 'point', stays: true, tiles: true });

/** Two banks that turn against each other, seen through: whoever stands in it still sees their own hands. */
const HAZE = { at: 'ground', ramp: MIST, lit: true } as const;
export const mistVeil = effect('mist_veil', MIST, 1, [...gather('mist', [1, 4], 2.8, .4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: puffArt('mist-release', 6, [1, 4], 6, 207), to: 7 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('mist-trail', 4, [1, 4], 6, 209), spacing: 5, life: 12, jitter: 5, rise: -2, alpha: .7, lit: true },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('mist-seed', 3.6, [1, 4], 1, 4, 211), every: 1.5 },
  { kind: 'sprite', phase: 'impact', depth: 'ground', ...HAZE, art: mistArt('mist-floor', 58, [0, 3], 5), every: 7, alpha: .4 },
  { kind: 'sprite', phase: 'impact', depth: 'behind', dy: -9, ...HAZE, art: mistArt('mist-back', 46, [1, 4], 9, 8, .42), every: 6, alpha: .5, from: 3 },
  { kind: 'sprite', phase: 'impact', depth: 'front', dy: 5, ...HAZE, art: mistArt('mist-front', 52, [1, 4], 13, 8, .4), every: 6, alpha: .5, from: 5 },
  { kind: 'sprite', phase: 'impact', depth: 'front', dy: -10, dx: 4, ...HAZE, art: mistArt('mist-high', 34, [2, 4], 17, 8, .4), every: 5, alpha: .3, from: 8 },
  { kind: 'motes', phase: 'impact', depth: 'front', at: 'ground', dy: -6, count: 12, life: 40, radius: [10, 52], squash: .4, rise: 6, sway: 5, tone: [4, 3], size: [1, 1], lit: true, decorative: true },
  { kind: 'motes', phase: 'end', depth: 'front', at: 'ground', dy: -6, count: 26, life: 14, burst: true, radius: [20, 62], squash: .45, rise: 5, tone: [4, 1], size: [3, 1], lit: true, alpha: .6 },
  { kind: 'sprite', phase: 'end', depth: 'ground', ...HAZE, art: mistArt('mist-floor', 58, [0, 3], 5), every: 7, alpha: .4, fade: 14, to: 14 },
], [glow([206, 222, 236], 2.6), { phase: 'impact', at: 'ground', dy: -6, colour: [196, 212, 232], tiles: 5, curve: [0, 0, 20, .42, NEVER, .42] }, { phase: 'end', at: 'ground', dy: -6, colour: [196, 212, 232], tiles: 5, curve: [0, .42, 14, 0] }], { after: Number.POSITIVE_INFINITY, path: 'lob', lobLift: 14, aimLift: 0, aim: 'ring' });

export const stoneSkin = effect('stone_skin', STONE, 46, [...gather('stone', [1, 5], 2.8),
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 12, life: 14, radius: [22, 9], squash: .5, rise: 14, tone: [1, 4], size: [1.5, 2], ramp: SOIL, lit: true, decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('stone-release', 9, [2, 5], 4), to: 4, ramp: DAWN },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: crackArt('stone-cracks', 24, 5, [0, 3], 'open', 6), ramp: SOIL, lit: true, to: 6 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: crackArt('stone-cracks-close', 24, 5, [0, 3], 'close', 6), ramp: SOIL, lit: true, from: 6, to: 46, fade: 20 },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 22, life: 16, burst: true, radius: [4, 26], squash: .5, hop: 9, tone: [4, 1], size: [2, 1], ramp: SOIL, lit: true },
], [glow([255, 226, 180], 2.6), { phase: 'impact', at: 'ground', dy: -14, colour: STONE_LIGHT, tiles: 3.6, curve: [0, 1.1, 8, .6, 22, 0] }], { path: 'none', aim: 'point' });

/** A fox of light. It walks where its cast says and gives its own blows, see `roams`. */
const FOX = { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', sides: true } as const;
export const spiritFriend = effect('spirit_friend', SPIRIT, 1, [...gather('friend', [1, 5], 3, .5),
  { kind: 'sprite', phase: 'charge', at: 'caster', dx: 0, dy: 3, depth: 'ground', art: sigilArt('friend-sign', 21, [1, 5], 9, 16, .5, .7), to: 46 },
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 16, life: 18, from: 8, radius: [20, 14], squash: .5, swirl: .4, rise: 26, tone: [2, 5], size: [1, 1], decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('friend-release', 11, [1, 5], 5), to: 5 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('friend-trail', 3, [1, 5], 6, 213), spacing: 4, life: 9, jitter: 4, rise: 3 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('friend-seed', 3.6, [1, 5], 1, 4, 215), every: 1.2 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('friend-shade', 11), ramp: ['#04222e'], alpha: .35, from: 3 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', dy: -8, art: puffArt('friend-born', 11, [1, 5], 8, 217), to: 8 },
  { ...FOX, art: foxArt('friend-stand', 'stand', [0, 5]), every: 4, gait: 'stand', from: 4 },
  { ...FOX, art: foxArt('friend-walk', 'walk', [0, 5]), every: 1.4, gait: 'walk', from: 4 },
  { ...FOX, phase: 'hit', art: foxArt('friend-bite', 'bite', [0, 5], 6), to: STRIDE_TICKS },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: -9, count: 9, life: 20, from: 4, radius: [4, 12], squash: .5, rise: 9, sway: 2, tone: [4, 1], size: [1, .5], decorative: true },
  { kind: 'sprite', phase: 'end', at: 'ground', depth: 'front', dy: -9, art: puffArt('friend-end', 11, [1, 5], 8, 219), to: 9 },
  { kind: 'motes', phase: 'end', at: 'ground', depth: 'front', dy: -9, count: 18, life: 14, burst: true, radius: [3, 16], rise: 18, sway: 2, tone: [5, 1], size: [1.5, .5] },
], [glow(SPIRIT_LIGHT, 3), { phase: 'flight', at: 'head', colour: SPIRIT_LIGHT, tiles: 3, curve: [0, .7, 60, .7] }, { phase: 'impact', at: 'ground', dy: -9, colour: SPIRIT_LIGHT, tiles: 3.8, curve: [0, 1.3, 8, .85, NEVER, .85] }, { phase: 'end', at: 'ground', dy: -9, colour: SPIRIT_LIGHT, tiles: 3.8, curve: [0, .9, 12, 0] }], { after: Number.POSITIVE_INFINITY, path: 'lob', lobLift: 10, aimLift: 0, roams: true });

/** One stamp of the staff, and the ground answers in three rings. */
export const quake = effect('quake', SOIL, 120, [...gather('quake', [1, 4], 3.4),
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 26, life: 9, from: 8, radius: [14, 58], squash: .5, hop: 6, tone: [4, 2], size: [1.5, 1], lit: true },
  { kind: 'sprite', phase: 'charge', at: 'caster', depth: 'ground', dy: 2, art: ringArt('quake-warn', 30, [2, 4], 8, 1.2), every: 1.6, from: 14 },
  // The foot of the staff comes down.
  { kind: 'sprite', phase: 'release', at: 'caster', dy: 2, depth: 'ground', art: ringArt('quake-stamp', 15, [2, 4], 5, 2), to: 5, lit: true },
  { kind: 'motes', phase: 'release', at: 'caster', dy: 2, depth: 'front', count: 12, life: 9, burst: true, radius: [3, 18], squash: .5, hop: 7, tone: [4, 2], size: [2, 1], lit: true },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: crackArt('quake-cracks', 72, 6, [0, 4], 'open', 8), lit: true, to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: crackArt('quake-cracks-close', 72, 6, [0, 4], 'close', 8), lit: true, from: 7, to: 120, fade: 50 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'behind', art: heaveArt('quake-heave-back', 62, 'back', [0, 4]), lit: true, to: 40 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', art: heaveArt('quake-heave-front', 62, 'front', [0, 4]), lit: true, to: 40 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('quake-ring', 78, [3, 4], 9, 1.6, .56), to: 8, alpha: .7 },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 54, life: 19, burst: true, radius: [10, 78], squash: .52, hop: 22, tone: [4, 1], size: [3, 1.5], lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 26, life: 17, burst: true, from: 6, radius: [16, 70], squash: .52, hop: 13, tone: [3, 0], size: [2.5, 1], lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 34, life: 34, from: 2, to: 56, radius: [14, 74], squash: .52, rise: 15, sway: 3, tone: [4, 3], size: [3, 2], lit: true, alpha: .45, decorative: true },
], [glow([255, 214, 150], 3.2), { phase: 'impact', at: 'ground', dy: SOLES - 4, colour: [255, 220, 164], tiles: 7, curve: [0, 1.5, 4, 1, 16, .3, 30, 0], flash: true }], { path: 'none', aim: 'ring' });

// ---- light ----
export const calm = effect('calm', BLOOM, 70, [...gather('calm', [1, 5], 2.4, .3),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('calm-release', 7, [1, 5], 5), to: 5 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('calm-trail', 2, [2, 5], 6, 221), spacing: 6, life: 12, jitter: 6, rise: -2 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: bloomArt('calm-flower', 24, 6, [1, 5]), to: 64, alpha: .88 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: -26, count: 14, life: 34, from: 2, to: 70, radius: [3, 17], squash: .6, swirl: .4, rise: -24, sway: 4, tone: [4, 2], size: [2, 1.5] },
], [glow(BLOOM_LIGHT, 2.6), { phase: 'flight', at: 'head', colour: BLOOM_LIGHT, tiles: 2.8, curve: [0, .7, 60, .7] }, { phase: 'impact', at: 'ground', dy: -8, colour: BLOOM_LIGHT, tiles: 4.2, curve: [0, .3, 14, 1, 44, .6, 66, 0] }], { aimLift: 6, aim: 'point' });

export const hangingLantern = effect('hanging_lantern', DAWN, 1, [...gather('lamp', [1, 5], 2.6),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('lamp-release', 8, [1, 5], 5), to: 5 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('lamp-trail', 2.2, [1, 5], 6, 223), spacing: 5, life: 9, jitter: 3, rise: 1 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('lamp-seed', 3.2, [1, 5], .6, 4, 225), every: 1.4 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('lamp-shade', 6), ramp: ['#000000'], alpha: .22, from: 2 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('lamp-birth', 15, [1, 5], 6, .4), to: 6 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: lampArt('lamp'), every: 3, from: 2 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 5, life: 34, from: 8, radius: [7, 13], squash: .8, swirl: .3, rise: 5, tone: [5, 2], size: [1, .5], decorative: true },
  { kind: 'sprite', phase: 'end', at: 'aim', depth: 'front', art: puffArt('lamp-end', 7, [1, 5], 7, 227), to: 7 },
  { kind: 'motes', phase: 'end', at: 'aim', depth: 'front', count: 12, life: 14, burst: true, radius: [2, 13], rise: 9, tone: [5, 1], size: [1.5, .5] },
], [glow(LAMP_LIGHT, 2.8), { phase: 'flight', at: 'head', colour: LAMP_LIGHT, tiles: 3, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'ground', dy: -10, colour: LAMP_LIGHT, tiles: 5.6, curve: [0, 1.4, 8, 1.1, NEVER, 1.1] }, { phase: 'end', at: 'ground', dy: -10, colour: LAMP_LIGHT, tiles: 5.6, curve: [0, 1.1, 12, 0] }], { after: Number.POSITIVE_INFINITY, path: 'lob', lobLift: 26, aimLift: 26, aim: 'point' });

export const chainOfLight = effect('chain_of_light', DAWN, 60, [...gather('links', [1, 5], 3),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('links-release', 11, [1, 5], 5), to: 5 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', endDy: SOLES - 4, depth: 'front', bend: 3, every: 4, width: 1, branches: 0, tone: [1, 5], to: 16 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', dy: SOLES - 4, endDy: SOLES - 4, depth: 'front', bend: 4, every: 4, width: 1, branches: 0, tone: [1, 5], hop: 4, to: 24 },
  { kind: 'motes', phase: 'impact', at: 'aim', dy: SOLES - 4, depth: 'front', count: 18, life: 16, burst: true, radius: [2, 16], rise: 6, tone: [5, 1], size: [1.5, .5], look: 'star' },
  { kind: 'sprite', phase: 'impact', at: 'aim', dy: SOLES - 4, depth: 'front', art: starArt('links-first', 16, [1, 5], 6, .3), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: sigilArt('links-sign', 16, [1, 5], 6, 12, .5, .16), to: 46 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: starArt('links-next', 14, [1, 5], 6, .3), inTurn: 4, stagger: 0, life: 7, scatter: 0, from: 4, dy: -12 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: sigilArt('links-sign', 16, [1, 5], 6, 12, .5, .16), inTurn: 4, stagger: 0, life: 42, scatter: 0, from: 4 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 22, life: 17, from: 6, to: 52, radius: [4, 13], squash: .5, rise: 32, sway: 2, tone: [5, 2], size: [1.5, .5] },
], [glow(MEND_LIGHT, 3), { phase: 'impact', at: 'ground', dy: -18, colour: MEND_LIGHT, tiles: 5, curve: [0, 1.4, 8, .9, 34, 0] }, ...[0, 1, 2].map(cell => ({ phase: 'impact', at: 'ground', cell, dy: -10, colour: MEND_LIGHT, tiles: 4.6, curve: [cell * 4 + 3, 0, cell * 4 + 5, 1.3, 24, .7, 42, 0] }) as const)], { path: 'none', aim: 'point', friends: true });

export const mirror = effect('mirror', GLASS, 40, [...gather('mirror', [1, 5], 2.6),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('mirror-release', 10, [1, 5], 5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'aim', dy: -34, depth: 'front', art: mirrorArt('mirror-disc', 11, [0, 5]), to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('mirror-ring', 27, [1, 5], 8, 1.4), from: 4, to: 13 },
  { kind: 'motes', phase: 'impact', at: 'aim', dy: -34, depth: 'front', count: 18, life: 15, burst: true, from: 9, radius: [6, 24], rise: -16, tone: [5, 1], size: [1.5, .5], look: 'star' },
], [glow(GLASS_LIGHT, 2.8), { phase: 'impact', at: 'aim', dy: -20, colour: GLASS_LIGHT, tiles: 4.6, curve: [0, 1.2, 9, 1.4, 22, 0] }], { path: 'none', aim: 'point' });

/** Stars fall from a clear sky. Each shows its place on the ground before it lands, and leaves its glitter there. */
export const starfall = effect('starfall', STAR, 100, [...gather('stars', [1, 5], 3.4, .4),
  { kind: 'motes', phase: 'charge', at: 'caster', dy: -40, depth: 'front', count: 22, life: 18, from: 6, radius: [46, 30], squash: .5, swirl: .3, tone: [1, 5], size: [1, 1.5], look: 'star', decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('stars-release', 14, [1, 5], 5), to: 5 },
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 16, life: 14, burst: true, radius: [2, 9], rise: 56, tone: [5, 1], size: [1.5, .5] },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'ground', art: ringArt('stars-sign', 13, [2, 4], 7, 1.1), strikes: 'cell', to: 14, every: 2 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: fallingStarArt('stars-star', 118, 44, [0, 5], 9), strikes: 'cell', from: 5, to: 14 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -4, art: starArt('stars-hit', 22, [0, 5], 6, .1), strikes: 'cell', from: 14, to: 20 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'ground', art: ringArt('stars-ring', 27, [1, 5], 7, 2), strikes: 'cell', from: 14, to: 22 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'ground', art: glintArt('stars-mark', 13, [0, 5]), strikes: 'cell', from: 15, to: 92, fade: 30 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', strikes: 'cell', count: 14, life: 20, burst: true, from: 14, radius: [2, 24], squash: .5, hop: 15, tone: [5, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', strikes: 'cell', count: 4, life: 24, from: 20, to: 88, radius: [2, 11], squash: .5, rise: 12, tone: [5, 2], size: [1, 1], look: 'star', decorative: true },
], [glow(STAR_LIGHT, 3.4), { phase: 'impact', at: 'aim', strikes: true, dx: -14, dy: -40, colour: STAR_LIGHT, tiles: 3.4, curve: [5, 0, 8, 1, 12, 1, 14, 0] }, { phase: 'impact', at: 'aim', strikes: true, dy: -6, colour: [255, 240, 208], tiles: 6, curve: [14, 1.7, 17, 1.1, 26, .6], flash: true }, { phase: 'impact', at: 'aim', strikes: true, colour: STAR_LIGHT, tiles: 4, curve: [22, .5, 50, .4, 80, 0] }], { path: 'none', aimLift: 0, aim: 'ring', strikes: true, stays: true });

// ---- what stays on someone or something ----
/** Off its feet: wind holds it, and small stones go round it. */
export const lifted = state('lifted', WIND, [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: shadeArt('lifted-shade', 11), ramp: ['#000000'], alpha: .3 },
  ...both.map(({ depth, half }) => ({ kind: 'sprite', phase: 'impact', at: 'caster', depth, art: gustArt(`lifted-${half}`, 16, 28, half, [0, 4], 4), every: 1 }) as const),
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -4, count: 10, life: 16, radius: [11, 17], squash: .4, swirl: 1, rise: 18, tone: [4, 2], size: [2, 1.5], ramp: SOIL, lit: true },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', count: 14, life: 12, burst: true, radius: [3, 18], squash: .5, hop: 5, tone: [4, 1], size: [2, 1], ramp: SOIL, lit: true },
], [{ phase: 'impact', at: 'caster', dy: -12, colour: AIR_LIGHT, tiles: 2.8, curve: [0, .4, 6, .7, NEVER, .7] }]);
/** At peace: petals go slowly round its head. */
export const calmed = state('calmed', BLOOM, [
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -27, count: 6, life: 40, radius: [9, 10], squash: .4, swirl: 1, tone: [4, 3], size: [2, 2] },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -24, count: 4, life: 46, radius: [4, 10], squash: .5, rise: -20, sway: 4, tone: [3, 1], size: [1.5, 1], decorative: true },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', dy: -24, count: 8, life: 12, burst: true, radius: [8, 20], squash: .7, rise: 6, tone: [4, 1], size: [2, .5] },
], [{ phase: 'impact', at: 'caster', dy: -18, colour: BLOOM_LIGHT, tiles: 2.4, curve: [0, .2, 20, .55, NEVER, .55] }]);
/** Cold met water: it stands in a block of ice. */
export const frozen = state('frozen', ICE, [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: scorchArt('frozen-rime', 17, [0, 4], 6, 231), ramp: RIME, lit: true, alpha: .9, to: NEVER },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'behind', art: iceArt('frozen-back', 32, [0, 5], 'back', 8), from: -2, to: 34 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'front', art: iceArt('frozen-front', 24, [0, 5], 'front', 8), from: -2, to: 34 },
  { kind: 'sprite', phase: 'impact', at: 'caster', dy: -14, depth: 'front', art: starArt('frozen-snap', 17, [1, 5], 5, .4), to: 5 },
  { kind: 'motes', phase: 'end', at: 'caster', dy: -12, depth: 'front', count: 24, life: 14, burst: true, radius: [3, 24], squash: .7, hop: 10, rise: -10, tone: [5, 1], size: [2, .5] },
], [{ phase: 'impact', at: 'caster', dy: -12, colour: ICE_LIGHT, tiles: 4, curve: [0, 1.5, 5, .8, NEVER, .6] }, { phase: 'end', at: 'caster', dy: -12, colour: ICE_LIGHT, tiles: 4, curve: [0, .8, 10, 0] }]);
/** Lightning met water: it runs all over the body. */
export const jolted = state('jolted', BOLT, [
  { kind: 'arc', phase: 'impact', at: 'caster', end: 'caster', dx: -7, dy: -3, endDx: 6, endDy: -26, depth: 'front', bend: 7, every: 1.5, width: 1, branches: 2, tone: [1, 4] },
  { kind: 'arc', phase: 'impact', at: 'caster', end: 'caster', dx: 9, dy: -5, endDx: -6, endDy: -22, depth: 'front', bend: 6, every: 2, width: .5, branches: 1, tone: [2, 4] },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: ringArt('jolted-ring', 26, [1, 4], 7, 1.6), to: 8 },
  { kind: 'motes', phase: 'impact', at: 'caster', dy: -12, depth: 'front', count: 16, life: 9, radius: [4, 17], squash: .8, tone: [4, 1], size: [1.5, .5] },
], [{ phase: 'impact', at: 'caster', dy: -12, colour: FLASH_BOLT, tiles: 5, curve: [0, 1.7, 4, 1, NEVER, .7], flash: true, flicker: .2 }]);
/** Its own shot came back. */
export const reflected = state('reflected', GLASS, [
  { kind: 'sprite', phase: 'impact', at: 'caster', dy: -14, depth: 'front', art: starArt('reflected-hit', 18, [1, 5], 6, .2), to: 7 },
  { kind: 'motes', phase: 'impact', at: 'caster', dy: -14, depth: 'front', count: 16, life: 12, burst: true, radius: [2, 19], hop: 5, tone: [5, 1], size: [1.5, .5], look: 'star' },
], [{ phase: 'impact', at: 'caster', dy: -14, colour: GLASS_LIGHT, tiles: 4.4, curve: [0, 1.5, 4, .9, 11, 0] }]);
const plates = (id: string, look: 'stone' | 'glass', every: number, tones: readonly [number, number], lit: boolean): Layers => both.flatMap(({ depth, half }) => [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth, lit, art: slabArt(`${id}-grow-${half}`, look, half, tones, 'grow'), to: 9 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth, lit, art: slabArt(`${id}-${half}`, look, half, tones, 'hold', look === 'glass' ? 12 : 8), every, from: 9 },
  { kind: 'sprite', phase: 'end', at: 'caster', depth, lit, art: slabArt(`${id}-break-${half}`, look, half, tones, 'break'), to: 12 }] as const);
export const stoneskin = state('stoneskin', STONE, [...plates('plates', 'stone', 5, [0, 5], true),
  { kind: 'motes', phase: 'hit', at: 'caster', dy: -14, depth: 'front', count: 10, life: 11, burst: true, radius: [5, 17], hop: 6, tone: [5, 2], size: [2, 1], lit: true },
  { kind: 'motes', phase: 'end', at: 'caster', dy: -6, depth: 'front', count: 18, life: 14, burst: true, radius: [6, 24], squash: .6, hop: 8, tone: [4, 1], size: [2.5, 1], lit: true },
]);
export const mirrored = state('mirrored', GLASS, [...plates('panes', 'glass', 3, [0, 5], false),
  { kind: 'sprite', phase: 'hit', at: 'caster', dx: 8, dy: -18, depth: 'front', art: starArt('panes-hit', 19, [1, 5], 6, .3), to: 7 },
  { kind: 'motes', phase: 'end', at: 'caster', dy: -17, depth: 'front', count: 20, life: 14, burst: true, radius: [12, 28], squash: .8, rise: -12, tone: [5, 1], size: [1.5, .5], look: 'star' },
], [{ phase: 'impact', at: 'caster', dy: -16, colour: GLASS_LIGHT, tiles: 3.6, curve: [0, .3, 9, .8, NEVER, .8] }, { phase: 'hit', at: 'caster', dy: -16, colour: GLASS_LIGHT, tiles: 5, curve: [0, 1.6, 8, .8] }, { phase: 'end', at: 'caster', dy: -16, colour: GLASS_LIGHT, tiles: 3.6, curve: [0, .8, 10, 0] }]);
/** Fire in tall grass, on one tile. Up to nine burn side by side and their lights add up, so each gives little. */
export const ablaze = state('ablaze', FIRE, [
  { kind: 'sprite', phase: 'impact', at: 'caster', dy: 2, depth: 'ground', art: scorchArt('grass-scorch', 10, [0, 5], 8, 233), ramp: EMBER, lit: true, alpha: .7, to: NEVER },
  { kind: 'sprite', phase: 'impact', at: 'caster', dx: 3, dy: -3, depth: 'behind', art: flameArt('grass-back', 17, 5.8, [2, 7], 8, 235), every: 1.4 },
  { kind: 'sprite', phase: 'impact', at: 'caster', dx: -3, dy: 4, depth: 'front', art: flameArt('grass-front', 9, 4.4, [2, 7], 8, 237), every: 1.3 },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', count: 6, life: 20, radius: [2, 8], squash: .5, rise: 32, sway: 4, tone: [6, 1], size: [1.5, .5], decorative: true },
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'behind', count: 3, life: 26, radius: [1, 7], squash: .5, rise: 40, sway: 5, tone: [3, 1], size: [3, 1.5], ramp: SMOKE, lit: true, decorative: true },
  { kind: 'sprite', phase: 'end', at: 'caster', dy: 2, depth: 'ground', art: scorchArt('grass-ash', 10, [0, 2], 6, 233), ramp: EMBER, lit: true, alpha: .6, fade: 14, to: 16 },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', count: 5, life: 16, radius: [1, 8], squash: .5, rise: 20, sway: 5, tone: [3, 1], size: [2.5, 1], ramp: SMOKE, lit: true },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', count: 5, life: 14, radius: [1, 9], squash: .5, rise: 5, tone: [5, 1], size: [1, .5] },
], [{ phase: 'impact', at: 'caster', dy: -8, colour: [255, 190, 112], tiles: 4.4, curve: [0, .2, 5, .3, NEVER, .3], flicker: .14 }, { phase: 'end', at: 'caster', dy: -8, colour: [255, 190, 112], tiles: 4.4, curve: [0, .28, 12, 0] }]);

export const CHARMS: readonly SpellEffect[] = [warmBreeze, calm, hangingLantern, lift, rootBridge, fairWind, arrowShell, mistVeil, stoneSkin, chainOfLight, mirror, spiritFriend, quake, starfall];
export const CHARM_STATES: readonly SpellEffect[] = [lifted, calmed, frozen, jolted, reflected, stoneskin, mirrored, ablaze];
