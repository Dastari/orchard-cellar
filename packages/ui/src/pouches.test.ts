import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, EQUIPMENT_SLOTS, type ContentRegistry, type ItemContentDefinition, type ItemHolds } from '@orchard/sim';
import { cursor, fixture } from './game-host/overworld-menus.fixture.js';
import { touchMenu } from './game-host/touch-menu.fixture.js';
import type { OverworldUiInventorySlot } from './overworld-ui.js';
import { carriedPouches, openPouchAt, pouchHolds, pouchLines, pouchWords } from './pouches.js';

const registry = bootstrapContentRegistry();
const quiver = (index: number, contents?: bigint, itemKind = 'quiver_hunter'): OverworldUiInventorySlot => ({ container: 'backpack', index, itemKind, quantity: 1, ...(contents === undefined ? {} : { contents }) });
const filled = (goods: Readonly<Record<string, readonly [number, string, number][]>>) => new Map(Object.entries(goods)
  .map(([number, cells]) => [BigInt(number), cells.map(([index, itemKind, quantity]) => ({ index, itemKind, quantity, durability: 0, lit: true }))]));
const inventory = [quiver(3, 7n), { container: 'backpack' as const, index: 5, itemKind: 'arrow', quantity: 20 }, { container: 'backpack' as const, index: 6, itemKind: 'wood', quantity: 9 }, quiver(8)];
const goods = filled({ 7: [[0, 'arrow', 40], [1, 'arrow', 17]] });
const calls = (handler: unknown) => vi.mocked(handler as (...input: unknown[]) => void).mock.calls;
const has = (f: ReturnType<typeof fixture>, container: string) => f.root.entries().some(({ element }) => (element.props['binding'] as { container?: string } | undefined)?.container === container);
const open = (f: ReturnType<typeof fixture>, index = 3) => { f.click(f.slot('backpack', index), { button: 2 }); f.update({}); };

describe('what a pouch says about itself', () => {
  const holds = (more: Partial<ItemHolds>): ContentRegistry => {
    const items = new Map(registry.items), item = items.get('item:quiver_hunter')!;
    items.set(item.id, { ...item, holds: { ...item.holds, ...more } } as ItemContentDefinition);
    return { ...registry, items };
  };
  it('takes its arrangement and its words from content, and finds its own where content has none', () => {
    expect(openPouchAt(registry, inventory, { container: 'backpack', index: 3 }, goods)).toMatchObject({ title: "Hunter's Quiver", takes: 'Arrows, bolts', capacity: 6, columns: 3 });
    expect(openPouchAt(holds({ places: 30, columns: 6, rows: 2 }), inventory, { container: 'backpack', index: 3 }, goods)).toMatchObject({ capacity: 30, columns: 6, rows: 2 });
    expect(pouchWords({ takes: ['food.seed', 'ammo.throwing_knife'] })).toBe('Seed, throwing knife');
    const arranged = (places: number) => { const { items } = holds({}); const item = items.get('item:quiver_hunter')!; const { takes, words } = item.holds!;
      return openPouchAt({ ...registry, items: new Map(items).set(item.id, { ...item, holds: { takes, words, places } } as ItemContentDefinition) }, inventory, { container: 'backpack', index: 3 }, goods)!.columns; };
    expect([1, 3, 4, 6, 7, 30].map(arranged)).toEqual([1, 3, 2, 3, 4, 5]);
  });
  it('is no pouch without places, and no chest either', () => {
    expect([pouchHolds(registry, 'chest'), pouchHolds(registry, 'arrow'), pouchHolds(registry, 'gone')]).toEqual([null, null, null]);
    expect(pouchLines(registry, { itemKind: 'wood', quantity: 1 }, goods)).toBeNull();
  });
  it('lists what lies in it', () => {
    expect(pouchLines(registry, quiver(3, 7n), goods, 'Right-click to open')).toEqual(['Pouch, 2 of 6 places', 'Takes arrows and bolts', '57 Arrow', 'Right-click to open']);
    expect(pouchLines(registry, quiver(8), goods)).toEqual(['Pouch, 0 of 6 places', 'Takes arrows and bolts']);
    expect(carriedPouches(registry, inventory, goods)).toEqual({ any: true, inside: new Map([['backpack:3', 57]]) });
  });
});

describe('a pouch in the inventory', () => {
  it('opens and closes with the right button, and with the key for it', () => {
    const f = fixture('inventory', { inventory, filledCells: goods });
    try {
      expect(has(f, 'pouch')).toBe(false);
      open(f);
      expect(f.slot('pouch', 5)).toBeDefined(); expect(f.ui.openPouchPlace).toEqual({ container: 'backpack', index: 3 });
      expect(() => f.slot('pouch', 6)).toThrow();
      open(f); expect(has(f, 'pouch')).toBe(false);
      f.root.focus.set(f.slot('backpack', 8), 'keyboard'); f.root.key({ key: 'ContextMenu' }); f.update({});
      expect(f.ui.openPouchPlace).toEqual({ container: 'backpack', index: 8 });
      // Opening never picks anything up, and an ordinary stack is still split.
      expect(f.handlers.inventoryCursorClick).not.toHaveBeenCalled();
      f.click(f.slot('backpack', 6), { button: 2 });
      expect(f.handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 6, 'right');
      expect(cursor(f.ui)).toMatchObject({ itemKind: 'wood', quantity: 5 });
    } finally { f.dispose(); }
  });

  it('is worn or on the hotbar as well, but not opened in the crafting grid', () => {
    const offHand = EQUIPMENT_SLOTS.find(({ id }) => id === 'off_hand')!.index;
    const f = fixture('inventory', { inventory: [{ ...quiver(offHand, 7n), container: 'equipment' }, { ...quiver(2), container: 'hotbar' }], filledCells: goods });
    try {
      f.click(f.slot('equipment', offHand), { button: 2 }); f.update({});
      expect(f.ui.openPouchPlace).toEqual({ container: 'equipment', index: offHand });
      f.click(f.slot('hotbar', 2), { button: 2 }); f.update({});
      expect(f.ui.openPouchPlace).toEqual({ container: 'hotbar', index: 2 });
      expect(openPouchAt(registry, [{ ...quiver(1), container: 'crafting' }], { container: 'crafting', index: 1 }, goods)).toBeNull();
    } finally { f.dispose(); }
  });

  it('takes arrows and nothing else, both ways, sorted and searched', () => {
    const f = fixture('inventory', { inventory, filledCells: goods });
    try {
      open(f);
      f.click(f.slot('backpack', 5), { shiftKey: true }); f.click(f.slot('backpack', 6), { shiftKey: true }); f.click(f.slot('pouch', 1), { shiftKey: true });
      expect(calls(f.handlers.quickMoveInventoryItem)).toEqual([['backpack', 5, ['pouch', 'hotbar']], ['backpack', 6, ['hotbar']], ['pouch', 1, ['backpack', 'hotbar']]]);
      const button = (name: string) => f.root.entries().find(({ element }) => element.id === `inventory.pouch.${name}`)!.element;
      f.click(button('sort')); expect(f.handlers.sortInventoryContainer).toHaveBeenCalledExactlyOnceWith('pouch');
      f.click(button('search')); f.root.arrange(); f.root.text('nothing'); f.root.arrange();
      expect(f.root.entries().some(({ element }) => element.id === 'inventory.pouch.filter')).toBe(true);
      f.click(f.slot('backpack', 6)); f.click(f.slot('pouch', 4));
      expect(calls(f.handlers.inventoryCursorClick)).toEqual([['backpack', 6, 'left']]);
    } finally { f.dispose(); }
  });

  it('puts a filled pouch down in the bag again, as the world does', () => {
    const f = fixture('inventory', { inventory, filledCells: goods });
    try {
      const now = vi.spyOn(performance, 'now').mockReturnValue(1_000); f.click(f.slot('backpack', 3));
      now.mockReturnValue(3_000); f.click(f.slot('backpack', 9)); now.mockRestore();
      expect(calls(f.handlers.inventoryCursorClick)).toEqual([['backpack', 3, 'left'], ['backpack', 9, 'left']]);
      expect(cursor(f.ui)).toBeNull();
    } finally { f.dispose(); }
  });

  it('closes when the pouch is gone or another one lies there, and stays when its first arrows go in', () => {
    const f = fixture('inventory', { inventory, filledCells: goods });
    try {
      open(f, 8);
      f.update({ inventory: [...inventory.slice(0, 3), quiver(8, 9n)], filledCells: filled({ 7: [], 9: [[0, 'arrow', 5]] }) });
      expect(f.ui.openPouchPlace).toEqual({ container: 'backpack', index: 8 });
      f.update({ inventory: [...inventory.slice(0, 3), quiver(8, 7n)] });
      expect([f.ui.openPouchPlace, has(f, 'pouch')]).toEqual([null, false]);
      open(f); f.update({ inventory: inventory.slice(1) });
      expect([f.ui.openPouchPlace, has(f, 'pouch')]).toEqual([null, false]);
      f.update({ inventory }); open(f); f.ui.openWindow = 'crafting'; f.update({}); expect(f.ui.openPouchPlace).toBeNull();
    } finally { f.dispose(); }
  });

  it.each([[390, 844], [844, 390], [320, 568], [568, 320]])('opens by touch at %sx%s with the button for it', (width, height) => {
    const f = fixture('inventory', { width, height, touchControls: true, inventory, filledCells: goods });
    try {
      const tap = touchMenu(f.root);
      tap('inventory.mode.Open'); tap(f.slot('backpack', 6)); tap(f.slot('backpack', 3)); f.update({});
      expect(f.ui.openPouchPlace).toEqual({ container: 'backpack', index: 3 });
      expect(f.handlers.inventoryCursorClick).not.toHaveBeenCalled();
      tap(f.slot('pouch', 1));
      expect(f.handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('pouch', 1, 'left');
      f.update({ cursorStack: null }); tap(f.root.entries().some(({ element }) => element.id === 'inventory.pouch.close') ? 'inventory.pouch.close'
        : f.root.entries().find(({ element }) => element.label === "Close Hunter's Quiver")!.element); f.update({});
      expect(f.ui.openPouchPlace).toBeNull();
    } finally { f.dispose(); }
  });

  it('has no button to open where nothing can be opened', () => {
    const f = fixture('inventory', { width: 390, height: 844, touchControls: true });
    try { expect(f.root.entries().some(({ element }) => element.id === 'inventory.mode.Open')).toBe(false); } finally { f.dispose(); }
  });
});
