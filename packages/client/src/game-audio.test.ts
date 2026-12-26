import { dayProgressAtClockTime, TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { expect, it } from 'vitest';
import { behindWall, bridgeSurface, footSurface, GameAudioEvents, indoorSurface, picksFlower } from './game-audio.js';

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

it('rings the bell of the town at noon and not at every hour', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  const green = { x: 176.5 * TILE_SIZE_FIXED, y: 389.5 * TILE_SIZE_FIXED };
  const at = (hour: number, minute = 0) => ({ ...scene, day: dayProgressAtClockTime(hour, minute) });
  events.observe(0, green, at(10, 59));
  for (const time of [500, 600]) events.observe(time, green, at(11));
  events.observe(700, green, at(11, 59));
  for (const time of [800, 900]) events.observe(time, green, at(12));
  expect(sounds.filter(event => event.recording === 'town_bell')).toEqual([expect.objectContaining({ x: 0, y: -4 })]);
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
  expect(footSurface('paving', [{ slot: 'surface', family: 'village_deck' }])).toBe('boardwalk');
  expect(footSurface('water', [{ slot: 'path:boards', family: 'green' }])).toBe('boardwalk');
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
  [walk, walk, { ...walk, low: true }, { ...walk, climbing: true }, { ...walk, climbing: true }, { ...walk, rail: 'stopped' as const }]
    .forEach((state, i) => events.observe(250 * i, { x: i * 0.9 * TILE_SIZE_FIXED, y: 0 }, state));
  expect(sounds.filter(e => e.action === 'step').map(e => [e.recording ?? e.kind, e.gain]))
    .toEqual([['wood', 0.72], ['wood', 0.32], ['climb', 0.45]]);
});

it('observes the helm, seat and glass on changes only, and slides the oven paddle', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(event => sounds.push(event));
  for (const [throttle, anchor] of [[1, 'up'], [2, 'up'], [1, 'falling'], [1, 'down'], [1, 'down'], [1, 'raising']] as const)
    events.observe(0, origin, { ...scene, mount: 'boat', helm: { throttle, anchor } });
  expect(sounds.map(e => e.recording)).toEqual(['sailcloth', 'sailcloth', 'anchor', 'keys']);
  events.observe(20, origin, scene);
  expect(sounds.at(-1)?.recording).toBe('mooring');
  sounds.length = 0;
  for (const state of [true, true, false]) events.observe(30, origin, { ...scene, looking: state, sitting: state });
  events.interact('bread_oven');
  expect(sounds.map(e => e.recording)).toEqual(['seat', 'spyglass', 'cloth', 'spyglass', 'oven']);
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
  expect(log).toEqual(['black_surf', 'leave', 'open', 'drip', 'leave', 'open', 'wood_cracking']);
});

it('lets a cart be heard while it rolls, with hooves before it or steps', () => {
  const heard = (cart: 'horse' | 'person' | undefined, step: number) => {
    const sounds: WorldSound[] = [], events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
    for (let i = 0; i < 12; i++) events.observe(250 * i, { x: Math.round(i * step * TILE_SIZE_FIXED), y: 0 }, { ...scene, ground: 'dirt', cart, mount: cart === 'horse' ? 'horse' : null });
    return [sounds.filter(e => e.recording === 'cart').length, [...new Set(sounds.filter(e => e.action === 'step').map(e => e.kind))]];
  };
  expect(heard('horse', 0.9)).toEqual([2, ['horse']]);
  expect(heard('person', 0.9)).toEqual([2, ['dirt']]);
  expect(heard('horse', 0)).toEqual([0, []]);
  expect(heard(undefined, 0.9)[0]).toBe(0);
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

it('reads the enabled deck at the foot and discards the old map window', () => {
  const objects = ['oak', 'palm', 'burnt', 'setts', 'brick', 'yard', 'tower'].map((deck, tileX) =>
    ({ enabled: true, tileX, tileY: 7, prefabId: 'bridge-deck-' + deck + '-1' }));
  expect(objects.map(t => bridgeSurface(objects, t.tileX, 7))).toEqual([
    'oak_bridge', 'oak_bridge', 'oak_bridge', 'stone_bridge', 'stone_bridge', 'stone_bridge', 'stone_bridge',
  ]);
  expect(bridgeSurface(objects, 0, 6)).toBeUndefined();
  expect(bridgeSurface([{ ...objects[0]!, enabled: false }], 0, 7)).toBeUndefined();
  expect(bridgeSurface([{ ...objects[0]!, prefabId: 'bridge-lantern-side-1' }], 0, 7)).toBeUndefined();
  expect(footSurface('volcanic_ash', [{ slot: 'ground', family: 'blacksand' }])).toBe('blacksand');
  expect([0, 1, 2, 3, 4, 5, 6].map(indoorSurface)).toEqual(['wood', 'wood', 'stone', 'dirt', 'stone', 'stone', 'wood']);
});

it('uses a soft contact on turf while keeping boots on boards and the rider in the saddle', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e), () => 0.9);
  [scene, { ...scene, low: true }, { ...scene, low: true, ground: 'oak_bridge', biome: 'water' },
    { ...scene, mount: 'horse' as const }, { ...scene, low: true, mount: 'horse' as const }]
    .forEach((state, i) => events.observe(i * 260, { x: i * 0.9 * TILE_SIZE_FIXED, y: 0 }, state));
  expect(sounds.map(s => s.recording ?? s.kind)).toEqual(['step_low', 'oak_bridge', 'keys', 'horse']);
});

it('crosses roof rain before the first take ends, with sheltered thunder and no rain underground', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e), () => 0);
  for (const time of [0, 5600, 6000]) events.observe(time, origin, { ...scene, indoor: true, raining: true });
  const weather = sounds.filter(e => e.recording === 'roof_rain' || e.recording === 'thunder');
  expect(weather.map(e => e.recording)).toEqual(['roof_rain', 'thunder', 'roof_rain', 'thunder']);
  expect(weather.every(e => e.occluded)).toBe(true);
  sounds.length = 0;
  events.observe(6100, origin, { ...scene, space: 1, cave: true, raining: true });
  events.observe(6200, origin, { ...scene, space: 2, raining: true });
  expect(sounds.filter(e => e.action === 'detail').map(e => e.recording)).toEqual(['rain', 'thunder']);
});

it('keeps summer insects to dry evenings in the open', () => {
  function at(season: string, hour: number, raining = false) {
    const sounds: WorldSound[] = [];
    const events = new GameAudioEvents(e => sounds.push(e), () => 0);
    for (const time of [0, 1500]) events.observe(time, origin, { ...scene, season, day: dayProgressAtClockTime(hour), raining });
    return sounds.at(-1)?.recording;
  }
  expect(at('summer', 20)).toBe('summer_evening');
  expect(at('winter', 20)).toBe('crickets');
  expect(at('summer', 23)).toBe('crickets');
  expect(at('summer', 20, true)).toBe('crickets');
});

it('keeps parked wheels silent and brakes once per halt, even if the braking frame was missed', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e), () => 0.4);
  const states = ['stopped', 'cart', 'cart', 'braking', 'stopped', 'stopped', 'train', 'stopped'] as const;
  states.forEach((rail, i) => events.observe(i * 500, origin, { ...scene, rail }));
  expect(sounds.filter(e => e.action === 'machine').map(e => e.recording ?? e.kind))
    .toEqual(['cart', 'brake', 'cart', 'train', 'brake']);
});

it('gives hand actions their own cues and keeps inventory movement on the button route', () => {
  expect(['sunflower', 'wild_moonwort', 'crop:fireleaf', 'fallen_branch', 'loose_stone'].map(picksFlower))
    .toEqual([true, true, true, false, false]);
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e));
  events.action('rope_cast');
  events.action('rope_pull');
  events.action('flower');
  events.gate(true);
  events.gate(false);
  events.inventory(false);
  for (const cursor of [undefined, 'apple', 'apple', undefined]) events.observe(0, origin, { ...scene, cursor });
  expect(sounds.map(s => s.recording ?? s.action)).toEqual(['rope_cast', 'rope_pull', 'flower', 'open', 'close', 'refuse', 'pack', 'pack']);
  expect(sounds.slice(-3).every(s => s.action === 'button')).toBe(true);
});

it('lands once on the new ground without playing midair steps or replaying on arrival', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e));
  [false, true, true, false, false, true, false].forEach((airborne, i) => events.observe(300 * i,
    { x: Math.min(i, 3) * 0.9 * TILE_SIZE_FIXED, y: 0 },
    { ...scene, ground: i < 3 ? 'meadow' : 'blacksand', airborne, space: i === 6 ? 1 : 0 }));
  expect(sounds.filter(e => e.action === 'step').map(e => e.kind)).toEqual(['blacksand']);
});

it('hears the item being held instead of a tool named in a plan or crop', () => {
  const sounds: WorldSound[] = [];
  const events = new GameAudioEvents(e => sounds.push(e));
  events.observe(0, origin, scene);
  for (const [equipped, tag] of [['sword_plan', 'item.document'], ['watermelon', 'item.crop'], ['sword', 'item.weapon'],
    ['stone', 'material.stone'], ['iron_bar', 'material.metal'], ['wood', 'material.wood'], ['empty', '']] as const) {
    events.observe(100, origin, { ...scene, equipped, itemTags: () => [tag] });
  }
  expect(sounds.map(e => e.recording)).toEqual(['page', 'flower', 'blade', 'stone', 'keys', 'wood_hit']);
});

it('rustles when somebody goes into leaves or comes out, softer in the low walk', () => {
  const sounds: WorldSound[] = [], events = new GameAudioEvents(event => sounds.push(event), () => 0.5);
  const low = { ...scene, low: true };
  [scene, { ...scene, plant: 'bush' as const }, { ...scene, plant: 'bush' as const }, scene, low, { ...low, plant: 'tall_grass' as const }, { ...low, space: scene.space + 1 }]
    .forEach((state, i) => events.observe(i * 10, origin, state));
  expect(sounds.filter(({ recording }) => recording === 'leaves').map(({ gain }) => gain)).toEqual([0.6, 0.6, 0.34]);
});
