import type { QuestConditionContent, QuestContentDefinition, QuestGoalContent, QuestGoalHours } from './quest-definition.js';

/** The hours a scene waits for, if it waits for any. */
function sceneHours(when: readonly QuestConditionContent[] | undefined): QuestGoalHours | null {
  for (const part of when ?? []) if ('timeOfDay' in part) return { from: Math.floor(part.timeOfDay.fromMinute / 60) % 24, to: Math.ceil(part.timeOfDay.toMinute / 60) % 24 };
  return null;
}
const leads = ({ kind }: QuestGoalContent): boolean => kind === 'location' || kind === 'stay';
function withGoals(quest: QuestContentDefinition, change: (goal: QuestGoalContent, waits: QuestGoalHours) => QuestGoalContent): QuestContentDefinition {
  let changed = false;
  const stages = quest.stages.map((stage) => {
    const waits = typeof stage.scene === 'object' ? sceneHours(stage.scene.when) : null;
    if (waits === null || !stage.goals.some(leads)) return stage;
    changed = true;
    return { ...stage, goals: stage.goals.map((goal) => leads(goal) ? change(goal, waits) : goal) };
  });
  return changed ? { ...quest, stages } : quest;
}
/**
 * A scene travels sealed, so no screen can read what hour it waits for. When a quest is sealed, the goal that leads to such a scene
 * says the hours in the open, for the Pocket Compass. Nobody writes them by hand, and a whole quest does not carry them.
 */
export const tellQuestHours = (quest: QuestContentDefinition): QuestContentDefinition => withGoals(quest, (goal, hours) =>
  // Where the parser puts them, so a sealed quest is written as the content is exported.
  Object.fromEntries(Object.entries(goal).flatMap(([key, value]) => key === 'kind' ? [['hours', hours], [key, value]] : [[key, value]])) as unknown as QuestGoalContent);
export const untellQuestHours = (quest: QuestContentDefinition): QuestContentDefinition => withGoals(quest, (goal) => { const whole = { ...goal } as { hours?: QuestGoalHours }; delete whole.hours; return whole as QuestGoalContent; });
