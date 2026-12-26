import type { ItemStack } from '@orchard/sim';
import type { LoadedAsset } from '../../../assets.js';
import { pixelTextKey, withPixelTextZoom } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { uiElementGround } from '../art.js';
import { uiButton } from '../button.js';
import { UI_LOOK_BUTTON_SPILL, uiLookRoundFace } from '../look-buttons.js';
import { paintLookWash } from '../slot-look.js';
import { UI_SLOT_DUSK, uiSlotArt } from '../slot-art.js';
import { uiSlot } from '../inventory.js';
import { uiWindow, type UiWindowElement } from '../window.js';
import { UI_FRAME_SPECS } from '../../skin/frame-styles.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import type { UiTone } from '../../tokens.js';
import { layoutUiMachine, uiMachineShape, type UiMachineArrangement, type UiMachineLayout, type UiMachineRoom } from './layout.js';
import type { UiMachineAction, UiMachineModel } from './model.js';

export interface UiMachineWindowOptions {
  readonly model: UiMachineModel; readonly arrangement?: UiMachineArrangement;
  readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly iconAnimation?: (item: ItemStack) => string;
  /** The host's item slots by the names in the model. It must give the kit's one item slot, with its own gestures. */
  readonly slot?: (key: string) => UiElement | undefined;
  /** Places that do not match the search: they go dark. */ readonly dims?: (key: string) => boolean;
  readonly onAction?: (id: string, event: { readonly shiftKey?: boolean }) => void;
  readonly onClose?: () => void; readonly layout?: UiStyle;
}
export interface UiMachineWindowElement extends UiWindowElement {
  /** Shows a newer state. Bars and times only repaint; the parts move when the shape of the window changes. */
  updateMachine(model: UiMachineModel): void;
  arrange(arrangement: UiMachineArrangement, room?: UiMachineRoom): void;
  readonly machine: UiMachineModel; readonly machineLayout: UiMachineLayout;
}
const TONES: Readonly<Record<NonNullable<UiMachineAction['tone']>, UiTone>> = { peach: 'primary', green: 'success', red: 'danger', gold: 'warning' };
/** One window for every machine: the furnace, a camp fire, the press, the casks, the bench, and later the powered ones.
 * It draws what `UiMachineModel` says and keeps the host's item slots, so drag, split, tap and tooltips stay theirs. */
export function uiMachineWindow(options: UiMachineWindowOptions): UiMachineWindowElement {
  let model = options.model, arrangement: UiMachineArrangement = options.arrangement ?? model.size ?? 'full', room: UiMachineRoom = {};
  let shape = '', letters = pixelTextKey(), layout: UiMachineLayout = layoutUiMachine(model, arrangement, room);
  const slots = new Map<string, UiElement>(), buttons = new Map<string, UiElement>(), shown = new WeakMap<UiElement, string>();
  const place = (element: UiElement, r: { x: number; y: number; width: number; height: number }) => {
    const at = `${r.x},${r.y},${r.width},${r.height}`; if (shown.get(element) === at) return; shown.set(element, at);
    element.setStyle({ position: 'absolute', inset: { left: uiFixed(r.x), top: uiFixed(r.y) }, width: uiFixed(r.width), height: uiFixed(r.height), display: element.kind === 'button' ? 'stack' : element.style.display === 'none' ? 'stack' : element.style.display, visible: true });
  };
  /** Pictures of things rather than places: what is made, and what waits in the bag. */
  const picture = (key: string): UiElement => {
    if (key === 'made') { const slot = uiSlot({ label: model.made?.name ?? 'Product', stack: () => model.made?.itemKind ? { itemKind: model.made.itemKind, quantity: model.made.count ?? 1 } : null, artwork: options.artwork, iconAnimation: options.iconAnimation }); slot.focusable = false; slot.pointerMode = 'passthrough'; return slot; }
    // Goods that come by belt have no slot of their own: their picture stands in one that takes no input.
    const [side, place] = key.split(':'); if (side === 'inputs' || side === 'outputs') { const goods = () => model[side][Number(place)]; const slot = uiSlot({ label: goods()?.name ?? '', stack: () => { const g = goods(); return g?.itemKind ? { itemKind: g.itemKind, quantity: g.have ?? 1 } : null; }, artwork: options.artwork, iconAnimation: options.iconAnimation }); slot.focusable = false; slot.pointerMode = 'passthrough'; return slot; }
    const at = Number(place), item = () => model.bag?.[at];
    return uiSlot({ label: 'In your bag', stack: () => { const bag = item(); return bag && bag.count > 0 ? { itemKind: bag.itemKind, quantity: bag.count } : null; }, placeholder: { item: item()?.itemKind ?? '' }, artwork: options.artwork, iconAnimation: options.iconAnimation, activateOn: 'up',
      onPress: event => { const action = item()?.action; if (action) options.onAction?.(action, event); } });
  };
  const items = uiSlotArt({ artwork: options.artwork, iconAnimation: options.iconAnimation });
  const body = new UiElement({ id: `${model.id}.machine`, kind: 'machine', label: model.title, get animated() { return model.running; },
    style: { display: 'stack', shrink: 0 },
    // A phone shows this window twice as large, with other letters. The parts are placed with the letters they are drawn in.
    measure() { if (letters !== pixelTextKey()) { letters = pixelTextKey(); refresh(); } const size = { width: layout.width, height: layout.height }; return { min: size, preferred: size }; },
    paint(element, { context, art, now, reducedMotion }) {
      if (!art || art.missingArt) return; const r = element.rect, spec = UI_FRAME_SPECS[model.frame];
      context.save(); context.translate(r.x, r.y);
      layout.paint({ context, art, ground: uiElementGround(element) ?? UI_GROUNDS[spec.ground], groundName: spec.ground, now, still: reducedMotion || !model.running, items }, model);
      context.restore();
    },
    paintOverlay(element, { context, art }) {
      if (!options.dims || !art || art.missingArt) return;
      context.save();
      for (const { key, rect } of layout.slots) if (options.dims(key)) paintLookWash(context, { x: element.rect.x + rect.x, y: element.rect.y + rect.y, width: rect.width, height: rect.height }, UI_SLOT_DUSK);
      context.restore();
    } });
  const apply = () => {
    layout = layoutUiMachine(model, arrangement, room); const live: UiElement[] = [];
    for (const { key, rect } of layout.slots) {
      let slot = slots.get(key);
      if (!slot) { const made = options.slot?.(key) ?? (/^(made$|bag:|inputs:|outputs:)/u.test(key) ? picture(key) : undefined); if (!made) continue; slots.set(key, slot = made); }
      place(slot, rect); live.push(slot);
    }
    const seen = new Set<string>();
    for (const { action, rect } of layout.controls) {
      // One action may stand twice (in the strip and below): each place has its own button.
      let key = action.id; while (seen.has(key)) key += '+'; seen.add(key); const kind = `${key}${action.round ? ':round' : ''}`;
      let button = buttons.get(kind); const tone = TONES[action.tone ?? 'peach'];
      if (!button) {
        button = uiButton({ id: `${model.id}.${kind}`, label: action.round ? '' : action.label, ariaLabel: action.label, icon: action.icon, tone, size: 'sm', layout: { padding: 0, minWidth: uiFixed(0), shrink: 0 },
          ...(action.round ? { face: uiLookRoundFace, spill: UI_LOOK_BUTTON_SPILL } : rect.height > 16 ? { size: 'lg' as const } : {}), onPress: event => options.onAction?.(action.id, event) });
        buttons.set(kind, button);
      }
      button.setProps({ label: action.round ? '' : action.label, icon: action.icon, tone }); button.label = action.label; button.setDisabled(action.disabled === true); place(button, rect); live.push(button);
    }
   
    // What stays is not taken out and put back, so a press or a drag that is under way goes on.
    const keep = new Set(live); for (const child of [...body.children]) if (!keep.has(child)) body.remove(child);
    const held = new Set(body.children); for (const child of live) if (!held.has(child)) body.append(child); body.reorderChildren(live);
    body.setStyle({ width: uiFixed(layout.width), height: uiFixed(layout.height) });
    window.setStyle({ width: uiFixed(layout.width) });
  };
  const window = uiWindow({ id: model.id, title: model.title, frame: model.frame, flush: true, onClose: options.onClose, children: [body] });
  if (options.layout) window.setStyle(options.layout);
  const key = () => `${letters}:${arrangement}:${room.width ?? ''}:${room.height ?? ''}:${room.bag ?? ''}:${uiMachineShape(model)}`;
  // A newer model also comes between two frames, when the letters are those of the screen and not of this window.
  const refresh = () => { const next = key(); if (next !== shape) { shape = next; window.setWindowTitle(model.title); withPixelTextZoom(([1, 2] as const).find(zoom => withPixelTextZoom(zoom, pixelTextKey) === letters) ?? 1, apply); } window.setProps({ cold: model.cold === true }, false); body.label = [model.title, model.status.title, model.status.text].filter(Boolean).join('. '); body.invalidateRoot?.(false); };
  const arrange: UiMachineWindowElement['arrange'] = (next, space = {}) => { if (next === arrangement && space.width === room.width && space.height === room.height && space.bag === room.bag) return; arrangement = next; room = space; refresh(); };
  refresh();
  return Object.defineProperties(Object.assign(window, { arrange, updateMachine: (next: UiMachineModel) => { model = next; refresh(); } }), {
    machine: { get: () => model }, machineLayout: { get: () => layout },
  }) as unknown as UiMachineWindowElement;
}
