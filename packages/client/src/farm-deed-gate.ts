import type { DeedCard, DeedModel, DeedView } from '@orchard/ui/deed';
import { UiRoot, type GameUiHost, type UiKitArt } from '@orchard/ui/game';

type DeedKit = typeof import('@orchard/ui/deed');
type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export interface FarmDeedGateOptions {
  readonly art: UiKitArt;
  /** Nothing of the deed shows while this is false. */
  readonly open: () => boolean;
  readonly still: () => boolean;
  readonly load?: () => Promise<DeedKit>;
}
export interface FarmDeedWindow {
  /** In units of the interface. */
  readonly width: number; readonly height: number;
  /** What the sheet leaves in sight, and small things it may cover in a low window. */
  readonly keep: readonly Rect[]; readonly cover: readonly Rect[];
  /** CSS pixels to such a unit, and screen pixels to a CSS pixel. */
  readonly scale: number; readonly dpr: number;
  readonly touch: boolean;
}

const AGAIN_MS = 4_000;
/** A deed that was just granted stays so long, if nobody puts it away before. */
export const FARM_DEED_GRANTED_MS = 3_200;

/** Draws passive chat behind the open left-edge deed so fading chat and world
 * messages never cover its text, while an actively opened chat box stays readable (BUG-209). */
export function drawChatAndDeed(
  context: CanvasRenderingContext2D,
  spyglassOpen: boolean,
  chatOpen: boolean,
  drawChat: (context: CanvasRenderingContext2D) => void,
  drawDeed: (context: CanvasRenderingContext2D, reading: boolean) => void,
): void {
  if (!spyglassOpen && !chatOpen) drawChat(context);
  if (!spyglassOpen) drawDeed(context, false);
  if (chatOpen) drawChat(context);
}

/** Holds the place of the deed in the game and fetches the sheet when a deed is first held, so the start of the game does not carry it. */
export class FarmDeedGate {
  readonly root: UiRoot;
  #card: DeedCard | null = null;
  #loading = false; #retryAt = 0; #disposed = false;
  #held: DeedModel | null = null;
  /** A sheet that is read by itself: an old deed, or the one just granted. */
  #sheet: { readonly model: DeedModel; readonly until: number } | null = null;
  #unrolled = false;
  #granted: DeedModel | null = null;
  constructor(private readonly options: FarmDeedGateOptions) { this.root = new UiRoot({ art: options.art, scale: 1, label: 'Farm deed' }); }

  /** The whole sheet lies over the world, and everything behind it waits. */
  get reading(): boolean { return this.options.open() && this.#card?.shown === true && (this.#unrolled || (this.#sheet !== null && this.#sheet.until === Infinity)); }
  hosts(): readonly GameUiHost[] {
    return [{ id: 'farm-deed', priority: 180, root: this.root, active: () => this.options.open() && this.#card?.shown === true, blocking: () => this.reading }];
  }
  /** Once a frame: what the deed in the hand says of the place under the pointer, or null without one. */
  update(held: DeedModel | null, window: FarmDeedWindow, now: number): void {
    // While the whole sheet is open the pointer does not look for another place.
    if (!this.#unrolled || this.#held === null) this.#held = held;
    if (this.#held === null && this.#sheet === null) this.#unrolled = false;
    if (this.#sheet !== null && now >= this.#sheet.until) this.close();
    const model = this.#sheet?.model ?? this.#held;
    if (model !== null) this.#want();
    const card = this.#card;
    if (card === null) return;
    this.root.reducedMotion = this.options.still();
    const { scale, dpr, touch } = window, css = (boxes: readonly Rect[]): readonly Rect[] => boxes.map(({ x, y, width, height }) => ({ x: x * scale, y: y * scale, width: width * scale, height: height * scale })), view: DeedView = { width: window.width * scale, height: window.height * scale, dpr, scale, touch, size: scale / 2, reading: this.#unrolled || this.#sheet?.until === Infinity, keep: css(window.keep), cover: css(window.cover) };
    card.update(model, view);
    if (this.#granted !== null && this.#granted === model) { this.#granted = null; card.grant(now); }
  }
  /** The land is somebody's now: the name is written, the seal pressed on. */
  grant(owner: string, now: number): void {
    if (this.#held === null) return;
    const model: DeedModel = { ...this.#held, state: 'sealed', owner };
    // The slip has no room for a seal, so there the whole sheet unrolls.
    this.#unrolled = this.#card?.placed?.shape === 'slip';
    this.#sheet = { model, until: now + FARM_DEED_GRANTED_MS }; this.#held = null; this.#granted = model;
  }
  /** Opens a deed to read it, until it is put away. */
  read(model: DeedModel): void { this.#sheet = { model, until: Infinity }; }
  close(): void { this.#sheet = null; this.#unrolled = false; }
  draw(context: CanvasRenderingContext2D, reading: boolean, now?: number): void { if (this.options.open() && this.#card !== null && this.reading === reading) this.#card.draw(context, now); }
  dispose(): void { this.#disposed = true; this.#card?.dispose(); this.#card = null; this.root.dispose(); }

  #want(): void {
    if (this.#card !== null || this.#loading || performance.now() < this.#retryAt) return;
    this.#loading = true;
    void (this.options.load ?? (() => import('@orchard/ui/deed')))().then(kit => {
      if (!this.#disposed) this.#card = new kit.DeedCard({ art: this.options.art, root: this.root, onUnroll: () => { this.#unrolled = true; }, onClose: () => { this.close(); } });
    }, () => { this.#retryAt = performance.now() + AGAIN_MS; }).finally(() => { this.#loading = false; });
  }
}
