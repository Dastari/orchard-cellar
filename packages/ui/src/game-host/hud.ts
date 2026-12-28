import { sentenceCase } from '../wording.js';
import type { ContentRegistry, ItemStack } from '@orchard/sim';
import { MAIN_HAND_SELECTED_SLOT, isMainHandSelectedSlot } from '@orchard/sim/container-addressing';
import { containsPoint, type UiPoint, type UiRect } from '../geometry.js';
import { paintUiSkin, type UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { paintUiHudPlaque, UI_HUD_INK } from '../kit/components/hud-game.js';
import { drawOutlinedPixelText, measurePixelText } from '../pixel-ui.js';
import { UI_ARRIVAL_WHOLE_HEIGHT, uiArrival, type UiArrivalModel, type UiZoneHeaderModel } from '../kit/components/hud-chrome.js';
import { uiPrivateSign, uiPrivateSignSize, type UiPrivateSignModel } from '../kit/components/private-sign.js';
import { uiRoundMap, uiRoundMapSize, type UiRoundMapElement, type UiRoundMapMark, type UiRoundMapModel, type UiRoundMapSize } from '../kit/components/round-map.js';
import { UI_BAR_SWITCH, uiBarSwitch } from '../kit/components/bar-switch.js';
import { forecastLabel } from '../kit/components/forecast-line.js';
import { uiHotbar, type UiSlotOptions, type UiSlotStatus } from '../kit/components/inventory.js';
import { uiPurse, uiPurseWidth } from '../kit/components/purse.js';
import { UI_STATUS_EFFECTS_EDGE, UI_STATUS_EFFECTS_HEIGHT, uiStatusEffects, uiStatusEffectsWidth, type UiStatusEffect } from '../kit/components/status-effects.js';
import { uiTooltip } from '../kit/components/tooltip.js';
import { uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { HUD_SHORTCUT, HUD_SHORTCUTS, hudHotbarSize, hudShortcutGrid, touchControlLayout, touchControlsUseCompactLayout, type TouchControlPreferences } from '../touch-control-layout.js';
import { barOfSlot, barSlot } from '@orchard/sim/inventory-layout';
import { UI_UNIT_HEIGHT, UI_UNIT_MIN_WIDTH, UI_UNIT_REACH, uiUnitFrame, uiUnitWidth, type UiUnitFrameElement, type UiUnitKind, type UiUnitModel, type UiUnitPart, type UiUnitSize } from '../kit/components/unit-frame.js';
import type { UiVitalValues } from '../kit/components/vitals.js';
import { uiFixed } from '../kit/layout/box.js';
import { scrollUiElement } from '../kit/layout/scroll.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { UI_LOOK_BUTTON_SPILL, lookDiscCentre, paintLookDisc, type LookPicture } from '../kit/components/look-buttons.js';

export type GameHudSurface = 'zoneMinimap' | 'hotbarVitals' | 'targetEffects';
export interface GameHudEffect extends UiStatusEffect { readonly effectKind: string }
export interface GameHudMenu { readonly name: string; readonly open: boolean }
export interface GameHudModel {
  /** Changes whenever a connection or player identity changes. */
  readonly sessionKey: string;
  /** Watch data is already gated by the equipped authoritative watch slot. */
  readonly zone: Omit<UiZoneHeaderModel, 'collapsed'> & { readonly description?: string; readonly moon?: { readonly phase: number; readonly label: string } };
  /** What the carried instruments give the round map (UI-D6). Without a compass it points nowhere, without a field map it has no zoom and no large map. */
  readonly instruments?: { readonly compass: boolean; readonly fieldMap: boolean };
  /** Rooms are drawn twice as large as the open land. */
  readonly indoors?: boolean;
  /** What the compass points at, the first one first. */
  readonly mapMarks?: readonly UiRoundMapMark[];
  /** The land somebody has just walked into; its name shows for a few seconds. */
  readonly arrival?: UiArrivalModel;
  /** While one is where one should not be. */
  readonly privateSign?: UiPrivateSignModel;
  /** Where the followed quests lie now, for what has to keep clear of them. */
  readonly questsAt?: UiRect;
  readonly minimapTrackingEnabled: boolean;
  readonly trackedQuestCount?: number;
  readonly touchControls?: { readonly enabled: boolean; readonly preferences: TouchControlPreferences };
  /** The hotbar's stacks by hotbar index and the Main Hand weapon; `selectedSlot` is the stored selection (a hotbar
   * index, or `MAIN_HAND_SELECTED_SLOT` for the weapon). */
  readonly inventory: {
    readonly hotbar: readonly { readonly index: number; readonly stack: ItemStack }[];
    readonly mainHand: ItemStack | null;
    readonly selectedSlot: number; readonly balanceBronze: bigint;
  };
  /** Only for a character who knows spells. `shown` is the bar the number keys work on, 0 for the item bar; `upper` is the
   * spell bar above the item bar when both are on screen. Places have their stored number (`barSlot`). */
  readonly spellBars?: { readonly shown: number; readonly upper: number; readonly both: boolean; readonly stacks: readonly { readonly slot: number; readonly stack: ItemStack }[]; readonly armedSlot: number | null };
  readonly player?: { readonly id: string; readonly name?: string; readonly values: UiVitalValues; readonly hunger?: { readonly current: number; readonly maximum: number }; readonly vigourDenied?: boolean };
  readonly target?: { readonly id: string; readonly name: string; readonly values: UiVitalValues; readonly kind?: Exclude<UiUnitKind, 'player'>;
    /** What it is, in a word or two. */ readonly doing?: string; /** The health is a number of steps: a bar without words. */ readonly healthInSteps?: boolean };
  readonly effects: readonly GameHudEffect[];
  readonly ticksPerSecond: number;
  /** Drawing remains independent of the coordinator's runtime input eligibility. */
  readonly visible?: Partial<Record<GameHudSurface, boolean>>;
  readonly controls?: { readonly weapon?: boolean; readonly crafting?: boolean; readonly build?: boolean; readonly system?: boolean;
    /** A menu of the homestead that can open here, by the name it goes by. */ readonly workshop?: GameHudMenu | undefined; readonly railway?: GameHudMenu | undefined; /** The board with the work of a town, where there is one. */ readonly work?: GameHudMenu | undefined };
}
export interface GameHudCallbacks {
  readonly focusSurface?: (surface: GameHudSurface) => void;
  readonly selectHotbar: (index: number) => void;
  /** A press on a place of a spell bar, by its stored number. */
  readonly pressSpellSlot?: (slot: number) => void;
  readonly turnBar?: (step: 1 | -1) => void;
  readonly toggleInventory: () => void;
  readonly toggleCrafting: () => void;
  readonly toggleBuild?: () => void;
  readonly toggleMenu?: (menu: 'workshop' | 'railway' | 'work') => void;
  readonly openSystem: () => void;
  readonly openCharacter?: () => void;
  readonly openFieldMap?: () => void;
  readonly openOnlinePlayers: () => void;
  /** The coordinator must also compare this ID with its current local target. */
  readonly clearTarget: (expectedTargetId: string) => void;
}
export interface GameHudPainters {
  readonly itemLabel: (stack: ItemStack) => string;
  /** Icon only, in the slot's icon well: the kit slot draws the count, wear bar and hotkey. */
  readonly drawItem: (context: CanvasRenderingContext2D, bounds: UiRect, stack: ItemStack) => void;
  /** The live content registry, so hotbar wear bars read authored (published or Studio) durability. */
  readonly contentRegistry?: () => ContentRegistry | undefined;
  /** The art of the items, for the piece that stands on a drawing. */
  readonly artwork?: UiSlotOptions['artwork'];
  /** The cooldown of a spell in a slot, and what is missing to use it. */
  readonly slotStatus?: (index: number, bar: number) => UiSlotStatus | null;
  readonly drawPlayerHead: (context: CanvasRenderingContext2D, playerId: string, bounds: UiRect) => void;
  readonly drawTargetPortrait: (context: CanvasRenderingContext2D, targetId: string, bounds: UiRect) => void;
  readonly drawMinimap: (context: CanvasRenderingContext2D, bounds: UiRect, zoom: number, trackingEnabled: boolean) => void;
  readonly drawMoon: (context: CanvasRenderingContext2D, bounds: UiRect, phase: number) => void;
  readonly drawEffect: (context: CanvasRenderingContext2D, bounds: UiRect, effectKind: string) => void;
}
function place(node: UiElement, rect: UiRect): void {
  node.setStyle({ position: 'absolute', inset: { left: uiFixed(rect.x), top: uiFixed(rect.y) }, width: uiFixed(Math.max(0, rect.width)), height: uiFixed(Math.max(0, rect.height)) });
}
/** Compact touch page tabs: the HUD plaque with its word in outlined text, lit gold when its page is showing. */
const compactTab: NonNullable<Parameters<typeof uiButton>[0]['face']> = (element, { context, art, hovered, focused, pressed }) => {
  const r = element.rect, text = String(element.props['label']), active = element.props['tone'] === 'primary';
  paintUiHudPlaque(context, art, r, { pressed, lit: hovered || focused });
  const width = measurePixelText(text);
  drawOutlinedPixelText(context, art.pixel, text, r.x + Math.floor((r.width - width) / 2), r.y + Math.floor((r.height - 7) / 2) + (pressed ? 1 : 0), { color: active ? UI_HUD_INK.gold : UI_HUD_INK.cream, outlineColor: UI_HUD_INK.outline });
};
/** Shortcuts whose picture is drawn in the brass of the bar. */
const SHORTCUT_PICTURES: Readonly<Record<string, LookPicture>> = { 'hud.gear': 'gear', 'hud.hammer': 'hammer', 'hud.wrench': 'wrench' };
/** The approved desktop row: three shortcuts, the ten-slot hotbar and the main hand. */
const HUD_ROW_WIDTH = 3 * 30 + 298 + 34;
/** Widest purse plate: every coin of a five-digit gold balance; beyond that the plate shortens its coins. */
const HUD_PURSE_MAX = 150;
export type GameHudArrangement = 'row' | 'stacked';
/** Keyboard-and-mouse play always gets the one-row HUD when the row fits (the game's desktop logical viewport is
 * about 480x270 or 640x360). Touch play and screens too narrow for the row keep the stacked phone arrangement. */
export function gameHudArrangement(width: number, touch: boolean): GameHudArrangement {
  return touch || width < HUD_ROW_WIDTH + 8 ? 'stacked' : 'row';
}
/** The frames are drawn full where two of them stand over a hotbar of one row; phones and narrow windows get the small ones. */
export function gameHudFrameSize(width: number, touch: boolean): UiUnitSize { return gameHudArrangement(width, touch) === 'row' ? 'full' : 'small'; }
/** Top of the player's frame in the non-touch HUD; it stands directly on the hotbar (the shortcuts live in the
 * bottom-left corner, never above the frames). */
export function gameHudFramesTop(width: number, height: number, twoBars = false): number {
  return Math.max(0, height - 6 - hudHotbarSize(width).height - (twoBars ? BAR_PITCH : 0) - 4 - UI_UNIT_HEIGHT[gameHudFrameSize(width, false)]);
}
/** The same with room for the player's effects above the frame. Chat keeps this clear at all times, so that it does not
 * jump whenever an effect comes or goes. */
export function gameHudCharacterTop(width: number, height: number, twoBars = false): number { return Math.max(0, gameHudFramesTop(width, height, twoBars) - EFFECTS_ABOVE); }
/** From one bar to the one above it, and from a bar to its switch. */
const BAR_PITCH = 33, SWITCH_GAP = 3;
/** On a phone the switch beside a bar of one row reaches up past it, so that a thumb finds both halves. */
const THUMB_SWITCH_HEIGHT = 48;
/** The usual width of a message with a key and a few words. */
const MESSAGE_WIDTH = 200;
const EFFECTS_ABOVE = UI_STATUS_EFFECTS_HEIGHT + 2;
/** Two small frames side by side. The player's place never moves when a target comes, goes or changes. */
const SMALL_FRAMES_WIDTH = 214, FRAMES_GAP = 4;
/** Logical pixels to a tile of open land under the full glass. At the usual zoom the glass is as wide as the player's sight. */
const MAP_ZOOM = { least: 1, usual: 2, most: 4 } as const;
/** From this height up there is room for the full round map beside the frames and the list of quests. */
const FULL_MAP_HEIGHT = 300;
/** The followed quests of a phone, and the room round the player they leave free: the name stands well above the head. */
const QUESTS = { width: 170, least: 38, most: 96 } as const, PLAYER_ROOM = { side: 36, above: 100, below: 12 } as const;
function scoped(node: UiElement): UiElement { node.setProps({ singlePointer: true }); return node; }
const VITAL_MAXIMA = { health: 'maxHealth', mana: 'maxMana', vigour: 'maxVigour' } as const;
function vitalLabel(kind: keyof typeof VITAL_MAXIMA, value: UiVitalValues, centi: boolean): string {
  const number = (n: number | undefined) => n === undefined ? '—' : centi ? (n / 100).toFixed(1) : String(Math.round(n));
  return `${sentenceCase(kind)} ${number(value[kind])} / ${number(value[VITAL_MAXIMA[kind]])}`;
}
function vitalAmounts(values: UiVitalValues, unit: number): Pick<UiUnitModel, 'health' | 'mana' | 'vigour'> {
  const { mana, maxMana, vigour, maxVigour } = values;
  return { health: { now: values.health / unit, full: values.maxHealth / unit }, ...(mana === undefined || maxMana === undefined ? {} : { mana: { now: mana / unit, full: maxMana / unit } }),
    ...(vigour === undefined || maxVigour === undefined ? {} : { vigour: { now: vigour / unit, full: maxVigour / unit } }) };
}
function playerUnit(player: NonNullable<GameHudModel['player']>): UiUnitModel {
  return { name: player.name ?? '', kind: 'player', ...vitalAmounts(player.values, 100), vigourDenied: player.vigourDenied === true,
    ...(player.hunger ? { hunger: { now: player.hunger.current / 100, full: player.hunger.maximum / 100 } } : {}) };
}
/** Holds the place of a frame that is not shown. */
const NOBODY: UiUnitModel = { name: '', kind: 'player', health: { now: 1, full: 1 } };
/** Friends and animals show their health only once they are hurt. */
function targetUnit(target: NonNullable<GameHudModel['target']>): UiUnitModel {
  const { kind = 'enemy', values } = target, peaceful = kind === 'person' || kind === 'animal';
  return { name: target.name, kind, ...(target.doing ? { doing: target.doing } : {}), ...(peaceful && values.health >= values.maxHealth ? {} : target.healthInSteps ? { health: { now: values.health, full: values.maxHealth, wordless: true } } : vitalAmounts(values, 1)) };
}
/** `effects` only while they stand in the top left corner, as on a phone; above the frames they belong to `rest`. */
export interface GameHudPlaces { readonly map: UiRect; readonly effects: UiRect | null; readonly bars: UiRect; readonly target: UiRect | null; readonly rest: readonly UiRect[] }
/** Three production compositions, sharing the host's snapshot and command transport.
 * No subscriptions, inventory controller, prediction, timers, DOM listeners or RAF. */
export class GameHud {
  readonly roots: Readonly<Record<GameHudSurface, UiRoot>>;
  private model: GameHudModel | null = null;
  private width = 0; private height = 0;
  private mapCollapsed = false; /** Thumb buttons set high on a low screen, or the followed quests of a small phone leave no room for the open map. */ private mapCrowded = false; private compactMapExpanded = false; private mapZoom: number = MAP_ZOOM.usual;
  private readonly arrival: UiElement;
  private readonly privateSign: UiElement; private privateSignSmall = false;
  private readonly map: UiRoundMapElement;
  private readonly hotbar: UiElement;
  private readonly upperBar: UiElement;
  private readonly barSwitch: UiElement;
  /** Both bars are on screen now: the player wants it and there is room. */
  private bothBars = false;
  private readonly hotbarPanel: UiElement;
  private hoveredSlot: number | null = null;
  private tipSlot: () => number | null = () => null;
  private shownTipSlot: number | null = null;
  private hotbarTip: UiElement | null = null;
  private readonly player: UiElement;
  private readonly playerFrame: UiUnitFrameElement;
  private readonly purse: UiElement;
  private readonly weapon: UiElement;
  private readonly crafting: UiElement;
  private readonly workshop: UiElement; private readonly work: UiElement;
  private readonly railway: UiElement;
  private readonly build: UiElement;
  private readonly system: UiElement;
  private readonly target: UiUnitFrameElement;
  private readonly effects: UiElement;
  private readonly effectViewport: UiElement;
  private compactPage: 'you' | 'status' | 'map' = 'you';
  private compactMounted = false;
  private shortcutsDocked = true;
  private shortcutsMountedDocked = true;
  private readonly compactViews: Record<'you' | 'status' | 'map', UiElement>;
  private readonly compactBodies: Record<'you' | 'status' | 'map', UiElement>;
  private readonly compactTabs: readonly UiElement[];
  private readonly compactMap: UiElement;
  private readonly compactEmptyStatus: UiElement;
  constructor(art: UiKitArt | undefined, private readonly callbacks: GameHudCallbacks, private readonly painters: GameHudPainters) {
    const activation = (): 'up' | 'down' => this.compactTouchLayout ? 'up' : 'down';
    this.roots = {
      zoneMinimap: new UiRoot({ art, scale: 1, label: 'Zone and minimap' }),
      hotbarVitals: new UiRoot({ art, scale: 1, label: 'Hotbar and resources' }),
      targetEffects: new UiRoot({ art, scale: 1, label: 'Target and effects' }),
    };
    // Repeat filtering is local to HUD controls; global digits and V stay with the game.
    for (const root of Object.values(this.roots)) root.mount(new UiElement({ id: 'hud.controls',
      style: { display: 'stack', width: 'grow', height: 'grow' },
      onKeyCapture: event => {
        if (event.key === 'Escape' && this.compactTouchLayout && root.focus.current?.isDescendantOf(this.compactViews[this.compactPage])) {
          this.focusCompactTabs(); return true;
        }
        return event.repeat === true && ['Enter', ' '].includes(event.key);
      },
    }));
    const mount = (surface: GameHudSurface, node: UiElement) => this.roots[surface].tree.children[0]!.append(node);
    this.map = uiRoundMap({ activateOn: activation, model: () => this.roundMap,
      land: (context, glass, tile) => { if (this.model) this.painters.drawMinimap(context, glass, tile, this.model.minimapTrackingEnabled); },
      drawMoon: (context, bounds) => { const moon = this.model?.zone.moon; if (moon) this.painters.drawMoon(context, bounds, moon.phase); },
      moonTip: () => this.model?.zone.moon?.label ?? '',
      nameTip: () => { const zone = this.model?.zone; return [zone?.title, this.model?.privateSign?.place, zone?.subtitle, zone?.description, zone?.watch && `${zone.watch.time} · ${zone.watch.date} · ${zone.watch.moon}`, zone?.forecast && forecastLabel(zone.forecast)].filter(Boolean).join('\n'); },
      onFold: () => { if (this.compactTouchLayout) { this.showCompactPage('you'); return; } if (this.mapCrowded) { if (this.model?.instruments?.fieldMap) this.callbacks.openFieldMap?.(); return; } const by = this.roots.zoneMinimap.focus.inputSource; if (this.compactQuestLayout) this.compactMapExpanded = !this.compactMapExpanded; else this.mapCollapsed = !this.mapCollapsed; this.sync(); this.focusVisibleMap(by); },
      ...(this.callbacks.openFieldMap && { onOpenMap: this.callbacks.openFieldMap }),
      onZoom: step => { this.mapZoom = Math.max(MAP_ZOOM.least, Math.min(MAP_ZOOM.most, this.mapZoom + step)); this.sync(); }, onPlayers: () => this.callbacks.openOnlinePlayers() });
    scoped(this.map); mount('zoneMinimap', this.map);
    this.arrival = uiArrival({ arrival: () => this.model?.arrival ?? null }); mount('zoneMinimap', this.arrival);
    this.privateSign = uiPrivateSign({ sign: () => this.model?.privateSign ?? null, small: () => this.privateSignSmall }); mount('zoneMinimap', this.privateSign);
    const bar = (upper: boolean): UiElement => { const of = () => this.barOf(upper); return scoped(uiHotbar({ id: upper ? 'game.hud.spell-bar' : 'game.hud.hotbar', container: 'inventory', count: 10, columns: 10, digitKeys: false,
      // The numbers stand on the bar the keys work on.
      hotkeys: () => !this.bothBars || of() === this.model?.spellBars?.shown, face: () => of() > 0 ? 'spell' : 'item',
      selected: () => this.markedOn(of()), stack: index => this.stack(index, of()),
      onSelect: index => { if (!this.model) return; if (of() === 0) this.callbacks.selectHotbar(index); else this.callbacks.pressSpellSlot?.(barSlot(of(), index)); },
      renderContent: (context, bounds, item) => this.painters.drawItem(context, bounds, item),
      ...(painters.artwork ? { artwork: painters.artwork } : {}), contentRegistry: () => this.painters.contentRegistry?.(), cellStatus: index => this.painters.slotStatus?.(index, of()) ?? null,
    })); };
    this.hotbar = bar(false); this.upperBar = bar(true);
    // The hovered (or keyboard-focused) slot's item, named in caps like the inventory windows, centred above that slot.
    const tipSlot = this.tipSlot = () => {
      const focused = this.barCells.indexOf(this.roots.hotbarVitals.focus.current!);
      return this.hoveredSlot ?? (focused < 0 ? null : focused);
    };
    const hotbarTip = uiTooltip(() => {
      const cell = tipSlot(), stack = cell === null ? null : this.stack(cell % 10, this.barOf(cell >= 10));
      return stack === null ? '' : this.painters.itemLabel(stack);
    }, new UiElement({ style: { display: 'flex', direction: 'column', gap: 2, width: 'grow', height: 'grow' }, children: [this.upperBar, this.hotbar] }), { width: 'grow', height: 'grow' }, { side: 'above', anchor: () => {
      const cell = tipSlot(); return cell === null ? null : this.barCells[cell]?.rect ?? null;
    } });
    this.hotbarTip = hotbarTip;
    this.hotbarPanel = new UiElement({ style: { display: 'stack' }, children: [hotbarTip], onPointerObserved: event => {
      const index = this.cellAt(event.point);
      if (index !== this.hoveredSlot) { this.hoveredSlot = index; hotbarTip.invalidate(); }
    } });
    mount('hotbarVitals', this.hotbarPanel);
    this.barSwitch = scoped(uiTooltip(() => { const bars = this.model?.spellBars; return bars ? [bars.shown === 0 ? 'Items' : `Spells ${bars.shown}`, ...(this.model?.touchControls?.enabled === true ? [] : ['Ctrl + wheel, or the key left of 1'])].join('\n') : ''; },
      uiBarSwitch({ id: 'game.hud.bar-switch', bar: () => (this.model?.spellBars?.shown ?? 0) + 1, face: () => this.model?.spellBars?.shown ? 'spell' : 'item', onStep: step => this.callbacks.turnBar?.(step) })
        .setStyle({ width: 'grow', height: 'grow' }), { width: 'grow', height: 'grow' }));
    mount('hotbarVitals', this.barSwitch);
    this.playerFrame = uiUnitFrame({ id: 'game.hud.player', label: 'You', model: () => this.model?.player ? playerUnit(this.model.player) : null,
      portrait: (context, bounds) => { const player = this.model?.player; if (player) this.painters.drawPlayerHead(context, player.id, bounds); },
      tooltip: part => this.playerTip(part) });
    let characterPressed = false;
    this.player = scoped(new UiElement({ id: 'game.hud.character', label: 'Open character', focusable: true,
      style: { display: 'stack' }, children: [this.playerFrame], pointerMode: 'capture',
      onPointer: (event, element) => {
        if (event.type === 'cancel') { characterPressed = false; return true; }
        if (event.type === 'down' && event.button === 0) { characterPressed = true; event.capture(); if (!this.compactTouchLayout) this.callbacks.openCharacter?.(); return true; }
        if (event.type === 'up' && characterPressed) { characterPressed = false; if (this.compactTouchLayout && containsPoint(element.clip, event.point)) this.callbacks.openCharacter?.(); return true; }
        return characterPressed;
      },
      onKey: event => { if (!['Enter', ' '].includes(event.key)) return false; if (!event.repeat) this.callbacks.openCharacter?.(); return true; },
    })); mount('hotbarVitals', this.player);
    this.purse = scoped(uiPurse({ id: 'game.hud.purse', balance: 0n, get activateOn() { return activation(); }, onOpen: () => this.callbacks.toggleInventory() })); mount('hotbarVitals', this.purse);
    // Shortcuts are small round buttons of the slot family: a symbol and no key letter (the hotkeys
    // stay in their tooltips). The main hand shows its equipped item, lit while it is selected.
    const roundShortcut = (id: string, tooltip: string | (() => string), press: () => void, icon: string | undefined,
      content?: { readonly shown: () => boolean; readonly draw: (context: CanvasRenderingContext2D, bounds: UiRect) => void }, lit?: () => boolean) => scoped(uiTooltip(tooltip,
      uiButton({ id, label: '', spill: UI_LOOK_BUTTON_SPILL, ariaLabel: typeof tooltip === 'string' ? tooltip : id === 'game.hud.weapon' ? 'Main Hand' : id === 'game.hud.railway' ? 'Railway' : id === 'game.hud.work' ? 'Work' : 'Workshop', get activateOn() { return activation(); }, onPress: press, layout: { width: 'grow', height: 'grow', padding: 0 },
        face: (element, { context, art, hovered, focused, pressed }) => {
          const r = element.rect, shown = content?.shown() ?? false, picture = shown || !icon ? undefined : SHORTCUT_PICTURES[icon], at = lookDiscCentre(r, pressed), well = { x: at.x - 8, y: at.y - 8, width: 16, height: 16 };
          paintLookDisc(context, r, { ...(picture ? { picture } : {}), pressed, hover: hovered || focused, lit: lit?.() ?? false });
          if (shown) content!.draw(context, well); else if (!picture && icon) paintUiSkin(context, art.skin.icon, icon, well);
        } })));
    this.weapon = roundShortcut('game.hud.weapon', () => { const item = this.model?.inventory.mainHand; return item ? `Main Hand · ${this.painters.itemLabel(item)} · V` : 'Main Hand · V'; },
      () => { if (this.model) this.callbacks.selectHotbar(MAIN_HAND_SELECTED_SLOT); }, 'touch.tool',
      { shown: () => Boolean(this.model?.inventory.mainHand),
        draw: (context, bounds) => { const item = this.model?.inventory.mainHand; if (item) this.painters.drawItem(context, bounds, item); } },
      () => this.model !== null && isMainHandSelectedSlot(this.model.inventory.selectedSlot));
    mount('hotbarVitals', this.weapon);
    const action = (id: string, _hotkey: string, icon: string, tooltip: string, press: () => void) => roundShortcut(id, tooltip, press, icon);
    this.crafting = action('game.hud.crafting', 'C', 'hud.wrench', 'Crafting · C', () => this.callbacks.toggleCrafting());
    this.build = action('game.hud.build', 'B', 'hud.hammer', 'Build · B', () => this.callbacks.toggleBuild?.());
    this.system = action('game.hud.system', 'M', 'hud.gear', 'Menu · Escape', () => this.callbacks.openSystem());
    // A homestead with machines or rails adds a disc for each, lit while its menu is open.
    const menu = (id: 'workshop' | 'railway' | 'work', icon: string) => roundShortcut(`game.hud.${id}`, () => this.model?.controls?.[id]?.name ?? '', () => this.callbacks.toggleMenu?.(id), icon,
      undefined, () => this.model?.controls?.[id]?.open === true);
    this.workshop = menu('workshop', 'hud.workshop'); this.railway = menu('railway', 'hud.railway'); this.work = menu('work', 'hud.work');
    for (const node of [this.system, this.build, this.crafting, this.workshop, this.railway, this.work]) mount('hotbarVitals', node);
    this.target = uiUnitFrame({ id: 'game.hud.target', label: 'Target', mirrored: true, reach: UI_UNIT_REACH, model: () => this.model?.target ? targetUnit(this.model.target) : null,
      portrait: (context, bounds) => { const target = this.model?.target; if (target) this.painters.drawTargetPortrait(context, target.id, bounds); },
      tooltip: part => { const target = this.model?.target; return !target || part === 'hunger' ? '' : part === 'name' ? [target.name, target.doing].filter(Boolean).join('\n') : vitalLabel(part, target.values, false); } });
    scoped(this.target); mount('targetEffects', this.target);
    this.effects = uiStatusEffects({ id: 'game.hud.effects', effects: [], ticksPerSecond: 20,
      renderIcon: (context, bounds, effect) => { const actual = this.model?.effects.find(row => row.id === effect.id); if (actual) this.painters.drawEffect(context, bounds, actual.effectKind); },
      layout: { width: 'fit', height: uiFixed(UI_STATUS_EFFECTS_HEIGHT), shrink: 0 },
    });
    let effectDrag: { pointerId: number; x: number; offset: number } | null = null;
    this.effectViewport = scoped(new UiElement({ id: 'game.hud.effect-scroll', pointerMode: 'capture', style: { display: 'stack', overflow: 'scroll-x' }, children: [this.effects],
      onPointer(event, element) {
        if (event.type === 'down' && event.button === 0) {
          if (event.pointerType === 'touch') effectDrag = { pointerId: event.pointerId, x: event.point.x, offset: element.scroll.x };
          event.capture(); return true;
        }
        if (effectDrag?.pointerId === event.pointerId) {
          if (event.type === 'move') scrollUiElement(element, effectDrag.offset + effectDrag.x - event.point.x, 0);
          if (event.type === 'up' || event.type === 'cancel') effectDrag = null;
        }
        return true;
      },
      onWheel(event, element) { scrollUiElement(element, element.scroll.x + (event.deltaX || event.deltaY), 0); return true; },
    })); mount('targetEffects', this.effectViewport);
    this.compactBodies = Object.fromEntries((['you', 'status', 'map'] as const).map(page => [page,
      new UiElement({ id: `game.hud.compact.${page}.body`, style: { display: 'stack', width: 'grow', height: uiFixed(112), shrink: 0 } }),
    ])) as Record<'you' | 'status' | 'map', UiElement>;
    this.compactEmptyStatus = uiText('No target\nor effects', { id: 'game.hud.compact.status.empty', align: 'center' });
    this.compactEmptyStatus.focusable = true;
    this.compactBodies.status.append(this.compactEmptyStatus);
    this.compactViews = Object.fromEntries((['you', 'status', 'map'] as const).map(page => {
      const view = scoped(uiScrollArea({ id: `game.hud.compact.${page}`, label: `${page} information`, visible: false }, [this.compactBodies[page]]));
      view.setProps({ touchScroll: true });
      view.pointerMode = 'capture';
      mount(page === 'you' ? 'hotbarVitals' : page === 'status' ? 'targetEffects' : 'zoneMinimap', view);
      return [page, view];
    })) as Record<'you' | 'status' | 'map', UiElement>;
    this.compactTabs = (['you', 'status'] as const).map(page => {
      const tab = scoped(uiButton({ id: `game.hud.compact.tab.${page}`, label: sentenceCase(page), size: 'sm', onPress: () => this.showCompactPage(page), face: compactTab }));
      mount('zoneMinimap', tab); return tab;
    });
    this.compactMap = scoped(uiButton({ id: 'game.hud.compact.toggle-map', label: 'Map', size: 'sm', face: compactTab, onPress: () => this.showCompactPage(this.compactPage === 'map' ? 'you' : 'map') }));
    mount('zoneMinimap', this.compactMap);
    this.sync();
  }
  private playerTip(part: UiUnitPart): string {
    const player = this.model?.player; if (!player || part === 'name') return '';
    return part !== 'hunger' ? vitalLabel(part, player.values, true) : player.hunger ? `Hunger ${(player.hunger.current / 100).toFixed(1)} / ${(player.hunger.maximum / 100).toFixed(1)}` : '';
  }
  private get compactTouchLayout(): boolean { return this.model?.touchControls?.enabled === true && touchControlsUseCompactLayout(this.width, this.height); }
  private showCompactPage(page: 'you' | 'status' | 'map'): void {
    if (page !== this.compactPage) { for (const root of Object.values(this.roots)) root.input.cancelPointers(); this.compactPage = page; }
    this.sync();
    if (this.compactTouchLayout) {
      const surface = page === 'you' ? 'hotbarVitals' : page === 'status' ? 'targetEffects' : 'zoneMinimap';
      const root = this.roots[surface];
      for (const other of Object.values(this.roots)) other.focus.set(null);
      root.arrange(); root.focus.set(root.entries().find(({ element }) => element.focusable && !element.disabled && element.isDescendantOf(this.compactViews[page]))?.element ?? null, 'keyboard');
      this.callbacks.focusSurface?.(surface);
    }
  }
  private focusCompactTabs(): void {
    if (this.compactPage === 'map') { this.compactPage = 'you'; this.sync(); }
    for (const root of Object.values(this.roots)) { root.input.cancelPointers(); root.focus.set(null); }
    const root = this.roots.zoneMinimap; root.arrange();
    root.focus.set(this.compactTabs[this.compactPage === 'status' ? 1 : 0]!, 'keyboard');
    this.callbacks.focusSurface?.('zoneMinimap');
  }
  private get compactCenter(): UiRect {
    const layout = touchControlLayout(this.width, this.height, this.model?.touchControls?.preferences);
    const radius = layout.joystickRadius + 8;
    const exclusions = [{ x: layout.joystickCenter.x - radius, width: radius * 2 }, layout.blockButton, layout.jumpButton, layout.secondaryButton, layout.interactButton, layout.dodgeButton];
    const left = Math.max(...exclusions.filter(rect => rect.x + rect.width / 2 < this.width / 2).map(rect => rect.x + rect.width)) + 4;
    const right = Math.min(...exclusions.filter(rect => rect.x + rect.width / 2 >= this.width / 2).map(rect => rect.x)) - 4;
    const bottom = this.height - 6 - hudHotbarSize(this.width, this.compactTouchLayout).height - 4;
    return { x: left, y: 40, width: Math.max(0, right - left), height: Math.max(0, bottom - 40) };
  }
  private stack(index: number, bar: number): ItemStack | null {
    if (bar === 0) return this.model?.inventory.hotbar.find(row => row.index === index)?.stack ?? null;
    return this.model?.spellBars?.stacks.find(row => row.slot === barSlot(bar, index))?.stack ?? null;
  }
  /** The bar a row shows: 0 for the items, else a spell bar. The upper row is only there while both are on screen. */
  private barOf(upper: boolean): number { const bars = this.model?.spellBars; return !bars ? 0 : upper ? bars.upper : this.bothBars ? 0 : bars.shown; }
  /** The marked place of a bar, or -1. The Main Hand's selection number is also the number of a place on a spell bar, so
   * the two are never compared. */
  private markedOn(bar: number): number {
    if (bar === 0) return this.model?.inventory.selectedSlot ?? -1;
    const armed = this.model?.spellBars?.armedSlot ?? null; return armed !== null && barOfSlot(armed) === bar ? armed - barSlot(bar, 0) : -1;
  }
  /** The lower row, then the upper one. */
  private get barCells(): readonly UiElement[] { return this.bothBars ? [...this.hotbar.children, ...this.upperBar.children] : this.hotbar.children; }
  private cellAt(point: UiPoint): number | null { const cell = this.barCells.findIndex(slot => containsPoint(slot.rect, point)); return cell < 0 ? null : cell; }
  /** The place under a point, by its stored number, while the bars are on screen. */
  hotbarSlotAt(point: UiPoint): number | null {
    const cell = this.isVisible('hotbarVitals') ? this.cellAt(point) : null;
    return cell === null ? null : barSlot(this.barOf(cell >= 10), cell % 10);
  }
  /** The arrow under a point: a carried spell that rests there turns the bar. */
  barStepAt(point: UiPoint): 1 | -1 | null {
    const { rect } = this.barSwitch;
    return !this.isVisible('hotbarVitals') || !this.model?.spellBars || !containsPoint(rect, point) ? null : point.y < rect.y + rect.height / 2 ? -1 : 1;
  }
  get twoBars(): boolean { return this.bothBars; }
  /** In the order they stand in. */
  private get shortcuts(): readonly UiElement[] { return [this.system, this.build, this.crafting, this.weapon, this.workshop, this.railway, this.work]; }
  get active(): boolean { return this.model !== null; }
  isVisible(surface: GameHudSurface): boolean { return this.model !== null && this.model.visible?.[surface] !== false; }
  get minimapBounds(): UiRect { return { ...this.map.rect }; }
  /** Where the HUD lies now, for what the Delve puts beside it. */
  get places(): GameHudPlaces {
    const compact = this.compactTouchLayout, underFlag = this.model?.touchControls?.enabled === true, shown = (node: UiElement): boolean => node.style.visible !== false, rect = (node: UiElement): UiRect => ({ ...node.rect });
    return { map: rect(compact ? this.compactMap : this.map),
      effects: !compact && underFlag && shown(this.effectViewport) ? rect(this.effectViewport) : null, bars: rect(compact ? this.compactViews.you : this.player),
      target: !compact && shown(this.target) ? this.target.frame : null,
      rest: [this.hotbarPanel, ...[this.barSwitch].filter(shown), ...(compact ? this.compactTabs : [this.purse]), ...[this.system, this.build, this.crafting, this.weapon, ...(underFlag ? [] : [this.effectViewport])].filter(shown)].map(rect) };
  }
  /** On touch: the top of the player's frame, which the chat keeps clear. Null while the frame stands on a page of the short phone, or is not shown. */
  get touchFramesTop(): number | null {
    return this.compactTouchLayout || this.model?.touchControls?.enabled !== true || !this.model.player || !this.isVisible('hotbarVitals') ? null : this.player.rect.y;
  }
  /** The lowest line for a message over the middle of the screen: it never lies on the frames, nor on the effects where they reach that far. */
  get messageBottom(): number | null {
    if (this.compactTouchLayout || !this.isVisible('hotbarVitals') || !this.model?.player) return null;
    const { x, y, width } = this.effectViewport.rect, reaches = this.model.touchControls?.enabled !== true && this.model.effects.length > 0 && x + width > this.width / 2 - MESSAGE_WIDTH / 2;
    return (reaches ? y : this.player.rect.y) - 4;
  }
  /** Bottom right corner for messages that ask for nothing: at the right edge, above the purse, and beside a long list of
   * followed quests. Null on touch, where the thumbs are there, and while the bar is not shown. */
  noticeCorner(width: number): UiPoint | null {
    const { model } = this; if (!model?.player || model.touchControls?.enabled === true || this.compactTouchLayout || !this.isVisible('hotbarVitals')) return null;
    const { bars, target, rest } = this.places, quests = (model.trackedQuestCount ?? 0) > 0 ? model.questsAt ?? this.questTrackerRegion : undefined, room = 60;
    const above = (right: number): number => Math.min(this.height, ...[bars, target, ...rest].filter((box): box is UiRect => box !== null && box.y > this.height / 2 && box.x < right && right - width < box.x + box.width).map(box => box.y)) - 6;
    const right = this.width - 4, y = above(right);
    if (quests === undefined || quests.x >= right || quests.y + quests.height + room <= y) return { x: right, y };
    return { x: quests.x - 6, y: above(quests.x - 6) };
  }
  private get compactQuestLayout(): boolean { return this.height < 230 && (this.model?.trackedQuestCount ?? 0) > 0; }
  private get effectiveMapCollapsed(): boolean { return this.compactTouchLayout ? false : this.mapCrowded || (this.compactQuestLayout ? !this.compactMapExpanded : this.mapCollapsed); }
  private get mapSize(): UiRoundMapSize {
    return this.compactTouchLayout ? 'small' : this.effectiveMapCollapsed ? 'closed' : this.model?.touchControls?.enabled === true || this.height < FULL_MAP_HEIGHT ? 'small' : 'full';
  }
  private get roundMap(): UiRoundMapModel | null {
    const { model } = this; if (!model) return null; const { zone } = model, compass = model.instruments?.compass === true, fieldMap = model.instruments?.fieldMap === true;
    const zoom = fieldMap ? this.mapZoom : MAP_ZOOM.usual;
    return { zone: zone.title, ...(zone.subtitle ? { warning: zone.subtitle } : {}), ...(model.privateSign ? { inPrivate: model.privateSign.kind ?? 'asked' } : {}), moon: zone.moon !== undefined, ...(zone.watch ? { watch: { time: zone.watch.time, date: zone.watch.date } } : {}), ...(zone.forecast ? { forecast: zone.forecast } : {}),
      ...(zone.onlineCount === undefined ? {} : { online: zone.onlineCount }), compass, fieldMap, ...(compass && model.mapMarks ? { marks: model.mapMarks } : {}),
      tile: zoom * (model.indoors ? 2 : 1) * (this.mapSize === 'full' ? 1 : .75), zoomIn: zoom < MAP_ZOOM.most, zoomOut: zoom > MAP_ZOOM.least };
  }
  get questTrackerVisible(): boolean { return this.compactTouchLayout || !this.compactQuestLayout || !this.compactMapExpanded; }
  /** Temporary layout space, never a replacement for the player's saved anchor. */
  get questTrackerRegion(): UiRect | undefined {
    if (this.compactTouchLayout) { const r = this.compactCenter; return { x: r.x, y: r.y + r.height - 38, width: r.width, height: 38 }; }
    if (this.model?.touchControls?.enabled) return this.touchQuests(this.map.rect);
    if (!this.compactQuestLayout) return undefined;
    const width = Math.min(170, Math.max(0, this.width - Math.max(28, Math.min(220, this.width - 168)) - 12));
    const barY = Math.max(0, this.height - 6 - hudHotbarSize(this.width).height);
    return { x: this.width - width - 4, y: 40, width, height: Math.max(0, barY - 73 - 40) };
  }
  private get thumbs(): readonly UiRect[] {
    const { model } = this; if (model?.touchControls?.enabled !== true || this.compactTouchLayout) return [];
    const pad = touchControlLayout(this.width, this.height, model.touchControls.preferences), radius = pad.joystickRadius + 8;
    return [{ x: pad.joystickCenter.x - radius, y: pad.joystickCenter.y - radius, width: radius * 2, height: radius * 2 }, pad.blockButton, pad.dodgeButton, pad.interactButton, pad.jumpButton, pad.secondaryButton];
  }
  /** On touch the followed quests stand under the map. Where the thumbs leave no room there they stand between them,
   * above or below the player: nothing covers the player. `fits` is false where neither place is free. */
  private touchQuests(map: UiRect): UiRect & { readonly fits: boolean } {
    const { width, height, thumbs } = this, wide = Math.min(QUESTS.width, width - 8), x = width - 4 - wide, y = map.y + map.height + 4;
    const player = { x: width / 2 - PLAYER_ROOM.side, y: height / 2 - PLAYER_ROOM.above, width: PLAYER_ROOM.side * 2, height: PLAYER_ROOM.above + PLAYER_ROOM.below };
    const over = (left: number, across: number) => (box: UiRect): boolean => box.x < left + across && left < box.x + box.width;
    const floor = Math.min(...[...thumbs, player].filter(over(x, wide)).map(box => box.y - 4), this.height - 6 - hudHotbarSize(width).height - 134);
    if (floor - y >= QUESTS.least) return { x, y, width: wide, height: Math.min(QUESTS.most, floor - y), fits: true };
    const lane = this.compactCenter, across = Math.min(QUESTS.width, lane.width), left = lane.x + Math.floor((lane.width - across) / 2);
    const bottom = height - 6 - hudHotbarSize(width).height - (lane.width >= 200 ? 134 : 197), count = this.model?.effects.length ?? 0;
    const effects = { x: 4, y: 0, width: Math.min(uiStatusEffectsWidth(count), width - 140), height: 4 + UI_STATUS_EFFECTS_HEIGHT };
    let from = 4, best = { y: 100, height: QUESTS.least as number, fits: false };
    for (const box of [...[map, player, ...(count > 0 ? [effects] : [])].filter(over(left, across)).sort((a, b) => a.y - b.y), { y: bottom, height: 0 }]) {
      const room = Math.min(box.y - 4, bottom) - from; if (room >= QUESTS.least && (!best.fits || room > best.height)) best = { y: from, height: Math.min(QUESTS.most, room), fits: true };
      from = Math.max(from, box.y + box.height + 4);
    }
    return { x: left, width: across, ...best };
  }
  update(model: GameHudModel | null): void {
    if (model && model.ticksPerSecond !== 20) throw new Error('Game HUD expects the authoritative 20Hz clock');
    if (!model || model.sessionKey !== this.model?.sessionKey) {
      for (const root of Object.values(this.roots)) { root.input.cancelPointers(); root.focus.set(null); }
    } else if (model.target?.id !== this.model?.target?.id) {
      this.roots.targetEffects.input.cancelPointers();
    }
    if (JSON.stringify(model?.touchControls) !== JSON.stringify(this.model?.touchControls)) for (const root of Object.values(this.roots)) root.input.cancelPointers();
    this.model = model; this.sync();
  }
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = Math.max(0, width); this.height = Math.max(0, height);
    for (const root of Object.values(this.roots)) root.resize(width, height);
    this.sync();
  }
  /** Folding keeps the hand on the map. After a click no ring and no hint appear. */
  private focusVisibleMap(by: 'keyboard' | 'pointer'): void {
    const { focus } = this.roots.zoneMinimap, id = this.effectiveMapCollapsed ? 'hud.minimap.expand' : 'hud.minimap';
    focus.set(this.roots.zoneMinimap.entries().find(({ element }) => element.id === id)?.element ?? null, by);
  }
  private sync(): void {
    const model = this.model;
    // Repair local control focus after an authoritative row disappears. Do not
    // claim global keyboard ownership during model updates: another host may own it.
    const bodyFocusedRoots = this.compactTouchLayout ? Object.values(this.roots).filter(root =>
      root.focus.current?.isDescendantOf(this.compactViews[this.compactPage])) : [];
    for (const surface of Object.keys(this.roots) as GameHudSurface[]) {
      const root = this.roots[surface], visible = this.isVisible(surface);
      if (!visible) { root.input.cancelPointers(); root.focus.set(null); }
      root.tree.children[0]!.setStyle({ visible });
    }
    if (!model) return;
    this.purse.setProps({ balance: model.inventory.balanceBronze });
    this.weapon.invalidate();
    this.effects.setProps({ effects: model.effects });
    this.player.setStyle({ visible: Boolean(model.player) }); this.target.setStyle({ visible: Boolean(model.target) });
    this.effectViewport.setStyle({ visible: model.effects.length > 0 });
    this.compactEmptyStatus.setStyle({ visible: !model.target && model.effects.length === 0 });
    this.weapon.setStyle({ visible: model.controls?.weapon !== false }); this.crafting.setStyle({ visible: model.controls?.crafting !== false });
    this.build.setStyle({ visible: model.controls?.build === true && Boolean(this.callbacks.toggleBuild) }); this.system.setStyle({ visible: model.controls?.system !== false });
    for (const id of ['workshop', 'railway', 'work'] as const) { this[id].setStyle({ visible: Boolean(model.controls?.[id]) }); this[id].invalidate(); }
    const width = this.width, height = this.height, { width: barWidth, height: barHeight } = hudHotbarSize(width, this.compactTouchLayout);
    const bottom = height - 6, barY = Math.max(0, bottom - barHeight);
    const shortcuts = this.shortcuts.filter(node => node.style.visible !== false);
    const purseWidth = Math.min(uiPurseWidth(model.inventory.balanceBronze), HUD_PURSE_MAX, Math.max(0, width - 16));
    const touch = model.touchControls?.enabled === true, lane = touch ? this.compactCenter : { x: 0, width };
    const { thumbs } = this;
    // The switch stands right of the bar, for a character who knows spells.
    const switchWidth = touch ? UI_BAR_SWITCH.touchWidth : UI_BAR_SWITCH.width, beside = model.spellBars ? SWITCH_GAP + switchWidth : 0;
    // Touch play keeps the one-row hotbar when it fits in the lane between the thumb banks.
    const arrangement = gameHudArrangement(width, false) === 'row' && barHeight === 31 && (!touch || barWidth + beside + 16 <= lane.width) ? 'row' : 'stacked';
    this.bothBars = model.spellBars?.both === true && arrangement === 'row' && !touch;
    const size: UiUnitSize = arrangement === 'row' && !touch ? 'full' : 'small', tall = UI_UNIT_HEIGHT[size], topY = this.bothBars ? barY - BAR_PITCH : barY, cardY = topY - 4 - tall;
    this.upperBar.setStyle({ visible: this.bothBars, height: uiFixed(31) });
    const playerWidth = uiUnitWidth(size, model.player ? playerUnit(model.player) : NOBODY), targetWidth = uiUnitWidth(size, model.target ? targetUnit(model.target) : NOBODY);
    // The round shortcuts always sit in the bottom-left corner (one row when it clears the centred hotbar, else two
    // columns); the thumb controls, and their height preference, stand above them.
    const centredBar = Math.max(4, Math.floor((width - barWidth) / 2)), grid = hudShortcutGrid(width, shortcuts.length, this.compactTouchLayout);
    this.shortcutsDocked = grid.docked;
    if (grid.docked) shortcuts.forEach((node, index) => place(node, { x: HUD_SHORTCUT.margin + (index % grid.columns) * HUD_SHORTCUT.pitch,
      y: height - HUD_SHORTCUT.margin - (grid.rows - Math.floor(index / grid.columns)) * HUD_SHORTCUT.rowPitch + 2, width: HUD_SHORTCUT.width, height: HUD_SHORTCUT.height }));
    // The hotbar keeps clear of the shortcuts and of any left thumb control beside its rows.
    const besideThumbs = thumbs.filter(t => t.x + t.width / 2 < width / 2 && t.y < barY + barHeight && t.y + t.height > barY);
    const minX = Math.max(shortcuts.length && grid.docked ? grid.right + 6 : 4, ...besideThumbs.map(t => t.x + t.width + 4));
    // The player's frame stands above the hotbar's left end and the mirrored target above its right end. Small frames are
    // wider than a hotbar of two rows, so they keep a lane of their own over its middle.
    let effectsRight = width - 4;
    // Only as wide as its tiles: beside them a click still reaches the world.
    const effectsWide = uiStatusEffectsWidth(model.effects.length);
    const frames = (left: number, right: number, playerY = cardY, targetY = cardY) => {
      place(this.player, { x: left, y: playerY, width: playerWidth, height: tall }); this.playerFrame.fit({ x: 0, y: 0, width: playerWidth, height: tall });
      const beside = targetY === playerY, wide = Math.max(UI_UNIT_MIN_WIDTH, Math.min(targetWidth, right - left - (beside ? playerWidth + FRAMES_GAP : 0)));
      this.target.fit({ x: Math.max(beside ? left + playerWidth + FRAMES_GAP : left, right - wide), y: targetY, width: wide, height: tall });
      place(this.effectViewport, { x: left - UI_STATUS_EFFECTS_EDGE, y: playerY - EFFECTS_ABOVE, width: Math.max(24, Math.min(effectsWide, Math.min(right, effectsRight) - left)), height: UI_STATUS_EFFECTS_HEIGHT });
    };
    const overBar = (hotbarX: number, right = hotbarX + barWidth): [number, number] => {
      if (size === 'full') return [hotbarX, right];
      const wide = Math.min(SMALL_FRAMES_WIDTH, width - 8), left = Math.max(4, Math.min(width - 4 - wide, right - wide, Math.floor(hotbarX + (barWidth - wide) / 2)));
      return [left, left + wide];
    };
    let lanes: [number, number];
    if (arrangement === 'row') {
      // Desktop: the hotbar centred along the bottom and the purse (also the bag button) in the bottom-right
      // corner; the hotbar slides left of centre to make room for every coin, and the purse rises above the
      // target only when even that is too narrow (on touch it shortens its coins to stay in the corner).
      const from = Math.max(minX, lane.x + 8);
      let plate = purseWidth, purseX = width - 8 - plate, purseBeside = barWidth + beside + 8 <= purseX - 8 - from;
      if (!purseBeside && touch) { plate = Math.max(0, width - 8 - (from + barWidth + beside) - 8); purseX = width - 8 - plate; purseBeside = true; }
      const centred = touch ? lane.x + Math.floor((lane.width - barWidth) / 2) : centredBar;
      const x0 = purseBeside ? Math.max(from, Math.min(centred, purseX - 8 - barWidth - beside)) : Math.max(minX, centred);
      place(this.hotbarPanel, { x: x0, y: topY, width: barWidth, height: barY + barHeight - topY });
      const reach = touch ? THUMB_SWITCH_HEIGHT : barHeight; place(this.barSwitch, { x: x0 + barWidth + SWITCH_GAP, y: topY + barHeight - reach, width: switchWidth, height: reach });
      place(this.purse, { x: purseX, y: purseBeside ? height - 6 - 26 : cardY - 6 - 26, width: plate, height: 26 });
      if (!purseBeside) effectsRight = purseX - 4;
      frames(...(lanes = overBar(x0)));
    } else {
      // Narrow screens: the hotbar wraps to two rows of five at the bottom, the frames stand above its ends and
      // the purse sits beside its last row in the bottom-right corner (the hotbar slides to make room). Touch keeps
      // the hotbar centred, as the thumb layout expects, and shortens the purse's coins to fit.
      const besideX = width - 6 - purseWidth - 4 - barWidth - beside;
      let purseBeside = besideX >= minX, plate = purseWidth;
      // Short of room, the hotbar slides as far left as it can so the purse keeps as many coins as possible.
      const hotbarX = Math.max(minX, Math.min(centredBar, besideX));
      if (!purseBeside) { const room = width - 6 - (hotbarX + barWidth + beside + 4); if (room >= 64 || (touch && room >= 40)) { plate = Math.min(purseWidth, room); purseBeside = true; } }
      place(this.hotbarPanel, { x: hotbarX, y: barY, width: Math.min(barWidth, width - 8), height: barHeight });
      const reach = Math.max(barHeight, touch ? THUMB_SWITCH_HEIGHT : 0); place(this.barSwitch, { x: Math.min(hotbarX + barWidth + SWITCH_GAP, width - 4 - switchWidth), y: barY + barHeight - reach, width: switchWidth, height: reach });
      // Pushed aside by a longer row of shortcuts, the hotbar reaches under the right thumb; the frames stay beside it.
      const right = Math.min(hotbarX + barWidth + SMALL_FRAMES_WIDTH, ...(shortcuts.length > HUD_SHORTCUTS ? thumbs : []).filter(t => t.x > width / 2).map(t => t.x - 4));
      const purseX = width - 6 - plate; if (!purseBeside) effectsRight = purseX - 4;
      frames(...(lanes = overBar(hotbarX, right)));
      place(this.purse, { x: purseX, y: purseBeside ? height - 6 - 26 : cardY - 6 - 26, width: plate, height: 26 });
    }
    this.barSwitch.setStyle({ visible: model.spellBars !== undefined }); this.hotbar.invalidate(); this.upperBar.invalidate();
    this.barCells.forEach((slot, cell) => { const item = this.stack(cell % 10, this.barOf(cell >= 10)); slot.label = `${(cell + 1) % 10} · ${item ? this.painters.itemLabel(item) : 'Empty slot'}`; });
    if (thumbs.length) {
      // Where a thumb bank reaches over the hotbar's ends, the frames move into the lane between the banks.
      const blocked = thumbs.some(t => lanes[0] < t.x + t.width && t.x < lanes[1] && cardY < t.y + t.height && t.y < cardY + tall);
      if (blocked) {
        const paired = lane.width >= playerWidth + FRAMES_GAP + UI_UNIT_MIN_WIDTH, wide = paired ? Math.min(SMALL_FRAMES_WIDTH, lane.width) : Math.max(playerWidth, targetWidth);
        const left = lane.x + Math.max(0, Math.floor((lane.width - wide) / 2)), top = Math.min(...thumbs.map(t => t.y)) - 8, targetY = Math.min(barY - 88, top) - tall;
        frames(left, left + wide, paired ? targetY : targetY - tall - FRAMES_GAP, targetY);
      }
      // Thumbs and quests need the middle of a phone, so the effects wait in the top left corner.
      place(this.effectViewport, { x: 4 - UI_STATUS_EFFECTS_EDGE, y: 4, width: Math.max(24, Math.min(effectsWide, width - 140)), height: UI_STATUS_EFFECTS_HEIGHT });
    }
    const open = uiRoundMapSize('small', this.roundMap!), openMap = { x: width - 4 - open.width, y: 4, ...open }, quests = this.touchQuests(openMap);
    this.mapCrowded = thumbs.some(t => t.x < openMap.x + open.width && openMap.x < t.x + t.width && t.y < 8 + open.height) || (thumbs.length > 0 && (model.trackedQuestCount ?? 0) > 0 && !quests.fits);
    this.map.fit(width - 4, 4, this.mapSize);
    // Below the effects, over the head of the player; on a phone between the pages and the thumbs.
    const arrivalY = this.compactTouchLayout ? Math.round(height * .42) : Math.max(48, Math.round(height * .2), touch && model.effects.length > 0 ? 4 + UI_STATUS_EFFECTS_HEIGHT + 4 : 0);
    this.layoutCompact();
    place(this.arrival, { x: 0, y: arrivalY, width, height: UI_ARRIVAL_WHOLE_HEIGHT }); this.privateSign.setStyle({ visible: model.privateSign !== undefined });
    for (const root of Object.values(this.roots)) root.arrange();
    // Only now it is known where everything else stands.
    if (model.privateSign) { place(this.arrival, { x: 0, y: Math.max(arrivalY, this.placePrivateSign(model.privateSign) + 4), width, height: UI_ARRIVAL_WHOLE_HEIGHT }); this.roots.zoneMinimap.arrange(); }
    for (const root of bodyFocusedRoots) if (!root.focus.current) root.focus.set(root.entries().find(({ element }) =>
      element.focusable && element.visible && !element.disabled && element.isDescendantOf(this.compactViews[this.compactPage]))?.element ?? null, 'keyboard');
  }
  /** The sign stands at the top, in the middle, and moves aside or down for whatever stands there already; on the smallest screens it loses its words.
   * It returns where it ends. */
  private placePrivateSign(sign: UiPrivateSignModel): number {
    const { model, width, height } = this, { map, effects } = this.places, compact = this.compactTouchLayout, region = (model?.trackedQuestCount ?? 0) > 0 ? model!.questsAt ?? this.questTrackerRegion : undefined;
    const taken = [map, ...(effects ? [effects] : []), ...(region ? [region] : []), ...this.thumbs, ...(compact ? [this.compactCenter] : [])].map(({ x, y, width: w, height: h }) => ({ x: x - 4, y: y - 4, width: w + 8, height: h + 8 }));
    const over = (r: UiRect): boolean => taken.some(t => t.x < r.x + r.width && r.x < t.x + t.width && t.y < r.y + r.height && r.y < t.y + t.height);
    // Clear of the player's head as well.
    const lowest = Math.max(30, Math.floor(height / 2) - 44), tops = [4, ...taken.map(t => t.y + t.height)].filter(y => y >= 4).sort((a, b) => a - b);
    for (const small of [false, true]) for (const y of tops) {
      const size = uiPrivateSignSize(sign, small), middle = Math.round((width - size.width) / 2); if (y + size.height > lowest) continue;
      const lefts = [middle, ...taken.flatMap(t => [t.x - size.width, t.x + t.width])].filter(x => x >= 4 && x + size.width <= width - 4).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
      const x = lefts.find(left => !over({ x: left, y, ...size })); if (x === undefined) continue;
      this.privateSignSmall = small; place(this.privateSign, { x, y, ...size }); return y + size.height;
    }
    const size = uiPrivateSignSize(sign, true); this.privateSignSmall = true; place(this.privateSign, { x: Math.round((width - size.width) / 2), y: 4, ...size }); return 4 + size.height;
  }
  private layoutCompact(): void {
    const compact = this.compactTouchLayout;
    const { shortcuts } = this, shown = shortcuts.filter(node => node.style.visible !== false);
    const groups = { you: [this.player, ...(this.shortcutsDocked ? [] : shortcuts), this.purse],
      status: [this.target, this.effectViewport], map: [this.map] };
    if (compact !== this.compactMounted || (compact && this.shortcutsDocked !== this.shortcutsMountedDocked)) {
      for (const root of Object.values(this.roots)) root.input.cancelPointers();
      for (const page of ['you', 'status', 'map'] as const) {
        const parent = compact ? this.compactBodies[page] : this.roots[page === 'you' ? 'hotbarVitals' : page === 'status' ? 'targetEffects' : 'zoneMinimap'].tree.children[0]!;
        for (const node of groups[page]) parent.append(node);
      }
      // Docked shortcuts belong to the HUD root in the bottom-left corner, not the YOU page.
      if (this.shortcutsDocked) for (const node of shortcuts) this.roots.hotbarVitals.tree.children[0]!.append(node);
      this.compactMounted = compact; this.shortcutsMountedDocked = this.shortcutsDocked;
    }
    for (const page of ['you', 'status', 'map'] as const) this.compactViews[page].setStyle({ visible: compact && this.compactPage === page });
    for (const node of [...this.compactTabs, this.compactMap]) node.setStyle({ visible: compact });
    if (!compact) return;
    const center = this.compactCenter, hasTracker = (this.model?.trackedQuestCount ?? 0) > 0;
    const view = { x: center.x, y: center.y + 18, width: center.width, height: Math.max(0, center.height - 18 - (hasTracker ? 40 : 0)) };
    for (const area of Object.values(this.compactViews)) place(area, view);
    for (const [index, tab] of this.compactTabs.entries()) {
      place(tab, { x: center.x + index * Math.floor(center.width / 2), y: center.y, width: Math.floor(center.width / 2) - 2, height: 16 });
      tab.setProps({ tone: this.compactPage === (index === 0 ? 'you' : 'status') ? 'warning' : 'muted' });
    }
    place(this.compactMap, { x: this.width - 52, y: 4, width: 48, height: 24 });
    const contentWidth = Math.max(0, center.width - 16);
    place(this.compactEmptyStatus, { x: 0, y: 0, width: contentWidth, height: 24 });
    // YOU: the frame, the shortcuts when the corner has no room for them, then the purse.
    const { model } = this, tall = UI_UNIT_HEIGHT.small, playerWidth = uiUnitWidth('small', model?.player ? playerUnit(model.player) : NOBODY), targetWidth = uiUnitWidth('small', model?.target ? targetUnit(model.target) : NOBODY);
    place(this.player, { x: 0, y: 2, width: playerWidth, height: tall }); this.playerFrame.fit({ x: 0, y: 0, width: playerWidth, height: tall });
    const perRow = Math.max(1, Math.floor((contentWidth + 2) / HUD_SHORTCUT.pitch)), more = this.shortcutsDocked ? 0 : (Math.max(1, Math.ceil(shown.length / perRow)) - 1) * HUD_SHORTCUT.rowPitch;
    if (!this.shortcutsDocked) shown.forEach((node, index) => place(node, { x: index % perRow * HUD_SHORTCUT.pitch, y: 44 + Math.floor(index / perRow) * HUD_SHORTCUT.rowPitch, width: HUD_SHORTCUT.width, height: HUD_SHORTCUT.height }));
    place(this.purse, { x: 0, y: this.shortcutsDocked ? 44 : 79 + more, width: Math.min(contentWidth, this.model ? uiPurseWidth(this.model.inventory.balanceBronze) : contentWidth), height: 26 });
    // STATUS: the target, then the effects.
    this.target.fit({ x: UI_UNIT_REACH, y: UI_UNIT_REACH, width: Math.min(targetWidth, contentWidth - 2 * UI_UNIT_REACH), height: tall });
    place(this.effectViewport, { x: 0, y: tall + 2 * UI_UNIT_REACH, width: contentWidth, height: UI_STATUS_EFFECTS_HEIGHT });
    const mapSpace = model ? uiRoundMapSize('small', this.roundMap!) : { width: 0, height: 0 }; this.map.fit(Math.floor((contentWidth + mapSpace.width) / 2), 0, 'small');
    this.compactBodies.you.setStyle({ height: uiFixed(this.shortcutsDocked ? 70 : 105 + more) });
    this.compactBodies.status.setStyle({ height: uiFixed(tall + 2 * UI_UNIT_REACH + UI_STATUS_EFFECTS_HEIGHT) });
    this.compactBodies.map.setStyle({ height: uiFixed(mapSpace.height) });
  }
  draw(context: CanvasRenderingContext2D, surface?: GameHudSurface): void {
    // Keyboard focus moving along the bar doesn't reach the tooltip wrapper; re-anchor it here.
    const tip = this.tipSlot();
    if (tip !== this.shownTipSlot) { this.shownTipSlot = tip; this.hotbarTip?.invalidate(); }
    const surfaces = (surface ? [surface] : Object.keys(this.roots) as GameHudSurface[]).filter(key => this.isVisible(key));
    const now = performance.now();
    for (const key of surfaces) this.roots[key].drawInContext(context, now, undefined, ['base']);
    for (const key of surfaces) this.roots[key].drawInContext(context, now, undefined, ['floating', 'modal', 'toast', 'cursor']);
  }
  dispose(): void { this.model = null; for (const root of Object.values(this.roots)) root.dispose(); }
}
