import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { recipesShownByTrades } from '@orchard/sim/recipe-ways';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiElement } from '../kit/runtime/element.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import type { OverworldUiInventorySlot } from '../overworld-ui.js';
import { craftingRecipeBookEntries } from '../recipe-book.js';
import { cursor, fixture } from './overworld-menus.fixture.js';
import { carriedForBench, WorkbenchMemo, workbenchView, type WorkbenchFacts } from './workbench.js';

const registry = bootstrapContentRegistry();
const row = (container: OverworldUiInventorySlot['container'], index: number, itemKind: string, quantity: number, more: Partial<OverworldUiInventorySlot> = {}): OverworldUiInventorySlot => ({ container, index, itemKind, quantity, ...more });
const facts = (known: readonly string[], inventory: readonly OverworldUiInventorySlot[], changes: Partial<WorkbenchFacts> = {}): WorkbenchFacts => ({ registry, known, inventory, backpackCapacity: 20, made: new Set(), ranks: {},
  entries: craftingRecipeBookEntries(['workbench'], inventory, 20, known, registry), stationNeeded: station => `Requires ${station}`, skillNeeded: () => null, ...changes });
const line = (view: ReturnType<typeof workbenchView>, id: string) => view.recipes.find(recipe => recipe.id === id)!;

describe('the lines of the workbench', () => {
  it('counts what lies in the bag, in a pouch and in the nine places, as the world takes it', () => {
    const inventory = [row('backpack', 0, 'wood', 2), row('hotbar', 1, 'wood', 1), row('crafting', 4, 'wood', 3), row('backpack', 1, 'quiver_basket', 1, { contents: 7n }), row('backpack', 25, 'wood', 50)];
    const carried = carriedForBench({ registry, inventory, backpackCapacity: 20, filled: new Map([[7n, [{ index: 2, itemKind: 'arrow', quantity: 4 }]]]) as never });
    expect(carried.pouches!.map(({ id }) => id)).toEqual(['pouch:backpack:1', 'crafting']);
    expect(carried.pouches![0]!.slots[2]).toEqual({ itemKind: 'arrow', quantity: 4 });
    // Beyond the end of the bag nothing is in reach.
    const planks = line(workbenchView(facts(['planks'], inventory)), 'planks');
    expect(planks).toMatchObject({ status: 'ready', pieces: 6, ingredients: [{ itemKind: 'wood', need: 1, have: 6 }] });
    expect(line(workbenchView(facts(['planks'], [])), 'planks')).toMatchObject({ status: 'missing', pieces: 0 });
  });

  it('puts every piece in the group of its trade, or with the home or the tools', () => {
    const view = workbenchView(facts(['leather_cap', 'chest', 'workbench', 'sticks'], []));
    expect(line(view, 'leather_cap').group).toBe('leather'); expect(line(view, 'chest').group).toBe('woodwork');
    expect(line(view, 'workbench').group).toBe('home'); expect(line(view, 'sticks').group).toBe('rest');
    const groups = new Set(view.groups.map(({ id }) => id)); for (const { group } of view.recipes) expect(groups).toContain(group);
  });

  it('says of an unknown piece only what kind of thing it is, and where to look', () => {
    const made = new Set(['backpack']), known = recipesShownByTrades(registry, made).filter(id => id !== 'leather_cap');
    const unknown = workbenchView(facts(known, [], { made })).recipes.filter(recipe => recipe.unknown);
    expect(unknown.map(({ id }) => id)).toContain('leather_cap');
    for (const piece of unknown) {
      const real = registry.items.get(`item:${piece.output!.itemKind}`)!.displayName;
      expect(piece.label).toMatch(/^Unknown [a-z]+$/u); expect(JSON.stringify([piece.label, piece.unknown, piece.detail, piece.line])).not.toContain(real);
      expect(piece.ingredients).toBeUndefined(); expect(piece.pattern).toBeUndefined(); expect(piece.status).toBe('locked');
    }
    // Before the first piece of a trade nothing of it is told.
    expect(workbenchView(facts(['planks'], [])).recipes.filter(recipe => recipe.unknown)).toEqual([]);
  });

  it('works them out again only when something has changed', () => {
    const memo = new WorkbenchMemo(), read = vi.fn(() => facts(['planks'], [])), bag = {};
    const first = memo.read([bag, 1], read); expect(memo.read([bag, 1], read)).toBe(first); expect(read).toHaveBeenCalledOnce();
    expect(memo.read([bag, 2], read)).not.toBe(first); expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('the backpack beside the anvil', () => {
  let art: UiKitArt; const open: { dispose(): void }[] = [];
  beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', undefined); });
  afterAll(() => vi.unstubAllGlobals());
  afterEach(() => { for (const each of open.splice(0)) each.dispose(); });
  const slots = (count: number, goods: readonly (readonly [string, number])[]) => Array.from({ length: count }, (_, index) => goods[index] ? { itemKind: goods[index][0], quantity: goods[index][1] } : null);
  const anvil = (width = 1280, height = 720) => {
    const goods = [['iron_bar', 6], ['leather', 2]] as const;
    const f = fixture('bench', { width, height, inventory: goods.map(([itemKind, quantity], index) => row('backpack', index, itemKind, quantity)),
      tradeBench: { registry, station: 'anvil', title: 'Anvil', made: new Set(), known: new Set(), ranks: {}, carried: { hotbar: { id: 'hotbar', capacity: 10, slots: slots(10, []) }, backpack: { id: 'backpack', capacity: 20, slots: slots(20, goods) } } } });
    const root = f.ui.enableRetainedBench(art); open.push({ dispose() { f.ui.disposeRetainedBench(); f.dispose(); } });
    const all = () => { root.arrange(); return root.entries().map(({ element }) => element); };
    const node = (id: string) => all().find(element => element.id === id), slot = (index: number) => all().find(element => { const ref = element.props['binding'] as { container: string; index: number } | undefined; return ref?.container === 'backpack' && ref.index === index; });
    const press = (element: UiElement, extra: { shiftKey?: boolean } = {}) => { const { x, y, width: w, height: h } = element.rect, point = { x: (x + w / 2) * root.zoom, y: (y + h / 2) * root.zoom };
      for (const type of ['move', 'down', 'up'] as const) root.pointer({ type, point, pointerId: 1, button: 0, ...extra }); return point; };
    return { ...f, bench: root, node, slot, press };
  };

  it('has the slots of every other window: a press lifts a stack, and Shift moves it between bag and belt', () => {
    const f = anvil(); expect(f.node('trade-bench.backpack')).toBeDefined();
    f.press(f.slot(0)!, { shiftKey: true });
    expect(f.handlers.quickMoveInventoryItem).toHaveBeenCalledWith('backpack', 0, ['hotbar']);
    f.press(f.slot(1)!); expect(f.handlers.inventoryCursorClick).toHaveBeenLastCalledWith('backpack', 1, 'left');
    expect(cursor(f.ui)).toMatchObject({ itemKind: 'leather', quantity: 2 });
  });

  it('names the thing under the pointer', () => {
    const f = anvil(), { x, y, width, height } = f.slot(0)!.rect, at = { x: (x + width / 2) * f.bench.zoom, y: (y + height / 2) * f.bench.zoom };
    f.bench.pointer({ type: 'move', point: at, pointerId: 1, button: 0 }); f.ui.pointerMove(at);
    expect((f.ui as unknown as { hoveredItem(): { itemKind: string } | null }).hoveredItem?.()?.itemKind ?? f.ui.tooltipText()).toMatch(/iron.bar/iu);
  });

  it('leaves the letters to the search while somebody types, and opens no window with them', () => {
    const f = anvil(), search = f.node('trade-bench.search')!;
    f.bench.focus.set(search, 'keyboard'); f.bench.key({ key: 'i' }); f.bench.key({ key: '3' });
    expect(f.ui.openWindow).toBe('bench'); expect(search.props['value']).toBe('i3'); expect(f.handlers.inventoryCursorSwapHotbar).not.toHaveBeenCalled();
    f.bench.key({ key: 'Escape' }); expect(search.props['value']).toBe(''); expect(f.ui.openWindow).toBe('bench');
    f.bench.key({ key: 'Escape' }); f.bench.key({ key: 'Escape' }); expect(f.ui.openWindow).toBeNull();
  });

  it('lies behind a button on a small screen', () => {
    const f = anvil(480, 270); expect(f.node('trade-bench.backpack')).toBeUndefined();
    f.press(f.node('trade-bench.bag')!); expect(f.node('trade-bench.backpack')).toBeDefined(); expect(f.slot(0)).toBeDefined();
  });
});
