/**
 * The map steps of the next release, made as one publication (`publish.ts --change release-map`).
 * A lane is one island: its steps follow each other, the lanes touch nothing in common and are made side by side.
 */
import { HEARTH_ISLANDS } from '../../packages/sim/src/index.js';

export const LANES = [
  // The steps of 0.111 (sunken court, wood lodge, old drains) are live since map 29. A step on the main island brings its own lane, with MAIN_PLACE.
  { island: 'Willowharbour', place: HEARTH_ISLANDS.willowharbour, steps: ['village-homes', 'village-houses', 'drains-hatches'] },
] as const;
export type ReleaseStep = typeof LANES[number]['steps'][number];
export const RELEASE_STEPS: readonly ReleaseStep[] = LANES.flatMap(({ steps }) => [...steps]);

/** RELEASE_MAP_LEAVE_OUT=village-homes,drains-hatches leaves steps out on the day. */
export function leftOutSteps(words: string | undefined): ReadonlySet<ReleaseStep> {
  const out = (words ?? '').split(',').filter(Boolean), wrong = out.filter(word => !(RELEASE_STEPS as readonly string[]).includes(word));
  if (wrong.length > 0) throw new Error(`RELEASE_MAP_LEAVE_OUT names no step of this release: ${wrong.join(', ')}`);
  return new Set(out as ReleaseStep[]);
}
