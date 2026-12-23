import { createCanvas } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, HOTBAR_SLOT_COUNT, MAIN_HAND_SELECTED_SLOT, spellBook, type Spell } from '@orchard/sim';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiItemArt, type OverworldUiModel } from './overworld-ui.js';
import { SpellHand, spellLabel, spellOfKind, spellStack, type SpellBarEntry } from './spell-bar.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import type { UiElement } from './kit/runtime/element.js';
import type { UiRoot } from './kit/runtime/root.js';
import type { UiSkin } from './skin.js';

afterEach(() => { vi.unstubAllGlobals(); });
const { spells } = spellBook(bootstrapContentRegistry());
const known: readonly SpellBarEntry[] = ([['fire', 1], ['rain', 3], ['wisp', -1]] as const).map(([spell, slot]) => ({ spell, slot, row: spells.get(spell)! }));

describe('SpellHand', () => {
  it('shows a move at once and falls back when the server refuses it', async () => {
    let refuse = () => {};
    const hand = new SpellHand(() => new Promise<void>((_, reject) => { refuse = () => reject(new Error('no_room_for_item')); }));
    hand.update(known);
    hand.place('wisp', 1);
    expect([hand.at(1), hand.at(3), hand.known()[0]!.slot]).toEqual(['wisp', 'rain', -1]);
    refuse(); await Promise.resolve(); await Promise.resolve();
    expect([hand.at(1), hand.known()[2]!.slot]).toEqual(['fire', -1]);
  });
  it('swaps two spells, and lets other windows carry and place one', () => {
    const send = vi.fn(() => new Promise<void>(() => {})), hand = new SpellHand(send, point => point.x < 0 ? null : point.x);
    hand.update(known);
    hand.place('rain', 1);
    expect([hand.at(1), hand.at(3)]).toEqual(['rain', 'fire']);
    hand.take('wisp'); expect(hand.dropAt({ x: -1, y: 0 })).toBe(false); expect(hand.held).toBeNull();
    hand.take('wisp'); expect(hand.dropAt({ x: 5, y: 0 })).toBe(true);
    expect(send.mock.calls).toEqual([['rain', 1], ['wisp', 5]]);
    expect(hand.putOnBar('wisp', () => false, 9)).toBe(false);
  });
  it('forgets a held spell the character no longer knows', () => {
    const hand = new SpellHand(vi.fn()); hand.update(known); hand.take('fire'); hand.update(known.slice(1)); expect(hand.held).toBeNull();
  });
  it('names a spell and its Mana, and never mistakes an item for one', () => {
    expect(spellLabel(known[0]!.row)).toBe('Firebolt · 12 Mana');
    expect([spellLabel(spells.get('frost_shard')!, 'Charged Dust'), spellLabel(spells.get('ward')!, 'Moon Powder')])
      .toEqual(['Frost Shard · 14 Mana · 1 Charged Dust for 20 casts', 'Ward · 20 Mana · 1 Moon Powder']);
    expect([spellOfKind(spellStack('fire').itemKind), spellOfKind('wood'), spellOfKind(undefined)]).toEqual(['fire', null, null]);
  });
});

async function fixture(overrides: Partial<OverworldUiModel> = {}) {
  const art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null });
  const calls = { placeSpell: vi.fn<(spell: Spell, slot: number) => Promise<void>>(() => new Promise(() => {})), selectHotbar: vi.fn(), inventoryCursorClick: vi.fn(), inventoryCursorSwapHotbar: vi.fn(), quickMoveInventoryItem: vi.fn(), dropInventoryCursor: vi.fn() };
  const handlers = new Proxy(calls, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] ?? vi.fn() }) as unknown as OverworldUiCallbacks;
  const icon = art.pixel.panel;
  const itemArt = new Proxy({}, { get: (_target, key) => typeof key === 'string' ? icon : undefined }) as OverworldUiItemArt;
  const ui = new OverworldUi({ skillIcons: { magic_fire_mastery: icon, magic_rain_mastery: icon, magic_wisp_mastery: icon } } as unknown as UiSkin, art.pixel, itemArt, handlers);
  let model = { width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0, touchControls: false,
    inventory: [{ container: 'hotbar', index: 0, itemKind: 'axe', quantity: 1 }, { container: 'backpack', index: 0, itemKind: 'wood', quantity: 8 }],
    hasBackpack: true, backpackSlotCapacity: 20, contentRegistry: bootstrapContentRegistry(), spells: known,
    activeFrameState: {}, knownRecipeIds: [], audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'SPRING 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto', prompt: null, toast: null, ...overrides } as OverworldUiModel;
  ui.update(model);
  const update = (next: Partial<OverworldUiModel>) => { model = { ...model, ...next }; ui.update(model); };
  return { ui, art, calls, update };
}
async function inventory(overrides: Partial<OverworldUiModel> = {}) {
  const f = await fixture(overrides);
  f.ui.openWindow = 'inventory';
  const root: UiRoot = f.ui.enableRetainedInventory(f.art);
  const centre = (container: string, index: number) => {
    root.arrange();
    const node = root.entries().find(({ element }: { element: UiElement }) => { const ref = element.props['binding'] as { container: string; index: number } | undefined; return ref?.container === container && ref.index === index; })?.element;
    if (!node) throw new Error(`Missing slot ${container}/${index}`);
    return { x: Math.round(node.rect.x + node.rect.width / 2), y: Math.round(node.rect.y + node.rect.height / 2) };
  };
  type Point = { x: number; y: number };
  const send = (type: 'down' | 'move' | 'up', point: Point, shiftKey = false) => { f.ui.systemCursorMove(point); root.pointer({ type, point, pointerId: 1, button: type === 'move' ? -1 : 0, shiftKey }); };
  const click = (point: Point, shiftKey = false) => { send('down', point, shiftKey); send('up', point, shiftKey); };
  const drag = (from: Point, to: Point) => { send('down', from); send('move', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }); send('move', to); send('up', to); };
  return { ...f, root, centre, click, drag, hover: (point: Point) => send('move', point), dispose: () => f.ui.disposeRetainedInventory() };
}

describe('spells on the hotbar', () => {
  it('shows items and spells on the HUD bar without a window, and one press goes to the one callback', async () => {
    const f = await fixture({ spells: [{ ...known[0]!, lack: 'mana' }, { ...known[1]!, cooldown: { fraction: 0.5, seconds: 2 } }, known[2]!], armedSpell: 'rain' });
    const root = f.ui.enableRetainedHud(f.art, () => {}).hotbarVitals; root.arrange();
    const slots = root.entries().find(({ element }) => element.id === 'game.hud.hotbar')!.element.children;
    expect([0, 1, 2, 3].map(index => f.ui.barSpell(index))).toEqual([null, 'fire', null, 'rain']);
    expect(slots.map(slot => slot.props['selected'] === true)).toEqual(slots.map((_, index) => index === 3));
    expect(slots[0]!.label).toMatch(/Axe/u); expect(slots[1]!.label).toMatch(/Firebolt/u);
    const p = { x: slots[1]!.rect.x + 8, y: slots[1]!.rect.y + 8 };
    root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 }); root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 });
    expect(f.calls.selectHotbar).toHaveBeenCalledExactlyOnceWith(1);
    f.update({ armedSpell: null });
    expect(root.entries().find(({ element }) => element.id === 'game.hud.hotbar')!.element.children[0]!.props['selected']).toBe(true);
    f.ui.disposeRetainedHud();
  });
  it('drags a spell from the known spells to a slot, along the bar, and off it', async () => {
    const f = await inventory();
    try {
      f.drag(f.centre('spells', 2), f.centre('hotbar', 6));
      expect(f.calls.placeSpell.mock.calls).toEqual([['wisp', 6]]); expect(f.ui.barSpell(6)).toBe('wisp');
      f.drag(f.centre('hotbar', 6), f.centre('hotbar', 7));
      expect(f.calls.placeSpell).toHaveBeenLastCalledWith('wisp', 7);
      f.drag(f.centre('hotbar', 1), { x: 2, y: 2 });
      expect(f.calls.placeSpell).toHaveBeenLastCalledWith('fire', -1); expect(f.ui.spellHand.held).toBeNull();
      expect(f.calls.inventoryCursorClick).not.toHaveBeenCalled(); expect(f.calls.dropInventoryCursor).not.toHaveBeenCalled();
    } finally { f.dispose(); }
  });
  it('swaps a spell with an item, and the item shows where the spell was at once', async () => {
    const f = await inventory();
    try {
      f.drag(f.centre('hotbar', 1), f.centre('hotbar', 0));
      expect(f.calls.placeSpell.mock.calls).toEqual([['fire', 0]]);
      expect([f.ui.barSpell(0), f.ui.barSpell(1)]).toEqual(['fire', null]);
      f.hover(f.centre('hotbar', 1)); expect(f.ui.tooltipText()).toMatch(/Axe/u);
    } finally { f.dispose(); }
  });
  it('moves spells with Shift-click, digit keys and Q', async () => {
    const f = await inventory();
    try {
      f.click(f.centre('spells', 2), true); expect(f.calls.placeSpell.mock.calls).toEqual([['wisp', 2]]);
      f.hover(f.centre('hotbar', 1)); f.ui.handleKeyDown('Digit6', false); expect(f.calls.placeSpell).toHaveBeenLastCalledWith('fire', 5);
      f.hover(f.centre('hotbar', 5)); f.ui.handleKeyDown('KeyQ', false); expect(f.calls.placeSpell).toHaveBeenLastCalledWith('fire', -1);
      f.hover(f.centre('hotbar', 0)); f.ui.handleKeyDown('Digit4', false); expect(f.calls.placeSpell).toHaveBeenLastCalledWith('rain', 0);
      expect(f.calls.inventoryCursorSwapHotbar).not.toHaveBeenCalled();
    } finally { f.dispose(); }
  });
  it('lets a player place an item on a spell, and never sends a spell as an item', async () => {
    const f = await inventory();
    try {
      const now = performance.now(), clock = vi.spyOn(performance, 'now').mockReturnValue(now);
      f.click(f.centre('backpack', 0));
      clock.mockReturnValue(now + 1000); // a separate click, not a double-click
      f.click(f.centre('hotbar', 1)); clock.mockRestore();
      expect(f.calls.inventoryCursorClick.mock.calls.map(call => call.slice(0, 2))).toEqual([['backpack', 0], ['hotbar', 1]]);
      expect(f.ui.barSpell(1)).toBeNull();
      expect(JSON.stringify(Object.values(f.calls).filter(call => call !== f.calls.placeSpell).map(call => call.mock.calls))).not.toContain('spell:');
    } finally { f.dispose(); }
  });
  it('never takes the Main Hand selection for a hotbar slot', async () => {
    const f = await fixture({ selectedSlot: MAIN_HAND_SELECTED_SLOT });
    f.ui.enableRetainedHud(f.art, () => {});
    expect(f.ui.barSpell(MAIN_HAND_SELECTED_SLOT)).toBeNull();
    const cells = (f.ui as unknown as { itemSlots: { made(container: string): Iterable<{ index: number }> } }).itemSlots;
    expect(Math.max(...[...cells.made('hotbar')].map(({ index }) => index))).toBeLessThan(HOTBAR_SLOT_COUNT);
    f.ui.disposeRetainedHud();
  });
  it('gives the skill window one call to put a spell on the first free slot', async () => {
    const f = await fixture();
    expect(f.ui.putSpellOnBar('wisp')).toBe(true); expect(f.calls.placeSpell).toHaveBeenCalledExactlyOnceWith('wisp', 2);
  });
});
