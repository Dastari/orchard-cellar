/**
 * The map steps of the next release, made as one publication (`publish.ts --change release-map`).
 * A lane is one island: its steps follow each other, the lanes touch nothing in common and are made side by side.
 */
import { MAIN_PLACE } from '../main-island/ground.js';
import { HEARTH_ISLANDS } from '../../packages/sim/src/index.js';

export const LANES = [
  // The steps of 0.112 (Mill Bridge, homes, houses, hatches of the drains, three bridge decks) are live since map 30,
  // those of 0.113 (Tide House, deck of the field bridge, water at the mill, castle) since map 31. 0.114 had none.
  // Those of 0.115 (anvil at the gate, hidden forest paths, Yarrow Fold) since the map after it.
  { island: 'Willowharbour', place: HEARTH_ISLANDS.willowharbour, steps: ['willow-mushrooms'] },
  { island: 'Main island', place: MAIN_PLACE, steps: ['main-mushrooms'] },
] as const;
export type ReleaseStep = typeof LANES[number]['steps'][number];
export const RELEASE_STEPS: readonly ReleaseStep[] = LANES.flatMap(({ steps }) => [...steps]);

/** RELEASE_MAP_LEAVE_OUT=village-homes,drains-hatches leaves steps out on the day. */
export function leftOutSteps(words: string | undefined): ReadonlySet<ReleaseStep> {
  const out = (words ?? '').split(',').filter(Boolean), wrong = out.filter(word => !(RELEASE_STEPS as readonly string[]).includes(word));
  if (wrong.length > 0) throw new Error(`RELEASE_MAP_LEAVE_OUT names no step of this release: ${wrong.join(', ')}`);
  return new Set(out as ReleaseStep[]);
}
