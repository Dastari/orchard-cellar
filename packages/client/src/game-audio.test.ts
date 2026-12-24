import { dayProgressAtClockTime, TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { expect, it } from 'vitest';
import { behindWall, GameAudioEvents } from './game-audio.js';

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
