/**
 * Main-island map steps after release 0.107, made as one publication (`publish.ts --change release-map`).
 * A lane is one island: its steps follow each other, the lanes touch nothing in common and are made side by side.
 */
import { MAIN_PLACE } from '../main-island/ground.js';

export const LANES = [
  // Ground and cliff changes first; plants to stand in last so they keep clear of new walls, trails, shores and moved trees.
  { island: 'the main island', place: MAIN_PLACE, steps: ['oases', 'quarry-wall', 'moor-wall', 'hides'] },
] as const;
export type ReleaseStep = typeof LANES[number]['steps'][number];
export const RELEASE_STEPS: readonly ReleaseStep[] = LANES.flatMap(({ steps }) => [...steps]);

/** RELEASE_MAP_LEAVE_OUT=cinder-woods,ramps leaves steps out on the day. */
export function leftOutSteps(words: string | undefined): ReadonlySet<ReleaseStep> {
  const out = (words ?? '').split(',').filter(Boolean), wrong = out.filter(word => !(RELEASE_STEPS as readonly string[]).includes(word));
  if (wrong.length > 0) throw new Error(`RELEASE_MAP_LEAVE_OUT names no step of this release: ${wrong.join(', ')}`);
  return new Set(out as ReleaseStep[]);
}
