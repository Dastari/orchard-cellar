import npcsJson from '../../../assets/content/npcs.json' with { type: 'json' };
import spacesJson from '../../../assets/content/spaces.json' with { type: 'json' };
import type { SupportedContentDefinition } from './definitions.js';
import { fillNamesIn, type NamedDefinitions } from './name-references.js';
import {
  parseSpaceContentDefinition,
  type SpaceContentDefinition,
  type SpaceLandmarkDefinition,
} from './world-definition.js';

const NO_LANDMARKS: readonly SpaceLandmarkDefinition[] = Object.freeze([]);

function freezeTree<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeTree(child);
  }
  return value;
}

/** The names of places point at people. No registry has filled them in here, so this file does it, with the people of the same pack. */
const PEOPLE: NamedDefinitions = new Map(npcsJson.map((person) => [person.id, person as unknown as SupportedContentDefinition]));

/** The immutable generator seed comes directly from the reviewed space pack.
 * This leaf projection must never import the registry: registry validation itself
 * imports simulation algorithms. Live authority supplies its active definitions to
 * the generic landmark algorithms instead of consulting this bootstrap projection.
 */
export const BOOTSTRAP_SPACE_DEFINITIONS: readonly SpaceContentDefinition[] = freezeTree(
  spacesJson.map((value) => fillNamesIn(parseSpaceContentDefinition(value), PEOPLE)),
);

/** Dependency-safe bootstrap projection for algorithms tied to a space
 * generator. Selecting by engine capability keeps simulation code independent
 * from an authored space id while the live authority can inject active space
 * definitions from its registry. */
export function bootstrapLandmarksForGenerator(
  generator: SpaceContentDefinition['generator'],
): readonly SpaceLandmarkDefinition[] {
  return LANDMARKS_BY_GENERATOR.get(generator) ?? NO_LANDMARKS;
}

/** The generator asks once for every tile of the map, so the first space of each generator is found once. */
const LANDMARKS_BY_GENERATOR: ReadonlyMap<SpaceContentDefinition['generator'], readonly SpaceLandmarkDefinition[]> = new Map(
  [...BOOTSTRAP_SPACE_DEFINITIONS].reverse().map(({ generator, landmarks }) => [generator, landmarks ?? NO_LANDMARKS] as const),
);
