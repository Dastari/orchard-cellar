import type { HearthFurnishingCategory } from './hearth-furnishing-categories.js';
import { isUniqueQuestItemKind, itemDefinition } from './item-containers.js';
import { TILE_SIZE_FIXED } from './state.js';
import { bootstrapDefinitionsOfKind } from './content/bootstrap-pack-loader.js';
import { placeAreas, placeContains } from './content/place-definition.js';
import type { QuestContentDefinition, QuestGoalHours } from './content/quest-definition.js';
import type { QuestShownLook } from './content/quest-shown.js';
import type { ContentRegistry } from './content/registry.js';
import { questGraphFromContent } from './quest-engine/content.js';
import { questDefinitionFromGraph } from './quest-engine/flat.js';
import type { QuestGraph } from './quest-engine/model.js';
import { validateItemRequirements, validateQuestObjective } from './quest-objective-rules.js';

export type QuestState = 'active' | 'complete' | 'turned_in';

export interface QuestItemRequirement {
  readonly itemKind: string;
  readonly count: number;
}

export type QuestObjectiveDefinition = (
  | {readonly id:string;readonly kind:'equipment';readonly label:string;readonly category:'weapon'|'body'}
  | {readonly id:string;readonly kind:'furnishing';readonly label:string;readonly category:HearthFurnishingCategory}
  | {
      readonly id: string;
      readonly kind: 'location';
      readonly label: string;
      readonly spaceId: number;
      readonly x: number;
      readonly y: number;
      readonly radiusFixed: number;
      /** Corners of a place that is not round. They count then, not the radius. */
      readonly outline?: readonly { readonly x: number; readonly y: number }[];
    }
  | {
      readonly id: string;
      readonly kind: 'collect';
      readonly label: string;
      readonly items: readonly QuestItemRequirement[];
      readonly consumeOnTurnIn?: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'talk';
      readonly label: string;
      readonly npcIds: readonly bigint[];
      readonly count: number;
    }
  | {
      readonly id: string;
      readonly kind: 'action';
      readonly label: string;
      readonly actionKind: string;
      readonly count: number;
    }
  | {
      readonly id: string;
      readonly kind: 'statistic';
      readonly label: string;
      readonly statisticKind: string;
      readonly subjectKind: string;
      readonly count: bigint;
      /** Whatever it is done with counts, not one thing alone. */
      readonly anySubject?: true;
      /** Only what is done at this named place counts. */
      readonly place?: string;
    }
  | {
      /** Handed over to a person, in as many parts as the player likes. */
      readonly id: string;
      readonly kind: 'give';
      readonly label: string;
      readonly npcIds: readonly bigint[];
      readonly itemKind: string;
      readonly count: number;
      /** It goes into a store that all players fill together, and what anybody brings counts for everybody. */
      readonly store?: string;
    }
  | {
      /** Worked on beside a thing that only this player sees, one step after the other. */
      readonly id: string;
      readonly kind: 'work';
      readonly label: string;
      readonly npcId: bigint;
      readonly steps: readonly QuestWorkStep[];
    }
  | {
      /** Time spent at a named place, a second at a time. It need not be in one piece. */
      readonly id: string;
      readonly kind: 'stay';
      readonly label: string;
      readonly place: string;
      readonly seconds: number;
      /** Maximum seconds credited across this quest’s timed stages in one UTC day. */
      readonly dailyLimit?: number;
      readonly spaceId: number;
      readonly x: number;
      readonly y: number;
      readonly radiusFixed: number;
      readonly outline?: readonly { readonly x: number; readonly y: number }[];
    }
) & {
  /** Something waits there in these hours only. The compass keeps silent for the rest of the day. */
  readonly hours?: QuestGoalHours;
};

/** One press of the key beside a thing. */
export interface QuestWorkStep {
  /** What the key does, such as "Fit a new wheel". */
  readonly does: string;
  /** What is used up. */
  readonly takes?: readonly QuestItemRequirement[];
  /** How the thing looks from then on. */
  readonly look?: QuestShownLook;
}

export interface QuestRewardDefinition {
  readonly bronze: bigint;
  readonly experience: readonly { readonly track: string; readonly amount: bigint }[];
  readonly items: readonly QuestItemRequirement[];
  /** Raises the owner's homestead to at least this tier without moving any
   * existing crops or placeables. */
  readonly homesteadSizeTier?: number;
}

export interface QuestDefinition {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly giverNpcId: bigint;
  readonly prerequisiteQuestIds?: readonly string[];
  readonly objectives: readonly QuestObjectiveDefinition[];
  /** Physical starter items granted atomically when the quest is accepted. */
  readonly acceptItems?: readonly QuestItemRequirement[];
  readonly rewards: QuestRewardDefinition;
  /** Quest-owned carried items removed when the player abandons the quest.
   * Ordinary collected materials must not be listed here. */
  readonly abandonRemovesItems?: readonly QuestItemRequirement[];
  readonly world?: {
    readonly surfaceItemsOnAccept?: readonly {
      readonly objectiveId: string; readonly surfaceId: bigint; readonly slot: number; readonly itemKind: string;
    }[];
    readonly personalResource?: {
      readonly objectiveId: string; readonly resourceId: bigint; readonly resourceKind: string;
      readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly itemKind: string;
    };
    readonly narrativeTriggers?: readonly {
      readonly id: string; readonly event: 'water_crop'; readonly subjectKind: string;
      readonly body: string; readonly tone: string; readonly durationTicks: number;
    }[];
  };
}

export interface QuestProgressSource {
  readonly equipmentCount?: (category:'weapon'|'body') => number;
  readonly furnishingCount?: (category:HearthFurnishingCategory) => number;
  readonly statistic: (statisticKind: string, subjectKind: string) => bigint;
  readonly itemCount: (itemKind: string) => number;
}

export interface QuestObjectiveComponentProgress {
  readonly label: string;
  readonly current: bigint;
  readonly target: bigint;
}

export interface QuestObjectiveProgress {
  readonly complete: boolean;
  readonly components: readonly QuestObjectiveComponentProgress[];
}

/** What a quest needs to know of the content around it. */
export type QuestSurroundings = Pick<ContentRegistry, 'npcs' | 'places' | 'spaces'>;
export function questGraph(registry: QuestSurroundings, definition: QuestContentDefinition): QuestGraph {
  return questGraphFromContent(definition, (id) => BigInt(registry.npcs.get(id)?.runtimeId ?? 0), placeAreas(registry));
}
export function questDefinitionFromContent(
  registry: QuestSurroundings,
  definition: QuestContentDefinition,
): QuestDefinition {
  return questDefinitionFromGraph(questGraph(registry, definition));
}

const byName = <T extends { readonly id: string }>(definitions: readonly T[]) => new Map(definitions.map((definition) => [definition.id, definition] as const));
const bootstrapQuestSurroundings: QuestSurroundings = {
  npcs: byName(bootstrapDefinitionsOfKind('npc')), places: byName(bootstrapDefinitionsOfKind('place')), spaces: byName(bootstrapDefinitionsOfKind('space')),
};

export const QUEST_DEFINITIONS: Readonly<Record<string, QuestDefinition>> = Object.freeze(
  Object.fromEntries(bootstrapDefinitionsOfKind('quest').map((definition) => {
    const projected = questDefinitionFromContent(bootstrapQuestSurroundings, definition);
    return [projected.id, projected];
  })),
);

export type QuestId = keyof typeof QUEST_DEFINITIONS;

/** Definition-time guard used by registry tests so adding content cannot weaken
 * the authoritative quest contract with malformed counts or ambiguous ids. */
export function validateQuestDefinition(definition: QuestDefinition): readonly string[] {
  const errors: string[] = [];
  if (definition.id.trim().length === 0) errors.push('id must not be empty');
  if (definition.title.trim().length === 0) errors.push('title must not be empty');
  if (definition.giverNpcId <= 0n) errors.push('giverNpcId must be positive');
  if (definition.prerequisiteQuestIds?.some((questId) => questId.trim().length === 0)) {
    errors.push('prerequisiteQuestIds must not contain empty ids');
  }
  if (definition.prerequisiteQuestIds !== undefined
    && new Set(definition.prerequisiteQuestIds).size !== definition.prerequisiteQuestIds.length) {
    errors.push('prerequisiteQuestIds must not contain duplicates');
  }
  if (definition.objectives.length === 0) errors.push('objectives must not be empty');
  if (definition.acceptItems !== undefined) {
    errors.push(...validateItemRequirements(definition.acceptItems, 'acceptItems'));
  }
  const objectiveIds = new Set<string>();
  for (const objective of definition.objectives) {
    const path = `objective ${objective.id || '<empty>'}`;
    if (objective.id.trim().length === 0) errors.push(`${path} id must not be empty`);
    if (objectiveIds.has(objective.id)) errors.push(`duplicate objective id ${objective.id}`);
    objectiveIds.add(objective.id);
    errors.push(...validateQuestObjective(objective));
  }
  if (definition.rewards.bronze < 0n) errors.push('rewards.bronze must not be negative');
  if (definition.rewards.homesteadSizeTier !== undefined
    && (!Number.isInteger(definition.rewards.homesteadSizeTier)
      || definition.rewards.homesteadSizeTier < 0
      || definition.rewards.homesteadSizeTier > 3)) {
    errors.push('rewards.homesteadSizeTier must be an integer from 0 to 3');
  }
  if (definition.abandonRemovesItems !== undefined) {
    errors.push(...validateItemRequirements(definition.abandonRemovesItems, 'abandonRemovesItems'));
    for (const item of definition.abandonRemovesItems) {
      if (!isUniqueQuestItemKind(item.itemKind)
        && itemDefinition(item.itemKind)?.tags.includes('item.quest') !== true) {
        errors.push(`abandonRemovesItems item ${item.itemKind} must be tagged as a quest-owned item`);
      }
    }
  }
  for (const [index, reward] of definition.rewards.experience.entries()) {
    if (reward.track.trim().length === 0) errors.push(`rewards.experience[${index}].track must not be empty`);
    if (reward.amount <= 0n) errors.push(`rewards.experience[${index}].amount must be positive`);
  }
  errors.push(...validateItemRequirements(definition.rewards.items, 'rewards.items').filter(
    (error) => definition.rewards.items.length > 0 || !error.includes('at least one item'),
  ));
  return errors;
}

export function questDefinition(questId: string): QuestDefinition | null {
  return Object.prototype.hasOwnProperty.call(QUEST_DEFINITIONS, questId)
    ? QUEST_DEFINITIONS[questId as QuestId] ?? null
    : null;
}

/** Resolves a quest from the verified live registry. Bootstrap callers retain
 * questDefinition only as a compatibility API for pure simulation fixtures. */
export function runtimeQuestDefinition(
  registry: ContentRegistry,
  questId: string,
  /** The stage the player is in. Absent: the first one. */
  stageId?: string,
): QuestDefinition | null {
  const definition = registry.quests.get(`quest:${questId}`);
  return definition === undefined || definition.retired === true
    ? null : questDefinitionFromGraph(questGraph(registry, definition), stageId);
}

/** Resolves the owning quest for a protected artifact. A future destroy flow
 * must show a confirmation and abandon this quest in the same transaction;
 * ordinary objective materials intentionally return null. */
export function questDefinitionForUniqueItem(itemKind: string): QuestDefinition | null {
  if (!isUniqueQuestItemKind(itemKind)) return null;
  return (Object.values(QUEST_DEFINITIONS) as readonly QuestDefinition[]).find((definition) => (
    definition.abandonRemovesItems?.some((item) => item.itemKind === itemKind) === true
  )) ?? null;
}

/** A goal the counters of the world cannot tell apart from other work keeps a count of its own. */
export const QUEST_OWN_COUNTER = 'quest_goals_counted';
export const questKeepsOwnCount = (objective: QuestObjectiveDefinition): boolean => (
  objective.kind === 'give' || objective.kind === 'work' || objective.kind === 'stay' || (objective.kind === 'statistic' && (objective.place !== undefined || objective.anySubject === true))
);

export function questCounterKey(questId: string, objective: QuestObjectiveDefinition): {
  readonly statisticKind: string;
  readonly subjectKind: string;
} | null {
  if (questKeepsOwnCount(objective)) return { statisticKind: QUEST_OWN_COUNTER, subjectKind: `${questId}:${objective.id}` };
  if (objective.kind === 'action') {
    return { statisticKind: 'quest_actions', subjectKind: objective.actionKind };
  }
  if (objective.kind === 'location') {
    return { statisticKind: 'quest_locations_reached', subjectKind: `${questId}:${objective.id}` };
  }
  if (objective.kind === 'statistic') {
    return { statisticKind: objective.statisticKind, subjectKind: objective.subjectKind };
  }
  return null;
}

export function questAcceptBaselines(
  definition: Pick<QuestDefinition, 'id' | 'objectives'>,
  source: QuestProgressSource,
  admittedSpeakerNpcId?:bigint,
): Readonly<Record<string, bigint>> {
  return Object.fromEntries(definition.objectives.map((objective) => {
    const counter = questCounterKey(definition.id, objective);
    if (counter !== null) return [objective.id, source.statistic(counter.statisticKind, counter.subjectKind)];
    if (objective.kind === 'talk') {
      const total=objective.npcIds.reduce(
        (sum, npcId) => sum + source.statistic('quest_npc_talks', npcId.toString()),0n);
      // Only a currently admitted speaker can credit the conversation in which
      // this quest was accepted. Prior visits to other NPCs remain baselined.
      const credit=admittedSpeakerNpcId!==undefined&&objective.npcIds.includes(admittedSpeakerNpcId)
        &&source.statistic('quest_npc_talks',admittedSpeakerNpcId.toString())>0n;
      return [objective.id,credit?total-1n:total];
    }
    return [objective.id, 0n];
  }));
}

function counterProgress(current: bigint, baseline: bigint, target: bigint, label: string): QuestObjectiveProgress {
  const progress = current > baseline ? current - baseline : 0n;
  return {
    complete: progress >= target,
    components: [{ label, current: progress > target ? target : progress, target }],
  };
}

export function questObjectiveProgress(
  definition: Pick<QuestDefinition, 'id'>,
  objective: QuestObjectiveDefinition,
  baseline: bigint,
  source: QuestProgressSource,
): QuestObjectiveProgress {
  if(objective.kind==='equipment')return counterProgress(BigInt(Math.max(0,Math.trunc(source.equipmentCount?.(objective.category)??0))),0n,1n,objective.label);
  if(objective.kind==='furnishing')return counterProgress(BigInt(Math.max(0,Math.trunc(source.furnishingCount?.(objective.category)??0))),0n,1n,objective.label);
  if (objective.kind === 'collect') {
    const components = objective.items.map((item) => ({
      label: item.itemKind,
      current: BigInt(Math.min(item.count, Math.max(0, source.itemCount(item.itemKind)))),
      target: BigInt(item.count),
    }));
    return { complete: components.every((component) => component.current >= component.target), components };
  }
  if (objective.kind === 'talk') {
    const total = objective.npcIds.reduce(
      (sum, npcId) => sum + source.statistic('quest_npc_talks', npcId.toString()),
      0n,
    );
    return counterProgress(total, baseline, BigInt(objective.count), objective.label);
  }
  const counter = questCounterKey(definition.id, objective);
  if (counter === null) return { complete: false, components: [] };
  const target = objective.kind === 'statistic' ? objective.count : BigInt(objective.kind === 'action' || objective.kind === 'give' ? objective.count
    : objective.kind === 'work' ? objective.steps.length : objective.kind === 'stay' ? objective.seconds : 1);
  return counterProgress(source.statistic(counter.statisticKind, counter.subjectKind), baseline, target, objective.label);
}

export function questIsComplete(
  definition: QuestDefinition,
  baselines: Readonly<Record<string, bigint>>,
  source: QuestProgressSource,
): boolean {
  return definition.objectives.every((objective) => questObjectiveProgress(
    definition,
    objective,
    baselines[objective.id] ?? 0n,
    source,
  ).complete);
}

export function questLocationContains(
  objective: Extract<QuestObjectiveDefinition, { readonly kind: 'location' }>,
  position: { readonly spaceId: number; readonly x: number; readonly y: number },
): boolean {
  return placeContains(objective, position);
}

export function questLocationAtTile(
  id: string,
  label: string,
  spaceId: number,
  tileX: number,
  tileY: number,
  radiusTiles: number,
): Extract<QuestObjectiveDefinition, { readonly kind: 'location' }> {
  return {
    id,
    kind: 'location',
    label,
    spaceId,
    x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    radiusFixed: radiusTiles * TILE_SIZE_FIXED,
  };
}
