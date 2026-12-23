import { uiButton } from '../components/button.js';
import { uiFixed } from '../layout/box.js';
import { UiElement, type UiElementKey } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import type { DelvePictures } from './pictures.js';
import { DelveUi, type DelveFigures, type DelveForm, type DelveLook, type DelvePress, type DelveScreen } from './ui.js';

const nothing = (): void => undefined;
const REST: DelveLook = { hovered: false, focused: false, pressed: false };
/** The window of the game in its own units and in design pixels. */
export interface DelveWindow {
  readonly uiWidth: number; readonly uiHeight: number; readonly width: number; readonly height: number; readonly form: DelveForm;
}
export interface DelveHostOptions { readonly pictures: DelvePictures; readonly figures: DelveFigures; readonly touch: () => boolean; readonly still: () => boolean;
  /** Lies over the game and never takes the keyboard. */
  readonly passive?: boolean }

/** Draws one of the Delve's screens into the game's interface. The controls are elements without a face in a root the
 * game knows, so pointers, keys and what a screen reader says work as in every other window; the screen paints them. */
export class DelveHost {
  private screen: DelveScreen | null = null;
  private shown = '';
  private window: DelveWindow = { uiWidth: 1, uiHeight: 1, width: 1, height: 1, form: 'desk' };
  private readonly elements = new Map<string, UiElement>();
  private parts = new Map<string, DelvePress>();
  private readonly frame: UiElement;
  constructor(readonly root: UiRoot, private readonly options: DelveHostOptions) {
    this.frame = root.mount(new UiElement({ id: 'delve-screen', kind: 'delve-screen', focusable: options.passive !== true,
      style: { position: 'absolute', inset: { left: 0, top: 0 }, width: 'grow', height: 'grow' }, ...(options.passive !== true && { onKeyCapture: event => this.key(event) }) }));
  }
  get active(): boolean { return this.screen !== null; }
  get name(): string | null { return this.screen?.name ?? null; }
  resize(window: DelveWindow): void { this.window = window; this.root.resize(window.uiWidth, window.uiHeight, 1); }
  show(screen: DelveScreen | null): void {
    this.screen = screen;
    if (screen === null) { this.shown = ''; this.root.input.cancelPointers(); this.root.focus.set(null); this.take(new Map()); }
  }
  draw(context: CanvasRenderingContext2D, now: number): void {
    const { screen, window } = this;
    if (screen === null) return;
    const parts = new Map<string, DelvePress>(), scale = window.uiWidth / window.width, { focus, input } = this.root;
    const look = (press: DelvePress): DelveLook => {
      if (parts.has(press.id)) throw new Error(`Two Delve controls are called ${press.id}`);
      parts.set(press.id, press);
      const element = this.elements.get(press.id);
      return element === undefined || press.disabled === true ? REST : { hovered: input.hovered === element, focused: focus.current === element && focus.inputSource === 'keyboard', pressed: element.props['pressed'] === true };
    };
    context.save(); context.scale(scale, scale);
    try { screen.draw(new DelveUi(context, { ...window, touch: this.options.touch(), still: this.options.still(), now }, this.options.pictures, this.options.figures, look)); } finally { context.restore(); }
    this.take(parts);
    if (this.shown !== screen.name) { this.shown = screen.name; if (this.options.passive !== true) focus.set(this.frame, 'pointer'); }
  }
  /** Where a control lies, in design pixels. */
  controls(): readonly DelvePress[] { return [...this.parts.values()]; }
  press(id: string): boolean { const part = this.parts.get(id); if (part === undefined || part.disabled === true) return false; part.run(); return true; }

  private take(parts: Map<string, DelvePress>): void {
    this.parts = parts;
    const scale = this.window.uiWidth / this.window.width;
    for (const [id, element] of this.elements) if (!parts.has(id)) { if (this.root.focus.current === element) this.root.focus.set(this.options.passive === true ? null : this.frame, 'pointer'); this.elements.delete(id); element.dispose(); }
    for (const part of parts.values()) {
      let element = this.elements.get(part.id);
      if (element === undefined) {
        const { id } = part;
        this.elements.set(id, element = uiButton({ id: `delve.${id}`, label: '', face: nothing, layout: { position: 'absolute', padding: 0 }, onPress: () => this.parts.get(id)?.run() }));
        if (this.options.passive === true) element.focusable = false;
        this.frame.append(element);
      }
      const rect = [part.x, part.y, part.w, part.h].map(value => Math.max(0, value) * scale), key = rect.join();
      if (element.props['delveAt'] !== key) {
        element.setProps({ delveAt: key }, false);
        element.setStyle({ position: 'absolute', inset: { left: uiFixed(rect[0]!), top: uiFixed(rect[1]!) }, width: uiFixed(rect[2]!), height: uiFixed(rect[3]!) });
      }
      if (element.disabled !== (part.disabled ?? false)) {
        if (part.disabled === true && this.root.focus.current === element) this.root.focus.set(this.options.passive === true ? null : this.frame, 'pointer');
        element.setDisabled(part.disabled ?? false);
      }
      element.label = part.label;
    }
    this.root.arrange();
  }
  /** Before the controls: what the screen itself knows, then the arrow keys. */
  private key(event: UiElementKey): boolean {
    const { screen, root } = this;
    if (screen === null || event.ctrlKey === true || event.metaKey === true || event.altKey === true) return false;
    if (event.key === 'Escape') { if (event.repeat !== true) screen.escape?.(); return true; }
    if (screen.key?.(event) === true) return true;
    const turn = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0, current = [...this.elements].find(([, element]) => element === root.focus.current)?.[0];
    if (turn !== 0) {
      const lines = (part: DelvePress): number => this.window.form === 'upright' ? Math.round(part.y / 40) : 0;
      const open = [...this.parts.values()].filter(part => part.disabled !== true).sort((a, b) => lines(a) - lines(b) || a.x - b.x), at = open.findIndex(part => part.id === current);
      const next = at < 0 ? open.find(part => part.id === screen.first) ?? open.at(turn > 0 ? 0 : -1) : open[(at + turn + open.length) % open.length];
      if (next !== undefined) root.focus.set(this.elements.get(next.id)!, 'keyboard');
      return true;
    }
    if (event.key === 'Enter' && current === undefined) { if (event.repeat !== true && screen.first !== undefined) this.press(screen.first); return true; }
    return false;
  }
  dispose(): void { this.screen = null; this.elements.clear(); this.parts.clear(); }
}
