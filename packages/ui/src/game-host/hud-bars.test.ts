import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAIN_HAND_SELECTED_SLOT } from '@orchard/sim';
import { barSlot } from '@orchard/sim/inventory-layout';
import type { UiKitArt } from '../kit/components/art.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import { createUiRecordingCanvas } from '../kit/runtime/recording-canvas.js';
import { GameHud, gameHudCharacterTop, gameHudFramesTop, type GameHudModel } from './hud.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const hosts: GameHud[] = [];
afterEach(() => { hosts.splice(0).forEach(host => host.dispose()); });
const spell = (name: string) => ({ itemKind: `spell:${name}`, quantity: 1 });
type Bars = NonNullable<GameHudModel['spellBars']>;
const bars = (over: Partial<Bars> = {}): Bars => ({ shown: 0, upper: 1, both: false, armedSlot: null, stacks: [{ slot: barSlot(1, 1), stack: spell('fire') }, { slot: barSlot(2, 0), stack: spell('rain') }], ...over });
const model = (spellBars?: Bars, over: Partial<GameHudModel> = {}): GameHudModel => ({ sessionKey: 'a', zone: { title: 'Orchard', onlineCount: 2 }, minimapTrackingEnabled: false,
  inventory: { hotbar: [{ index: 0, stack: { itemKind: 'wood', quantity: 3 } }], mainHand: { itemKind: 'stone_axe', quantity: 1 }, selectedSlot: 0, balanceBronze: 12n },
  player: { id: 'self', values: { health: 8000, maxHealth: 10000 } }, effects: [], ticksPerSecond: 20, controls: { build: true }, ...(spellBars ? { spellBars } : {}), ...over });
function fixture(width: number, height: number, first: GameHudModel) {
  const calls = { selectHotbar: vi.fn(), pressSpellSlot: vi.fn(), turnBar: vi.fn(), toggleInventory: vi.fn(), toggleCrafting: vi.fn(), openSystem: vi.fn(), openOnlinePlayers: vi.fn(), clearTarget: vi.fn() };
  const status = vi.fn<(index: number, bar: number) => null>(() => null);
  const host = new GameHud(art, calls, { itemLabel: stack => stack.itemKind, slotStatus: status, drawItem: vi.fn(), drawPlayerHead: vi.fn(), drawTargetPortrait: vi.fn(), drawMinimap: vi.fn(), drawMoon: vi.fn(), drawEffect: vi.fn() });
  hosts.push(host); host.resize(width, height); host.update(first); const root = host.roots.hotbarVitals;
  const find = (id: string) => { root.arrange(); return root.entries().find(({ element }) => element.id === id)?.element; };
  const seen = (id: string) => { const node = find(id); return node && node.clip.width > 0 && node.clip.height > 0 ? node : undefined; };
  const press = (id: string, part = .5) => { const { rect } = find(id)!, point = { x: rect.x + rect.width / 2, y: rect.y + rect.height * part }; for (const type of ['down', 'up'] as const) root.pointer({ type, point, pointerId: 1, button: 0 }); };
  const labels = (id: string) => find(id)!.children.map(slot => slot.label);
  return { host, calls, status, find, seen, press, labels };
}
const SWITCH = 'game.hud.bar-switch', LOWER = 'game.hud.hotbar', UPPER = 'game.hud.spell-bar';
const TOUCH = { touchControls: { enabled: true, preferences: { swapped: false, bottomOffset: 0 } } } as Partial<GameHudModel>;

describe('the spell bars on screen', () => {
  it('has no switch and no other place for anything while a character knows no spell', () => {
    const f = fixture(640, 360, model()); expect(f.seen(SWITCH)).toBeUndefined(); const before = f.find(LOWER)!.rect;
    f.host.update(model(bars())); expect(f.seen(SWITCH)).toBeDefined(); expect(f.find(LOWER)!.rect).toEqual(before);
  });
  it('shows one bar, and a press goes to the place of the bar shown', () => {
    const f = fixture(640, 360, model(bars())); expect(f.labels(LOWER)[0]).toMatch(/wood/u); expect(f.seen(`${UPPER}.slot.0`)).toBeUndefined();
    f.press(`${LOWER}.slot.1`); expect(f.calls.selectHotbar).toHaveBeenCalledExactlyOnceWith(1);
    f.host.update(model(bars({ shown: 1 }))); expect(f.labels(LOWER).slice(0, 2)).toEqual(['1 · Empty slot', '2 · spell:fire']);
    f.press(`${LOWER}.slot.1`); expect(f.calls.pressSpellSlot).toHaveBeenCalledExactlyOnceWith(barSlot(1, 1)); expect(f.calls.selectHotbar).toHaveBeenCalledTimes(1);
    f.host.update(model(bars({ shown: 2 }))); expect(f.labels(LOWER)[0]).toBe('1 · spell:rain');
  });
  it('turns with the upper and the lower half of the switch, and with the arrow keys', () => {
    const f = fixture(640, 360, model(bars())), root = f.host.roots.hotbarVitals;
    f.press(SWITCH, .2); f.press(SWITCH, .8); expect(f.calls.turnBar.mock.calls).toEqual([[-1], [1]]);
    root.focus.set(f.find(SWITCH)!); root.key({ key: 'ArrowDown' }); expect(f.calls.turnBar).toHaveBeenLastCalledWith(1);
  });
  it('never marks a place of a spell bar for the Main Hand, whose number is also the number of such a place', () => {
    expect(barSlot(1, 1)).toBe(MAIN_HAND_SELECTED_SLOT);
    const base = model(bars({ shown: 1 })), f = fixture(640, 360, { ...base, inventory: { ...base.inventory, selectedSlot: MAIN_HAND_SELECTED_SLOT } });
    const marked = () => f.find(LOWER)!.children.map(slot => slot.props['selected'] === true).indexOf(true);
    expect(marked()).toBe(-1); f.host.update(model(bars({ shown: 1, armedSlot: barSlot(1, 1) }))); expect(marked()).toBe(1);
    f.host.update(model(bars({ shown: 2, armedSlot: barSlot(1, 1) }))); expect(marked()).toBe(-1);
  });
  it('shows both bars by choice, the spell bar above, and lifts the frames by one bar', () => {
    const f = fixture(640, 360, model(bars({ both: true }))), lower = f.find(LOWER)!.rect, upper = f.find(UPPER)!.rect, frame = f.find('game.hud.character')!.rect;
    expect(f.host.twoBars).toBe(true); expect([upper.x, upper.height, upper.y + 33]).toEqual([lower.x, 31, lower.y]);
    expect(frame.y + frame.height + 4).toBe(upper.y); expect(f.find(SWITCH)!.rect.y).toBe(upper.y);
    expect(gameHudFramesTop(640, 360, true)).toBe(frame.y); expect(gameHudCharacterTop(640, 360) - gameHudCharacterTop(640, 360, true)).toBe(33);
    f.press(`${LOWER}.slot.0`); f.press(`${UPPER}.slot.1`);
    expect(f.calls.selectHotbar).toHaveBeenCalledExactlyOnceWith(0); expect(f.calls.pressSpellSlot).toHaveBeenCalledExactlyOnceWith(barSlot(1, 1));
  });
  it('keeps one bar on touch and in a narrow window, whatever the choice', () => {
    for (const f of [fixture(390, 844, model(bars({ both: true }), TOUCH)), fixture(844, 390, model(bars({ both: true }), TOUCH)), fixture(400, 270, model(bars({ both: true })))]) {
      expect(f.host.twoBars).toBe(false); expect(f.seen(`${UPPER}.slot.0`)).toBeUndefined();
    }
  });
  it.each([[390, 844], [844, 390], [320, 568], [667, 375], [568, 320]])('keeps the switch whole, clear of the bar and the purse, and large enough for a thumb at %ix%i', (width, height) => {
    const f = fixture(width, height, model(bars(), TOUCH)), at = f.find(SWITCH)!, bar = f.find(LOWER)!.rect, purse = f.seen('game.hud.purse')?.rect;
    expect(at.clip).toEqual(at.rect); expect(at.rect.x).toBeGreaterThanOrEqual(bar.x + bar.width); expect(at.rect.x + at.rect.width).toBeLessThanOrEqual(width);
    expect(at.rect.width).toBeGreaterThanOrEqual(26); expect(at.rect.height).toBeGreaterThanOrEqual(48);
    if (purse && purse.y + purse.height > at.rect.y && purse.y < at.rect.y + at.rect.height) expect(purse.x).toBeGreaterThanOrEqual(at.rect.x + at.rect.width);
  });
  it('finds the place and the arrow under a point, for a spell that is carried', () => {
    const f = fixture(640, 360, model(bars({ shown: 2, both: true, upper: 2 }))), middle = (id: string, part = .5) => { const { rect } = f.find(id)!; return { x: rect.x + rect.width / 2, y: rect.y + rect.height * part }; };
    expect(f.host.hotbarSlotAt(middle(`${LOWER}.slot.3`))).toBe(3); expect(f.host.hotbarSlotAt(middle(`${UPPER}.slot.3`))).toBe(barSlot(2, 3));
    expect([f.host.barStepAt(middle(SWITCH, .2)), f.host.barStepAt(middle(SWITCH, .8)), f.host.barStepAt({ x: 1, y: 1 })]).toEqual([-1, 1, null]);
  });
  it('asks for the state of a spell with its bar', () => {
    const f = fixture(640, 360, model(bars({ shown: 1 }))), canvas = createUiRecordingCanvas(640, 360); f.host.draw(canvas.context, 'hotbarVitals');
    expect(f.status).toHaveBeenCalledWith(1, 1); expect(canvas.balanced).toBe(true);
  });
});
