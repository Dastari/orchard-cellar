import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, itemDefinition, type ContainerSnapshot, type ItemStack, type SlotRestriction } from '@orchard/sim';
import { frameRestrictions } from '@orchard/sim/content/frame-runtime';
import { CRAFTING_SLOT_COUNT, EQUIPMENT_SLOT_COUNT, EQUIPMENT_SLOT_RESTRICTIONS, HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { clickContainerSlot, itemPolicyResolver } from '@orchard/sim/item-containers';
import { uiSlotDropTarget } from '../kit/components/inventory.js';
import { scrollUiElement } from '../kit/layout/scroll.js';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiInventorySlot, type OverworldUiItemArt, type OverworldUiModel, type OverworldWindow } from '../overworld-ui.js';
import type { UiSkin } from '../skin.js';
import type { LoadedAsset } from '../assets.js';
import type { UiPoint } from '../geometry.js';
import type { UiElement } from '../kit/runtime/element.js';
import type { UiRoot } from '../kit/runtime/root.js';
import type { InventoryMenus } from './inventory-menus.js';
import { uiTestArt, uiTestAsset } from '../kit/lab/testing/art.js';
import { paintUiSelector } from '../kit/components/window.js';
import type { UiKitArt } from '../kit/components/art.js';

// Item slot S3: the host no longer paints the held stack or the spread corners; the kit does, over every inventory
// window (wiki Roadmap/Item Slot Component).

const registry = bootstrapContentRegistry();
const skinSource = readFileSync(new URL('../skin.ts', import.meta.url), 'utf8');
const SKIN_NAMES = Object.fromEntries([...skinSource.slice(skinSource.indexOf('const UI_ASSETS')).matchAll(/^\s+(\w+): "([\w_]+)",$/gmu)].map(match => [match[1], match[2]]));
function asset(name: string): LoadedAsset {
  for (const category of name.startsWith('item_') || name.startsWith('prop_') ? ['props', 'ui'] : ['ui', 'props']) {
    try { return uiTestAsset(name, category); } catch { /* the other category */ }
  }
  throw new Error(`Missing test asset ${name}`);
}
/** The host's legacy skin and item art, loaded from the real sprite sources (the hearth stash still paints with them). */
const skin = new Proxy({}, { get: (_target, key) => typeof key === 'string' && SKIN_NAMES[key] ? asset(SKIN_NAMES[key]!) : undefined }) as UiSkin;
const itemArt = new Proxy({}, { get: (_target, key) => {
  if (typeof key !== 'string') return undefined;
  if (key === 'missing' || key === 'avatar') return asset('ui_cf_slot');
  const icon = itemDefinition(key)?.iconKey; return icon ? asset(icon) : undefined;
} }) as OverworldUiItemArt;

async function fixture(window: OverworldWindow, overrides: Partial<OverworldUiModel>, callbacks: Partial<OverworldUiCallbacks> = {}) {
  const art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null });
  const handlers = new Proxy(callbacks, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] ?? vi.fn() }) as OverworldUiCallbacks;
  const ui = new OverworldUi(skin, art.pixel, itemArt, handlers);
  const model = { width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0, touchControls: false,
    inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: true, backpackSlotCapacity: 20, contentRegistry: registry,
    activeFrameState: {}, knownRecipeIds: [], audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'SPRING 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto', prompt: null, toast: null, ...overrides } as OverworldUiModel;
  ui.update(model); ui.openWindow = window;
  const root: UiRoot = ui.enableRetainedInventory(art);
  const menus = (ui as unknown as { retainedMenus: InventoryMenus }).retainedMenus;
  const slot = (container: string, index: number): UiElement => {
    root.arrange();
    const node = root.entries().find(({ element }) => { const ref = element.props['binding'] as { container: string; index: number } | undefined; return ref?.container === container && ref.index === index; })?.element;
    if (!node) throw new Error(`Missing kit slot ${container}/${index}`); return node;
  };
  const centre = (node: UiElement): UiPoint => ({ x: Math.round(node.rect.x + node.rect.width / 2), y: Math.round(node.rect.y + node.rect.height / 2) });
  const move = (point: UiPoint) => { ui.systemCursorMove(point); root.pointer({ type: 'move', point, pointerId: 1, button: -1 }); };
  /** The cursor overlay pass alone, on a transparent canvas: returns the alpha of a point. */
  const overlay = () => {
    const canvas = createCanvas(480, 270), context = canvas.getContext('2d');
    ui.drawCursorOverlay(context as unknown as CanvasRenderingContext2D);
    return (x: number, y: number, width = 1, height = 1) => { let sum = 0; const data = context.getImageData(x, y, width, height).data; for (let i = 3; i < data.length; i += 4) sum += data[i]!; return sum; };
  };
  return { ui, root, menus, model, slot, centre, move, overlay, dispose: () => ui.disposeRetainedInventory() };
}
const ore: ItemStack = { itemKind: 'copper_ore', quantity: 12 };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the held stack is the kit\'s (S3)', () => {
  it('follows the pointer in the cursor pass, and wears the pack cross only over a slot that refuses it', async () => {
    const f = await fixture('content', { activeFrameId: 'frame:furnace', cursorStack: ore });
    try {
      const input = f.centre(f.slot('placeable', 0)), fuel = f.centre(f.slot('placeable', 1));
      f.move(input); let alpha = f.overlay();
      // The held stack's face is 28x31 centred on the pointer, left and above the cursor arrow's hotspot.
      expect(alpha(input.x - 12, input.y - 12)).toBeGreaterThan(0);
      const badge = (at: UiPoint, read: ReturnType<typeof f.overlay>) => read(at.x - 17, at.y - 18, 3, 12) + read(at.x - 14, at.y - 18, 12, 3);
      expect(badge(input, alpha)).toBe(0);
      f.move(fuel); alpha = f.overlay();
      expect(alpha(fuel.x - 12, fuel.y - 12)).toBeGreaterThan(0);
      expect(badge(fuel, alpha)).toBeGreaterThan(0);
      // The verdict is the authority's: the kit fuel slot refuses ore, exactly as the gesture source does.
      expect(f.menus.controller.model.canAccept({ container: 'placeable', index: 1 }, ore)).toBe(false);
      expect(f.menus.controller.model.canAccept({ container: 'placeable', index: 0 }, ore)).toBe(true);
    } finally { f.dispose(); }
  });

  it('is gone once the window closes or nothing is held', async () => {
    const f = await fixture('content', { activeFrameId: 'frame:furnace', cursorStack: ore });
    try {
      const input = f.centre(f.slot('placeable', 0)); f.move(input);
      expect(f.overlay()(input.x - 12, input.y - 12)).toBeGreaterThan(0);
      f.ui.update({ ...(f.ui as unknown as { model: OverworldUiModel }).model, cursorStack: null });
      expect(f.overlay()(input.x - 12, input.y - 12)).toBe(0);
      f.ui.update({ ...(f.ui as unknown as { model: OverworldUiModel }).model, cursorStack: ore });
      expect(f.overlay()(input.x - 12, input.y - 12)).toBeGreaterThan(0);
      f.ui.openWindow = null;
      expect(f.overlay()(input.x - 12, input.y - 12)).toBe(0);
    } finally { f.dispose(); }
  });

  it('shows over the hearth stash, now a kit inventory window like the others (BUG-067)', async () => {
    const f = await fixture('content', { activeFrameId: 'frame:hearth_stash', cursorStack: ore });
    try {
      expect(f.ui.retainedInventoryActive).toBe(true);
      const point = { x: 240, y: 135 }; f.ui.systemCursorMove(point);
      expect(f.overlay()(point.x - 12, point.y - 12)).toBeGreaterThan(0);
    } finally { f.dispose(); }
  });

  it('shows the original stack during a spread, marks the targets, and drops both when the press is cancelled', async () => {
    const apples: ItemStack = { itemKind: 'apple', quantity: 12 };
    const f = await fixture('inventory', { cursorStack: apples });
    try {
      const refs = [3, 4, 5].map(index => ({ container: 'backpack', index })), nodes = refs.map(ref => f.slot(ref.container, ref.index));
      f.move(f.centre(nodes[0]!)); f.root.pointer({ type: 'down', point: f.centre(nodes[0]!), pointerId: 1, button: 0 });
      f.move(f.centre(nodes[1]!)); f.move(f.centre(nodes[2]!));
      expect(refs.map(ref => f.menus.controller.spreadTarget(ref))).toEqual([true, true, true]);
      expect(f.menus.controller.model.displayedCursor()).toEqual(apples);
      f.root.pointer({ type: 'cancel', point: f.centre(nodes[2]!), pointerId: 1, button: 0 });
      expect(refs.map(ref => f.menus.controller.spreadTarget(ref))).toEqual([false, false, false]);
      expect(f.menus.controller.model.displayedCursor()).toEqual(apples);
    } finally { f.dispose(); }
  });

  it('flashes the slot a held stack is dropped on when the server refuses the move', async () => {
    let reject!: (error: Error) => void;
    const click = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const f = await fixture('inventory', { cursorStack: { itemKind: 'apple', quantity: 3 } }, { inventoryCursorClick: click });
    try {
      const ref = { container: 'backpack', index: 4 }, node = f.slot(ref.container, ref.index), at = f.centre(node);
      f.move(at); f.root.pointer({ type: 'down', point: at, pointerId: 1, button: 0 }); f.root.pointer({ type: 'up', point: at, pointerId: 1, button: 0 });
      expect(click).toHaveBeenCalledExactlyOnceWith('backpack', 4, 'left');
      expect(f.menus.controller.refusalFrame(ref, performance.now())).toBe(0);
      reject(new Error('slot_rejects_item')); await new Promise(resolve => setTimeout(resolve, 0));
      expect(f.menus.controller.refusalFrame(ref, performance.now())).toBe(1);
    } finally { f.dispose(); }
  });

  it('forgets a refused flash when the window closes, and a late refusal never flashes the reopened slot', async () => {
    let reject!: (error: Error) => void;
    const click = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const f = await fixture('inventory', { cursorStack: { itemKind: 'apple', quantity: 3 } }, { inventoryCursorClick: click });
    try {
      const ref = { container: 'backpack', index: 4 }, at = f.centre(f.slot(ref.container, ref.index));
      f.menus.controller.refuse([ref]);
      expect(f.menus.controller.refusalFrame(ref, performance.now())).toBe(1);
      f.ui.openWindow = null;
      expect(f.menus.controller.refusalFrame(ref, performance.now())).toBe(0);
      f.ui.openWindow = 'inventory';
      const node = f.slot(ref.container, ref.index);
      f.move(at); f.root.pointer({ type: 'down', point: f.centre(node), pointerId: 1, button: 0 }); f.root.pointer({ type: 'up', point: f.centre(node), pointerId: 1, button: 0 });
      expect(click).toHaveBeenCalledOnce();
      // The window closes and reopens before the server answers.
      f.ui.openWindow = null; f.ui.openWindow = 'inventory'; f.slot(ref.container, ref.index);
      reject(new Error('slot_rejects_item')); await new Promise(resolve => setTimeout(resolve, 0));
      expect(f.menus.controller.refusalFrame(ref, performance.now())).toBe(0);
    } finally { f.dispose(); }
  });

  it('checks no drop rule again across frames while nothing changes, and looks slots up without rebuilding them', async () => {
    const f = await fixture('content', { activeFrameId: 'frame:furnace', cursorStack: ore, openPlaceableInventory: [{ index: 2, itemKind: 'copper_bar', quantity: 2 }],
      inventory: Array.from({ length: 12 }, (_, index) => ({ container: 'backpack' as const, index, itemKind: index % 2 ? 'wood' : 'apple', quantity: 3 })) });
    try {
      const canAccept = vi.spyOn(f.menus.controller.model, 'canAccept');
      const rebuilds = vi.spyOn(f.ui as unknown as { retainedFrame(): unknown }, 'retainedFrame');
      const model = (f.ui as unknown as { model: OverworldUiModel }).model;
      const context = createCanvas(480, 270).getContext('2d') as unknown as CanvasRenderingContext2D;
      // One production frame: a fresh model, then the window and the cursor pass.
      const frame = () => { f.ui.update({ ...model }); f.ui.draw(context, false); f.ui.drawCursorOverlay(context); };
      f.move(f.centre(f.slot('placeable', 1)));
      frame();
      const slots = f.root.entries().filter(({ element }) => element.props['binding'] !== undefined).length;
      expect(canAccept.mock.calls.length).toBeGreaterThan(0); expect(canAccept.mock.calls.length).toBeLessThanOrEqual(slots);
      canAccept.mockClear(); rebuilds.mockClear();
      for (let index = 0; index < 5; index++) frame();
      expect(canAccept).not.toHaveBeenCalled();
      // The retained slot set is rebuilt at most once per frame (a few frame lookups each), not once per slot lookup.
      expect(rebuilds.mock.calls.length).toBeLessThanOrEqual(5 * 6);
      // A different held item re-checks each slot once.
      f.ui.update({ ...model, cursorStack: { itemKind: 'wood', quantity: 4 } }); f.ui.draw(context, false);
      expect(canAccept.mock.calls.length).toBeGreaterThan(0); expect(canAccept.mock.calls.length).toBeLessThanOrEqual(slots);
    } finally { f.dispose(); }
  });
});

/** The containers as the authority loads them for a menu (world `loadOpenMenuInventory`): equipment restricted by the
 * equipment slots, an entity by its frame's panes overlaid with its object's own container rules, the rest free. */
function authorityContainers(model: OverworldUiModel, frameId: string | undefined): Record<string, ContainerSnapshot> {
  const inventory = new Map(model.inventory.map(item => [`${item.container}:${item.index}`, item]));
  const row = (container: string, count: number) => Array.from({ length: count }, (_, index) => { const item = inventory.get(`${container}:${index}`); return item ? { itemKind: item.itemKind, quantity: item.quantity } : null; });
  const containers: Record<string, ContainerSnapshot> = {
    hotbar: { id: 'hotbar', capacity: HOTBAR_SLOT_COUNT, slots: row('hotbar', HOTBAR_SLOT_COUNT) },
    backpack: { id: 'backpack', capacity: model.backpackSlotCapacity!, slots: row('backpack', model.backpackSlotCapacity!) },
    equipment: { id: 'equipment', capacity: EQUIPMENT_SLOT_COUNT, slots: row('equipment', EQUIPMENT_SLOT_COUNT), restrictions: EQUIPMENT_SLOT_RESTRICTIONS },
    crafting: { id: 'crafting', capacity: CRAFTING_SLOT_COUNT, slots: row('crafting', CRAFTING_SLOT_COUNT) },
  };
  const frame = frameId ? registry.frames.get(frameId) : undefined;
  if (frame) {
    const restrictions: Record<number, SlotRestriction> = { ...frameRestrictions(frame, registry) };
    const object = [...registry.objects.values()].find(definition => definition.components.frame?.ref === frame.id);
    for (const rule of object?.components.container?.restrictions ?? []) for (const slot of rule.slots) restrictions[slot] = { ...restrictions[slot], ...(rule.readOnly === undefined ? {} : { readOnly: rule.readOnly }) };
    const id = frame.presentation?.entityContainer === 'chest' ? 'chest' : 'placeable';
    const stored = new Map(((id === 'chest' ? model.openChestInventory : model.openPlaceableInventory) ?? []).map(item => [item.index, item]));
    const capacity = Math.max(16, ...stored.keys()) + 1;
    containers[id] = { id, capacity, slots: Array.from({ length: capacity }, (_, index) => { const item = stored.get(index); return item ? { itemKind: item.itemKind, quantity: item.quantity } : null; }), restrictions };
  }
  return containers;
}

describe('every kit drop verdict is the authority\'s click outcome (S3 review)', () => {
  const held = ['copper_ore', 'wood', 'helm', 'apple', 'pickaxe', 'copper_bar', 'watch', 'backpack'];
  const scenes: readonly { readonly name: string; readonly window: OverworldWindow; readonly model: Partial<OverworldUiModel> }[] = [
    { name: 'inventory: paper doll, an occupied restricted head, occupied backpack cells', window: 'inventory', model: {
      inventory: [{ container: 'equipment', index: 1, itemKind: 'helm', quantity: 1 }, { container: 'backpack', index: 0, itemKind: 'apple', quantity: 3 },
        { container: 'backpack', index: 1, itemKind: 'wood', quantity: 4 }, { container: 'hotbar', index: 2, itemKind: 'torch', quantity: 2 }] } },
    { name: 'furnace: role slots, an occupied input and a take-only output', window: 'content', model: { activeFrameId: 'frame:furnace',
      openPlaceableInventory: [{ index: 0, itemKind: 'copper_ore', quantity: 3 }, { index: 2, itemKind: 'copper_bar', quantity: 2 }] } },
    { name: 'press: two take-only outputs', window: 'content', model: { activeFrameId: 'frame:press', openPlaceableInventory: [{ index: 1, itemKind: 'must', quantity: 1 }] } },
    { name: 'chest: an unrestricted pane with occupied cells (swaps allowed)', window: 'chest', model: { activeFrameId: 'frame:chest',
      openChestInventory: [{ index: 0, itemKind: 'apple', quantity: 5 }, { index: 3, itemKind: 'pickaxe', quantity: 1 }] } },
  ];
  it.each(scenes)('$name', async ({ window, model: overrides }) => {
    for (const itemKind of held) {
      const cursor = { itemKind, quantity: 1 };
      const f = await fixture(window, { ...overrides, cursorStack: cursor });
      try {
        expect(f.ui.retainedInventoryActive).toBe(true);
        const model = (f.ui as unknown as { model: OverworldUiModel }).model, containers = authorityContainers(model, model.activeFrameId);
        const policy = itemPolicyResolver(registry);
        f.root.arrange();
        // On this small screen a machine window has its backpack behind a button.
        const bag = f.root.entries().find(({ element }) => element.kind === 'button' && element.label === 'Backpack')?.element;
        if (bag) { f.root.focus.set(bag, 'keyboard'); f.root.key({ key: 'Enter' }); f.root.arrange(); }
        const bound = f.root.entries().flatMap(({ element }) => { const ref = element.props['binding'] as { container: string; index: number } | undefined; return ref ? [{ element, ref }] : []; });
        expect(bound.length).toBeGreaterThan(10);
        let refusals = 0;
        for (const { element, ref } of bound) {
          if (!containers[ref.container] || ref.index >= containers[ref.container]!.capacity) continue;
          const result = clickContainerSlot(containers, cursor, { container: ref.container, index: ref.index, button: 'left' }, policy);
          const refused = !result.ok && result.code === 'slot_rejects_item';
          expect(uiSlotDropTarget(element), `${itemKind} over ${ref.container}/${ref.index}: ${result.ok ? result.outcome : result.code}`).toBe(refused ? 'refuse' : 'accept');
          if (refused) refusals++;
        }
        if (window !== 'chest') expect(refusals, itemKind).toBeGreaterThan(0);
      } finally { f.dispose(); }
    }
  });
});

// Owner decision 2026-09-28 ("ship as shown in mock"): the refused-drop flash is drawn again ABOVE the held stack for
// its 300ms, with the pointer arrow still on top. The oracle is the approval mock's own pipeline
// (slot-evidence/flash/zz-flash-render.test.ts.txt, renders 03-MOCK-flash-above-held-centred-t000/t150): the window,
// the held stack, the flash painter (render 02) over the refusing slot, then the pointer arrow.
describe('the refused-drop flash above the held stack (owner decision 2026-09-28)', () => {
  const mockFlash = (context: CanvasRenderingContext2D, art: UiKitArt, r: { x: number; y: number; width: number; height: number }, frame: 1 | 2) => {
    if (frame === 1) { context.save(); context.fillStyle = 'rgba(169, 54, 62, 0.45)'; context.fillRect(r.x + 3, r.y + 3, r.width - 6, r.height - 6); context.restore(); }
    paintUiSelector(context, art.skin.selector, 'deny', r, frame === 1 ? 1 : 0);
  };
  it.each([['centred', 0], ['centred', 150], ['corner', 0], ['corner', 150], ['centred', 320]] as const)('matches the approved mock with the pointer %s at t=%dms', async (where, t) => {
    let clock = 10_000; vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const f = await fixture('inventory', { cursorStack: { itemKind: 'arrow', quantity: 12 } });
    try {
      const art = await uiTestArt();
      const helm = f.slot('equipment', 1), r = helm.rect;
      const point = where === 'centred' ? f.centre(helm) : { x: r.x + 25, y: r.y + 28 };
      f.move(point);
      clock -= 80; f.ui.systemCursorDown(point); f.root.pointer({ type: 'down', point, pointerId: 1, button: 0 });
      clock += 80; f.root.pointer({ type: 'up', point, pointerId: 1, button: 0 });
      const release = clock; clock = release + t;
      const canvas = () => { const c = createCanvas(480, 270); return { c, x: c.getContext('2d') as unknown as CanvasRenderingContext2D }; };
      const drawCursor = (context: CanvasRenderingContext2D) => (f.ui as unknown as { drawCursor(context: CanvasRenderingContext2D): void }).drawCursor(context);
      const built = canvas(), oracle = canvas(), plain = canvas();
      f.ui.draw(built.x, false); f.ui.drawCursorOverlay(built.x);
      // The mock's pipeline: the window (with the slot's own flash), the held stack as shipped before this change (no
      // flash of its own: drawn after the flash has ended), the flash painter above it, then the pointer arrow.
      f.ui.draw(oracle.x, false); f.ui.draw(plain.x, false);
      clock = release + 1_000; f.menus.drawHeldStack(oracle.x, point, 480, 270); f.menus.drawHeldStack(plain.x, point, 480, 270); clock = release + t;
      if (t < 300) mockFlash(oracle.x, art, r, t < 150 ? 1 : 2);
      drawCursor(oracle.x); drawCursor(plain.x);
      expect(built.c.toBuffer('image/png').equals(oracle.c.toBuffer('image/png'))).toBe(true);
      // While it plays, the flash shows above the held stack: without it the picture differs.
      expect(built.c.toBuffer('image/png').equals(plain.c.toBuffer('image/png'))).toBe(t >= 300);
    } finally { f.dispose(); }
  });
});

// Uncapped Storage step 3 (wiki Roadmap/Uncapped Storage): a chest or stash bound with `entitySlots: all` shows its
// whole container, 256 slots at the ceiling, scrolling through a few dozen recycled slots, and every shown slot's drop
// verdict is the authority's.
describe('a 256-slot chest and stash (Uncapped Storage step 3)', () => {
  const CAPACITY = 256;
  const onlyFruit = { acceptedItems: ['item:apple', 'item:wood'] as `item:${string}`[] };
  const variant = (() => {
    const frames = new Map(registry.frames), objects = new Map(registry.objects);
    for (const id of ['frame:chest', 'frame:hearth_stash']) {
      const frame = registry.frames.get(id)!;
      // The shipped frames still list their slots (the switch waits for a client refresh); bind the whole container here.
      frames.set(id, { ...frame, panes: frame.panes.map(pane => 'entitySlots' in pane.bind ? { ...pane, restriction: onlyFruit, bind: { entitySlots: 'all' as const } } : pane) });
    }
    const chest = registry.objects.get('object:chest')!;
    objects.set('object:chest', { ...chest, components: { ...chest.components, container: { ...chest.components.container!, slotCount: CAPACITY } } });
    return { ...registry, frames, objects } as typeof registry;
  })();
  const scenes = [
    { name: 'chest', window: 'chest' as const, frameId: 'frame:chest' as const, container: 'chest', stored: 'openChestInventory' as const },
    { name: 'stash', window: 'content' as const, frameId: 'frame:hearth_stash' as const, container: 'stash', stored: 'openStashInventory' as const },
  ];
  it.each(scenes)('the $name scrolls through all 256 slots with bounded slots, and every drop verdict is the authority\'s', async scene => {
    const items = [{ index: 0, itemKind: 'apple', quantity: 5 }, { index: 130, itemKind: 'pickaxe', quantity: 1 }, { index: 255, itemKind: 'wood', quantity: 3 }];
    const restrictions = frameRestrictions(variant.frames.get(scene.frameId)!, variant, CAPACITY);
    expect(Object.keys(restrictions)).toHaveLength(CAPACITY);
    const policy = itemPolicyResolver(variant);
    for (const held of ['apple', 'pickaxe']) {
      const cursor = { itemKind: held, quantity: 1 };
      const f = await fixture(scene.window, { activeFrameId: scene.frameId, contentRegistry: variant, [scene.stored]: items, openEntityCapacity: CAPACITY, cursorStack: cursor });
      try {
        expect(f.ui.retainedInventoryActive).toBe(true);
        const stored = new Map(items.map(item => [item.index, item]));
        const containers: Record<string, ContainerSnapshot> = { [scene.container]: { id: scene.container, capacity: CAPACITY, restrictions,
          slots: Array.from({ length: CAPACITY }, (_, index) => { const item = stored.get(index); return item ? { itemKind: item.itemKind, quantity: item.quantity } : null; }) } };
        f.root.arrange();
        const area = f.root.entries().find(({ element }) => element.kind === 'scroll-area' && element.label === `${scene.container} slots`)!.element;
        expect(area.scroll.maxY).toBe(Math.ceil(CAPACITY / 5) * 33 - 2 - (4 * 33 - 2));
        const seen = new Set<number>();
        for (const y of [0, Math.round(area.scroll.maxY / 2), area.scroll.maxY]) {
          scrollUiElement(area, 0, y); f.root.arrange();
          const bound = f.root.entries().flatMap(({ element }) => { const ref = element.props['binding'] as { container: string; index: number } | undefined; return ref?.container === scene.container ? [{ element, ref }] : []; });
          expect(bound.length).toBeLessThanOrEqual(25);
          for (const { element, ref } of bound) {
            if (!element.visible) continue;
            seen.add(ref.index);
            const result = clickContainerSlot(containers, cursor, { container: scene.container, index: ref.index, button: 'left' }, policy);
            const refused = !result.ok && result.code === 'slot_rejects_item';
            expect(uiSlotDropTarget(element), `${held} over ${scene.container}/${ref.index}`).toBe(refused ? 'refuse' : 'accept');
          }
        }
        expect(seen.has(0) && seen.has(130) && seen.has(255)).toBe(true);
      } finally { f.dispose(); }
    }
  });

  it.each(scenes)('the $name picks up from its last slot through the host\'s gesture source', async scene => {
    const click = vi.fn().mockResolvedValue(undefined);
    const f = await fixture(scene.window, { activeFrameId: scene.frameId, contentRegistry: variant,
      [scene.stored]: [{ index: 255, itemKind: 'wood', quantity: 3 }], openEntityCapacity: CAPACITY }, { inventoryCursorClick: click });
    try {
      f.root.arrange();
      const area = f.root.entries().find(({ element }) => element.kind === 'scroll-area' && element.label === `${scene.container} slots`)!.element;
      scrollUiElement(area, 0, area.scroll.maxY); f.root.arrange();
      f.root.focus.set(f.slot(scene.container, 255), 'keyboard'); f.root.key({ key: 'Enter' });
      expect(click).toHaveBeenCalledExactlyOnceWith(scene.container, 255, 'left');
    } finally { f.dispose(); }
  });
});

// Uncapped Storage step 5 (wiki Roadmap/Uncapped Storage): the barrel's contents pane scrolls like a chest's once the
// barrel holds more cells than the nine its machine window draws, whether the frame lists its slots or binds the whole container, and
// keeps its sort button and restrictions. At today's 8 cells every place is drawn, three in a row.
describe('a barrel that outgrows its window (Uncapped Storage step 5)', () => {
  const COLUMNS = 3, ROWS = 3;
  /** The registry with the barrel holding `capacity` cells, its contents pane listing them or bound to them all. */
  function barrel(capacity: number, bind: 'listed' | 'all') {
    const frames = new Map(registry.frames), objects = new Map(registry.objects);
    const frame = registry.frames.get('frame:barrel')!;
    frames.set('frame:barrel', { ...frame, panes: frame.panes.map(pane => 'entitySlots' in pane.bind
      ? { ...pane, bind: { entitySlots: bind === 'all' ? 'all' as const : Array.from({ length: capacity }, (_, index) => index) } } : pane) });
    const object = registry.objects.get('object:barrel')!;
    objects.set('object:barrel', { ...object, components: { ...object.components, container: { ...object.components.container!, slotCount: capacity } } });
    return { ...registry, frames, objects } as typeof registry;
  }
  const placeable = (root: UiRoot) => root.entries().flatMap(({ element }) => {
    const ref = element.props['binding'] as { container: string; index: number } | undefined;
    return ref?.container === 'placeable' ? [{ element, ref }] : [];
  });
  const area = (root: UiRoot) => root.entries().find(({ element }) => element.kind === 'scroll-area' && element.label === 'placeable slots')?.element;
  const cases = [
    { capacity: 40, bind: 'listed' as const }, { capacity: 40, bind: 'all' as const },
    { capacity: 256, bind: 'listed' as const }, { capacity: 256, bind: 'all' as const },
  ];

  it.each(cases)('$capacity cells bound $bind scroll with bounded slots, and every drop verdict is the authority\'s', async ({ capacity, bind }) => {
    const variant = barrel(capacity, bind), last = capacity - 1;
    const items = [{ index: 0, itemKind: 'apple', quantity: 5 }, { index: Math.floor(capacity / 2), itemKind: 'pickaxe', quantity: 1 }, { index: last, itemKind: 'apple', quantity: 3 }];
    const restrictions = frameRestrictions(variant.frames.get('frame:barrel')!, variant, capacity);
    expect(Object.keys(restrictions)).toHaveLength(capacity);
    const policy = itemPolicyResolver(variant);
    for (const held of ['apple', 'pickaxe']) {
      const cursor = { itemKind: held, quantity: 1 };
      const f = await fixture('content', { activeFrameId: 'frame:barrel', contentRegistry: variant, activeFrameState: { sealed: false },
        openPlaceableInventory: items, openEntityCapacity: capacity, cursorStack: cursor });
      try {
        expect(f.ui.retainedInventoryActive).toBe(true);
        const stored = new Map(items.map(item => [item.index, item]));
        const containers: Record<string, ContainerSnapshot> = { placeable: { id: 'placeable', capacity, restrictions,
          slots: Array.from({ length: capacity }, (_, index) => { const item = stored.get(index); return item ? { itemKind: item.itemKind, quantity: item.quantity } : null; }) } };
        f.root.arrange();
        // The sort button stays, and the list shows three rows over a range covering every row.
        expect(f.root.entries().some(({ element }) => element.kind === 'button' && element.label === 'Sort')).toBe(true);
        const scroll = area(f.root)!;
        expect(scroll, 'barrel scroll area').toBeDefined();
        expect(scroll.rect.height).toBe(ROWS * 33 - 2);
        expect(scroll.scroll.maxY).toBe(Math.ceil(capacity / COLUMNS) * 33 - 2 - (ROWS * 33 - 2));
        const seen = new Set<number>();
        for (const y of [0, Math.round(scroll.scroll.maxY / 2), scroll.scroll.maxY]) {
          scrollUiElement(scroll, 0, y); f.root.arrange();
          const bound = placeable(f.root);
          expect(bound.length).toBeLessThanOrEqual((ROWS + 1) * COLUMNS);
          for (const { element, ref } of bound) {
            if (!element.visible) continue;
            seen.add(ref.index);
            const result = clickContainerSlot(containers, cursor, { container: 'placeable', index: ref.index, button: 'left' }, policy);
            const refused = !result.ok && result.code === 'slot_rejects_item';
            expect(uiSlotDropTarget(element), `${held} over placeable/${ref.index}`).toBe(refused ? 'refuse' : 'accept');
          }
        }
        expect(seen.has(0) && seen.has(Math.floor(capacity / 2)) && seen.has(last)).toBe(true);
      } finally { f.dispose(); }
    }
  });

  it.each(cases)('$capacity cells bound $bind page by keys and pick up from the last cell', async ({ capacity, bind }) => {
    const click = vi.fn().mockResolvedValue(undefined), last = capacity - 1;
    const f = await fixture('content', { activeFrameId: 'frame:barrel', contentRegistry: barrel(capacity, bind), activeFrameState: { sealed: false },
      openPlaceableInventory: [{ index: last, itemKind: 'apple', quantity: 3 }], openEntityCapacity: capacity }, { inventoryCursorClick: click });
    try {
      const focused = () => (f.root.focus.current?.props['binding'] as { index: number } | undefined)?.index;
      const press = (key: string) => { f.root.key({ key }); f.root.arrange(); };
      f.root.focus.set(f.slot('placeable', 0), 'keyboard');
      press('PageDown'); expect(focused()).toBe(ROWS * COLUMNS);
      expect(area(f.root)!.scroll.y).toBeGreaterThan(0);
      press('End'); expect(focused()).toBe(last);
      expect(area(f.root)!.scroll.y).toBe(area(f.root)!.scroll.maxY);
      press('Enter');
      expect(click).toHaveBeenCalledExactlyOnceWith('placeable', last, 'left');
      press('Home'); expect(focused()).toBe(0); expect(area(f.root)!.scroll.y).toBe(0);
      expect(placeable(f.root).length).toBeLessThanOrEqual((ROWS + 1) * COLUMNS);
    } finally { f.dispose(); }
  });

  it.each(['listed', 'all'] as const)('at today\'s 8 cells (bound %s) draws every cell, three in a row', async bind => {
    const f = await fixture('content', { activeFrameId: 'frame:barrel', contentRegistry: bind === 'all' ? barrel(8, 'all') : registry,
      activeFrameState: { sealed: false }, openPlaceableInventory: [{ index: 0, itemKind: 'apple', quantity: 4 }], openEntityCapacity: 8 });
    try {
      f.root.arrange();
      expect(area(f.root)).toBeUndefined();
      const bound = placeable(f.root);
      expect(bound.map(({ ref }) => ref.index).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      expect(bound.every(({ element }) => element.visible)).toBe(true);
      expect(new Set(bound.map(({ element }) => element.rect.x)).size).toBe(COLUMNS);
    } finally { f.dispose(); }
  });
});

// Uncapped Storage step 5 (wiki Roadmap/Uncapped Storage): the equipped bag alone sizes the backpack, with no 20-cell
// clamp. The inventory window's backpack pane lists every cell a 1,000-cell bag opens, keeps (4 + 1) x 5 slot nodes as
// it scrolls, and every shown slot's drop verdict is the authority's.
describe('a 1,000-slot bag in the inventory window (Uncapped Storage step 5)', () => {
  const CAPACITY = 1000;
  const bigBag = (() => {
    const bag = registry.items.get('item:backpack')!;
    return { ...registry, items: new Map(registry.items).set(bag.id, { ...bag, equip: { ...bag.equip!, inventoryCapacity: CAPACITY } }) } as typeof registry;
  })();
  const inventory: OverworldUiInventorySlot[] = [{ container: 'equipment', index: 4, itemKind: 'backpack', quantity: 1 }, { container: 'backpack', index: 0, itemKind: 'wood', quantity: 8 },
    { container: 'backpack', index: 500, itemKind: 'apple', quantity: 2 }, { container: 'backpack', index: 999, itemKind: 'wood', quantity: 3 }];
  const backpackSlots = (root: UiRoot) => root.entries().flatMap(({ element }) => {
    const ref = element.props['binding'] as { container: string; index: number } | undefined;
    return ref?.container === 'backpack' ? [{ element, ref }] : [];
  });
  const area = (root: UiRoot) => root.entries().find(({ element }) => element.kind === 'scroll-area' && element.label === 'backpack slots')!.element;

  it('scrolls to cell 999 with bounded slots, and every drop verdict is the authority\'s', async () => {
    const policy = itemPolicyResolver(bigBag);
    for (const held of ['apple', 'pickaxe']) {
      const cursor = { itemKind: held, quantity: 1 };
      const f = await fixture('inventory', { contentRegistry: bigBag, inventory, backpackSlotCapacity: CAPACITY, cursorStack: cursor });
      try {
        expect(f.ui.retainedInventoryActive).toBe(true);
        const stored = new Map(inventory.filter(row => row.container === 'backpack').map(row => [row.index, row]));
        const containers: Record<string, ContainerSnapshot> = { backpack: { id: 'backpack', capacity: CAPACITY,
          slots: Array.from({ length: CAPACITY }, (_, index) => { const item = stored.get(index); return item ? { itemKind: item.itemKind, quantity: item.quantity } : null; }) } };
        f.root.arrange();
        const scroll = area(f.root);
        expect(scroll.scroll.maxY).toBe(Math.ceil(CAPACITY / 5) * 33 - 2 - (4 * 33 - 2));
        const seen = new Set<number>();
        for (const y of [0, Math.round(scroll.scroll.maxY / 2), scroll.scroll.maxY]) {
          scrollUiElement(scroll, 0, y); f.root.arrange();
          const bound = backpackSlots(f.root);
          expect(bound.length).toBeLessThanOrEqual(25);
          for (const { element, ref } of bound) {
            if (!element.visible) continue;
            seen.add(ref.index);
            const result = clickContainerSlot(containers, cursor, { container: 'backpack', index: ref.index, button: 'left' }, policy);
            const refused = !result.ok && result.code === 'slot_rejects_item';
            expect(uiSlotDropTarget(element), `${held} over backpack/${ref.index}`).toBe(refused ? 'refuse' : 'accept');
          }
        }
        expect(seen.has(0) && seen.has(999) && !seen.has(1000)).toBe(true);
      } finally { f.dispose(); }
    }
  });

  it('clicks cell 999 through the host\'s gesture source, and grows the pane when a bigger bag is equipped', async () => {
    const click = vi.fn().mockResolvedValue(undefined);
    const f = await fixture('inventory', { contentRegistry: bigBag, inventory: inventory.filter(row => row.container !== 'equipment'), backpackSlotCapacity: 20 },
      { inventoryCursorClick: click });
    try {
      f.root.arrange();
      // A 20-cell bag: the pane shows the cells as before, and no slot for cell 20.
      expect(area(f.root).scroll.maxY).toBe(4 * 33 - 2 - (4 * 33 - 2));
      expect(backpackSlots(f.root).map(({ ref }) => ref.index)).toEqual(Array.from({ length: 20 }, (_, index) => index));
      // The bag is equipped while the window is open: the pane lists every cell it opens.
      f.ui.update({ ...f.model, inventory, backpackSlotCapacity: CAPACITY }); f.root.arrange();
      const scroll = area(f.root);
      expect(scroll.scroll.maxY).toBe(Math.ceil(CAPACITY / 5) * 33 - 2 - (4 * 33 - 2));
      scrollUiElement(scroll, 0, scroll.scroll.maxY); f.root.arrange();
      expect(backpackSlots(f.root).length).toBeLessThanOrEqual(25);
      f.root.focus.set(f.slot('backpack', 999), 'keyboard'); f.root.key({ key: 'Enter' });
      expect(click).toHaveBeenCalledExactlyOnceWith('backpack', 999, 'left');
    } finally { f.dispose(); }
  });
});
