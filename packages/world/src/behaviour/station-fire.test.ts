import { bootstrapContentRegistry, runtimeMaxStack, type ItemStack } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import type { WorldPlaceableRow, WorldReducerContext } from '../index.js';
import { settleProcessorPlaceableBehaviour, stationFireState, type ProcessorBehaviourDependencies } from './processors.js';

const registry = bootstrapContentRegistry();
const MINUTE = 1_200n, DAY = 24n * 60n * MINUTE;
const player = (name: string) => ({ toHexString: () => name }) as unknown as WorldPlaceableRow['placedBy'];
const alice = player('alice'), bob = player('bob');
type FireRow = Parameters<WorldReducerContext['db']['station_fire']['insert']>[0];

/** One station with its rows, settled through the real server adapter. */
class Station {
  row: WorldPlaceableRow;
  fire: FireRow | null = null;
  slots: (ItemStack | null)[] = [null, null, null];
  fireWrites = 0; placeableWrites = 0;
  experience = new Map<string, bigint>();
  constructor(kind: string, fields: Partial<WorldPlaceableRow> = {}) {
    this.row = { id: 7n, kind, definitionId: `object:${kind}`, tileX: 1, tileY: 2, chunkX: 0, chunkY: 0, spaceId: 0,
      placedBy: alice, facing: 'down', open: false, lit: true, stateJson: '{}', smeltStartTick: undefined, carriedBy: undefined,
      barrelSealedTick: undefined, barrelSealedBy: undefined, cookStartTick: undefined, cookStartedBy: undefined,
      cookInputKind: undefined, processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined, ...fields };
  }
  settle(now: bigint): void {
    const ctx = { db: {
      world_clock: { id: { find: () => ({ authorityTick: now }) } },
      world_placeable: { id: { find: () => this.row, update: (next: WorldPlaceableRow) => { this.placeableWrites += 1; this.row = next; } } },
      station_fire: {
        insert: (next: FireRow) => { if (this.fire !== null) throw new Error('duplicate row'); this.fireWrites += 1; this.fire = next; },
        placeableId: { find: () => this.fire, update: (next: FireRow) => { this.fireWrites += 1; this.fire = next; } },
      },
    } } as unknown as WorldReducerContext;
    settleProcessorPlaceableBehaviour(ctx, this.row, {
      contentRegistry: () => registry,
      loadPlaceableCells: () => this.slots.flatMap((stack, index) => stack === null ? [] : [{
        index, itemKind: stack.itemKind, quantity: stack.quantity, durability: 0, lit: true }]),
      writePlaceableCell: (_ctx, _id, index, stack) => { this.slots[index] = stack; },
      storedStack: (_ctx, itemKind, quantity) => ({ itemKind, quantity }),
      sameStoredStack: (left, right) => left?.itemKind === right?.itemKind && left?.quantity === right?.quantity,
      storedDurability: () => 0, storedLit: () => true,
      maxStackForItem: (_ctx, itemKind) => runtimeMaxStack(registry, itemKind),
      grantSkillExperience: (_ctx, who, _track, amount) => {
        this.experience.set(who.toHexString(), (this.experience.get(who.toHexString()) ?? 0n) + amount);
      },
      recordPlayerStatistic: () => undefined, homesteadUpgradeRank: () => 0,
    } satisfies ProcessorBehaviourDependencies);
  }
  /** A player's move: the window settles first, writes the slot, then settles again. */
  move(who: WorldPlaceableRow['placedBy'], slot: number, stack: ItemStack | null, now: bigint): void {
    this.settle(now);
    const newFood = slot === 0 && this.slots[0]?.itemKind !== stack?.itemKind;
    this.slots[slot] = stack;
    if (newFood) this.row = { ...this.row, cookStartTick: undefined, cookStartedBy: stack === null ? undefined : who, cookInputKind: undefined };
    this.settle(now);
  }
}
const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });

describe('station fires on the server', () => {
  it('goes on while everybody is offline and stores nothing in between', () => {
    const furnace = new Station('furnace');
    furnace.move(alice, 0, stack('iron_ore', 9), MINUTE);
    furnace.move(alice, 1, stack('coal', 3), MINUTE);
    expect(furnace.fire).toMatchObject({ status: 'working', burningKind: 'coal', burnTicksLeft: 12_000 });
    expect(furnace.slots[1]).toEqual(stack('coal', 2));
    const writes = [furnace.fireWrites, furnace.placeableWrites];
    // The heartbeat of an open window settles every few seconds.
    for (let now = MINUTE; now < 5n * MINUTE; now += 100n) furnace.settle(now);
    expect([furnace.fireWrites, furnace.placeableWrites]).toEqual(writes);
    furnace.settle(DAY);
    expect(furnace.slots).toEqual([stack('iron_ore', 3), null, stack('iron_bar', 6)]);
    expect(furnace.fire).toMatchObject({ status: 'no_fuel', burningKind: undefined, burnTicksLeft: 0 });
    expect(furnace.row.smeltStartTick).toBeUndefined();
  });

  it('lets two players share a campfire: one brings the fish, the other the wood', () => {
    const fire = new Station('campfire');
    fire.settle(0n);
    expect(fire.fire).toMatchObject({ status: 'embers', burningKind: 'wood', burnTicksLeft: 6_000 });
    fire.move(alice, 0, stack('raw_fish', 10), 10n);
    fire.settle(DAY);
    expect(fire.fire).toMatchObject({ status: 'no_fuel', workKind: 'raw_fish', workTicks: 400 });
    // The food still belongs to the cook while it waits for fuel.
    expect(fire.row.cookStartedBy).toBe(alice);
    fire.move(bob, 2, stack('wood', 1), DAY);
    fire.settle(2n * DAY);
    expect(fire.slots).toEqual([null, stack('cooked_fish', 10), null]);
    expect([...fire.experience]).toEqual([['alice', 50n]]);
    expect(fire.row.cookStartedBy).toBeUndefined();
    expect(fire.fire).toMatchObject({ status: 'embers', burnTicksLeft: 12_000 - 8_000 });
  });

  it('finishes the meal on a campfire that stood before fuel times', () => {
    const fire = new Station('campfire', { cookStartTick: 100n, cookStartedBy: alice, cookInputKind: 'raw_fish' });
    fire.slots = [stack('raw_fish', 32), null, null];
    fire.settle(100n + 800n);
    expect(fire.slots[1]).toEqual(stack('cooked_fish', 1));
    fire.settle(DAY);
    expect(fire.slots).toEqual([null, stack('cooked_fish', 32), null]);
    expect(fire.experience.get('alice')).toBe(160n);
  });

  it('leaves stations that burn nothing without a fire row', () => {
    const press = new Station('fruit_press');
    press.slots = [stack('apple', 2), null, null];
    press.settle(1n); press.settle(DAY);
    expect(press.slots[1]).toEqual(stack('must', 2));
    expect(press.fire).toBeNull();
    expect(stationFireState(null)).toBeNull();
  });
});
