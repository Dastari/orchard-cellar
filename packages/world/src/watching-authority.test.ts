vi.mock('spacetimedb/server', () => ({ table: () => ({}), t: new Proxy({}, { get: () => () => ({ primaryKey: () => ({}) }) }) }));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FARM_LAND_GROUNDS } from '@orchard/sim/farm-land-rules';
import { footstep, MAP_BIOME_IDS, authorityTickAtDayProgress, blowAction, bootstrapContentRegistry, carriedLamp, deckLayer, LOOK_EVERY_TICKS, noiseOf, noiseReach, shroudStep, skyRadiance, TILE_SIZE_FIXED, type NoiseKind, type SeenMove } from '@orchard/sim';
import type { StandingNoise } from './noises.js';
import { stepGround, watchTick, type WatchedPlace } from './watching.js';

const tiles = (value: number) => value * TILE_SIZE_FIXED;
const registry = bootstrapContentRegistry();
const shy = { sightTiles: 6, sightDegrees: 240, hearingPermille: 1_500 };
/** Noon: the day begins at six. */
const DAY = skyRadiance(authorityTickAtDayProgress(0n, .25));

/** A flat square of grass with the tables the watching reads, and a count of everything it writes. */
function field({ paintedGround = undefined as WatchedPlace['paintedGround'], radiance = DAY, blocked = [] as readonly number[], raining = false, map = null as WatchedPlace['map'], decks = undefined as WatchedPlace['collision']['decks'], carried = undefined as WatchedPlace['carried'] } = {}) {
  const writes = vi.fn();
  const table = <Row extends object>(key: (row: Row) => string, rows: Row[] = []) => {
    const held = new Map(rows.map(row => [key(row), row]));
    const index = {
      find: (id: { toString: () => string }) => held.get(id.toString()) ?? null,
      update: (row: Row) => { writes(row); held.set(key(row), row); return row; },
      delete: (id: { toString: () => string }) => { writes(id); return held.delete(id.toString()); },
    };
    return { held, index, insert: (row: Row) => { writes(row); held.set(key(row), row); return row; } };
  };
  type Row = Record<string, unknown> & { identity: { toString: () => string } };
  const position = table<Row>(row => row.identity.toString()), cover = table<Row>(row => row.identity.toString());
  const input = table<Row>(row => row.identity.toString());
  const doubt = table<{ npcId: bigint; seen: boolean; dueTick: bigint }>(row => row.npcId.toString());
  const lamps: object[] = [], spells = new Map<string, { readonly release: bigint }[]>(), riders = new Set<string>(), pickers = new Set<string>(), noises: StandingNoise[] = [];
  const ctx = { db: {
    spell_state: { by_space: { filter: () => [] }, id: { find: () => null } }, player_position: { identity: position.index }, player_input: { identity: input.index },
    player_cover: { identity: cover.index, insert: cover.insert }, npc_doubt: { npcId: doubt.index, insert: doubt.insert },
    world_placeable: { by_chunk: { filter: ([, x, y]: number[]) => x === 0 && y === 0 ? lamps : [] } },
  } } as never;
  const grid = new Uint8Array(32 * 32);
  for (const tile of blocked) grid[tile] = 1;
  const place: WatchedPlace = { collision: { width: 32, height: 32, blocked: grid, ...(decks === undefined ? {} : { decks }) }, radiance, raining, lampsLit: true, map, biomeAt: () => 'meadow', ...(paintedGround && { paintedGround }), ...(carried === undefined ? {} : { carried }) };
  const add = (name: string, x: number, y: number, more: Record<string, unknown> = {}) => {
    const identity: { toString: () => string } = { toString: () => name, toHexString: () => name, isEqual: (other: object) => other.toString() === name } as never;
    position.held.set(name, { identity, x: tiles(x), y: tiles(y), chunkX: 0, chunkY: 0, spaceId: 0, moving: false, low: false, shroud: 0,
      actionKind: 'none', actionStartedTick: 0n, equippedKind: 'none', equippedLit: false, ...more });
    input.held.set(name, { identity, sprinting: more['running'] === true });
  };
  const tick = (now: bigint, npc?: object) => {
    const watch = watchTick(ctx, registry, now, [...position.held.values()] as never, () => place, { castsOf: identity => spells.get(identity.toString()) ?? [], ridesHorse: identity => riders.has(identity.toString()), picksLock: identity => pickers.has(identity.toString()), noises });
    watch.settleCovers();
    return npc === undefined ? null : watch.look({ id: 5n, spaceId: 0, x: tiles(8), y: tiles(8), facing: 'down', ...npc } as never, shy, false);
  };
  const finds = (npc: object, sureTiles: number) => watchTick(ctx, registry, 0n, [], () => place).finds({ id: 5n, spaceId: 0, x: tiles(8), y: tiles(8), facing: 'up', ...npc } as never, shy, { id: 6n, spaceId: 0, x: tiles(8), y: tiles(9.5) } as never, sureTiles);
  return { add, tick, finds, writes, lamps, spells, riders, pickers, noises, position: position.held, cover: cover.held, doubt: doubt.held };
}
/** Looks on until the animal is sure, and says how many ticks that took. */
function ticksUntilSure(world: ReturnType<typeof field>, limit = 400): number | null {
  for (let tick = 0; tick < limit; tick += 1) if (world.tick(BigInt(tick), {})?.mood === 'sure') return tick;
  return null;
}

describe('a watcher and a deck', () => {
  const decks = deckLayer([{ id: 'bridge', tileX: 5, tileY: 6, height: 2, rows: Array.from({ length: 8 }, () => '......'), ends: [] }]);
  const sees = (watcher: boolean, player: boolean): boolean => {
    const world = field({ decks }); world.add('a', 8, 10, { deck: player });
    for (let tick = 0; tick < 200; tick += 1) if (world.tick(BigInt(tick), { deck: watcher })?.mood !== 'calm') return true;
    return false;
  };
  it('sees who is on the same level, and nobody through the floor', () => { expect([sees(true, true), sees(false, false), sees(true, false), sees(false, true)]).toEqual([true, true, false, false]); });
});

describe('somebody who lies there', () => {
  it('is hidden by the dark and behind a back, but not right beside a watcher who looks after the others', () => {
    const night = field({ radiance: 0 }); expect(night.finds({ facing: 'down' }, 0)).toBe(false); expect(field().finds({}, 0)).toBe(false); expect(field().finds({ facing: 'down' }, 0)).toBe(true);
    expect(night.finds({}, 2)).toBe(true); expect(night.finds({ y: tiles(6) }, 2)).toBe(false);
  });
});

describe('the cover of a player', () => {
  it('is none at noon, and grows in the dark, bent low and standing still', () => {
    const noon = field(); noon.add('a', 8, 8); noon.tick(0n);
    expect(noon.cover.get('a')).toMatchObject({ cover: 0 });
    const night = field({ radiance: 0 }); night.add('a', 8, 8, { low: true });
    for (let tick = 0n; tick < 60n; tick += 1n) night.tick(tick);
    expect(night.cover.get('a')).toMatchObject({ cover: 80 });
    expect(night.position.get('a')).toMatchObject({ shroud: 3 });
  });
  it('shows no shroud on somebody who walks upright, however dark it is', () => {
    const night = field({ radiance: 0 }); night.add('a', 8, 8); night.tick(0n);
    expect(night.cover.get('a')).toMatchObject({ cover: 50 });
    expect(night.position.get('a')).toMatchObject({ shroud: 0 });
  });
  it('falls away beside a lamp and with a light in the hand', () => {
    const night = field({ radiance: 0 });
    night.lamps.push({ definitionId: '', kind: 'campfire', tileX: 8, tileY: 8, lit: true, stateJson: '{}' });
    night.add('near', 8.5, 9.5); night.add('far', 24, 24); night.add('bearer', 24, 28, { equippedKind: 'lantern', equippedLit: true });
    for (let tick = 0n; tick < 3n; tick += 1n) night.tick(tick);
    expect(shroudStep(night.cover.get('near')!['cover'] as number)).toBe(0);
    expect(night.cover.get('far')).toMatchObject({ cover: 50 });
    expect(night.cover.get('bearer')).toMatchObject({ cover: 0 });
  });
  it('falls away beside somebody who goes about with a lantern, on their own level only and behind no wall', () => {
    const lantern = registry.items.get('item:lantern')!.light!, wall = deckLayer([{ id: 'wall', tileX: 2, tileY: 6, height: 4, rows: Array.from({ length: 4 }, () => '.........'), ends: [] }]);
    const cover = (bearer: { x: number; y: number; deck?: boolean }, more: Record<string, unknown> = {}, blocked: readonly number[] = []): unknown => {
      const night = field({ radiance: 0, decks: wall, blocked, carried: () => [carriedLamp({ ...bearer, x: tiles(bearer.x), y: tiles(bearer.y) }, lantern)] });
      night.add('thief', 8, 14, more); for (let tick = 0n; tick < 3n; tick += 1n) night.tick(tick); return night.cover.get('thief')!['cover'];
    };
    expect([cover({ x: 9, y: 14 }), cover({ x: 20, y: 14 })]).toEqual([expect.any(Number), 50]); expect(cover({ x: 9, y: 14 }) as number).toBeLessThan(30);
    expect(cover({ x: 11, y: 14 }) as number).toBeLessThan(50); expect(cover({ x: 11, y: 14 }, {}, [14 * 32 + 9, 13 * 32 + 9, 15 * 32 + 9])).toBe(50);
    // Up on the wall it lights whoever is up there, and not the street.
    expect(cover({ x: 8, y: 8, deck: true }, { y: tiles(10.5) })).toBe(50);
    expect(cover({ x: 8, y: 8, deck: true }, { y: tiles(8), x: tiles(7), deck: true }) as number).toBeLessThan(30);
  });
  it('grows in a bush, and in tall grass only for the low; the leaves rustle on the way in and out', () => {
    const grown = (assetName: string): WatchedPlace['map'] => ({
      objects: [{ id: 'plant', prefabId: 'p', prefabRevision: 1, tileX: 8, tileY: 8, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false, enabled: true }],
      prefabs: [{ id: 'p', revision: 1, pivot: { tileX: 0, tileY: 1 }, placements: [{ id: 'front', assetName, tileX: 0, tileY: 1, visual: { kind: 'state', name: 'base', frameIndex: 0 } }] }],
    }) as never;
    const bush = field({ map: grown('prop_hide_bush_berries_front') });
    bush.add('in', 8.5, 8.7); bush.add('north', 8.5, 7.9); bush.add('south', 8.5, 9.1); bush.tick(1n);
    expect(['in', 'north', 'south'].map(name => bush.cover.get(name)!['cover'])).toEqual([40, 0, 0]);
    expect(bush.cover.get('in')).toMatchObject({ plant: 1, rustlesUntil: 0n });
    const inside = bush.position.get('in')!;
    bush.position.set('in', { ...inside, y: tiles(9.4), moving: true, low: true }); bush.tick(2n);
    expect(bush.cover.get('in')).toMatchObject({ plant: 0, rustlesUntil: 12n });
    const grass = field({ map: grown('prop_hide_grass_green_front') });
    grass.add('low', 8.5, 8.7, { low: true }); grass.add('upright', 8.5, 8.7); grass.tick(0n);
    expect([grass.cover.get('low')!['cover'], grass.cover.get('upright')!['cover']]).toEqual([50, 0]);
  });
  it('is written only when it changes', () => {
    const world = field(); world.add('a', 8, 8);
    for (let tick = 0n; tick < 60n; tick += 1n) world.tick(tick);
    world.writes.mockClear();
    for (let tick = 60n; tick < 200n; tick += 1n) world.tick(tick);
    expect(world.writes).not.toHaveBeenCalled();
  });
});

describe('a shy animal', () => {
  it('is in doubt first, and sure when somebody stays in sight', () => {
    const world = field(); world.add('a', 8, 11);
    expect(world.tick(0n, {})).toMatchObject({ mood: 'doubt', towards: { x: tiles(8) } });
    expect(ticksUntilSure(world)).toBeGreaterThan(20);
    expect(world.doubt.size).toBe(0);
  });
  it('lets somebody come nearer who is low in the dark than somebody who walks up by day', () => {
    const day = field(); day.add('a', 8, 12);
    const night = field({ radiance: 0 }); night.add('a', 8, 12, { low: true });
    expect(ticksUntilSure(day)).not.toBeNull();
    expect(ticksUntilSure(night)).toBeNull();
  });
  it('sees nobody behind a wall, and nobody in another place', () => {
    const wall = Array.from({ length: 32 }, (_, x) => 10 * 32 + x);
    const walled = field({ blocked: wall }); walled.add('a', 8.5, 12.5);
    expect(ticksUntilSure(walled)).toBeNull();
    const elsewhere = field(); elsewhere.add('a', 8, 10, { spaceId: 7 });
    expect(ticksUntilSure(elsewhere)).toBeNull();
  });
  it('only lifts its head at steps behind it', () => {
    const world = field(); world.add('a', 8, 5, { moving: true });
    expect(world.tick(0n, {})).toMatchObject({ mood: 'doubt' });
    expect(ticksUntilSure(world)).toBeNull();
    const low = field(); low.add('a', 8, 5, { moving: true, low: true });
    expect(low.tick(0n, {})).toEqual({ mood: 'calm' });
  });
  it('hears somebody low go into the leaves two tiles behind it', () => {
    const world = field(); world.add('a', 8, 5.6, { moving: true, low: true }); world.tick(0n);
    expect(world.tick(5n, {})).toEqual({ mood: 'calm' });
    world.cover.set('a', { ...world.cover.get('a')!, rustlesUntil: 20n });
    expect(world.tick(10n, {})).toMatchObject({ mood: 'doubt' });
  });
  it('keeps no row while all is quiet, and writes nothing while it goes on doubting', () => {
    const world = field(); world.tick(0n, {});
    expect(world.doubt.size).toBe(0);
    world.add('a', 8, 5, { moving: true });
    for (let tick = 0n; tick < 10n; tick += 1n) world.tick(tick, {});
    world.writes.mockClear();
    for (let tick = 10n; tick < 100n; tick += 1n) world.tick(tick, {});
    expect(world.writes).not.toHaveBeenCalled();
  });
  it('looks only every few ticks', () => {
    const world = field(); world.add('a', 8, 11);
    const looks = Array.from({ length: LOOK_EVERY_TICKS }, (_, tick) => { world.doubt.clear(); return world.tick(BigInt(tick), {})!.mood; });
    expect(looks.filter(mood => mood === 'doubt')).toHaveLength(1);
  });
});

it('hears what hands and feet do', () => {
  const doing = (actionKind: string, moving: boolean, low: boolean, running = false, tick = 100n) => noiseOf({ moving, low, actionKind, actionStartedTick: 100n }, running, tick);
  expect(doing('none', true, true)).toBe('low');
  expect(doing('none', true, false, true)).toBe('run');
  expect(doing('none', false, false, true)).toBe('still');
  expect(doing('swing_axe', false, true)).toBe('work');
  expect(doing('quiet_pipe', false, true)).toBe('dart');
  expect(doing('quiet_cosh', false, true)).toBe('cosh');
  expect(doing('quiet_cosh', false, true, false, 110n)).toBe('still');
  expect(doing('quiet_drag', true, true, false, 200n)).toBe('drag');
  // The swing stays on the row of the player, but nobody hears it half a second later.
  expect(doing('swing_sword', true, true, false, 109n)).toBe('fight');
  expect(doing('swing_sword', true, true, false, 110n)).toBe('low');
  // Running on after a leap is not quieter than running.
  expect([doing('jump', true, false), doing('jump', true, false, true)]).toEqual(['jump', 'run']);
});
it('hears every blow of a weapon like a fight, and one from the low walk only close by', () => {
  const doing = (move: SeenMove, struck: boolean, low: boolean, tick = 100n) => noiseOf({ moving: false, low, actionKind: blowAction(move, struck), actionStartedTick: 100n }, false, tick);
  const moves: readonly SeenMove[] = ['light', 'second', 'heavy', 'special', 'push'];
  expect(moves.map(move => doing(move, true, false))).toEqual(moves.map(() => 'fight'));
  expect(moves.map(move => doing(move, true, true))).toEqual(moves.map(() => 'quiet_blow'));
  // The arm that goes back makes no noise yet, and half a second after the blow it is over.
  expect([doing('heavy', false, false), doing('light', true, false, 110n)]).toEqual(['still', 'still']);
});
it('tells an animal nine tiles away of a fight, and not of a quiet blow', () => {
  const mood = (low: boolean) => {
    const world = field({ radiance: 0 }); world.add('a', 8, 17, { low, actionKind: blowAction('light', true), actionStartedTick: 0n });
    return world.tick(0n, { facing: 'up' })?.mood;
  };
  expect([mood(false), mood(true)]).toEqual(['doubt', 'calm']);
});
it('hears a spell six tiles away, while it gathers and for a moment after it goes off', () => {
  const mood = (distance: number, spells: readonly { readonly release: bigint }[], tick = 100n, more: { raining?: boolean } = {}) => {
    const world = field({ radiance: 0, ...more }); world.add('a', 8, 8 + distance); world.spells.set('a', [...spells]);
    return world.tick(tick, { facing: 'up' })?.mood;
  };
  const gathers = { release: 0n };
  expect([mood(5.5, []), mood(5.5, [gathers]), mood(9.5, [gathers])]).toEqual(['calm', 'doubt', 'calm']);
  // A wall of fire burns on for a long time. It is no voice any more.
  expect([mood(5.5, [{ release: 95n }]), mood(5.5, [{ release: 90n }])]).toEqual(['doubt', 'calm']);
  expect(mood(5.5, [gathers], 100n, { raining: true })).toBe('calm');
});
it('hears a horse eight tiles away at its one pace, and nothing of a rider who stands', () => {
  const mood = (distance: number, moving: boolean, rides = true) => {
    const world = field({ radiance: 0 }); world.add('a', 8, 8 + distance, { moving }); if (rides) world.riders.add('a');
    return world.tick(100n, { facing: 'up' })?.mood;
  };
  // This animal hears half as far again as people do.
  expect([mood(11, true), mood(13, true), mood(11, false), mood(11, true, false)]).toEqual(['doubt', 'calm', 'calm', 'calm']);
});
describe('a noise that is no step', () => {
  /** A shot of a noise at a place, made by `maker`, for an animal that looks the other way. */
  const doubt = (x: number, y: number, kind: NoiseKind, { raining = false, blocked = [] as readonly number[], maker = 'a', spaceId = 0 } = {}) => {
    const world = field({ radiance: 0, raining, blocked }); world.add('a', 28, 28); const [a] = [...world.position.values()];
    world.noises.push({ maker: maker === 'a' ? a!['identity'] : { isEqual: () => false }, spaceId, x: tiles(x), y: tiles(y), reach: noiseReach(kind), madeTick: 0n, lure: 0 } as never);
    const found = world.tick(100n, { facing: 'up' });
    return found?.mood === 'doubt' ? { x: found.towards!.x / TILE_SIZE_FIXED, y: found.towards!.y / TILE_SIZE_FIXED } : null;
  };
  it('is heard where it was made and not where its maker stands', () => { expect(doubt(8, 13, 'door')).toEqual({ x: 8, y: 13 }); });
  it('reaches as far as the table says, half as far in the rain or behind a wall', () => {
    // This animal hears half as far again as people do: a door six tiles.
    expect([doubt(8, 13.9, 'door'), doubt(8, 14.1, 'door')].map(place => place !== null)).toEqual([true, false]);
    expect([doubt(8, 10.9, 'door', { raining: true }), doubt(8, 11.1, 'door', { raining: true })].map(place => place !== null)).toEqual([true, false]);
    const wall = Array.from({ length: 32 }, (_, x) => 10 * 32 + x);
    expect([doubt(8, 13, 'door', { blocked: wall }), doubt(8, 13, 'shout', { blocked: wall })].map(place => place !== null)).toEqual([false, true]);
  });
  it('is nothing to a camp whose business its maker is not, and stays in its room', () => { expect([doubt(8, 10, 'shout', { maker: 'b' }), doubt(8, 10, 'shout', { spaceId: 4 })]).toEqual([null, null]); });
  it('comes from a pick in a lock for as long as somebody works at it', () => {
    const mood = (y: number, picks: boolean) => { const world = field({ radiance: 0 }); world.add('a', 8, y); if (picks) world.pickers.add('a'); return world.tick(900n, { facing: 'up' })?.mood; };
    expect([mood(10.5, true), mood(11.5, true), mood(10.5, false)]).toEqual(['doubt', 'calm', 'calm']);
  });
});
describe('a pebble that clacks', () => {
  /** One that lands south of the animal, thrown from the west by somebody far off. */
  const clack = (world: ReturnType<typeof field>, lure: number, y = 13) => { world.noises.length = 0; world.noises.push({ maker: world.position.get('a')!['identity'], spaceId: 0, x: tiles(8), y: tiles(y), reach: tiles(6), lure, madeTick: 0n, fromX: tiles(0), fromY: tiles(8) } as never); };
  const dark = () => { const world = field({ radiance: 0 }); world.add('a', 28, 28); return world; };
  it('draws a watcher there, the second only turns the head and the third looks to the one who threw', () => {
    const towards = [1, 2, 3].map(lure => { const world = dark(); clack(world, lure); const found = world.tick(100n, { facing: 'up' }); return found?.mood === 'doubt' ? found.towards : null; });
    expect(towards).toEqual([{ x: tiles(8), y: tiles(13) }, { x: tiles(8), y: tiles(9) }, { x: tiles(7), y: tiles(8) }]);
  });
  it('says that it was thrown, so that an animal runs; a door says no such thing', () => {
    const world = dark(); clack(world, 1); expect(world.tick(100n, { facing: 'up' })).toHaveProperty('lure');
    const other = dark(); clack(other, 0); expect(other.tick(100n, { facing: 'up' })).not.toHaveProperty('lure');
  });
  it('draws on whoever still wonders about the last noise', () => {
    const world = dark(); clack(world, 1); world.tick(100n, { facing: 'up' });
    clack(world, 1, 4); expect(world.tick(105n, { facing: 'up' })).toMatchObject({ mood: 'doubt', towards: { y: tiles(4) } });
  });
});
it('hears a hammer and a saw as long as the work lasts, and no needle', () => {
  const at = (actionKind: string) => noiseOf({ moving: false, low: false, actionKind, actionStartedTick: 0n }, false, 900n);
  expect(['work_hammer', 'work_saw', 'work_stitch', 'work_stir', 'work_scrape', 'work_turn'].map(at)).toEqual(['work', 'work', 'still', 'still', 'still', 'still']);
});
it('leaves no spell so short that a watcher misses it', () => {
  // A watcher listens every fifth tick; the row of a cast stands while it gathers and at least two ticks after.
  for (const spell of registry.spells.values()) if (spell.spellKind !== 'blink') expect(spell.castTicks + 2, spell.id).toBeGreaterThanOrEqual(LOOK_EVERY_TICKS);
});
it('listens at the feet across a painted edge, at the reach of each recording', () => {
  for (const surface of [...MAP_BIOME_IDS, ...FARM_LAND_GROUNDS, 'wood', 'boardwalk', 'carpet', 'oak_bridge', 'stone_bridge', 'stone']) {
    const { ground } = footstep(surface);
    const reach = noiseReach('low', { ground }) * shy.hearingPermille / 1_000;
    for (const offset of [-1, 1]) {
      const world = field({ paintedGround: (_, y) => y === 7 ? ground : undefined });
      world.add('a', 8, 8, { moving: true, low: true });
      // Behind the watcher, so sight cannot help it.
      const result = world.tick(100n, { y: tiles(8) + reach + offset });
      expect(result?.mood, surface).toBe(offset < 0 ? 'doubt' : 'calm');
    }
  }
});

it('knows the ground by its biome, and boards indoors', () => {
  for (const biome of [...MAP_BIOME_IDS, ...FARM_LAND_GROUNDS]) {
    expect(stepGround({ biomeAt: () => biome }, 0, 0), biome).toBe(footstep(biome).ground);
  }
  expect(stepGround({ biomeAt: null }, 0, 0)).toBe('boards');
  expect(stepGround({ biomeAt: () => 'paving' }, 0, 0)).toBe('hard');
  expect(stepGround({ biomeAt: () => 'black_beach' }, 0, 0)).toBe('hushed');
  expect(stepGround({ biomeAt: () => 'meadow' }, 0, 0)).toBe('soft');
});

describe('the world', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  it('keeps the exact cover and the doubts private', () => {
    const module = readFileSync(new URL('./watching.ts', import.meta.url), 'utf8');
    for (const name of ['player_cover', 'npc_doubt']) expect(module).toContain(`table({ name: '${name}' }, {`);
  });
  it('tells the watchers who speaks a spell and who rides', () => { expect(source).toContain('castsOf: identity => ctx.db.magic_cast.by_owner.filter(identity),\n      ridesHorse: identity => {'); });
  it('puts doors, shouts, hooks and slipped pins on the list of noises, and gives the watchers what stands there', () => {
    expect(source).toContain('noises: noisesNow(ctx.db, authorityTick),');
    expect(source).toContain("picksLock: identity => ['picking', 'easing'].includes(");
    for (const made of ["for (const side of [position, arrival]) makeNoise(ctx.db, position.identity, side, 'door',", "if (kind === 'shout') makeNoise(ctx.db, ctx.sender, position, 'shout',", "position, thrown ? 'hook' : 'rope',"]) expect(source).toContain(made);
    // Tool and oil set the reach. A second fixed-distance report here would undo both.
    expect(source).not.toContain("makeNoise(ctx.db, ctx.sender, position, 'lock_slip'");
    const locks = readFileSync(new URL('./town-locks.ts', import.meta.url), 'utf8');
    expect(locks).toContain("pickNoise(law, pick, 'slip'");
    expect(locks).toContain('makeNoiseOf(ctx.db, ctx.sender, position, reach, tick, wildChest(lock))');
  });
  it('lets an animal run from the place where a pebble clacked, and not go and look', () => {
    expect(source).toMatch(/if \(found\.mood === 'doubt' && found\.lure !== undefined\) \{[^}]*startleWildlife\(ctx, npc, wildlifeProfile\.species, \{ identity: found\.lure\.maker, x: found\.lure\.x, y: found\.lure\.y \}, authorityTick\);/u);
  });
  it('asks for free hands and feet before anybody walks low', () => {
    expect(source).toMatch(/const mayWalkLow = input !== null && !mounted[\s\S]{0,120}!handsOccupiedFor\(ctx, row\.identity\)/u);
    // Taking a thing, a lock and hiding all need somebody who stands still and low, for longer than two seconds.
    expect(source).toContain('low: mayWalkLow && staysLow(input, stale) && !jumpActive && defended === null,');
    expect(source).toContain("if (low && sprinting) throw new SenderError('invalid_gait');");
  });
});

it('hears painted earth over cobbles and the bridge only from above (BUG-266)', () => {
  const place = { biomeAt: () => 'paving', paintedGround: () => 'soft' as const };
  expect(stepGround(place, 1, 1)).toBe('soft');
  expect(stepGround(place, 1, 1, true)).toBe('hard');
});
