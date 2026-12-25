import { burstArt, cloudArt, flameArt, orbArt, puffArt, ringArt, scorchArt, starArt } from './spell-effect-art.js';
import { dentArt, fieldArt, flameRing, meteorArt, moonArt, plateArt, rootArt, shadeArt, shellArt, sigilArt } from './spell-effect-shapes.js';
import { SPELL_RAMPS } from './spell-effect-ramps.js';
import { BOLT_LIGHT, crackle, effect, FIRE_LIGHT, gather, glow, SOLES, state, struck } from './spell-effects-roads.js';

/** The later spells of the roads Fire, Storm, Rain and Light: rings, lines and storms, and what they leave on someone. */
const { fire: FIRE, ember: EMBER, smoke: SMOKE, bolt: BOLT, scar: SCAR, water: WATER, leaf: LEAF, ward: WARD, dawn: DAWN, root: ROOT, soil: SOIL, thunder: THUNDER, thunderLit: LIT, moon: MOON, rime: RIME } = SPELL_RAMPS;
const FLASH_FIRE = [255, 206, 128] as const, FLASH_BOLT = [214, 228, 255] as const, WARD_LIGHT = [255, 210, 120] as const, DAWN_LIGHT = [255, 244, 206] as const, LEAF_LIGHT = [220, 240, 166] as const, MOON_LIGHT = [190, 208, 255] as const;
/** Clouds hang this high. */
const SKY = -72, MOON_HIGH = -66;

// ---- fire ----
export const flameBurst = effect('flame_burst', FIRE, 130, [...gather('burst', [1, 7], 3.4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('burst-release', 9, [2, 7], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('burst-trail', 4, [1, 7], 6, 79), spacing: 5, life: 5, jitter: 3, rise: 3 },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('burst-head', 5, [2, 7], 1.9, 4, 80), every: .9 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('burst-scorch', 34, [0, 5], 9, 81), ramp: EMBER, lit: true, from: 4, to: 130, fade: 50 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('burst-ring', 45, [2, 7], 8, 2.6), to: 9 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'behind', art: flameRing('burst-back', 40, 'back', [0, 7], 9), to: 14 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: flameRing('burst-front', 40, 'front', [0, 7], 9), to: 14 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: burstArt('burst-hit', 9, [1, 7], 7, 8, 82), stagger: 2, life: 7, scatter: 0, dy: -8, from: 1 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 34, life: 22, burst: true, radius: [8, 52], squash: .5, hop: 12, rise: 6, tone: [6, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 14, life: 22, from: 11, to: 70, radius: [12, 36], squash: .5, rise: 24, sway: 3, tone: [3, 1], size: [2.5, 1], ramp: SMOKE, lit: true, decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 14, life: 18, from: 12, to: 96, radius: [10, 36], squash: .5, rise: 13, sway: 2, tone: [5, 1], size: [1, .5], decorative: true },
], [glow(FIRE_LIGHT, 3.6), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 4.2, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'ground', dy: -6, colour: FLASH_FIRE, tiles: 8, curve: [0, 1.9, 4, 1.4, 14, .8], flash: true }, { phase: 'impact', at: 'ground', colour: [255, 150, 74], tiles: 5.4, curve: [12, .8, 40, .5, 80, 0], flicker: .14 }], { aimLift: 4, aim: 'ring' });

export const flameWall = effect('flame_wall', FIRE, 56, [...gather('wall', [1, 7]),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('wall-release', 8, [2, 7], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('wall-trail', 3.4, [1, 6], 6, 83), spacing: 5, life: 6, jitter: 3, rise: 3 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('wall-scorch', 12, [0, 5], 8, 85), ramp: EMBER, lit: true, stagger: 5, life: 46, scatter: 3, from: 2, span: 'stays' },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: burstArt('wall-burst', 9, [1, 7], 8, 8, 87), stagger: 5, life: 8, scatter: 2, dy: -5 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'behind', art: flameArt('wall-back', 27, 7.5, [0, 6], 8, 89), stagger: 5, life: 8, repeat: 8, scatter: 0, dy: -3, dx: 6, from: 3, to: 2, span: 'stays' },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('wall-front', 21, 8, [1, 7], 8, 91), stagger: 5, life: 8, repeat: 8, scatter: 0, dy: 2, from: 3, to: 8, span: 'stays' },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('wall-low', 8, 4, [1, 6], 8, 93), stagger: 7, life: 9, repeat: 9, scatter: 0, dy: 2, to: 44, span: 'goes' },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 34, life: 22, from: 4, to: 24, span: 'stays', radius: [1, 9], squash: .4, rise: 42, sway: 4, tone: [6, 1], size: [1.5, .5], decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'behind', cells: true, count: 14, life: 26, from: 10, to: 44, span: 'stays', radius: [1, 9], squash: .4, rise: 52, sway: 5, tone: [3, 1], size: [3, 1.5], ramp: SMOKE, lit: true, decorative: true },
], [glow(FIRE_LIGHT, 3.4), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 4, curve: [0, 1, 60, 1] }, { phase: 'impact', at: 'ground', dy: -8, colour: FLASH_FIRE, tiles: 7.4, curve: [0, 1.7, 5, 1.2, 12, .6], flash: true },
  // Close to the flames it is brighter and paler, or night takes the yellow out of them.
  ...[1, 3].map(cell => ({ phase: 'impact', at: 'ground', cell, dy: -14, colour: FLASH_FIRE, tiles: 3.4, curve: [2, .4, 7, 1.7], span: 'stays', flicker: .1 }) as const),
  ...[0, 2, 4].flatMap(cell => [{ phase: 'impact', at: 'ground', cell, dy: -8, colour: FIRE_LIGHT, tiles: 5.4, curve: [3, .7, 8, 1.2], span: 'stays', flicker: .12 }, { phase: 'impact', at: 'ground', cell, dy: -8, colour: FIRE_LIGHT, tiles: 5.4, curve: [0, 1.1, 12, .5, 44, 0], span: 'goes', flicker: .14 }] as const)], { aimLift: 4, aim: 'line', stays: true });

/** The shade of each stone lies on the ground twelve ticks before it lands. */
export const emberStorm = effect('ember_storm', FIRE, 96, [...gather('storm', [1, 7], 3.4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('storm-release', 10, [2, 7], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('storm-trail', 3.6, [1, 6], 6, 95), spacing: 5, life: 7, jitter: 3, rise: 3 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'ground', art: shadeArt('storm-shade', 11), ramp: ['#000000'], alpha: .3, strikes: 'cell', to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'ground', art: scorchArt('storm-scorch', 13, [0, 5], 9, 97), ramp: EMBER, lit: true, strikes: 'cell', from: 12, to: 96, fade: 40 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: meteorArt('storm-stone', 96, 34, [0, 7], 9), strikes: 'cell', from: 3, to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: burstArt('storm-burst', 14, [0, 7], 10, 11, 99), strikes: 'cell', from: 12, to: 21, dy: -3 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: flameArt('storm-after', 9, 3.6, [1, 6], 8, 101), strikes: 'cell', from: 19, to: 54, every: 1.4, fade: 12 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', strikes: 'cell', count: 12, life: 20, burst: true, from: 12, radius: [2, 22], squash: .5, hop: 13, tone: [6, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', strikes: 'cell', count: 3, life: 26, from: 18, to: 80, radius: [1, 9], squash: .5, rise: 34, sway: 5, tone: [3, 1], size: [3, 1.5], ramp: SMOKE, lit: true, decorative: true },
], [glow(FIRE_LIGHT, 3.6), { phase: 'flight', at: 'head', colour: FIRE_LIGHT, tiles: 4.2, curve: [0, 1, 60, 1] }, 
  // The stone lights its own way down.
  { phase: 'impact', at: 'aim', strikes: true, dx: 16, dy: -50, colour: FLASH_FIRE, tiles: 3, curve: [2, 0, 4, 1.1, 8, .9, 10, 0] }, { phase: 'impact', at: 'aim', strikes: true, dx: 6, dy: -24, colour: FLASH_FIRE, tiles: 3.4, curve: [6, 0, 9, 1.1, 12, 1.1, 13, 0] },
  { phase: 'impact', at: 'aim', strikes: true, dy: -6, colour: FLASH_FIRE, tiles: 6.6, curve: [12, 1.7, 15, 1.2, 22, .8], flash: true }, { phase: 'impact', at: 'aim', strikes: true, colour: FIRE_LIGHT, tiles: 4.6, curve: [8, .3, 12, .9, 40, .6, 60, 0], flicker: .2 }], { path: 'lob', lobLift: 60, aimLift: 0, aim: 'ring', strikes: true, stays: true });

// ---- storm ----
export const chainLightning = effect('chain_lightning', BOLT, 90, [...crackle('chain'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('chain-release', 11, [1, 4], 4), to: 4 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', bend: 8, every: 2, width: 1, branches: 4, tone: [1, 4], to: 9 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', endDy: -8, depth: 'front', bend: 8, every: 2, width: 1, branches: 0, tone: [1, 4], hop: 2.5, to: 19 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: starArt('chain-hit', 15, [1, 4], 5, .5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('chain-scar', 9, [0, 5], 8, 115), ramp: SCAR, lit: true, from: 1, to: 80, fade: 30 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('chain-scar-more', 7, [0, 5], 8, 117), ramp: SCAR, lit: true, stagger: 6, life: 70, scatter: 0, from: 4 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: starArt('chain-jump', 12, [1, 4], 5, .3), stagger: 6, life: 5, scatter: 0, from: 3, dy: -8 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 40, life: 9, from: 3, to: 34, radius: [2, 15], squash: .7, hop: 7, tone: [4, 1], size: [1.5, .5] }, ...struck(0, false),
], [glow(BOLT_LIGHT, 3.2), { phase: 'release', at: 'origin', colour: BOLT_LIGHT, tiles: 4.6, curve: [0, 1.3, 9, 1, 14, 0] }, { phase: 'impact', at: 'aim', colour: FLASH_BOLT, tiles: 7, curve: [0, 1.9, 3, 1.1, 16, .7, 30, 0], flash: true }, ...[0, 1, 2, 3].map(cell => ({ phase: 'impact', at: 'aim', cell, dy: -8, colour: BOLT_LIGHT, tiles: 4.6, curve: [cell * 2.5 + 2, 0, cell * 2.5 + 3, 1.15, 18, .8, 28, 0] }) as const)], { aim: 'point', jumps: true });

export const thunderclap = effect('thunderclap', BOLT, 60, [...crackle('clap'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('clap-release', 10, [1, 4], 4), to: 4 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: scorchArt('clap-scar', 21, [0, 5], 8, 121), ramp: SCAR, lit: true, alpha: .8, from: 1, to: 60, fade: 30 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('clap-ring', 47, [2, 4], 8, 2.6), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('clap-ring-late', 40, [0, 3], 8, 1.2), from: 2, to: 11 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES - 6, depth: 'front', art: starArt('clap-heart', 21, [1, 4], 5, .2), to: 4 },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 26, life: 12, burst: true, radius: [10, 50], squash: .5, hop: 5, tone: [4, 1], size: [2, .5], look: 'star' },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 26, life: 22, burst: true, from: 1, radius: [14, 48], squash: .5, rise: 9, tone: [4, 2], size: [3, 1.5], ramp: SMOKE, lit: true },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: starArt('clap-hit', 13, [1, 4], 5, .4), stagger: 1, life: 5, scatter: 0, from: 1, dy: -8 },
], [glow(BOLT_LIGHT, 3), { phase: 'impact', at: 'ground', dy: SOLES - 6, colour: FLASH_BOLT, tiles: 8, curve: [0, 1.9, 3, 1.2, 10, .5, 20, 0], flash: true }], { path: 'none', aim: 'ring', jumps: true });

/** A black cloud gathers. It lights up from within, then the bolt comes down, four ticks after its sign. */
export const thunderhead = effect('thunderhead', BOLT, 84, [...crackle('thunder'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('thunder-release', 9, [1, 4], 4), to: 4 },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('thunder-trail', 3, [1, 4], 6, 119), spacing: 5, life: 6, jitter: 3, rise: 0 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: shadeArt('thunder-shade', 44), ramp: ['#000000'], alpha: .2, from: 2, to: 6, span: 'stays' },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: SKY, lit: true, ramp: THUNDER, to: 7, art: cloudArt('thunder-gather', 44, [0, 5], 'gather', 6) },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: SKY, lit: true, ramp: THUNDER, from: 7, to: 0, span: 'stays', every: 3.2, art: cloudArt('thunder-cloud', 44, [0, 5], 'hang', 4) },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: SKY, lit: true, ramp: THUNDER, to: 12, span: 'goes', art: cloudArt('thunder-part', 44, [0, 5], 'part', 6) },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', dy: SKY + 16, count: 26, life: 7, from: 8, to: 6, span: 'stays', radius: [0, 38], squash: .15, rise: -62, tone: [2, 1], size: [.5, .5], look: 'streak', ramp: WATER, decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: SKY, ramp: LIT, strikes: 'place', from: 3, to: 9, every: 3.2, art: cloudArt('thunder-cloud-lit', 44, [0, 5], 'hang', 4) },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'ground', dy: SKY + 8, depth: 'front', strikes: 'cell', bend: 11, every: 2.5, width: 2, branches: 4, tone: [1, 4], from: 4, to: 10 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', strikes: 'cell', art: scorchArt('thunder-scar', 12, [0, 5], 9, 123), ramp: SCAR, lit: true, from: 5, to: 82, fade: 30 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', strikes: 'cell', art: ringArt('thunder-ring', 25, [1, 4], 6, 1.8), from: 4, to: 11 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', strikes: 'cell', dy: -2, art: starArt('thunder-hit', 17, [1, 4], 5, .2), from: 4, to: 9 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', strikes: 'cell', count: 16, life: 14, burst: true, from: 4, radius: [2, 22], squash: .5, hop: 13, tone: [4, 1], size: [1.5, .5] },
], [glow(BOLT_LIGHT, 3), { phase: 'flight', at: 'head', colour: BOLT_LIGHT, tiles: 3.6, curve: [0, 1, 60, 1] },
  { phase: 'impact', at: 'ground', strikes: true, dy: -4, colour: FLASH_BOLT, tiles: 8, curve: [3, .8, 4, 1.9, 7, 1.2, 12, .5, 20, 0], flash: true }], { path: 'lob', lobLift: 72, aimLift: 0, aim: 'ring', strikes: true, stays: true });

/** A bolt goes into the glass and climbs about in it. */
export const charge = effect('charge', BOLT, 46, [...crackle('jar'),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('jar-release', 10, [1, 4], 4), to: 4 },
  { kind: 'arc', phase: 'impact', at: 'origin', end: 'aim', depth: 'front', bend: 6, every: 2, width: 1, branches: 2, tone: [1, 4], to: 14 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', dy: 8, endDy: -16, depth: 'front', bend: 7, every: 3, width: 1, branches: 1, tone: [2, 4], from: 2, to: 26 },
  { kind: 'arc', phase: 'impact', at: 'aim', end: 'aim', dx: -5, dy: 4, endDx: 5, endDy: -12, depth: 'front', bend: 6, every: 4, width: 1, branches: 0, tone: [1, 3], from: 8, to: 36, decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -14, art: starArt('jar-hit', 14, [1, 4], 5, .4), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('jar-ring', 22, [1, 4], 7, 1.5), from: 2, to: 10 },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', dy: -8, count: 22, life: 12, burst: true, radius: [3, 19], squash: .7, hop: 6, tone: [4, 1], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', dy: -8, count: 8, life: 9, from: 12, to: 44, radius: [5, 11], squash: .8, rise: 5, tone: [4, 1], size: [1, .5], look: 'star', decorative: true },
], [glow(BOLT_LIGHT, 3.2), { phase: 'impact', at: 'aim', dy: -8, colour: FLASH_BOLT, tiles: 6, curve: [0, 1.7, 4, 1.2, 14, .9, 28, .7, 46, 0], flash: true, flicker: .1 }], { path: 'none', aim: 'point', aimLift: 6 });

// ---- rain ----
/** Plates of ice close over the water, one after the other. Two seconds before they go they crack. */
export const icePath = effect('ice_path', RIME, 40, [...gather('floe', [1, 5], 2.8),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('floe-release', 9, [1, 5], 5), to: 5 },
  ...([0, 1] as const).flatMap(half => { const seed = 5 + half * 18, plate = { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', lit: true, half, scatter: 0 } as const; return [
    { ...plate, art: plateArt(`floe-grow${half}`, [0, 5], 'grow', seed), inTurn: 3, stagger: 0, life: 7, to: 40 },
    { ...plate, art: plateArt(`floe${half}`, [0, 5], 'hold', seed), inTurn: 3, stagger: 0, life: 4, repeat: 4, from: 7, to: -36, span: 'stays' },
    { ...plate, art: plateArt(`floe-crack${half}`, [0, 5], 'crack', seed, 9), stagger: 0, life: 52, from: -40, to: 14, span: 'goes' },
  ] as const; }),
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('floe-ring', 15, [1, 5], 6, 1.2, .6), inTurn: 3, stagger: 0, life: 7, scatter: 0, to: 40 },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 30, life: 13, to: 26, radius: [2, 11], squash: .7, hop: 8, tone: [5, 2], size: [1.5, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 8, life: 20, from: 20, to: -20, span: 'stays', radius: [0, 9], squash: .8, tone: [5, 4], size: [1, 1], look: 'star', decorative: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', cells: true, count: 26, life: 12, from: -8, to: 10, span: 'goes', radius: [2, 12], squash: .7, hop: 5, tone: [5, 1], size: [1.5, .5] },
], [glow(MOON_LIGHT, 3), ...[0, 2, 4].map(cell => ({ phase: 'impact', at: 'ground', cell, colour: [176, 220, 255], tiles: 3.6, curve: [cell * 3, 0, cell * 3 + 4, .8, 40, .28], span: 'stays' }) as const), ...[0, 2, 4].map(cell => ({ phase: 'impact', at: 'ground', cell, colour: [176, 220, 255], tiles: 3.6, curve: [0, .28, 12, 0], span: 'goes' }) as const)], { path: 'none', aim: 'point', stays: true, tiles: true });

/** The moon comes down low over the field. What stands there keeps its light until it is cut. */
export const harvestMoon = effect('harvest_moon', MOON, 30, [...gather('moon', [1, 5], 3.2, .3),
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'front', count: 14, life: 16, radius: [30, 24], squash: .55, rise: 26, tone: [2, 5], size: [1, 1], look: 'star', decorative: true },
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('moon-release', 12, [1, 5], 5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: fieldArt('moon-field-open', 88, 'open'), ramp: ['#b9c8f4'], alpha: .2, to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: fieldArt('moon-field', 88, 'hold'), ramp: ['#b9c8f4'], alpha: .2, from: 12, to: 24, span: 'stays', fade: 24 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: MOON_HIGH, art: ringArt('moon-halo', 44, [1, 4], 10, 1.4, 1), from: 6, to: 24 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: MOON_HIGH, art: moonArt('moon-wax', 21, [0, 5], 'wax', 10), to: 14 },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: MOON_HIGH, art: moonArt('moon-full', 21, [0, 5], 'hang'), from: 14, to: 0, span: 'stays' },
  { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: MOON_HIGH, art: moonArt('moon-wane', 21, [0, 5], 'wane', 8), to: 20, span: 'goes' },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES - 40, count: 46, life: 40, from: 8, to: 10, span: 'stays', radius: [4, 84], squash: .9, rise: -40, sway: 2, tone: [5, 2], size: [1.5, 1] },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', dy: SOLES, count: 26, life: 18, from: 20, to: 24, span: 'stays', radius: [10, 86], squash: 1, tone: [5, 3], size: [1.5, 1], look: 'star', decorative: true },
], [glow(MOON_LIGHT, 3.2), { phase: 'impact', at: 'ground', dy: SOLES, colour: MOON_LIGHT, tiles: 8, curve: [0, .3, 14, 1.35, 30, 1.1], span: 'stays' }, { phase: 'impact', at: 'ground', dy: SOLES, colour: MOON_LIGHT, tiles: 8, curve: [0, 1.1, 26, 0], span: 'goes' }, { phase: 'impact', at: 'aim', dy: MOON_HIGH, colour: [206, 218, 255], tiles: 3.2, curve: [0, .5, 12, 1.5], span: 'stays' }, { phase: 'impact', at: 'aim', dy: MOON_HIGH, colour: [206, 218, 255], tiles: 3.2, curve: [0, 1.5, 17, 1, 24, 0], span: 'goes' }], { path: 'none', aim: 'ring', stays: true });
/** Roots break through a ring of ground. Those who are caught show it themselves, see `held`. */
export const rootSnare = effect('root_snare', LEAF, 70, [...gather('snare', [1, 5], 2.6, -.5),
  { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 10, life: 10, burst: true, radius: [2, 12], rise: 4, sway: 2, tone: [5, 2], size: [1.5, .5], lit: true },
  { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('snare-trail', 2.4, [1, 5], 6, 181), spacing: 5, life: 8, jitter: 4, rise: 2, lit: true },
  { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('snare-seed', 3.2, [0, 4], .6, 4, 183), every: 1.5, ramp: ROOT, lit: true },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('snare-soil', 27, [0, 3], 8, 185), ramp: SOIL, lit: true, alpha: .8, to: 70, fade: 30 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('snare-ring', 29, [1, 5], 7, 1.6), to: 7 },
  ...([[-19, -5], [-8, 9], [10, -10], [20, 3], [6, 11]] as const).flatMap(([dx, dy], k) => [
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: dy < 0 ? 'behind' : 'front', dx, dy, art: rootArt('snare-root', 15, 'front', [0, 5], 'grow'), ramp: ROOT, lit: true, from: k % 3, to: 7 + k % 3 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: dy < 0 ? 'behind' : 'front', dx, dy, art: rootArt('snare-root-sink', 15, 'front', [0, 5], 'sink'), ramp: ROOT, lit: true, from: 7 + k % 3, to: 26 + k * 2 }] as const),
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 26, life: 17, burst: true, radius: [6, 32], squash: .5, hop: 13, tone: [4, 1], size: [2, 1], ramp: SOIL, lit: true },
  { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 12, life: 22, burst: true, from: 3, radius: [6, 28], squash: .5, rise: 14, sway: 3, tone: [4, 2], size: [1.5, 1], lit: true, decorative: true },
], [{ phase: 'charge', at: 'tip', colour: LEAF_LIGHT, tiles: 2.4, curve: [0, .1, 8, .7, 400, .7] }, { phase: 'flight', at: 'head', colour: LEAF_LIGHT, tiles: 2.6, curve: [0, .7, 60, .7] }, { phase: 'impact', at: 'ground', dy: -6, colour: LEAF_LIGHT, tiles: 4, curve: [0, .8, 8, .7, 30, 0] }], { aimLift: 4, aim: 'ring' });

// ---- light ----
/** The shell itself is the state `warded`. */
export const ward = effect('ward', WARD, 40, [...gather('ward', [1, 5], 2.6),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('ward-release', 9, [1, 5], 5), to: 5 },
  { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', dy: SOLES, art: ringArt('ward-ring', 29, [1, 5], 7, 1.6), to: 7 },
], [glow(WARD_LIGHT, 2.8), { phase: 'impact', at: 'aim', dy: -16, colour: WARD_LIGHT, tiles: 4.6, curve: [0, 1.5, 6, .8, 16, 0] }], { path: 'none', aim: 'point' });

/** White from the middle outwards. */
export const daybreak = effect('daybreak', DAWN, 80, [...gather('dawn', [1, 5], 3.4),
  { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('dawn-release', 12, [1, 5], 5), to: 5 },
  { kind: 'motes', phase: 'charge', at: 'caster', depth: 'ground', count: 18, life: 6, radius: [34, 4], squash: .5, tone: [1, 5], size: [1, 1.5], decorative: true },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: sigilArt('dawn-sign', 27, [1, 5], 12, 10, .5, .1), to: 60 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('dawn-ring', 50, [2, 5], 7, 3.4, .56), to: 7 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES, depth: 'ground', art: ringArt('dawn-ring-wide', 88, [1, 5], 7, 2, .56), from: 2, to: 12 },
  { kind: 'sprite', phase: 'impact', at: 'ground', dy: SOLES - 10, depth: 'front', art: starArt('dawn-heart', 30, [1, 5], 6, .1), to: 6 },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 54, life: 16, burst: true, radius: [10, 98], squash: .56, rise: 5, tone: [5, 1], size: [2, .5] },
  { kind: 'motes', phase: 'impact', at: 'ground', dy: SOLES, depth: 'front', count: 26, life: 26, from: 6, to: 78, radius: [10, 84], squash: .56, rise: 22, sway: 2, tone: [5, 2], size: [1, 1], look: 'star', decorative: true },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: starArt('dawn-hit', 17, [1, 5], 6, .2), stagger: 2, life: 7, scatter: 0, from: 3, dy: -8 },
  { kind: 'cells', phase: 'impact', at: 'ground', depth: 'front', art: puffArt('dawn-smoke', 8, [1, 4], 9, 191), stagger: 2, life: 16, scatter: 0, from: 6, dy: -12, alpha: .8 },
], [glow(DAWN_LIGHT, 3.4), { phase: 'impact', at: 'ground', dy: SOLES - 8, colour: DAWN_LIGHT, tiles: 8, curve: [0, 1.9, 7, 1.6, 24, 1, 50, .5, 76, 0], flash: true }], { path: 'none', aim: 'ring', jumps: true });

// ---- what stays on someone ----
const PANES = { at: 'caster', depth: 'front', dy: 2 } as const, DOWN = 1e9;
/** Six-sided panes of light. They close, take blows, and break. */
export const warded = state('warded', WARD, [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth: 'ground', art: sigilArt('ward-sign', 25, [1, 5], 10, 18, .4, .08), to: 100 },
  { kind: 'sprite', phase: 'impact', ...PANES, art: shellArt('ward-pane-close', 22, 37, 'pane', [0, 5], 'close'), alpha: .2, to: 7 },
  { kind: 'sprite', phase: 'impact', ...PANES, art: shellArt('ward-pane', 22, 37, 'pane', [0, 5], 'hold', 16), alpha: .2, every: 2, from: 7 },
  { kind: 'sprite', phase: 'impact', ...PANES, art: shellArt('ward-edge-close', 22, 37, 'edge', [0, 5], 'close'), to: 7 },
  { kind: 'sprite', phase: 'impact', ...PANES, art: shellArt('ward-edge', 22, 37, 'edge', [0, 5], 'hold', 16), every: 2, from: 7 },
  { kind: 'sprite', phase: 'hit', at: 'caster', depth: 'front', dx: 9, dy: -17, art: dentArt('ward-hit', 15, [1, 5]), to: 9 },
  { kind: 'motes', phase: 'hit', at: 'caster', depth: 'front', dx: 11, dy: -18, count: 14, life: 12, burst: true, radius: [2, 16], tone: [5, 1], size: [1.5, .5] },
  { kind: 'sprite', phase: 'end', ...PANES, art: shellArt('ward-pane-break', 22, 37, 'pane', [0, 5], 'break', 9), alpha: .2, to: 9 },
  { kind: 'sprite', phase: 'end', ...PANES, art: shellArt('ward-edge-break', 22, 37, 'edge', [0, 5], 'break', 9), to: 9 },
  { kind: 'motes', phase: 'end', at: 'caster', depth: 'front', dy: -18, count: 24, life: 14, burst: true, radius: [17, 31], squash: 1, rise: -13, tone: [4, 0], size: [2, .5] },
], [{ phase: 'impact', at: 'caster', dy: -16, colour: WARD_LIGHT, tiles: 4.6, curve: [0, .5, 6, 1.25, 12, .85, DOWN, .85] }, { phase: 'hit', at: 'caster', dy: -16, colour: WARD_LIGHT, tiles: 4.8, curve: [0, 1.5, 8, .85] }, { phase: 'end', at: 'caster', dy: -16, colour: WARD_LIGHT, tiles: 4.6, curve: [0, 1.1, 12, 0] }]);
/** Roots round the legs. */
export const held = state('held', ROOT, (['behind', 'front'] as const).flatMap(depth => { const half = depth === 'behind' ? 'back' : 'front'; return [
  { kind: 'sprite', phase: 'impact', at: 'caster', depth, lit: true, art: rootArt(`held-grow-${half}`, 24, half, [0, 5], 'grow'), to: 6 },
  { kind: 'sprite', phase: 'impact', at: 'caster', depth, lit: true, art: rootArt(`held-${half}`, 24, half, [0, 5], 'hold'), every: 3, from: 6 },
  { kind: 'sprite', phase: 'end', at: 'caster', depth, lit: true, art: rootArt(`held-sink-${half}`, 24, half, [0, 5], 'sink'), to: 10 }] as const; }));
/** Knocked down: stars go round the head. */
export const felled = state('felled', BOLT, [
  { kind: 'motes', phase: 'impact', at: 'caster', depth: 'front', dy: -25, count: 5, life: 12, radius: [8, 9], squash: .4, swirl: 1, tone: [4, 3], size: [1.5, 1.5], look: 'star' },
]);
