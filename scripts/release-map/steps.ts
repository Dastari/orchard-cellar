/**
 * The map steps of release 0.108, made as one publication (`publish.ts --change release-map`).
 * A lane is one island: its steps follow each other, the lanes touch nothing in common and are made side by side.
 */
import { HEARTH_ISLANDS } from '../../packages/sim/src/index.js';
import { MAIN_PLACE } from '../main-island/ground.js';

export const LANES = [
  { island: 'Willowharbour', place: HEARTH_ISLANDS.willowharbour, steps: ['willow-bridges', 'willow-jetty'] },
  // Ground and cliff changes first, then the woods, which leave the ground of the tower hill free, then the hill with its own pines; plants to stand in last so they keep clear of new walls, trails, shores and moved trees. Bob's farm and Fin's dock take their own plants away, and their woods follow them. The Farmers' Union and the country house take the plants on their ground away.
  { island: 'the main island', place: MAIN_PLACE, steps: ['oases', 'quarry-wall', 'moor-wall', 'red-wall', 'north-jetty', 'woods', 'tower', 'hides', 'bob-farm', 'fin-dock', 'place-woods', 'farmers-union', 'country-house'] },
  { island: 'Cinderwake', place: HEARTH_ISLANDS.cinderwake, steps: ['cinder-shores', 'cinder-stacks', 'cinder-ashguard'] },
] as const;
export type ReleaseStep = typeof LANES[number]['steps'][number];
export const RELEASE_STEPS: readonly ReleaseStep[] = LANES.flatMap(({ steps }) => [...steps]);

/** RELEASE_MAP_LEAVE_OUT=moor-wall,hides leaves steps out on the day. */
export function leftOutSteps(words: string | undefined): ReadonlySet<ReleaseStep> {
  const out = (words ?? '').split(',').filter(Boolean), wrong = out.filter(word => !(RELEASE_STEPS as readonly string[]).includes(word));
  if (wrong.length > 0) throw new Error(`RELEASE_MAP_LEAVE_OUT names no step of this release: ${wrong.join(', ')}`);
  return new Set(out as ReleaseStep[]);
}
