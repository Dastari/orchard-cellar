import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, buildContentRegistry } from '@orchard/sim';
import type { PlaceableContainerCell, PlayerContainerCell } from '@orchard/world-bindings/types';
import { FilledContainerCells } from '../net/filled-container-cells.js';
import { KeyedStore } from '../net/keyed-store.js';
import { PlayerContainerCells } from '../net/player-container-cells.js';
import { TradeBenchFactsMemo, type TradeBenchSource } from './trade-bench-facts.js';
import { placeableOpensCrafting, WorkbenchCraftingWindow } from './workbench-crafting-window.js';

const registry = buildContentRegistry(bootstrapContentRows()).registry, anvil = { id: 4n, kind: 'anvil', definitionId: 'object:anvil' };
const cell = (container: string, index: number, itemKind: string, quantity: number) => ({ id: `${container}:${index}`, container, index, itemKind, quantity, durability: 0 }) as unknown as PlayerContainerCell;

describe('the anvil opens the trade bench', () => {
  it('by its authored frame, and never the crafting grid', () => {
    expect(placeableOpensCrafting(registry, anvil, 'bench')).toBe(true);
    expect(placeableOpensCrafting(registry, anvil)).toBe(false);
    expect(placeableOpensCrafting(registry, { kind: 'workbench', definitionId: 'object:workbench' }, 'bench')).toBe(false);
  });
  it('opens once for a session and closes the session with the window', () => {
    const bench = new WorkbenchCraftingWindow('bench'), close = vi.fn(() => Promise.resolve());
    expect(bench.step(registry, anvil, null, close)).toBe(true);
    expect(bench.step(registry, anvil, 'bench', close)).toBe(false);
    expect(bench.step(registry, anvil, null, close)).toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });
  it('gets keys, pointer and wheel: each goes to the windows on a list', () => {
    const main = readFileSync(new URL('../overworld-main.ts', import.meta.url), 'utf8');
    for (const call of ['retainedUi.key(event', "retainedPointers.dispatch('move', event", "retainedPointers.dispatch('down', event", 'retainedUi.wheel(retainedWheel']) {
      expect(main).toContain(`${call}, 'trade-bench')`);
    }
  });
});

describe('what the player brings to the bench', () => {
  const source = (): TradeBenchSource & { cells: PlayerContainerCells } => {
    const cells = new PlayerContainerCells();
    cells.set(cell('backpack', 2, 'iron_bar', 3)); cells.set(cell('hotbar', 0, 'leather', 1));
    return { registry, placeable: anvil, cells, backpackSlots: 8, record: ['press', 'made:dirk'], knownRecipes: new KeyedStore<string, { recipeId: string }>(), ranks: {} };
  };
  it('names the station by its tag, and carries both containers and first pieces', () => {
    const facts = new TradeBenchFactsMemo().read(source())!;
    expect(facts).toMatchObject({ station: 'anvil', title: registry.objects.get('object:anvil')!.displayName });
    expect(facts.carried.backpack.slots[2]).toEqual({ itemKind: 'iron_bar', quantity: 3 });
    expect(facts.carried.hotbar.slots[0]).toEqual({ itemKind: 'leather', quantity: 1 });
    expect([...facts.made]).toEqual(['dirk']);
  });
  it('opens the work of the anvil from the hearth and the trough, and knows the piece that lies on it', () => {
    const row = { recipeId: 'dirk', pumps: 1, brightTick: undefined, heats: 0, draw: 1, flatten: 0, bend: 0, punch: 0, freeTick: 9n, fuelHeats: 3 } as unknown as NonNullable<TradeBenchSource['hotWork']>;
    const facts = new TradeBenchFactsMemo().read({ ...source(), placeable: { kind: 'forge_hearth', definitionId: 'object:forge_hearth' }, near: new Set(['forge_hearth']), hotWork: row })!;
    expect(facts).toMatchObject({ station: 'anvil', title: 'Forge Hearth', hearth: true, trough: false });
    expect(facts.hot).toEqual({ fuelHeats: 3, piece: { recipeId: 'dirk', pumps: 1, brightTick: null, heats: 0, freeTick: 9n, done: { draw: 1, flatten: 0, bend: 0, punch: 0 } } });
  });
  it('brings what lies in the pouches within reach, and only that', () => {
    const from = source(), filled = new FilledContainerCells(), inside = (number: bigint, index: number, quantity: number) => ({ id: `${number}:${index}`, placeableId: number, index, itemKind: 'arrow', quantity, durability: 0 }) as unknown as PlaceableContainerCell;
    const pouch = (container: string, index: number, contents: bigint) => from.cells.set({ ...cell(container, index, 'quiver_basket', 1), contents });
    pouch('equipment', 11, 7n); pouch('backpack', 4, 8n); pouch('backpack', 20, 9n);
    for (const number of [7n, 8n, 9n]) filled.set(inside(number, 1, Number(number)));
    const memo = new TradeBenchFactsMemo(), facts = memo.read({ ...from, filled })!;
    expect(facts.carried.pouches!.map(({ id, slots }) => [id, slots])).toEqual([
      ['pouch:equipment:11', [null, { itemKind: 'arrow', quantity: 7 }, null, null]], ['pouch:backpack:4', [null, { itemKind: 'arrow', quantity: 8 }, null, null]]]);
    filled.set(inside(8n, 0, 1));
    expect(memo.read({ ...from, filled })).not.toBe(facts);
  });
  it('is the same object until something changes', () => {
    const memo = new TradeBenchFactsMemo(), from = source(), first = memo.read(from);
    expect(memo.read({ ...from, ranks: {} })).toBe(first);
    from.cells.set(cell('backpack', 3, 'coal', 1));
    expect(memo.read(from)).not.toBe(first);
    expect(memo.read(null)).toBeNull();
  });
});
