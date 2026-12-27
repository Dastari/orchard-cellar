/** How long the key of a carried light is named after it came to hand. */
export const LIGHT_HINT_MS = 6_000;

/** The words "[F] Turn on Lantern": for a moment when somebody takes a light in hand, then no more. The key keeps working. With
 * the words there all the time, they stood in the way of everything else one can do (BUG-289). */
export class HeldLightHint {
  #kind: string | null = null;
  #since = -Infinity;
  /** `kind`: the light in the Off Hand, or null. */
  shown(kind: string | null, now: number): boolean {
    if (kind !== this.#kind) { this.#kind = kind; this.#since = now; }
    return kind !== null && now - this.#since < LIGHT_HINT_MS;
  }
}
