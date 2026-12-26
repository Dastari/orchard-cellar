vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, goodPoint, TILE_SIZE_FIXED as TILE, townLawOf, townLock } from '@orchard/sim';
import { ownLockCrackRows, strikeLock, type ForceServices } from './lock-force.js';
import { memoryTable, textOf, type Row } from './memory-table.fixture.js';
import type { TownServices } from './town-law.js';

const registry = bootstrapContentRegistry(), law = townLawOf(registry)!, me = { toHexString: () => 'me' }, DAY = 86_400_000_000n;
const IRON = law.locked.find(({ loot, lock }) => loot !== undefined && lock === 'iron')!, BRASS = law.locked.find(({ loot, lock }) => loot !== undefined && lock === 'brass')!, OWNED = law.locked.find(({ owner }) => owner !== undefined)!;
/** Somebody with a hammer beside the iron chest in the wild. */
function world(beside = IRON) {
  const state = { tick: 1_000n, held: 'iron_sledge', strength: 14, vigour: 10_000, wear: 0, busy: false, days: 0n }, found: string[] = [], noises = memoryTable('id', { by_maker: row => row['maker'] }), cracks = memoryTable('identity'), taken = memoryTable('id', { by_identity: row => row['identity'] });
  const at = goodPoint(beside), spaceId = registry.spaces.get(beside.space)!.spaceId;
  let position: Row = { identity: me, spaceId, x: at.x - TILE, y: at.y, facing: 'up', low: false, moving: false, actionKind: 'none', actionStartedTick: 0n };
  const ctx = { sender: me, get timestamp() { return { microsSinceUnixEpoch: 1_790_000_000_000_000n + state.days * DAY }; }, db: { lock_crack: cracks, town_taken: taken, world_noise: noises, town_lock: memoryTable('identity'), town_hand: memoryTable('identity'), town_sought: memoryTable('identity'),
    player_position: { identity: { find: () => position, update: (row: Row) => { position = row; } } }, world_clock: { id: { find: () => ({ authorityTick: state.tick }) } } } } as never;
  const town = { registry: () => registry, requireReady: () => undefined, busyHands: () => state.busy, find: (_ctx: unknown, _who: unknown, loot: string) => { found.push(loot); } } as unknown as TownServices;
  const services: ForceServices = { held: () => state.held, strength: () => state.strength, wear: (_ctx, amount) => { state.wear += amount; }, spendVigour: (_ctx, _kind, cost) => { if (state.vigour < cost) throw new Error('insufficient_vigour'); state.vigour -= cost; } };
  return { state, found, noises, taken, ctx, stand: (more: Row) => { position = { ...position, ...more }; }, at: () => position, spot: at,
    strike: (id = beside.id) => strikeLock(ctx, town, services, id), blows(count: number) { for (let n = 0; n < count; n += 1) { state.tick += 20n; this.strike(); } }, cracks: () => ownLockCrackRows(ctx)[0]?.cracks ?? 0 };
}
describe('breaking a chest in the wild open', () => {
  it('allows a beginner four pulls at an iron lock, each costing fifteen Vigour and lasting forty ticks', () => {
    const it = world(); Object.assign(it.state, { strength: 10, held: 'pry_bar' });
    it.strike(); expect(it.at()).toMatchObject({ actionKind: 'blow_pry', facing: 'right' });
    expect(it.noises.all()).toMatchObject([{ wildLock: true, reach: 6 * TILE }]);
    it.state.tick += 39n; expect(() => it.strike()).toThrow('force_too_soon');
    expect(it.state.vigour).toBe(8_500);
    for (const tick of [1_040n, 1_080n, 1_120n]) { it.state.tick = tick; it.strike(); }
    expect(it.found).toEqual([IRON.loot]); expect([it.state.vigour, it.state.wear]).toEqual([4_000, 10]);
  });
  it('takes three blows for an iron lock, and then holds the same as for a pick', () => {
    const it = world(); it.blows(2);
    expect([it.cracks(), it.found]).toEqual([2, []]); it.blows(1);
    expect(it.found).toEqual([IRON.loot]); expect([it.state.vigour, it.state.wear]).toEqual([4_000, 10]);
    expect(() => it.blows(1)).toThrow('town_lock_open_today'); Object.assign(it.state, { days: 1n, vigour: 10_000 }); it.blows(2); expect(it.found).toHaveLength(1); it.blows(1); expect(it.found).toEqual([IRON.loot, IRON.loot]);
  });
  it('is heard ten tiles round the chest with each blow, and farther for a better lock', () => {
    const it = world(); it.blows(1);
    expect(it.noises.all()).toMatchObject([{ maker: me, wildLock: true, x: it.spot.x, y: it.spot.y, reach: 10 * TILE, madeTick: it.state.tick }]);
    it.blows(1); expect(it.noises.all().at(-1)).toMatchObject({ reach: 10 * TILE, madeTick: it.state.tick });
    const brass = world(BRASS); brass.state.strength = 15; brass.blows(1); expect(brass.noises.all()).toMatchObject([{ reach: 12 * TILE }]);
  });
  it('turns to the chest and strikes, for everybody to see', () => { const it = world(); it.blows(1); expect(it.at()).toMatchObject({ facing: 'right', actionKind: 'blow_light', actionStartedTick: it.state.tick }); });
  it('goes on where one stopped within a minute, and starts again after that', () => {
    const it = world(); it.blows(2); it.state.tick += 1_100n; it.blows(1); expect(it.found).toHaveLength(1);
    const late = world(); late.blows(2); late.state.tick += 1_200n; late.blows(1); expect([late.cracks(), late.found]).toEqual([1, []]);
  });
  it('is refused, and costs nothing, for whoever is too weak, too tired, too quick or too far, or has no hammer', () => {
    const it = world(), refused = (word: string) => { expect(() => it.strike()).toThrow(word); };
    it.state.strength = 11; refused('force_too_weak'); it.state.strength = 12; it.state.held = 'axe'; refused('force_no_tool'); it.state.held = 'iron_sledge';
    it.state.vigour = 1_999; refused('insufficient_vigour'); it.state.vigour = 10_000; it.state.busy = true; refused('hands_occupied'); it.state.busy = false;
    it.stand({ x: it.spot.x - 6 * TILE }); refused('out_of_range'); it.stand({ x: it.spot.x - TILE });
    expect([it.state.vigour, it.state.wear, it.cracks(), it.noises.all()]).toEqual([10_000, 0, 0, []]);
    it.strike(); it.state.tick += 19n; refused('force_too_soon'); it.state.tick += 1n; it.strike(); expect(it.cracks()).toBe(2);
  });
  it('leaves what belongs to somebody alone', () => { const it = world(OWNED); it.stand({ low: true }); expect(townLock(law, OWNED.id)).not.toBeNull(); expect(() => it.strike()).toThrow('town_no_such_thing'); expect(it.noises.all()).toEqual([]); });
  it('keeps the cracks for the one who strikes', () => { const it = world(); it.blows(2); expect(ownLockCrackRows({ ...(it.ctx as object), sender: { toHexString: () => 'other' } } as never)).toEqual([]); expect(textOf(me)).not.toBe('other'); });
});
