import { onInterfaceSize } from '@orchard/ui/interface-size';
import { GameLodestoneWindow, loadUiKitArt, type GameLodestoneModel, type UiKitArt } from '@orchard/ui/game';
import { windowUiScale } from './interface-scale.js';

const KIT_FAMILIES = ['frame', 'button', 'icon', 'meter', 'feedback', 'slot', 'cursor', 'kit'] as const;

/** Holds the window with the ways from a lodestone over the game, on a canvas of its own. */
export class LodestoneWindowHost {
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private window: GameLodestoneWindow | null = null;
  private release: (() => void) | null = null;
  /** The stone whose window is open. */ stone = '';
  constructor(host: HTMLElement, private readonly pictures: () => CanvasImageSource | undefined, private readonly closed: () => void) {
    this.overlay.className = 'machine-overlay'; this.overlay.setAttribute('role', 'dialog'); this.overlay.setAttribute('aria-modal', 'true'); this.overlay.hidden = true;
    this.canvas.className = 'enterprise-canvas'; this.overlay.append(this.canvas); host.append(this.overlay);
    this.overlay.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); this.close(); } });
  }
  get isOpen(): boolean { return this.window !== null; }
  open(stone: string, model: GameLodestoneModel, onTravel: (to: string) => void, onTend?: (cell: string, wipe: boolean) => void): void {
    this.close(); this.stone = stone;
    const window = this.window = new GameLodestoneWindow({ model, ...(this.art === undefined ? {} : { art: this.art }), pictures: this.pictures()!, onTravel, ...(onTend === undefined ? {} : { onTend }), onClose: () => this.close() });
    this.overlay.setAttribute('aria-label', model.title); this.overlay.hidden = false;
    const unbind = window.root.bindCanvas(this.canvas), fit = (): void => {
      const width = Math.max(320, globalThis.innerWidth), height = Math.max(240, globalThis.innerHeight);
      window.resize(width, height, globalThis.devicePixelRatio || 1, windowUiScale(width, height), matchMedia('(pointer: coarse)').matches);
    };
    globalThis.addEventListener('resize', fit);
    const stop = onInterfaceSize(fit); this.release = () => { globalThis.removeEventListener('resize', fit); stop(); unbind(); };
    fit(); this.canvas.focus({ preventScroll: true });
    if (this.art === undefined) void loadUiKitArt({ families: [...KIT_FAMILIES], icons: [] }).then(art => {
      this.art = art; if (this.window !== null && !this.window.root.disposed) { this.window.root.art = art; this.window.root.invalidate(true); }
    }).catch(() => this.close());
  }
  refresh(model: GameLodestoneModel): void { if (this.window === null) return; this.window.pictures = this.pictures(); this.window.update(model); }
  close(): void { if (this.window === null) return; this.release?.(); this.release = null; this.window.dispose(); this.window = null; this.overlay.hidden = true; this.closed(); }
}
