vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, FIRST_HOMESTEAD_SPACE_ID, TILE_SIZE_FIXED as TILE, type CollisionMap } from '@orchard/sim';
import { landLures, LURE_SEEN_TILES, nearLureRows, throwLure, type LureServices } from './lures.js';
import { memoryTable, textOf, type Row } from './memory-table.fixture.js';

const person = (name: string) => ({ toHexString: () => name }), hazel = person('hazel'), rowan = person('rowan'), registry = bootstrapContentRegistry(), SIZE = 40;
function world() {
  const thrown = memoryTable('id', { by_owner: row => row['owner'], by_landing: row => row['landsTick'], by_space: row => row['spaceId'] }), noises = memoryTable('id', { by_maker: row => row['maker'] });
  const places = new Map<string, Row>(), state = { held: 'pebble', left: 5, busy: false, ready: true, mayUse: true, tick: 100n, map: { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE) } as CollisionMap };
  const db = { thrown_lure: thrown, world_noise: noises, player_position: { identity: { find: (who: unknown) => places.get(textOf(who)) ?? null, update: (row: Row) => { places.set(textOf(row['identity']), row); } } }, world_clock: { id: { find: () => ({ authorityTick: state.tick }) } } };
  const services: LureServices = { registry: () => registry, requireRoomReady: () => { if (!state.ready) throw new Error('combat_recovery'); }, requireReady: () => { if (!state.mayUse) throw new Error('homestead_owner_required'); if (!state.ready) throw new Error('combat_recovery'); }, busyHands: () => state.busy, collision: () => state.map, held: () => state.held,
    take: () => { if (state.left === 0) throw new Error('build_item_missing'); state.left -= 1; } };
  for (const [who, x] of [[hazel, 10], [rowan, 30]] as const) places.set(textOf(who), { identity: who, spaceId: 0, x: x * TILE, y: 10 * TILE, deck: false, facing: 'up', actionKind: 'none', actionStartedTick: 0n });
  return { thrown, noises, state, places, throws: (who: object, x: number, y = 10) => throwLure({ sender: who, db } as never, services, { x: x * TILE, y: y * TILE }), sees: (who: object) => nearLureRows({ sender: who, db } as never), lands: (tick: bigint) => landLures(db as never, registry, tick) };
}

describe('throwing a pebble', () => {
  it('lets a visitor throw in the smithy, but still checks readiness and farm permissions', () => {
    const w = world(), smith = registry.spaces.get('space:willow_smith')!.spaceId;
    w.state.mayUse = false;
    const enter = (spaceId: number) => w.places.set('hazel', { ...w.places.get('hazel'), spaceId });
    enter(smith);
    w.state.ready = false;
    expect(() => w.throws(hazel, 15)).toThrow('combat_recovery');
    w.state.ready = true;
    w.throws(hazel, 15);
    expect(w.thrown.all()).toMatchObject([{ spaceId: smith, item: 'pebble' }]);
    w.state.tick += 100n;
    enter(FIRST_HOMESTEAD_SPACE_ID);
    expect(() => w.throws(hazel, 15)).toThrow('homestead_owner_required');
    expect(w.state.left).toBe(4);
    w.state.mayUse = true;
    w.throws(hazel, 15);
    expect(w.state.left).toBe(3);
  });
  it('takes it out of the bag, and it flies from the hand to where one aims', () => {
    const w = world(); w.throws(hazel, 15);
    expect([w.state.left, w.thrown.all()]).toEqual([4, [{ id: 1n, owner: hazel, item: 'pebble', spaceId: 0, chunkX: 0, chunkY: 0, fromX: 10 * TILE, fromY: 10 * TILE, x: 15 * TILE, y: 10 * TILE, deck: false, thrownTick: 100n, landsTick: 110n }]]);
    expect(w.places.get('hazel')).toMatchObject({ facing: 'right', actionKind: 'drop', actionStartedTick: 100n, x: 10 * TILE });
  });
  it('is hardly heard at the hand, and six tiles round the place where it lands, in that tick and once', () => {
    const w = world(); w.throws(hazel, 15);
    expect(w.noises.all()).toMatchObject([{ x: 10 * TILE, reach: TILE, lure: 0 }]);
    w.lands(109n); expect(w.noises.all()).toHaveLength(1);
    w.lands(110n); w.lands(111n);
    expect(w.noises.all().slice(1)).toMatchObject([{ maker: hazel, x: 15 * TILE, y: 10 * TILE, reach: 6 * TILE, lure: 1, fromX: 10 * TILE, fromY: 10 * TILE, madeTick: 110n }]);
  });
  it('works less with each one at the same spot, also when two players throw', () => {
    const w = world(), turns: unknown[] = [];
    for (const [who, tick] of [[hazel, 100n], [hazel, 200n], [rowan, 300n]] as const) { w.state.tick = tick; w.throws(who, 20); const { landsTick } = w.thrown.all().at(-1)!; w.lands(landsTick as bigint); turns.push(w.noises.all().at(-1)!['lure']); }
    // The spot is 18 tiles for one and 22 for the other: as far as the arms go, and four tiles apart.
    expect(turns).toEqual([1, 2, 3]);
  });
  it('is forgotten a minute after it landed', () => {
    const w = world(); w.throws(hazel, 15); w.lands(1300n); expect(w.thrown.all()).toHaveLength(1); w.lands(1320n); expect(w.thrown.all()).toEqual([]);
  });
  it('is seen by those who are near, and by nobody else', () => {
    const w = world(), walks = (x: number, spaceId = 0) => { w.places.set('rowan', { ...w.places.get('rowan')!, x: x * TILE, spaceId }); return w.sees(rowan).length; };
    w.throws(hazel, 15);
    expect([walks(15 + LURE_SEEN_TILES), walks(16 + LURE_SEEN_TILES), walks(15, 4), walks(15)]).toEqual([1, 0, 0, 1]);
    // They see it fly from the hand, and are not told whose it is.
    expect(w.sees(rowan)).toEqual([{ id: 1n, own: false, item: 'pebble', spaceId: 0, fromX: 10 * TILE, fromY: 10 * TILE, x: 15 * TILE, y: 10 * TILE, deck: false, thrownTick: 100n, landsTick: 110n }]);
    expect(w.sees(hazel)).toMatchObject([{ own: true }]); expect(w.sees(person('nobody'))).toEqual([]);
  });
  it('is refused more than once a second, with full or empty hands, before a wall and to whoever may not act; nothing is lost then', () => {
    const w = world(), refused = (word: string) => { expect(() => w.throws(hazel, 15)).toThrow(word); };
    w.throws(hazel, 15); w.state.tick = 119n; refused('lure_too_soon'); w.state.tick = 120n; w.throws(hazel, 15);
    w.state.tick = 200n; w.state.busy = true; refused('hands_occupied'); w.state.busy = false; w.state.held = 'wood'; refused('lure_not_in_hand'); w.state.held = 'pebble';
    w.state.ready = false; refused('combat_recovery'); w.state.ready = true; w.state.map.blocked.fill(1); refused('lure_no_room');
    expect([w.state.left, w.thrown.all().length]).toEqual([3, 2]);
  });
});
it('lands before the watchers look', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), landed = source.indexOf('landLures(ctx.db, contentRegistry(ctx), authorityTick);');
  expect(landed).toBeGreaterThan(0); expect(source.indexOf('const watch = watchTick(ctx, contentRegistry(ctx), authorityTick,')).toBeGreaterThan(landed);
});
