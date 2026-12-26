import type { QuestSceneWritten } from '../content/quest-scene.js';
import type { QuestShownList } from '../content/quest-shown.js';
import type { StateValue } from '../behaviour/effects.js';
import type { QuestItemRequirement, QuestObjectiveDefinition, QuestRewardDefinition } from '../quests.js';

/** A quest is a drawing: stages joined by lines, ending in endings. Design: wiki `Roadmap/Quest System`. */

export const MAX_QUEST_STAGES = 40;
export const MAX_QUEST_GOALS_PER_STAGE = 8;
export const MAX_QUEST_LINES_PER_STAGE = 8;
export const MAX_QUEST_EFFECTS_PER_STEP = 64;
export const MAX_QUEST_TALKS_PER_STAGE = 8;
export const MAX_QUEST_PAGES_PER_TALK = 24;
/** A player picks an answer with one key. */
export const MAX_QUEST_ANSWERS_PER_PAGE = 8;
/** How many stages one event may pass before the rest waits for the next look at the quest. */
export const MAX_QUEST_STEPS_PER_EVENT = 8;

export type QuestGuildMembership = 'none' | 'member' | 'finished' | 'left' | 'expelled';

/** What a line, a goal, an offer or an answer may ask. Something the authority cannot tell is never true, and neither is its `not`. */
export type QuestCondition =
  | { readonly allOf: readonly QuestCondition[] }
  | { readonly anyOf: readonly QuestCondition[] }
  | { readonly not: QuestCondition }
  /** Without `equals` the memory only has to be there. */
  | { readonly memory: { readonly key: string; readonly equals?: StateValue } }
  | { readonly questState: { readonly questId: string; readonly state: 'available' | 'active' | 'complete' | 'turned_in' } }
  | { readonly questEnding: { readonly questId: string; readonly endingId: string } }
  | { readonly guild: { readonly id: string; readonly membership?: QuestGuildMembership; readonly rankAtLeast?: string; readonly rankWhenLeft?: string; readonly timesLeftAtLeast?: number; readonly timesLeftAtMost?: number } }
  | { readonly noGuild: true }
  | { readonly standing: { readonly with: string; readonly atLeast?: number; readonly atMost?: number } }
  | { readonly knowsSpell: string }
  | { readonly knowsRecipe: string }
  | { readonly wears: string }
  | { readonly hasItem: QuestItemRequirement }
  | { readonly bronzeAtLeast: number }
  | { readonly skillRank: { readonly skillId: string; readonly atLeast: number } }
  | { readonly statisticAtLeast: { readonly kind: string; readonly subject?: string; readonly value: number } }
  /** Minutes of the game day. A span over midnight is written the way it is said: from 1320 to 240. */
  | { readonly timeOfDay: { readonly fromMinute: number; readonly toMinute: number } }
  | { readonly season: string }
  | { readonly weather: string }
  | { readonly moon: string }
  | { readonly partySizeAtLeast: number }
  | { readonly inPlace: string }
  /** How much lies in a store that all players fill together. */
  | { readonly storeHolds: { readonly store: string; readonly itemKind: string; readonly atLeast: number } };

export type QuestEffect =
  | { readonly kind: 'giveItems' | 'takeItems'; readonly items: readonly QuestItemRequirement[] }
  /** Quest-owned things go back; the player may hold fewer than the full number. */
  | { readonly kind: 'removeQuestItems'; readonly items: readonly QuestItemRequirement[] }
  | { readonly kind: 'placeSurfaceItem'; readonly goalId: string; readonly surfaceId: bigint; readonly slot: number; readonly itemKind: string }
  | { readonly kind: 'reward'; readonly reward: QuestRewardDefinition }
  /** The quest ends, and the player still has to say which one to take. */
  | { readonly kind: 'offerReward'; readonly options: readonly QuestRewardOption[] }
  | { readonly kind: 'remember'; readonly key: string; readonly value: StateValue }
  | { readonly kind: 'changeStanding'; readonly with: string; readonly amount: number; readonly duty?: boolean }
  | { readonly kind: 'joinGuild' | 'leaveGuild' | 'finishGuild'; readonly guildId: string }
  | { readonly kind: 'setGuildRank'; readonly guildId: string; readonly rank: string }
  | { readonly kind: 'learnSpell'; readonly spellId: string }
  | { readonly kind: 'learnRecipe'; readonly recipeId: string }
  | { readonly kind: 'learnMixture'; readonly mixture: string }
  | { readonly kind: 'say'; readonly body: string; readonly tone: string; readonly durationTicks: number };

export interface QuestRewardOption {
  readonly id: string;
  readonly label: string;
  readonly reward: QuestRewardDefinition;
}

/**
 * Counted goals (talk, action, statistic, location, give, work, stay) count from the moment the goal opens. Held goals (collect,
 * equipment, furnishing, condition) look at how things are now, and open again when that changes, unless `sticky`.
 */
export type QuestGoal = (QuestObjectiveDefinition | {
  readonly id: string; readonly kind: 'condition'; readonly label: string; readonly when: QuestCondition;
} | {
  /** The same work on several different real days: `perDay` times on each of `days` days. */
  readonly id: string; readonly kind: 'days'; readonly label: string; readonly counter: QuestCounter; readonly perDay: number; readonly days: number;
}) & {
  readonly optional?: boolean;
  /** Not shown to the player before it is done. */
  readonly hidden?: boolean;
  /** Once done it stays done. Goals of an ordered stage always do. */
  readonly sticky?: boolean;
  /** Only for a goal that counts. */
  readonly ownResource?: QuestOwnResource;
};

/** A pool, a vein or a bush only this player sees. It holds as much as its goal still needs. */
export interface QuestOwnResource {
  readonly resourceId: bigint; readonly resourceKind: string; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly itemKind: string;
}
/** Something small the first time a thing happens, once for each player and without moving the quest on. */
export interface QuestMoment { readonly id: string; readonly event: 'water_crop'; readonly subjectKind: string; readonly effects: readonly QuestEffect[] }

/** A counter as the statistics keep it. */
export interface QuestCounter { readonly statisticKind: string; readonly subjectKind: string }

export type QuestLineTrigger =
  /** The goals of the stage are met. */
  | { readonly kind: 'done' }
  /** The goals are met and the player hands in, usually with an answer in a talk. */
  | { readonly kind: 'handIn' }
  /** An answer, open whether or not the goals are met. Ask for the goals with `needsGoals`. */
  | { readonly kind: 'choice'; readonly choiceId: string; readonly needsGoals?: boolean }
  /** The clock of the stage ran out. */
  | { readonly kind: 'timeout' }
  /** Something happened since the stage began, such as being seen. `place`: only what happens at this named place. */
  | { readonly kind: 'event'; readonly counter: QuestCounter; readonly count: number; readonly place?: string }
  /** Only the conditions of the line decide. */
  | { readonly kind: 'when' }
  /** The scene of the stage is over. `ends`: only when it ended in this way. */
  | { readonly kind: 'scene'; readonly ends?: string };

export interface QuestLine {
  readonly id: string;
  /** A stage or an ending. A line back to its own stage begins the stage again. */
  readonly to: string;
  readonly trigger: QuestLineTrigger;
  readonly conditions?: readonly QuestCondition[];
  readonly effects?: readonly QuestEffect[];
}

/** What an answer does beyond leading to another page. */
export type QuestAnswerPull =
  /** Takes the quest. Only in its offer. */
  | { readonly kind: 'accept' }
  | { readonly kind: 'handIn' }
  | { readonly kind: 'choice'; readonly choiceId: string };

export interface QuestTalkAnswer {
  readonly id: string;
  readonly label: string;
  /** The next page, or `QUEST_TALK_MENU`. Absent: the talk ends. */
  readonly to?: string;
  readonly tone?: 'accept' | 'decline';
  readonly conditions?: readonly QuestCondition[];
  /** What the player reads beside an answer they cannot give yet. Absent: they do not see the answer. */
  readonly lacks?: string;
  /** Once for each time the stage begins; then the answer is gone. */
  readonly effects?: readonly QuestEffect[];
  readonly pulls?: QuestAnswerPull;
}
export interface QuestTalkPage {
  readonly id: string;
  /** Absent: the name of the person. */
  readonly speaker?: string;
  readonly body: string;
  /** Other words for some players: the first whose conditions are true. */
  readonly variants?: readonly { readonly conditions: readonly QuestCondition[]; readonly body: string }[];
  readonly answers: readonly QuestTalkAnswer[];
}
/** What one person has to say in a stage. It stands in their own menu while the stage lasts. */
export interface QuestTalk {
  /** One name in the whole quest. */
  readonly id: string;
  readonly npcId: bigint;
  /** What the player picks to begin it. Absent: the title of the quest. */
  readonly label?: string;
  /** Only while the goals are still open, or only once they are met. Absent: both. */
  readonly goals?: 'open' | 'done';
  readonly conditions?: readonly QuestCondition[];
  /** The first one is said first. */
  readonly pages: readonly QuestTalkPage[];
}
/** Leads back to the person's own menu. No page has this name. */
export const QUEST_TALK_MENU = 'menu';

export interface QuestStage {
  readonly id: string;
  readonly title: string;
  readonly text?: string;
  readonly goals: readonly QuestGoal[];
  /** How many of the goals that are not optional. Absent: all of them. */
  readonly need?: number;
  /** One goal after the other: the next one opens, and starts to count, when the one before is done. */
  readonly ordered?: boolean;
  readonly clockTicks?: number;
  readonly onEnter?: readonly QuestEffect[];
  readonly moments?: readonly QuestMoment[];
  readonly talks?: readonly QuestTalk[];
  /** People and things that only this player sees, or the mark of a sealed list. */
  readonly shows?: QuestShownList;
  /** What plays once for this player only, or the mark of a sealed scene. */
  readonly scene?: QuestSceneWritten;
  /** Tried from top to bottom; the first that fits is taken. */
  readonly lines: readonly QuestLine[];
}

export interface QuestEnding {
  readonly id: string;
  readonly title: string;
  readonly text?: string;
  /** A failure or an open end leaves the quest free to be taken again. */
  readonly outcome: 'success' | 'failure' | 'open';
  readonly effects?: readonly QuestEffect[];
  readonly reward?: QuestRewardDefinition;
  readonly chooseOne?: readonly QuestRewardOption[];
}

export type QuestRepeat =
  | { readonly kind: 'afterTicks'; readonly ticks: number }
  /** Once for every real day; the authority says which day it is. */
  | { readonly kind: 'day' };

export interface QuestGraph {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly giverNpcId: bigint;
  readonly prerequisiteQuestIds?: readonly string[];
  readonly offerWhen?: readonly QuestCondition[];
  /** How the quest is offered. Absent: the person's own talk does it. */
  readonly offer?: QuestTalk;
  readonly repeat?: QuestRepeat;
  readonly start: string;
  readonly onStart?: readonly QuestEffect[];
  readonly onAbandon?: readonly QuestEffect[];
  readonly stages: readonly QuestStage[];
  readonly endings: readonly QuestEnding[];
}

export const questStage = (graph: QuestGraph, id: string): QuestStage | undefined => graph.stages.find((stage) => stage.id === id);
export const questEnding = (graph: QuestGraph, id: string): QuestEnding | undefined => graph.endings.find((ending) => ending.id === id);
