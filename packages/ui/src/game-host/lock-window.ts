import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export type GameLockMetal = 'iron' | 'brass' | 'steel';
export interface GameLockModel {
  readonly title: string; readonly metal: GameLockMetal; readonly pins: number;
  /** The pin worked at, counted from 0, and how it moves: a thousand is the top. */
  readonly pin: number; readonly riseMs: number; readonly from: number; readonly to: number;
  /** Changes whenever the world has answered. */ readonly turn: string;
  /** How far the slow way is, from 0 to 1, or null while one plays. */ readonly easing: number | null;
  readonly hint: string; readonly picks: string; /** How long the slow way takes. */ readonly easySeconds: number;
}
export interface GameLockWindowOptions {
  readonly model: GameLockModel; readonly art?: UiKitArt; readonly touch?: boolean; readonly clock?: () => number;
  /** A pin was let go of after so many milliseconds. */ readonly onHeld: (ms: number) => void; readonly onEase: () => void; readonly onClose: () => void;
}
const FIELD = { width: 212, height: 104 }, SHAFT = { top: 14, height: 62, width: 14 };
/** Line, shade, body, light, shine: the metals of the lock icons. */
const METALS: Readonly<Record<GameLockMetal, readonly [string, string, string, string, string]>> = {
  iron: ['#120f1f', '#44475f', '#62677f', '#7f98c0', '#bfc4cb'], brass: ['#28120f', '#6b3d1c', '#a26a24', '#d49c36', '#f2cb5e'], steel: ['#100f20', '#3c4366', '#5b6789', '#8493b0', '#b9c7d8'],
};
const DARK = '#150f1c', BAND = '#8a5a2c', BAND_EDGE = '#f2cb5e', PIN = ['#6b3d1c', '#d49c36', '#fff0ac'] as const, PICK = ['#15152b', '#8493b0', '#d8e0ea'] as const;
/** An answer that never comes must not hold the hand for ever. */
const WAIT_MS = 2_500, SHAKE_MS = 220;

/** The small game with a lock: hold, the pin climbs, let go in the light band. */
export class GameLockWindow {
  readonly root: UiRoot;
  private model: GameLockModel; private readonly hint: UiElement; private readonly picks: UiElement; private readonly field: UiElement; private readonly ease: UiElement;
  private heldAt: number | null = null; private sent: { readonly at: number; readonly height: number; readonly turn: string } | null = null; private shakenAt = Number.NEGATIVE_INFINITY;
  private readonly clock: () => number;
  constructor(private readonly options: GameLockWindowOptions) {
    this.model = options.model; this.clock = options.clock ?? (() => performance.now());
    const line = (): UiElement => uiText('', { overflow: 'wrap', layout: { alignSelf: 'stretch' } });
    this.hint = line(); this.picks = line();
    this.field = new UiElement({ id: 'lock.field', kind: 'lock-field', label: 'Hold to lift the pin, let go in the light band', focusable: true, pointerMode: 'capture', animated: true, updatesWhenReduced: true,
      style: { width: uiFixed(FIELD.width), height: uiFixed(FIELD.height), shrink: 0 },
      onPointer: event => { if (event.type === 'down') { event.capture(); this.press(); } else if (event.type === 'up') { event.release(); this.release(); } else if (event.type === 'cancel') this.drop(); return true; },
      paint: (element, { context, reducedMotion }) => this.paint(context, element.rect.x, element.rect.y, reducedMotion) });
    this.ease = uiButton({ id: 'lock.ease', label: 'Slowly', ariaLabel: `Work slowly. It takes ${options.model.easySeconds} seconds and nothing slips`, tone: 'neutral', size: 'sm', layout: { width: uiFixed(52), shrink: 0 }, onPress: () => this.options.onEase() });
    this.root = new UiRoot({ art: options.art, label: options.model.title });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [uiWindow({ id: 'lock', title: options.model.title, onClose: options.onClose, layout: { gap: 8, width: uiFixed(236), maxWidth: { mode: 'percent', fraction: 1 } },
      children: [this.field, this.hint, uiFlex({ direction: 'row', align: 'center', gap: 8, alignSelf: 'stretch', shrink: 0 }, [uiFlex({ direction: 'column', width: 'grow' }, [this.picks]), this.ease])] })]));
    this.update(options.model); this.root.focus.set(this.field);
  }
  /** How high the pin is now. */
  private height(): number {
    if (this.sent !== null) return this.sent.height;
    return this.heldAt === null ? 0 : Math.min(1_000, Math.floor((this.clock() - this.heldAt) * 1_000 / this.model.riseMs));
  }
  /** Begins to lift the pin. A key that repeats does it only once. */
  press(): void {
    if (this.sent !== null && this.clock() - this.sent.at > WAIT_MS) this.sent = null;
    if (this.heldAt !== null || this.sent !== null || this.model.easing !== null) return;
    this.heldAt = this.clock(); this.root.invalidate(true);
  }
  release(): void {
    if (this.heldAt === null) return;
    const at = this.clock(), height = this.height(), ms = Math.max(0, Math.round(at - this.heldAt));
    this.heldAt = null; this.sent = { at, height, turn: this.model.turn }; this.options.onHeld(ms); this.root.invalidate(true);
  }
  /** Lets go without trying, for instance when the window loses the pointer. */
  drop(): void { this.heldAt = null; this.root.invalidate(true); }
  update(model: GameLockModel): void {
    const before = this.model; this.model = model;
    if (model.turn !== before.turn) { if (model.pin === before.pin) this.shakenAt = this.clock(); this.sent = null; }
    this.hint.setProps({ text: model.hint }); this.picks.setProps({ text: model.picks, ink: UI_GROUNDS.paper.muted }); this.ease.disabled = model.easing !== null; this.root.invalidate(true);
  }
  private paint(context: CanvasRenderingContext2D, left: number, top: number, calm: boolean): void {
    const { model } = this, [line, shade, body, light, shine] = METALS[model.metal], box = (x: number, y: number, width: number, height: number, ink: string): void => { context.fillStyle = ink; context.fillRect(left + x, top + y, width, height); };
    const shaking = !calm && this.clock() - this.shakenAt < SHAKE_MS, off = shaking ? Math.floor((this.clock() - this.shakenAt) / 40) % 2 === 0 ? 1 : -1 : 0;
    // The body of the lock, cut open: light from the upper left, rivets in the corners.
    box(1, 0, FIELD.width - 2, FIELD.height - 14, line); box(0, 1, FIELD.width, FIELD.height - 16, line); box(1, 1, FIELD.width - 2, FIELD.height - 16, body);
    box(1, 1, FIELD.width - 2, 1, shine); box(1, 2, 1, FIELD.height - 17, light); box(2, FIELD.height - 17, FIELD.width - 3, 2, shade); box(FIELD.width - 3, 2, 2, FIELD.height - 18, shade);
    for (const x of [5, FIELD.width - 9]) for (const y of [5, FIELD.height - 24]) { box(x, y, 4, 4, line); box(x + 1, y + 1, 2, 2, light); box(x + 1, y + 1, 1, 1, shine); }
    const gap = (FIELD.width - 24) / model.pins, foot = SHAFT.top + SHAFT.height, of = (height: number): number => Math.round((SHAFT.height - 8) * height / 1_000);
    for (let index = 0; index < model.pins; index += 1) {
      const x = Math.round(12 + gap * (index + .5) - SHAFT.width / 2), here = index === model.pin && model.easing === null, set = index < model.pin || (model.easing !== null && model.easing * model.pins >= index + 1);
      box(x - 1, SHAFT.top - 1, SHAFT.width + 2, SHAFT.height + 2, shade); box(x, SHAFT.top, SHAFT.width, SHAFT.height, DARK);
      if (here) {
        const high = foot - 8 - of(model.to), low = foot - 8 - of(model.from);
        box(x, high, SHAFT.width, low - high + 8, BAND); box(x, high, SHAFT.width, 1, BAND_EDGE); box(x, low + 7, SHAFT.width, 1, BAND_EDGE);
        box(x - 4, high, 3, 1, BAND_EDGE); box(x - 4, low + 7, 3, 1, BAND_EDGE); box(x + SHAFT.width + 1, high, 3, 1, BAND_EDGE); box(x + SHAFT.width + 1, low + 7, 3, 1, BAND_EDGE);
      }
      const rise = set ? 640 : here ? this.height() : model.easing !== null ? Math.round(Math.max(0, Math.min(1, model.easing * model.pins - index)) * 640) : 0, head = foot - 8 - of(rise), sway = here ? off : 0;
      // The spring above it, squeezed as the pin climbs.
      for (let ring = 0; ring < 5; ring += 1) { const y = SHAFT.top + 1 + Math.round((head - SHAFT.top - 2) * ring / 5); if (y < head - 1) box(x + 3 + (ring % 2), y, SHAFT.width - 7, 1, shade); }
      box(x + 2 + sway, head, SHAFT.width - 4, foot - head, PIN[0]); box(x + 3 + sway, head + 1, SHAFT.width - 6, foot - head - 1, PIN[1]); box(x + 3 + sway, head, SHAFT.width - 6, 2, PIN[2]); box(x + 3 + sway, head + 2, 1, foot - head - 3, PIN[2]);
      if (set) { box(x + 1, head - 2, SHAFT.width - 2, 1, shine); box(x + 5, foot + 4, 4, 2, BAND_EDGE); } else box(x + 5, foot + 4, 4, 2, line);
    }
    // The hook of the pick under the pin, and its shaft out to the right.
    const at = Math.min(model.pin, model.pins - 1), middle = Math.round(12 + gap * ((model.easing === null ? at : Math.min(model.pins - 1, Math.floor(model.easing * model.pins))) + .5)) + off, y = FIELD.height - 10;
    box(middle - 2, y - 6, 5, 9, PICK[0]); box(middle - 1, y - 5, 2, 7, PICK[1]); box(middle - 1, y - 5, 1, 3, PICK[2]); box(middle - 2, y, FIELD.width - middle + 2, 4, PICK[0]); box(middle - 1, y + 1, FIELD.width - middle, 2, PICK[1]); box(middle - 1, y + 1, FIELD.width - middle, 1, PICK[2]);
  }
  resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void {
    const { root } = this; root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr); root.arrange();
  }
  dispose(): void { this.root.dispose(); }
}
