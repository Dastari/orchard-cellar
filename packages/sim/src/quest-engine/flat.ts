import type { QuestDefinition } from '../quests.js';
import type { QuestEffect, QuestGraph } from './model.js';

export const FLAT_QUEST_STAGE = 'goals';
export const FLAT_QUEST_ENDING = 'turned_in';

/**
 * Reads a quest that is only a list of objectives as a drawing: one stage with the objectives as goals, one line that
 * hands in, one ending. Such quests stay written as they are.
 */
export function questGraphFromDefinition(definition: QuestDefinition): QuestGraph {
  const onStart: QuestEffect[] = [];
  if (definition.acceptItems !== undefined) onStart.push({ kind: 'giveItems', items: definition.acceptItems });
  for (const item of definition.world?.surfaceItemsOnAccept ?? []) {
    onStart.push({ kind: 'placeSurfaceItem', goalId: item.objectiveId, surfaceId: item.surfaceId, slot: item.slot, itemKind: item.itemKind });
  }
  const delivered = definition.objectives.flatMap((objective): QuestEffect[] => (
    objective.kind === 'collect' && objective.consumeOnTurnIn === true ? [{ kind: 'takeItems', items: objective.items }] : []
  ));
  return {
    id: definition.id, title: definition.title, summary: definition.summary, giverNpcId: definition.giverNpcId,
    ...(definition.prerequisiteQuestIds === undefined ? {} : { prerequisiteQuestIds: definition.prerequisiteQuestIds }),
    start: FLAT_QUEST_STAGE,
    ...(onStart.length === 0 ? {} : { onStart }),
    ...(definition.abandonRemovesItems === undefined ? {} : { onAbandon: [{ kind: 'removeQuestItems', items: definition.abandonRemovesItems }] }),
    stages: [{
      id: FLAT_QUEST_STAGE, title: definition.title, text: definition.summary, goals: definition.objectives,
      lines: [{ id: 'hand_in', to: FLAT_QUEST_ENDING, trigger: { kind: 'handIn' }, ...(delivered.length === 0 ? {} : { effects: delivered }) }],
    }],
    endings: [{ id: FLAT_QUEST_ENDING, title: definition.title, outcome: 'success', reward: definition.rewards }],
  };
}
