import type { NpcOutfitContentDefinition } from './npc-definition.js';

/**
 * What only the player of a quest sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain" and "The world after it".
 *
 * There are people and things of the quest's own, and there is what this player finds different: somebody whom everybody
 * sees is gone or says something else, an object looks different. All of it is in the shared world and none of it blocks
 * or opens a way: ground, walls and water are the same for everybody. The world sends it only to the player it is for,
 * and the whole list travels sealed with the letters of the quest.
 */
interface QuestShownBase {
  /** Talks and goals call it `own:` and this name. The same name in another stage is the same person, or the same change. */
  readonly id: string;
  /** Left out: only in this stage. `quest`: from this stage until the quest is over. `ever`: it stays when the quest is over. */
  readonly until?: 'quest' | 'ever';
}
interface QuestShownAt extends QuestShownBase {
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
}
export interface QuestShownPerson extends QuestShownAt {
  readonly kind: 'person';
  readonly name: string;
  readonly facing: 'up' | 'down' | 'left' | 'right';
  readonly outfit: NpcOutfitContentDefinition;
  /** What they say before anything else, above everything the player can bring up. Left out: their first talk begins at once. */
  readonly greeting?: string;
  /**
   * They do the work of somebody who is gone: their shop, their orders and what they do for quests. Who only moved
   * stands in for themselves, in the same clothes. Needs a greeting, and has no talks of their own: what they say for a
   * quest is written for the one they stand in for.
   */
  readonly standsFor?: `npc:${string}`;
  /** They walk along with the player, wherever that is, from where they stood. Nobody can hurt them. When they are to be lost, a line of the stage says so. */
  readonly follows?: true;
}
/** An item, or an object of the game in one of its states. */
export type QuestShownLook = { readonly item: `item:${string}` } | { readonly object: `object:${string}`; readonly lit?: boolean; readonly open?: boolean };
export interface QuestShownThing extends QuestShownAt {
  readonly kind: 'thing';
  readonly name: string;
  /** What the key does beside it, such as "Read the page". It then begins the talk of this thing. Left out: it can only be looked at. */
  readonly line?: string;
  /** For a riddle: no glint shows where it is. */
  readonly quiet?: true;
  readonly look: QuestShownLook;
}
/** Somebody whom everybody sees, as this player finds them. With neither of the two they are again as everybody sees them. */
export interface QuestShownNpc extends QuestShownBase {
  readonly kind: 'npc';
  readonly npc: `npc:${string}`;
  /** Not there for this player: not to be seen, heard or spoken to. Everybody else still meets them. */
  readonly gone?: true;
  /** What they say first, in place of their usual words. The rest of what they say stays. */
  readonly greeting?: string;
}
/** An object of the world that looks different. Only its picture and its light: what it holds, does and blocks stays the same. */
export interface QuestShownObject extends QuestShownAt {
  readonly kind: 'object';
  /** What stands there for everybody. When the world changes and it is no longer there, nothing is shown. */
  readonly object: `object:${string}`;
  readonly look: Extract<QuestShownLook, { readonly object: string }>;
}
export type QuestShownFigure = QuestShownPerson | QuestShownThing;
export type QuestShown = QuestShownFigure | QuestShownNpc | QuestShownObject;
export const isQuestFigure = (entry: QuestShown): entry is QuestShownFigure => entry.kind === 'person' || entry.kind === 'thing';
/** While a quest is sealed a mark stands in the place of the whole list. */
export type QuestShownList = readonly QuestShown[] | string;

export const MAX_QUEST_SHOWN_PER_STAGE = 12;
export const QUEST_OWN = 'own:';
export type QuestPersonRef = `npc:${string}` | `own:${string}`;
export const isQuestOwn = (ref: string): ref is `own:${string}` => ref.startsWith(QUEST_OWN);

/** Everything in a list that is read by the player. */
export const questShownTexts = (shown: readonly QuestShown[]): readonly string[] => shown.flatMap((entry) => [
  ...(isQuestFigure(entry) ? [entry.name] : []), entry.kind === 'thing' ? entry.line : entry.kind === 'object' ? undefined : entry.greeting,
].filter((text) => text !== undefined));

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
