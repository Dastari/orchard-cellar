/** What the game remembers of the player's last blow or rest: a knockout is a long rest that begins together with "winded". */
export interface KnockoutSigns {
  readonly defence: { readonly kind: string; readonly startedTick: bigint; readonly readyTick: bigint } | null;
  readonly winded: boolean;
}
const LONG_REST_TICKS = 60n;
const DARK_MS = 1_900, LIGHT_AGAIN_MS = 900, WORDS_MS = 250;
export const KNOCKED_OUT_WORDS = 'You were knocked out. You come round a little way off.';

/**
 * The dark after a knockout. The world puts the player down in another place at once, and nothing said why: it looked like being
 * sent away (BUG-292). The dark stands there from the first picture of the new place, says what happened, and lifts by itself.
 */
export class KnockedOut {
  #known: bigint | null | undefined;
  #since = -Infinity;
  /** `null` while there is nothing to draw; otherwise how dark the picture is and how clear the words are, from 0 to 1. */
  look({ defence, winded }: KnockoutSigns, now: number): { readonly dark: number; readonly words: number } | null {
    const rest = winded && defence?.kind === 'recovery' && defence.readyTick - defence.startedTick >= LONG_REST_TICKS ? defence.startedTick : null;
    // Whoever comes into the game while the rest still runs was knocked out before.
    if (rest !== null && this.#known !== undefined && rest !== this.#known) this.#since = now;
    if (rest !== null || this.#known === undefined) this.#known = rest;
    const past = now - this.#since;
    if (past >= DARK_MS + LIGHT_AGAIN_MS) return null;
    const dark = past <= DARK_MS ? 1 : 1 - (past - DARK_MS) / LIGHT_AGAIN_MS;
    return { dark, words: Math.min(dark, past / WORDS_MS) };
  }
}
