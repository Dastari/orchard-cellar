import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, type ContentRegistry, type ItemContentDefinition } from '@orchard/sim';
import type { OverworldUiModel, OverworldWindow } from '../overworld-ui.js';
import { uiScrollThumb } from '../kit/layout/scroll.js';
import type { UiElement } from '../kit/runtime/element.js';
import { cursor, fixture } from './overworld-menus.fixture.js';

// Every store has one pane (wiki Decisions/UI-D4): any count, any arrangement, search and sort, never outside the
// window or the screen, and its last slot within reach of the mouse, the wheel, the keys and a finger.
const registry = bootstrapContentRegistry();
/** Without a bag there are still eight places. */
const LEAST_BAG = 8;
const COUNTS = [1, 3, 6, 7, 30, 100, 500];
const SCREENS = [{ name: 'desktop', width: 640, height: 360 }, { name: 'tight', width: 480, height: 270 }, { name: 'phone', width: 390, height: 844, touchControls: true },
  { name: 'sideways', width: 844, height: 390, touchControls: true }, { name: 'small phone', width: 320, height: 568, touchControls: true }];
interface Store { readonly container: string; readonly frame?: `frame:${string}`; readonly window: OverworldWindow; readonly goods?: string; readonly model: (count: number) => Partial<OverworldUiModel> }
const cell = (index: number, itemKind = 'wood') => ({ index, itemKind, quantity: 5, durability: 0, lit: true });
const wood = (container: 'backpack' | 'hotbar', index: number, itemKind = 'wood') => ({ container, index, itemKind, quantity: 5 });
function pouch(places: number): ContentRegistry {
  const items = new Map(registry.items), item = items.get('item:quiver_hunter')!, { takes, words } = item.holds!;
  return { ...registry, items: items.set(item.id, { ...item, holds: { takes, words, places } } as ItemContentDefinition) };
}
const STORES: readonly Store[] = [
  { container: 'backpack', frame: 'frame:pack', window: 'inventory', model: count => ({ backpackSlotCapacity: count, inventory: [wood('backpack', Math.max(count, LEAST_BAG) - 1)] }) },
  { container: 'chest', frame: 'frame:chest', window: 'chest', model: count => ({ activeFrameId: 'frame:chest', openEntityCapacity: count, openChestInventory: [cell(count - 1)] }) },
  { container: 'stash', frame: 'frame:hearth_stash', window: 'content', model: count => ({ activeFrameId: 'frame:hearth_stash', openEntityCapacity: count, openStashInventory: [cell(count - 1)] }) },
  { container: 'placeable', frame: 'frame:barrel', window: 'content', goods: 'apple', model: count => ({ activeFrameId: 'frame:barrel', openEntityCapacity: count, openPlaceableInventory: [cell(count - 1, 'apple')] }) },
  { container: 'cargo', window: 'inventory', model: count => ({ shipHold: { id: 1n, boatId: 2n, capacity: count, cells: [cell(count - 1)] } }) },
  { container: 'pouch', window: 'inventory', goods: 'arrow', model: count => ({ contentRegistry: pouch(count), filledCells: new Map([[7n, [cell(count - 1, 'arrow')]]]),
    inventory: [{ container: 'hotbar', index: 0, itemKind: 'quiver_hunter', quantity: 1, contents: 7n }] }) },
  // The bag beside a machine is the player's own store.
  ...(['frame:furnace', 'frame:cooking', 'frame:press', 'frame:fermentation', 'frame:crucible', 'frame:crafting'] as const).map((frame): Store => ({ container: 'backpack', frame, window: frame === 'frame:crafting' ? 'crafting' : 'content',
    model: count => ({ activeFrameId: frame, backpackSlotCapacity: count, inventory: [wood('backpack', Math.max(count, LEAST_BAG) - 1)] }) })),
];
type Fixture = ReturnType<typeof fixture>;
const bindingOf = (node: UiElement) => node.props['binding'] as { readonly container: string; readonly index: number } | undefined;
const elements = (f: Fixture) => { f.root.arrange(); return f.root.entries().map(({ element }) => element); };
const slotOf = (f: Fixture, container: string, index: number) => elements(f).find(node => { const ref = bindingOf(node); return ref?.container === container && ref.index === index && node.visible; });
const whole = (node: UiElement | undefined) => node !== undefined && node.rect.width > 0 && node.clip.width >= node.rect.width && node.clip.height >= node.rect.height - 3;
const middle = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({ x: x + width / 2, y: y + height / 2 });
/** What scrolls around a store, from the inside out. */
function areas(f: Fixture, container: string) {
  const list: UiElement[] = [];
  for (let node = elements(f).find(each => bindingOf(each)?.container === container)?.parent; node; node = node.parent) if (node.scroll.maxY > 0) list.push(node);
  return list;
}
const send = (f: Fixture, type: 'down' | 'move' | 'up', at: { x: number; y: number }, touch = false) => f.root.pointer({ type, point: { x: at.x * f.root.zoom, y: at.y * f.root.zoom }, pointerId: 1, button: 0, ...(touch ? { pointerType: 'touch' as const, isPrimary: true } : {}) });
const press = (f: Fixture, node: UiElement, touch = false) => { send(f, 'down', middle(node.clip), touch); send(f, 'up', middle(node.clip), touch); f.root.arrange(); };
/** The ways to the last slot. Each starts at the top. */
const WAYS: Readonly<Record<string, (f: Fixture, container: string, last: number) => void>> = {
  wheel(f, container, last) {
    for (let turn = 0; turn < 400 && !whole(slotOf(f, container, last)); turn++) { const at = middle(areas(f, container)[0]?.clip ?? { x: 0, y: 0, width: 0, height: 0 }); f.root.wheel({ point: { x: at.x * f.root.zoom, y: at.y * f.root.zoom }, deltaX: 0, deltaY: 60 }); }
  },
  mouse(f, container, last) {
    for (let turn = 0; turn < 40 && !whole(slotOf(f, container, last)); turn++) {
      const [inner, ...outer] = areas(f, container), pull = (area: UiElement, part: number) => { const bar = uiScrollThumb(area, 'y')!, from = middle(bar.thumb), to = { x: from.x, y: from.y + bar.track.height * part };
        send(f, 'down', from); send(f, 'move', to); send(f, 'up', to); f.root.arrange(); };
      // The bar of the store goes all the way down while it is in sight, and the one of the window a step at a time.
      const grip = inner && inner.scroll.y < inner.scroll.maxY ? uiScrollThumb(inner, 'y') : null, at = grip && middle(grip.thumb).y;
      if (inner && at !== null && at > inner.clip.y && at < inner.clip.y + inner.clip.height) pull(inner, 1); else if (outer[0]) pull(outer[0], 1 / 8);
    }
  },
  keys(f, container, last) {
    f.root.focus.set(slotOf(f, container, 0)!, 'keyboard'); f.root.key({ key: 'End' }); f.root.arrange();
    // The few places of a barrel are single slots: Tab walks over them.
    if (bindingOf(f.root.focus.current!)!.index === 0) for (let step = 0; step < last; step++) { f.root.key({ key: 'Tab' }); f.root.arrange(); }
    expect(bindingOf(f.root.focus.current!)).toEqual({ container, index: last });
  },
  finger(f, container, last) {
    for (let turn = 0; turn < 200 && !whole(slotOf(f, container, last)); turn++) {
      const area = areas(f, container)[0]; if (!area) return; const { x, y, width, height } = area.clip;
      send(f, 'down', { x: x + width / 2, y: y + height - 4 }, true); send(f, 'move', { x: x + width / 2, y: y + 4 }, true); send(f, 'up', { x: x + width / 2, y: y + 4 }, true); f.root.arrange();
    }
  },
};
const button = (f: Fixture, near: string, name: RegExp) => elements(f).filter(node => node.kind === 'button' && node.visible && name.test(node.label ?? '')).find(node => near === '' || node.id?.includes(near));

it('knows every frame that shows a store', () => {
  // One place with one job belongs to a machine; the backpack and everything that shows all its places are stores.
  const stores = [...registry.frames.values()].filter(({ panes }) => panes.some(({ bind }) => 'self' in bind && bind.self === 'backpack' || 'entitySlots' in bind && bind.entitySlots === 'all'));
  // The shop shows the bag as a list of what it buys (merchant.ts).
  expect(stores.map(({ id }) => id).filter(id => id !== 'frame:shop').sort()).toEqual(STORES.flatMap(({ frame }) => frame ?? []).sort());
});

describe.each(STORES)('$container in $frame', store => {
  it.each(COUNTS)('%i places', count => {
    const { container, window } = store, last = (container === 'backpack' ? Math.max(count, LEAST_BAG) : count) - 1, goods = store.goods ?? 'wood';
    for (const { name, ...screen } of SCREENS) {
      const touch = screen.touchControls === true, start = () => {
        const f = fixture(window, { ...screen, ...store.model(count) });
        if (container === 'pouch') { f.root.focus.set(f.slot('hotbar', 0), 'keyboard'); f.root.key({ key: 'ContextMenu' }); f.update({}); }
        // Beside a machine the bag may lie behind its button.
        const bag = container === 'backpack' && !slotOf(f, container, 0) ? button(f, '', /^Backpack$/u) : undefined; if (bag) press(f, bag, touch);
        return f;
      };
      const f = start(), at = (what: string) => `${name}: ${what}`;
      try {
        const { width, height } = f.root.viewport, all = elements(f);
        // Nothing outside the screen: neither a window nor anything in it that can be pressed.
        for (const node of all) if (node.visible && (node.kind === 'window' || node.kind === 'button' || node.kind === 'input')) {
          const { rect } = node; if (node.kind !== 'window' && node.parent && areasAround(node)) continue;
          expect([rect.x >= -4, rect.y >= -4, rect.x + rect.width <= width + 4, rect.y + rect.height <= height + 4], at(`${node.kind} ${node.id ?? node.label} ${JSON.stringify(rect)} in ${width}x${height}`)).toEqual([true, true, true, true]);
        }
        // Search and sort, whichever of the two forms the store has.
        const near = container === 'pouch' ? 'pouch' : container === 'backpack' ? 'backpack' : container === 'cargo' ? 'cargo' : container === 'placeable' ? '' : 'contents';
        const sort = button(f, near, /^Sort/u); expect(sort, at('sort')).toBeDefined();
        const field = () => elements(f).find(node => node.kind === 'input' && node.visible && (node.id?.includes(near === '' ? 'barrel.search' : near) ?? false));
        if (!field()) press(f, button(f, near, /^Search$/u)!, touch);
        expect(field(), at('search')).toBeDefined();
        f.root.focus.set(field()!, 'keyboard'); f.root.text('zzz'); f.root.arrange();
        // Search hides what does not match and keeps every empty place; a few places in a barrel go dark instead.
        if (container !== 'placeable' || count > 9) expect(slotOf(f, container, last), at('hidden')).toBeUndefined();
        f.root.key({ key: 'Escape' }); f.update({ inventoryFilter: '' } as Partial<OverworldUiModel>);
        const again = button(f, near, /^Sort/u)!; if (!whole(again)) reveal(f, again); press(f, again, touch);
        expect(vi.mocked(f.handlers.sortInventoryContainer).mock.calls, at('sorted')).toEqual([[container]]);
      } finally { f.dispose(); }
      for (const [way, go] of Object.entries(WAYS)) {
        if (way === 'finger' && !touch) continue;
        const g = start();
        try {
          go(g, container, last); const slot = slotOf(g, container, last);
          expect(whole(slot), at(`${way} to the last slot ${JSON.stringify([slot?.rect, slot?.clip, g.root.viewport])}`)).toBe(true);
          press(g, slot!, touch); expect(cursor(g.ui), at(`${way}: picked up`)).toMatchObject({ itemKind: goods, quantity: 5 });
        } finally { g.dispose(); }
      }
    }
  });
});
/** Whether something scrolls around it: then it may lie below the edge until the player scrolls. */
function areasAround(node: UiElement): boolean { for (let each = node.parent; each; each = each.parent) if (each.scroll.maxY > 0) return true; return false; }
function reveal(f: Fixture, node: UiElement): void { f.root.focus.set(node, 'keyboard'); f.root.arrange(); }
