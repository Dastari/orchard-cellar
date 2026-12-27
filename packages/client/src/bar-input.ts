import type { BarStep } from '@orchard/ui';

type KeyLike = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;
type WheelLike = Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'timeStamp'>;

/** The key left of the 1. A Mac with a European keyboard names it `IntlBackslash`. By its place, so the layout does not
 * matter. */
const SWAP_KEYS: ReadonlySet<string> = new Set(['Backquote', 'IntlBackslash']);

/** The turn a key asks for: the swap key goes to the next bar, with Shift to the previous one. */
export function barKeyStep(event: KeyLike): BarStep | null {
  if (!SWAP_KEYS.has(event.code) || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
  return event.shiftKey ? -1 : 1;
}

/** Wheel travel for one turn, in pixels. A notch of a mouse wheel is more than this in every browser. */
const TRAVEL = 40;
/** The shortest time between two turns. */
const LOCK_MS = 220;
/** Without a wheel event for this long, the fingers have left the trackpad and its glide is over. */
const QUIET_MS = 150;
const LINE = 16, PAGE = 800;

/** What a wheel event means for the bars. `pass`: it is not for them. `hold`: keep the browser from zooming the page, and
 * do nothing else. `panel`: keep the browser from zooming too, and let the panel under the pointer scroll. */
export type BarWheelAnswer = BarStep | 'hold' | 'panel' | 'pass';

/**
 * Ctrl + wheel, or Cmd + wheel on a Mac. Browsers report a pinch on a trackpad as a wheel with `ctrlKey` set, though
 * nobody holds the key, so this watches the key itself: a pinch never turns the bars and never zooms the page.
 */
export class BarWheel {
  private control = false;
  private travel = 0;
  private turnedAt = -Infinity;
  private lastAt = -Infinity;
  /** The bars turned, and the same swipe or its glide is still coming in. */
  private spent = false;

  /** Key and pointer events say whether Control is really down, also when it was pressed in another window. */
  modifier(event: Pick<KeyboardEvent, 'ctrlKey'>): void { this.control = event.ctrlKey; }
  /** The window lost focus: the key may come up unseen. */
  release(): void { this.control = false; this.travel = 0; }

  /** `overPanel`: a panel lies under the pointer. The bars turn only over the world and over the bar itself (BUG-192). */
  wheel(event: WheelLike, overPanel: boolean): BarWheelAnswer {
    if (!event.ctrlKey && !event.metaKey) return 'pass';
    if (!event.metaKey && !this.control) return 'hold';
    if (overPanel) { this.travel = 0; return 'panel'; }
    const delta = event.deltaY * (event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? PAGE : 1), now = event.timeStamp;
    if (now - this.lastAt > QUIET_MS) { this.travel = 0; this.spent = false; }
    this.lastAt = now;
    // A whole notch at once is a mouse wheel, where each notch counts.
    const notch = Math.abs(delta) >= TRAVEL;
    if (now - this.turnedAt < LOCK_MS || (this.spent && !notch)) return 'hold';
    if (this.travel * delta < 0) this.travel = 0;
    this.travel += delta;
    if (Math.abs(this.travel) < TRAVEL) return 'hold';
    const step = this.travel > 0 ? 1 : -1;
    this.travel = 0; this.turnedAt = now; this.spent = true;
    return step;
  }
}

/** Two wheel events of one notch come closer together than this. */
const NOTCH_MS = 40;
/**
 * Shift + wheel goes along the places of the item bar, one for each notch. Most browsers turn the wheel sideways while
 * Shift is down, so it reads whichever way the wheel moved.
 */
export class SlotWheel {
  private travel = 0;
  private lastAt = -Infinity;
  private steppedAt = -Infinity;
  /** `null`: not for the bar. 0: for the bar, and not far enough yet. */
  wheel(event: WheelLike & Pick<WheelEvent, 'deltaX' | 'shiftKey'>): BarStep | 0 | null {
    if (!event.shiftKey || event.ctrlKey || event.metaKey) return null;
    const moved = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const delta = moved * (event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? PAGE : 1), now = event.timeStamp;
    if (now - this.lastAt > QUIET_MS || this.travel * delta < 0) this.travel = 0;
    this.lastAt = now;
    if (now - this.steppedAt < NOTCH_MS) return 0;
    this.travel += delta;
    if (Math.abs(this.travel) < TRAVEL) return 0;
    const step = this.travel > 0 ? 1 : -1;
    this.travel = 0; this.steppedAt = now;
    return step;
  }
}

/** The next place of the item bar, round and round. A spell is cast and not held, so its place is passed by. */
export function nextItemSlot(selected: number, step: BarStep, places: number, isSpell: (slot: number) => boolean): number {
  const from = selected >= 0 && selected < places ? selected : step > 0 ? -1 : places;
  for (let count = 1; count <= places; count += 1) {
    const slot = (from + step * count + places * (count + 1)) % places;
    if (!isSpell(slot)) return slot;
  }
  return selected;
}
