import { burstArt, cloudArt, dropArt, flameArt, orbArt, puffArt, ringArt, scorchArt, spiritArt, starArt } from './spell-effect-art.js';
import { SPELL_RAMPS } from './spell-effect-ramps.js';
import type { SpellEffect } from './spell-effects.js';
import { CHARM_STATES, CHARMS } from './spell-effects-charms.js';
import { chainLightning, charge, daybreak, emberStorm, felled, flameBurst, flameWall, harvestMoon, held, icePath, rootSnare, thunderclap, thunderhead, ward, warded } from './spell-effects-late.js';
import { frostShard, kindle, mend, mending, quicken, slowed, spark, wet } from './spell-effects-roads.js';
import { MARK_SPELL, RECALL_SPELL } from './travel-memory.js';
import { BLINK_SPELL, HEARTH_SPELL, PORTAL_SPELL } from './travel-ways.js';

export { SPELL_RAMPS };

const { fire: FIRE, ember: EMBER, smoke: SMOKE, water: WATER, storm: STORM, spirit: SPIRIT } = SPELL_RAMPS;

export const firebolt: SpellEffect = {
  id: 'fire', ramp: FIRE, path: 'straight', aimLift: 7, aim: 'point', after: 150,
  layers: [
    // Gather: sparks are drawn in to the tip and close on a seed that swells.
    { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 14, life: 5, radius: [17, 1], swirl: .38, tone: [2, 5], size: [1, 1.5], decorative: true },
    { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: puffArt('fire-seed', 2.4, [2, 6], 4, 21, .1), every: 1, to: 2.5 },
    { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt('fire-seed-grown', 3.3, [1, 7], 1.2, 4, 23), every: 1, from: 2.5 },
    // Interrupted: it chokes in a curl of smoke.
    { kind: 'sprite', phase: 'cancel', at: 'tip', depth: 'front', art: puffArt('fire-choke', 3.4, [0, 4], 5, 25), to: 5 },
    { kind: 'motes', phase: 'cancel', at: 'tip', depth: 'front', count: 7, life: 11, burst: true, radius: [1, 6], rise: 11, sway: 2, tone: [4, 1], size: [2, 1], ramp: SMOKE, lit: true },
    // Release.
    { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('fire-release', 9, [2, 7], 4), to: 4 },
    { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 12, life: 7, burst: true, radius: [2, 15], cone: .7, tone: [6, 2], size: [1.5, .5], decorative: true },
    // Flight: a burning head, flames shed behind it, cinders that fall.
    { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('fire-smoke', 3.2, [1, 4], 6, 31), ramp: SMOKE, lit: true, alpha: .7, spacing: 11, life: 14, jitter: 5, rise: 9 },
    { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('fire-trail', 4.6, [1, 7], 7, 33, .9), spacing: 4, life: 3.6, jitter: 3.4, rise: 3 },
    { kind: 'motes', phase: 'flight', at: 'head', depth: 'front', count: 10, life: 5, radius: [2, 21], cone: -.38, rise: -3, tone: [6, 2], size: [1, .5], decorative: true },
    { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('fire-head', 6, [3, 7], 2.1, 4, 35), every: .9 },
    // Hit: flash, blast, ring on the ground, embers that hop and cool.
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: scorchArt('fire-scorch', 12, [0, 5], 9, 37), ramp: EMBER, lit: true, from: 1, to: 150, fade: 60 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'ground', art: ringArt('fire-ring', 23, [1, 6], 7, 1.7), to: 7 },
    { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', art: burstArt('fire-burst', 15, [0, 7], 9, 11, 41), to: 11 },
    { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', count: 22, life: 20, burst: true, radius: [3, 27], squash: .5, hop: 15, rise: -7, tone: [6, 1], size: [1.5, .5] },
    { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 9, life: 22, from: 6, to: 66, radius: [2, 9], squash: .5, rise: 22, sway: 3, tone: [3, 1], size: [2.5, 1], ramp: SMOKE, lit: true, decorative: true },
    // What was hit burns on for as long as the server lets it.
    { kind: 'sprite', phase: 'impact', at: 'target', depth: 'front', art: flameArt('fire-burning', 11, 5.5, [1, 7], 8, 43), every: 1.2, from: 7, to: 30 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('fire-after', 6, 2.6, [1, 6], 8, 47, 1), every: 1.4, dx: -8, dy: 2, from: 9, to: 52 },
    { kind: 'sprite', phase: 'impact', at: 'ground', depth: 'front', art: flameArt('fire-after-low', 4.5, 2.2, [1, 6], 8, 49, 1), every: 1.6, dx: 7, dy: 3, from: 8, to: 39 },
    { kind: 'motes', phase: 'impact', at: 'ground', depth: 'front', count: 7, life: 18, from: 20, to: 90, radius: [2, 9], squash: .5, rise: 15, sway: 2, tone: [5, 1], size: [1, .5], decorative: true },
  ],
  lights: [
    { phase: 'charge', at: 'tip', colour: [255, 178, 96], tiles: 3.4, curve: [0, .25, 3, .6, 6, 1], flicker: .12 },
    { phase: 'cancel', at: 'tip', colour: [255, 150, 80], tiles: 2.6, curve: [0, .6, 5, 0] },
    { phase: 'release', at: 'origin', colour: [255, 214, 140], tiles: 4.4, curve: [0, 1.5, 2, 1, 5, 0], flash: true },
    { phase: 'flight', at: 'head', colour: [255, 196, 124], tiles: 4.4, curve: [0, 1.1, 60, 1.1], flicker: .08 },
    { phase: 'impact', at: 'aim', colour: [255, 205, 128], tiles: 6.4, curve: [0, 1.9, 3, 1.25, 11, .8], flash: true },
    { phase: 'impact', at: 'aim', colour: [255, 158, 78], tiles: 3.8, curve: [9, .9, 30, .7, 56, .4, 80, 0], flicker: .14 },
  ],
};

export const summonRain: SpellEffect = {
  id: 'rain', ramp: WATER, path: 'lob', aimLift: 0, lobLift: 46, aim: 'area', after: 110,
  layers: [
    // Gather: beads of water spiral up round the staff.
    { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 12, life: 6, radius: [13, 1], squash: .6, swirl: .8, rise: -5, tone: [2, 5], size: [1, 1.5], decorative: true },
    { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt('rain-bead', 2.9, [1, 6], .5, 4, 51), every: 1.5 },
    { kind: 'motes', phase: 'cancel', at: 'tip', depth: 'front', count: 11, life: 10, burst: true, radius: [1, 8], squash: .6, hop: 5, rise: -13, tone: [5, 1], size: [1.5, .5] },
    // The bead climbs in an arc and drips on its way.
    { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: ringArt('rain-release', 11, [2, 6], 5, 1.4, .7), to: 5 },
    { kind: 'trail', phase: 'flight', at: 'head', depth: 'front', art: puffArt('rain-trail', 2.7, [1, 5], 6, 53), spacing: 5, life: 7, jitter: 2, rise: -7 },
    { kind: 'sprite', phase: 'flight', at: 'head', depth: 'front', art: orbArt('rain-head', 3.8, [1, 6], .8, 4, 55), every: 1 },
    // It opens into a cloud over the plot.
    { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -46, lit: true, ramp: STORM, to: 5, art: [cloudArt('rain-gather', 27, [0, 5], 'gather', 5), cloudArt('rain-gather-wide', 42, [0, 5], 'gather', 5)] },
    { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -46, lit: true, ramp: STORM, from: 5, to: 31, every: 3.2, art: [cloudArt('rain-cloud', 27, [0, 5], 'hang', 4), cloudArt('rain-cloud-wide', 42, [0, 5], 'hang', 4)] },
    { kind: 'sprite', phase: 'impact', at: 'aim', depth: 'front', dy: -46, lit: true, ramp: STORM, from: 31, to: 40, art: [cloudArt('rain-part', 27, [0, 5], 'part', 6), cloudArt('rain-part-wide', 42, [0, 5], 'part', 6)] },
    { kind: 'cells', phase: 'impact', at: 'aim', depth: 'front', art: dropArt('rain-drop', 40, [1, 6], 10), stagger: 6, life: 6.5, repeat: 6.5, lanes: 4, scatter: 15, from: 4, to: 35 },
    // The beds shine, drip and dry in patches.
    { kind: 'cells', phase: 'impact', at: 'aim', depth: 'ground', art: puffArt('rain-wet', 10, [1, 2], 12, 57, .3), ramp: STORM, lit: true, alpha: .32, stagger: 14, life: 84, scatter: 4, from: 9 },
    { kind: 'cells', phase: 'impact', at: 'aim', depth: 'ground', art: ringArt('rain-ripple', 5.5, [1, 5], 6, .8, .45), stagger: 22, life: 9, repeat: 23, lanes: 2, scatter: 11, from: 14, to: 84 },
    { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 16, life: 7, from: 30, to: 86, radius: [0, 7], squash: .6, rise: -7, tone: [5, 3], size: [1, 1], dy: -7, decorative: true },
    { kind: 'motes', phase: 'impact', at: 'aim', depth: 'front', cells: true, count: 7, life: 9, from: 24, to: 108, radius: [0, 7], squash: .6, tone: [6, 6], size: [1, 1], look: 'star', decorative: true },
  ],
  lights: [
    { phase: 'charge', at: 'tip', colour: [120, 190, 255], tiles: 2.8, curve: [0, .2, 6, .85] },
    { phase: 'cancel', at: 'tip', colour: [120, 190, 255], tiles: 2.2, curve: [0, .5, 5, 0] },
    { phase: 'flight', at: 'head', colour: [140, 205, 255], tiles: 3.2, curve: [0, 1, 60, 1] },
    { phase: 'impact', at: 'aim', dy: -26, colour: [128, 186, 255], tiles: 5, curve: [0, 1.15, 5, .95, 30, .8, 44, 0], flicker: .05 },
  ],
};

export const wispLight: SpellEffect = {
  id: 'wisp', ramp: SPIRIT, path: 'none', aimLift: 0, after: Number.POSITIVE_INFINITY,
  layers: [
    { kind: 'motes', phase: 'charge', at: 'tip', depth: 'behind', count: 10, life: 6, radius: [12, 1], swirl: -.6, tone: [2, 5], size: [1, 1], decorative: true },
    { kind: 'sprite', phase: 'charge', at: 'tip', depth: 'front', art: orbArt('wisp-seed', 2.6, [1, 5], .4, 4, 61), every: 1.5 },
    { kind: 'motes', phase: 'cancel', at: 'tip', depth: 'front', count: 8, life: 12, burst: true, radius: [1, 7], rise: 8, sway: 2, tone: [4, 1], size: [1, .5] },
    { kind: 'sprite', phase: 'release', at: 'origin', depth: 'front', art: starArt('wisp-release', 8, [1, 5], 5), to: 5 },
    { kind: 'motes', phase: 'release', at: 'origin', depth: 'front', count: 12, life: 13, burst: true, radius: [2, 15], swirl: .3, tone: [5, 2], size: [1.5, .5], decorative: true },
    { kind: 'sprite', phase: 'impact', at: 'follower', depth: 'front', art: spiritArt('wisp', [0, 5], 8), every: 2.4 },
    { kind: 'motes', phase: 'impact', at: 'follower', depth: 'front', count: 5, life: 26, radius: [9, 11], squash: .5, swirl: .8, sway: 1, tone: [5, 2], size: [1, 1], decorative: true },
    { kind: 'motes', phase: 'impact', at: 'follower', depth: 'front', count: 3, life: 20, dy: 6, radius: [1, 3], rise: -9, sway: 2, tone: [4, 1], size: [1, .5], decorative: true },
    // Taken away or burnt down: it lets go and scatters upwards.
    { kind: 'sprite', phase: 'end', at: 'follower', depth: 'front', art: puffArt('wisp-end', 5, [1, 5], 6, 63), to: 6 },
    { kind: 'motes', phase: 'end', at: 'follower', depth: 'front', count: 12, life: 13, burst: true, radius: [2, 12], rise: 11, sway: 2, tone: [5, 1], size: [1.5, .5] },
  ],
  lights: [
    { phase: 'charge', at: 'tip', colour: [180, 240, 232], tiles: 2.8, curve: [0, .2, 6, .9] },
    { phase: 'cancel', at: 'tip', colour: [180, 240, 232], tiles: 2.2, curve: [0, .5, 6, 0] },
    // Lit steadily for as long as it lasts: no flicker, so that a still caster costs nothing.
    { phase: 'impact', at: 'follower', colour: [208, 244, 234], tiles: 4.6, curve: [0, 1.3, 6, 1.05, 100000, 1.05] },
    { phase: 'end', at: 'follower', colour: [208, 244, 234], tiles: 4.6, curve: [0, 1.05, 12, 0] },
  ],
};

export const SPELL_EFFECTS: ReadonlyMap<string, SpellEffect> = new Map(
  [charge, icePath, harvestMoon, firebolt, kindle, flameBurst, flameWall, emberStorm, spark, thunderclap, chainLightning, thunderhead, summonRain, quicken, frostShard, rootSnare, wispLight, mend, ward, daybreak, BLINK_SPELL, HEARTH_SPELL, PORTAL_SPELL, MARK_SPELL, RECALL_SPELL, ...CHARMS].map(effect => [effect.id, effect]));
/** What a spell leaves on someone, by the `kind` of the state. A kind without an entry shows nothing. */
export const SPELL_STATE_EFFECTS: ReadonlyMap<string, SpellEffect> = new Map([
  ...[wet, slowed, mending, warded, held, felled, ...CHARM_STATES].map(effect => [effect.id, effect] as const),
  // What a fight leaves looks like what a spell does.
  ['chilled', slowed], ['rooted', held], ['taunted', felled],
]);
