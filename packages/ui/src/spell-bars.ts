import type { Spell } from '@orchard/sim';
import { barSlot, HOTBAR_SLOT_COUNT, SPELL_BAR_COUNT } from '@orchard/sim/inventory-layout';
import type { SpellHand } from './spell-bar.js';

export type BarStep = 1 | -1;
/** The item bar and the spell bars. */
export const BAR_COUNT = 1 + SPELL_BAR_COUNT;
/** How long a carried spell rests on an arrow before the bar turns. */
export const BAR_HOVER_MS = 400;

/**
 * Which bar the number keys work on: the item bar (0) or one of the spell bars. It only says what is on screen. The item
 * in hand stays in hand, a carried spell stays carried, and the world is told nothing. Where each spell stands is the
 * character's own and comes from the server.
 */
export class SpellBars {
  private bar = 0;
  private lastSpellBar = 1;
  constructor(private readonly hand: SpellHand) {}

  /** A character without spells has only the item bar, and no switch beside it. */
  get usable(): boolean { return this.hand.known().length > 0; }
  get shown(): number { return this.usable ? this.bar : 0; }
  /** The spell bar that shows above the item bar when both are on screen: the last one the player turned to. */
  get upper(): number { return this.lastSpellBar; }
  show(bar: number): void { if (!Number.isInteger(bar) || bar < 0 || bar >= BAR_COUNT) return; this.bar = bar; if (bar > 0) this.lastSpellBar = bar; }

  /** The stored number of a place on the bar shown, for the digit keys and the slots on screen. */
  slot(index: number): number { return barSlot(this.shown, index); }
  slots(bar = this.shown): readonly number[] { return Array.from({ length: HOTBAR_SLOT_COUNT }, (_, index) => barSlot(bar, index)); }
  empty(bar: number): boolean { return bar > 0 && this.slots(bar).every(slot => this.hand.at(slot) === null); }

  /** Turns to the next or previous bar, round and round; false when it stays. The arrows visit every bar, so an empty one
   * can be filled. The wheel and the key pass empty spell bars by, unless a spell is being carried. */
  turn(step: BarStep, passEmpty = false): boolean {
    if (!this.usable) return false;
    const skip = passEmpty && this.hand.held === null;
    for (let count = 1; count < BAR_COUNT; count += 1) {
      const bar = (this.shown + step * count + BAR_COUNT * count) % BAR_COUNT;
      if (skip && this.empty(bar)) continue;
      this.show(bar);
      return true;
    }
    return false;
  }

  /** Puts a known spell on the first free place of the bar shown; false when it is full. `free` speaks for the item bar. */
  put(spell: Spell, free: (hotbarIndex: number) => boolean): boolean {
    return this.hand.putOnBar(spell, slot => this.shown > 0 || free(slot), this.slots());
  }
}

/** Turns the bar while a carried spell rests on an arrow, so it can be dropped on another bar in one drag. */
export class BarHover {
  private rest: { readonly step: BarStep; readonly since: number } | null = null;
  /** Call with the arrow under the pointer, or null, and the time; the answer is the turn to make now. */
  over(step: BarStep | null, now: number): BarStep | null {
    if (step === null) { this.rest = null; return null; }
    if (this.rest?.step !== step) { this.rest = { step, since: now }; return null; }
    if (now - this.rest.since < BAR_HOVER_MS) return null;
    this.rest = { step, since: now };
    return step;
  }
}
