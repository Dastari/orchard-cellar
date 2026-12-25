import { parseNpcOutfit, type NpcOutfitContentDefinition } from './npc-definition.js';
import { StrictReader } from './strict-reader.js';

/** What makes an enemy a person: their clothes and weapon, their words, and that they give up instead of falling. */
export interface PersonEnemyFields {
  /** Dressed from the wardrobe, as players and the people of the village are. Without this an enemy is a creature drawing. */
  readonly outfit?: NpcOutfitContentDefinition;
  readonly voice?: {
    /** Said once, when they first come for somebody. */
    readonly entrance: string;
    readonly givesUp?: string;
  };
  /** The blow that takes them below this part of their Health ends the fight: they throw their hands up and run. */
  readonly givesUpBelowPermille?: number;
}
const LINE = /^\S(?:.{0,78}\S)?$/u;

export function parsePersonEnemyFields(source: Record<string, unknown>): PersonEnemyFields {
  const row = StrictReader.of(source, '$');
  return {
    ...(source.outfit === undefined ? {} : { outfit: parseNpcOutfit(source.outfit) }),
    ...row.maybe('voice', key => row.part(key, voice => ({
      entrance: voice.text('entrance', LINE, 'a line of 1 to 80 characters'),
      ...voice.maybe('givesUp', name => voice.text(name, LINE, 'a line of 1 to 80 characters')),
    }))),
    ...row.maybe('givesUpBelowPermille', key => row.whole(key, 1, 900)),
  };
}
