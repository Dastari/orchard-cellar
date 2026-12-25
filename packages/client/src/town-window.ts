import { onInterfaceSize } from '@orchard/ui/interface-size';
import type { LoadedAsset } from '@orchard/ui';
import { GameTownWindow, loadUiKitArt, type GameTownModel, type UiKitArt } from '@orchard/ui/game';
import { windowUiScale } from './interface-scale.js';

/** Holds the window of the town over the game, on a canvas of its own. */
export class TownWindowHost {
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private window: GameTownWindow | null = null;
  private release: (() => void) | null = null;
  constructor(host: HTMLElement, private readonly picture: (item: string) => LoadedAsset | undefined, private readonly closed: () => void) {
    this.overlay.className = 'machine-overlay'; this.overlay.setAttribute('role', 'dialog'); this.overlay.setAttribute('aria-modal', 'true'); this.overlay.hidden = true;
    this.canvas.className = 'enterprise-canvas'; this.overlay.append(this.canvas); host.append(this.overlay);
    this.overlay.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); this.close(); } });
  }
  get isOpen(): boolean { return this.window !== null; }
  open(model: GameTownModel, onAction: (row: string, action: string) => void): void {
    this.close();
    const window = this.window = new GameTownWindow({ model, ...(this.art === undefined ? {} : { art: this.art }), picture: this.picture, onAction, onClose: () => this.close() });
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
  refresh(model: GameTownModel): void { this.window?.update(model); }
  close(): void { if (this.window === null) return; this.release?.(); this.release = null; this.window.dispose(); this.window = null; this.overlay.hidden = true; this.closed(); }
}
