import { bootstrapContentRegistry, fireRates, runtimeMaxStack, type ItemStack } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import type { WorldPlaceableRow, WorldReducerContext } from '../index.js';
import { settleProcessorPlaceableBehaviour, stationFireState, stationFireStopTickBehaviour, type ProcessorBehaviourDependencies } from './processors.js';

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
  skills = { bellows: 0, stoker: 0, pour: 0 };
  constructor(kind: string, fields: Partial<WorldPlaceableRow> = {}) {
    this.row = { id: 7n, kind, definitionId: `object:${kind}`, tileX: 1, tileY: 2, chunkX: 0, chunkY: 0, spaceId: 0,
      placedBy: alice, facing: 'down', open: false, lit: true, stateJson: '{}', smeltStartTick: undefined, carriedBy: undefined,
      barrelSealedTick: undefined, barrelSealedBy: undefined, cookStartTick: undefined, cookStartedBy: undefined,
      cookInputKind: undefined, processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined, ...fields };
  }
  settle(now: bigint): void { settleProcessorPlaceableBehaviour(this.context(now), this.row, this.dependencies); }
  /** When the world has to look at this station again, with nobody at its window. */
  stopTick(now: bigint): bigint | null { return stationFireStopTickBehaviour(this.context(now), this.row, now, this.dependencies); }
  private context(now: bigint): WorldReducerContext {
    return { db: {
      chance_key: { id: { find: () => null } }, world_clock: { id: { find: () => ({ authorityTick: now }) } },
      world_placeable: { id: { find: () => this.row, update: (next: WorldPlaceableRow) => { this.placeableWrites += 1; this.row = next; } } },
      station_fire: {
        insert: (next: FireRow) => { if (this.fire !== null) throw new Error('duplicate row'); this.fireWrites += 1; this.fire = next; },
        placeableId: { find: () => this.fire, update: (next: FireRow) => { this.fireWrites += 1; this.fire = next; } },
      },
    } } as unknown as WorldReducerContext;
  }
  private readonly dependencies: ProcessorBehaviourDependencies = {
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
    stationFireRates: (_ctx, kind, owner) => { expect(owner).toBe(alice); return fireRates(kind, this.skills); },
    industrySkills: () => this.skills,
  };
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

  it('knows when a furnace with nobody at its window goes dark', () => {
    const furnace = new Station('furnace');
    expect(furnace.stopTick(MINUTE)).toBeNull();
    furnace.move(alice, 0, stack('iron_ore', 9), MINUTE);
    expect(furnace.stopTick(MINUTE)).toBeNull();
    furnace.move(alice, 1, stack('coal', 1), MINUTE);
    const stop = furnace.stopTick(MINUTE)!;
    expect(stop).toBe(11n * MINUTE);
    furnace.settle(stop - 1n);
    expect(furnace.row.smeltStartTick).toBeDefined();
    expect(furnace.stopTick(stop - 1n)).toBe(stop);
    furnace.settle(stop);
    expect([furnace.row.smeltStartTick, furnace.stopTick(stop)]).toEqual([undefined, null]);
    expect(furnace.fire?.status).toBe('no_fuel');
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

describe('industry skills at a furnace', () => {
  it.each([[0, 0, 6_000, 12_000], [1, 1, 5_770, 12_480], [3, 5, 5_358, 14_400]])(
    'Bellows rank %i and Thrifty Stoker rank %i: a bar takes %i ticks and a piece of coal burns %i', (bellows, stoker, bar, coal) => {
      const furnace = new Station('furnace');
      furnace.skills = { bellows, stoker, pour: 0 };
      furnace.move(alice, 0, stack('iron_ore', 9), 1n);
      furnace.move(alice, 1, stack('coal', 1), 1n);
      expect(furnace.fire).toMatchObject({ burnTicksLeft: coal, speedPermille: 1000 + 40 * bellows, fuelPermille: 1000 + 40 * stoker });
      furnace.settle(BigInt(bar));
      expect(furnace.slots[2]).toBeNull();
      furnace.settle(1n + BigInt(bar));
      expect(furnace.slots[2]).toEqual(stack('iron_bar', 1));
      furnace.settle(DAY);
      expect(furnace.slots[2]).toEqual(stack('iron_bar', Math.floor(coal / bar)));
      expect(furnace.experience.get('alice')).toBe(20n * BigInt(Math.floor(coal / bar)));
    });

  it('goes back to the plain times when the skills are unlearned', () => {
    const furnace = new Station('furnace');
    furnace.skills = { bellows: 3, stoker: 5, pour: 3 };
    furnace.move(alice, 0, stack('iron_ore', 9), 1n);
    furnace.move(alice, 1, stack('coal', 3), 1n);
    furnace.skills = { bellows: 0, stoker: 0, pour: 0 };
    furnace.settle(1n);
    expect(furnace.fire).toMatchObject({ burnTicksLeft: 12_000, speedPermille: 1000, fuelPermille: 1000 });
    furnace.settle(DAY);
    expect([furnace.slots[0]?.quantity, furnace.slots[2]?.quantity]).toEqual([3, 6]);
  });

  it.each([[0, 0], [1, 0.03], [3, 0.09]])('Clean Pour rank %i: about %f of the bars cost no ore, bricks always cost clay', (pour, share) => {
    const used = (ore: string, out: string) => {
      let ores = 0, bars = 0;
      for (let id = 0; id < 40; id += 1) {
        const furnace = new Station('furnace', { id: BigInt(id) });
        furnace.skills = { bellows: 0, stoker: 0, pour };
        furnace.move(alice, 0, stack(ore, 60), 1n);
        furnace.move(alice, 1, stack('coal', 25), 1n);
        for (let bar = 1n; bar <= 50n; bar += 1n) furnace.settle(1n + bar * 6_000n);
        expect(furnace.slots[2]?.itemKind).toBe(out);
        bars += furnace.slots[2]!.quantity;
        ores += 60 - (furnace.slots[0]?.quantity ?? 0);
      }
      expect(bars).toBe(2_000);
      return 1 - ores / bars;
    };
    if (pour === 0) expect(used('iron_ore', 'iron_bar')).toBe(0);
    else expect(Math.abs(used('iron_ore', 'iron_bar') - share)).toBeLessThan(0.02);
    expect(used('clay', 'brick')).toBe(0);
  });
});
