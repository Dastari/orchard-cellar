import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeMaxStack } from './content/runtime.js';
import { runtimeObjectProcessor, runtimeProcessorCompletionRewards } from './content/processor-authority.js';
import { processTopologyForObject, stationFireRules } from './behaviour/handlers/processors.js';
import { frameRestrictions } from './content/frame-runtime.js';
import { itemContainerContentResolver, quickMoveItemStack, slotAcceptsItem, type ItemStack } from './item-containers.js';
import { FURNACE_SMELT_TICKS, smeltingOutputFor } from './smelting.js';
import { newStationFire, settleStationFire, stationFireView, type StationFireState } from './station-fire.js';

const registry = bootstrapContentRegistry(), MINUTE = 1_200;
const runtime = runtimeObjectProcessor(registry, { kind: 'crucible', definitionId: 'object:crucible' })!;
const rules = stationFireRules(runtime.definitions, runtime.adapter, {
  topology: processTopologyForObject(runtime.object)!, catchUpCap: runtime.processor.catchUpCap, maxStackForItem: item => runtimeMaxStack(registry, item) })!;
const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });
/** Places: 0 copper, 1 fuel, 2 bronze, 3 tin. */
const pot = (copper: number, coal: number, tin: number): (ItemStack | null)[] => [copper ? stack('copper_bar', copper) : null, coal ? stack('coal', coal) : null, null, tin ? stack('tin_bar', tin) : null];
const settle = (slots: readonly (ItemStack | null)[], fire: StationFireState | null, now: number) => settleStationFire(rules, { slots, fire, startTick: undefined, lit: true }, BigInt(now));

describe('the crucible', () => {
  it('pours three copper bars and one tin bar into four bronze bars in a minute', () => {
    const lit = settle(pot(7, 1, 5), newStationFire('furnace', 0n), 0);
    expect(settle(lit.slots, lit.fire, MINUTE - 1).slots[2]).toBeNull();
    const first = settle(lit.slots, lit.fire, MINUTE);
    expect(first.slots).toEqual([stack('copper_bar', 4), null, stack('bronze_bar', 4), stack('tin_bar', 4)]);
    const later = settle(first.slots, first.fire, 10 * MINUTE);
    expect(later.slots).toEqual([stack('copper_bar', 1), null, stack('bronze_bar', 8), stack('tin_bar', 3)]);
    expect(later.fire!.working).toBe(false);
  });

  it('does not burn its coal while a metal is missing', () => {
    for (const slots of [pot(9, 3, 0), pot(2, 3, 5), pot(0, 3, 5)]) {
      const settled = settle(slots, newStationFire('furnace', 0n), MINUTE);
      expect(settled.slots).toEqual(slots);
      expect(stationFireView(rules, 1n, { ...settled, lit: true }, 5n * 1_200n).status).toBe('needs_input');
    }
  });

  it('tells the window about both metals', () => {
    const lit = settle(pot(6, 1, 2), newStationFire('furnace', 0n), 0);
    const view = stationFireView(rules, 1n, { ...lit, lit: true }, BigInt(MINUTE / 2));
    expect(view).toMatchObject({ status: 'working', recipe: { inputKind: 'copper_bar', inputCount: 3, outputCount: 4, more: [{ itemKind: 'tin_bar', count: 1, slot: 3, held: { quantity: 2 } }] }, work: { unitsPossible: 2 } });
  });

  it('teaches the Journeyman for every pour', () => {
    expect(runtimeProcessorCompletionRewards(registry, runtime, runtime.definitions[0]!, 3)?.experience).toEqual({ skill: 'explorer', amount: 18n });
  });

  it('is never worth more to a shop than the metal in it', () => {
    const sell = (item: string) => registry.items.get(item)!.economy.sell ?? 0;
    for (const { input, moreInputs = [], outputs } of runtime.definitions) {
      const worth = [input, ...moreInputs].reduce((sum, { item, count }) => sum + sell(item) * count, 0);
      expect(outputs.reduce((sum, { item, count }) => sum + sell(item) * count, 0)).toBeLessThanOrEqual(worth);
    }
  });
});

it('leaves the furnace with its own times and its own ores', () => {
  expect(FURNACE_SMELT_TICKS).toBe(6_000n);
  expect(smeltingOutputFor('copper_bar')).toBeNull();
});

it('lets each metal, the coal and nothing else into their own places', () => {
  const definition = registry.objects.get('object:crucible')!, content = itemContainerContentResolver(registry);
  const pot = { id: 'pot', capacity: 4, slots: [null, null, null, null], restrictions: frameRestrictions(registry.frames.get('frame:crucible')!, registry, definition.components.container!.slotCount) };
  const places = (kind: string) => [0, 1, 2, 3].filter(slot => slotAcceptsItem(pot, slot, kind, content));
  expect(Object.fromEntries(['copper_bar', 'tin_bar', 'coal', 'bronze_bar', 'copper_ore', 'iron_bar'].map(kind => [kind, places(kind)]))).toEqual({
    copper_bar: [0], tin_bar: [3], coal: [1], bronze_bar: [], copper_ore: [], iron_bar: [] });
  const bag = { id: 'bag', capacity: 1, slots: [stack('tin_bar', 9)] };
  expect(quickMoveItemStack({ bag, pot }, { fromContainer: 'bag', fromIndex: 0, toContainers: ['pot'] }, content))
    .toMatchObject({ ok: true, containers: { bag: { slots: [null] }, pot: { slots: [null, null, null, { itemKind: 'tin_bar', quantity: 9 }] } } });
});
