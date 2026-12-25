import type { BlowMove, WeaponBlow } from '@orchard/sim/blows';
import { AUTHORITY_TICK_MS } from '@orchard/sim/net-timing';
import type { SeenMove } from '@orchard/sim/weapon-kinds';

/**
 * The hand at a weapon (wiki: Systems/Weapon Kinds). A short press is the light blow, pressed again in time the second one,
 * held long the heavy one. The special blow and the push need one press. The world is told twice: when the arm goes back and
 * when it lets go; what is hit is decided there.
 */
export interface BlowBook {
  /** The next light press: the first or the second blow. */
  readonly next: 'light' | 'second';
  blow(move: SeenMove): WeaponBlow | null;
}
export interface BlowPort {
  /** False when the thing cannot be used now; the press comes to nothing. */
  begin(move: BlowMove | 'push', shown: SeenMove): boolean;
  /** The waiting blow becomes the heavy one. */
  grow(): void;
  /** `again`: the further hits of a flurry. */
  fire(shown: SeenMove, again: number): void;
  cancel(): void;
}
/** The key for the art of a weapon. R dodges. */
export const WEAPON_ART_KEY = 'KeyY';
/** Held this much longer than the light blow needs, it becomes the heavy one. */
const GROW_AFTER_MS = 90;
/** A press this shortly before the arm is free again still counts. */
const EARLY_PRESS_MS = 280;

interface Swing { asked: BlowMove | 'push'; shown: SeenMove; blow: WeaponBlow; since: number; held: boolean; grown: boolean; /** What it falls back to when let go too early. */ readonly small: WeaponBlow; hits: number; struck: number | null }

export class BlowInput {
  #swing: Swing | null = null;
  #heavy: WeaponBlow | null = null;
  #free = 0;
  #waiting: { readonly move: BlowMove | 'push'; readonly book: () => BlowBook; readonly until: number; held: boolean } | null = null;
  constructor(readonly port: BlowPort) {}

  /** A blow is wound up or falls. */
  get busy(): boolean { return this.#swing !== null; }
  /** How far the heavy blow is gathered, 0 to 1, or null when it is not. */
  gathered(now: number): number | null {
    const swing = this.#swing; if (swing === null || !swing.grown || swing.struck !== null) return null;
    return Math.min(1, (now - swing.since) / (swing.blow.windup * AUTHORITY_TICK_MS));
  }
  press(move: BlowMove | 'push', book: () => BlowBook, now: number): void {
    if (this.#swing !== null || now < this.#free) {
      const left = this.#swing === null ? this.#free - now : this.#swing.struck === null ? 0 : this.#free - now;
      if (left > 0 && left <= EARLY_PRESS_MS) this.#waiting = { move, book, until: this.#free + EARLY_PRESS_MS, held: true };
      return;
    }
    this.#begin(move, book(), now, true);
  }
  #begin(asked: BlowMove | 'push', book: BlowBook, now: number, held: boolean): void {
    const shown: SeenMove = asked === 'light' ? book.next : asked, blow = book.blow(shown), heavy = book.blow('heavy');
    if (blow === null || !this.port.begin(asked, shown)) return;
    this.#swing = { asked, shown, blow, since: now, held, grown: false, small: blow, hits: 0, struck: null }; this.#heavy = heavy;
  }
  release(now: number): void {
    if (this.#waiting !== null) this.#waiting.held = false;
    if (this.#swing !== null) { this.#swing.held = false; this.step(now); }
  }
  /** Every frame. */
  step(now: number): void {
    const swing = this.#swing;
    if (swing === null) {
      const waiting = this.#waiting; if (waiting === null || now < this.#free) return;
      this.#waiting = null; if (now <= waiting.until) this.#begin(waiting.move, waiting.book(), now, waiting.held); return;
    }
    const passed = now - swing.since, windup = swing.blow.windup * AUTHORITY_TICK_MS;
    if (swing.struck === null) {
      const light = swing.asked === 'light';
      if (light && !swing.grown && swing.held && this.#heavy !== null && passed >= windup + GROW_AFTER_MS) {
        swing.grown = true; swing.shown = 'heavy'; swing.blow = this.#heavy; this.port.grow(); return;
      }
      // Let go before the heavy blow is gathered: the world makes the light one of it, so it falls at once.
      if (light && swing.held || !swing.grown && passed < windup) return;
      if (swing.grown && passed < windup) { swing.blow = swing.small; swing.shown = 'light'; }
      swing.struck = now;
    }
    const strike = swing.blow.strike * AUTHORITY_TICK_MS, hits = swing.blow.strikes ?? 1, since = now - swing.struck;
    while (swing.hits < hits && since >= swing.hits * strike) { this.port.fire(swing.shown, swing.hits); swing.hits += 1; }
    if (swing.hits >= hits) { this.#free = swing.struck + hits * strike + swing.blow.recovery * AUTHORITY_TICK_MS; this.#swing = null; }
  }
  /** Something came between: a window, a fall, another thing in the hand. */
  drop(): void {
    const swing = this.#swing; this.#swing = null; this.#waiting = null;
    if (swing !== null && swing.struck === null) this.port.cancel();
  }
  /** The world said no. */
  reject(): void { this.#swing = null; this.#waiting = null; this.#free = 0; }
}
