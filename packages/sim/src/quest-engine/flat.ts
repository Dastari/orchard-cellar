import { withoutParts } from '../content/quest-definition.js';
import type { QuestDefinition, QuestItemRequirement, QuestObjectiveDefinition, QuestRewardDefinition } from '../quests.js';
import type { QuestEffect, QuestGoal, QuestGraph, QuestMoment } from './model.js';

const ONLY_ON_GOALS = ['optional', 'hidden', 'sticky', 'ownResource'] as const;
const NOTHING: QuestRewardDefinition = { bronze: 0n, experience: [], items: [] };
const same = (a: readonly QuestItemRequirement[], b: readonly QuestItemRequirement[]): boolean => a.length === b.length && a.every(({ itemKind, count }, index) => b[index]?.itemKind === itemKind && b[index]?.count === count);
const only = <K extends QuestEffect['kind']>(effects: readonly QuestEffect[] | undefined, kind: K) => (effects ?? []).filter((effect): effect is Extract<QuestEffect, { kind: K }> => effect.kind === kind);

/**
 * One stage of a quest as the list of objectives that the world and the player's screens know today. What such a list
 * has no word for is left out; `questFitsOneList` says whether that is anything.
 */
export function questDefinitionFromGraph(graph: QuestGraph, stageId = graph.start): QuestDefinition {
  const stage = graph.stages.find(({ id }) => id === stageId), delivered = (stage?.lines ?? []).filter((line) => line.trigger.kind === 'handIn').flatMap((line) => only(line.effects, 'takeItems'));
  const objectives = (stage?.goals ?? []).flatMap((goal): QuestObjectiveDefinition[] => {
    if (goal.kind === 'condition' || goal.kind === 'days') return [];
    const objective: QuestObjectiveDefinition = withoutParts(goal, ...ONLY_ON_GOALS);
    return [objective.kind === 'collect' && delivered.some(({ items }) => same(items, objective.items)) ? { ...objective, consumeOnTurnIn: true } : objective];
  });
  const own = stage?.goals.find((goal) => goal.ownResource !== undefined), laid = only(graph.onStart, 'placeSurfaceItem'), given = only(graph.onStart, 'giveItems').flatMap(({ items }) => items), back = only(graph.onAbandon, 'removeQuestItems').flatMap(({ items }) => items);
  const triggers = (stage?.moments ?? []).flatMap(({ effects, ...moment }) => only(effects, 'say').map(({ body, tone, durationTicks }) => ({ id: moment.id, event: moment.event, subjectKind: moment.subjectKind, body, tone, durationTicks })));
  const world = {
    ...(laid.length === 0 ? {} : { surfaceItemsOnAccept: laid.map(({ goalId, surfaceId, slot, itemKind }) => ({ objectiveId: goalId, surfaceId, slot, itemKind })) }),
    ...(own?.ownResource === undefined ? {} : { personalResource: { objectiveId: own.id, ...own.ownResource } }),
    ...(triggers.length === 0 ? {} : { narrativeTriggers: triggers }),
  };
  return {
    id: graph.id, title: graph.title, summary: graph.summary, giverNpcId: graph.giverNpcId,
    ...(graph.prerequisiteQuestIds === undefined ? {} : { prerequisiteQuestIds: graph.prerequisiteQuestIds }),
    objectives, ...(given.length === 0 ? {} : { acceptItems: given }),
    rewards: graph.endings.find(({ outcome }) => outcome === 'success')?.reward ?? NOTHING,
    ...(back.length === 0 ? {} : { abandonRemovesItems: back }), ...(Object.keys(world).length === 0 ? {} : { world }),
  };
}

/** Reads a list of objectives as a drawing: one stage, one line that hands in, one ending. */
export function questGraphFromDefinition(definition: QuestDefinition, names: { readonly stage: string; readonly line: string; readonly ending: string } = { stage: 'goals', line: 'hand_in', ending: 'turned_in' }): QuestGraph {
  const { world } = definition, own = world?.personalResource, onStart: QuestEffect[] = [];
  if (definition.acceptItems !== undefined) onStart.push({ kind: 'giveItems', items: definition.acceptItems });
  for (const { objectiveId, ...item } of world?.surfaceItemsOnAccept ?? []) onStart.push({ kind: 'placeSurfaceItem', goalId: objectiveId, ...item });
  const goals = definition.objectives.map((objective): QuestGoal => {
    if (objective.kind === 'collect') return withoutParts(objective, 'consumeOnTurnIn');
    return own === undefined || own.objectiveId !== objective.id ? objective : { ...objective, ownResource: withoutParts(own, 'objectiveId') };
  });
  const delivered = definition.objectives.flatMap((objective): QuestEffect[] => (
    objective.kind === 'collect' && objective.consumeOnTurnIn === true ? [{ kind: 'takeItems', items: objective.items }] : []
  ));
  const moments = (world?.narrativeTriggers ?? []).map(({ id, event, subjectKind, ...say }): QuestMoment => ({ id, event, subjectKind, effects: [{ kind: 'say', ...say }] }));
  return {
    id: definition.id, title: definition.title, summary: definition.summary, giverNpcId: definition.giverNpcId,
    ...(definition.prerequisiteQuestIds === undefined ? {} : { prerequisiteQuestIds: definition.prerequisiteQuestIds }),
    start: names.stage, ...(onStart.length === 0 ? {} : { onStart }),
    ...(definition.abandonRemovesItems === undefined ? {} : { onAbandon: [{ kind: 'removeQuestItems', items: definition.abandonRemovesItems }] }),
    stages: [{
      id: names.stage, title: definition.title, text: definition.summary, goals, ...(moments.length === 0 ? {} : { moments }),
      lines: [{ id: names.line, to: names.ending, trigger: { kind: 'handIn' }, ...(delivered.length === 0 ? {} : { effects: delivered }) }],
    }],
    endings: [{ id: names.ending, title: definition.title, outcome: 'success', reward: definition.rewards }],
  };
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const keys = Object.keys(a), others = Object.keys(b);
  return keys.length === others.length && keys.every((key) => key in b && equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
/** Whether nothing of a quest is lost when it is read as one list of objectives. */
export function questFitsOneList(graph: QuestGraph): boolean {
  const [stage, ...stages] = graph.stages, [ending, ...endings] = graph.endings, line = stage?.lines[0];
  if (stage === undefined || ending === undefined || line === undefined || stages.length > 0 || endings.length > 0) return false;
  return equal({ ...graph, endings: [{ ...ending, reward: ending.reward ?? NOTHING }] }, questGraphFromDefinition(questDefinitionFromGraph(graph), { stage: stage.id, line: line.id, ending: ending.id }));
}
