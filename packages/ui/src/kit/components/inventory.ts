import { paintUiSpellSlotFace, type UiBarFace } from './bar-switch.js';
import { artDetailVersion, artSurfaceDensity, drawArt } from '../../art-density.js';
import type { ContentRegistry, ItemStack } from '@orchard/sim';
import { EQUIPMENT_SLOTS, HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { itemDefinition } from '@orchard/sim/item-containers';
import { labelStars } from '@orchard/sim/stars';
import { uiDurabilityFraction } from '../../item-durability.js';
import { containsPoint, type UiPoint, type UiRect } from '../../geometry.js';
import type { LoadedAsset } from '../../assets.js';
import { drawOutlinedPixelText } from '../../pixel-ui.js';
import { uiInventorySlotTone } from '../../design-system/inventory.js';
import { UiInventoryController, type UiInventorySlotRef } from '../runtime/inventory.js';
import { UiElement, type UiElementKey, type UiElementPointer } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone, UiControlSize } from '../tokens.js';
import { paintUiSkin, paintUiMissingArt, type UiKitArt } from './art.js';
import { drawUiSkinAsset } from '../../skin.js';
import { selectAtlasFrame } from '../../sprite.js';
import { UI_ICON_CATALOG } from '../skin/icon-catalog.js';
import { uiIcon, type UiIconSource } from './media.js';
import { uiFlex } from './layout.js';
import type { UiButtonModifiers } from './button.js';
import { paintUiSelector } from './window.js';
import { resolveUiSlotIcon, uiItemFrame, uiSlotArt, uiSlotArtPolicy, uiSlotArtRegistry, type UiSlotArt } from './slot-art.js';
import { uiSlotAcceptsItem, type UiSlotRules } from './slot-rules.js';
export { uiItemFrame };
/** The one item slot is the only element that shows or handles an item (wiki Roadmap/Item Slot Component).
 * `slot` is the 28x31 face (x2, x3 for md, lg). `inline` (a bare 16px icon for text rows) and `well` (a large
 * preview) are reserved: their looks await owner approval, so `uiSlot` refuses them until they ship (S6, S10). */
export type UiSlotVariant = 'slot' | 'inline' | 'well';
/** A slot's authored state (owner decisions 2026-09-27, renders 01 and 03 on the wiki page Roadmap/Item Slot
 * Component). `selected` paints the green corners. `enabled: false` paints the pack's grey face with the item art at
 * 50%. `locked` is the grey face plus the red "blocked" mark (12px in the top-left corner over an item); it blocks
 * input like `enabled: false`, and its reason is for the tooltip. `pending` is carried for the controller and is
 * not painted (not approved). */
export interface UiSlotState {
  readonly enabled?: boolean;
  readonly locked?: { readonly reason: string };
  readonly selected?: boolean;
  readonly pending?: boolean;
}
/** Remaining cooldown, 0..1 of the whole: a dark shade over the icon well that drains from the top as it ends
 * (approved 2026-09-27, render 03 A). No item has a cooldown yet; this reserves the look. */
export interface UiSlotCooldown { readonly fraction: number; readonly seconds?: number }
/** Why the thing in a slot can't be used now, though the slot still takes presses (a spell on the hotbar): `mana` washes
 * it blue, `tool` (no staff or wand) paints the grey face with the "blocked" mark, `item` (nothing to pay with) and
 * `book` (grimoire not carried) paint the grey face alone. */
export type UiSlotLack = 'mana' | 'tool' | 'item' | 'book';
/** What a slot shows about using what it holds. */
export interface UiSlotStatus { readonly cooldown?: UiSlotCooldown | null; readonly lack?: UiSlotLack | null; /** Uses left, shown where a stack shows its count, also 1 and 0. */ readonly uses?: number | null }
/** How a slot takes part in drag and drop. Reported by uiSlotView; no surface passes it yet, so the slot controller
 * (S2) does not read it. */
export interface UiSlotDrag {
  readonly source?: boolean; readonly target?: boolean; readonly split?: boolean; readonly quickMove?: readonly string[];
}
/** Empty-slot placeholder: an equipment silhouette, or `{ item }`, a flat silhouette cut from that item's own art in
 * the paper-doll ink (station slots; approved 2026-09-27, render 03 A). The `{ icon }` form is reported by
 * uiSlotView and not painted; it has no approved look. */
export type UiSlotPlaceholderSource = UiSlotPlaceholder | { readonly item: string } | { readonly icon: UiIconSource };
export interface UiSlotOptions {
  readonly id?: string; readonly label?: string; readonly stack?: ItemStack | null | (() => ItemStack | null);
  readonly icon?: UiIconSource;
  /** Item art for the slot to resolve and draw. Preferred over `artwork`, `iconAnimation` and `contentRegistry`,
   * which remain as a shorthand that the slot wraps into the same resolver. */
  readonly art?: UiSlotArt;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation?: (item: ItemStack) => string;
  /** The live content registry for wear bars, so items defined only in published or Studio content get their
   * authored durability. Omitted, the slot falls back to the bootstrap registry. */
  readonly contentRegistry?: () => ContentRegistry | undefined;
  readonly variant?: UiSlotVariant;
  /** What the slot accepts. With a controller, a held stack is shown as refused over a slot these rules refuse,
   * decided by the sim's `slotAcceptsItem` (see `uiSlotAcceptsItem`) with the live content policy. Without a live
   * content registry the rules do not narrow the controller's verdict (they are never checked against bootstrap). */
  readonly rules?: UiSlotRules;
  /** The initial state; change it with `uiSetSlotState`, which updates input blocking at once. */
  readonly state?: UiSlotState;
  readonly cooldown?: () => UiSlotCooldown | null;
  readonly status?: () => UiSlotStatus | null;
  readonly drag?: UiSlotDrag;
  /** Replaces the item icon only: `bounds` is the 16px icon well (uiSlotIconRect). The slot still draws its chrome,
   * stack count, wear bar, hotkey and empty placeholders, the same way on every surface. */
  readonly renderContent?: (context: CanvasRenderingContext2D, bounds: UiRect, item: ItemStack, state: { readonly ghost: boolean }) => void;
  /** Presentation only: a preview never becomes an inventory stack. */
  readonly ghost?: () => ItemStack | null;
  readonly controller?: UiInventoryController; readonly binding?: UiInventorySlotRef;
  /** A slot of a spell bar has the same shape in another material. */
  readonly face?: () => UiBarFace;
  readonly tone?: UiTone; readonly hotkey?: string | (() => string | undefined); readonly placeholder?: UiSlotPlaceholderSource;
  readonly disabled?: boolean; readonly selected?: boolean; readonly layout?: UiStyle; readonly onPress?: (event: UiButtonModifiers) => void;
  readonly allowSecondary?: boolean; readonly activateOn?: 'down' | 'up';
  /** How a slot disabled by `disabled` or `setDisabled` looks. `grey` (the default) is the approved disabled face.
   * `dim` keeps the pre-S1 look (the ordinary face at 60%) for transient busy states that have no approved look,
   * such as the build palette while a placement waits for the server. `state.enabled: false` and `locked` always
   * paint grey. */
  readonly disabledLook?: 'grey' | 'dim';
  /** A key the slot itself doesn't handle (it handles Enter, Space, ContextMenu and Escape): a grid's paging. */
  readonly onKey?: (event: UiElementKey) => boolean;
  /** The slot gained or lost focus (a virtualised panel moves focus off a slot it recycles). */
  readonly onFocus?: (focused: boolean) => void;
  /** Runs around the slot's own pointer and key handling (`next`), so a window can guard a slot (a trade checks the
   * row it pressed is the row it releases) without replacing the slot's element. */
  readonly intercept?: UiSlotIntercept;
}
export interface UiSlotIntercept {
  readonly pointer?: (event: UiElementPointer, element: UiElement, next: (event: UiElementPointer) => boolean) => boolean;
  readonly key?: (event: UiElementKey, element: UiElement, next: (event: UiElementKey) => boolean) => boolean;
}
/** Bare item art at its native size, centred: station emblems, recipe lines, ingredient rows. */
export function uiItemImage(options: { readonly itemKind: string; readonly artwork?: UiSlotOptions['artwork']; readonly label?: string; readonly size?: number }): UiElement {
  const size = options.size ?? 16;
  return new UiElement({ kind: 'item-image', label: options.label ?? itemDefinition(options.itemKind)?.displayName ?? options.itemKind, style: { width: uiFixed(size), height: uiFixed(size), shrink: 0 },
    paint(element, { context }) {
      const asset = options.artwork?.[options.itemKind], source = asset && uiItemFrame(asset, itemDefinition(options.itemKind)?.iconAnimation);
      if (!asset || !source) return;
      const r = element.rect, fit = Math.min(r.width / source.width, r.height / source.height), factor = fit >= 1 ? Math.floor(fit) : fit;
      const width = Math.round(source.width * factor), height = Math.round(source.height * factor);
      drawArt(context, asset.image, source.x, source.y, source.width, source.height, r.x + Math.floor((r.width - width) / 2), r.y + Math.floor((r.height - height) / 2), width, height);
    },
  });
}
/** Equipment slot ids, plus the legacy silhouette names that map onto them. */
export type UiSlotPlaceholder = (typeof EQUIPMENT_SLOTS)[number]['id'] | 'bag' | 'ring' | 'shield' | 'weapon';
const LEGACY_SILHOUETTES: Readonly<Record<string, string>> = { bag: 'backpack', ring: 'watch', shield: 'off_hand', weapon: 'main_hand' };
/** Stack counts and hotkeys: dark ink on a light halo, legible on every slot tone. */
export const UI_SLOT_INKS = Object.freeze({ color: '#3f2832', outlineColor: '#f8ead0' });
/** The 16px icon well of a 28x31 slot (scaled with larger slots): 6px in, 6px down (owner position B, 2026-09-26). */
export function uiSlotIconRect(r: UiRect): UiRect {
  const scale = Math.max(1, Math.floor(Math.min(r.width / 28, r.height / 31))), size = 16 * scale;
  return { x: r.x + Math.floor((r.width - size) / 2), y: r.y + 6 * scale, width: size, height: size };
}
const WEAR_FILLS = { good: 'bar_fill_green.base.0', worn: 'bar_fill_gold.base.0', failing: 'bar_fill_red.base.0' } as const;
/** The wear bar: a dark 3px track 5px in from the sides and 8px above the foot (1px clear below the icon well), filled
 * green, gold then red. */
function paintUiSlotWear(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, fraction: number, scale: number): void {
  const track = { x: r.x + 5 * scale, y: r.y + r.height - 8 * scale, width: r.width - 10 * scale, height: 3 * scale };
  context.fillStyle = '#3f2832'; context.fillRect(track.x, track.y, track.width, track.height);
  const width = Math.round(track.width * fraction);
  if (width <= 0) { context.fillStyle = '#c34242'; context.fillRect(track.x, track.y, scale, track.height); return; }
  const fill = art.skin.feedback[WEAR_FILLS[fraction > .5 ? 'good' : fraction > .2 ? 'worn' : 'failing']];
  if (fill) drawUiSkinAsset(context, fill.asset, { ...track, width });
}
/** Placeholder silhouettes: the paper-doll ink at 55% (render 03 A). */
const UI_SLOT_SILHOUETTE = Object.freeze({ ink: '#8d6e55', alpha: .55 });
/** Too little Mana: a blue wash over the icon well, in the hue of the Mana bar. */
const UI_SLOT_NO_MANA = 'rgba(38, 84, 168, 0.55)';
/** Cooldown shade (render 03 A). */
const UI_SLOT_COOLDOWN_SHADE = 'rgba(31, 20, 26, 0.62)';
const BLOCKED_MARK = UI_ICON_CATALOG.find(icon => icon.name === 'blocked_small')!.index;
/** The pack's red cross, badged on the held stack over a slot that refuses it (render 02, "Pack cross"). */
const REFUSED_BADGE = UI_ICON_CATALOG.find(icon => icon.name === 'cross_red_small')!.index;
function scratchCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
const silhouettes = new WeakMap<object, Map<string, CanvasImageSource>>();
/** A flat silhouette of item art at its fitted size, cached per image, frame and size. */
function itemSilhouette(image: CanvasImageSource, source: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, width: number, height: number, density = 1): CanvasImageSource | null {
  let variants = silhouettes.get(image as object); if (!variants) { variants = new Map(); silhouettes.set(image as object, variants); }
  const key = `${source.x},${source.y},${source.width},${source.height}:${width}x${height}${density === 1 ? '' : `:${density}:${artDetailVersion()}`}`, cached = variants.get(key); if (cached) return cached;
  const canvas = scratchCanvas(width * density, height * density), target = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!canvas || !target) return null;
  target.imageSmoothingEnabled = false; if (density > 1) target.scale(density, density); drawArt(target, image, source.x, source.y, source.width, source.height, 0, 0, width, height);
  target.globalCompositeOperation = 'source-in'; target.fillStyle = UI_SLOT_SILHOUETTE.ink; target.fillRect(0, 0, width, height);
  if (variants.size >= 64) variants.clear(); variants.set(key, canvas as CanvasImageSource); return canvas as CanvasImageSource;
}
/** Item art fitted into the icon well, as drawn for stacks, ghosts and silhouettes. */
function fitIcon(well: UiRect, source: { readonly width: number; readonly height: number }) {
  const fit = Math.min(well.width / source.width, well.height / source.height);
  const width = Math.max(1, Math.round(source.width * fit)), height = Math.max(1, Math.round(source.height * fit));
  return { x: well.x + Math.round((well.width - width) / 2), y: well.y + Math.round((well.height - height) / 2), width, height };
}
/** An item's bare picture where the approved machine drawings show a thing rather than a place: beside "One bar needs",
 * on a belt card, over the fire or the bench. It has no face, count or input, so it can never pass for a slot. Item art
 * is still resolved here only. `dim` fades it; `from` shows only the part below that share of its height. */
export function paintUiItemPicture(context: CanvasRenderingContext2D, slotArt: UiSlotArt, itemKind: string, x: number, y: number, size = 16, options: { readonly dim?: number; readonly from?: number } = {}): void {
  const icon = resolveUiSlotIcon(slotArt, { itemKind }); if (!icon) return; const { image, source } = icon, fit = Math.min(size / source.width, size / source.height);
  const scale = size >= 32 ? Math.max(1, Math.floor(fit)) : Math.min(1, fit), width = Math.round(source.width * scale), height = Math.round(source.height * scale);
  context.save(); if (options.dim !== undefined) context.globalAlpha *= options.dim;
  if (options.from !== undefined) { context.beginPath(); context.rect(x, y + size * options.from, size, size * (1 - options.from)); context.clip(); }
  drawArt(context, image, source.x, source.y, source.width, source.height, x + Math.floor((size - width) / 2), y + Math.floor((size - height) / 2), width, height); context.restore();
}
/** The pack's red "blocked" mark: centred on an empty slot, 12px in the top-left corner over an item (render 01 C), or the
 * top-right one when the left shows the slot's key. */
function paintUiSlotBlockedMark(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, overItem: boolean, scale: number, right = false): void {
  const entry = art.skin.icon['icon_catalog.catalog.0'], frame = entry && selectAtlasFrame(entry.asset.metadata, 'catalog', BLOCKED_MARK);
  if (!entry || !frame) return;
  const size = (overItem ? 12 : 16) * scale, offset = overItem ? { x: right ? r.width - size - scale : scale, y: scale } : { x: 6 * scale, y: 7 * scale };
  drawArt(context, entry.asset.image, frame.x, frame.y, frame.width, frame.height, r.x + offset.x, r.y + offset.y, size, size);
}
/** Slots that would refuse the held stack fade to this while it is carried (owner decision 2026-09-27, render 02 B). */
export const UI_SLOT_REFUSER_ALPHA = .45;
/** The refused-drop flash's first frame: a red wash over the slot's face (render 02). */
const UI_SLOT_REFUSED_WASH = 'rgba(169, 54, 62, 0.45)';
/** The refused-drop flash (render 02, about 300ms): frame 1 is the red wash with the red corners pushed out 1px,
 * frame 2 the red corners alone. */
function paintUiSlotRefusedFlash(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, frame: 1 | 2): void {
  if (frame === 1) {
    const scale = Math.max(1, Math.floor(Math.min(r.width / 28, r.height / 31)));
    context.save(); context.fillStyle = UI_SLOT_REFUSED_WASH; context.fillRect(r.x + 3 * scale, r.y + 3 * scale, r.width - 6 * scale, r.height - 6 * scale); context.restore();
  }
  paintUiSelector(context, art.skin.selector, 'deny', r, frame === 1 ? 1 : 0);
}
const STAR = ['...o...', '..olo..', 'ooolooo', 'ollllmo', '.ollmo.', '.olomo.', '.oo.oo.'] as const;
const STAR_INKS: Readonly<Record<string, string>> = { o: '#5a3413', l: '#ffd45e', m: '#dd9a2c' };
/** The stars of farm goods: how many, and one star, in the free corner of the slot. */
function paintUiSlotStars(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, stars: number, scale: number): void {
  if (stars < 1) return;
  const x = r.x + r.width - 11 * scale, y = r.y + 4 * scale;
  STAR.forEach((line, row) => [...line].forEach((ink, column) => {
    if (ink === '.') return;
    context.fillStyle = STAR_INKS[ink]!; context.fillRect(x + column * scale, y + row * scale, scale, scale);
  }));
  drawOutlinedPixelText(context, art.pixel, String(stars), x, y, { align: 'right', ...UI_SLOT_INKS });
}
interface UiSlotBody {
  readonly item: ItemStack | null | undefined; readonly ghost?: boolean; readonly disabled?: boolean; readonly locked?: boolean;
  readonly slotArt: UiSlotArt; readonly face?: UiBarFace; readonly renderContent?: UiSlotOptions['renderContent']; readonly placeholder?: UiSlotPlaceholderSource;
  readonly hotkey?: string; readonly cooldown?: UiSlotCooldown | null; readonly lack?: UiSlotLack | null; readonly uses?: number | null;
}
/** The one slot face: quality (or grey) face, item icon, count, wear bar, placeholder, hotkey, blocked mark and
 * cooldown. Every slot and the held stack paint through it. */
function paintUiSlotBody(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, body: UiSlotBody): void {
  const unusable = body.lack === 'tool' && Boolean(body.item), unpaid = (body.lack === 'item' || body.lack === 'book') && Boolean(body.item);
  const { item, ghost = false, slotArt } = body, disabled = body.disabled === true || unusable || unpaid, locked = body.locked === true || unusable, rarity = uiInventorySlotTone(item?.itemKind);
  if (body.face === 'spell' && !disabled) paintUiSpellSlotFace(context, art.skin.slot, r, !item);
  else paintUiSkin(context, art.skin.slot, disabled ? 'slot.disabled.0' : `slot.${rarity === 'common' ? 'idle' : rarity}.0`, r);
  const scale = Math.max(1, Math.floor(Math.min(r.width / 28, r.height / 31)));
  if (item) {
    // One slot look everywhere (the classic hotbar): the icon in a 16px well, then the stack count,
    // wear bar and hotkey drawn by the slot itself, so a custom icon painter can't change them.
    if (body.renderContent) {
      context.save(); if (disabled) context.globalAlpha *= .5;
      body.renderContent(context, uiSlotIconRect(r), item, { ghost }); context.restore();
    }
    else {
      const icon = resolveUiSlotIcon(slotArt, item);
      if (icon) {
        const { image, source } = icon, at = fitIcon(uiSlotIconRect(r), source);
        context.save();
        // Crisp pixels at any fit: a smoothed downscale is what made slot icons look faded (owner item 6).
        context.imageSmoothingEnabled = false;
        if (ghost) context.globalAlpha *= .42;
        if (disabled) context.globalAlpha *= .5;
        if (item.lit === false) { context.filter = 'brightness(42%) saturate(55%)'; context.globalAlpha *= .88; }
        drawArt(context, image, source.x, source.y, source.width, source.height, at.x, at.y, at.width, at.height);
        context.restore();
      }
    }
    const count = body.uses ?? (item.quantity > 1 ? item.quantity : null);
    if (!ghost && count !== null) drawOutlinedPixelText(context, art.pixel, String(Math.min(count, body.uses == null ? count : 999)), r.x + r.width - 5 * scale, r.y + r.height - 15 * scale, { align: 'right', ...UI_SLOT_INKS });
    if (!ghost) paintUiSlotStars(context, art, r, labelStars(item.label), scale);
    // A disabled or locked slot shows its item at 50% (render 01 B and C), its count, and its wear bar dimmed with
    // the item to 50%.
    const durability = uiDurabilityFraction(item.itemKind, item.durability, uiSlotArtRegistry(slotArt));
    if (!ghost && durability !== null) {
      context.save(); if (disabled) context.globalAlpha *= .5;
      paintUiSlotWear(context, art, r, durability, scale); context.restore();
    }
  } else if (!locked && typeof body.placeholder === 'string') paintUiSkin(context, art.skin.equipment, `silhouette.${LEGACY_SILHOUETTES[body.placeholder] ?? body.placeholder}`, r);
  else if (!locked && typeof body.placeholder === 'object' && 'item' in body.placeholder) {
    const icon = resolveUiSlotIcon(slotArt, { itemKind: body.placeholder.item });
    const at = icon && fitIcon(uiSlotIconRect(r), icon.source), silhouette = icon && at && itemSilhouette(icon.image, icon.source, at.width, at.height, artSurfaceDensity(context, icon.image));
    if (at && silhouette) { context.save(); context.globalAlpha *= UI_SLOT_SILHOUETTE.alpha; context.drawImage(silhouette, at.x, at.y, at.width, at.height); context.restore(); }
  }
  if (item && !disabled && body.lack === 'mana') {
    const well = uiSlotIconRect(r);
    context.fillStyle = UI_SLOT_NO_MANA; context.fillRect(r.x + 3 * scale, well.y, r.width - 6 * scale, well.height);
  }
  if (body.hotkey) drawOutlinedPixelText(context, art.pixel, body.hotkey, r.x + 3, r.y + 3, UI_SLOT_INKS);
  if (locked) paintUiSlotBlockedMark(context, art, r, item !== null && item !== undefined, scale, Boolean(body.hotkey));
  const cooldown = body.cooldown;
  if (cooldown && item && !disabled) {
    const well = uiSlotIconRect(r), height = Math.round(well.height * Math.min(1, Math.max(0, cooldown.fraction)));
    if (height > 0) { context.fillStyle = UI_SLOT_COOLDOWN_SHADE; context.fillRect(r.x + 3 * scale, well.y + well.height - height, r.width - 6 * scale, height); }
  }
}
/** A slot's derived state: what it would paint and accept right now. */
export interface UiSlotView {
  readonly variant: UiSlotVariant; readonly enabled: boolean; readonly locked: { readonly reason: string } | null;
  readonly selected: boolean; readonly pending: boolean; readonly cooldown: UiSlotCooldown | null;
  readonly placeholder: UiSlotPlaceholderSource | null; readonly rules: UiSlotRules | null; readonly drag: UiSlotDrag | null;
  /** Against the held stack: `accept` or `refuse`, from the controller and the slot's rules; null when nothing is held. */
  readonly dropTarget: 'accept' | 'refuse' | null;
}
/** What a drop verdict depends on in a stack: its kind and gear copy (rarity included), and for the slot's own stack
 * its quantity too (a full stack takes no more). The held quantity never matters, so a spread preview re-checks nothing. */
interface UiVerdictStack { itemKind: string; quantity: number; instance: string; rarity: string; label: string }
interface UiSlotVerdict {
  readonly held: UiVerdictStack; readonly own: UiVerdictStack | null; readonly policy: unknown; readonly revision: number;
  /** The cell the verdict is for: a recycled slot re-checks when it shows another cell. */
  readonly container: string; readonly index: number;
  readonly value: 'accept' | 'refuse';
}
function sameVerdictStack(kept: UiVerdictStack | null, stack: ItemStack | null): boolean {
  if (kept === null || stack === null) return kept === stack;
  return kept.itemKind === stack.itemKind && (kept.quantity < 0 || kept.quantity === stack.quantity)
    && kept.instance === (stack.gear?.instanceId ?? '') && kept.rarity === (stack.gear?.rarity ?? '') && kept.label === (stack.label ?? '');
}
/** Records a stack's verdict fields, reusing the previous record. */
function verdictStack(stack: ItemStack, reuse: UiVerdictStack | null | undefined, quantity: boolean): UiVerdictStack;
function verdictStack(stack: ItemStack | null, reuse: UiVerdictStack | null | undefined, quantity: boolean): UiVerdictStack | null;
function verdictStack(stack: ItemStack | null, reuse: UiVerdictStack | null | undefined, quantity: boolean): UiVerdictStack | null {
  if (stack === null) return null;
  const kept = reuse ?? { itemKind: '', quantity: 0, instance: '', rarity: '', label: '' };
  kept.itemKind = stack.itemKind; kept.quantity = quantity ? stack.quantity : -1; kept.instance = stack.gear?.instanceId ?? ''; kept.rarity = stack.gear?.rarity ?? ''; kept.label = stack.label ?? '';
  return kept;
}
const slotDropTargets = new WeakMap<UiElement, () => 'accept' | 'refuse' | null>();
/** A slot's drop verdict for the held stack (`UiSlotView.dropTarget`) without building the whole view. */
export function uiSlotDropTarget(element: UiElement): 'accept' | 'refuse' | null { return slotDropTargets.get(element)?.() ?? null; }
const slotAdopters = new WeakMap<UiElement, (replacement: UiElement) => void>();
/** A host that rebuilds a slot's element from its hooks (to guard or wrap its input) hands the slot over to the new,
 * live element: uiSetSlotState, uiSlotView and uiSlotDropTarget then apply to it, including input blocking. A no-op
 * for any element not made by uiSlot. */
export function uiAdoptSlot(original: UiElement, replacement: UiElement): void { slotAdopters.get(original)?.(replacement); }
const slotViews = new WeakMap<UiElement, () => UiSlotView>();
const slotStates = new WeakMap<UiElement, (state: UiSlotState | undefined) => void>();
/** Changes a slot's state. Enabling or blocking input applies at once (setDisabled), so hit-testing is right even
 * for a slot that is not painted; an unchanged blocking leaves an external setDisabled alone. */
export function uiSetSlotState(element: UiElement, state: UiSlotState | undefined): void {
  const set = slotStates.get(element); if (!set) throw new Error('uiSetSlotState needs a slot made by uiSlot'); set(state);
}
/** The derived state of a slot made by `uiSlot`, or undefined for any other element. */
export function uiSlotView(element: UiElement): UiSlotView | undefined { return slotViews.get(element)?.(); }
const slotStateBlocksInput = (state: UiSlotState | undefined) => state !== undefined && (state.enabled === false || state.locked !== undefined);
/** What a recycled slot takes on when it shows another cell (a virtualised grid): its binding, id and label, and the
 * cell's rules, placeholder, state and disabled flag. */
export interface UiSlotRebinding {
  readonly binding: UiInventorySlotRef; readonly id?: string; readonly label?: string;
  readonly rules?: UiSlotRules; readonly placeholder?: UiSlotPlaceholderSource; readonly state?: UiSlotState; readonly disabled?: boolean;
}
const slotRebinders = new WeakMap<UiElement, (next: UiSlotRebinding) => void>();
/** Points a slot made by `uiSlot` at another cell. Its drop verdict, controller registration, id and label follow. */
export function uiRebindSlot(element: UiElement, next: UiSlotRebinding): void {
  const rebind = slotRebinders.get(element); if (!rebind) throw new Error('uiRebindSlot needs a slot made by uiSlot'); rebind(next);
}
export function uiSlot(options: UiSlotOptions): UiElement {
  const variant = options.variant ?? 'slot';
  if (variant !== 'slot') throw new Error(`uiSlot variant '${variant}' awaits owner approval (wiki Roadmap/Item Slot Component)`);
  let unregister: (() => void) | undefined;
  let pressed = false;
  // The cell this slot shows. A virtualised grid rebinds it (uiRebindSlot); everything below reads these.
  let binding = options.binding, rules = options.rules, placeholder = options.placeholder, disabledOption = Boolean(options.disabled);
  const stack = () => options.controller && binding ? options.controller.model.stack(binding) : typeof options.stack === 'function' ? options.stack() : options.stack ?? null;
  // One art resolver: the legacy artwork/iconAnimation/contentRegistry options wrap into the same UiSlotArt.
  const slotArt = options.art ?? uiSlotArt({ ...(options.artwork ? { artwork: options.artwork } : {}), ...(options.iconAnimation ? { iconAnimation: options.iconAnimation } : {}), ...(options.contentRegistry ? { contentRegistry: options.contentRegistry } : {}) });
  let current: UiSlotState | undefined = options.state;
  const state = () => current;
  const blocked = (next: UiSlotState | undefined = current) => disabledOption || slotStateBlocksInput(next);
  // The held stack as drawn under the pointer: during a spread preview, the original stack.
  const carried = (): ItemStack | null => options.controller && binding ? options.controller.model.displayedCursor() ?? options.controller.model.cursor : null;
  // Against the held stack: the controller's verdict, narrowed by the slot's own rules through the shared sim rule
  // and the live content policy. Without a live registry the rules are not checked (never against bootstrap).
  // While a stack is held every slot needs its verdict (refusers dim), so it is kept until the held item (kind and
  // gear copy), this slot's own stack, the item policy, the controller's rules revision or the cell it shows (its
  // container and index: a recycled slot) changes: an idle frame re-checks nothing.
  let verdict: UiSlotVerdict | undefined;
  const dropTarget = (): 'accept' | 'refuse' | null => {
    const cursor = carried();
    if (!cursor || !options.controller || !binding) return null;
    // A disabled or locked slot takes nothing (S4).
    if (blocked()) return 'refuse';
    const policy = rules === undefined ? undefined : uiSlotArtPolicy(slotArt), own = options.controller.model.stack(binding);
    const revision = options.controller.rulesRevision;
    if (verdict && verdict.container === binding.container && verdict.index === binding.index && verdict.revision === revision
      && verdict.policy === policy && sameVerdictStack(verdict.held, cursor) && sameVerdictStack(verdict.own, own)) return verdict.value;
    const accepts = options.controller.model.canAccept(binding, cursor) && (rules === undefined || policy === undefined || uiSlotAcceptsItem(rules, cursor.itemKind, policy));
    verdict = { held: verdictStack(cursor, verdict?.held, false), own: verdictStack(own, verdict?.own, true), policy, revision,
      container: binding.container, index: binding.index, value: accepts ? 'accept' : 'refuse' };
    return verdict.value;
  };
  const slotPointer = (event: UiElementPointer, element: UiElement): boolean => {
    if (options.controller && binding) return options.controller.pointer(event, binding);
    if (!options.onPress) return false;
    if (event.type === 'cancel') { pressed = false; return true; }
    if (event.button !== 0 && !(options.allowSecondary && event.button === 2)) return false;
    if (event.type === 'down') { pressed = true; if (options.activateOn === 'down') options.onPress(event); return true; }
    if (event.type === 'up') {
      const activate = pressed && containsPoint(element.rect, event.point) && containsPoint(element.clip, event.point);
      pressed = false; if (activate && options.activateOn !== 'down') options.onPress(event); return true;
    }
    return pressed;
  };
  const slotKey = (event: UiElementKey): boolean => { if (event.key === 'Escape') { options.controller?.cancel(); return true; } if (!['Enter', ' ', 'ContextMenu'].includes(event.key)) return options.onKey?.(event) ?? false;
    if (options.controller && binding) options.controller.activate(binding, event.key === 'ContextMenu' ? 2 : 0, event.shiftKey); else options.onPress?.({...event,button:event.key==='ContextMenu'?2:0}); return true; };
  const slot = new UiElement({ id: options.id, kind: 'slot', label: options.label ?? (binding ? `${binding.container}/${binding.index}` : 'Slot'),
    focusable: Boolean(options.controller || options.onPress), disabled: blocked(), pointerMode: 'capture', props: { ...(options.tone ? { tone: options.tone } : {}), binding, selected: options.selected ?? current?.selected ?? false, hoverWhenDisabled: current?.locked !== undefined },
    style: { width: uiFixed(28), height: uiFixed(31), display: 'stack', padding: 8, shrink: 0, ...options.layout }, children: options.icon ? [uiIcon(options.icon).setStyle({ width: 'grow', height: 'grow' })] : [],
    onPointer(event, element) { return options.intercept?.pointer ? options.intercept.pointer(event, element, next => slotPointer(next, element)) : slotPointer(event, element); },
    onKey(event, element) { return options.intercept?.key ? options.intercept.key(event, element, slotKey) : slotKey(event); },
    onDispose() { unregister?.(); },
    ...(options.onFocus ? { onFocus: (focused: boolean) => options.onFocus!(focused) } : {}),
    paint(element, { context, art, hovered, focused, now }) {
      if (!art) return; if (art.missingArt) { paintUiMissingArt(context, element.rect, art); return; }
      context.save();
      // Disabled and locked slots use the pack's grey face (owner decision 2026-09-27, render 01 B and C). A busy
      // slot asked to dim keeps the ordinary face at 60% instead: it is non-interactive, not disabled.
      const locked = current?.locked !== undefined, stateDisabled = locked || current?.enabled === false;
      const busy = element.disabled && !stateDisabled && options.disabledLook === 'dim', disabled = (element.disabled || stateDisabled) && !busy;
      if (busy) context.globalAlpha *= .6;
      const actual = stack(), ghost = actual ? null : options.ghost?.() ?? null, r = element.rect;
      // While a stack is held, every slot that would refuse it fades (render 02 B, 04 B). The slot under the pointer
      // stays clear and shows its corners; disabled and busy slots keep their own look.
      const refuser = !hovered && !disabled && !busy && carried() !== null && dropTarget() === 'refuse';
      context.save(); if (refuser) context.globalAlpha *= UI_SLOT_REFUSER_ALPHA;
      const status = options.status?.(), hotkey = typeof options.hotkey === 'function' ? options.hotkey() : options.hotkey;
      paintUiSlotBody(context, art, r, { item: actual ?? ghost, ghost: Boolean(ghost), disabled, locked, slotArt, ...(options.face ? { face: options.face() } : {}),
        ...(options.renderContent ? { renderContent: options.renderContent } : {}), ...(placeholder ? { placeholder } : {}),
        ...(hotkey ? { hotkey } : {}), cooldown: status?.cooldown ?? options.cooldown?.() ?? null, lack: status?.lack ?? null, uses: status?.uses ?? null });
      context.restore();
      // Authored corner selectors: green marks the selected hotbar slot or an accepting drop, red a refused drop or a
      // locked slot under the pointer, white a spread target, hover and keyboard focus. A refused drop flashes red.
      // Only the slot under the pointer or keyboard focus shows drop feedback, so only it checks the rules.
      const flash = options.controller && binding ? options.controller.refusalFrame(binding, now) : 0;
      const target = hovered || focused ? dropTarget() : null, selected = Boolean(element.props['selected']) || state()?.selected === true;
      const spreading = options.controller && binding ? options.controller.spreadTarget(binding) : false;
      if (flash) paintUiSlotRefusedFlash(context, art, r, flash);
      else if (selected || (hovered && target === 'accept' && !locked)) paintUiSelector(context, art.skin.selector, 'confirm', r);
      else if (hovered && (target === 'refuse' || locked)) paintUiSelector(context, art.skin.selector, 'deny', r);
      else if (spreading || hovered || focused) paintUiSelector(context, art.skin.selector, 'neutral', r);
      context.restore();
    },
  });
  // The element the state applies to: the slot itself, or the live element that replaced it (uiAdoptSlot).
  let live: UiElement = slot;
  const setState = (next: UiSlotState | undefined) => {
    const wasBlocked = blocked(); current = next; verdict = undefined;
    // A locked slot is hovered although it takes no input, so its red corners (render 01 C) and reason are reachable.
    if (live.props['hoverWhenDisabled'] !== (next?.locked !== undefined)) live.setProps({ hoverWhenDisabled: next?.locked !== undefined }, false);
    // Input blocking follows the state as it changes, not when the slot is next painted.
    if (blocked() !== wasBlocked) live.setDisabled(blocked()); else live.invalidateRoot?.(false);
  };
  const view = () => {
    const cooldown = options.status?.()?.cooldown ?? options.cooldown?.() ?? null;
    return Object.freeze({
      variant, enabled: !live.disabled, locked: current?.locked ?? null,
      selected: Boolean(live.props['selected']) || current?.selected === true, pending: current?.pending === true,
      cooldown: cooldown === null ? null : { ...cooldown, fraction: Math.min(1, Math.max(0, cooldown.fraction)) },
      placeholder: placeholder ?? null, rules: rules ?? null, drag: options.drag ?? null, dropTarget: dropTarget(),
    });
  };
  const rebind = (next: UiSlotRebinding) => {
    rules = next.rules; placeholder = next.placeholder; verdict = undefined;
    const moved = binding?.container !== next.binding.container || binding?.index !== next.binding.index;
    binding = next.binding;
    if (next.id !== undefined) live.id = next.id;
    live.label = next.label ?? `${binding.container}/${binding.index}`;
    if (moved) { live.setProps({ binding }, false); if (options.controller) { unregister?.(); unregister = options.controller.register(slot, binding); } }
    const wasBlocked = blocked(); disabledOption = Boolean(next.disabled); current = next.state;
    if (live.props['hoverWhenDisabled'] !== (current?.locked !== undefined)) live.setProps({ hoverWhenDisabled: current?.locked !== undefined }, false);
    if (blocked() !== wasBlocked) live.setDisabled(blocked()); else live.invalidateRoot?.(false);
  };
  const register = (element: UiElement) => { slotStates.set(element, setState); slotDropTargets.set(element, dropTarget); slotViews.set(element, view); slotRebinders.set(element, rebind); };
  register(slot);
  slotAdopters.set(slot, replacement => { live = replacement; register(replacement); });
  if (options.controller && binding) unregister = options.controller.register(slot, binding); return slot;
}
export interface UiHeldStackOptions {
  readonly id?: string;
  /** The root's slot controller: the held stack is its displayed cursor, and its slots give the verdict. */
  readonly controller: UiInventoryController;
  /** Item art; preferred over artwork, iconAnimation and contentRegistry (see UiSlotOptions). */
  readonly art?: UiSlotArt;
  readonly artwork?: UiSlotOptions['artwork']; readonly iconAnimation?: UiSlotOptions['iconAnimation']; readonly contentRegistry?: UiSlotOptions['contentRegistry'];
  /** Where the pointer is. By default, the last pointer position the root observed. */
  readonly point?: () => UiPoint | null;
  /** Whether the slot under a point refuses the held stack. By default, the verdict of the controller's slot there. */
  readonly refusesAt?: (point: UiPoint) => boolean;
}
/** The held stack drawn under the pointer (wiki Roadmap/Item Slot Component, S3): the slot face centred on the pointer.
 * Over a slot that refuses it, it wears the pack's red cross in its top-left corner, because on touch the finger hides
 * the slot's own red corners (owner decision 2026-09-27, render 02). It paints on the root's `cursor` layer, covers the
 * viewport without taking input, and is empty while nothing is held. */
export function uiHeldStack(options: UiHeldStackOptions): UiElement {
  const slotArt = options.art ?? uiSlotArt({ ...(options.artwork ? { artwork: options.artwork } : {}), ...(options.iconAnimation ? { iconAnimation: options.iconAnimation } : {}), ...(options.contentRegistry ? { contentRegistry: options.contentRegistry } : {}) });
  let observed: UiPoint | null = null, body: UiSlotBody | undefined;
  // One flash painter per held stack, not per frame: nothing is allocated while a stack is held and no flash plays.
  const flashTarget: { context: CanvasRenderingContext2D | null; art: UiKitArt | null } = { context: null, art: null };
  const paintFlash = (slot: UiElement, _ref: UiInventorySlotRef, flashFrame: 1 | 2) => {
    const context = flashTarget.context, art = flashTarget.art; if (!context || !art) return;
    const clip = uiSlotScrollClip(slot);
    context.save();
    if (clip) { context.beginPath(); context.rect(clip.x, clip.y, clip.width, clip.height); context.clip(); }
    paintUiSlotRefusedFlash(context, art, slot.rect, flashFrame); context.restore();
  };
  const unsubscribe = options.controller.subscribe(() => held.invalidateRoot?.(false));
  const held: UiElement = new UiElement({ id: options.id, kind: 'held-stack', label: 'Held stack', disabled: true,
    style: { position: 'fixed', width: 'grow', height: 'grow', zLayer: 'cursor' },
    onPointerObserved(event) { observed = event.point; },
    paint(_element, { context, art, now }) {
      const stack = options.controller.model.displayedCursor(), point = options.point?.() ?? observed;
      if (!art || art.missingArt || !stack || !point) return;
      const r = uiHeldStackRect(point);
      // One body record per held stack, not per frame.
      if (body?.item !== stack) body = { item: stack, slotArt };
      paintUiSlotBody(context, art, r, body);
      if (options.refusesAt ? options.refusesAt(point) : uiHeldStackRefusedAt(options.controller, point)) {
        const entry = art.skin.icon['icon_catalog.catalog.0'], frame = entry && selectAtlasFrame(entry.asset.metadata, 'catalog', REFUSED_BADGE);
        if (entry && frame) drawArt(context, entry.asset.image, frame.x, frame.y, frame.width, frame.height, r.x - 3, r.y - 3, 12, 12);
      }
      // The refused-drop flash is drawn again ABOVE the held stack for its 300ms (owner decision 2026-09-28, "ship as
      // shown in mock"), so the stack released over the refusing slot doesn't hide it. The pointer arrow stays on top:
      // the host composites it after this layer. Each flash keeps to its slot's scroll area.
      flashTarget.context = context; flashTarget.art = art;
      options.controller.forEachRefusal(now, paintFlash);
    },
    onDispose() { unsubscribe(); },
  });
  return held;
}
/** The clip of a slot's nearest scrolling or clipping ancestor, or null when nothing clips it but the viewport. */
function uiSlotScrollClip(slot: UiElement): UiRect | null {
  for (let node = slot.parent; node; node = node.parent) {
    const overflow = node.style.overflow;
    if (overflow !== undefined) return node.clip;
  }
  return null;
}
/** Whether the controller's slot under a point refuses the held stack (the slot's own drop verdict). */
function uiHeldStackRefusedAt(controller: UiInventoryController, point: UiPoint): boolean {
  const under = controller.slotElementAt(point); return under !== undefined && uiSlotDropTarget(under) === 'refuse';
}
/** Where the held stack is drawn for a pointer: a 28x31 slot centred on it. */
export function uiHeldStackRect(point: UiPoint): UiRect { return { x: point.x - 14, y: point.y - 15, width: 28, height: 31 }; }
export interface UiInventoryCell {
  readonly id: string; readonly index?: number; readonly icon?: UiIconSource; readonly placeholder?: UiSlotOptions['placeholder']; readonly disabled?: boolean;
  /** Per-cell rules and state, passed straight to the cell's slot (see UiSlotOptions). */
  readonly rules?: UiSlotRules; readonly state?: UiSlotOptions['state'];
}
const cellSlotOptions = (cell: UiInventoryCell, art: UiSlotArt | undefined): Pick<UiSlotOptions, 'rules' | 'state' | 'art'> => ({
  ...(cell.rules ? { rules: cell.rules } : {}), ...(cell.state ? { state: cell.state } : {}), ...(art ? { art } : {}),
});
export interface UiInventoryGridOptions {
  readonly id?: string; readonly container: string; readonly cells?: readonly UiInventoryCell[]; readonly count?: number;
  readonly columns?: number | 'auto'; readonly slotSize?: UiControlSize | 'auto'; readonly gap?: 0 | 2 | 4;
  /** Logical recipes must retain their authored rows/columns when compact. */
  readonly fixedColumns?: boolean;
  /** Snap a 10-slot hotbar from 6–9 narrow columns to a balanced 5×2 grid instead of orphan slots. */
  readonly balancedWrap?: boolean;
  readonly controller?: UiInventoryController; readonly artwork?: UiSlotOptions['artwork']; readonly layout?: UiStyle; readonly hotkeys?: boolean | (() => boolean);
  /** Item art for every cell; preferred over artwork, iconAnimation and contentRegistry. */
  readonly art?: UiSlotArt;
  /** Read-only HUD snapshots do not own an inventory transfer controller. */
  readonly stack?: (index: number) => ItemStack | null;
  readonly ghost?: (index: number) => ItemStack | null;
  readonly onActivate?: (index: number, event: UiButtonModifiers) => void;
  readonly allowSecondary?: boolean; readonly activateOn?: UiSlotOptions['activateOn'];
  readonly iconAnimation?: UiSlotOptions['iconAnimation']; readonly contentRegistry?: UiSlotOptions['contentRegistry'];
  /** The material of every cell; see UiSlotOptions.face. */
  readonly face?: () => UiBarFace;
  /** Icon only, in the slot's icon well; see UiSlotOptions.renderContent. */
  readonly renderContent?: (context: CanvasRenderingContext2D, bounds: UiRect, item: ItemStack, index: number, state: { readonly ghost: boolean }) => void;
  /** A key a cell doesn't handle itself, with the index of the cell it shows (a panel's paging). */
  readonly onCellKey?: (index: number, event: UiElementKey) => boolean;
  /** A cell's slot gained or lost focus. */
  readonly onCellFocus?: (slot: UiElement, focused: boolean) => void;
  /** Guards each cell's slot (see UiSlotOptions.intercept); `index` is the cell the slot shows now. */
  readonly cellIntercept?: (index: () => number) => UiSlotIntercept;
  /** Each cell's state by index, applied when a slot is made or shows another cell; a cell's own `state` wins. */
  readonly cellState?: (index: number) => UiSlotState | undefined;
  /** What each cell shows about using what it holds, read when it is painted. */
  readonly cellStatus?: (index: number) => UiSlotStatus | null;
}
const gridCellBinders = new WeakMap<UiElement, (cell: UiInventoryCell) => void>();
/** Points a grid's slot at another cell (a virtualised panel recycling its slots): its index, id, label and the
 * cell's rules, placeholder, state and disabled flag. */
export function uiBindGridCell(slot: UiElement, cell: UiInventoryCell): void {
  const bind = gridCellBinders.get(slot); if (!bind) throw new Error('uiBindGridCell needs a slot made by uiInventoryGrid'); bind(cell);
}
const gridCellHotkey = (shown: boolean | (() => boolean), digit: string): string | (() => string | undefined) => typeof shown === 'function' ? () => shown() ? digit : undefined : digit;
function gridCellSlot(options: UiInventoryGridOptions, cell: UiInventoryCell, position: number): UiElement {
  // The index this slot shows; a virtualised panel moves it (uiBindGridCell) and every callback reads it.
  const at = { index: cell.index ?? position };
  const slotId = (index: number) => options.id ? `${options.id}.slot.${index}` : undefined;
  const slot = uiSlot({ id: slotId(at.index), label: `${options.container}/${cell.id}`, binding: { container: options.container, index: at.index }, controller: options.controller,
    ghost: options.ghost ? () => options.ghost!(at.index) : undefined, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry,
    renderContent: options.renderContent ? (context, bounds, item, state) => options.renderContent!(context, bounds, item, at.index, state) : undefined,
    activateOn: options.activateOn, allowSecondary: options.allowSecondary, stack: options.stack ? () => options.stack!(at.index) : undefined,
    ...(options.cellStatus ? { status: () => options.cellStatus!(at.index) } : {}),
    onPress: options.onActivate ? event => options.onActivate!(at.index, event) : undefined, artwork: options.artwork, icon: cell.icon, placeholder: cell.placeholder,
    disabled: cell.disabled, ...(options.onCellKey ? { onKey: (event: UiElementKey) => options.onCellKey!(at.index, event) } : {}),
    ...(options.onCellFocus ? { onFocus: (focused: boolean) => options.onCellFocus!(slot, focused) } : {}),
    ...(options.cellIntercept ? { intercept: options.cellIntercept(() => at.index) } : {}),
    ...cellSlotOptions(cell, options.art), ...(cell.state ?? options.cellState?.(at.index) ? { state: cell.state ?? options.cellState!(at.index) } : {}), ...(options.hotkeys ? { hotkey: gridCellHotkey(options.hotkeys, String((position + 1) % 10)) } : {}), ...(options.face ? { face: options.face } : {}) });
  let icon = cell.icon;
  gridCellBinders.set(slot, next => {
    const index = next.index ?? at.index; at.index = index;
    if (next.icon !== icon) {
      icon = next.icon;
      for (const child of [...slot.children]) child.dispose();
      if (icon) slot.append(uiIcon(icon).setStyle({ width: 'grow', height: 'grow' }));
    }
    uiRebindSlot(slot, { binding: { container: options.container, index }, id: slotId(index) ?? slot.id, label: `${options.container}/${next.id}`,
      ...(next.rules ? { rules: next.rules } : {}), ...(next.placeholder ? { placeholder: next.placeholder } : {}),
      ...(next.state ?? options.cellState?.(index) ? { state: next.state ?? options.cellState!(index) } : {}), ...(next.disabled ? { disabled: true } : {}) });
  });
  return slot;
}
export function uiInventoryGrid(options: UiInventoryGridOptions): UiElement {
  const cells: readonly UiInventoryCell[] = options.cells ?? Array.from({ length: options.count ?? 6 }, (_, index) => ({ id: String(index), index }));
  const gap = options.gap ?? 2; let previous = '';
  const grid = new UiElement({ id: options.id, kind: 'inventory-grid', props: { container: options.container }, style: { display: 'grid', columns: 'auto', columnWidth: uiFixed(28), minColumnWidth: uiFixed(28), rowHeight: uiFixed(31), width: 'grow', ...options.layout, gap, columnGap: gap, rowGap: gap },
    measure(element, available) {
      const count = element.children.filter(child => child.visible).length;
      const requested = options.columns === undefined || options.columns === 'auto' ? Infinity : Math.max(1, options.columns);
      let factor = options.slotSize === 'lg' ? 3 : options.slotSize === 'md' ? 2 : 1;
      if (options.slotSize === 'auto' && Number.isFinite(available.height)) for (const candidate of [3, 2, 1]) {
        const width = 28 * candidate, height = 31 * candidate;
        const columns = Math.max(1, Math.min(requested, Math.floor((available.width + gap) / (width + gap))));
        if (Math.ceil(count / columns) * (height + gap) - gap <= available.height && width <= available.width) { factor = candidate; break; }
      }
      const width = 28 * factor, slotHeight = 31 * factor;
      let columns = options.fixedColumns && Number.isFinite(requested) ? requested
        : Math.max(1, Math.min(count || 1, requested, Math.floor((available.width + gap) / (width + gap))));
      if (options.balancedWrap && !options.fixedColumns && count === 10 && requested === 10 && columns < 10 && columns >= 5) {
        columns = 5;
      }
      const key = `${factor}:${columns}`;
      if (key !== previous) { previous = key; element.setStyle({ columns, columnWidth: uiFixed(width), minColumnWidth: uiFixed(width), rowHeight: uiFixed(slotHeight) });
        for (const child of element.children) child.setStyle({ width: uiFixed(width), height: uiFixed(slotHeight) });
        element.setProps({ columns, slotScale: factor, slotWidth: width, slotHeight }, false);
      }
      const height = Math.max(0, Math.ceil(count / columns) * (slotHeight + gap) - gap);
      return { min: { width: options.fixedColumns ? columns * (width + gap) - gap : Math.min(width, available.width), height: slotHeight }, preferred: { width: columns * (width + gap) - gap, height } };
    }, children: cells.map((cell, index) => gridCellSlot(options, cell, index)),
  }); return grid;
}
export function uiHotbar(options: UiInventoryGridOptions & { readonly selected?: number | (() => number); readonly digitKeys?: boolean; readonly onSelect?: (index: number) => void }): UiElement {
  const base = uiInventoryGrid({ ...options, count: options.count ?? HOTBAR_SLOT_COUNT, columns: options.columns ?? options.count ?? HOTBAR_SLOT_COUNT, hotkeys: options.hotkeys ?? true, activateOn: options.activateOn ?? 'down',
    // Without a controller a press selects, unless the window gives the press its own action (trade offers the item).
    onActivate: options.controller ? options.onActivate : options.onActivate ?? (index => select(index)) });
  const controlled = typeof options.selected === 'function' ? options.selected : undefined;
  const applySelection = (index: number) => {
    if (grid.props['selected'] !== index) grid.setProps({ selected: index }, false);
    grid.children.forEach((child, slot) => { if (child.props['selected'] !== (slot === index)) child.setProps({ selected: slot === index }, false); });
  };
  const select = (index: number) => { applySelection(controlled ? controlled() : index); options.onSelect?.(index); };
  const initial = controlled ? controlled() : typeof options.selected === 'number' ? options.selected : 0;
  const grid = new UiElement({ ...base.hooks, children: [...base.children], props: { ...base.props, selected: initial },
    measure(element, available) { if (controlled) applySelection(controlled()); return base.hooks.measure!(element, available); },
    onKey(event) {
      if (options.digitKeys === false || !/^[0-9]$/u.test(event.key) || event.ctrlKey || event.metaKey || event.altKey) return false;
      if (controlled && event.repeat) return true;
      const index = event.key === '0' ? 9 : Number(event.key) - 1; if (index >= grid.children.length) return false; select(index); return true;
    } });
  applySelection(initial); return grid;
}
/** Equipment arranged around the wearer: armour down the left, accessories down the right and
 * both hands beneath the portrait well with the cloak between them. Every slot keeps its logical binding. */
export const UI_PAPER_DOLL_LAYOUT = {
  left: ['head', 'neck', 'body', 'backpack'], right: ['hands', 'legs', 'feet', 'watch'], hands: ['main_hand', 'cloak', 'off_hand'],
} as const satisfies Record<string, readonly (typeof EQUIPMENT_SLOTS)[number]['id'][]>;
/** Fits the doll to the width it has: below 152 px the hands and the cloak stand under the armour, and the well between
 * the columns grows down and narrows as far as it must. */
export interface UiPaperDollElement extends UiElement { fitWidth(width: number): void }
const DOLL_COLUMN = 28, DOLL_HANDS = 88, DOLL_TALL = 130, DOLL_WIDE = 2 * (DOLL_COLUMN + 4) + DOLL_HANDS;
export function uiPaperDoll(options: UiInventoryGridOptions & { readonly portrait?: UiElement }): UiPaperDollElement {
  const byIndex = new Map((options.cells ?? EQUIPMENT_SLOTS.map((slot): UiInventoryCell => ({ id: slot.id, index: slot.index }))).map((cell, index) => [cell.index ?? index, cell]));
  const slot = (id: (typeof EQUIPMENT_SLOTS)[number]['id']) => {
    const definition = EQUIPMENT_SLOTS.find(entry => entry.id === id)!, cell = byIndex.get(definition.index);
    if (!cell) return uiFlex({ width: uiFixed(28), height: uiFixed(31), shrink: 0 }, []);
    return uiSlot({ id: options.id ? `${options.id}.slot.${definition.index}` : undefined, label: definition.label,
      binding: { container: options.container, index: definition.index }, controller: options.controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry,
      stack: options.stack ? () => options.stack!(definition.index) : undefined, onPress: options.onActivate ? event => options.onActivate!(definition.index, event) : undefined,
      renderContent: options.renderContent ? (context, bounds, item, state) => options.renderContent!(context, bounds, item, definition.index, state) : undefined,
      placeholder: cell.placeholder ?? id, disabled: cell.disabled, allowSecondary: options.allowSecondary, activateOn: options.activateOn, ...cellSlotOptions(cell, options.art) });
  };
  const column = (ids: readonly (typeof EQUIPMENT_SLOTS)[number]['id'][]) => uiFlex({ direction: 'column', gap: 2, shrink: 0 }, ids.map(slot));
  const well = new UiElement({ kind: 'paper-doll-well', label: 'Character preview', style: { width: uiFixed(72), height: uiFixed(97), display: 'stack', padding: 4, shrink: 0 },
    children: options.portrait ? [options.portrait.setStyle({ width: 'grow', height: 'grow' })] : [],
    paint(element, { context, art }) {
      if (!art || art.missingArt) return;
      const r = element.rect;
      paintUiSkin(context, art.skin.frame, 'thin', r);
    },
  });
  const hands = uiFlex({ direction: 'row', gap: 2, shrink: 0 }, UI_PAPER_DOLL_LAYOUT.hands.map(slot));
  const centre = uiFlex({ direction: 'column', gap: 2, align: 'center', shrink: 0 }, [well, hands]);
  const doll = uiFlex({ id: options.id, direction: 'row', gap: 4, align: 'start', shrink: 0, ...options.layout },
    [column(UI_PAPER_DOLL_LAYOUT.left), centre, column(UI_PAPER_DOLL_LAYOUT.right)]);
  let fitted = DOLL_WIDE;
  return Object.assign(doll, { fitWidth(width: number): void {
    const next = Math.min(DOLL_WIDE, Math.max(2 * (DOLL_COLUMN + 4) + 48, Math.floor(width)));
    if (next === fitted) return;
    fitted = next;
    if (next === DOLL_WIDE) {
      centre.append(hands);
      hands.setStyle({ position: 'relative', inset: {} });
      well.setStyle({ width: uiFixed(72), height: uiFixed(97) });
      doll.setStyle({ height: options.layout?.height ?? 'fit' });
      return;
    }
    const wide = Math.min(72, next - 2 * (DOLL_COLUMN + 4)), total = wide + 2 * (DOLL_COLUMN + 4);
    if (hands.parent !== doll) doll.append(hands);
    hands.setStyle({ position: 'absolute', inset: { left: uiFixed(Math.floor((total - DOLL_HANDS) / 2)), top: uiFixed(DOLL_TALL + 2) } });
    well.setStyle({ width: uiFixed(wide), height: uiFixed(DOLL_TALL) });
    doll.setStyle({ height: uiFixed(DOLL_TALL + 33) });
  } });
}
