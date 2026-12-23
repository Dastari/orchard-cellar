import type { UiKitArt } from './kit/components/art.js';
import { uiFarmDeed, UI_FARM_DEED_WIDTH, type UiFarmDeedModel } from './kit/components/farm-deed.js';
import { uiFixed } from './kit/layout/box.js';
import { measureUiElement } from './kit/layout/measure.js';
import { UiRoot } from './kit/runtime/root.js';

export type { UiFarmDeedModel as FarmDeedCardModel, UiFarmDeedPicture as FarmDeedCardPicture } from './kit/components/farm-deed.js';
export interface FarmDeedCardPlace { readonly width: number; readonly height: number; /** Free room on the left side, between the vitals and the hotbar. */ readonly top: number; readonly bottom: number }

/** The card of the deed at the left edge of the screen. It only shows; every click goes to the world behind it. */
export class FarmDeedCard {
  readonly #root: UiRoot;
  readonly #card = uiFarmDeed({ title: '', lines: [], refused: false, picture: null, layout: { position: 'absolute' } });
  #model: UiFarmDeedModel | null = null;
  constructor(art: UiKitArt) { this.#root = new UiRoot({ art, scale: 1, label: 'Farm deed' }); this.#root.mount(this.#card); }

  update(model: UiFarmDeedModel | null, { width, height, top, bottom }: FarmDeedCardPlace): void {
    this.#model = model;
    if (model === null) return;
    this.#card.updateFarmDeed(model);
    this.#root.resize(width, height, 1);
    const tall = measureUiElement(this.#card, { width: UI_FARM_DEED_WIDTH, height }).preferred.height, room = Math.max(0, height - top - bottom - tall);
    this.#card.setStyle({ inset: { left: uiFixed(4), top: uiFixed(Math.max(4, Math.min(height - tall - 4, top + Math.floor(room / 2)))) } });
  }
  draw(context: CanvasRenderingContext2D, now = performance.now()): void { if (this.#model !== null) this.#root.drawInContext(context, now); }
  dispose(): void { this.#root.dispose(); }
}
