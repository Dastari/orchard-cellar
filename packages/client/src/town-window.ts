import { onInterfaceSize } from '@orchard/ui/interface-size';
import { loadUiKitArt, type UiKitArt } from '@orchard/ui/game';
import { windowUiScale } from './interface-scale.js';

/** A window of the kit that stands alone over the game. */
interface KitWindow<Model> {
  readonly root: { art?: UiKitArt; readonly disposed: boolean; bindCanvas(canvas: HTMLCanvasElement): () => void; invalidate(structure?: boolean): void };
  update(model: Model): void; resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void; dispose(): void;
}
/** Holds such a window on a canvas of its own. `keys` gets what is pressed and let go of before the window does. */
export class KitWindowHost<Model extends { readonly title: string }, Act, Window extends KitWindow<Model>> {
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private window: Window | null = null;
  private release: (() => void) | null = null;
  constructor(host: HTMLElement, private readonly make: (model: Model, act: Act, art: UiKitArt | undefined, close: () => void) => Window, private readonly closed: () => void, keys?: (window: Window, event: KeyboardEvent) => boolean) {
    this.overlay.className = 'machine-overlay'; this.overlay.setAttribute('role', 'dialog'); this.overlay.setAttribute('aria-modal', 'true'); this.overlay.hidden = true;
    this.canvas.className = 'enterprise-canvas'; this.overlay.append(this.canvas); host.append(this.overlay);
    if (keys !== undefined) for (const type of ['keydown', 'keyup'] as const) this.overlay.addEventListener(type, event => { if (this.window !== null && keys(this.window, event)) { event.preventDefault(); event.stopPropagation(); } }, true);
    this.overlay.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); this.close(); } });
  }
  get isOpen(): boolean { return this.window !== null; }
  open(model: Model, act: Act): void {
    this.close();
    const window = this.window = this.make(model, act, this.art, () => this.close());
    this.overlay.setAttribute('aria-label', model.title); this.overlay.hidden = false;
    const unbind = window.root.bindCanvas(this.canvas), fit = (): void => {
      const width = Math.max(320, globalThis.innerWidth), height = Math.max(240, globalThis.innerHeight);
      window.resize(width, height, globalThis.devicePixelRatio || 1, windowUiScale(width, height), matchMedia('(pointer: coarse)').matches);
    };
    globalThis.addEventListener('resize', fit);
    const stop = onInterfaceSize(fit); this.release = () => { globalThis.removeEventListener('resize', fit); stop(); unbind(); };
    fit(); this.canvas.focus({ preventScroll: true });
    if (this.art === undefined) void loadUiKitArt({ families: ['frame', 'button', 'icon', 'meter', 'feedback', 'slot', 'cursor', 'kit'], icons: [] }).then(art => {
      this.art = art; if (this.window !== null && !this.window.root.disposed) { this.window.root.art = art; this.window.root.invalidate(true); }
    }).catch(() => this.close());
  }
  refresh(model: Model): void { this.window?.update(model); }
  close(): void { if (this.window === null) return; this.release?.(); this.release = null; this.window.dispose(); this.window = null; this.overlay.hidden = true; this.closed(); }
}
/** Space, E or Enter hold the pin while the lock itself has the focus. On a button they press the button. */
export function lockKeys(window: { press(): void; release(): void; readonly root: { readonly focus: { readonly current: { readonly id: string } | null } } }, event: Pick<KeyboardEvent, 'type' | 'code' | 'repeat'>): boolean {
  if (event.code !== 'Space' && event.code !== 'KeyE' && event.code !== 'Enter') return false;
  if (event.type === 'keyup') { window.release(); return window.root.focus.current?.id === 'lock.field'; }
  if (window.root.focus.current !== null && window.root.focus.current.id !== 'lock.field') return false;
  if (!event.repeat) window.press();
  return true;
}
