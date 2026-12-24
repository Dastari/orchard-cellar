import type { ItemHolds } from './definitions.js';

const whole = new WeakMap<ItemHolds, ItemHolds>();

/** The rule of a container with everything on it that holds for the container as a whole: with parts, all their places
 * and everything any of them takes. So whoever only asks how much goes in, and what, need not know about parts. */
export function wholeHolds(holds: ItemHolds): ItemHolds {
  const { parts } = holds;
  if (parts === undefined) return holds;
  let made = whole.get(holds);
  if (made === undefined) {
    made = Object.freeze({
      ...holds, places: parts.reduce((sum, part) => sum + part.places, 0), takes: Object.freeze([...new Set(parts.flatMap(part => part.takes))]),
    });
    whole.set(holds, made);
  }
  return made;
}
