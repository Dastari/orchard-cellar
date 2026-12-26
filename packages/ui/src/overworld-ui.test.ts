import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, bootstrapContentRegistry, runtimePlayerAppearanceCatalog, SKILL_NODE_DEFINITIONS, BACKPACK_SLOT_COUNT, CHEST_STORAGE_CAPACITY, CHEST_STORAGE_COLUMNS, CHEST_STORAGE_ROWS, MAIN_HAND_EQUIPMENT_INDEX, MAIN_HAND_SELECTED_SLOT, EQUIPMENT_SLOTS, HOTBAR_SLOT_COUNT } from '@orchard/sim';
import type { PixelUi } from './pixel-ui.js';
import {
  DEVELOPER_TABS,
  ONLINE_PLAYER_LIST_BOTTOM_PADDING,
  ONLINE_PLAYER_IDLE_THRESHOLD_MINUTES,
  OverworldUi,
  SETTINGS_TABS,
  SYSTEM_MENU_TITLE,
  onlinePlayerIdleMinutes,
  onlinePlayerListLabel,
  nextHomesteadMemberRole,
  onlinePlayerListCloseButtonRect,
  onlinePlayerListFrameHeight,
  offlineNameplateFrameAt,
  overworldUiLayout,
  pwaUpdatePromptLayout,
  processorCountdownLabel,
  hotbarReticleRect,
  hasEquippedWatch,
  isInterfaceVisibilityToggle,
  itemIconAnimation,
  overworldItemArtwork,
  overworldItemDefinition,
  overworldItemMaxStack,
  effectStatusAsset,
  nameplateRect,
  slotStackLabelPosition,
  slotDurabilityBarRect,
  timeIsShown,
  watchFace,
  watchStatusLabel,
  lightingSettingsMode,
  type OverworldUiCallbacks,
  type OverworldUiItemArt,
  type OverworldUiLayout,
} from './overworld-ui.js';
import type { UiSkin } from './skin.js';
import { RIBBON_TEXT_TOP_OFFSET, ribbonWidth } from './ribbon.js';
import { uiSlotIconRect } from './kit/components/inventory.js';
import type { UiKitArt } from './kit/components/art.js';
import type { ItemSlotTable } from './item-slot.js';
import type { SkillTreeModel } from './skill-tree-ui.js';


/** The kit crafting window's result slot (every inventory window is the kit's, BUG-067 / item slot S9). */
function kitCraftResult(ui: OverworldUi) {
  const root = ui.retainedInventoryRoot!; root.arrange();
  const node = root.entries().find(entry => entry.element.label === 'Craft result')!.element;
  const point = { x: node.rect.x + node.rect.width / 2, y: node.rect.y + node.rect.height / 2 };
  const press = (shiftKey = false) => { root.pointer({ type: 'down', point, pointerId: 1, button: 0, shiftKey }); root.pointer({ type: 'up', point, pointerId: 1, button: 0, shiftKey }); };
  const hover = () => { root.pointer({ type: 'move', point, pointerId: 1, button: 0 }); return ui.tooltipText(); };
  return { root, node, point, press, hover };
}

describe('homestead member role controls', () => {
  it('cycles invite roles before returning to revoked', () => {
    expect([null, 'guest', 'worker', 'builder'].map((role) => nextHomesteadMemberRole(
      role as null | 'guest' | 'worker' | 'builder',
    ))).toEqual(['guest', 'worker', 'builder', null]);
  });
});

describe('authored effect presentation', () => {
  it('shows the spell above the portrait for every authored spell effect (BUG-268)', () => {
    const registry = bootstrapContentRegistry();
    const spells = new Map([...registry.spells.values()].map(spell => [spell.effect, spell.icon]));
    const skillIcons = Object.fromEntries([...spells.values()].map(id => [id, { id }]));
    const skin = { skillIcons, selectorNeutral: {} } as unknown as UiSkin;
    const checked: string[] = [];
    for (const effect of registry.effects.values()) {
      const kind = effect.id.slice('effect:'.length), icon = spells.get(kind);
      if (icon === undefined) continue;
      checked.push(kind);
      expect.soft(effectStatusAsset(skin, kind), kind).toBe(skillIcons[icon]);
    }
    expect(checked).toEqual(expect.arrayContaining(['warm_breeze', 'fair_wind']));
  });

  it('uses a neutral icon for unknown effect slugs', () => {
    const skin = {
      effectWinded: { id: 'winded' }, effectOrchardTea: { id: 'tea' },
      effectFruitfulEnergy: { id: 'fruit' }, effectWellRested: { id: 'rested' },
      selectorNeutral: { id: 'neutral' },
    } as unknown as UiSkin;
    expect(effectStatusAsset(skin, 'winded')).toBe(skin.effectWinded);
    expect(effectStatusAsset(skin, 'orchard_tea')).toBe(skin.effectOrchardTea);
    expect(effectStatusAsset(skin, 'fruitful_energy')).toBe(skin.effectFruitfulEnergy);
    expect(effectStatusAsset(skin, 'well_rested')).toBe(skin.effectWellRested);
    expect(effectStatusAsset(skin, 'moonlit_focus')).toBe(skin.selectorNeutral);
  });
});

function callbacks(): OverworldUiCallbacks {
  return {
    selectHotbar: vi.fn(),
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
  };
}

function retainedSkillModel(): SkillTreeModel {
  return { nodes: SKILL_NODE_DEFINITIONS, tracks: [{ track: 'explorer', experience: 10000n, spentPoints: 0, bonusPoints: 1, respecCount: 0 }], ranks: [], balanceBronze: 100n };
}

describe('overworld retained UI layout', () => {
  it('marks players idle only after ten complete minutes and formats the roster suffix', () => {
    const nowMillis = 1_000_000;
    const nowMicros = BigInt(nowMillis) * 1_000n;
    const thresholdMicros = BigInt(ONLINE_PLAYER_IDLE_THRESHOLD_MINUTES) * 60_000_000n;
    expect(onlinePlayerIdleMinutes(nowMicros - thresholdMicros, nowMillis)).toBeNull();
    expect(onlinePlayerIdleMinutes(nowMicros - thresholdMicros - 1n, nowMillis)).toBe(10);
    expect(onlinePlayerIdleMinutes(nowMicros - 12n * 60_000_000n, nowMillis)).toBe(12);
    expect(onlinePlayerIdleMinutes(0n, nowMillis)).toBeNull();
    expect(onlinePlayerListLabel({ displayName: 'Toby', self: false, idleMinutes: 12 }))
      .toBe('Toby  (idle 12 min)');
    expect(onlinePlayerListLabel({ displayName: 'Toby', self: true, idleMinutes: 12 }))
      .toBe('Toby  (you)  (idle 12 min)');
  });

  it('uses Z as a non-repeating full-interface toggle', () => {
    expect(isInterfaceVisibilityToggle('KeyZ', false)).toBe(true);
    expect(isInterfaceVisibilityToggle('KeyZ', true)).toBe(false);
    expect(isInterfaceVisibilityToggle('KeyX', false)).toBe(false);
    expect(isInterfaceVisibilityToggle('KeyZ', false, true)).toBe(false);
  });

  it('deep-links P to Character, K to Skills, and L to the Quest Log', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    expect(ui.handleKeyDown('KeyP', false)).toBe(true);
    expect(ui.openWindow).toBe('character');
    expect(ui.handleKeyDown('KeyP', false)).toBe(true);
    expect(ui.openWindow).toBeNull();
    expect(ui.handleKeyDown('KeyK', false)).toBe(true);
    expect(ui.openWindow).toBe('skills');
    expect(ui.handleKeyDown('KeyL', false)).toBe(true);
    expect(ui.openWindow).toBe('quests');
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBeNull();
  });

  it('opens rewards with O and preserves an in-flight collection across close and reopen', async () => {
    let resolveClaim!:()=>void;
    const handlers={...callbacks(),claimOutdoorReward:vi.fn(()=>new Promise<void>(resolve=>{resolveClaim=resolve;}))};
    const ui=new OverworldUi({} as UiSkin,{} as PixelUi,{} as OverworldUiItemArt,handlers);
    const model={width:480,height:270,connected:true,playerCount:1,selectedSlot:0,inventory:[],hasBackpack:false,
      audioVolumes:{master:1,music:1,sfx:1},canAdministerWorld:false,dateLabel:'Spring 1',timeLabel:'06:00',timeFraction:0,
      raining:false,weatherMode:'auto' as const,prompt:null,toast:null,
      outdoorRewards:[{id:'claim',title:'Ash shore',experience:24,valid:true,items:[]}],outdoorRewardCount:1};
    ui.update(model);ui.handleKeyDown('KeyO',false);expect(ui.openWindow).toBe('outdoor-rewards');
    ui.handleKeyDown('Enter',false);await Promise.resolve();
    ui.handleKeyDown('Escape',false);ui.update(model);expect(ui.openWindow).toBeNull();
    ui.handleKeyDown('KeyO',false);ui.update(model);ui.handleKeyDown('Enter',false);await Promise.resolve();
    expect(handlers.claimOutdoorReward).toHaveBeenCalledTimes(1);
    resolveClaim();for(let i=0;i<5;i++)await Promise.resolve();
    ui.handleKeyDown('Enter',false);await Promise.resolve();expect(handlers.claimOutdoorReward).toHaveBeenCalledTimes(1);
  });

  it('routes a chosen shore through the ferry window and closes after departure',async()=>{
    const travelHearthFerry=vi.fn().mockResolvedValue(undefined);
    const ui=new OverworldUi({} as UiSkin,{} as PixelUi,{} as OverworldUiItemArt,{...callbacks(),travelHearthFerry});
    ui.update({width:480,height:270,connected:true,playerCount:1,selectedSlot:0,inventory:[],hasBackpack:false,
      audioVolumes:{master:1,music:1,sfx:1},canAdministerWorld:false,dateLabel:'Spring 1',timeLabel:'06:00',timeFraction:0,
      raining:false,weatherMode:'auto',prompt:null,toast:null,
      contentRegistry:buildContentRegistry(bootstrapContentRows()).registry});
    ui.openFerry('orchard');expect(ui.openWindow).toBe('ferry');
    // The first shore on the board, by its number.
    expect(ui.handleKeyDown('Digit1',false)).toBe(true);
    for(let i=0;i<6;i++)await Promise.resolve();
    expect(travelHearthFerry).toHaveBeenCalledWith('orchard','willowharbour');expect(ui.openWindow).toBeNull();
  });
  it('opens the notified skill tree when clicked and provides a separate dismiss target', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const roots = ui.enableRetainedCharacter({} as UiKitArt);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
      skills: retainedSkillModel(),
      skillPointNotice: { track: 'farming', points: 1 },
    });
    const notice = ui.skillPointNoticeLayout()!;
    expect(ui.pointerDown({ x: notice.frame.x + 4, y: notice.frame.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('skills');
    expect(ui.activeSkillTrack).toBe('farming');
    expect(roots.skills.entries().some(({ element }) => element.id === 'skills.track.farming' && element.props['selected'] === true)).toBe(true);
    expect(handlers.dismissSkillPointNotice).toHaveBeenCalledOnce();

    ui.openWindow = null;
    vi.mocked(handlers.dismissSkillPointNotice!).mockClear();
    expect(ui.pointerDown({ x: notice.dismiss.x + 4, y: notice.dismiss.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBeNull();
    expect(handlers.dismissSkillPointNotice).toHaveBeenCalledOnce();
    ui.disposeRetainedCharacter();
  });

  it('opens the notified tree with the existing K keyboard shortcut', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const roots = ui.enableRetainedCharacter({} as UiKitArt);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
      skills: retainedSkillModel(),
      skillPointNotice: { track: 'combat', points: 1 },
    });
    expect(ui.handleKeyDown('KeyK', false)).toBe(true);
    expect(ui.openWindow).toBe('skills');
    expect(ui.activeSkillTrack).toBe('combat');
    expect(roots.skills.entries().some(({ element }) => element.id === 'skills.track.combat' && element.props['selected'] === true)).toBe(true);
    expect(handlers.dismissSkillPointNotice).toHaveBeenCalledOnce();
    ui.disposeRetainedCharacter();
  });

  it('switches the shared character frame between character, skills, and statistics tabs', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    const roots = ui.enableRetainedCharacter({} as UiKitArt);
    ui.update({
      width: 800, height: 500, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
      statistics: { statistics: [] }, skills: retainedSkillModel(),
      character: {
        playerId: 'self', displayName: 'Farmer', appearance: { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' },
        appearanceCatalog: runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!,
        baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resolvedAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        health: 100, maxHealth: 100, mana: 100, maxMana: 100, vigour: 100, maxVigour: 100, tracks: [], effects: [], equipment: [],
      },
    });
    ui.openWindow = 'character';
    const tab = roots.character.entries().find(({ element }) => element.id === 'book.tab.statistics')!.element;
    roots.character.focus.set(tab); roots.character.arrange();
    const point = { x: tab.clip.x + tab.clip.width / 2, y: tab.clip.y + tab.clip.height / 2 };
    expect(roots.character.pointer({ type: 'down', point, button: 0, pointerId: 1 })).toBe(true);
    expect(ui.openWindow).toBe('character');
    expect(roots.character.pointer({ type: 'up', point, button: 0, pointerId: 1 })).toBe(true);
    expect(ui.openWindow).toBe('statistics');
    expect(ui.handleKeyDown('KeyK', false)).toBe(true);
    expect(ui.openWindow).toBe('skills');
    expect(ui.retainedCharacterActive).toBe(true);
    ui.disposeRetainedCharacter();
  });

  it('cancels retained skill custody on parent disconnect and keeps navigation on the real root', () => {
    const handlers = callbacks(), ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const roots = ui.enableRetainedCharacter({} as UiKitArt), root = roots.skills;
    const model = { width: 640, height: 400, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0, raining: false, weatherMode: 'auto' as const,
      prompt: null, toast: null, skills: retainedSkillModel() };
    ui.update(model); ui.openSkillTrack('explorer');
    const node = (id: string) => { root.arrange(); const element = root.entries().find(entry => entry.element.id === id)?.element; expect(element, id).toBeDefined(); return element!; };
    const press = (id: string) => { root.focus.set(node(id)); root.key({ key: 'Enter' }); root.arrange(); };
    press('skill:measured_stride'); const button = node('skills.learn'); root.focus.set(button); root.arrange();
    const point = { x: button.clip.x + button.clip.width / 2, y: button.clip.y + button.clip.height / 2 };
    root.pointer({ type: 'down', point, button: 0, pointerId: 1, pointerType: 'touch' });
    ui.update({ ...model, connected: false }); expect(ui.retainedCharacterActive).toBe(false);
    ui.update(model); expect(ui.retainedCharacterActive).toBe(true);
    root.pointer({ type: 'up', point, button: 0, pointerId: 1, pointerType: 'touch' }); expect(handlers.purchaseSkillNode).not.toHaveBeenCalled();
    press('skill:measured_stride'); press('skills.learn'); expect(handlers.purchaseSkillNode).toHaveBeenCalledExactlyOnceWith('measured_stride');
    root.key({ key: 'Enter', repeat: true }); expect(handlers.purchaseSkillNode).toHaveBeenCalledOnce();
    root.key({ key: 'l' }); expect(ui.openWindow).toBe('quests'); expect(ui.retainedCharacterActive).toBe(false);
    ui.openWindow = 'skills'; root.key({ key: 'Escape' }); expect(ui.openWindow).toBeNull();
    expect(roots.skills).toBe(root); ui.disposeRetainedCharacter();
  });

  it('uses the authored closed chest animation for chest slot icons', () => {
    expect(itemIconAnimation('chest')).toBe('chest');
    expect(itemIconAnimation('barrel')).toBe('closed');
    expect(itemIconAnimation('furnace')).toBe('off');
    expect(itemIconAnimation('wood')).toBe('base');
  });

  it('uses arbitrary active authored item presentation and stacking', () => {
    const source = buildContentRegistry(bootstrapContentRows()).registry.items.get('item:wood')!;
    const moonLedger = {
      ...source,
      id: 'item:moon_ledger' as const,
      displayName: 'Moon Ledger',
      icon: { ...source.icon, animation: 'moonlit' },
      quality: 'epic' as const,
      maxStack: 17,
    };
    const registry = buildContentRegistry([
      { id: moonLedger.id, kind: moonLedger.kind, json: moonLedger },
    ]).registry;

    expect(overworldItemDefinition('moon_ledger', registry)).toMatchObject({
      displayName: 'Moon Ledger', quality: 'epic', maxStack: 17,
    });
    expect(overworldItemMaxStack('moon_ledger', registry)).toBe(17);
    expect(itemIconAnimation('moon_ledger', registry)).toBe('moonlit');
  });

  it('updates retained slot admission from each active item registry revision', () => {
    const source = buildContentRegistry(bootstrapContentRows()).registry.items.get('item:wood')!;
    const moonAmulet = {
      ...source,
      id: 'item:moon_amulet' as const,
      tags: [...source.tags, 'gear.neck'],
    };
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    const updateWith = (contentRegistry: ReturnType<typeof buildContentRegistry>['registry']) => ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, contentRegistry,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const equipment = [(ui as unknown as { itemSlots: ItemSlotTable }).itemSlots.slot('equipment', 0)];

    updateWith(buildContentRegistry([
      { id: moonAmulet.id, kind: moonAmulet.kind, json: moonAmulet },
    ]).registry);
    expect(equipment[0]!.accepts('moon_amulet')).toBe(true);

    updateWith(buildContentRegistry([
      { id: moonAmulet.id, kind: moonAmulet.kind, json: { ...moonAmulet, tags: source.tags } },
    ]).registry);
    expect(equipment[0]!.accepts('moon_amulet')).toBe(false);

    updateWith(buildContentRegistry([
      { id: moonAmulet.id, kind: moonAmulet.kind, json: { ...moonAmulet, retired: true } },
    ]).registry);
    expect(equipment[0]!.accepts('moon_amulet')).toBe(false);
  });

  it('fails closed for retired or missing live items without reviving bootstrap presentation', () => {
    const source = buildContentRegistry(bootstrapContentRows()).registry.items.get('item:wood')!;
    const retiredRegistry = buildContentRegistry([
      { id: source.id, kind: source.kind, json: { ...source, retired: true } },
    ]).registry;
    const missingRegistry = buildContentRegistry([]).registry;

    for (const registry of [retiredRegistry, missingRegistry]) {
      expect(overworldItemDefinition('wood', registry)).toBeNull();
      expect(overworldItemMaxStack('wood', registry)).toBe(0);
      expect(itemIconAnimation('wood', registry)).toBe('base');
    }

    expect(overworldItemDefinition('wood')).toMatchObject({ displayName: 'Wood', quality: 'common' });
    expect(overworldItemMaxStack('wood')).toBeGreaterThan(0);
  });

  it('never selects retained same-slug artwork for a retired or missing live item', () => {
    const source = buildContentRegistry(bootstrapContentRows()).registry.items.get('item:wood')!;
    const moonLedger = {
      ...source,
      id: 'item:moon_ledger' as const,
      icon: { ...source.icon, animation: 'moonlit' },
    };
    const activeRegistry = buildContentRegistry([
      { id: moonLedger.id, kind: moonLedger.kind, json: moonLedger },
    ]).registry;
    const retiredRegistry = buildContentRegistry([
      { id: source.id, kind: source.kind, json: { ...source, retired: true } },
    ]).registry;
    const missingRegistry = buildContentRegistry([]).registry;
    const staleWood = { id: 'stale-wood' };
    const moonArt = { id: 'moon-ledger' };
    const missingArt = { id: 'missing' };
    const art = {
      avatar: missingArt,
      missing: missingArt,
      wood: staleWood,
      moon_ledger: moonArt,
    } as unknown as OverworldUiItemArt;

    expect(overworldItemArtwork(art, 'wood', retiredRegistry)).toBe(missingArt);
    expect(overworldItemArtwork(art, 'wood', missingRegistry)).toBe(missingArt);
    expect(overworldItemArtwork(art, 'moon_ledger', activeRegistry)).toBe(moonArt);
    expect(overworldItemArtwork(art, 'wood')).toBe(staleWood);
  });

  it('separates stacked furnace inputs from a centred output and vertical meter', () => {
    for (const width of [360, 480]) {
      const layout = overworldUiLayout(width, 270);
      expect(layout.furnaceSlots).toHaveLength(3);
      expect(layout.furnaceSlots[0]!.x).toBe(layout.furnaceSlots[1]!.x);
      expect(layout.furnaceSlots[0]!.y).toBeLessThan(layout.furnaceSlots[1]!.y);
      expect(layout.furnaceSlots[2]!.x).toBeGreaterThan(
        layout.furnaceSlots[0]!.x + layout.furnaceSlots[0]!.width,
      );
      expect(layout.furnaceSlots[2]!.y + layout.furnaceSlots[2]!.height / 2).toBe(
        (layout.furnaceSlots[0]!.y + layout.furnaceSlots[0]!.height / 2
          + layout.furnaceSlots[1]!.y + layout.furnaceSlots[1]!.height / 2) / 2,
      );
      expect(layout.furnaceProgress.x).toBeGreaterThan(
        layout.furnaceSlots[2]!.x + layout.furnaceSlots[2]!.width,
      );
      expect(layout.furnaceProgress.height).toBe(
        layout.furnaceSlots[1]!.y + layout.furnaceSlots[1]!.height - layout.furnaceSlots[0]!.y,
      );
      expect(layout.furnaceTimer.y).toBeGreaterThanOrEqual(
        layout.furnaceProgress.y + layout.furnaceProgress.height,
      );
      expect(layout.furnaceProgress.x + layout.furnaceProgress.width)
        .toBeLessThanOrEqual(layout.backpackSlots[0]!.x);
      expect(layout.furnaceStatus.x + layout.furnaceStatus.width)
        .toBeLessThanOrEqual(layout.backpackSlots[0]!.x);
      expect(layout.furnaceStatus.y + layout.furnaceStatus.height)
        .toBeLessThan(layout.inventoryHotbarSlots[0]!.y);
    }
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'furnace';
    ui.update({
      contentRegistry: buildContentRegistry(bootstrapContentRows()).registry, activeFrameId: 'frame:furnace',
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], openPlaceableInventory: [
        { index: 0, itemKind: 'iron_ore', quantity: 1 },
        { index: 1, itemKind: 'wood', quantity: 1 },
      ], furnaceProgress: 0.5, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const internal = ui as unknown as {
      itemSlots: ItemSlotTable;
    };
    expect(internal.itemSlots.range('placeable', 3).map((slot) => slot.item?.itemKind ?? null))
      .toEqual(['iron_ore', 'wood', null]);
    expect(internal.itemSlots.range('placeable', 3).every((slot) => slot.visible)).toBe(true);
    expect(internal.itemSlots.made('backpack').some((slot) => slot.visible)).toBe(true);
  });

  it('stacks cooking slots beside a three-slot vertical meter without entering the backpack pane', () => {
    for (const width of [360, 480]) {
      const layout = overworldUiLayout(width, 270);
      expect(layout.cookingSlots).toHaveLength(2);
      expect(layout.cookingSlots[0]!.x).toBe(layout.cookingSlots[1]!.x);
      expect(layout.cookingSlots[1]!.y - (layout.cookingSlots[0]!.y + layout.cookingSlots[0]!.height))
        .toBe(layout.cookingSlots[0]!.height);
      expect(layout.cookingProgress.x).toBeGreaterThan(
        layout.cookingSlots[0]!.x + layout.cookingSlots[0]!.width,
      );
      expect(layout.cookingProgress.height).toBe(layout.cookingSlots[0]!.height * 3);
      const processorLeft = layout.inventoryWindow.x + 18;
      const processorRight = layout.backpackSlots[0]!.x - 10;
      expect(Math.abs(
        (layout.cookingSlots[0]!.x - processorLeft)
        - (processorRight - (layout.cookingProgress.x + layout.cookingProgress.width)),
      )).toBeLessThanOrEqual(1);
      expect(layout.cookingTimer.y).toBeGreaterThanOrEqual(
        layout.cookingProgress.y + layout.cookingProgress.height,
      );
      expect(layout.cookingProgress.x + layout.cookingProgress.width)
        .toBeLessThanOrEqual(layout.backpackSlots[0]!.x);
      expect(layout.processorStatus.x + layout.processorStatus.width)
        .toBeLessThanOrEqual(layout.backpackSlots[0]!.x);
    }
    expect(processorCountdownLabel(0)).toBe('0:00');
    expect(processorCountdownLabel(65.1)).toBe('1:06');
    expect(processorCountdownLabel(3_661)).toBe('1:01:01');
  });

  it('closes an authority-owned furnace when its window is dismissed', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'furnace';
    ui.openWindow = null;
    expect(handlers.closePlaceable).toHaveBeenCalledOnce();
    expect(ui.openWindow).toBeNull();
  });

  it('anchors the zone ribbon, currency, hotbar, and window at 480x270', () => {
    const narrow = overworldUiLayout(320, 240);
    expect(narrow.moonPhase.x + narrow.moonPhase.width).toBeLessThan(narrow.minimap.x);
    const layout = overworldUiLayout(480, 270);
    expect(layout.status).toEqual({ x: 4, y: 2, width: 220, height: 34 });
    expect(layout.watchStatus).toEqual({ x: 4, y: 36, width: 220, height: 18 });
    expect(layout.currency).toEqual({ x: 380, y: 238, width: 94, height: 26 });
    expect(layout.previousDayButton).toMatchObject({ width: 58, height: 20 });
    expect(layout.nextDayButton).toMatchObject({ width: 58, height: 20 });
    expect(layout.weatherButton.height).toBe(22);
    expect(layout.windDirectionButton).toMatchObject({ height: 22 });
    expect(layout.windDirectionButton.y + layout.windDirectionButton.height).toBeLessThan(layout.developerWindow.y + layout.developerWindow.height);
    expect(layout.hotbar.x).toBe(76);
    expect(layout.hotbar.y + layout.hotbar.height).toBe(264);
    expect(layout.vitals).toEqual({ x: 76, y: 200, width: 72, height: 29 });
    expect(layout.targetVitals).toEqual({ x: 304, y: 200, width: 72, height: 29 });
    expect(layout.vitals.x).toBe(layout.hotbar.x);
    expect(layout.targetVitals.x + layout.targetVitals.width).toBe(layout.hotbar.x + layout.hotbar.width);
    expect(layout.vitals.y + layout.vitals.height).toBe(layout.hotbar.y - 4);
    expect(layout.tooltip.height).toBe(16);
    expect(layout.notification.y + layout.notification.height).toBeLessThan(layout.tooltip.y);
    expect(layout.window.x).toBe(105);
    expect(layout.window.y).toBe(43);
    expect(layout.moonPhase).toMatchObject({ width: 32, height: 32 });
    expect(layout.moonPhase.x).toBeGreaterThan(layout.status.x + layout.status.width);
    expect(layout.collapsedZoneTab).toEqual({ x: 0, y: 4, width: 32, height: 16 });
    expect(layout.systemWindow.width).toBe(190);
    expect(layout.systemWindow.height).toBe(195);
    expect(layout.settingsButton.width).toBe(layout.resumeButton.width);
    const systemButtons = [
      layout.resumeButton, layout.settingsButton, layout.helpButton,
      layout.fullscreenButton, layout.signOutButton, layout.quitButton,
    ];
    expect(systemButtons.every((button) => button.x === systemButtons[0]!.x)).toBe(true);
    expect(systemButtons.every((button, index) => index === 0
      || button.y > systemButtons[index - 1]!.y + systemButtons[index - 1]!.height)).toBe(true);
    expect(systemButtons.every((button) => (
      button.y >= layout.systemWindow.y
      && button.y + button.height <= layout.systemWindow.y + layout.systemWindow.height
    ))).toBe(true);
    expect(layout.systemWindow.y + layout.systemWindow.height
      - (layout.quitButton.y + layout.quitButton.height)).toBe(18);
    expect(layout.developerButton.width).toBe(0);
    expect(layout.updateButton.width).toBe(0);
    expect(SYSTEM_MENU_TITLE).toBe('Game menu');
  });

  it('keeps the system menu content-sized on wide viewports', () => {
    expect(overworldUiLayout(960, 540).systemWindow.width).toBe(190);
    expect(overworldUiLayout(1_920, 1_080).systemWindow.width).toBe(190);
  });

  it('fits every privileged system action into the same vertical column', () => {
    const layout = overworldUiLayout(480, 270, {
      canAdministerWorld: true,
      pwaUpdateVisible: true,
      delveActive: true,
    });
    const systemButtons = [
      layout.resumeButton, layout.settingsButton, layout.helpButton,
      layout.developerButton, layout.fullscreenButton, layout.updateButton,
      layout.exitDelveButton, layout.signOutButton, layout.quitButton,
    ];
    expect(systemButtons.every((button) => button.width > 0)).toBe(true);
    expect(systemButtons.every((button) => button.x === systemButtons[0]!.x)).toBe(true);
    expect(systemButtons.every((button, index) => index === 0
      || button.y > systemButtons[index - 1]!.y + systemButtons[index - 1]!.height)).toBe(true);
    expect(systemButtons.at(-1)!.y + systemButtons.at(-1)!.height)
      .toBeLessThanOrEqual(layout.systemWindow.y + layout.systemWindow.height);
  });

  it.each([[480, 270], [360, 180]] as const)(
    'keeps tabbed settings and developer controls inside a %ix%i canvas',
    (width, height) => {
      const layout = overworldUiLayout(width, height);
      const inside = (outer: { x: number; y: number; width: number; height: number },
        inner: { x: number; y: number; width: number; height: number }): boolean => (
        inner.x >= outer.x && inner.y >= outer.y
        && inner.x + inner.width <= outer.x + outer.width
        && inner.y + inner.height <= outer.y + outer.height
      );
      expect(inside(layout.settingsWindow, layout.settingsContent)).toBe(true);
      expect(inside(layout.settingsWindow, layout.settingsBackButton)).toBe(true);
      expect(SETTINGS_TABS.every((tab) => inside(layout.settingsWindow, layout.settingsTabs[tab]))).toBe(true);
      expect(inside(layout.settingsContent, layout.masterSlider)).toBe(true);
      expect(inside(layout.settingsContent, layout.musicSlider)).toBe(true);
      expect(inside(layout.settingsContent, layout.sfxSlider)).toBe(true);
      expect(inside(layout.settingsContent, layout.nameplatesToggle)).toBe(true);
      expect(inside(layout.developerWindow, layout.developerContent)).toBe(true);
      expect(inside(layout.developerWindow, layout.developerBackButton)).toBe(true);
      expect(DEVELOPER_TABS.every((tab) => inside(layout.developerWindow, layout.developerTabs[tab]))).toBe(true);
      expect(inside(layout.developerContent, layout.weatherButton)).toBe(true);
      expect(inside(layout.developerContent, layout.windDirectionButton)).toBe(true);
    },
  );

  it('keeps the moon decorative and preserves ribbon collapse', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const online = layout.moonPhase;
    ui.pointerDown({ x: online.x + 4, y: online.y + 4 }, 0);
    expect(handlers.toggleOnlinePlayers).not.toHaveBeenCalled();
    expect((ui as unknown as { zoneCollapsed: boolean }).zoneCollapsed).toBe(false);

    ui.pointerDown({ x: layout.status.x + 45, y: layout.status.y + 12 }, 0);
    expect((ui as unknown as { zoneCollapsed: boolean }).zoneCollapsed).toBe(true);
    ui.pointerDown({ x: layout.collapsedZoneTab.x + 5, y: layout.collapsedZoneTab.y + 5 }, 0);
    expect((ui as unknown as { zoneCollapsed: boolean }).zoneCollapsed).toBe(false);
  });

  it('collapses the minimap to a right-hand tab and supports independent zoom controls', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    expect(layout.collapsedMinimapTab).toEqual({ x: 448, y: 4, width: 32, height: 16 });
    ui.pointerDown({ x: layout.minimapZoomInButton.x + 4, y: layout.minimapZoomInButton.y + 4 }, 0);
    expect((ui as unknown as { minimapZoomIndex: number }).minimapZoomIndex).toBe(2);
    ui.pointerDown({ x: layout.minimap.x + 4, y: layout.minimap.y + 4 }, 0);
    expect((ui as unknown as { minimapCollapsed: boolean }).minimapCollapsed).toBe(true);
    ui.pointerDown({ x: layout.collapsedMinimapTab.x + 4, y: layout.collapsedMinimapTab.y + 4 }, 0);
    expect((ui as unknown as { minimapCollapsed: boolean }).minimapCollapsed).toBe(false);
  });

  it('provides tooltips for crafting, backpack, and the moon phase', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0, moonPhase: 'full_moon',
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    ui.pointerMove({ x: layout.craftingButton.x + 5, y: layout.craftingButton.y + 5 });
    expect(ui.tooltipText()).toBe('Crafting');
    ui.pointerMove({ x: layout.currency.x + 5, y: layout.currency.y + 5 });
    expect(ui.tooltipText()).toBe('Backpack');
    ui.pointerMove({ x: layout.moonPhase.x + 5, y: layout.moonPhase.y + 5 });
    expect(ui.tooltipText()).toBe('Full Moon');
  });

  it('keeps action failures visible independently of prompts and item tooltips', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 3 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: '[E] Open chest',
      toast: 'Not enough inventory space', toastKind: 'failure',
    });

    expect(ui.tooltipText()).toBe('[E] Open chest');
    expect(ui.notificationText()).toBe('Not enough inventory space');

    const hotbar = overworldUiLayout(480, 270).slots[0]!;
    ui.pointerMove({ x: hotbar.x + 4, y: hotbar.y + 4 });
    expect(ui.tooltipText()).toBe('Wood');
    expect(ui.notificationText()).toBe('Not enough inventory space');
  });

  it('routes a click on the 0-labelled final slot to hotbar index 9', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const slot = overworldUiLayout(480, 270).slots[HOTBAR_SLOT_COUNT - 1]!;
    expect(ui.pointerDown({ x: slot.x + 4, y: slot.y + 4 }, 0)).toBe(true);
    expect(handlers.selectHotbar).toHaveBeenCalledWith(HOTBAR_SLOT_COUNT - 1);
  });

  it('reveals calendar and lunar details only for a watch worn in the ring slot', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 12', timeLabel: '14:35', timeFraction: 0.6,
      moonPhase: 'waxing_crescent', moonIlluminationPerMille: 250,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    ui.pointerMove({ x: layout.watchStatus.x + 20, y: layout.watchStatus.y + 8 });
    expect(ui.tooltipText()).toBeNull();
    expect(hasEquippedWatch([{ container: 'hotbar', index: 0, itemKind: 'watch', quantity: 1 }])).toBe(false);

    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'equipment' as const, index: 2, itemKind: 'watch', quantity: 1 }],
      hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 12', timeLabel: '14:35', timeFraction: 0.6,
      moonPhase: 'waxing_crescent', moonIlluminationPerMille: 250,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    expect(hasEquippedWatch([{ container: 'equipment', index: 2, itemKind: 'watch', quantity: 1 }])).toBe(true);
    expect(ui.tooltipText()).toBe('Time 14:35 · Spring 12 · Waxing Crescent');
    expect(watchStatusLabel('14:35', 'Spring 12', 'waxing_crescent'))
      .toBe('Time 14:35 · Spring 12 · Waxing Crescent');
  });

  it('grants time display through the active ring capability rather than the watch kind', () => {
    const rows = bootstrapContentRows().map((row) => row.id !== 'item:watch' ? row : (() => {
      const definition = JSON.parse(String(row.json)) as Record<string, unknown>;
      return { ...row, id: 'item:pocket_clock', slug: 'pocket_clock',
        json: JSON.stringify({ ...definition, id: 'item:pocket_clock', displayName: 'Pocket Clock' }) };
    })());
    const active = buildContentRegistry(rows).registry;
    expect(hasEquippedWatch([{
      container: 'equipment', index: 2, itemKind: 'pocket_clock', quantity: 1,
    }], active)).toBe(true);
    expect(hasEquippedWatch([{
      container: 'equipment', index: 2, itemKind: 'watch', quantity: 1,
    }], active)).toBe(false);
  });

  it('shows the same line without a watch in a room with a clock, and hides it again outside', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 12', timeLabel: '14:35', timeFraction: 0.6,
      moonPhase: 'waxing_crescent' as const, moonIlluminationPerMille: 250,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    const layout = overworldUiLayout(480, 270);
    ui.update({ ...model, clockInRoom: true });
    ui.pointerMove({ x: layout.watchStatus.x + 20, y: layout.watchStatus.y + 8 });
    expect(ui.tooltipText()).toBe('Time 14:35 · Spring 12 · Waxing Crescent');
    // While the day has another length on this screen only, the watch goes with that sun and says so.
    ui.update({ ...model, clockInRoom: true, dayLook: { minutes: 450, sun: '18:40' } });
    expect(ui.tooltipText()).toBe('Time 18:40 · Only a look · Waxing Crescent');
    expect(watchFace({ ...model, dayLook: { minutes: null, sun: '14:35' } }).date).toBe('Spring 12');
    ui.update({ ...model, clockInRoom: false });
    expect(ui.tooltipText()).toBeNull();
    expect(timeIsShown({ inventory: [{ container: 'equipment', index: 2, itemKind: 'watch', quantity: 1 }] })).toBe(true);
  });

  it('only exposes owner world controls through the framed developer window', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: true,
      lightingQuality: 'basic', lightingModel: 'unified',
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', windDirectionMode: 'auto', windDirectionLabel: 'SE',
      prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270, { canAdministerWorld: true });
    expect(ui.pointerDown({ x: layout.windDirectionButton.x + 4, y: layout.windDirectionButton.y + 4 }, 0)).toBe(false);
    ui.openWindow = 'system';
    expect(ui.pointerDown({ x: layout.developerButton.x + 4, y: layout.developerButton.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('developer');
    const button = layout.windDirectionButton;
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(handlers.cycleWindDirection).toHaveBeenCalledOnce();
    const renderTab = layout.developerTabs.render;
    expect(ui.pointerDown({ x: renderTab.x + 4, y: renderTab.y + 4 }, 0)).toBe(true);
    const lightingButton = layout.lightingEffectsButton;
    expect(ui.pointerDown({ x: lightingButton.x + 4, y: lightingButton.y + 4 }, 0)).toBe(true);
    expect(handlers.setLightingModel).toHaveBeenCalledWith('unified');
    expect(handlers.setLightingQuality).toHaveBeenCalledWith('dynamic');
    const orePreviewButton = layout.orePreviewButton;
    expect(ui.pointerDown({ x: orePreviewButton.x + 4, y: orePreviewButton.y + 4 }, 0)).toBe(true);
    expect(handlers.toggleCellarOrePreview).toHaveBeenCalledOnce();
    for (const retiredTab of [layout.developerTabs.quests, layout.developerTabs.player]) {
      expect(ui.pointerDown({ x: retiredTab.x + 4, y: retiredTab.y + 4 }, 0)).toBe(true);
    }
  });

  it('removes the developer action from the system menu without world authority', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 3, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'system';
    const layout = overworldUiLayout(480, 270);
    const internal = ui as unknown as { developerNode: { readonly visible: boolean } };
    expect(layout.developerButton.width).toBe(0);
    expect(internal.developerNode.visible).toBe(false);
    ui.pointerMove({
      x: layout.settingsButton.x + layout.settingsButton.width / 2,
      y: layout.settingsButton.y + layout.settingsButton.height / 2,
    });
    expect(ui.tooltipText()).toBe('Settings');
  });

  it('keeps all anchored UI inside a narrow viewport', () => {
    const layout = overworldUiLayout(360, 180);
    for (const rect of [layout.status, layout.currency, layout.hotbar, layout.mobileMenuButton, layout.window, layout.closeButton]) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(360);
      expect(rect.y + rect.height).toBeLessThanOrEqual(180);
    }
    expect(layout.slots).toHaveLength(10);
    expect(new Set(layout.slots.map((slot) => slot.y)).size).toBe(2);
    expect(layout.slots.filter((slot) => slot.y === layout.slots[0]!.y)).toHaveLength(5);
  });

  it('opens the Escape menu from the phone menu button', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 360, height: 180, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const button = overworldUiLayout(360, 180).mobileMenuButton;
    expect(button.y).toBe(4);
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('system');
  });

  it('shows the mobile Menu button on touch tablets above the phone breakpoint', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 600, height: 900, connected: true, touchControls: true,
      playerCount: 1, selectedSlot: 0, inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const button = overworldUiLayout(600, 900).mobileMenuButton;
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('system');
  });

  it('places inventory currency at bottom-right and crafting beside the hotbar on every device', () => {
    const layout = overworldUiLayout(600, 900);
    expect(layout.currency).toEqual({ x: 482, y: 868, width: 112, height: 26 });
    expect(layout.craftingButton.x + layout.craftingButton.width)
      .toBeLessThanOrEqual(layout.hotbar.x);
    const touchLayout = overworldUiLayout(600, 900, { touchControls: true });
    expect(touchLayout.currency).toEqual(layout.currency);
    expect(touchLayout.craftingButton).toEqual(layout.craftingButton);
  });

  it.each([[320, 568], [480, 270], [600, 900]])('styles crafting like Build with a distinct icon at %sx%s', (width, height) => {
    const craftingIcon = {} as UiSkin['craftingIcon'];
    const ui = new OverworldUi({ craftingIcon } as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({ width, height, connected: true, touchControls: true,
      playerCount: 1, selectedSlot: 0, inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null });
    const layout = overworldUiLayout(width, height);
    expect([layout.craftingButton.width, layout.craftingButton.height])
      .toEqual([layout.buildButton.width, layout.buildButton.height]);
    const internal = ui as unknown as { drawHudIconButton: (...args: unknown[]) => void };
    const draw = vi.spyOn(internal, 'drawHudIconButton').mockImplementation(() => {});
    const context = {} as CanvasRenderingContext2D;
    ui.drawCraftingControl(context);
    expect(draw).toHaveBeenLastCalledWith(context, layout.craftingButton, false, craftingIcon);
    const point = { x: layout.craftingButton.x + 12, y: layout.craftingButton.y + 12 };
    ui.pointerMove(point);
    ui.drawCraftingControl(context);
    expect(draw).toHaveBeenLastCalledWith(context, layout.craftingButton, true, craftingIcon);
    expect(ui.pointerDown(point, 0)).toBe(true);
    expect(ui.openWindow).toBe('crafting');
    draw.mockClear();
    ui.drawCraftingControl(context);
    expect(draw).not.toHaveBeenCalled();
  });

  it('opens inventory from the purse and crafting from the framed crafting button', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 600, height: 900, connected: true,
      playerCount: 1, selectedSlot: 0, inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(600, 900);
    expect(ui.pointerDown({ x: layout.currency.x + 4, y: layout.currency.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('inventory');
    ui.openWindow = null;
    expect(ui.pointerDown({
      x: layout.craftingButton.x + 4,
      y: layout.craftingButton.y + 4,
    }, 0)).toBe(true);
    expect(ui.openWindow).toBe('crafting');
  });

  it.each([[320, 568], [480, 270], [600, 900]])('opens and closes build from touch without overlapping shortcuts at %sx%s', (width, height) => {
    const toggleBuild = vi.fn();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, { ...callbacks(), toggleBuild });
    const model = {
      width, height, connected: true, touchControls: true,
      playerCount: 1, selectedSlot: 0, inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update(model);
    const layout = overworldUiLayout(width, height);
    expect(layout.buildButton.y).toBeGreaterThanOrEqual(0);
    expect(layout.weaponShortcut.y + layout.weaponShortcut.height).toBeLessThanOrEqual(layout.buildButton.y);
    expect(layout.buildButton.y + layout.buildButton.height).toBeLessThanOrEqual(layout.craftingButton.y);
    const point = { x: layout.buildButton.x + 12, y: layout.buildButton.y + 12 };
    expect(ui.pointerDown(point, 0, { pointerType: 'touch' })).toBe(true);
    expect(toggleBuild).toHaveBeenCalledTimes(1);
    ui.pointerUp(point, 0);
    expect(ui.pointerBuildControl(point, 0)).toBe(true);
    expect(toggleBuild).toHaveBeenCalledTimes(2);
    ui.openWindow = 'system';
    ui.update(model);
    expect(ui.pointerBuildControl(point, 0)).toBe(false);
    expect(toggleBuild).toHaveBeenCalledTimes(2);
  });

  it('offers a fullscreen toggle from the Escape menu', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, fullscreen: false, fullscreenAvailable: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'system';
    const layout = overworldUiLayout(480, 270);
    const button = layout.fullscreenButton;
    const internal = ui as unknown as {
      fullscreenNode: { readonly bounds: { readonly x: number; readonly width: number } };
      updateNode: { readonly visible: boolean };
    };
    expect(internal.updateNode.visible).toBe(false);
    expect(internal.fullscreenNode.bounds.x).toBe(layout.fullscreenButton.x);
    expect(internal.fullscreenNode.bounds.width).toBe(layout.fullscreenButton.width);
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(handlers.toggleFullscreen).toHaveBeenCalledOnce();
  });

  it('disables fullscreen when the browser cannot preserve Escape as the menu key', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, fullscreen: true, fullscreenAvailable: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', pwaUpdateStatus: 'current', prompt: null, toast: null,
    });
    ui.openWindow = 'system';
    const button = overworldUiLayout(480, 270, { pwaUpdateVisible: true }).fullscreenButton;
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(handlers.toggleFullscreen).not.toHaveBeenCalled();
  });

  it('checks for a client update and explicitly applies a waiting build', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const base = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update({ ...base, pwaUpdateStatus: 'current' });
    ui.openWindow = 'system';
    const button = overworldUiLayout(480, 270, { pwaUpdateVisible: true }).updateButton;
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(handlers.checkForClientUpdate).toHaveBeenCalledOnce();

    ui.update({ ...base, pwaUpdateStatus: 'available' });
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.blockingUpdatePromptVisible).toBe(false);
    expect(ui.pointerDown({ x: button.x + 4, y: button.y + 4 }, 0)).toBe(true);
    expect(handlers.applyClientUpdate).toHaveBeenCalledOnce();
  });

  it('opens a blocking in-game prompt when a new client build is ready', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
      pwaUpdateStatus: 'available' as const,
    };
    ui.update(model);
    expect(ui.blockingUpdatePromptVisible).toBe(true);
    ui.pointerMove({ x: 120, y: 90 });
    // A blocking update uses the native pointer, so no game cursor or carried
    // item is drawn above it even when the canvas sprite skin is unavailable.
    expect(() => ui.drawCursorOverlay({} as CanvasRenderingContext2D)).not.toThrow();

    const prompt = pwaUpdatePromptLayout(480, 270);
    expect(ui.pointerDown({
      x: prompt.refreshButton.x + 4,
      y: prompt.refreshButton.y + 4,
    }, 0)).toBe(true);
    expect(handlers.applyClientUpdate).toHaveBeenCalledOnce();

    const laterUi = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    laterUi.update(model);
    expect(laterUi.pointerDown({
      x: prompt.laterButton.x + 4,
      y: prompt.laterButton.y + 4,
    }, 0)).toBe(true);
    expect(laterUi.blockingUpdatePromptVisible).toBe(false);
  });

  it('cancels an underlying inventory drag before handling the refresh prompt', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'backpack' as const, index: 0, itemKind: 'wood', quantity: 2, durability: 0, lit: false }], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.openWindow = 'inventory';
    ui.update({ ...model, pwaUpdateStatus: 'current' });
    const layout = (ui as unknown as { layout: OverworldUiLayout }).layout;
    const slot = layout.backpackSlots[0]!;
    ui.pointerDown({ x: slot.x + 4, y: slot.y + 4 }, 0);
    // An arrival event must be usable before another world render/model update.
    ui.setPwaUpdateStatus('available');
    const refresh = pwaUpdatePromptLayout(480, 270).refreshButton;
    const point = { x: refresh.x + 4, y: refresh.y + 4 };
    ui.pointerMove(point);
    ui.pointerDown(point, 0);
    ui.pointerUp(point, 0);
    expect(handlers.applyClientUpdate).toHaveBeenCalledOnce();
    expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
    expect(handlers.dropInventoryCursor).not.toHaveBeenCalled();
  });

  it('accepts an update before the first world frame and keeps Later dismissed on repeated status', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.setPwaUpdateStatus('available');
    const later = pwaUpdatePromptLayout(480, 270).laterButton;
    ui.pointerDown({ x: later.x + 4, y: later.y + 4 }, 0);
    expect(ui.blockingUpdatePromptVisible).toBe(false);
    ui.setPwaUpdateStatus('available');
    expect(ui.blockingUpdatePromptVisible).toBe(false);
    ui.setPwaUpdateStatus('current');
    ui.setPwaUpdateStatus('available');
    expect(ui.blockingUpdatePromptVisible).toBe(true);
  });

  it('aligns smaller self and mirrored target frames to the hotbar edges at UI scales 1/2/3', () => {
    for (const [cssWidth, cssHeight, scale] of [[480, 270, 1], [1280, 720, 2], [1920, 1080, 3]] as const) {
      const layout = overworldUiLayout(Math.floor(cssWidth / scale), Math.floor(cssHeight / scale));
      expect(layout.vitals.x).toBe(layout.hotbar.x);
      expect(layout.targetVitals.x + layout.targetVitals.width).toBe(layout.hotbar.x + layout.hotbar.width);
      expect(layout.vitals.y + layout.vitals.height).toBe(layout.hotbar.y - 4);
      expect(layout.targetVitals.y).toBe(layout.vitals.y);
      expect(layout.vitals.y).toBeGreaterThanOrEqual(layout.status.y + layout.status.height);
      expect(layout.vitals.x + layout.vitals.width).toBeLessThanOrEqual(cssWidth / scale);
      expect(layout.vitals.y + layout.vitals.height).toBeLessThanOrEqual(cssHeight / scale);
    }
  });

  it('opens Character from the player resource frame while only capturing target-frame clicks', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 2, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      vitals: { playerId: 'self', health: 100, maxHealth: 100, mana: 100, maxMana: 100, vigour: 100, maxVigour: 100 },
      targetVitals: {
        targetId: 'npc:7', displayName: 'Horse', health: 80, maxHealth: 100,
        portrait: { kind: 'npc', npcKind: 'horse', species: 'horse', variant: 0 },
      },
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    expect(ui.pointerDown({ x: layout.vitals.x + 2, y: layout.vitals.y + 2 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('character');
    ui.openWindow = null;
    expect(ui.pointerDown({ x: layout.targetVitals.x + 2, y: layout.targetVitals.y + 2 }, 0)).toBe(true);
    expect(ui.openWindow).toBeNull();
  });

  it('reserves explicit bottom padding as the online roster grows', () => {
    expect(onlinePlayerListFrameHeight(1) - onlinePlayerListFrameHeight(0)).toBe(12);
    expect(onlinePlayerListFrameHeight(3) - (29 + 3 * 12)).toBe(ONLINE_PLAYER_LIST_BOTTOM_PADDING);
  });

  it('reserves an in-plate icon gutter and cycles the offline lightning frames', () => {
    expect(nameplateRect(100, 20, 'Dastari', true).width
      - nameplateRect(100, 20, 'Dastari').width).toBe(9);
    expect([0, 170, 340, 510, 680].map((elapsed) => (
      offlineNameplateFrameAt(elapsed, 4)
    ))).toEqual([0, 1, 2, 3, 0]);
  });

  it('keeps retired roster hit geometry from dispatching through legacy input', () => {
    const handlers = {...callbacks(), manageHomesteadMember: vi.fn()};
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const frame = { x: 125, y: 12, width: 230, height: 65 };
    const close = onlinePlayerListCloseButtonRect(frame);
    expect(close).toEqual({ x: 330, y: 20, width: 16, height: 16 });
    Object.assign(ui as unknown as Record<string, unknown>, {
      onlinePlayerListActive: true,
      onlinePlayerListRect: frame,
      onlinePlayerListCloseButton: close,
    });
    ui.pointerDown({ x: close.x + 8, y: close.y + 8 }, 0);
    expect(handlers.toggleOnlinePlayers).not.toHaveBeenCalled();
    expect(handlers.manageHomesteadMember).not.toHaveBeenCalled();
  });

  it('keeps stack counts above and inside the slot bevel', () => {
    expect(slotStackLabelPosition({ x: 40, y: 70, width: 28, height: 31 }))
      .toEqual({ x: 63, y: 86 });
  });

  it('draws legacy slots at the kit slot position B: icon 6 down, count 15 and wear 8 above the foot', () => {
    // Owner decision 2026-09-26 (wiki Roadmap/Item Slot Component): one slot look on every surface.
    const slot = { x: 40, y: 70, width: 28, height: 31 }, well = uiSlotIconRect(slot), bar = slotDurabilityBarRect(slot);
    expect(well).toEqual({ x: 46, y: 76, width: 16, height: 16 });
    expect(slotStackLabelPosition(slot)).toEqual({ x: slot.x + slot.width - 5, y: slot.y + slot.height - 15 });
    expect(bar.y).toBe(slot.y + slot.height - 8);
    expect(bar.y - (well.y + well.height)).toBe(1);
  });

  it('places the selected and hovered hotbar reticle outside the slot labels', () => {
    expect(hotbarReticleRect({ x: 40, y: 70, width: 28, height: 31 }))
      .toEqual({ x: 24, y: 56, width: 60, height: 60 });
  });

  it('keeps durability bars inside the usable slot face above the bottom bevel', () => {
    const slot = { x: 40, y: 70, width: 28, height: 31 };
    const bar = slotDurabilityBarRect(slot);
    expect(bar).toEqual({ x: 45, y: 93, width: 18, height: 3 });
    expect(bar.x).toBeGreaterThan(slot.x);
    expect(bar.x + bar.width).toBeLessThan(slot.x + slot.width);
    expect(bar.y + bar.height).toBeLessThan(slot.y + slot.height);
  });
});

describe('overworld inventory and system menu', () => {
  it('grows ribbons around their body-font labels without stretching their caps', () => {
    const font = { font: { cellSize: [6, 8], glyphSize: [5, 7], columns: 16, charset: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' } };
    expect(ribbonWidth('Menu', font as unknown as PixelUi)).toBe(78);
    expect(ribbonWidth('Preserving barrel', font as unknown as PixelUi)).toBeGreaterThan(78);
    expect(RIBBON_TEXT_TOP_OFFSET).toBe(5);
  });

  it('lays out a paper doll, expandable inventory grid, and separate hotbar', () => {
    const layout = overworldUiLayout(480, 270);
    expect(layout.equipmentSlots).toHaveLength(EQUIPMENT_SLOTS.length);
    expect(layout.backpackSlots).toHaveLength(BACKPACK_SLOT_COUNT);
    expect(layout.inventoryHotbarSlots).toHaveLength(HOTBAR_SLOT_COUNT);
    for (const slot of [...layout.equipmentSlots, ...layout.backpackSlots, ...layout.inventoryHotbarSlots]) {
      expect(slot.x).toBeGreaterThanOrEqual(layout.inventoryWindow.x);
      expect(slot.x + slot.width).toBeLessThanOrEqual(layout.inventoryWindow.x + layout.inventoryWindow.width);
      expect(slot.y + slot.height).toBeLessThanOrEqual(layout.inventoryWindow.y + layout.inventoryWindow.height);
    }
    const inventoryBottom = layout.inventoryWindow.y + layout.inventoryWindow.height;
    expect(Math.max(...layout.inventoryHotbarSlots.map((slot) => slot.y + slot.height))).toBeLessThanOrEqual(inventoryBottom - 17);
  });

  it('keeps every modal hotbar centred when the compact HUD wraps to two rows', () => {
    for (const width of [360, 390, 419, 480]) {
      const layout = overworldUiLayout(width, 270);
      const inventoryLeft = Math.min(...layout.inventoryHotbarSlots.map((slot) => slot.x));
      const inventoryRight = Math.max(...layout.inventoryHotbarSlots.map((slot) => slot.x + slot.width));
      const chestLeft = Math.min(...layout.chestHotbarSlots.map((slot) => slot.x));
      const chestRight = Math.max(...layout.chestHotbarSlots.map((slot) => slot.x + slot.width));
      expect(Math.abs((inventoryLeft + inventoryRight) / 2 - width / 2)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((chestLeft + chestRight) / 2 - width / 2)).toBeLessThanOrEqual(0.5);
      expect(inventoryLeft).toBeGreaterThanOrEqual(layout.inventoryWindow.x);
      expect(inventoryRight).toBeLessThanOrEqual(layout.inventoryWindow.x + layout.inventoryWindow.width);
    }
  });

  it('selects the equipped weapon from its HUD shortcut without creating a hotbar copy', () => {
    const handlers=callbacks();
    const ui=new OverworldUi({} as UiSkin,{} as PixelUi,{} as OverworldUiItemArt,handlers);
    const inventory=[{container:'equipment' as const,index:MAIN_HAND_EQUIPMENT_INDEX,itemKind:'hearth_common_sword',quantity:1,durability:250}];
    ui.update({width:480,height:270,connected:true,playerCount:1,selectedSlot:0,inventory,
      hasBackpack:false,timeFraction:0,prompt:null,toast:null,audioVolumes:{master:1,music:1,sfx:1},
      canAdministerWorld:false,dateLabel:'Spring 1',timeLabel:'06:00',raining:false,weatherMode:'auto'});
    const button=overworldUiLayout(480,270).weaponShortcut;
    ui.pointerDown({x:button.x+10,y:button.y+10},0,{});
    expect(handlers.selectHotbar).toHaveBeenCalledWith(MAIN_HAND_SELECTED_SLOT);
    expect(inventory).toHaveLength(1);
    for (const width of [360,390,480]) {
      const layout=overworldUiLayout(width,270);
      expect(layout.weaponShortcut.x).toBeGreaterThanOrEqual(0);
      expect(layout.weaponShortcut.x+layout.weaponShortcut.width).toBeLessThanOrEqual(layout.vitals.x);
      expect(layout.weaponShortcut.y+layout.weaponShortcut.height).toBeLessThanOrEqual(layout.craftingButton.y);
    }
  });

  it('places a wider scrollable recipe pane left of the crafting grid and searchable backpack', () => {
    for (const width of [360, 480, 600]) {
      const layout = overworldUiLayout(width, 300);
      const recipeRight = Math.max(...layout.craftingRecipeRows.map((row) => row.x + row.width));
      const gridLeft = Math.min(...layout.craftingSlots.map((slot) => slot.x));
      const resultRight = layout.craftingResult.x + layout.craftingResult.width;
      const backpackLeft = Math.min(...layout.craftingInventorySlots.map((slot) => slot.x));
      if (width >= 480) {
        expect(layout.craftingWindow.width).toBeGreaterThan(layout.inventoryWindow.width);
        expect(layout.craftingRecipeRows[0]!.width).toBeGreaterThanOrEqual(100);
      }
      expect(recipeRight).toBeLessThan(gridLeft);
      expect(resultRight).toBeLessThanOrEqual(backpackLeft);
      expect(layout.craftingRecipeScroll.x).toBeGreaterThan(recipeRight);
      expect(layout.craftingRecipeFilter.x).toBe(layout.craftingRecipeRows[0]!.x);
      expect(layout.craftingRecipeFilter.width).toBeGreaterThan(layout.craftingRecipeRows[0]!.width);
      expect(layout.craftingInventoryFilter.x).toBe(backpackLeft);
      expect(layout.craftingInventoryFilter.x + layout.craftingInventoryFilter.width)
        .toBeLessThanOrEqual(layout.craftingBackpackSortButton.x);
    }
  });

  it('keeps the kit crafting grid, backpack pane and slot presses across resize and reopen (item slot S9)', () => {
    const contentRegistry = buildContentRegistry(bootstrapContentRows()).registry;
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    for (const width of [360, 480, 600, 480]) {
      ui.update({
        width, height: 300, connected: true, playerCount: 1, selectedSlot: 0,
        inventory: [{ container: 'crafting' as const, index: 0, itemKind: 'wood', quantity: 1 }], hasBackpack: true, contentRegistry, knownRecipeIds: ['planks'],
        audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
        dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
        raining: false, weatherMode: 'auto', prompt: null, toast: null,
      });
      ui.openWindow = 'inventory';
      ui.openWindow = 'crafting';
      expect(ui.retainedInventoryActive).toBe(true);
      const root = ui.retainedInventoryRoot!; root.arrange();
      const bindings = root.entries().map(entry => entry.element.props['binding'] as { container: string; index: number } | undefined).filter(Boolean);
      expect(bindings.filter(binding => binding!.container === 'crafting').map(binding => binding!.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
      // A low, narrow screen keeps the backpack behind its button; a wide one shows it beside the bench.
      expect(root.entries().some(entry => entry.element.label === 'Filter items' || entry.element.label === 'Backpack')).toBe(true);
      const cell = root.entries().find(entry => (entry.element.props['binding'] as { container?: string; index?: number } | undefined)?.container === 'crafting'
        && (entry.element.props['binding'] as { index: number }).index === 0)!.element;
      expect(cell.rect.x + cell.rect.width).toBeLessThanOrEqual(width);
      const point = { x: cell.rect.x + cell.rect.width / 2, y: cell.rect.y + cell.rect.height / 2 };
      root.pointer({ type: 'down', point, pointerId: 1, button: 0 }); root.pointer({ type: 'up', point, pointerId: 1, button: 0 });
      expect(handlers.inventoryCursorClick).toHaveBeenLastCalledWith('crafting', 0, 'left');
      ui.update({ ...(ui as unknown as { model: Parameters<OverworldUi['update']>[0] }).model, cursorStack: null });
      ui.openWindow = null;
    }
  });

  it('swipe-scrolls compact backpack inventories without picking up a slot', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 360, height: 270, connected: true, touchControls: true,
      playerCount: 1, selectedSlot: 0,
      inventory: Array.from({ length: 20 }, (_, index) => ({
        container: 'backpack' as const, index, itemKind: 'wood', quantity: 1,
      })),
      hasBackpack: true, backpackSlotCapacity: 20,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(360, 270);
    const start = {
      x: layout.inventoryBackpackViewport.x + 10,
      y: layout.inventoryBackpackViewport.y + layout.inventoryBackpackViewport.height - 8,
    };
    ui.pointerDown(start, 0, { pointerType: 'touch' });
    ui.pointerMove({ x: start.x, y: start.y - 45 });
    expect(ui.pointerUp({ x: start.x, y: start.y - 45 }, 0)).toBe(true);
    const internal = ui as unknown as { inventoryScrollBar: { position: number } };
    expect(internal.inventoryScrollBar.position).toBe(1);
    expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
  });

  describe('inventory touch scroll ownership (BUG-017)', () => {
    function setup(capacity = 20, cursorQuantity = 0) {
      const handlers = callbacks();
      const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
      ui.openWindow = 'inventory';
      ui.update({
        width: 360, height: 270, connected: true, touchControls: true,
        playerCount: 1, selectedSlot: 0,
        inventory: Array.from({ length: capacity }, (_, index) => ({
          container: 'backpack' as const, index, itemKind: 'wood', quantity: 1,
        })),
        cursorStack: cursorQuantity > 0 ? { itemKind: 'wood', quantity: cursorQuantity } : null,
        hasBackpack: true, backpackSlotCapacity: capacity,
        audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
        dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
        raining: false, weatherMode: 'auto', prompt: null, toast: null,
      });
      const layout = overworldUiLayout(360, 270);
      const slot = layout.backpackSlots[0]!;
      const start = { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 };
      const point = (dx: number, dy: number) => ({ x: start.x + dx, y: start.y + dy });
      return { ui, handlers, start, point, layout };
    }

    it.each([
      { name: 'direct vertical', moves: [[0, -45]] },
      { name: 'microstep vertical', moves: [[0, -2], [0, -3], [0, -4], [0, -45]] },
      { name: 'fractional microstep vertical', moves: [[0, -2.5], [0, -3.5], [0, -3.99], [0, -4], [0, -45]] },
      { name: 'direct vertical diagonal', moves: [[20, -45]] },
      { name: 'microstep vertical diagonal', moves: [[1, -2], [2, -3], [3, -4], [20, -45]] },
      { name: 'equal-axis diagonal', moves: [[2, -2], [3, -3], [4, -4], [45, -45]] },
      { name: 'vertical then horizontal', moves: [[0, -4], [45, -4], [0, -45]] },
    ])('scrolls $name without dispatching pickup', ({ moves }) => {
      const { ui, handlers, start, point } = setup();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      for (const [dx, dy] of moves) {
        ui.pointerMove(point(dx!, dy!));
        expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      }
      const [dx, dy] = moves.at(-1)!;
      ui.pointerUp(point(dx!, dy!), 0);
      expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      expect(handlers.inventoryCursorQuickCraft).not.toHaveBeenCalled();
      // A tap at the original coordinate now addresses the next row: prove
      // this was an overflowing scroll through public input, not an inert drag.
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerUp(start, 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 5, 'left');
    });

    it.each([
      { name: 'direct horizontal', moves: [[45, 0]] },
      { name: 'microstep horizontal', moves: [[2, 0], [3, 0], [4, 0]] },
      { name: 'direct horizontal diagonal', moves: [[45, -20]] },
      { name: 'microstep horizontal diagonal', moves: [[2, -1], [3, -2], [4, -3]] },
      { name: 'horizontal then vertical', moves: [[3, 0], [3, -45]] },
    ])('picks up once for $name and preserves the prediction on cancellation', ({ moves }) => {
      const { ui, handlers, start, point } = setup();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      for (const [dx, dy] of moves) ui.pointerMove(point(dx!, dy!));
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 0, 'left');
      const [dx, dy] = moves.at(-1)!;
      ui.pointerUp(point(dx!, dy!), 0);
      ui.pointerLeave();
      expect(handlers.inventoryCursorClick).toHaveBeenCalledTimes(1);
      expect(handlers.inventoryCursorQuickCraft).not.toHaveBeenCalled();
      const prediction = ui as unknown as { optimisticMenuCursor: { itemKind: string; quantity: number } };
      expect(prediction.optimisticMenuCursor).toMatchObject({ itemKind: 'wood', quantity: 1 });
      // Even after a later vertical leg, pickup must not also scroll the grid.
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerUp(start, 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledTimes(2);
      expect(handlers.inventoryCursorClick).toHaveBeenLastCalledWith('backpack', 0, 'left');
    });

    it('retains a tap below the scroll threshold', () => {
      const { ui, handlers, start, point } = setup();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerMove(point(0, -3));
      expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      ui.pointerUp(point(0, -3), 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 0, 'left');
    });

    it('preserves the held authoritative cursor when scrolling cancels its preview', () => {
      const { ui, handlers, start, point, layout } = setup(20, 7);
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      for (const dy of [-2, -3, -4, -45]) ui.pointerMove(point(0, dy));
      ui.pointerUp(point(0, -45), 0);
      ui.pointerLeave();
      expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      expect(handlers.inventoryCursorQuickCraft).not.toHaveBeenCalled();
      expect(handlers.returnInventoryCursor).not.toHaveBeenCalled();
      // Place the still-held stack through the ordinary authority path.
      const target = layout.inventoryHotbarSlots[0]!;
      const destination = { x: target.x + 4, y: target.y + 4 };
      ui.pointerDown(destination, 0, { pointerType: 'touch' });
      ui.pointerUp(destination, 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('hotbar', 0, 'left');
      const prediction = ui as unknown as {
        itemSlots: ItemSlotTable;
        optimisticMenuCursor: unknown;
      };
      expect(prediction.itemSlots.slot('hotbar', 0).item).toMatchObject({ itemKind: 'wood', quantity: 7 });
      expect(prediction.optimisticMenuCursor).toBeNull();
    });

    it('retains vertical drag pickup when there is no scroll overflow', () => {
      const { ui, handlers, start, point } = setup(5);
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerMove(point(0, -3));
      ui.pointerUp(point(0, -3), 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 0, 'left');
    });

    it('keeps a vertical swipe consumed at the top scroll boundary', () => {
      const { ui, handlers, start, point } = setup();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      for (const dy of [2, 3, 4, 45]) ui.pointerMove(point(0, dy));
      ui.pointerUp(point(0, 45), 0);
      expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerUp(start, 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 0, 'left');
    });

    it('retains horizontal quick-craft for a held cursor without duplicate targets', () => {
      const { ui, handlers, start, point, layout } = setup(20, 7);
      const second = layout.backpackSlots[1]!;
      const target = { x: second.x + second.width / 2, y: second.y + second.height / 2 };
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerMove(point(3, 0));
      ui.pointerMove(target);
      ui.pointerMove(start);
      ui.pointerMove(target);
      ui.pointerUp(target, 0);
      expect(handlers.inventoryCursorClick).not.toHaveBeenCalled();
      expect(handlers.inventoryCursorQuickCraft).toHaveBeenCalledExactlyOnceWith([
        { container: 'backpack' as const, index: 0 }, { container: 'backpack' as const, index: 1 },
      ], 'even');
    });

    it('clears a pending touch on leave before a later mouse drag', () => {
      const { ui, handlers, start, point } = setup();
      ui.pointerDown(start, 0, { pointerType: 'touch' });
      ui.pointerMove(point(0, -2));
      ui.pointerLeave();
      ui.pointerDown(start, 0, { pointerType: 'mouse' });
      ui.pointerMove(point(0, -3));
      ui.pointerUp(point(0, -3), 0);
      expect(handlers.inventoryCursorClick).toHaveBeenCalledExactlyOnceWith('backpack', 0, 'left');
    });
  });

  it('fits chest storage beside the player backpack without overlapping', () => {
    const layout = overworldUiLayout(480, 270);
    const chestRight = Math.max(...layout.chestSlots.map((slot) => slot.x + slot.width));
    const backpackLeft = Math.min(...layout.chestBackpackSlots.map((slot) => slot.x));
    expect(layout.chestSlots).toHaveLength(CHEST_STORAGE_CAPACITY);
    expect(layout.chestBackpackSlots).toHaveLength(20);
    expect(new Set(layout.chestSlots.map((slot) => slot.x)).size).toBe(CHEST_STORAGE_COLUMNS);
    expect(new Set(layout.chestSlots.map((slot) => slot.y)).size).toBe(CHEST_STORAGE_ROWS);
    expect(layout.chestWindow.width).toBeLessThan(layout.inventoryWindow.width);
    expect(Math.min(...layout.chestSlots.map((slot) => slot.x))).toBeGreaterThanOrEqual(layout.chestWindow.x + 17);
    expect(chestRight).toBeLessThanOrEqual(backpackLeft);
    for (const slot of [...layout.chestSlots, ...layout.chestBackpackSlots, ...layout.chestHotbarSlots]) {
      expect(slot.x).toBeGreaterThanOrEqual(layout.chestWindow.x);
      expect(slot.x + slot.width).toBeLessThanOrEqual(layout.chestWindow.x + layout.chestWindow.width);
    }
  });

  it('right-aligns sort controls to each sortable storage header', () => {
    const layout = overworldUiLayout(480, 270);
    expect(layout.inventorySortButton.x + layout.inventorySortButton.width)
      .toBe(Math.max(...layout.backpackSlots.map((slot) => slot.x + slot.width)));
    expect(layout.chestSortButton.x + layout.chestSortButton.width)
      .toBe(Math.max(...layout.chestSlots.map((slot) => slot.x + slot.width)));
    expect(layout.chestBackpackSortButton.x + layout.chestBackpackSortButton.width)
      .toBe(Math.max(...layout.chestBackpackSlots.map((slot) => slot.x + slot.width)));
    expect(layout.barrelSortButton.x + layout.barrelSortButton.width)
      .toBe(Math.max(...layout.barrelSlots.map((slot) => slot.x + slot.width)));
  });

  it('sorts only the real storage pane selected by its header control', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const update = (window: 'inventory' | 'chest' | 'barrel') => {
      ui.openWindow = window;
      ui.update({
        width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
        inventory: [], openChestInventory: [], openPlaceableInventory: [], hasBackpack: true,
        audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
        dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
        raining: false, weatherMode: 'auto', prompt: null, toast: null,
      });
    };
    const layout = overworldUiLayout(480, 270);
    update('inventory');
    ui.pointerDown({ x: layout.inventorySortButton.x + 8, y: layout.inventorySortButton.y + 8 }, 0);
    update('chest');
    ui.pointerDown({ x: layout.chestSortButton.x + 8, y: layout.chestSortButton.y + 8 }, 0);
    update('barrel');
    ui.pointerDown({ x: layout.barrelSortButton.x + 8, y: layout.barrelSortButton.y + 8 }, 0);
    expect(handlers.sortInventoryContainer).toHaveBeenNthCalledWith(1, 'backpack');
    expect(handlers.sortInventoryContainer).toHaveBeenNthCalledWith(2, 'chest');
    expect(handlers.sortInventoryContainer).toHaveBeenNthCalledWith(3, 'placeable');
  });

  it('places touch inventory tooltips below the window hotbar', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, touchControls: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const tooltip = (ui as unknown as { touchInventoryTooltipRect(): { y: number } }).touchInventoryTooltipRect();
    expect(tooltip.y).toBeGreaterThan(Math.max(...layout.inventoryHotbarSlots.map((slot) => slot.y + slot.height)));
  });

  it('keeps a held stack anchored after Mobile Safari ends its touch pointer', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, touchControls: true,
      playerCount: 1, selectedSlot: 0, inventory: [],
      cursorStack: { itemKind: 'wood', quantity: 3 }, hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.pointerMove({ x: 120, y: 90 });
    ui.pointerLeave();
    expect((ui as unknown as { pointer: { x: number; y: number } }).pointer)
      .toEqual({ x: 120, y: 90 });
  });

  it('picks up from the visible backpack without placing on mouse release over a chest', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'chest';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'backpack' as const, index: 0, itemKind: 'wood', quantity: 3 }],
      openChestInventory: [], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.chestBackpackSlots[0]!;
    const target = layout.chestSlots.at(-1)!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0);
    ui.pointerMove({ x: target.x + 4, y: target.y + 4 });
    ui.pointerUp({ x: target.x + 4, y: target.y + 4 }, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('backpack', 0, 'left');
    expect(handlers.moveInventoryItem).not.toHaveBeenCalled();
  });

  it('keeps game chest dimensions fixed when a player drags a window corner', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'chest';
    ui.update({
      width: 640, height: 400, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], openChestInventory: [], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const original = overworldUiLayout(640, 400).chestStorageFrame;
    const handle = original.resizeHandles.south_east;
    const point = { x: handle.x + 4, y: handle.y + 4 };
    expect(ui.pointerDown(point, 0)).toBe(true);
    ui.pointerMove({ x: point.x + 30, y: point.y + 20 });
    expect(ui.pointerUp({ x: point.x + 30, y: point.y + 20 }, 0)).toBe(false);
    const resized = (ui as unknown as { layout: OverworldUiLayout }).layout.chestStorageFrame.frame;
    expect(resized).toEqual(original.frame);
  });

  it('returns transient crafting inputs when the window closes', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.openWindow = 'system';
    expect(handlers.closeCrafting).toHaveBeenCalledOnce();
  });

  it('treats the campfire cooking placeholder as a dismissible modal', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'cooking';
    expect(ui.handleKeyDown('KeyW', false)).toBe(true);
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBeNull();
  });

  it('closes gameplay popups before Escape can open the system menu', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBe('system');
    ui.openWindow = 'settings';
    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBe('system');
    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBeNull();
    ui.handleKeyDown('KeyI', false);
    expect(ui.openWindow).toBe('inventory');
    ui.handleKeyDown('KeyI', false);
    expect(ui.openWindow).toBeNull();
    expect(ui.handleKeyDown('Tab', false)).toBe(false);
    expect(ui.openWindow).toBeNull();
    ui.handleKeyDown('KeyI', false);
    expect(ui.handleKeyDown('KeyW', false)).toBe(true);
    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBeNull();
    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBe('system');
  });

  it('opens the system menu on Escape during a Delve and exits only from its contextual action', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, delveActive: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });

    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBe('system');
    expect(handlers.exitDelve).not.toHaveBeenCalled();

    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBeNull();
    expect(handlers.exitDelve).not.toHaveBeenCalled();

    ui.handleKeyDown('Escape', false);
    const exit = overworldUiLayout(480, 270, { delveActive: true }).exitDelveButton;
    expect(exit.width).toBeGreaterThan(0);
    expect(ui.pointerDown({ x: exit.x + exit.width / 2, y: exit.y + exit.height / 2 }, 0)).toBe(true);
    expect(handlers.exitDelve).toHaveBeenCalledOnce();
    expect(ui.openWindow).toBeNull();
  });

  it('omits Exit Delve from the system menu outside a run', () => {
    const layout = overworldUiLayout(480, 270);
    expect(layout.exitDelveButton.width).toBe(0);
  });

  it('closes an open chest on Escape without opening the system menu', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'chest';
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBeNull();
    expect(handlers.closeChest).toHaveBeenCalledOnce();
  });

  it('opens Help from the Escape menu and returns to the menu on Escape', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'system';
    const help = overworldUiLayout(480, 270).helpButton;
    expect(ui.pointerDown({ x: help.x + 4, y: help.y + 4 }, 0)).toBe(true);
    expect(ui.openWindow).toBe('help');
    expect(ui.handleKeyDown('ArrowRight', false)).toBe(true);
    expect(ui.handleKeyDown('Escape', false)).toBe(true);
    expect(ui.openWindow).toBe('system');
  });

  it('gives the system menu pointer priority after inventory is dismissed', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'axe', quantity: 1 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    expect(ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0)).toBe(true);

    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBeNull();
    ui.handleKeyDown('Escape', false);
    expect(ui.openWindow).toBe('system');
    expect(ui.pointerDown({
      x: layout.settingsButton.x + layout.settingsButton.width / 2,
      y: layout.settingsButton.y + layout.settingsButton.height / 2,
    }, 0)).toBe(true);
    expect(ui.openWindow).toBe('settings');
    expect(handlers.moveInventoryItem).not.toHaveBeenCalled();
  });

  it('persists independent background playback choices from the settings window', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 0.8, music: 0.7, sfx: 0.35 },
      audioBackground: { music: false, sounds: true },
      canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'settings';
    const layout = overworldUiLayout(480, 270);
    const audioTab = layout.settingsTabs.audio;
    expect(ui.pointerDown({ x: audioTab.x + 4, y: audioTab.y + 4 }, 0)).toBe(true);
    expect(ui.pointerDown({
      x: layout.musicBackgroundToggle.x + 4, y: layout.musicBackgroundToggle.y + 4,
    }, 0)).toBe(true);
    expect(ui.pointerDown({
      x: layout.soundsBackgroundToggle.x + 4, y: layout.soundsBackgroundToggle.y + 4,
    }, 0)).toBe(true);
    expect(handlers.setAudioBackground).toHaveBeenNthCalledWith(1, 'music', true);
    expect(handlers.setAudioBackground).toHaveBeenNthCalledWith(2, 'sounds', false);
    expect(layout.musicBackgroundToggle.y + layout.musicBackgroundToggle.height)
      .toBeLessThan(layout.soundsBackgroundToggle.y);
    expect(layout.soundsBackgroundToggle.y + layout.soundsBackgroundToggle.height)
      .toBeLessThan(layout.settingsBackButton.y);
  });

  it('uses the gameplay tab to control persisted nameplate visibility on touch devices', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 0.8, music: 0.7, sfx: 0.35 },
      nameplatesVisible: false,
      canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'settings';
    expect(ui.selectedSettingsTab).toBe('gameplay');
    const toggle = overworldUiLayout(480, 270).nameplatesToggle;
    expect(ui.pointerDown({ x: toggle.x + 4, y: toggle.y + 4 }, 0)).toBe(true);
    expect(handlers.setNameplatesVisible).toHaveBeenCalledWith(true);
    expect(ui.handleKeyDown('KeyN', false)).toBe(true);
    expect(handlers.setNameplatesVisible).toHaveBeenLastCalledWith(false);
    expect(ui.handleKeyDown('ArrowDown', false)).toBe(true);
    expect(ui.selectedSettingsTab).toBe('controls');
  });

  it.each([
    { quality: 'dynamic', solver: 'classic', label: 'classic', nextQuality: 'dynamic', nextSolver: 'unified' },
    { quality: 'dynamic', solver: 'unified', label: 'dynamic', nextQuality: 'basic', nextSolver: undefined },
    { quality: 'basic', solver: 'unified', label: 'basic', nextQuality: 'dynamic', nextSolver: 'classic' },
    { quality: 'basic', solver: 'classic', label: 'basic', nextQuality: 'dynamic', nextSolver: 'classic' },
  ] as const)('selects the real renderer from Video settings: $quality/$solver', ({ quality, solver, label, nextQuality, nextSolver }) => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, lightingModel: solver, lightingQuality: quality,
      canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.openWindow = 'settings';
    const layout = overworldUiLayout(480, 270);
    expect(ui.pointerDown({
      x: layout.settingsTabs.video.x + 4,
      y: layout.settingsTabs.video.y + 4,
    }, 0)).toBe(true);
    expect(ui.pointerDown({
      x: layout.lightingQualityButton.x + 4,
      y: layout.lightingQualityButton.y + 4,
    }, 0)).toBe(true);
    expect(lightingSettingsMode({ lightingQuality: quality, lightingModel: solver })).toBe(label);
    expect(handlers.setLightingQuality).toHaveBeenCalledWith(nextQuality);
    if (nextSolver === undefined) expect(handlers.setLightingModel).not.toHaveBeenCalled();
    else expect(handlers.setLightingModel).toHaveBeenCalledWith(nextSolver);
    expect(layout.lightingQualityButton.y).toBeGreaterThanOrEqual(layout.settingsContent.y);
    expect(layout.lightingQualityButton.y + layout.lightingQualityButton.height)
      .toBeLessThanOrEqual(layout.settingsContent.y + layout.settingsContent.height);
  });

  it('labels an unset renderer as Classic, matching the client default', () => {
    expect(lightingSettingsMode({})).toBe('classic');
  });

  it('mutes and restores each audio bus from its authored icon button', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false,
      audioVolumes: { master: 0.8, music: 0.7, sfx: 0.35 },
      canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update(model);
    ui.openWindow = 'settings';
    const layout = overworldUiLayout(480, 270);
    ui.pointerDown({ x: layout.settingsTabs.audio.x + 4, y: layout.settingsTabs.audio.y + 4 }, 0);
    ui.pointerDown({ x: layout.audioMuteButtons.master.x + 4, y: layout.audioMuteButtons.master.y + 4 }, 0);
    expect(handlers.setAudioVolume).toHaveBeenLastCalledWith('master', 0);
    ui.update({ ...model, audioVolumes: { ...model.audioVolumes, master: 0 } });
    ui.pointerDown({ x: layout.audioMuteButtons.master.x + 4, y: layout.audioMuteButtons.master.y + 4 }, 0);
    expect(handlers.setAudioVolume).toHaveBeenLastCalledWith('master', 0.8);
  });

  it('does not place a picked-up item merely by releasing over equipment', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'axe', quantity: 1 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const hand = layout.equipmentSlots[2]!;
    expect(ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0)).toBe(true);
    ui.pointerMove({ x: hand.x + 4, y: hand.y + 4 });
    expect(ui.pointerUp({ x: hand.x + 4, y: hand.y + 4 }, 0)).toBe(true);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('hotbar', 0, 'left');
    expect(handlers.moveInventoryItem).not.toHaveBeenCalled();
  });

  it('does not drop a tool into the off-hand lantern slot', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'axe', quantity: 1 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const head = layout.equipmentSlots[2]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0);
    ui.pointerMove({ x: head.x + 4, y: head.y + 4 });
    ui.pointerUp({ x: head.x + 4, y: head.y + 4 }, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('hotbar', 0, 'left');
  });

  it('supports click-to-hold then click-to-place and right-click half splitting', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 9 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270); const source = layout.inventoryHotbarSlots[0]!; const target = layout.craftingSlots[0]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 2);
    ui.pointerUp({ x: source.x + 4, y: source.y + 4 }, 2);
    ui.pointerDown({ x: target.x + 4, y: target.y + 4 }, 0);
    ui.pointerUp({ x: target.x + 4, y: target.y + 4 }, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenNthCalledWith(1, 'hotbar', 0, 'right');
    expect(handlers.inventoryCursorClick).toHaveBeenNthCalledWith(2, 'crafting', 0, 'left');
  });

  it('treats persisted empty rows as vacant drag targets', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [
        { container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 36 },
        { container: 'crafting' as const, index: 3, itemKind: 'empty', quantity: 0 },
      ],
      hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const target = layout.craftingSlots[0]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0);
    ui.pointerMove({ x: target.x + 4, y: target.y + 4 });
    ui.pointerUp({ x: target.x + 4, y: target.y + 4 }, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('hotbar', 0, 'left');
  });

  it('shows item-name tooltips for inventory slots and the crafting result', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 3 }, { container: 'crafting' as const, index: 3, itemKind: 'wood', quantity: 1 }],
      hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const hotbar = layout.inventoryHotbarSlots[0]!;
    ui.pointerMove({ x: hotbar.x + 4, y: hotbar.y + 4 });
    expect(ui.tooltipText()).toBe('Wood');
    ui.pointerMove({ x: layout.craftingResult.x + 4, y: layout.craftingResult.y + 4 });
    expect(ui.tooltipText()).toBe('Wooden Planks');
  });

  it.each(['bow', 'axe', 'sword', 'pickaxe'])('keeps the %s tooltip label to its name without durability or stat lines', kind => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: kind, quantity: 1, durability: 7 }, { container: 'crafting' as const, index: 3, itemKind: 'wood', quantity: 1 }],
      hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const hotbar = layout.inventoryHotbarSlots[0]!;
    ui.pointerMove({ x: hotbar.x + 4, y: hotbar.y + 4 });
    expect(ui.tooltipText()).not.toContain('7');
    expect(ui.tooltipText()).not.toContain('Damage');
    expect(ui.tooltipText()).not.toContain('\n');
    expect(ui.tooltipText()?.toLowerCase()).toContain(kind);
    ui.pointerMove({ x: layout.craftingResult.x + 4, y: layout.craftingResult.y + 4 });
    expect(ui.tooltipText()).toBe('Wooden Planks');
  });

  it('uses number keys to swap hovered slots and Q / Control-Q to throw stacks', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'backpack' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const slot = overworldUiLayout(480, 270).backpackSlots[0]!;
    ui.pointerMove({ x: slot.x + 4, y: slot.y + 4 });
    expect(ui.handleKeyDown('Digit3', false)).toBe(true);
    expect(handlers.inventoryCursorSwapHotbar).toHaveBeenCalledWith('backpack', 0, 2);
    expect(ui.handleKeyDown('KeyQ', false)).toBe(true);
    expect(handlers.throwMenuItem).toHaveBeenCalledWith('backpack', 0, false);
    ui.handleKeyDown('KeyQ', false, { ctrl: true });
    expect(handlers.throwMenuItem).toHaveBeenCalledWith('backpack', 0, true);
  });

  it('right-clicks outside to drop one item from the persistent cursor', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'wood', quantity: 8 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    expect(ui.pointerDown({ x: 2, y: 2 }, 2)).toBe(true);
    ui.pointerUp({ x: 2, y: 2 }, 2);
    expect(handlers.dropInventoryCursor).toHaveBeenCalledWith('right');
  });

  it('returns a carried item when released over blank space inside an inventory frame', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'wood', quantity: 8 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const frame = overworldUiLayout(480, 270).craftingWindow;
    const blank = { x: frame.x + 8, y: frame.y + 30 };
    expect(ui.pointerDown(blank, 0)).toBe(true);
    ui.pointerUp(blank, 0);
    expect(handlers.returnInventoryCursor).toHaveBeenCalledOnce();
    expect(handlers.dropInventoryCursor).not.toHaveBeenCalled();
  });

  it('right-clicks one carried item into a compatible slot and keeps carrying the remainder', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 3 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const firstTarget = layout.craftingSlots[0]!;
    const secondTarget = layout.craftingSlots[1]!;
    const sourcePoint = { x: source.x + 4, y: source.y + 4 };
    const firstPoint = { x: firstTarget.x + 4, y: firstTarget.y + 4 };
    const secondPoint = { x: secondTarget.x + 4, y: secondTarget.y + 4 };

    ui.pointerDown(sourcePoint, 0);
    ui.pointerUp(sourcePoint, 0);
    expect(ui.pointerDown(firstPoint, 2)).toBe(true);
    ui.pointerUp(firstPoint, 2);
    ui.pointerDown(secondPoint, 0);
    ui.pointerUp(secondPoint, 0);

    expect(handlers.inventoryCursorClick).toHaveBeenNthCalledWith(1, 'hotbar', 0, 'left');
    expect(handlers.inventoryCursorClick).toHaveBeenNthCalledWith(2, 'crafting', 0, 'right');
    expect(handlers.inventoryCursorClick).toHaveBeenNthCalledWith(3, 'crafting', 1, 'left');
  });

  it('uses another click, rather than mouse release, to place a held stack', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const target = layout.craftingSlots[0]!;
    const sourcePoint = { x: source.x + 4, y: source.y + 4 };
    const targetPoint = { x: target.x + 4, y: target.y + 4 };

    ui.pointerDown(sourcePoint, 0);
    ui.pointerUp(sourcePoint, 0);
    ui.pointerDown(sourcePoint, 0);
    ui.pointerUp(sourcePoint, 0);

    ui.pointerDown(targetPoint, 0);
    ui.pointerUp(targetPoint, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('crafting', 0, 'left');
  });

  it('picks a slotted stack up as soon as a drag starts and keeps it held on release', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const target = layout.craftingSlots[0]!;
    const sourcePoint = { x: source.x + 4, y: source.y + 4 };
    const targetPoint = { x: target.x + 4, y: target.y + 4 };

    ui.pointerDown(sourcePoint, 0);
    ui.pointerMove({ x: sourcePoint.x + 4, y: sourcePoint.y });
    const internal = ui as unknown as {
      optimisticMenuCursor: { readonly itemKind: string; readonly quantity: number } | null | undefined;
      itemSlots: ItemSlotTable;
    };
    expect(handlers.inventoryCursorClick).toHaveBeenCalledTimes(1);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('hotbar', 0, 'left');
    expect(internal.optimisticMenuCursor).toMatchObject({ itemKind: 'wood', quantity: 8 });
    expect(internal.itemSlots.slot('hotbar', 0).item).toBeNull();

    ui.pointerMove(targetPoint);
    ui.pointerUp(targetPoint, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledTimes(1);
    expect(internal.optimisticMenuCursor).toMatchObject({ itemKind: 'wood', quantity: 8 });
    expect(internal.itemSlots.slot('crafting', 0).item).toBeNull();
  });

  it('cancels when a dragged stack is held before returning to its source slot', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.inventoryHotbarSlots[0]!;
    const target = layout.craftingSlots[0]!;
    const sourcePoint = { x: source.x + 4, y: source.y + 4 };
    const targetPoint = { x: target.x + 4, y: target.y + 4 };

    ui.pointerDown(sourcePoint, 0);
    ui.pointerMove(targetPoint);
    ui.pointerMove(sourcePoint);
    now.mockReturnValue(1_300);
    ui.pointerUp(sourcePoint, 0);

    ui.pointerDown(targetPoint, 0);
    ui.pointerUp(targetPoint, 0);
    expect(handlers.moveInventoryItem).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('shift-clicks and quick-crafts a held cursor stack without Shift', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270); const source = layout.inventoryHotbarSlots[0]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0, { shift: true });
    ui.pointerUp({ x: source.x + 4, y: source.y + 4 }, 0, { shift: true });
    expect(handlers.quickMoveInventoryItem).toHaveBeenCalledWith('hotbar', 0, ['crafting']);

    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'wood', quantity: 8 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const first = layout.craftingSlots[0]!;
    ui.pointerDown({ x: first.x + 4, y: first.y + 4 }, 0);
    for (const slot of layout.craftingSlots.slice(1, 3)) ui.pointerMove({ x: slot.x + 4, y: slot.y + 4 });
    const last = layout.craftingSlots[2]!;
    ui.pointerUp({ x: last.x + 4, y: last.y + 4 }, 0);
    expect(handlers.inventoryCursorQuickCraft).toHaveBeenCalledWith([
      { container: 'crafting' as const, index: 0 }, { container: 'crafting' as const, index: 1 }, { container: 'crafting' as const, index: 2 },
    ], 'even');
  });

  it('tracks every unique slot visited by a cursor quick-craft gesture', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'plank', quantity: 10 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const targets = layout.craftingSlots.slice(0, 3);
    const first = targets[0]!;
    ui.pointerDown({ x: first.x + 4, y: first.y + 4 }, 0);
    const initial = ui as unknown as {
      quickCraftOriginalCursor: { readonly quantity: number } | null;
      quickCraftPreviewCursor: { readonly quantity: number } | null | undefined;
      itemSlots: ItemSlotTable;
    };
    expect(initial.itemSlots.slot('crafting', 0).item?.quantity).toBe(10);
    expect(initial.quickCraftOriginalCursor?.quantity).toBe(10);
    expect(initial.quickCraftPreviewCursor).toBeNull();
    for (const slot of targets.slice(1)) {
      ui.pointerMove({ x: slot.x + 4, y: slot.y + 4 });
    }
    const internal = ui as unknown as {
      cursorPress: { readonly targets: readonly { readonly containerId: string; readonly index: number }[] } | null;
      quickCraftPreviewCursor: { readonly quantity: number } | null | undefined;
      itemSlots: ItemSlotTable;
    };
    expect(internal.cursorPress?.targets.map((slot) => [slot.containerId, slot.index])).toEqual([
      ['crafting', 0], ['crafting', 1], ['crafting', 2],
    ]);
    expect(internal.itemSlots.range('crafting', 3).map((slot) => slot.item?.quantity)).toEqual([3, 3, 3]);
    expect(internal.quickCraftPreviewCursor?.quantity).toBe(1);
  });

  it('predicts cursor pickup immediately, ignores empty-to-empty clicks, and rolls back a rejected authority call', async () => {
    const rejectedClick = vi.fn(() => Promise.reject(new Error('authority_rejected')));
    const handlers = { ...callbacks(), inventoryCursorClick: rejectedClick };
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'inventory';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const slot = overworldUiLayout(480, 270).inventoryHotbarSlots[0]!;
    const point = { x: slot.x + 4, y: slot.y + 4 };
    ui.pointerDown(point, 0);
    ui.pointerUp(point, 0);
    const internal = ui as unknown as {
      optimisticMenuCursor: { readonly itemKind: string; readonly quantity: number } | null | undefined;
      itemSlots: ItemSlotTable;
    };
    expect(internal.optimisticMenuCursor).toMatchObject({ itemKind: 'wood', quantity: 8 });
    expect(internal.itemSlots.slot('hotbar', 0).item).toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    expect(internal.optimisticMenuCursor).toBeUndefined();
    expect(internal.itemSlots.slot('hotbar', 0).item?.quantity).toBe(8);

    rejectedClick.mockClear();
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: null, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    ui.pointerDown(point, 0);
    ui.pointerUp(point, 0);
    expect(rejectedClick).not.toHaveBeenCalled();
  });

  it('shift-double-clicks all matching stacks toward the normal destination inventory', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'chest';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }, { container: 'hotbar' as const, index: 1, itemKind: 'wood', quantity: 9 }],
      openChestInventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const hotbar = overworldUiLayout(480, 270).chestHotbarSlots;
    const firstPoint = { x: hotbar[0]!.x + 4, y: hotbar[0]!.y + 4 };
    ui.pointerDown(firstPoint, 0, { shift: true });
    ui.pointerUp(firstPoint, 0, { shift: true });
    now.mockReturnValue(300);
    const secondPoint = { x: hotbar[1]!.x + 4, y: hotbar[1]!.y + 4 };
    ui.pointerDown(secondPoint, 0, { shift: true });
    ui.pointerUp(secondPoint, 0, { shift: true });
    expect(handlers.quickMoveAllInventoryItems).toHaveBeenCalledWith('wood', ['hotbar', 'backpack'], ['chest']);
    now.mockRestore();
  });

  it('finishes a held-stack shift-double-click after the first click empties the underlying slot', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'chest';
    const common = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      cursorStack: { itemKind: 'stone', quantity: 5 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update({
      ...common,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }, { container: 'hotbar' as const, index: 1, itemKind: 'wood', quantity: 9 }],
      openChestInventory: [],
    });
    const slot = overworldUiLayout(480, 270).chestHotbarSlots[0]!;
    const point = { x: slot.x + 4, y: slot.y + 4 };

    ui.pointerDown(point, 0, { shift: true });
    ui.pointerUp(point, 0, { shift: true });
    expect(handlers.quickMoveInventoryItem).toHaveBeenCalledWith('hotbar', 0, ['chest']);

    // Reproduce the authority update that made this intermittent: the first
    // clicked stack has already moved before the second click arrives.
    ui.update({
      ...common,
      inventory: [{ container: 'hotbar' as const, index: 1, itemKind: 'wood', quantity: 9 }],
      openChestInventory: [{ index: 0, itemKind: 'wood', quantity: 8 }],
    });
    now.mockReturnValue(450);
    ui.pointerDown(point, 0, { shift: true });
    ui.pointerUp(point, 0, { shift: true });

    expect(handlers.quickMoveAllInventoryItems).toHaveBeenCalledWith(
      'wood', ['hotbar', 'backpack'], ['chest'],
    );
    now.mockRestore();
  });

  it('double-clicks a similar stack while carrying an item to transfer all matches to the other inventory', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'chest';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }, { container: 'hotbar' as const, index: 1, itemKind: 'wood', quantity: 9 }],
      cursorStack: { itemKind: 'wood', quantity: 5 }, openChestInventory: [], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const hotbar = overworldUiLayout(480, 270).chestHotbarSlots;
    const firstPoint = { x: hotbar[0]!.x + 4, y: hotbar[0]!.y + 4 };
    const secondPoint = { x: hotbar[1]!.x + 4, y: hotbar[1]!.y + 4 };

    ui.pointerDown(firstPoint, 0);
    ui.pointerUp(firstPoint, 0);
    now.mockReturnValue(550);
    ui.pointerDown(secondPoint, 0);
    ui.pointerUp(secondPoint, 0);

    expect(handlers.quickMoveAllInventoryItems).toHaveBeenCalledWith(
      'wood', ['hotbar', 'backpack'], ['chest'],
    );
    expect(handlers.inventoryCursorPickupAll).not.toHaveBeenCalled();
    const internal = ui as unknown as {
      itemSlots: ItemSlotTable;
    };
    expect(internal.itemSlots.slot('chest', 0).item).toMatchObject({ itemKind: 'wood', quantity: 22 });
    now.mockRestore();
  });

  it('shift-clicks a recipe result to request a maximum-stack craft', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'crafting' as const, index: 0, itemKind: 'wood', quantity: 25 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const result = overworldUiLayout(480, 270).craftingResult;
    expect(ui.pointerDown({ x: result.x + 4, y: result.y + 4 }, 0, { shift: true })).toBe(true);
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('planks', true);
  });

  it('crafts the selected furniture from its shaped pattern', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      contentRegistry: buildContentRegistry(bootstrapContentRows()).registry,
      knownRecipeIds: ['furniture_rustic_dining_table'], nearbyCraftingStations: ['workbench'],
      inventory: [
        ...[0, 1, 2, 3, 4, 5].map((index) => ({ container: 'crafting' as const, index: index, itemKind: 'plank', quantity: 1 })),
        { container: 'crafting' as const, index: 6, itemKind: 'stick', quantity: 1 },
        { container: 'crafting' as const, index: 8, itemKind: 'stick', quantity: 1 },
      ], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    (ui as unknown as { selectedCraftingRecipeId: string }).selectedCraftingRecipeId = 'furniture_rustic_dining_table';
    ui.update((ui as unknown as { model: Parameters<OverworldUi['update']>[0] }).model);
    kitCraftResult(ui).press(true);
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('furniture_rustic_dining_table', true);
  });

  it('keeps opted-in manual recipes locked until learned knowledge arrives', () => {
    const rows = bootstrapContentRows().map((row) => row.id !== 'recipe:planks' ? row : {
      ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)),
        requiresKnowledge:true }),
    });
    const registry = buildContentRegistry(rows).registry;
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'crafting' as const, index: 0, itemKind: 'wood', quantity: 1 }], hasBackpack: false,
      contentRegistry: registry, knownRecipeIds: [] as string[],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update(model);
    expect(kitCraftResult(ui).hover()).toBe("Read Marlow's Book first");
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).not.toHaveBeenCalled();
    ui.update({ ...model, knownRecipeIds:['planks'] });
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('planks', false);
  });

  it('names the plan book and seller on locked furniture recipes at the workbench', () => {
    const registry = buildContentRegistry(bootstrapContentRows()).registry;
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      contentRegistry: registry, knownRecipeIds: [] as string[], nearbyCraftingStations: ['workbench'] as const,
      inventory: [
        ...[0, 1, 2, 3, 4, 5].map((index) => ({ container: 'crafting' as const, index, itemKind: 'plank', quantity: 1 })),
        { container: 'crafting' as const, index: 6, itemKind: 'stick', quantity: 1 },
        { container: 'crafting' as const, index: 8, itemKind: 'stick', quantity: 1 },
      ], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update(model);
    expect(kitCraftResult(ui).hover()).toBe('Read Timber Dining Table Plan (sold by Ada)');
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).not.toHaveBeenCalled();
    ui.update({ ...model, knownRecipeIds: ['furniture_rustic_dining_table'] });
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('furniture_rustic_dining_table', false);
  });

  it('keeps an authored skill-gated result locked until the required rank arrives', () => {
    const rows = bootstrapContentRows().map((row) => row.id !== 'recipe:planks' ? row : {
      ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)),
        skillRequirement: { skillNode: 'greenhouse_charter', minimumRank: 1 } }),
    });
    const registry = buildContentRegistry(rows).registry;
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'crafting' as const, index: 0, itemKind: 'wood', quantity: 1 }], hasBackpack: false,
      contentRegistry: registry, knownRecipeIds: ['planks'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update(model);
    const skillName = registry.compiled.skillNodes.find(({ id }) => id === 'greenhouse_charter')!.name;
    expect(kitCraftResult(ui).hover()).toBe(`Requires ${skillName} rank 1`);
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).not.toHaveBeenCalled();
    ui.update({ ...model, skills: { nodes: [], tracks: [], ranks: [{ nodeId: 'greenhouse_charter', rank: 1 }], balanceBronze: 0n } });
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).not.toHaveBeenCalled();
    ui.update({ ...model, skills: { nodes: [], tracks: [], ranks: ['farmcraft', 'barreling', 'greenhouse_charter'].map(nodeId => ({ nodeId, rank: 1 })), balanceBronze: 0n } });
    kitCraftResult(ui).press();
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('planks', false);
  });

  it('locks a workbench result at range and unlocks it beside the station', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    const inventory = Array.from({ length: 9 }, (_, index) => ({
      container: 'crafting' as const, index,
      itemKind: index === 4 ? 'empty' : 'plank',
      quantity: index === 4 ? 0 : 1,
    }));
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.update({ ...model, nearbyCraftingStations: [] });
    const result = overworldUiLayout(480, 270).craftingResult;
    ui.pointerMove({ x: result.x + 4, y: result.y + 4 });
    expect(ui.tooltipText()).toBe('Requires a Workbench within 2 tiles');
    ui.pointerDown({ x: result.x + 4, y: result.y + 4 }, 0, {});
    expect(handlers.craftInventoryRecipe).not.toHaveBeenCalled();

    ui.update({ ...model, nearbyCraftingStations: ['workbench'] });
    ui.pointerDown({ x: result.x + 4, y: result.y + 4 }, 0, {});
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('chest', false);
  });

  it('crafts a manually arranged unknown recipe without recipe-book knowledge', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [0, 2, 3, 4, 5].map((index) => ({
        container: 'crafting' as const, index, itemKind: 'plank', quantity: 4,
      })),
      hasBackpack: false,
      nearbyCraftingStations: ['workbench'],
      knownRecipeIds: [],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const result = overworldUiLayout(480, 270).craftingResult;
    ui.pointerDown({ x: result.x + 4, y: result.y + 4 }, 0, {});
    expect(handlers.craftInventoryRecipe).toHaveBeenCalledWith('boat', false);
    expect(handlers.ghostFillCraftingRecipe).not.toHaveBeenCalled();
  });

  it('clicks a visible recipe-book row to request ghost fill', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'plank', quantity: 4 }], hasBackpack: false,
      nearbyCraftingStations: [],
      knownRecipeIds: ['planks', 'sticks', 'torch', 'campfire', 'workbench'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const workbenchRow = overworldUiLayout(480, 270).craftingRecipeRows[4]!;
    ui.pointerDown({ x: workbenchRow.x + 2, y: workbenchRow.y + 2 }, 0, {});
    expect(handlers.ghostFillCraftingRecipe).toHaveBeenCalledWith('workbench');
    const selected = ui as unknown as { selectedCraftingRecipeId: string | null };
    expect(selected.selectedCraftingRecipeId).toBe('workbench');
    ui.pointerDown({ x: workbenchRow.x + 2, y: workbenchRow.y + 2 }, 0, {});
    expect(selected.selectedCraftingRecipeId).toBeNull();
    expect(handlers.ghostFillCraftingRecipe).toHaveBeenCalledTimes(1);
  });

  describe('recipe placement confirmation (BUG-037)', () => {
    const settle = async () => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); };
    function craftingUi() {
      const handlers = callbacks();
      const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
      ui.openWindow = 'crafting';
      ui.update({
        width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
        inventory: [], hasBackpack: false, nearbyCraftingStations: [],
        knownRecipeIds: ['planks', 'sticks', 'torch', 'campfire', 'workbench'],
        audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
        dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
        raining: false, weatherMode: 'auto', prompt: null, toast: null,
      });
      const internal = ui as unknown as {
        selectedCraftingRecipeId: string | null;
        placeCraftingRecipe(id: string): void;
        craftingRecipeEntryAt(point: { x: number; y: number }): { recipeId: string } | undefined;
      };
      const layout = overworldUiLayout(480, 270);
      /** Clicks the legacy canvas row showing the recipe. */
      const clickRow = (recipeId: string) => {
        const row = layout.craftingRecipeRows.find((rect) => internal.craftingRecipeEntryAt({ x: rect.x + 2, y: rect.y + 2 })?.recipeId === recipeId)!;
        ui.pointerDown({ x: row.x + 2, y: row.y + 2 }, 0, {});
      };
      const clickAway = () => {
        const cell = layout.craftingSlots[4]!;
        ui.pointerDown({ x: cell.x + 8, y: cell.y + 8 }, 0, {});
      };
      return { ui, handlers, internal, clickRow, clickAway, fill: vi.mocked(handlers.ghostFillCraftingRecipe) };
    }

    it('rolls a refused press from the legacy row back to the confirmed recipe', async () => {
      const { internal, clickRow, fill } = craftingUi();
      fill.mockReturnValueOnce(Promise.resolve());
      clickRow('workbench'); await settle();
      expect(internal.selectedCraftingRecipeId).toBe('workbench');
      fill.mockReturnValueOnce(Promise.reject(new Error('container_full')));
      clickRow('torch');
      expect(internal.selectedCraftingRecipeId).toBe('torch');
      await settle();
      expect(fill).toHaveBeenLastCalledWith('torch');
      expect(internal.selectedCraftingRecipeId).toBe('workbench');
    });

    it('ignores a success that arrives after the crafting window closes', async () => {
      const { ui, handlers, internal, fill } = craftingUi();
      let confirm!: () => void;
      fill.mockReturnValueOnce(new Promise<void>((resolve) => { confirm = resolve; }));
      internal.placeCraftingRecipe('workbench');
      ui.openWindow = null;
      expect(handlers.closeCrafting).toHaveBeenCalledTimes(1);
      confirm(); await settle();
      ui.openWindow = 'crafting';
      fill.mockReturnValueOnce(Promise.reject(new Error('container_full')));
      internal.placeCraftingRecipe('torch'); await settle();
      // The late success is not a fallback, so the refused press leaves no ghost behind.
      expect(internal.selectedCraftingRecipeId).toBeNull();
    });

    it('does not bring back a ghost the player dismissed by clicking away', async () => {
      const { internal, clickRow, clickAway, fill } = craftingUi();
      fill.mockReturnValueOnce(Promise.resolve());
      clickRow('workbench'); await settle();
      clickAway();
      expect(internal.selectedCraftingRecipeId).toBeNull();
      fill.mockReturnValueOnce(Promise.reject(new Error('container_full')));
      internal.placeCraftingRecipe('torch'); await settle();
      expect(internal.selectedCraftingRecipeId).toBeNull();
    });

    it('ignores a late success for a placement the player already dismissed', async () => {
      const { internal, clickRow, clickAway, fill } = craftingUi();
      let confirm!: () => void;
      fill.mockReturnValueOnce(new Promise<void>((resolve) => { confirm = resolve; }));
      clickRow('workbench');
      clickAway();
      confirm(); await settle();
      fill.mockReturnValueOnce(Promise.reject(new Error('container_full')));
      internal.placeCraftingRecipe('torch'); await settle();
      expect(internal.selectedCraftingRecipeId).toBeNull();
    });
  });

  it('explains an unavailable crafting station when hovering its visible recipe', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, nearbyCraftingStations: [],
      knownRecipeIds: ['planks', 'fruit_press'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    // Registry projections are canonical-id ordered, so fruit_press precedes planks.
    const recipeRow = overworldUiLayout(480, 270).craftingRecipeRows[0]!;
    ui.pointerMove({ x: recipeRow.x + 2, y: recipeRow.y + 2 });
    expect(ui.tooltipText()).toBe('Requires a Workbench within 2 tiles');
  });

  it('clears a selected recipe when clicking away and labels hovered ghost ingredients', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, nearbyCraftingStations: [],
      knownRecipeIds: ['workbench'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const recipeRow = layout.craftingRecipeRows[0]!;
    ui.pointerDown({ x: recipeRow.x + 2, y: recipeRow.y + 2 }, 0);

    const firstGhost = layout.craftingSlots[0]!;
    ui.pointerMove({ x: firstGhost.x + 8, y: firstGhost.y + 8 });
    expect(ui.tooltipText()).toBe('Wooden Planks');

    ui.pointerDown({ x: firstGhost.x + 8, y: firstGhost.y + 8 }, 0);
    const selected = ui as unknown as { selectedCraftingRecipeId: string | null };
    expect(selected.selectedCraftingRecipeId).toBeNull();
    expect(ui.tooltipText()).toBeNull();
  });

  it('filters only the player-known recipe rows by recipe or output name', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, nearbyCraftingStations: [],
      knownRecipeIds: ['planks', 'sticks', 'workbench'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const internal = ui as unknown as {
      recipeFilterText: string;
      recipeBookEntries: () => readonly { readonly recipeId: string }[];
    };
    internal.recipeFilterText = 'bench';
    expect(internal.recipeBookEntries().map((entry) => entry.recipeId)).toEqual(['workbench']);
    internal.recipeFilterText = 'stick';
    expect(internal.recipeBookEntries().map((entry) => entry.recipeId)).toEqual(['sticks']);
  });

  it('tells the workbench every known recipe while the recipe book is searched (BUG-181)', () => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    const update = vi.fn(), internal = ui as unknown as { recipeFilterText: string; retainedMenus: unknown };
    ui.openWindow = 'crafting';
    internal.retainedMenus = { update };
    internal.recipeFilterText = 'stick';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, nearbyCraftingStations: [], contentRegistry: bootstrapContentRegistry(),
      knownRecipeIds: ['planks', 'sticks', 'workbench'],
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const shown = update.mock.lastCall![0] as { recipeFilter: string; crafting: { recipes: readonly { id: string }[] } };
    expect(shown.recipeFilter).toBe('stick');
    expect(shown.crafting.recipes.map(recipe => recipe.id).sort()).toEqual(['planks', 'sticks', 'workbench']);
  });

  it('starts even distribution from an already-held cursor stack without Shift', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'plank', quantity: 10 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const targets = layout.craftingSlots.slice(0, 3);
    const first = targets[0]!;
    ui.pointerDown({ x: first.x + 4, y: first.y + 4 }, 0);
    for (const slot of targets.slice(1)) ui.pointerMove({ x: slot.x + 4, y: slot.y + 4 });
    const last = targets[2]!;
    ui.pointerUp({ x: last.x + 4, y: last.y + 4 }, 0);
    expect(handlers.inventoryCursorQuickCraft).toHaveBeenCalledWith([
      { container: 'crafting' as const, index: 0 },
      { container: 'crafting' as const, index: 1 },
      { container: 'crafting' as const, index: 2 },
    ], 'even');
  });

  it('uses right-drag to place one cursor item in each visited slot', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], cursorStack: { itemKind: 'plank', quantity: 9 }, hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const targets = layout.craftingSlots.slice(0, 3);
    const first = targets[0]!;
    ui.pointerDown({ x: first.x + 4, y: first.y + 4 }, 2);
    for (const slot of targets.slice(1)) ui.pointerMove({ x: slot.x + 4, y: slot.y + 4 });
    const lastPoint = { x: targets[2]!.x + 4, y: targets[2]!.y + 4 };
    ui.pointerUp(lastPoint, 2);
    expect(handlers.inventoryCursorQuickCraft).toHaveBeenCalledWith([
      { container: 'crafting' as const, index: 0 },
      { container: 'crafting' as const, index: 1 },
      { container: 'crafting' as const, index: 2 },
    ], 'one_each');
  });

  it('shows and permits dragging from the eight default inventory cells while crafting', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'backpack' as const, index: 0, itemKind: 'wood', quantity: 3 }], hasBackpack: false,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const layout = overworldUiLayout(480, 270);
    const source = layout.craftingInventorySlots[0]!;
    const target = layout.craftingSlots[8]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0);
    ui.pointerMove({ x: target.x + 4, y: target.y + 4 });
    ui.pointerUp({ x: target.x + 4, y: target.y + 4 }, 0);
    expect(handlers.inventoryCursorClick).toHaveBeenCalledWith('backpack', 0, 'left');
  });

  it('shift-clicks inventory items into crafting even after a backpack is equipped', () => {
    const handlers = callbacks();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, handlers);
    ui.openWindow = 'crafting';
    ui.update({
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [{ container: 'hotbar' as const, index: 0, itemKind: 'wood', quantity: 8 }], hasBackpack: true,
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto', prompt: null, toast: null,
    });
    const source = overworldUiLayout(480, 270).inventoryHotbarSlots[0]!;
    ui.pointerDown({ x: source.x + 4, y: source.y + 4 }, 0, { shift: true });
    ui.pointerUp({ x: source.x + 4, y: source.y + 4 }, 0, { shift: true });
    expect(handlers.quickMoveInventoryItem).toHaveBeenCalledWith('hotbar', 0, ['crafting']);
  });
});


describe('mobile control settings', () => {
  it('changes handedness and drags bottom clearance through retained settings controls', () => {
    const setTouchControlPreferences = vi.fn();
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, {
      ...callbacks(), setTouchControlPreferences,
    });
    const model = {
      width: 480, height: 270, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, touchControls: true,
      touchControlPreferences: { swapped: false, bottomOffset: 0 },
      audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
      raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
    };
    ui.openWindow = 'settings';
    ui.update(model);
    const layout = overworldUiLayout(480, 270);
    const tab = layout.settingsTabs.controls;
    ui.pointerDown({ x: tab.x + 2, y: tab.y + 2 }, 0, { pointerType: 'touch' });
    ui.pointerUp({ x: tab.x + 2, y: tab.y + 2 }, 0);
    const toggle = layout.touchSwapToggle;
    ui.pointerDown({ x: toggle.x + 2, y: toggle.y + 2 }, 0, { pointerType: 'touch' });
    ui.pointerUp({ x: toggle.x + 2, y: toggle.y + 2 }, 0);
    expect(setTouchControlPreferences).toHaveBeenLastCalledWith({ swapped: true, bottomOffset: 0 });
    ui.update({ ...model, touchControlPreferences: { swapped: true, bottomOffset: 0 } });
    const slider = layout.touchBottomOffsetSlider;
    ui.pointerDown({ x: slider.x, y: slider.y + 8 }, 0, { pointerType: 'touch' });
    ui.pointerMove({ x: slider.x + slider.width / 2, y: slider.y + 8 });
    ui.pointerUp({ x: slider.x + slider.width / 2, y: slider.y + 8 }, 0);
    expect(setTouchControlPreferences).toHaveBeenLastCalledWith({ swapped: true, bottomOffset: 60 });
    setTouchControlPreferences.mockClear();
    ui.openWindow = 'inventory';
    ui.pointerMove({ x: slider.x + slider.width, y: slider.y + 8 });
    expect(setTouchControlPreferences).not.toHaveBeenCalled();
  });
});


describe('integrated Cinder danger status', () => {
  it.each([320, 360])('keeps native status inside its existing bounds and controls at %i', width => {
    const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
    const internals = ui as unknown as {zoneRibbon: {drawStacked: (...args: unknown[]) => void}; drawStatus(context: CanvasRenderingContext2D): void; zoneCollapsed: boolean};
    const stacked = vi.spyOn(internals.zoneRibbon, 'drawStacked').mockImplementation(() => {});
    const model = {width, height: 180, connected: true, playerCount: 1, selectedSlot: 0,
      inventory: [], hasBackpack: false, audioVolumes: {master: 1, music: 1, sfx: 1}, canAdministerWorld: false,
      dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0, raining: false,
      weatherMode: 'auto' as const, prompt: null, toast: null};
    const layout = overworldUiLayout(width, 180);
    expect(layout.status.x + layout.status.width).toBeLessThan(layout.minimap.x);
    for (const [dangerNotice, label] of [['protected', 'Protected'], ['boundary', 'Danger near'], ['hostile', 'Hostile']] as const) {
      ui.update({...model, dangerNotice});
      internals.drawStatus({} as CanvasRenderingContext2D);
      expect(stacked).toHaveBeenLastCalledWith({}, 'Cinderwake', label, layout.status);
      ui.pointerDown({x: layout.status.x + 45, y: layout.status.y + 12}, 0);
      expect(internals.zoneCollapsed).toBe(true);
      ui.pointerDown({x: layout.collapsedZoneTab.x + 5, y: layout.collapsedZoneTab.y + 5}, 0);
      expect(internals.zoneCollapsed).toBe(false);
    }
    ui.update({...model, dangerNotice: 'hostile', dangerPlace: 'Hostile camp'});
    internals.drawStatus({} as CanvasRenderingContext2D);
    expect(stacked).toHaveBeenLastCalledWith({}, 'Hostile camp', 'Hostile', layout.status);
    ui.update({...model, landName: 'High Moor', dangerNotice: 'hostile', dangerPlace: 'Hostile camp'});
    internals.drawStatus({} as CanvasRenderingContext2D);
    expect(stacked).toHaveBeenLastCalledWith({}, 'Hostile camp', 'Hostile', layout.status);
    ui.update({...model, dangerNotice: null});
    ui.pointerMove({x: layout.status.x + 45, y: layout.status.y + 12});
    expect(ui.tooltipText() ?? '').not.toMatch(/enem/i);
  });
});

it('reuses authored frame geometry across HUD updates and refreshes it when layout inputs change', () => {
  const ui = new OverworldUi({} as UiSkin, {} as PixelUi, {} as OverworldUiItemArt, callbacks());
  const view = ui as unknown as { layout: OverworldUiLayout };
  const base = {
    width: 640, height: 360, connected: true, playerCount: 3, selectedSlot: 0,
    inventory: [], hasBackpack: true, contentRegistry: bootstrapContentRegistry(),
    audioVolumes: { master: 1, music: 1, sfx: 1 }, canAdministerWorld: false,
    dateLabel: 'Spring 1', timeLabel: '06:00', timeFraction: 0,
    raining: false, weatherMode: 'auto' as const, prompt: null, toast: null,
  };
  ui.update(base);
  const original = view.layout;
  const status = { textContent: '' };
  Object.defineProperty(ui, 'watchStatusOutput', { value: status });
  const skillPointNotice = { track: 'magic' as const, points: 1 };
  ui.update({ ...base, skillPointNotice });
  expect(status.textContent).toContain('Press K');
  expect(original.contentFrames.size).toBeGreaterThan(0);
  ui.update({ ...base, playerCount: 4, selectedSlot: 2, timeFraction: 0.2 });
  expect(view.layout).toBe(original);

  for (const change of [{ width: 480 }, { height: 270 }, { canAdministerWorld: true },
    { touchControls: true }, { delveActive: true }, { pwaUpdateStatus: 'current' as const }, { contentRegistry: { ...base.contentRegistry } }]) {
    ui.update(base);
    const previous = view.layout;
    ui.update({ ...base, ...change });
    expect(view.layout).not.toBe(previous);
  }

  ui.update({ ...base, touchControls: true, skillPointNotice });
  expect(status.textContent).toBe('1 new Magic skill point. Tap the notice to open Skills.');
  const shipHold = { id: 1n, boatId: 2n, capacity: 8, cells: [] };
  ui.update({ ...base, shipHold });
  const aboard = view.layout;
  ui.update({ ...base, shipHold: { ...shipHold } });
  expect(view.layout).toBe(aboard);
  ui.update({ ...base, shipHold: { ...shipHold, capacity: 16 } });
  expect(view.layout).not.toBe(aboard);
});
