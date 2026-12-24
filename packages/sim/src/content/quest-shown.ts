import type { NpcOutfitContentDefinition } from './npc-definition.js';

/**
 * People and things that only the player of a quest sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 *
 * They stand in the shared world and never block the way: ground, walls and water are the same for everybody. The world
 * sends them only to the player they are for, and the whole list travels sealed with the letters of the quest.
 */
interface QuestShownBase {
  /** Talks and goals call it `own:` and this name. The same name in another stage is the same person. */
  readonly id: string;
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  /** Left out: only in this stage. `quest`: from this stage until the quest is over. `ever`: it stays when the quest is over. */
  readonly until?: 'quest' | 'ever';
}
export interface QuestShownPerson extends QuestShownBase {
  readonly kind: 'person';
  readonly name: string;
  readonly facing: 'up' | 'down' | 'left' | 'right';
  readonly outfit: NpcOutfitContentDefinition;
  /** What they say before anything else, above everything the player can bring up. Left out: their first talk begins at once. */
  readonly greeting?: string;
}
/** An item, or an object of the game in one of its states. */
export type QuestShownLook = { readonly item: `item:${string}` } | { readonly object: `object:${string}`; readonly lit?: boolean; readonly open?: boolean };
export interface QuestShownThing extends QuestShownBase {
  readonly kind: 'thing';
  readonly name: string;
  /** What the key does beside it, such as "Read the page". It then begins the talk of this thing. Left out: it can only be looked at. */
  readonly line?: string;
  /** For a riddle: no glint shows where it is. */
  readonly quiet?: true;
  readonly look: QuestShownLook;
}
export type QuestShown = QuestShownPerson | QuestShownThing;
/** While a quest is sealed a mark stands in the place of the whole list. */
export type QuestShownList = readonly QuestShown[] | string;

export const MAX_QUEST_SHOWN_PER_STAGE = 12;
export const QUEST_OWN = 'own:';
export type QuestPersonRef = `npc:${string}` | `own:${string}`;
export const isQuestOwn = (ref: string): ref is `own:${string}` => ref.startsWith(QUEST_OWN);

/** Everything in a list that is read by the player. */
export const questShownTexts = (shown: readonly QuestShown[]): readonly string[] => shown.flatMap((entry) => [entry.name, ...(entry.kind === 'person' ? entry.greeting ?? [] : entry.line ?? [])]);

const OWN_BASE = 1n << 62n;
/** Somebody of a quest's own has a number like everybody else, so talks, goals and counters need no second way. */
export function questOwnNpcId(questId: string, id: string): bigint {
  let low = 0x811c9dc5, high = 0xcbf29ce4;
  for (const letter of `${questId}/${id}`) {
    const code = letter.codePointAt(0)!;
    low = Math.imul(low ^ code, 0x01000193);
    high = Math.imul(high ^ code ^ (high >>> 15), 0x5bd1e995);
  }
  return OWN_BASE + ((BigInt(high >>> 0) & 0xf_ffffn) << 32n) + BigInt(low >>> 0);
}
export const isQuestOwnNpcId = (npcId: bigint): boolean => npcId >= OWN_BASE && npcId < OWN_BASE << 1n;
