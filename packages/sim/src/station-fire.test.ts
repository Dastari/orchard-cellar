import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeMaxStack } from './content/runtime.js';
import { runtimeObjectProcessor } from './content/processor-authority.js';
import { processTopologyForObject, stationFireRules } from './behaviour/handlers/processors.js';
import { burntCampfireRefund } from './homestead-build.js';
import type { ItemStack } from './item-containers.js';
import {
  FUEL_BURN_TICKS, campfireReserveUntouched, fuelBurnTicks, newStationFire, settleStationFire, stationFireView,
  type StationFireInput, type StationFireRules, type StationFireState,
} from './station-fire.js';

const registry = bootstrapContentRegistry();
const MINUTE = 1_200;
const DAY = 24 * 60 * MINUTE;

function rulesFor(kind: string): StationFireRules {
  const runtime = runtimeObjectProcessor(registry, { kind, definitionId: `object:${kind}` })!;
  return stationFireRules(runtime.definitions, runtime.adapter, {
    topology: processTopologyForObject(runtime.object)!, catchUpCap: runtime.processor.catchUpCap,
    maxStackForItem: (item) => runtimeMaxStack(registry, item),
  })!;
}
const furnace = rulesFor('furnace'), campfire = rulesFor('campfire');
const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });

/** A station as the server keeps it, settled on every touch. */
class Station {
  slots: (ItemStack | null)[] = [null, null, null];
  fire: StationFireState | null;
  startTick: bigint | undefined;
  lit = true;
  writes = 0;
  constructor(readonly rules: StationFireRules, fire: StationFireState | null = newStationFire(rules.kind, 0n, false)) { this.fire = fire; }
  get state(): StationFireInput { return { slots: this.slots, fire: this.fire, startTick: this.startTick, lit: this.lit }; }
  settle(now: number) {
    const settled = settleStationFire(this.rules, this.state, BigInt(now));
    if (settled.fire !== this.fire) this.writes += 1;
    this.slots = [...settled.slots]; this.fire = settled.fire; this.startTick = settled.startTick;
    return settled;
  }
  put(slot: 'inputSlot' | 'fuelSlot', item: ItemStack | null, now: number) {
    this.settle(now); this.slots[this.rules[slot]] = item; return this.settle(now);
  }
  view(now: number) { return stationFireView(this.rules, 7n, this.state, BigInt(now)); }
  get made(): number { return this.slots[this.rules.outputSlots[0]!]?.quantity ?? 0; }
}

describe('burn times', () => {
  it.each([
    ['plank', 2.5, 0.5, 3], ['wood', 5, 1, 7], ['coal', 10, 2, 15],
  ] as const)('%s burns %d minutes: %d iron bars or %d fish', (fuel, minutes, bars, fish) => {
    expect(FUEL_BURN_TICKS[fuel]).toBe(minutes * MINUTE);
    const smelter = new Station(furnace);
    smelter.put('inputSlot', stack('iron_ore', 9), 0);
    smelter.put('fuelSlot', stack(fuel, 1), 0);
    smelter.settle(DAY);
    expect(smelter.made).toBe(Math.floor(bars));
    // Half a bar is kept: another piece of the same fuel finishes it.
    expect(smelter.view(DAY).work.doneTicks).toBe((bars % 1) * 5 * MINUTE);
    const cook = new Station(campfire);
    cook.put('inputSlot', stack('raw_fish', 32), 0);
    cook.put('fuelSlot', stack(fuel, 1), 0);
    cook.settle(DAY);
    expect(cook.made).toBe(fish);
    expect(cook.view(DAY)).toMatchObject({ status: 'no_fuel', burning: null, fuel: null });
  });

  it('two planks make one bar', () => {
    const station = new Station(furnace);
    station.put('inputSlot', stack('iron_ore', 1), 0);
    station.put('fuelSlot', stack('plank', 1), 0);
    expect(station.settle(DAY)).toMatchObject({ completed: 0, status: 'no_fuel' });
    station.put('fuelSlot', stack('plank', 1), DAY);
    expect(station.view(DAY).work).toMatchObject({ startTick: BigInt(DAY - 3_000), endTick: BigInt(DAY + 3_000) });
    station.settle(DAY + 2_999);
    expect(station.made).toBe(0);
    station.settle(DAY + 3_000);
    expect(station.made).toBe(1);
  });

  it('has a burn time for every fuel a recipe accepts', () => {
    for (const process of registry.processes.values()) for (const fuel of process.fuelPolicy?.acceptedItems ?? []) {
      expect(FUEL_BURN_TICKS, fuel).toHaveProperty(fuel.slice(5));
    }
    expect(fuelBurnTicks('toString')).toBe(FUEL_BURN_TICKS.plank);
  });
});

describe('a fire over time', () => {
  it('burns a chain of pieces across a long absence, in one settlement', () => {
    const station = new Station(furnace);
    station.put('inputSlot', stack('iron_ore', 40), 0);
    station.put('fuelSlot', stack('plank', 21), 0);
    const settled = station.settle(30 * DAY);
    expect(settled).toMatchObject({ completed: 10, status: 'no_fuel', startTick: undefined });
    expect(station.slots).toEqual([stack('iron_ore', 30), null, stack('iron_bar', 10)]);
    expect(station.view(30 * DAY).work.doneTicks).toBe(3_000);
  });

  it('gives the same result however often somebody looks', () => {
    const once = new Station(furnace), often = new Station(furnace);
    for (const station of [once, often]) {
      station.put('inputSlot', stack('iron_ore', 7), 0);
      station.put('fuelSlot', stack('plank', 9), 0);
    }
    for (let now = 0; now < 40 * MINUTE; now += 137) often.settle(now);
    once.settle(40 * MINUTE); often.settle(40 * MINUTE);
    expect(often.slots).toEqual(once.slots);
    expect(often.view(40 * MINUTE)).toEqual(once.view(40 * MINUTE));
  });

  it('stores nothing while the same piece makes the same thing', () => {
    const station = new Station(furnace);
    station.put('inputSlot', stack('iron_ore', 3), 0);
    station.put('fuelSlot', stack('coal', 1), 0);
    const writes = station.writes;
    for (let now = 0; now < 5 * MINUTE; now += 20) station.settle(now);
    expect(station.writes).toBe(writes);
  });

  it('keeps the remainder as embers while there is nothing to make', () => {
    const station = new Station(furnace);
    station.put('fuelSlot', stack('coal', 2), 0);
    // Nothing to make: nothing starts to burn.
    expect(station.view(DAY)).toMatchObject({ status: 'needs_input', burning: null, fuel: stack('coal', 2) });
    station.put('inputSlot', stack('iron_ore', 1), DAY);
    expect(station.view(DAY + 4 * MINUTE)).toMatchObject({ status: 'working', fuel: stack('coal', 1),
      burning: { itemKind: 'coal', totalTicks: 10 * MINUTE, leftTicks: 6 * MINUTE, endTick: BigInt(DAY + 10 * MINUTE) },
      fuelForUnits: 4 });
    station.settle(2 * DAY);
    const embers = { status: 'embers', recipe: null, fuel: stack('coal', 1),
      burning: { itemKind: 'coal', leftTicks: 5 * MINUTE, endTick: null }, fuelForUnits: 3 };
    expect(station.view(2 * DAY)).toMatchObject(embers);
    expect(station.view(9 * DAY)).toMatchObject(embers);
    station.put('inputSlot', stack('iron_ore', 1), 9 * DAY);
    expect(station.view(9 * DAY).burning).toMatchObject({ leftTicks: 5 * MINUTE, endTick: BigInt(9 * DAY + 5 * MINUTE) });
  });

  it('gives back unburnt pieces and keeps the burning one', () => {
    const station = new Station(furnace);
    station.put('inputSlot', stack('iron_ore', 3), 0);
    station.put('fuelSlot', stack('wood', 5), 0);
    expect(station.slots[1]).toEqual(stack('wood', 4));
    station.put('fuelSlot', null, MINUTE);
    expect(station.view(MINUTE)).toMatchObject({ status: 'working', fuel: null, burning: { leftTicks: 4 * MINUTE } });
    // A different fuel can wait behind it.
    station.put('fuelSlot', stack('coal', 1), MINUTE);
    station.settle(5 * MINUTE + 1);
    expect(station.view(5 * MINUTE + 1)).toMatchObject({ burning: { itemKind: 'coal' }, fuel: null });
    expect(station.made).toBe(1);
  });

  it('stops for a full output, keeps the fuel and goes on after collecting', () => {
    const station = new Station(furnace);
    station.slots = [stack('iron_ore', 5), stack('coal', 5), stack('iron_bar', 98)];
    station.settle(0);
    station.settle(DAY);
    expect(station.view(DAY)).toMatchObject({ status: 'output_full', output: stack('iron_bar', 99),
      burning: { itemKind: 'coal', leftTicks: 5 * MINUTE, endTick: null }, work: { doneTicks: 0, stopTick: null } });
    // A full bag takes only part of the bars; that is enough room for more work.
    station.settle(2 * DAY); station.slots[2] = stack('iron_bar', 97); station.settle(2 * DAY);
    expect(station.view(2 * DAY)).toMatchObject({ status: 'working', work: { unitsPossible: 2 } });
    station.settle(3 * DAY);
    expect(station.view(3 * DAY)).toMatchObject({ status: 'output_full', input: stack('iron_ore', 2) });
  });

  it('forgets work on a bar when its ore is taken out, and starts a new ore from nothing', () => {
    const station = new Station(furnace);
    station.put('inputSlot', stack('iron_ore', 1), 0);
    station.put('fuelSlot', stack('coal', 1), 0);
    station.put('inputSlot', stack('copper_ore', 1), 4 * MINUTE);
    expect(station.view(4 * MINUTE)).toMatchObject({ recipe: { outputKind: 'copper_bar' }, work: { doneTicks: 0 },
      burning: { leftTicks: 6 * MINUTE } });
    // Taking the ore out does not bring back what has burnt.
    station.put('inputSlot', null, 9 * MINUTE);
    expect(station.view(DAY)).toMatchObject({ status: 'embers', burning: { leftTicks: MINUTE } });
  });

  it('keeps the fuel burnt whichever ingredient is taken out', () => {
    const rules = rulesFor('crucible'), slots = [rules.inputSlot, ...rules.moreInputSlots!];
    for (const taken of slots) {
      const station = new Station(rules);
      station.slots = Array.from({ length: 8 }, () => null);
      station.put('fuelSlot', stack('coal', 1), 0);
      slots.forEach((slot, i) => { station.slots[slot] = stack(['copper_bar', 'tin_bar'][i]!, 9); });
      expect(station.settle(0).status).toBe('working');
      const lit = station.fire!.burnTicksLeft;
      station.settle(1_100);
      station.slots[taken] = null;
      expect(station.settle(1_100).fire).toMatchObject({ burnTicksLeft: lit - 1_100, workTicks: 0, working: false });
    }
  });
  it('keeps elapsed time beyond the catch-up cap for the next settlement', () => {
    const station = new Station(campfire);
    station.slots = [stack('raw_fish', 32), null, stack('coal', 9)];
    const capped = new Station({ ...campfire, catchUpCap: 4 });
    capped.slots = [...station.slots];
    station.settle(0); capped.settle(0);
    station.settle(DAY);
    for (let i = 0; i < 9; i += 1) capped.settle(DAY);
    expect(capped.slots).toEqual(station.slots);
    expect(capped.view(DAY)).toMatchObject({ burning: station.view(DAY).burning, status: 'embers' });
  });

  it('keeps meal and fuel when a campfire is put out', () => {
    const station = new Station(campfire);
    station.slots = [stack('raw_fish', 5), null, stack('wood', 1)];
    station.settle(0);
    station.lit = false; station.settle(1_000);
    expect(station.made).toBe(1);
    expect(station.view(DAY)).toMatchObject({ status: 'unlit', work: { doneTicks: 200, startTick: null },
      burning: { leftTicks: 5_000, endTick: null } });
    station.lit = true; station.settle(DAY);
    expect(station.view(DAY + 600).work.doneTicks).toBe(0);
    station.settle(DAY + 600);
    expect(station.made).toBe(2);
  });
});

describe('stations from before fuel times', () => {
  it('lets an old campfire finish the meal that is on it', () => {
    const station = new Station(campfire, null);
    station.slots = [stack('raw_fish', 20), null, null]; station.startTick = 100n;
    station.settle(100 + 3 * 800);
    expect(station.made).toBe(3);
    station.settle(DAY);
    expect(station.slots).toEqual([null, stack('cooked_fish', 20), null]);
  });

  it('gives an empty old campfire one piece of wood, once', () => {
    const station = new Station(campfire, null);
    station.settle(50);
    expect(station.view(50)).toMatchObject({ status: 'embers', burning: { itemKind: 'wood', leftTicks: 5 * MINUTE } });
    station.put('inputSlot', stack('raw_fish', 32), 60);
    station.settle(DAY);
    expect(station.made).toBe(7);
    station.settle(2 * DAY);
    expect(station.view(2 * DAY).status).toBe('no_fuel');
  });

  it('lets an old furnace finish its bar with one piece, then uses the new times', () => {
    const station = new Station(furnace, null);
    station.slots = [stack('iron_ore', 5), stack('plank', 5), null]; station.startTick = 10n;
    station.settle(DAY);
    expect(station.slots).toEqual([stack('iron_ore', 2), null, stack('iron_bar', 3)]);
    const cold = new Station(furnace, null);
    expect(cold.settle(5)).toMatchObject({ status: 'needs_input', fire: { burningKind: null } });
  });
});

describe('the wood a campfire is built from', () => {
  const refund = (...stacks: ItemStack[]) => burntCampfireRefund(registry, stacks);
  it('cooks the first meal on a new campfire', () => {
    const station = new Station(campfire, newStationFire('campfire', 0n));
    expect(campfireReserveUntouched(station.fire)).toBe(true);
    station.put('inputSlot', stack('raw_fish', 7), 0);
    station.settle(1);
    expect(station.settle(DAY)).toMatchObject({ completed: 7 });
    expect(campfireReserveUntouched(station.fire)).toBe(false);
  });

  it('is not given back once it has burnt', () => {
    expect(refund(stack('stick', 3), stack('wood', 3))).toEqual([stack('stick', 3), stack('wood', 2)]);
    const cookingFire = refund(stack('stone', 8), stack('campfire', 1));
    expect(cookingFire).not.toContainEqual(expect.objectContaining({ itemKind: 'campfire' }));
    expect(cookingFire).toContainEqual(expect.objectContaining({ itemKind: 'wood', quantity: 2 }));
    // The campfire itself, taken back within the undo time.
    expect(refund(stack('campfire', 1))).toContainEqual(expect.objectContaining({ itemKind: 'wood', quantity: 2 }));
  });
});
