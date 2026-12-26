import { createCanvas } from '@napi-rs/canvas';
import { bootstrapContentRegistry, SKILL_NODE_DEFINITIONS } from '@orchard/sim';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as pixelUi from '../../pixel-ui.js';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiModel } from '../../overworld-ui.js';
import { DEFAULT_TOUCH_CONTROL_PREFERENCES } from '../../touch-control-layout.js';
import type { PixelUi } from '../../pixel-ui.js';
import type { UiSkin } from '../../skin.js';
import { uiTestArt } from '../lab/testing/art.js';
import type { UiKitArt } from './art.js';
import { uiButton } from './button.js';
import { uiContentFrame } from './content-frame.js';
import { uiCraftingFrame } from './crafting-frame.js';
import { uiZoneHeader } from './hud-chrome.js';
import { paintUiHudPlaque } from './hud-game.js';
import { uiPlayerHotbar } from './inventory-panel.js';
import { uiFlex } from './layout.js';
import { uiQuestTracker } from './quest-tracker.js';
import { uiSettings } from './settings.js';
import { uiSkills } from './skills/chapter.js';
import { uiTrade } from './trade.js';
import { uiWindow } from './window.js';
import { uiFixed } from '../layout/box.js';
import { UiRoot } from '../runtime/root.js';

let art: UiKitArt;
beforeAll(async () => {
  art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1), querySelector: () => null });
});
afterAll(() => vi.unstubAllGlobals());

function noopCallbacks(): OverworldUiCallbacks {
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

describe('mobile game UI visual and touch interaction pass', () => {
  it('stretches compact HUD text plaques to fit their rect while keeping square icon plaques on slot chrome', () => {
    const canvas = createCanvas(200, 40);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    paintUiHudPlaque(ctx, art, { x: 4, y: 4, width: 120, height: 16 }, {});
    const alphaAt = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
    // Stretched text plaque paints opaque button chrome across the full 120x16 rect.
    expect(alphaAt(10, 12)).toBeGreaterThan(200);
    expect(alphaAt(64, 12)).toBeGreaterThan(200);
    expect(alphaAt(118, 12)).toBeGreaterThan(200);
    expect(alphaAt(130, 12)).toBe(0);
    expect(alphaAt(64, 24)).toBe(0);

    ctx.clearRect(0, 0, 200, 40);
    paintUiHudPlaque(ctx, art, { x: 4, y: 4, width: 28, height: 31 }, { icon: 'hud.gear' });
    // Square icon plaque stays inside its 28x31 slot rect and renders the gear icon.
    expect(alphaAt(18, 19)).toBeGreaterThan(200);
    expect(alphaAt(40, 19)).toBe(0);
  });

  it('steps down the narrow phone zone banner font so WILLOWHARBOUR renders without truncation', () => {
    const fit = vi.spyOn(pixelUi, 'fitPixelText');
    try {
      const root = new UiRoot({ art, scale: 1 });
      root.resize(320, 568);
      const header = uiZoneHeader({ title: 'Willowharbour', onlineCount: 4, layout: { width: uiFixed(180) } });
      root.mount(header);
      root.arrange();
      const canvas = createCanvas(320, 60);
      root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D);
      const match = fit.mock.calls.findIndex(([text]) => text === 'Willowharbour');
      expect(match).toBeGreaterThanOrEqual(0);
      expect(fit.mock.results[match]?.value).toBe('Willowharbour');
      root.dispose();
    } finally {
      fit.mockRestore();
    }
  });

  it('wraps a 10-slot window hotbar into a balanced 5x2 grid on narrow 320px phones and 10x1 on wider viewports', () => {
    const root = new UiRoot({ art, scale: 1 });
    const hotbar = uiPlayerHotbar({ container: 'hotbar', selected: () => 0 });
    const win = uiWindow({ title: 'Inventory', footer: hotbar, children: [uiFlex({ width: uiFixed(120), height: uiFixed(20) })] });
    root.mount(win);

    root.resize(320, 568);
    root.arrange();
    expect(hotbar.props['columns']).toBe(5);
    const rowYs320 = new Set(hotbar.children.map(slot => slot.rect.y));
    expect(rowYs320.size).toBe(2);

    root.resize(568, 320);
    root.arrange();
    expect(hotbar.props['columns']).toBe(10);
    const rowYs568 = new Set(hotbar.children.map(slot => slot.rect.y));
    expect(rowYs568.size).toBe(1);
    root.dispose();
  });

  it('places touch slot actions above side-by-side chest panes on 568x320 landscape with no empty left void', () => {
    const registry = bootstrapContentRegistry();
    const chestDef = registry.frames.get('frame:chest')!;
    const slotActions = uiFlex({ id: 'chest.slot-actions', direction: 'row', gap: 4, shrink: 0 }, [
      uiButton({ label: 'Stack', size: 'sm' }),
      uiButton({ label: 'Split', size: 'sm' }),
      uiButton({ label: 'Move', size: 'sm' }),
    ]);
    const frame = uiContentFrame({
      definition: chestDef,
      aliases: { entity: 'chest', backpack: 'backpack', hotbar: 'hotbar' },
      registry: { items: registry.items, processes: registry.processes },
      slotActions,
    });
    const root = new UiRoot({ art, scale: 1 });
    root.resize(568, 320);
    root.mount(frame);
    root.arrange();

    const contents = root.entries().find(e => e.element.id === 'pane:contents')!.element;
    const backpack = root.entries().find(e => e.element.id === 'pane:backpack')!.element;
    expect(slotActions.rect.y + slotActions.rect.height).toBeLessThanOrEqual(contents.rect.y);
    expect(contents.rect.y).toBe(backpack.rect.y);
    expect(backpack.rect.x).toBeGreaterThan(contents.rect.x + contents.rect.width);
    expect(frame.rect.width).toBeLessThan(568);
    root.dispose();
  });

  it('sizes the buttons of the bench and Offer stack for touch taps', () => {
    const registry = bootstrapContentRegistry();
    const craftingDef = registry.frames.get('frame:crafting')!;
    const root = new UiRoot({ art, scale: 1 });
    root.resize(320, 568);
    const crafting = uiCraftingFrame({
      definition: craftingDef,
      aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' },
      registry: { items: registry.items, processes: registry.processes },
      slotActions: uiFlex({ direction: 'row', gap: 4 }, [uiButton({ label: 'Stack', size: 'sm' })]),
      crafting: { recipes: [], selected: null, pattern: [], output: null },
      onRecipe: vi.fn(),
      onRecipeFilter: vi.fn(),
      onCraft: vi.fn(),
    });
    // The game draws a machine window at twice the size on a phone, and a finger's reach adds the rest of 44.
    root.mount(crafting); root.setZoom(2); crafting.setCraftingViewport(160, 284, true);
    root.arrange(); root.arrange();
    const press = (id: string) => { const { rect } = root.entries().find(({ element }) => element.id === id)!.element, point = { x: (rect.x + rect.width / 2) * root.zoom, y: (rect.y + rect.height / 2) * root.zoom };
      for (const type of ['down', 'up'] as const) root.pointer({ type, point, button: 0, pointerId: 1, pointerType: 'touch' }); root.arrange(); root.arrange(); };
    const large = (label: string) => expect(root.entries().find(e => e.element.kind === 'button' && e.element.label === label)!.element.rect.height * root.zoom, label).toBeGreaterThanOrEqual(28);
    large('Lay out by hand'); press('crafting.by-hand');
    for (const label of ['Make', 'Backpack', 'Recipes']) large(label);
    root.dispose();

    const tradeRoot = new UiRoot({ art, scale: 1 });
    tradeRoot.resize(320, 568);
    const selfId = { toHexString: () => 'self' };
    const peerId = { toHexString: () => 'peer' };
    const trade = uiTrade({
      model: {
        contentRegistry: registry,
        identityHex: 'self',
        requesterName: 'Mara',
        recipientName: 'Toby',
        walletBronze: 1000n,
        inventorySlots: [],
        offers: [],
        session: {
          id: 't1', requester: selfId, recipient: peerId, state: 'active',
          requesterAccepted: false, recipientAccepted: false, requesterBronze: 0n, recipientBronze: 0n,
          revision: 1n, createdTick: 0n,
        },
      },
      callbacks: {
        acceptRequest: vi.fn(), declineRequest: vi.fn(), cancel: vi.fn(),
        offerItem: vi.fn(), removeItem: vi.fn(), offerBronze: vi.fn(), setAccepted: vi.fn(),
      },
    });
    tradeRoot.mount(trade);
    tradeRoot.arrange();
    const offerStack = tradeRoot.entries().find(e => e.element.id === 'trade.quantity')!.element;
    // The button stays compact; the room a finger may miss it by makes up the rest of 44.
    expect(offerStack.rect.height).toBeGreaterThanOrEqual(18);
    expect(tradeRoot.input.touchReach).toBeGreaterThanOrEqual(44);
    tradeRoot.dispose();
  });

  it('pins Settings Back in view at 568x320 and omits keyboard-only hints in touch mode', () => {
    const onBack = vi.fn();
    const settings = uiSettings({
      model: { touchControls: true, audioVolumes: { master: 0.8, music: 0.7, sfx: 0.5 }, nameplatesVisible: true },
      onVolume: vi.fn(), onMute: vi.fn(), onBackground: vi.fn(),
      onNameplates: vi.fn(), onLighting: vi.fn(), onBack,
    });
    const root = new UiRoot({ art, scale: 1 });
    root.resize(568, 320);
    settings.setSettingsViewport(568, 320);
    root.mount(settings);
    root.arrange();

    const back = root.entries().find(e => e.element.id === 'settings.back')!.element;
    expect(back.clip).toEqual(back.rect);
    expect(back.rect.height).toBe(36);
    expect(root.entries().some(e => String(e.element.props['text'] ?? '').includes('Pressing N'))).toBe(false);

    // Tap Back with touch to confirm it triggers immediately without scrolling.
    const pt = { x: back.rect.x + back.rect.width / 2, y: back.rect.y + back.rect.height / 2 };
    root.pointer({ type: 'down', point: pt, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    root.pointer({ type: 'up', point: pt, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    expect(onBack).toHaveBeenCalledOnce();
    root.dispose();
  });

  it('renders a clean single-line summary in a compact 38px quest tracker without slicing objectives', () => {
    const drawText = vi.spyOn(pixelUi, 'drawOutlinedPixelText');
    try {
      const root = new UiRoot({ art, scale: 1 });
      root.resize(568, 320);
      const tracker = uiQuestTracker({
        entries: [{ id: 'q1', title: 'Willowharbour Supper', complete: false, objectives: ['3/3 Catch river fish', '1/3 Deliver crate'] }],
        layout: { width: uiFixed(170), height: uiFixed(38) },
      });
      root.mount(tracker);
      root.arrange();
      const canvas = createCanvas(200, 60);
      root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D);
      const texts = drawText.mock.calls.map(call => call[2]);
      expect(texts).toContain('Quests');
      expect(texts.some(t => t.startsWith('- '))).toBe(false);
      root.dispose();
    } finally {
      drawText.mockRestore();
    }
  });

  it('names the open track of the skill window once, with its points', () => {
    const root = new UiRoot({ art, scale: 1 });
    root.resize(320, 568);
    const skills = uiSkills({
      track: 'explorer',
      model: {
        nodes: SKILL_NODE_DEFINITIONS,
        tracks: [{ track: 'explorer', experience: 1200n, spentPoints: 0, bonusPoints: 2, respecCount: 0 }],
        ranks: [],
        balanceBronze: 0n,
      },
      purchase: vi.fn(),
      reset: vi.fn(),
    });
    root.mount(skills);
    root.arrange();
    const labels = root.entries().map(({ element }) => element.label);
    expect(labels.filter(label => label.startsWith('Journeyman, level'))).toHaveLength(2);
    // What to do is plain from the page: only the buttons say it, for those who hear them.
    expect(root.entries().some(({ element }) => element.kind !== 'button' && /tree|Select a skill|Choose a skill/.test(element.label))).toBe(false);
    root.dispose();
  });

  it('supports touch-only HUD -> System -> Settings -> Back -> Close navigation across all phone orientations', () => {
    const registry = bootstrapContentRegistry();
    const handlers = noopCallbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, { avatar: art.pixel.panel, missing: art.pixel.panel }, handlers);
    const hudRoots = ui.enableRetainedHud(art);
    const systemRoot = ui.enableRetainedSystem(art);

    let model: OverworldUiModel = {
      interactionSessionKey: 'touch-nav',
      width: 320, height: 568, connected: true, touchControls: true,
      touchControlPreferences: DEFAULT_TOUCH_CONTROL_PREFERENCES,
      playerCount: 2, trackedQuestCount: 1, zoneName: 'Willowharbour',
      selectedSlot: 0, balanceBronze: 1000n, inventory: [], hasBackpack: true,
      contentRegistry: registry, audioVolumes: { master: 0.8, music: 0.7, sfx: 0.5 },
      canAdministerWorld: false, dateLabel: 'Spring 4', timeLabel: '14:20', timeFraction: 0.5,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    };

    const tapElement = (root: UiRoot, id: string) => {
      root.arrange();
      const el = root.entries().find(e => e.element.id === id)?.element;
      expect(el, `${id} at ${model.width}x${model.height}`).toBeDefined();
      expect(el!.clip, `${id} unclipped at ${model.width}x${model.height}`).toEqual(el!.rect);
      const point = { x: el!.rect.x + el!.rect.width / 2, y: el!.rect.y + el!.rect.height / 2 };
      root.pointer({ type: 'down', point, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
      root.pointer({ type: 'up', point, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0 });
    };

    for (const [width, height] of [[320, 568], [568, 320], [390, 844], [844, 390]] as const) {
      model = { ...model, width, height };
      ui.openWindow = null;
      ui.update(model);

      // Open System Menu from HUD gear button
      tapElement(hudRoots.hotbarVitals, 'game.hud.system');
      expect(ui.openWindow).toBe('system');

      // Open Settings from System Menu
      tapElement(systemRoot, 'game-menu.settings');
      expect(ui.openWindow).toBe('settings');

      // Tap pinned Back button to return to System Menu
      tapElement(systemRoot, 'settings.back');
      expect(ui.openWindow).toBe('system');

      // Tap Close / Resume plaque to return to Overworld HUD
      tapElement(systemRoot, 'game.menu.close');
      expect(ui.openWindow).toBeNull();
    }

    ui.disposeRetainedHud();
    ui.disposeRetainedSystem();
  });
});
