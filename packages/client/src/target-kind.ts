import { fullName } from '@orchard/sim/content/name-references';
import { sentenceCase, type OverworldUiTargetVitals } from '@orchard/ui';

/** What the game knows of somebody who is not a player. */
export interface TargetTraits {
  readonly name: string;
  /** An enemy of the island or of a delve. */ readonly enemy?: { readonly warden: boolean };
  readonly species?: string | undefined; readonly mount?: string | undefined;
}
/** The kind of a target, for the rim and the sign of its frame, and a word for what it is where its name does not say so. */
export function targetKind({ name, enemy, species, mount }: TargetTraits): Pick<OverworldUiTargetVitals, 'kind' | 'doing'> {
  // The leader of a delve's last room carries it in its name.
  if (enemy) return { kind: enemy.warden || name.endsWith(' Guardian') ? 'guardian' : 'enemy' };
  if (mount === 'boat') return { kind: 'thing' };
  const animal = species ?? mount; if (animal === undefined) return { kind: 'person' };
  const word = sentenceCase(animal.replaceAll('_', ' '));
  return { kind: 'animal', ...(name.toLowerCase().includes(word.toLowerCase()) ? {} : { doing: word }) };
}
/** The frame says all of somebody's name, above their head stands the short one. What they are, such as the fisherman in Fisherman Fin, moves to the line below. */
export function targetPerson(person: { readonly displayName: string; readonly shortName?: string; readonly familyName?: string } | null | undefined): Pick<OverworldUiTargetVitals, 'displayName' | 'doing'> | null {
  if (person?.familyName === undefined) return null;
  const { displayName, shortName } = person, before = shortName !== undefined && displayName.endsWith(` ${shortName}`) ? displayName.slice(0, -shortName.length - 1) : '';
  return { displayName: fullName(person), ...(before === '' ? {} : { doing: before }) };
}
