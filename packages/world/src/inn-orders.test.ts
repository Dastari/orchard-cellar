import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { runWorkOrder } from './shortage-board.js';
import { takingOrderInDialogue, townServiceAttending } from './town-authority.js';
import { residentRoster } from './residents.js';
import * as orders from './inn-orders.js';

const registry = bootstrapContentRegistry();
const site = (spaceId: number, x: number, y: number) => ({
  spaceId,
  x: (x + 0.5) * TILE_SIZE_FIXED,
  y: (y + 0.5) * TILE_SIZE_FIXED,
});
const kitchen = site(65520, 18, 13),
  landing = site(0, 204, 400),
  farm = site(0, 128, 457);

// Run the actual reducer callback against a transaction-shaped in-memory DB.
function world() {
  let row: { snapshot: string } | null = null;
  let tick = 0;
  const balances = new Map<string, bigint>();
  const hunger = new Map<string, number>();
  const write = (value: { snapshot: string }) => {
    row = value;
  };
  const debit = vi.fn();
  const plan = residentRoster(registry).find(p => p.role === 'cook')!;
  const cook = { ...plan.post, health: 100, moving: false, wanderDirection: 'working' };
  const clock = { calendarTick: BigInt(plan.start) };
  const conversations = new Map<string, bigint>();
  const rememberLocal = vi.fn();
  const deps = {
    rememberLocal,
    takingOrderInDialogue,
    townServiceAttending,
    cropCalendarTick: () => clock.calendarTick,
    runWorkOrder, HUNGER_MAX_CENTI: 10000,
    ...orders,
    innTown: 'willowharbour',
    contentRegistry: () => registry,
    requireAuthorizedSender: vi.fn(),
    requirePersistentInventoryAvailable: vi.fn(),
    advancePlayerStats: () => ({ healthCenti: 1 }),
    mountedNpcFor: () => null,
    handsOccupiedFor: () => false,
    SenderError: Error,
    removePlayerCarriedItem: debit,
    refreshSenderQuestsFromInventory: vi.fn(),
    recordPlayerStatistic: vi.fn(),
  };
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
    .split('export const innOrder = spacetimedb.reducer(')[1]!
    .split('export const fulfillVillageOrder=')[0]!;
  const code = ts.transpile(
    'const reduce=' + src.slice(src.indexOf('(ctx,'), src.lastIndexOf(');')) + ';return reduce;',
    { target: ts.ScriptTarget.ES2022 },
  );
  const reduce = new Function(...Object.keys(deps), code)(...Object.values(deps));
  const state = (): orders.InnState => JSON.parse(row!.snapshot);
  function act(action: string, position = kitchen, actor = 'alice', revision = row ? state().revision : 0) {
    const ctx = {
      sender: { toHexString: () => actor },
      senderAuth: {},
      db: {
        player_village_order_progress: { identity: { find: () => null } },
        town_routine: { key: { find: () => ({
          npcId: plan.id,
          calendarTick: clock.calendarTick,
          state: JSON.stringify({ autonomy: {
            attending: clock.calendarTick !== BigInt(plan.pause),
            station: { role: 'cook', post: plan.post },
          } }),
        }) } },
        membership: { identity: { find: () => null } },
        world_environment: { id: { find: () => ({ calendarTick: 0n }) } },
        world_npc: { id: { find: (id: bigint) => id === plan.id ? cook : null } },
        active_dialogue: {
          identity: { find: () => conversations.has(actor) ? { npcId: conversations.get(actor) } : null },
          by_npc: { filter: (id: bigint) => [...conversations.values()].filter(n => n === id) },
        },
        player_position: { identity: { find: () => position } },
        player_survival: {identity: {
          find: () => ({ hungerCenti: hunger.get(actor) ?? 0 }),
          update: (s: {hungerCenti:number}) => hunger.set(actor,s.hungerCenti),
        }},
        player_wallet: {
          identity: {
            find: () => ({ balanceBronze: balances.get(actor) ?? 0n }),
            update: (w: { balanceBronze: bigint }) => balances.set(actor, w.balanceBronze),
          },
        },
        world_clock: { id: { find: () => ({ authorityTick: BigInt(tick) }) } },
        player_known_recipe: { id: { find: () => (actor === 'alice' ? {} : null) } },
        inn_supply: { town: { find: () => row, update: write }, insert: write },
      },
    };
    reduce(ctx, { action, revision });
  }
  return {
    act, cook, clock, plan, conversations, rememberLocal,
    state,
    balances, hunger,
    debit,
    advance: (n: number) => {
      tick += n;
    },
  };
}
describe('Willowharbour inn reducer', () => {
  it('allows the speaker to accept at the counter without counting an interrupted cook as staff', () => {
    const { act, cook, clock, plan, conversations, state } = world();
    conversations.set('alice', plan.id);
    cook.wanderDirection = 'idle';
    expect(() => act('accept', kitchen, 'bob')).toThrow('kitchen is unstaffed');
    expect(() => act('accept', landing)).toThrow(/kitchen/);
    clock.calendarTick = BigInt(plan.pause);
    expect(() => act('accept')).toThrow('kitchen is unstaffed');
    clock.calendarTick = BigInt(plan.start);
    cook.x += TILE_SIZE_FIXED;
    expect(() => act('accept')).toThrow('kitchen is unstaffed');
    cook.x = plan.post.x;
    act('accept');
    expect(state().fish.jobs[0]?.worker).toBe('porter/alice');
  });

  it('requires Nell at her post for new work but accepts a delivery after closing', () => {
    const { act, cook, clock, plan, balances } = world();
    cook.moving = true;
    expect(() => act('accept')).toThrow('kitchen is unstaffed');
    cook.moving = false;
    clock.calendarTick = BigInt(plan.pause);
    expect(() => act('lunch/accept')).toThrow('kitchen is unstaffed');
    clock.calendarTick = BigInt(plan.end - 1);
    act('accept');
    act('dispatch', landing);
    clock.calendarTick = BigInt(plan.end);
    act('receipt');
    expect(balances.get('alice')).toBe(30n);
    expect(() => act('accept', kitchen, 'bob')).toThrow('kitchen is unstaffed');
  });
  it('persists one shared consignment, checks both spaces, pays once and cooks before reordering', () => {
    const { act, state, balances, advance, debit, rememberLocal } = world();
    act('check');
    act('accept');
    expect(() => act('accept', kitchen, 'bob', 1)).toThrow('changed');
    expect(() => act('accept', kitchen, 'bob')).toThrow('open order');
    expect(() => act('dispatch', kitchen)).toThrow('handover');
    act('dispatch', landing);
    const saved = state();
    expect(orders.innBoard(saved, 'alice')).toContain('(yours)');
    expect(orders.innBoard(saved, 'bob')).not.toContain('alice');
    expect(() => act('receipt', site(0, 13, 6))).toThrow('handover');
    expect(() => act('receipt', kitchen, 'bob')).toThrow('worker');
    expect(() => act('stock', landing)).toThrow('full');
    act('receipt');
    expect(() => act('receipt', kitchen, 'alice', saved.revision)).toThrow('changed');
    expect(() => act('receipt')).toThrow('No open');
    expect(balances.get('alice')).toBe(30n);
    expect(state()).not.toHaveProperty('reputation');
    expect(rememberLocal).toHaveBeenCalledExactlyOnceWith(expect.anything(), registry, expect.anything(), { kind: 'work', town: 'willowharbour' });
    expect(state().fish.accounts[0]?.bronze).toBe(470);
    expect(state().fish.bins.map((b) => b.units)).toEqual([3, 3]);
    advance(2399);
    expect(() => act('serve')).toThrow('Wait');
    advance(1);
    act('check');
    expect(state().cooked).toBe(3);
    act('serve');
    act('accept', kitchen, 'bob');
    act('dispatch', landing, 'bob');
    act('receipt', kitchen, 'bob');
    expect(balances.get('bob')).toBe(30n);
    expect(state().served).toBe(3);
    expect(orders.innBoard(state(), 'bob')).toContain('Fire lit');
    act('stock', landing);
    expect(debit).toHaveBeenCalledWith(expect.anything(), 'raw_fish', 3);
  });
  it('reopens an expired claim and returns interrupted cargo without minting wages', () => {
    const { act, state, balances, advance } = world();
    act('accept');
    advance(12000);
    act('accept', kitchen, 'bob');
    act('dispatch', landing, 'bob');
    const old = orders.innLot(state().fish)!;
    advance(12000);
    act('check');
    expect(state().fish.jobs[0]?.phase).toBe('returning');
    expect(() => orders.transferInnLot(state(), old, 'receipt', 'bob', 24000, () => true)).toThrow('Stale');
    act('return', landing);
    act('accept');
    act('dispatch', landing);
    act('refuse');
    expect(() => act('return')).toThrow('handover');
    act('return', landing);
    expect(state().fish.bins[0]?.units).toBe(6);
    expect(balances.size).toBe(0);
    for (let i = 0; i < 50; i++) {
      act('accept');
      act('refuse');
    }
    expect(state().fish.accounts).toHaveLength(1);
    expect(state().fish.jobs).toHaveLength(1);
    expect(state().fish.requests.length).toBeLessThan(2);
  });
  it('consumes seeds, waits for growth and processing, and restocks after lunch service', () => {
    const { act, state, advance, debit, balances } = world();
    act('plant', farm);
    expect(debit.mock.calls.map((c) => c.slice(1))).toEqual([
      ['carrot_seeds', 2],
      ['potato_seeds', 1],
    ]);
    expect(() => act('harvest', farm)).toThrow('immature');
    advance(18000);
    act('harvest', farm);
    expect(() => act('open', farm)).toThrow('ready');
    advance(36000);
    act('open', farm);
    expect(() => act('cook', farm, 'bob')).toThrow('learned');
    act('cook', farm);
    act('cook', farm);
    act('lunch/accept');
    act('lunch/dispatch', farm);
    act('lunch/receipt');
    act('lunch/serve');
    expect(balances.get('alice')).toBe(10n);
    expect(state().farm.ledger.jobs.map((j) => j.phase)).toEqual(['offered']);
    expect(state().farm.history).toHaveLength(0);
  });

  it('binds every cart key field and settles a persisted lot once', () => {
    const { act, state } = world();
    act('accept');
    const snapshot = state();
    const key = orders.innLot(snapshot.fish)!;
    for (const field of Object.keys(key)) {
      expect(() =>
        orders.transferInnLot(snapshot, { ...key, [field]: 'invalid' }, 'dispatch', 'alice', 1, () => true),
      ).toThrow('Stale');
    }
    const at = orders.innAttendance(registry, landing);
    orders.transferInnLot(snapshot, key, 'dispatch', 'alice', 1, at);
    expect(() => orders.transferInnLot(snapshot, key, 'dispatch', 'alice', 1, at)).toThrow('stage');
    const resumed = JSON.parse(JSON.stringify(snapshot));
    const receive = () =>
      orders.transferInnLot(resumed, key, 'receipt', 'alice', 2, orders.innAttendance(registry, kitchen));
    expect(receive()?.wage).toBe(30);
    expect(receive).toThrow('Stale');
    expect(resumed.fish.accounts[0].bronze).toBe(470);
  });
  it('stops offering when the inn cannot fund another full wage', () => {
    const { act, state, advance, balances } = world();
    for (let i = 0; i < 16; i++) {
      act('accept');
      act('dispatch', landing);
      act('receipt');
      act('stock', landing);
      advance(2400);
      act('serve');
    }
    expect(balances.get('alice')).toBe(480n);
    expect(state().fish.accounts[0]?.bronze).toBe(20);
    expect(state().fish.jobs).toHaveLength(0);
    expect(() => act('accept')).toThrow('open order');
    expect(orders.innBoard(state(), 'alice')).toContain('Insufficient funds');
  });

  it('routes evening supper service verbs through the inn reducer with physical reach and board projection', () => {
    const { act, state, balances, hunger } = world();
    const diningTable = site(65520, 21, 24);
    expect(() => act('service/open', landing)).toThrow('Visit the inn');
    act('service/open', kitchen);
    expect(() => act('service/open', kitchen)).toThrow('already opened');
    const seatId = state().service!.seats[0]!.seatId;

    expect(() => act(`service/seat/${seatId}`, landing)).toThrow('dining table');
    act(`service/seat/${seatId}`, diningTable, 'alice');
    expect(() => act(`service/seat/${seatId}`, diningTable, 'bob')).toThrow('not available');

    act(`service/serve/${seatId}`, kitchen, 'alice');
    act(`service/eat/${seatId}/60`, diningTable, 'alice');
    const before = state();
    expect(() => act(`service/pay/${seatId}`, diningTable, 'alice')).toThrow('insufficient_bronze');
    expect(state()).toEqual(before);
    expect(hunger.has('alice')).toBe(false);
    balances.set('alice', 100n);
    hunger.set('alice',9900);
    act(`service/pay/${seatId}`, diningTable, 'alice');
    const cost = BigInt(before.service!.seats[0]!.priceBronze);
    expect(balances.get('alice')).toBe(100n - cost);
    expect(hunger.get('alice')).toBe(10000);
    expect(() => act(`service/pay/${seatId}`, diningTable, 'alice')).toThrow();
    expect(balances.get('alice')).toBe(100n - cost);
    expect(orders.innBoard(state(), 'bob')).not.toContain('alice');
    expect(orders.innBoard(state(), 'alice')).toContain('Willow Lantern supper');

    act(`service/leave/${seatId}`, diningTable, 'alice');
    act(`service/clean/${seatId}`, diningTable, 'bob');
    expect(balances.get('bob')).toBe(2n);
    expect(state().service!.seats[0]!.phase).toBe('cleared');
  });
});
