import { vi } from 'vitest';
import { bootstrapContentRegistry, type ItemStack } from '@orchard/sim';
import { OverworldUi, type OverworldUiCallbacks, type OverworldUiItemArt, type OverworldUiModel, type OverworldWindow } from '../overworld-ui.js';
import type { UiSkin } from '../skin.js';
import type { PixelUi } from '../pixel-ui.js';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiElement } from '../kit/runtime/element.js';
import type { UiRootPointer } from '../kit/runtime/input.js';

/** The real inventory windows of the game without a world: every answer of the host is a spy. */
export function callbacks(): OverworldUiCallbacks {
  return {
    selectHotbar: vi.fn(),
    placeSpell: vi.fn(),
    setFollowedSpellTrail: vi.fn(),
    setTimeFraction: vi.fn(),
    shiftDay: vi.fn(),
    cycleWeather: vi.fn(),
    cycleWindDirection: vi.fn(),
    toggleLightingEffects: vi.fn(),
    toggleCellarOrePreview: vi.fn(),
    setQuestPinned: vi.fn(),
    abandonQuest: vi.fn(),
    setAppearance: vi.fn(),
    purchaseSkillNode: vi.fn(),
    resetSkillTree: vi.fn(),
    dismissSkillPointNotice: vi.fn(),
    setAudioVolume: vi.fn(),
    setAudioBackground: vi.fn(),
    setNameplatesVisible: vi.fn(),
    setLightingModel: vi.fn(),
    setLightingQuality: vi.fn(),
    signOut: vi.fn(),
    quitToTitle: vi.fn(),
    exitDelve: vi.fn(),
    toggleFullscreen: vi.fn(),
    checkForClientUpdate: vi.fn(),
    applyClientUpdate: vi.fn(),
    toggleOnlinePlayers: vi.fn(),
    manageHomesteadMember: vi.fn(),
    moveInventoryItem: vi.fn(),
    quickMoveInventoryItem: vi.fn(),
    quickMoveAllInventoryItems: vi.fn(),
    distributeInventoryItem: vi.fn(),
    inventoryCursorClick: vi.fn(),
    sortInventoryContainer: vi.fn(),
    inventoryCursorQuickCraft: vi.fn(),
    inventoryCursorPickupAll: vi.fn(),
    inventoryCursorSwapHotbar: vi.fn(),
    dropInventoryCursor: vi.fn(),
    throwMenuItem: vi.fn(),
    returnInventoryCursor: vi.fn(),
    craftInventoryRecipe: vi.fn(),
    ghostFillCraftingRecipe: vi.fn(),
    closeCrafting: vi.fn(),
    closeChest: vi.fn(),
    closePlaceable: vi.fn(),
    frameAction: vi.fn(),
  };
}

const registry = bootstrapContentRegistry();
export function fixture(window: OverworldWindow = 'inventory', overrides: Partial<OverworldUiModel> = {}, paint?: { skin: UiSkin; fonts: PixelUi }) {
  const handlers = callbacks();
  const ui = new OverworldUi(paint?.skin ?? {} as UiSkin, paint?.fonts ?? {} as PixelUi, {} as OverworldUiItemArt, handlers);
  let model: OverworldUiModel = { width: 800, height: 600, connected: true, playerCount: 1, selectedSlot: 0,
    inventory: [{ container: 'backpack', index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: true, backpackSlotCapacity: 20,
    contentRegistry: registry, activeFrameId: window === 'chest' ? 'frame:chest' : window === 'barrel' ? 'frame:barrel' : undefined,
    activeFrameState: { sealed: false }, knownRecipeIds: ['planks'],
    audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto', prompt: null, toast: null,
    ...overrides };
  ui.update(model); ui.openWindow = window;
  const root = ui.enableRetainedInventory({} as UiKitArt);
  const slot = (container: string, index: number): UiElement => {
    root.arrange();
    const node = root.entries().find(({ element }) => {
      const ref = element.props['binding'] as { container: string; index: number } | undefined;
      return ref?.container === container && ref.index === index;
    })?.element;
    if (!node) throw new Error(`Missing kit slot ${container}/${index}`);
    return node;
  };
  const point = (node: UiElement) => ({ x: node.rect.x + node.rect.width / 2, y: node.rect.y + node.rect.height / 2 });
  const pointer = (type: UiRootPointer['type'], node: UiElement, extra: Partial<UiRootPointer> = {}) => root.pointer({ type,
    point: point(node), pointerId: 1, button: 0, ...extra });
  const click = (node: UiElement, extra: Partial<UiRootPointer> = {}) => { pointer('down', node, extra); pointer('up', node, extra); };
  return { ui, root, handlers, slot, point, pointer, click,
    update(next: Partial<OverworldUiModel>) { model = { ...model, ...next }; ui.update(model); },
    dispose() { ui.disposeRetainedInventory(); } };
}
export function cursor(ui: OverworldUi): ItemStack | null | undefined {
  return (ui as unknown as { optimisticMenuCursor: ItemStack | null | undefined }).optimisticMenuCursor;
}
