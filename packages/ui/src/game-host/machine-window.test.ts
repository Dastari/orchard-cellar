import { describe, expect, it, vi } from 'vitest';
import type { ItemStack } from '@orchard/sim';
import type { UiElement } from '../kit/runtime/element.js';
import { GameMachineWindow, UI_FREIGHT_SORT, UI_LOOK_ACTIONS, gameFreightPane, uiFreightSorts, type GameLookInside, type GameMachinePane, type UiFreightFacts } from './machine-window.js';

const stack = (itemKind: string, quantity = 5): ItemStack => ({ itemKind, quantity });
const names: Readonly<Record<string, string>> = { wood: 'Wood', stone: 'Stone', plank: 'Wooden Planks', apple: 'Apple' };
const facts = (more: Partial<UiFreightFacts> = {}): UiFreightFacts => ({ id: 'r1.1', cargo: [stack('wood'), stack('stone'), stack('plank'), stack('apple')], places: 8, most: () => 99, name: kind => names[kind] ?? kind,
  standing: true, near: true, beside: [], bag: Array.from({ length: 30 }, (_, index) => index < 3 ? stack(['wood', 'apple', 'stone'][index]!) : null), takes: () => true, ...more });
function open(pane: GameMachinePane, width = 640, height = 360, touch = false) {
  const act = vi.fn(), sortBag = vi.fn(), window = new GameMachineWindow({ pane, onAction: act, onClose: vi.fn(), onSortBag: sortBag }), { root } = window;
  window.resize(width, height, 1, 1, touch);
  const all = () => { root.arrange(); return root.entries().map(({ element }) => element).filter(({ visible }) => visible); };
  const find = (label: string, kind = 'button') => all().find(node => node.kind === kind && node.label === label);
  const press = (node: UiElement) => { const point = { x: (node.rect.x + node.rect.width / 2) * root.zoom, y: (node.rect.y + node.rect.height / 2) * root.zoom };
    for (const type of ['down', 'up'] as const) root.pointer({ type, point, pointerId: 1, button: 0, ...(touch ? { pointerType: 'touch' as const, isPrimary: true } : {}) }); root.arrange(); };
  return { window, root, act, sortBag, all, find, press, place: (index: number) => all().find(({ id }) => id === `machine.hold:${index}`)!, close: () => window.dispose() };
}

const SCREENS = [[640, 360, false], [390, 844, true], [844, 390, true], [320, 568, true]] as const;
describe.each(SCREENS)('a freight car at %sx%s', (width, height, touch) => {
  it('is searched and sorted, all in the window', () => {
    const f = open(gameFreightPane(facts()), width, height, touch), field = () => f.all().find(({ id }) => id === 'machine.search');
    try {
      f.press(f.find('Sort')!); expect(f.act).toHaveBeenCalledExactlyOnceWith(UI_FREIGHT_SORT);
      expect(field()).toBeUndefined();
      f.press(f.find('Search')!); expect(f.root.focus.current?.kind).toBe('input');
      f.root.text('wood'); f.act.mockClear();
      const { viewport } = f.root;
      for (const { kind, label, rect } of f.all()) if (kind === 'button' || kind === 'input') expect(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= viewport.width && rect.y + rect.height <= viewport.height, `${label} ${JSON.stringify([rect, viewport])}`).toBe(true);
      // A place stays where it is, whatever the player looks for.
      f.press(f.place(1)); expect(f.act).toHaveBeenCalledExactlyOnceWith('take', stack('stone'));
      f.press(f.find('End the search')!); expect(f.find('Search')).toBeDefined(); expect(field()).toBeUndefined();
    } finally { f.close(); }
  });

  it('shows a filled chest in the place of the backpack, all on the screen, to look at', () => {
    const chest: ItemStack = { itemKind: 'chest', quantity: 1, contents: 7n }, stowed = facts({ stowed: [chest] });
    const inside: GameLookInside = { key: '7', title: 'Chest in the Car', look: { note: 'Only to look at. Take the chest off the car to use it.', take: 'Take in my arms' }, capacity: 16, columns: 4, rows: 4, cells: [{ ...stack('wood', 12), index: 0 }], takeDisabled: false };
    const f = open(gameFreightPane(stowed), width, height, touch), shown = () => f.all().some(({ id }) => id === 'machine.look');
    try {
      f.press(f.place(7)); expect(f.act).toHaveBeenCalledExactlyOnceWith('take', chest);
      f.press(f.place(6)); expect(f.act).toHaveBeenCalledOnce();
      f.window.update(gameFreightPane(stowed, inside)); expect(shown()).toBe(true); expect(f.find('Backpack', 'window')).toBeUndefined();
      const { viewport } = f.root;
      for (const { kind, label, rect, id } of f.all()) if (kind === 'button' || id === 'machine.look') expect(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= viewport.width && rect.y + rect.height <= viewport.height, `${label} ${JSON.stringify([rect, viewport])}`).toBe(true);
      f.act.mockClear(); f.press(f.find('Take in my arms')!); expect(f.act).toHaveBeenCalledExactlyOnceWith(UI_LOOK_ACTIONS.take);
      f.press(f.find('Close Chest in the Car')!); expect(f.act).toHaveBeenLastCalledWith(UI_LOOK_ACTIONS.close);
      expect(f.window.back()).toBe(true); expect(f.act).toHaveBeenLastCalledWith(UI_LOOK_ACTIONS.close);
      f.window.update(gameFreightPane(stowed, { ...inside, takeDisabled: true })); f.act.mockClear(); f.press(f.find('Take in my arms')!); expect(f.act).not.toHaveBeenCalled();
      f.window.update(gameFreightPane(stowed)); expect(shown()).toBe(false); expect(f.window.back()).toBe(false);
    } finally { f.close(); }
  });

  it('has the backpack with search and sort beside it or over it', () => {
    const f = open(gameFreightPane(facts()), width, height, touch);
    try {
      const bag = f.find('Backpack'); if (bag) f.press(bag);
      const node = (id: string) => f.all().find(each => each.id === id);
      f.press(node('machine.bag.sort')!); expect(f.sortBag).toHaveBeenCalledOnce();
      f.press(node('machine.bag.filter')!); f.root.text('app'); f.root.arrange();
      const shown = () => f.all().flatMap(({ props }) => { const ref = props['binding'] as { container: string; index: number } | undefined; return ref?.container === 'backpack' ? [ref.index] : []; });
      expect(shown()).toContain(1); expect(shown()).not.toContain(0); expect(shown()).not.toContain(2);
      // The world sends a new bag while the player types: the search follows it and keeps the keyboard.
      f.window.update(gameFreightPane(facts({ bag: [stack('apple'), stack('wood'), ...Array<null>(28).fill(null)] })));
      expect(shown()).toContain(0); expect(shown()).not.toContain(1); expect(f.root.focus.current?.id).toBe('machine.bag.filter');
      f.window.resize(width, height - 60, 1, 1, touch); f.root.arrange(); expect(f.root.focus.current?.id).toBe('machine.bag.filter');
    } finally { f.close(); }
  });
});

it('sorts a car only when somebody stands beside it, it stands still, and there is something to sort', () => {
  expect([{}, { near: false }, { standing: false }, { cargo: [stack('wood')] }].map(more => uiFreightSorts(facts(more)))).toEqual([true, false, false, false]);
  const f = open(gameFreightPane(facts({ near: false }))); try { f.press(f.find('Sort')!); expect(f.act).not.toHaveBeenCalled(); } finally { f.close(); }
});

it('finds in a bin what lies beyond its nine places, and has nothing to sort there', () => {
  const kinds = Array.from({ length: 12 }, (_, index) => stack(`thing_${index}`, 50 - index)), { model, fuel, hold, bag, takes, name } = gameFreightPane(facts({ cargo: kinds }));
  const f = open({ model: { ...model, grid: Array.from({ length: 9 }, (_, index) => `hold:${index}`) }, fuel, hold, bag, takes, name });
  try {
    expect(f.find('Sort')).toBeUndefined();
    f.press(f.place(0)); expect(f.act).toHaveBeenLastCalledWith('take', kinds[0]);
    f.press(f.find('Search')!); f.root.text('thing_11'); f.press(f.place(0)); expect(f.act).toHaveBeenLastCalledWith('take', kinds[11]);
  } finally { f.close(); }
});
