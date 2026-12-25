/**
 * The map steps of the next release, made as one publication (`publish.ts --change release-map`).
 * A lane is one island: its steps follow each other, the lanes touch nothing in common and are made side by side.
 */
import { HEARTH_ISLANDS } from '../../packages/sim/src/index.js';
import { MAIN_PLACE } from '../main-island/ground.js';

export const LANES = [
  // Bob's farm and Fin's dock take their own plants away, and their woods follow them. The Farmers' Union, the country house, the sunken court and the wood lodge take the plants on their ground away.
  { island: 'the main island', place: MAIN_PLACE, steps: ['bob-farm', 'fin-dock', 'place-woods', 'farmers-union', 'country-house', 'sunken-court', 'wood-lodge'] },
  { island: 'Willowharbour', place: HEARTH_ISLANDS.willowharbour, steps: ['old-drains'] },
  { island: 'Cinderwake', place: HEARTH_ISLANDS.cinderwake, steps: ['cinder-ashguard'] },
] as const;
export type ReleaseStep = typeof LANES[number]['steps'][number];
export const RELEASE_STEPS: readonly ReleaseStep[] = LANES.flatMap(({ steps }) => [...steps]);

/** RELEASE_MAP_LEAVE_OUT=farmers-union,country-house leaves steps out on the day. */
export function leftOutSteps(words: string | undefined): ReadonlySet<ReleaseStep> {
  const out = (words ?? '').split(',').filter(Boolean), wrong = out.filter(word => !(RELEASE_STEPS as readonly string[]).includes(word));
  if (wrong.length > 0) throw new Error(`RELEASE_MAP_LEAVE_OUT names no step of this release: ${wrong.join(', ')}`);
  return new Set(out as ReleaseStep[]);
}
