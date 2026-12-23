import type { PwaUpdateStatus } from '../pwa-update.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiUpdateReady } from '../kit/components/update-ready.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { uiFixed } from '../kit/layout/box.js';

interface Viewport { readonly width: number; readonly height: number }
/** Blocking dialogs centre at their fitted size over a light veil. */
const CENTRED_MODAL = { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow', zLayer: 'modal' } as const;
function dimBackdrop(element: UiElement, { context }: { readonly context: CanvasRenderingContext2D }): void {
  const r = element.rect; context.save(); context.globalAlpha = .35; context.fillStyle = '#150b12';
  context.fillRect(r.x, r.y, r.width, r.height); context.restore();
}
/** The fitted window never exceeds the viewport; its body scrolls inside the chrome instead. */
function capToViewport(view: UiElement, viewport: Viewport): void {
  view.setStyle({ maxWidth: uiFixed(Math.max(0, viewport.width - 8)), maxHeight: uiFixed(Math.max(0, viewport.height - 8)) });
}
export interface UpdateReadyModel extends Viewport { readonly status: PwaUpdateStatus }
export interface UpdateReadyCommands { readonly refresh: () => void; readonly later?: () => void }
/** Availability is an uninterrupted status interval, not a render-frame event. */
export class UpdateReadyUi {
  readonly root: UiRoot;
  private status: PwaUpdateStatus = 'unsupported';
  private dismissed = false;
  private refreshing = false;
  private view: ReturnType<typeof uiUpdateReady> | null = null;
  constructor(art: UiKitArt, private readonly commands: UpdateReadyCommands) {
    this.root = new UiRoot({ art, scale: 1, label: 'Client update' });
  }
  get active(): boolean { return this.status === 'available' && !this.dismissed; }
  /** Synchronous: service-worker events can make the decision usable while RAF is paused. */
  update(model: UpdateReadyModel): void {
    if (model.status !== this.status) {
      this.root.input.cancelPointers(); this.root.focus.set(null);
      this.dismissed = false; this.refreshing = false;
      for (const child of [...this.root.tree.children]) child.dispose();
      this.view = null;
    }
    this.status = model.status; this.root.resize(model.width, model.height);
    if (!this.active) return;
    if (!this.view) {
      this.view = uiUpdateReady({ onRefresh: () => this.refresh(), onLater: () => this.later() });
      this.root.mount(new UiElement({ id: 'game.update-ready.host', style: CENTRED_MODAL,
        props: { singlePointer: true, touchScroll: true }, children: [this.view], paint: dimBackdrop,
        onKeyCapture: event => event.repeat && ['Enter', ' ', 'Escape'].includes(event.key) ? true : false,
      }));
      capToViewport(this.view, model); this.root.arrange();
      this.root.entries().find(({ element }) => element.id === 'update-ready.refresh')?.element.requestFocus();
    }
    capToViewport(this.view, model); this.root.arrange();
  }
  private refresh(): void {
    if (!this.active || this.refreshing) return;
    this.refreshing = true; this.root.input.cancelPointers(); this.commands.refresh();
  }
  private later(): void {
    if (!this.active) return;
    this.dismissed = true; this.root.input.cancelPointers(); this.commands.later?.();
  }
  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  dispose(): void { this.root.dispose(); this.view = null; this.status = 'unsupported'; }
}
