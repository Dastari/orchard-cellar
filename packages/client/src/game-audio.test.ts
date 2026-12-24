import { dayProgressAtClockTime, TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { expect, it } from 'vitest';
import { behindWall, footSurface, GameAudioEvents } from './game-audio.js';

const origin = { x: 0, y: 0 };
const scene = { space: 0, day: dayProgressAtClockTime(11), biome: 'grass', cave: false, indoor: false, raining: false,
  mount: null, window: null, balance: 0n, npcs: [], machines: [], walls: [] };

it('hears a wall from either direction and ignores the source obstacle', () => {
  const walls = [{ left: -4, right: 3, top: 2, bottom: 4 }];
  const distant = { x: 0, y: 8 };
  expect(behindWall(origin, distant, walls)).toBe(true);
  expect(behindWall(distant, origin, walls)).toBe(true);
  expect(behindWall(origin, { x: 0, y: 3 }, walls)).toBe(false);
  expect(behindWall(origin, { x: 8, y: 1 }, walls)).toBe(false);
});

it('counts travelled steps, ignores teleports and routes trade and door changes once', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  events.observe(0, origin, scene);
  events.observe(300, { x: 0.9 * TILE_SIZE_FIXED, y: 0 }, scene);
  events.observe(600, { x: 8 * TILE_SIZE_FIXED, y: 0 }, scene);
  const next = { ...scene, space: 2, balance: 18n };
  events.observe(800, origin, next);
  events.observe(900, origin, next);
  expect(sounds.map(event => event.action)).toEqual(['step', 'trade', 'open']);
});

it('fades village sounds by proximity and rings only once on the hour', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  const village = { ...scene, npcs: [{ id: 2n, kind: 'willow_cook', health: 12, spaceId: 0, x: 9 * TILE_SIZE_FIXED, y: 0 }] };
  events.observe(0, origin, village);
  for (const time of [500, 600, 900]) events.observe(time, origin, { ...village, day: dayProgressAtClockTime(12) });
  expect(sounds.filter(e => e.recording === 'bell').map(e => e.gain)).toEqual([0.5]);
});

it('does not sound already-open gates or cold furnaces on arrival', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  const gate = { id: 3n, spaceId: 0, tileX: 1, tileY: 1, kind: 'gate', open: true, lit: false };
  const furnace = { ...gate, id: 4n, kind: 'furnace', open: false };
  const arrival = { ...scene, machines: [gate, furnace] };
  events.observe(0, origin, arrival);
  events.observe(3100, origin, arrival);
  expect(sounds.some(event => event.action === 'machine' || event.action === 'open')).toBe(false);
  events.observe(22000, origin, { ...scene, machines: [{ ...gate, open: false }, { ...furnace, lit: true }] });
  expect(sounds.filter(event => event.kind === 'gate').map(event => event.action)).toEqual(['close']);
  expect(sounds.filter(event => event.kind === 'furnace').map(event => event.action)).toEqual(['machine']);
});

it('plays one accent per spell phase, with a second quieter hit for the surface', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event));
  events.observe(0, origin, scene);
  const view = { id: 1, start: 6, release: 13, impact: 20, tick: 6, ended: -1, cancelled: -1,
    effect: { id: 'fire', path: 'arc' }, places: { caster: origin, aim: origin, head: origin } };
  for (const tick of [6, 6, 13, 15, 20, 20, 106]) {
    view.tick = tick;
    events.spells([view as unknown as import('@orchard/engine/spell-effects').SpellView], 0, () => 'wood');
  }
  expect(sounds.map(sound => sound.recording ?? sound.material)).toEqual(['coals', 'blade', 'sweep', 'pop', 'wood', 'coals']);
});

it('reads painted ground below the path and above the base biome', () => {
  expect(footSurface('paving', [{ slot: 'surface', family: 'village_deck' }])).toBe('wood');
  expect(footSurface('water', [{ slot: 'path:boards', family: 'green' }])).toBe('wood');
  expect(footSurface('meadow', [{ slot: 'land', family: 'snow' }])).toBe('snow');
  expect(footSurface('meadow', [{ slot: 'ground', family: 'bogmoss' }])).toBe('bogmoss');
  expect(footSurface('volcanic_ash', [{ slot: 'ground', family: 'blacksand' }, { slot: 'path:court' }])).toBe('stone');
  expect(footSurface('paving', [{ slot: 'surface', family: 'village_yard' }])).toBe('dirt');
  expect(footSurface('forest', [{ slot: 'path:track' }])).toBe('dirt');
});

it('softens low walking, sounds a climb once and suppresses steps on rails', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  const walk = { ...scene, biome: 'water', ground: 'wood' };
  [walk, walk, { ...walk, low: true }, { ...walk, climbing: true }, { ...walk, climbing: true }, { ...walk, rail: true }]
    .forEach((state, i) => events.observe(250 * i, { x: i * 0.9 * TILE_SIZE_FIXED, y: 0 }, state));
  expect(sounds.filter(e => e.action === 'step').map(e => [e.recording ?? e.kind, e.gain]))
    .toEqual([['wood', 0.72], ['wood', 0.32], ['stone', 0.45]]);
});

it('observes the helm, seat and glass on changes only, and uses coals at an oven', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event));
  for (const [throttle, anchor] of [[1, 'up'], [2, 'up'], [1, 'falling'], [1, 'down'], [1, 'down'], [1, 'raising']] as const)
    events.observe(0, origin, { ...scene, mount: 'boat', helm: { throttle, anchor } });
  expect(sounds.map(e => e.recording)).toEqual(['cloth', 'cloth', 'keys', 'splash', 'keys']);
  events.observe(20, origin, scene);
  sounds.length = 0;
  for (const state of [true, true, false]) events.observe(30, origin, { ...scene, looking: state, sitting: state });
  events.interact('bread_oven');
  expect(sounds.map(e => e.recording)).toEqual(['cloth', 'click', 'cloth', 'click', 'coals']);
});

it('leaves the old soundscape before arrival and keeps outdoor sounds out of caves and rooms', () => {
  const log: string[] = [];
  const events = new GameAudioEvents(event => log.push(event.recording ?? event.action), () => 0, () => log.push('leave'));
  const coast = { ...scene, biome: 'volcanic_ash', ground: 'blacksand' };
  const cave = { ...coast, cave: true, raining: true, space: 1 };
  const room = { ...coast, indoor: true, space: 2 };
  for (const [index, state] of [coast, cave, room].entries()) {
    events.observe(2000 * index, origin, state);
    events.observe(2000 * index + 1500, origin, state);
  }
  expect(log).toEqual(['shore', 'leave', 'open', 'drip', 'leave', 'open', 'wood_cracking']);
});

it('ignores powered but idle equipment and keeps slow or overloaded machinery audible', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  for (const [index, state] of ['idle', 'output_full', 'working', 'overloaded', 'low_power'].entries())
    events.observe(index * 5000, origin, { ...scene, works: [{ state, kind: 'rope_drive', enabled: true, spaceId: 0, tileX: 1, tileY: 0, power: 2 }] });
  expect(sounds.filter(e => e.action === 'machine')).toHaveLength(3);
});

it('keeps people, machines, doors and events in a dark room silent', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.1);
  const darkX = 5 * TILE_SIZE_FIXED;
  const hidden = (x: number) => x >= darkX;
  const npc = { id: 9n, kind: 'wolf', health: 10, spaceId: 0, x: 6 * TILE_SIZE_FIXED, y: 0 };
  const gate = { id: 10n, spaceId: 0, tileX: 6, tileY: 0, kind: 'gate', open: false, lit: false };
  const furnace = { id: 11n, spaceId: 0, tileX: 6, tileY: 0, kind: 'furnace', open: false, lit: true };
  const work = { tileX: 6, tileY: 0, spaceId: 0, kind: 'mill', state: 'working', enabled: true, power: 1 };
  const darkScene = { ...scene, hidden, npcs: [npc], machines: [gate, furnace], works: [work] };
  events.observe(0, origin, darkScene);
  events.observe(22_000, origin, { ...darkScene, npcs: [{ ...npc, health: 0 }], machines: [{ ...gate, open: true }, furnace] });
  events.at({ action: 'strike', kind: 'stone' }, { x: 6 * TILE_SIZE_FIXED, y: 0 }, 0);
  expect(sounds.filter(e => e.action !== 'detail')).toEqual([]);
  events.at({ action: 'strike', kind: 'stone' }, { x: 2 * TILE_SIZE_FIXED, y: 0 }, 0);
  expect(sounds.filter(e => e.action === 'strike')).toHaveLength(1);
});
