vi.mock('spacetimedb/server', () => ({ table: () => ({}), t: new Proxy({}, { get: () => () => ({ primaryKey: () => ({}) }) }) }));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { authorityTickAtDayProgress, bootstrapContentRegistry, carriedLamp, deckLayer, LOOK_EVERY_TICKS, shroudStep, skyRadiance, TILE_SIZE_FIXED } from '@orchard/sim';
import { noiseOf, stepGround, watchTick, type WatchedPlace } from './watching.js';

const tiles = (value: number) => value * TILE_SIZE_FIXED;
const registry = bootstrapContentRegistry();
const shy = { sightTiles: 6, sightDegrees: 240, hearingPermille: 1_500 };
/** Noon: the day begins at six. */
const DAY = skyRadiance(authorityTickAtDayProgress(0n, .25));

/** A flat square of grass with the tables the watching reads, and a count of everything it writes. */
function field({ radiance = DAY, blocked = [] as readonly number[], raining = false, map = null as WatchedPlace['map'], decks = undefined as WatchedPlace['collision']['decks'], carried = undefined as WatchedPlace['carried'] } = {}) {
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
  const lamps: object[] = [];
  const ctx = { db: {
    spell_state: { by_space: { filter: () => [] }, id: { find: () => null } }, player_position: { identity: position.index }, player_input: { identity: input.index },
    player_cover: { identity: cover.index, insert: cover.insert }, npc_doubt: { npcId: doubt.index, insert: doubt.insert },
    world_placeable: { by_chunk: { filter: ([, x, y]: number[]) => x === 0 && y === 0 ? lamps : [] } },
  } } as never;
  const grid = new Uint8Array(32 * 32);
  for (const tile of blocked) grid[tile] = 1;
  const place: WatchedPlace = { collision: { width: 32, height: 32, blocked: grid, ...(decks === undefined ? {} : { decks }) }, radiance, raining, lampsLit: true, map, biomeAt: () => 'meadow', ...(carried === undefined ? {} : { carried }) };
  const add = (name: string, x: number, y: number, more: Record<string, unknown> = {}) => {
    const identity = { toString: () => name, toHexString: () => name };
    position.held.set(name, { identity, x: tiles(x), y: tiles(y), chunkX: 0, chunkY: 0, spaceId: 0, moving: false, low: false, shroud: 0,
      actionKind: 'none', actionStartedTick: 0n, equippedKind: 'none', equippedLit: false, ...more });
    input.held.set(name, { identity, sprinting: more['running'] === true });
  };
  const tick = (now: bigint, npc?: object) => {
    const watch = watchTick(ctx, registry, now, [...position.held.values()] as never, () => place);
    watch.settleCovers();
    return npc === undefined ? null : watch.look({ id: 5n, spaceId: 0, x: tiles(8), y: tiles(8), facing: 'down', ...npc } as never, shy, false);
  };
  const finds = (npc: object, sureTiles: number) => watchTick(ctx, registry, 0n, [], () => place).finds({ id: 5n, spaceId: 0, x: tiles(8), y: tiles(8), facing: 'up', ...npc } as never, shy, { id: 6n, spaceId: 0, x: tiles(8), y: tiles(9.5) } as never, sureTiles);
  return { add, tick, finds, writes, lamps, position: position.held, cover: cover.held, doubt: doubt.held };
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
  // The swing stays on the row of the player, but nobody hears it half a second later.
  expect(doing('swing_sword', true, true, false, 109n)).toBe('fight');
  expect(doing('swing_sword', true, true, false, 110n)).toBe('low');
});
it('knows the ground by its biome, and boards indoors', () => {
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
  it('asks for free hands and feet before anybody walks low', () => {
    expect(source).toMatch(/const mayWalkLow = input !== null && !mounted[\s\S]{0,120}!handsOccupiedFor\(ctx, row\.identity\)/u);
    // Taking a thing, a lock and hiding all need somebody who stands still and low, for longer than two seconds.
    expect(source).toContain('low: mayWalkLow && staysLow(input, stale) && !jumpActive && defended === null,');
    expect(source).toContain("if (low && sprinting) throw new SenderError('invalid_gait');");
  });
});
