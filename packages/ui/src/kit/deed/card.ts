import { drawArt } from '../../art-density.js';
import { campCanvas, type CampCanvas } from '../camp/brush.js';
import type { UiKitArt } from '../components/art.js';
import { uiButton } from '../components/button.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import type { UiRoot } from '../runtime/root.js';
import { selectAtlasFrame } from '../../sprite.js';
import { placeDeed, type DeedPlace, type DeedRoom } from './place.js';
import { DEED_COIN, DEED_STEPS, paintDeed, type DeedModel } from './sheet.js';

/** How long each of the three pictures stays while a deed is signed and sealed. */
export const DEED_STEP_MS = 180;
const nothing = (): void => undefined;

export interface DeedView extends Omit<DeedRoom, 'mode'> {
  /** CSS pixels to a logical pixel of the root. */
  readonly scale: number;
  /** The whole sheet in the middle: one reads a deed, or unrolled the slip. */
  readonly reading: boolean;
}
export interface DeedCardOptions {
  readonly art: UiKitArt;
  /** Shared with the game, which passes it the pointer and the keys. */
  readonly root: UiRoot;
  readonly onUnroll: () => void;
  readonly onClose: () => void;
}

/** The deed on the screen: a sheet at the left edge or a slip while one looks for a place, and the whole sheet in the middle to read it. */
export class DeedCard {
  private model: DeedModel | null = null;
  private view: DeedView | null = null;
  private place: DeedPlace | null = null;
  private grantedAt: number | null = null;
  private painted: { readonly key: string; readonly model: DeedModel; readonly canvas: CampCanvas; readonly coin: { readonly x: number; readonly y: number } } | null = null;
  private readonly sheet: UiElement; private readonly unroll: UiElement; private readonly close: UiElement;
  constructor(private readonly options: DeedCardOptions) {
    const over = { position: 'absolute', visible: false } as const;
    this.close = uiButton({ id: 'deed-close', label: '', ariaLabel: 'Put the deed away', layout: { ...over, inset: { left: 0, top: 0 }, width: 'grow', height: 'grow', padding: 0 }, onPress: options.onClose,
      face: (element, { context }) => { context.fillStyle = 'rgba(10, 8, 14, 0.45)'; context.fillRect(element.rect.x, element.rect.y, element.rect.width, element.rect.height); } });
    this.sheet = new UiElement({ id: 'deed-sheet', kind: 'farm-deed', label: '', style: over, paint: (element, { context, now }) => { this.paint(context, element.rect, now); } });
    this.unroll = uiButton({ id: 'deed-unroll', label: '', ariaLabel: 'Open the deed', layout: { ...over, padding: 0 }, onPress: options.onUnroll, face: nothing });
    for (const element of [this.close, this.sheet, this.unroll]) options.root.mount(element);
  }
  get shown(): boolean { return this.model !== null; }
  /** Where the sheet lies, in CSS pixels. */
  get placed(): DeedPlace | null { return this.model === null ? null : this.place; }

  /** The name is written and the seal pressed on, from now. */
  grant(now: number): void { this.grantedAt = this.options.root.reducedMotion ? null : now; this.options.root.invalidate(); }
  update(model: DeedModel | null, view: DeedView): void {
    const { root } = this.options;
    if (model !== this.model) { this.model = model; if (model?.state !== 'sealed') this.grantedAt = null; root.invalidate(); }
    this.view = view;
    const place = this.place = model === null ? null : placeDeed({ ...view, mode: view.reading ? 'read' : 'look' }), shown = place !== null;
    root.resize(view.width / view.scale, view.height / view.scale, 1);
    if (place !== null) {
      const { x, y, width, height } = place.box, at = { inset: { left: uiFixed(x / view.scale), top: uiFixed(y / view.scale) }, width: uiFixed(width / view.scale), height: uiFixed(height / view.scale) };
      if (this.sheet.style.inset?.left === undefined || JSON.stringify([this.sheet.style.inset, this.sheet.style.width, this.sheet.style.height]) !== JSON.stringify([at.inset, at.width, at.height])) for (const element of [this.sheet, this.unroll]) element.setStyle(at);
      this.sheet.label = `Deed of Land. ${model!.place}. ${model!.lines.join(' ')} Price ${model!.price} gold. ${model!.state === 'sealed' ? `Granted to ${model!.owner}.` : model!.state === 'refused' ? 'Refused.' : ''}`.trim();
    }
    const visible = (element: UiElement, on: boolean): void => { if ((element.style.visible !== false) !== on) element.setStyle({ visible: on }); };
    visible(this.sheet, shown); visible(this.unroll, shown && !view.reading); visible(this.close, shown && view.reading);
  }
  draw(context: CanvasRenderingContext2D, now = performance.now()): void { if (this.model !== null) this.options.root.drawInContext(context, now); }
  dispose(): void { this.model = null; this.painted = null; for (const element of [this.sheet, this.unroll, this.close]) element.dispose(); }

  private step(now: number): number { return this.grantedAt === null ? DEED_STEPS - 1 : Math.max(0, Math.min(DEED_STEPS - 1, Math.floor((now - this.grantedAt) / DEED_STEP_MS))); }
  private paint(context: CanvasRenderingContext2D, rect: UiElement['rect'], now: number): void {
    const { model, place, view } = this;
    if (model === null || place === null || view === null) return;
    const step = this.step(now), key = `${place.shape}/${place.width}/${step}`;
    if (step < DEED_STEPS - 1) this.options.root.invalidate();
    if (this.painted?.key !== key || this.painted.model !== model) {
      const { pixels, coin } = paintDeed(model, place.shape, { width: place.width, step }), made = campCanvas(pixels.width, pixels.height), data = made.context.createImageData(pixels.width, pixels.height);
      data.data.set(pixels.data); made.context.putImageData(data, 0, 0);
      this.painted = { key, model, canvas: made.canvas, coin };
    }
    // One pixel of the sheet takes whole pixels of the screen, wherever the interface puts it.
    const { a, b, c, d, e, f } = context.getTransform(), size = place.density / (view.scale * view.dpr);
    context.save();
    if (b === 0 && c === 0) context.setTransform(a * size, 0, 0, d * size, Math.round(e + rect.x * a), Math.round(f + rect.y * d));
    else { context.translate(rect.x, rect.y); context.scale(size, size); }
    context.imageSmoothingEnabled = false;
    const { canvas, coin } = this.painted;
    context.drawImage(canvas, 0, 0);
    const gold = this.options.art.skin.icon['coin.gold'], frame = gold === undefined ? null : selectAtlasFrame(gold.asset.metadata, gold.entry.group, gold.entry.index);
    if (frame !== null) drawArt(context, gold!.asset.image, frame.x, frame.y, frame.width, frame.height, coin.x, coin.y, DEED_COIN, DEED_COIN);
    context.restore();
  }
}
