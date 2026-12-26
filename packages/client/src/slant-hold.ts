import type { NetworkDirection } from './net/overworld-connection.js';

/** Nobody lifts two keys in the same moment. So long after the first one a mount still goes on its slant. */
export const SLANT_HOLD_MS = 90;

const PARTS: Partial<Record<NetworkDirection, readonly NetworkDirection[]>> = {
  upLeft: ['up', 'left'], upRight: ['up', 'right'], downLeft: ['down', 'left'], downRight: ['down', 'right'],
};

/** Keeps the bow of a boat where it points when somebody stops rowing on a slant. Without it the key that is lifted last turns the boat to one side. */
export class SlantHold {
  #slant: NetworkDirection | null = null;
  #since: number | null = null;

  /** The way to go now, for what the keys say now. On foot nothing changes: a walker answers at once. */
  steer(wished: NetworkDirection, riding: boolean, now: number): NetworkDirection {
    if (riding && PARTS[wished] !== undefined) { this.#slant = wished; this.#since = null; return wished; }
    if (riding && this.#slant !== null && PARTS[this.#slant]!.includes(wished)) {
      this.#since ??= now;
      if (now - this.#since < SLANT_HOLD_MS) return this.#slant;
    }
    this.#slant = null;
    return wished;
  }
}
