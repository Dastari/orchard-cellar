import { describe, expect, it, vi } from 'vitest';
import { AVATAR_ACTIONS, bootstrapContentRegistry, TILE_SIZE_FIXED, type CarriedContainers, type RecipeDefinition } from '@orchard/sim';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { benchTimerFires, layInVat, startBenchWork, stopBenchWork, takeFromVat, type BenchPlaceable, type BenchWorkDependencies, type BenchWorkRow } from './bench-work.js';
import type { WorldReducerContext } from './index.js';
import type { Identity } from 'spacetimedb';

const registry = bootstrapContentRegistry();
const person = (name: string) => { const self = { toHexString: () => name, isEqual: (other: unknown) => other === self }; return self as unknown as Identity; };
const bag = (...goods: readonly (readonly [string, number])[]): CarriedContainers => ({
  hotbar: { id: 'hotbar', capacity: 1, slots: [null] },
  backpack: { id: 'backpack', capacity: 6, slots: Array.from({ length: 6 }, (_, index) => goods[index] ? { itemKind: goods[index][0], quantity: goods[index][1] } : null) },
});
const count = (carried: CarriedContainers, itemKind: string) => [...carried.hotbar.slots, ...carried.backpack.slots].reduce((total, stack) => total + (stack?.itemKind === itemKind ? stack.quantity : 0), 0);

function workshop(kind: string, carried: CarriedContainers) {
  const me = person('maker'), other = person('other'), rows = new Map<unknown, BenchWorkRow>();
  const world = { tick: 1_000n, carried, riding: false, ranks: {} as Readonly<Record<string, number>>, wakes: [] as bigint[] };
  let bench = { id: 7n, kind, definitionId: `object:${kind}`, spaceId: 'home', tileX: 5, tileY: 5, stateJson: '{}' } as unknown as BenchPlaceable;
  const spots = new Map<unknown, Record<string, unknown>>([me, other].map((who) => [who, { identity: who, spaceId: 'home', x: 5 * TILE_SIZE_FIXED, y: 6 * TILE_SIZE_FIXED, facing: 'down', moving: true, actionKind: 'none', actionStartedTick: 0n }]));
  const ctx = { sender: me, db: { chance_key: { id: { find: () => null } },
    bench_work: { insert: (row: BenchWorkRow) => rows.set(row.identity, row), by_bench: { filter: (id: bigint) => [...rows.values()].filter(({ placeableId }) => placeableId === id) },
      identity: { find: (id: unknown) => rows.get(id) ?? null, update: (row: BenchWorkRow) => rows.set(row.identity, row), delete: (id: unknown) => rows.delete(id) } },
    world_placeable: { id: { find: (id: bigint) => id === bench.id ? bench : null, update: (row: BenchPlaceable) => { bench = row; } } },
    player_position: { identity: { find: (id: unknown) => spots.get(id) ?? null, update: (row: Record<string, unknown>) => spots.set(row['identity'], row) } },
    world_npc: { by_rider: { filter: () => world.riding ? [{}] : [] } },
    active_placeable: { identity: { find: () => ({ placeableId: bench.id }) } },
  } } as unknown as WorldReducerContext;
  const credit = vi.fn<(ctx: WorldReducerContext, recipe: RecipeDefinition, pieces: number, quantity: number) => void>();
  const deps: BenchWorkDependencies = { now: () => world.tick, registry: () => registry, ranks: () => world.ranks, allowed: vi.fn(), credit, as: vi.fn(),
    carried: () => ({ carried: world.carried, keep: (left) => { world.carried = left; } }), wake: (_ctx, _id, tick) => { world.wakes.push(tick); } };
  /** Lets the world run until the next time the bench wakes. */
  const wake = () => { world.tick = world.wakes.shift()!; benchTimerFires(deps, ctx, bench.id); };
  return { ctx, deps, world, credit, wake, me, other, spots, row: () => rows.get(me) ?? null, state: () => JSON.parse(bench.stateJson) as Record<string, unknown>, bench: () => bench };
}

describe('work at a bench on the server', () => {
  it('makes one piece after the other; the goods leave the bag as each is finished', () => {
    const shop = workshop('saddlers_bench', bag(['leather', 3]));
    startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 2);
    expect(shop.state()['work']).toBe('working');
    expect(shop.spots.get(shop.me)).toMatchObject({ actionKind: 'work_stitch', facing: 'up', moving: false });
    expect(Object.keys(AVATAR_ACTIONS)).toContain('work_stitch');
    expect(count(shop.world.carried, 'leather')).toBe(3);
    shop.wake();
    expect([count(shop.world.carried, 'leather'), count(shop.world.carried, 'leather_strip'), shop.row()]).toMatchObject([2, 2, { left: 1, made: 1 }]);
    shop.wake();
    expect([count(shop.world.carried, 'leather'), count(shop.world.carried, 'leather_strip'), shop.row()]).toEqual([1, 4, null]);
    expect(shop.credit).toHaveBeenCalledTimes(2);
    expect(shop.state()['work']).toBe('done'); expect(shop.spots.get(shop.me)).toMatchObject({ actionKind: 'none' });
    shop.wake(); expect(shop.state()['work']).toBe('idle');
  });

  it('waits on when the world runs slower than the clock and the timer comes too early', () => {
    const shop = workshop('saddlers_bench', bag(['leather', 1]));
    startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 1);
    const end = shop.world.wakes.shift()!; shop.world.tick = end - 40n; benchTimerFires(shop.deps, shop.ctx, 7n);
    expect([shop.row(), shop.state()['work'], shop.world.wakes]).toMatchObject([{ left: 1, made: 0 }, 'working', [end]]);
    shop.wake();
    expect([count(shop.world.carried, 'leather_strip'), shop.row()]).toEqual([2, null]);
  });

  it('costs nothing to stop or to walk away', () => {
    const shop = workshop('saddlers_bench', bag(['leather', 3]));
    startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 3); stopBenchWork(shop.deps, shop.ctx, shop.me);
    expect([count(shop.world.carried, 'leather'), shop.row(), shop.state()['work']]).toEqual([3, null, 'idle']);
    startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 3); shop.world.wakes.splice(0, shop.world.wakes.length - 1);
    shop.spots.set(shop.me, { ...shop.spots.get(shop.me)!, x: 20 * TILE_SIZE_FIXED });
    shop.wake();
    expect([count(shop.world.carried, 'leather'), count(shop.world.carried, 'leather_strip'), shop.row()]).toEqual([3, 0, null]);
    expect(shop.credit).not.toHaveBeenCalled();
  });

  it('stops and shows it when the goods run out or the bag is full', () => {
    const shop = workshop('saddlers_bench', bag(['leather', 1]));
    startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 3); shop.wake();
    expect([count(shop.world.carried, 'leather_strip'), shop.row(), shop.state()['work']]).toEqual([2, null, 'blocked']);
  });

  it('has room for one pair of hands, and refuses what does not belong there', () => {
    const shop = workshop('saddlers_bench', bag(['leather', 3]));
    expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'clean_hide', 1)).toThrow('station_required');
    expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'sword', 1)).toThrow('not_bench_work');
    expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'saddle', 1)).toThrow('recipe_inputs_missing');
    expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 0)).toThrow('invalid_quantity');
    shop.world.riding = true; expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 1)).toThrow('dismount_first'); shop.world.riding = false;
    startBenchWork(shop.deps, { ...shop.ctx, sender: shop.other } as unknown as WorldReducerContext, 7n, 'leather_strip', 1);
    expect(() => startBenchWork(shop.deps, shop.ctx, 7n, 'leather_strip', 1)).toThrow('bench_busy');
  });
});

describe('the tanning vat on the server', () => {
  it('takes a hide and its liquor, and gives back the leather and what was not used', () => {
    const shop = workshop('tanning_vat', bag(['clean_hide', 2], ['tan_liquor', 5]));
    layInVat(shop.deps, shop.ctx, 7n); layInVat(shop.deps, shop.ctx, 7n);
    // The second hide gets only what is left of the liquor.
    expect(shop.state()).toMatchObject({ hide0: 1_000, liquor0: 4, hide1: 1_000, liquor1: 1, work: 'working' });
    expect([count(shop.world.carried, 'clean_hide'), count(shop.world.carried, 'tan_liquor')]).toEqual([0, 0]);
    expect(shop.bench().processStartTick).toBe(1_000n);
    shop.world.tick += 1_800n * 20n;
    takeFromVat(shop.deps, shop.ctx, 7n, 0); takeFromVat(shop.deps, shop.ctx, 7n, 1);
    expect(['leather', 'soft_leather', 'tan_liquor'].map((kind) => count(shop.world.carried, kind))).toEqual([1, 1, 2]);
    expect(shop.state()['work']).toBe('idle'); expect(shop.bench().processStartTick).toBeUndefined();
    expect(shop.credit.mock.calls.map(([, recipe]) => recipe.id)).toEqual(['leather_vat', 'soft_leather']);
    expect(() => takeFromVat(shop.deps, shop.ctx, 7n, 0)).toThrow('vat_place_empty');
  });

  it('gives the work the stars of the skill, at the bench and out of the vat', () => {
    const nodes = [...registry.skillTrees.values()].flatMap((tree) => tree.nodes).filter((node) => node.specialization === 'leather');
    const skilled = Object.fromEntries(nodes.map((node) => [node.id, node.maxRank])), label = (shop: ReturnType<typeof workshop>, kind: string) => [...shop.world.carried.hotbar.slots, ...shop.world.carried.backpack.slots].find((stack) => stack?.itemKind === kind)?.label;
    const vat = workshop('tanning_vat', bag(['clean_hide', 1], ['tan_liquor', 1])); vat.world.ranks = skilled;
    layInVat(vat.deps, vat.ctx, 7n); vat.world.tick += 1_800n * 20n; takeFromVat(vat.deps, vat.ctx, 7n, 0);
    expect(label(vat, 'soft_leather')).toBe('3');
    const bench = workshop('saddlers_bench', bag(['leather_strip', 2], ['string', 1])); bench.world.ranks = skilled;
    startBenchWork(bench.deps, bench.ctx, 7n, 'stitched_purse', 1); bench.wake();
    expect(label(bench, 'stitched_purse')).toBe('3');
    const beginner = workshop('saddlers_bench', bag(['leather_strip', 2], ['string', 1]));
    startBenchWork(beginner.deps, beginner.ctx, 7n, 'stitched_purse', 1); beginner.wake();
    expect([count(beginner.world.carried, 'stitched_purse'), label(beginner, 'stitched_purse')]).toEqual([1, undefined]);
  });

  it('gives a raw hide back whole, with all of its liquor', () => {
    const shop = workshop('tanning_vat', bag(['clean_hide', 1], ['tan_liquor', 4]));
    layInVat(shop.deps, shop.ctx, 7n); shop.world.tick += 100n; takeFromVat(shop.deps, shop.ctx, 7n, 0);
    expect(['clean_hide', 'tan_liquor'].map((kind) => count(shop.world.carried, kind))).toEqual([1, 4]);
    expect(shop.credit).not.toHaveBeenCalled();
  });

  it('is full with four hides, and loses nothing when the bag is full', () => {
    const shop = workshop('tanning_vat', bag(['clean_hide', 5], ['tan_liquor', 20]));
    for (let hide = 0; hide < 4; hide++) layInVat(shop.deps, shop.ctx, 7n);
    expect(() => layInVat(shop.deps, shop.ctx, 7n)).toThrow('vat_full');
    shop.world.tick += 80_000n; shop.world.carried = { hotbar: { id: 'hotbar', capacity: 1, slots: [{ itemKind: 'wood', quantity: 99 }] }, backpack: { id: 'backpack', capacity: 0, slots: [] } };
    expect(() => takeFromVat(shop.deps, shop.ctx, 7n, 0)).toThrow('recipe_output_blocked');
    expect(shop.state()['hide0']).toBe(1_000);
  });

  it('shows when every hide is ready', () => {
    const shop = workshop('tanning_vat', bag(['clean_hide', 1], ['tan_liquor', 1]));
    layInVat(shop.deps, shop.ctx, 7n); shop.wake();
    expect(shop.world.tick).toBe(1_000n + 900n * 20n); expect(shop.state()['work']).toBe('done');
  });
});
