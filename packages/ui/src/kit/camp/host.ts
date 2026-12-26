import { GAME_NAME } from '@orchard/sim/game-name';
import { onArtDetailReady } from '../../art-density.js';
import { nearestSize, onCampSize, readCampSize, readInterfaceSize, type InterfaceSize, type InterfaceSizeModel } from '../../interface-size.js';
import { pixelTextRevision, setPixelTextDensity } from '../../pixel-ui.js';
import type { UiKitArt } from '../components/art.js';
import { uiButton } from '../components/button.js';
import { uiFixed } from '../layout/box.js';
import { UiElement, type UiElementKey } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import { UiTextBridge } from '../runtime/text-bridge.js';
import { campCanvas, textPens, type CampCanvas } from './brush.js';
import type { CampArt } from './figure.js';
import { fieldText, SLIDER_END } from './parts.js';
import type { CampPictures } from './pictures.js';
import { CAMP_FRAMES_A_SECOND, CampScene } from './scene.js';
import { CampUi, type CampHands, type CampPress, type CampSlot, type CampUiView, type CampWriting } from './ui.js';

/** A screen: one or more layers drawn over each other. Only the last one can be pressed, so a box or an opened menu
 * holds everything behind it still. */
export interface CampScreen {
  readonly layers: readonly ((c: CampUi) => void)[];
  /** Arrow keys, Enter and letters that no control wanted. Answers whether it was for this screen. */
  readonly key?: (key: string) => boolean;
  readonly escape?: () => boolean;
  /** The first control the arrow keys go to. */
  readonly first?: string;
  /** This control takes the keyboard as soon as the screen (named by `name`) opens: a field to write in. */
  readonly name: string; readonly write?: string;
}
export interface CampHostOptions {
  readonly art: CampArt; readonly pictures: CampPictures;
  readonly kitArt?: () => UiKitArt | undefined; readonly slots?: () => CampSlotMaker | undefined;
  /** A field was written in: the screen has to be made again from what it says now. */
  readonly onWrite?: () => void;
  readonly onInvalidate?: () => void; readonly touch?: () => boolean; readonly reducedMotion?: boolean;
}
export interface CampSize { readonly width: number; readonly height: number; readonly density: number }

const devicePixels = (cssWidth: number, cssHeight: number, dpr: number): readonly [number, number] => [Math.max(1, Math.round(cssWidth * dpr)), Math.max(1, Math.round(cssHeight * dpr))];
/** What Auto takes: whole screen pixels to a design pixel, so letters and pictures are always sharp, as many as leave room for the
 * wide layout, and never fewer than the display's own density asks for. */
function autoDensity(cssWidth: number, cssHeight: number, dpr: number): number {
  const [deviceWidth, deviceHeight] = devicePixels(cssWidth, cssHeight, dpr);
  let density = Math.max(1, Math.round(dpr - .01), Math.min(Math.floor(deviceWidth / 1180), Math.floor(deviceHeight / 620)));
  while (density > 1 && Math.min(deviceWidth, deviceHeight) / density < 320) density -= 1;
  return density;
}
/** The least room a camp screen can be laid out in, in design pixels: lying and upright. */
const fits = (width: number, height: number): boolean => width > height ? width >= 664 && height >= 376 : width >= 312 && height >= 480;
/** Half steps: at a whole density art and letters are pixel for pixel. Halfway the edges stay sharp and the letters are smoothed. */
const STEP = .5;
/** Never fewer screen pixels to a design pixel than this part of what the display itself asks for: smaller letters cannot be read. */
const LEAST = .75;
/** The densities to choose from: Auto, everything smaller that can still be read, and everything larger that fits. */
function densities(cssWidth: number, cssHeight: number, dpr: number): readonly number[] {
  const [deviceWidth, deviceHeight] = devicePixels(cssWidth, cssHeight, dpr), auto = autoDensity(cssWidth, cssHeight, dpr), found: number[] = [];
  const first = Math.min(auto, Math.max(1, Math.ceil(dpr * LEAST / STEP - .01) * STEP));
  for (let density = first; density <= auto || fits(deviceWidth / density, deviceHeight / density); density += STEP) found.push(density);
  return found;
}
/** The kit has two design pixels to a logical one, so this many CSS pixels are one logical pixel. */
const scaleOf = (density: number, dpr: number): number => density * 2 / dpr;
export function campSize(cssWidth: number, cssHeight: number, dpr: number, size: InterfaceSize = null): CampSize {
  const [deviceWidth, deviceHeight] = devicePixels(cssWidth, cssHeight, dpr), all = densities(cssWidth, cssHeight, dpr);
  const density = size === null ? autoDensity(cssWidth, cssHeight, dpr) : all[nearestSize(all.map(each => scaleOf(each, dpr)), size)]!;
  return { width: Math.ceil(deviceWidth / density), height: Math.ceil(deviceHeight / density), density };
}
/** What the slider of the camp shows. */
export function campSizeModel(cssWidth: number, cssHeight: number, dpr: number, size: InterfaceSize): InterfaceSizeModel {
  const all = densities(cssWidth, cssHeight, dpr);
  return { auto: size === null, now: scaleOf(campSize(cssWidth, cssHeight, dpr, size).density, dpr), sizes: all.length > 1 ? all.map(each => scaleOf(each, dpr)) : [] };
}

type PagePointer = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerId' | 'button' | 'pointerType' | 'isPrimary' | 'shiftKey'>;
type Kind = 'press' | 'write' | 'slot';
interface Part { readonly id: string; readonly kind: Kind; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly disabled: boolean; readonly press?: CampPress; readonly write?: CampWriting; readonly slot?: CampSlot }
/** How long one screen takes to become the next. */
export const FADE_MS = 420;
const BLINK = 530, TURN = 26, SLOT = { width: 28, height: 31 };
const nothing = (): void => undefined;
function copyOf(canvas: HTMLCanvasElement): CampCanvas {
  const copy = campCanvas(canvas.width, canvas.height);
  copy.context.drawImage(canvas, 0, 0);
  return copy.canvas;
}
/** Slots know every item of the game, so they are a file of their own (slots.ts) and may come later than the camp. */
export type CampSlotMaker = (slot: CampSlot) => UiElement;
const slotKey = (slot: CampSlot): string => `${slot.stack?.itemKind ?? ''}:${slot.stack?.quantity ?? ''}:${slot.placeholder ?? ''}`;

export class CampHost {
  readonly root: UiRoot;
  readonly scene: CampScene;
  frame = 0;
  /** One screen becomes the next instead of jumping: only where the canvas keeps what was drawn before. */
  fade = false;
  /** Its cards lie over the world: there they are part of the game, and as large as the player made that. */
  overWorld = false;
  private wrote = false;
  private size: CampSize = { width: 1280, height: 720, density: 1 };
  private page: readonly [cssWidth: number, cssHeight: number, dpr: number] = [1280, 720, 1];
  private auto = 1;
  private screen: CampScreen | null = null;
  private shown = '';
  private readonly elements = new Map<string, UiElement>();
  private readonly parts = new Map<string, Part>();
  private readonly painters: UiElement[] = [];
  private readonly dummy: CanvasRenderingContext2D;
  private readonly stopDetail: () => void;
  private revision = pixelTextRevision();
  /** What was on the canvas when another screen came: it fades away over the new one. */
  private leaving: { readonly picture: CampCanvas; readonly since: number } | null = null;
  private painted = '';
  constructor(private readonly options: CampHostOptions) {
    this.root = new UiRoot({ scale: 2, label: GAME_NAME, onInvalidate: options.onInvalidate, reducedMotion: options.reducedMotion });
    this.scene = new CampScene(options.pictures, options.art);
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D unavailable');
    this.dummy = context;
    this.stopDetail = onArtDetailReady(() => this.update());
  }
  get design(): CampSize { return this.size; }
  get touch(): boolean { return this.options.touch?.() ?? false; }
  /** Whether a text field has the keyboard. */
  get writing(): boolean { return this.root.focus.current?.kind === 'input'; }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.page = [cssWidth, cssHeight, dpr]; this.auto = autoDensity(cssWidth, cssHeight, dpr); this.size = campSize(cssWidth, cssHeight, dpr, this.chosen);
    this.root.resize(this.size.width, this.size.height, this.size.density); this.update();
  }
  /** The sizes this window has room for. */
  sizes(): InterfaceSizeModel { return campSizeModel(...this.page, this.chosen); }
  private get chosen(): InterfaceSize { return this.overWorld ? readInterfaceSize() : readCampSize(); }
  /** Gives a control the keyboard. */
  focus(id: string): void { const element = this.elements.get(id); if (element) this.root.focus.set(element, 'keyboard'); }
  show(screen: CampScreen): void { this.screen = screen; this.update(); }
  invalidate(): void { this.root.invalidate(); }

  /** Lays the screen again: what was there before keeps its element, and with it the keyboard and a held pointer. */
  update(): void {
    const { screen } = this;
    if (!screen || this.root.disposed) return;
    this.wrote = this.writing;
    const layers = screen.layers.map(draw => {
      const found: Part[] = [];
      draw(new CampUi(this.dummy, this.view(), this.collecting(found), this.options.art));
      return found;
    });
    this.parts.clear();
    const order: UiElement[][] = layers.map((found, layer) => {
      const live = layer === layers.length - 1;
      return found.map(part => {
        if (this.parts.has(part.id)) throw new Error(`Two camp controls are called ${part.id}`);
        this.parts.set(part.id, part);
        return this.element(part, live);
      });
    });
    while (this.painters.length < layers.length) this.painters.push(this.painter(this.painters.length));
    const wanted = layers.flatMap((_, layer) => [this.painters[layer]!, ...order[layer]!]), children = this.root.tree.children;
    for (const [id, element] of this.elements) if (!this.parts.has(id)) { this.elements.delete(id); element.dispose(); }
    this.painters.splice(layers.length).forEach(element => element.dispose());
    if (wanted.length !== children.length || wanted.some((element, n) => element !== children[n])) {
      for (const element of wanted) if (element.parent === null) this.root.tree.append(element);
      this.root.tree.reorderChildren(wanted);
    }
    this.root.arrange();
    if (this.shown !== screen.name) {
      this.shown = screen.name;
      const field = screen.write === undefined ? undefined : this.elements.get(screen.write);
      // a finger opens the letters itself; with a keyboard the field is ready to write in
      this.root.focus.set(field !== undefined && !this.touch ? field : null, 'pointer');
    }
    this.root.invalidate();
  }

  draw(context: CanvasRenderingContext2D, now = performance.now()): void {
    // the kit's own letters (on item slots) follow the same screen pixels
    if (this.revision !== pixelTextRevision()) this.revision = pixelTextRevision();
    setPixelTextDensity(2, this.size.density); this.root.art = this.options.kitArt?.();
    const next = this.screen?.name ?? '';
    if (next !== this.painted) {
      // the camp is the same picture before and after, so only what stands in it is seen to change
      if (this.painted !== '' && this.fade && !this.root.reducedMotion) this.leaving = { picture: copyOf(context.canvas), since: now };
      this.painted = next;
    }
    this.root.draw(context, now, false);
    if (this.leaving === null) return;
    const rest = 1 - (now - this.leaving.since) / FADE_MS, { width, height } = context.canvas;
    if (rest <= 0 || this.leaving.picture.width !== width || this.leaving.picture.height !== height) { this.leaving = null; return; }
    context.save(); context.setTransform(1, 0, 0, 1, 0, 0); context.globalAlpha = rest * rest * (3 - 2 * rest); context.drawImage(this.leaving.picture, 0, 0); context.restore();
    this.root.invalidate();
  }
  /** The next of the camp's pictures. */
  tick(): void { if (this.root.reducedMotion) { if (this.writing) this.root.invalidate(); return; } this.frame += 1; this.root.invalidate(); }
  static readonly interval = 1000 / CAMP_FRAMES_A_SECOND;

  key(event: UiElementKey): boolean {
    const { focus } = this.root, screen = this.screen;
    if (!screen) return false;
    // what the mouse touched last does not hold the keys
    if (!this.writing && focus.inputSource === 'pointer') focus.set(null, 'keyboard');
    if (event.key === 'Escape') return screen.escape?.() ?? false;
    if (this.root.key(event)) return true;
    if (this.writing && ['ArrowLeft', 'ArrowRight'].includes(event.key)) return true;
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return false;
    const arrow = ARROWS[event.key];
    if (arrow) {
      if (focus.current === null && screen.key?.(event.key) === true) return true;
      return this.step(arrow);
    }
    return !this.writing && (screen.key?.(event.key) ?? false);
  }
  pointer(event: Parameters<UiRoot['pointer']>[0]): boolean { return this.root.pointer(event); }
  /** The same for an event of the page. */
  pagePointer(type: 'down' | 'move' | 'up' | 'cancel', event: PagePointer, canvas: Pick<HTMLCanvasElement, 'getBoundingClientRect'>): boolean {
    const box = canvas.getBoundingClientRect(), { width, height } = this.size;
    return this.pointer({ type, pointerId: event.pointerId, button: event.button, pointerType: event.pointerType, isPrimary: event.isPrimary, shiftKey: event.shiftKey,
      point: { x: (event.clientX - box.left) * width / Math.max(1, box.width) / 2, y: (event.clientY - box.top) * height / Math.max(1, box.height) / 2 } });
  }
  /** Where a control lies, in design pixels. */
  rectOf(id: string): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | undefined { return this.parts.get(id); }
  controls(): readonly { readonly id: string; readonly kind: Kind; readonly label: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly disabled: boolean }[] {
    return [...this.parts.values()].map(part => ({ id: part.id, kind: part.kind, x: part.x, y: part.y, w: part.w, h: part.h, label: this.elements.get(part.id)!.label, disabled: this.elements.get(part.id)!.disabled }));
  }
  /** Presses a control as a click would. */
  press(id: string): void { const part = this.parts.get(id), element = this.elements.get(id); if (part?.press && element && !element.disabled) part.press.run?.(); }
  dispose(): void { this.stopDetail(); this.root.dispose(); this.elements.clear(); this.parts.clear(); this.painters.length = 0; this.screen = null; }

  private view(): CampUiView { return { ...this.size, auto: this.auto, touch: this.touch, writing: this.wrote, frame: this.root.reducedMotion ? 2 : this.frame }; }
  private collecting(found: Part[]): CampHands {
    return {
      press: press => {
        found.push({ id: press.id, kind: 'press', x: press.x, y: press.y, w: press.w, h: press.h, disabled: press.disabled ?? false, press });
        return { hovered: false, focused: false, pressed: false, disabled: press.disabled ?? false };
      },
      write: write => { found.push({ id: write.id, kind: 'write', x: write.x, y: write.y, w: write.w, h: write.h, disabled: false, write }); return { focused: false, caret: false }; },
      slot: slot => { found.push({ id: slot.id, kind: 'slot', x: slot.x, y: slot.y, w: SLOT.width * 2, h: SLOT.height * 2, disabled: false, slot }); },
    };
  }
  private painter(layer: number): UiElement {
    const hands: CampHands = {
      press: press => {
        const element = this.elements.get(press.id), { focus, input } = this.root;
        return { hovered: element !== undefined && input.hovered === element, focused: element !== undefined && focus.current === element && focus.inputSource === 'keyboard',
          pressed: element?.props['pressed'] === true, disabled: press.disabled ?? false };
      },
      write: write => { const focused = this.elements.get(write.id) !== undefined && this.root.focus.current === this.elements.get(write.id); return { focused, caret: this.root.reducedMotion || Math.floor(performance.now() / BLINK) % 2 === 0 }; },
      slot: nothing,
    };
    return new UiElement({ id: `camp-layer-${layer}`, kind: 'camp-layer', style: { position: 'absolute', inset: { left: 0, top: 0 }, width: 'grow', height: 'grow' },
      paint: (_, { context }) => {
        context.save(); context.scale(.5, .5);
        try { this.screen?.layers[layer]?.(new CampUi(context, this.view(), hands, this.options.art)); } finally { context.restore(); }
      } });
  }
  private element(part: Part, live: boolean): UiElement {
    // a slot is only looked at, and switched off it would turn grey under what lies over it
    const { id } = part, disabled = part.disabled || !live && part.kind !== 'slot';
    let element = this.elements.get(id);
    const kind = part.kind === 'write' ? 'input' : undefined;
    if (element && part.kind === 'slot' && element.props['camp'] !== this.slotKey(part.slot!) || element && (kind === 'input') !== (element.kind === 'input') || element && part.write && element.props['editor'] !== part.write.editor) {
      element.dispose(); element = undefined;
    }
    if (!element) this.elements.set(id, element = part.write ? this.writable(part) : part.slot ? this.slot(part.slot) : this.pressable(part));
    const label = part.press?.label ?? part.write?.label ?? part.slot?.label ?? '', { style } = element, x = Math.max(0, part.x) / 2, y = Math.max(0, part.y) / 2, w = Math.max(0, part.x / 2 + part.w / 2 - x), h = Math.max(0, part.y / 2 + part.h / 2 - y);
    const sized = (value: unknown): number | undefined => (value as { size?: number } | undefined)?.size, at = [style.inset?.left, style.inset?.top, style.width, style.height].map(sized);
    if (at[0] !== x || at[1] !== y || at[2] !== w || at[3] !== h) element.setStyle({ position: 'absolute', inset: { left: uiFixed(x), top: uiFixed(y) }, width: uiFixed(w), height: uiFixed(h) });
    if (element.disabled !== disabled) element.setDisabled(disabled);
    element.label = label;
    element.focusable = part.kind !== 'slot' && part.press?.pointerOnly !== true;
    return element;
  }
  private pressable({ id, press }: Part): UiElement {
    if (press!.slide) {
      let held = false;
      const now = () => this.parts.get(id), told = (x: number, done: boolean) => { const part = now(); part?.press?.slide?.(Math.max(0, Math.min(1, (x * 2 - part.x - SLIDER_END) / Math.max(1, part.w - SLIDER_END * 2))), done); };
      return new UiElement({ id, kind: 'slider', pointerMode: 'capture', style: { position: 'absolute' },
        onPointer: (event, element) => {
          if (event.type === 'down' && event.button === 0) { held = true; event.capture(); element.setProps({ pressed: true }, false); told(event.point.x, false); return true; }
          if (!held) return false;
          if (event.type === 'move') { told(event.point.x, false); return true; }
          held = false; event.release(); element.setProps({ pressed: false }, false);
          if (event.type === 'up') told(event.point.x, true); else now()?.press?.slide?.(null, true);
          return true;
        },
        onKey: event => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false; now()?.press?.nudge?.(event.key === 'ArrowLeft' ? -1 : 1); return true; } });
    }
    if (press!.drag) {
      let from: number | null = null, moved = false;
      return new UiElement({ id, kind: 'button', pointerMode: 'capture', style: { position: 'absolute' }, onPointer: (event, element) => {
        const x = event.point.x * 2;
        if (event.type === 'down' && event.button === 0) { from = x; moved = false; event.capture(); return true; }
        if (from === null) return false;
        if (event.type === 'move') {
          const steps = Math.trunc((x - from) / TURN);
          if (steps !== 0) { moved = true; from += steps * TURN; this.parts.get(id)?.press?.drag?.(steps); }
          return true;
        }
        from = null; event.release();
        if (event.type === 'up' && !moved && !element.disabled) this.parts.get(id)?.press?.run?.();
        return true;
      } });
    }
    return uiButton({ id, label: '', face: nothing, layout: { position: 'absolute', padding: 0 }, onPress: () => this.parts.get(id)?.press?.run?.() });
  }
  private slotKey(slot: CampSlot): string { return `${this.options.slots?.() !== undefined}:${slotKey(slot)}`; }
  private slot(slot: CampSlot): UiElement {
    const element = this.options.slots?.()?.(slot) ?? new UiElement({ id: slot.id, kind: 'slot', style: { position: 'absolute' } });
    return element.setProps({ camp: this.slotKey(slot) }, false);
  }
  private writable({ id, write }: Part): UiElement {
    const editor = write!.editor;
    let dragging = false;
    const now = () => this.parts.get(id)?.write;
    const changed = (element: UiElement) => {
      const { value } = editor.snapshot();
      if (element.props['value'] !== value) { element.setProps({ value }, false); now()?.onChange?.(value); if (this.options.onWrite) this.options.onWrite(); else this.update(); }
      element.invalidateRoot?.(false);
    };
    const offsetAt = (element: UiElement, x: number): number => {
      const { shift } = fieldText(editor, element.rect.width * 2), { value } = editor.snapshot(), pens = textPens(value), at = (x - element.rect.x) * 2 - 14 + shift;
      let offset = 0, index = 0;
      for (const char of value) { if (at < (pens[index]! + pens[index + 1]!) / 2) break; offset += char.length; index += 1; }
      return offset;
    };
    return new UiElement({ id, kind: 'input', focusable: true, pointerMode: 'capture', style: { position: 'absolute' }, props: { editor, editable: true, inputMode: 'text', value: editor.snapshot().value },
      onFocus(focused, element) { if (focused) editor.focus(); else editor.blur(); element.invalidateRoot?.(false); },
      onPointer(event, element) {
        if (event.type === 'down' && event.button === 0) { dragging = true; event.capture(); const at = offsetAt(element, event.point.x); editor.setSelection(event.shiftKey ? editor.snapshot().anchor : at, at); }
        else if (event.type === 'move' && dragging) editor.setSelection(editor.snapshot().anchor, offsetAt(element, event.point.x));
        else if (dragging) { dragging = false; event.release(); } else return false;
        changed(element); return true;
      },
      onKey: (event, element) => {
        if (['Tab', 'Escape', 'ArrowUp', 'ArrowDown'].includes(event.key)) return false;
        if (event.key === 'Enter') { now()?.onSubmit?.(); return true; }
        if ((event.ctrlKey || event.metaKey) && ['c', 'x', 'v'].includes(event.key.toLowerCase())) return false;
        const handled = editor.handleKeyDown(event); changed(element);
        return handled || ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Backspace', 'Delete'].includes(event.key);
      },
      onText(text, element) { const handled = editor.handleBeforeInput({ inputType: 'insertText', data: text }); changed(element); return handled; },
      onBeforeInput(event, element) { const handled = editor.handleBeforeInput(event); changed(element); return handled || /^(?:insert|delete)/u.test(event.inputType); },
      onComposition(type, data, element) {
        const handled = type === 'start' ? editor.handleCompositionStart({ data }) : type === 'update' ? editor.handleCompositionUpdate({ data }) : editor.handleCompositionEnd({ data });
        changed(element); return handled;
      },
      onClipboard(type, data, element) {
        const state = editor.snapshot(), selected = state.value.slice(state.caretStart, state.caretEnd);
        if (type === 'paste') editor.handlePaste(data);
        if (type === 'cut') editor.handleBeforeInput({ inputType: 'deleteByCut' });
        changed(element); return type === 'paste' ? '' : selected;
      },
    });
  }
  /** To the nearest control in that direction. */
  private step([dx, dy]: readonly [number, number]): boolean {
    const { focus } = this.root, current = focus.current ? this.parts.get(focus.current.id) : undefined;
    const open = [...this.parts.values()].filter(part => { const element = this.elements.get(part.id); return element?.focusable === true && !element.disabled; });
    if (!current) { const first = open.find(part => part.id === this.screen?.first) ?? open[0]; return first !== undefined && focus.set(this.elements.get(first.id)!, 'keyboard'); }
    const cx = current.x + current.w / 2, cy = current.y + current.h / 2;
    let best: Part | null = null, least = Infinity;
    for (const part of open) {
      if (part.id === current.id) continue;
      // between the near edges along the way, and between the middles across it
      const px = part.x + part.w / 2, py = part.y + part.h / 2, along = dx !== 0 ? (px - cx) * dx : (py - cy) * dy;
      if (along <= 1) continue;
      const beside = dx !== 0 ? Math.max(0, Math.max(part.y - current.y - current.h, current.y - part.y - part.h) + 1) : Math.max(0, Math.max(part.x - current.x - current.w, current.x - part.x - part.w) + 1);
      const across = dx !== 0 ? Math.abs(py - cy) : Math.abs(px - cx), cost = along + beside * 3 + across * .4;
      if (cost < least) { least = cost; best = part; }
    }
    return best !== null && focus.set(this.elements.get(best.id)!, 'keyboard');
  }
}
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Gives a camp host a canvas of the page: its size, pointers, keys, letters and clock. Answers how to take it back. */
export function bindCampCanvas(host: CampHost, canvas: HTMLCanvasElement, { onKey, onPress }: { readonly onKey?: () => void; readonly onPress?: () => void } = {}): { readonly request: () => void; readonly stop: () => void } {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D unavailable');
  const abort = new AbortController(), { signal } = abort, touchAction = canvas.style.touchAction;
  let waiting: number | null = null, stopped = false;
  const request = (): void => {
    if (waiting !== null || stopped || document.hidden) return;
    waiting = requestAnimationFrame(now => { waiting = null; context.setTransform(1, 0, 0, 1, 0, 0); host.draw(context, now); if (!held) bridge.sync(); });
  };
  const bridge = new UiTextBridge(canvas, () => host.root.focus.current, event => { onKey?.(); return host.key(event); }, element => {
    const box = canvas.getBoundingClientRect(), sx = box.width / Math.max(1, host.design.width) * 2, sy = box.height / Math.max(1, host.design.height) * 2;
    return { x: box.left + element.rect.x * sx, y: box.top + element.rect.y * sy, width: element.rect.width * sx, height: element.rect.height * sy };
  }, request);
  bridge.input.setAttribute('autocomplete', 'off');
  let held = false;
  const resize = (): void => {
    const view = window.visualViewport, dpr = window.devicePixelRatio || 1, box = canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(1, box?.width || window.innerWidth), height = Math.max(1, Math.min(box?.height || window.innerHeight, view?.height ?? Infinity));
    host.resize(width, height, dpr);
    const { density } = host.design, w = Math.round(host.design.width * density), h = Math.round(host.design.height * density);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    Object.assign(canvas.style, { width: `${w / dpr}px`, height: `${h / dpr}px` });
    request();
  };
  const pointer = (type: 'down' | 'move' | 'up' | 'cancel') => (event: PointerEvent): void => {
    if (type === 'down') { onPress?.(); held = true; canvas.focus({ preventScroll: true }); canvas.setPointerCapture?.(event.pointerId); }
    const handled = host.pagePointer(type, event, canvas);
    if (type === 'up' || type === 'cancel') { held = false; if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId); bridge.sync(); }
    canvas.style.cursor = host.root.input.hovered?.hooks.onPointer ? 'pointer' : 'default';
    if (handled) event.preventDefault();
  };
  canvas.tabIndex = 0; canvas.setAttribute('role', 'application'); canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', pointer('down'), { signal }); canvas.addEventListener('pointermove', pointer('move'), { signal });
  canvas.addEventListener('pointerup', pointer('up'), { signal }); canvas.addEventListener('pointercancel', pointer('cancel'), { signal });
  canvas.addEventListener('pointerleave', () => host.root.input.clearHover(), { signal });
  window.addEventListener('keydown', event => { if (event.target === bridge.input) return; onKey?.(); if (host.key(event)) { event.preventDefault(); bridge.sync(); } }, { signal });
  window.addEventListener('blur', () => { held = false; host.root.input.cancelPointers(); }, { signal });
  const stopSize = onCampSize(resize);
  window.addEventListener('resize', resize, { signal }); window.visualViewport?.addEventListener('resize', resize, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (waiting !== null) cancelAnimationFrame(waiting); waiting = null; } else resize(); }, { signal });
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const still = (): void => { host.root.reducedMotion = motion?.matches ?? false; host.update(); };
  motion?.addEventListener('change', still, { signal }); still();
  const clock = setInterval(() => { if (!document.hidden) host.tick(); }, CampHost.interval);
  resize();
  return { request, stop: () => {
    if (stopped) return;
    stopped = true; abort.abort(); stopSize(); clearInterval(clock); bridge.dispose();
    if (waiting !== null) cancelAnimationFrame(waiting);
    canvas.style.touchAction = touchAction; canvas.style.cursor = '';
  } };
}
