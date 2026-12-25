import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiModel } from './overworld-ui.js';
import type { UiSkin } from './skin.js';
import type { PixelUi } from './pixel-ui.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import type { UiKitArt } from './kit/components/art.js';
import type { UiRoot } from './kit/runtime/root.js';
import { GameUiRuntime } from './game-host/runtime.js';
import { setUiFailurePolicy, uiFailurePolicy } from './kit/runtime/failure-policy.js';
import { runtimePlayerAppearanceCatalog } from '@orchard/sim';
import type { CharacterScreenModel } from './character-screen.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null }); });
afterAll(() => vi.unstubAllGlobals());
const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach(dispose => dispose()));
function callbacks(): OverworldUiCallbacks {
  const noop = vi.fn();
  return {
    selectHotbar: noop, setTimeFraction: noop, shiftDay: noop, cycleWeather: noop,
    cycleWindDirection: noop, toggleLightingEffects: noop,
    setQuestPinned: noop, abandonQuest: noop, setAudioVolume: noop, setAudioBackground: noop,
    signOut: noop, quitToTitle: noop, exitDelve: noop,
    toggleFullscreen: noop, checkForClientUpdate: noop, applyClientUpdate: noop,
    toggleOnlinePlayers: noop, moveInventoryItem: noop, quickMoveInventoryItem: noop,
    quickMoveAllInventoryItems: noop, distributeInventoryItem: noop,
    inventoryCursorClick: noop, sortInventoryContainer: noop, inventoryCursorQuickCraft: noop,
    inventoryCursorPickupAll: noop, inventoryCursorSwapHotbar: noop, dropInventoryCursor: noop,
    throwMenuItem: noop, returnInventoryCursor: noop, craftInventoryRecipe: noop,
    ghostFillCraftingRecipe: noop, closeChest: noop, closePlaceable: noop, closeCrafting: noop,
    frameAction: noop,
  };
}

const appearance = { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' } as const;
const catalog = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!;
function character(): CharacterScreenModel {
  return { playerId: 'self', displayName: 'Mara', appearance, appearanceCatalog: catalog,
    baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resolvedAttributes: { str: 12, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    health: 8000, maxHealth: 10000, mana: 5000, maxMana: 10000, vigour: 9000, maxVigour: 10000,
    tracks: [{ track: 'combat', experience: 9007199254740993n }], effects: [{ kind: 'rested', name: 'Rested', seconds: 372 }],
    equipment: [] };
}

function fixture() {
  const handlers = { ...callbacks(), setAppearance: vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>().mockResolvedValue(undefined) };
  const ui = new OverworldUi({} as UiSkin, {} as PixelUi, { avatar: art.pixel.panel, missing: art.pixel.panel }, handlers);
  let model: OverworldUiModel = { width: 800, height: 600, connected: true, playerCount: 1, selectedSlot: 0,
    inventory: [], hasBackpack: true, audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'SPRING 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto', prompt: null, toast: null,
    contentRegistry: bootstrapContentRegistry(), character: character() };
  ui.update(model); const roots = ui.enableRetainedCharacter(art), runtime = new GameUiRuntime();
  for (const window of ['character', 'statistics'] as const) runtime.register({ id: window, root: roots[window], priority: 500,
    active: () => ui.openWindow === window && ui.retainedCharacterActive && !ui.blockingUpdatePromptVisible, blocking: () => true });
  cleanup.push(() => { runtime.dispose(); ui.disposeRetainedCharacter(); });
  return { ui, roots, runtime, handlers, update(next: Partial<OverworldUiModel>) { model = { ...model, ...next }; ui.update(model); } };
}
function element(root: UiRoot, id: string) { root.arrange(); const node = root.entries().find(entry => entry.element.id === id)?.element; expect(node, id).toBeDefined(); return node!; }
function point(root: UiRoot, id: string) { const node = element(root, id); root.focus.set(node); root.arrange(); expect(node.clip.height).toBe(node.rect.height); return { x: node.clip.x + node.clip.width / 2, y: node.clip.y + node.clip.height / 2 }; }
const hair = 'look.hairKind.quiff';
function openLooks(f: ReturnType<typeof fixture>) { f.ui.openWindow = 'character'; f.roots.character.focus.set(element(f.roots.character, 'book.tab.look')); f.runtime.key({ key: 'Enter' }); }
it('routes appearance once through the real parent and cancels old view captures on close and reconnect', () => {
  const f = fixture(); openLooks(f); const p = point(f.roots.character, hair);
  f.runtime.pointer({ type: 'down', point: p, pointerId: 1, button: 0 }); expect(f.handlers.setAppearance).not.toHaveBeenCalled();
  f.runtime.pointer({ type: 'up', point: p, pointerId: 1, button: 0 }); expect(f.handlers.setAppearance).toHaveBeenCalledOnce();
  f.runtime.key({ key: 'Enter', repeat: true }); expect(f.handlers.setAppearance).toHaveBeenCalledOnce();
  f.ui.pointerDown(p, 0); f.ui.pointerUp(p, 0); expect(f.handlers.setAppearance).toHaveBeenCalledOnce();
  f.runtime.pointer({ type: 'down', point: p, pointerId: 2, button: 0 }); f.update({ connected: false }); f.update({ connected: true });
  f.runtime.pointer({ type: 'up', point: p, pointerId: 2, button: 0 }); expect(f.handlers.setAppearance).toHaveBeenCalledOnce();
  f.runtime.key({ key: 'Escape' }); expect(f.ui.openWindow).toBeNull();
});
it('retains the rejecting transport contract and follows external appearance authority', async () => {
  const f = fixture(); const next = { ...appearance, hairKind: 'crest' };
  f.update({ character: { ...character(), appearance: next } }); openLooks(f);
  f.roots.character.focus.set(element(f.roots.character, hair)); f.handlers.setAppearance.mockRejectedValueOnce(new Error('rejected'));
  f.runtime.key({ key: 'Enter' }); expect(f.handlers.setAppearance).toHaveBeenLastCalledWith({ ...next, hairKind: 'quiff' });
  await Promise.resolve(); f.runtime.key({ key: 'Enter' }); expect(f.handlers.setAppearance).toHaveBeenLastCalledWith({ ...next, hairKind: 'quiff' });
});
it('preserves parent shortcuts, shared navigation and compact bounds without legacy outer chrome', () => {
  const f = fixture(); f.ui.openWindow = 'character'; f.runtime.key({ key: 'k' }); expect(f.ui.openWindow).toBe('skills');
  f.ui.openWindow = 'character';
  f.roots.character.focus.set(element(f.roots.character, 'book.tab.skills')); f.runtime.key({ key: 'Enter' }); expect(f.ui.openWindow).toBe('skills');
  // A profession leads to its own tree.
  f.ui.openWindow = 'character'; f.roots.character.focus.set(element(f.roots.character, 'character.profession.farming')); f.runtime.key({ key: 'Enter' }); expect(f.ui.openWindow).toBe('skills');
  for (const window of ['character', 'statistics'] as const) {
    f.ui.openWindow = window; f.update({ width: 320, height: 180 }); const root = f.roots[window];
    const host = element(root, `game.${window}.host`); expect(host.rect.x).toBeGreaterThanOrEqual(0); expect(host.rect.y).toBeGreaterThanOrEqual(0); expect(host.rect.x + host.rect.width).toBeLessThanOrEqual(320); expect(host.rect.y + host.rect.height).toBeLessThanOrEqual(180);
    const canvas = createCanvas(320, 180); (f.ui as unknown as { drawWindow(ctx: CanvasRenderingContext2D, name: string): void }).drawWindow(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, window);
    f.runtime.key({ key: 'i' }); expect(f.ui.openWindow).toBe('inventory');
  }
  f.ui.openWindow = 'statistics'; f.roots.statistics.focus.set(element(f.roots.statistics, 'book.tab.character')); f.runtime.key({ key: 'Enter' }); expect(f.ui.openWindow).toBe('character');
});
it('draws the Records chapter when a statistic arrives twice for the same subject (BUG-063)', () => {
  const f = fixture();
  // The same statistic and subject in two subscription rows: the ledger shows one line, with the larger value.
  f.update({ statistics: { statistics: [
    { statisticKind: 'appearance_changes', subjectKind: '', value: 3n },
    { statisticKind: 'time_played', subjectKind: '', value: 400n },
    { statisticKind: 'appearance_changes', subjectKind: '', value: 5n },
  ] } });
  f.ui.openWindow = 'statistics';
  const root = f.roots.statistics; root.arrange();
  const records = root.entries().filter(entry => entry.element.id === 'statistics.record:appearance_changes:');
  expect(records).toHaveLength(1);
  expect(records[0]!.element.props['value']).toBe('5');
  const canvas = createCanvas(800, 600);
  (f.ui as unknown as { drawWindow(ctx: CanvasRenderingContext2D, name: string): void }).drawWindow(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 'statistics');
  f.runtime.key({ key: 'Escape' }); expect(f.ui.openWindow).toBeNull();
});
it('keeps a broken retained view a hard error in tests and development (BUG-066)', () => {
  expect(uiFailurePolicy()).toBe('throw');
  const f = fixture();
  const screen = (f.ui as unknown as { statisticsScreen: { update(): void } }).statisticsScreen;
  screen.update = () => { throw new Error('Duplicate UI id: statistics.record:appearance_changes:'); };
  expect(() => { f.ui.openWindow = 'statistics'; f.update({}); }).toThrow('Duplicate UI id');
});
it('contains a broken retained view in production: the frame, Escape and the other windows keep working (BUG-063, BUG-066)', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const policy = setUiFailurePolicy('contain');
  try {
    const f = fixture();
    // Any kit invariant failure inside the Records view (the owner's was a duplicate UI id).
    const broken = () => { throw new Error('Duplicate UI id: statistics.record:appearance_changes:'); };
    const screen = (f.ui as unknown as { statisticsScreen: { update(): void; draw(): void } }).statisticsScreen;
    screen.update = broken; screen.draw = broken;
    f.roots.statistics.arrange = broken;
    expect(() => { f.ui.openWindow = 'statistics'; }).not.toThrow();
    expect(() => f.update({})).not.toThrow();
    const canvas = createCanvas(800, 600);
    expect(() => (f.ui as unknown as { drawWindow(ctx: CanvasRenderingContext2D, name: string): void })
      .drawWindow(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 'statistics')).not.toThrow();
    // Keys routed to the broken host fall through to the game, so Escape still closes the window.
    expect(f.runtime.key({ key: 'Escape' })).toBe(false);
    expect(f.ui.handleKeyDown('Escape', false)).toBe(true);
    expect(f.ui.openWindow).toBeNull();
    // Reported once per view and error, not every frame.
    const reports = errors.mock.calls.filter(call => String(call[0]).includes('statistics') || String(call[0]).includes('character'));
    expect(reports.length).toBeGreaterThan(0);
    f.update({}); f.ui.openWindow = 'statistics'; f.update({});
    expect(errors.mock.calls.filter(call => String(call[0]).includes('statistics') || String(call[0]).includes('character')).length).toBe(reports.length);
    f.ui.openWindow = 'character';
    expect(element(f.roots.character, 'game.character.host').kind).toBeDefined();
  } finally { errors.mockRestore(); setUiFailurePolicy(policy); }
});
