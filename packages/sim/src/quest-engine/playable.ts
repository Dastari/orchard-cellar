import type { QuestCondition, QuestEffect, QuestGoal, QuestGraph, QuestLine, QuestStage, QuestTalk } from './model.js';
import { questCondition } from './content.js';

/**
 * What the game can play today. The drawing knows more words than the world, the talk and the quest log do; until they
 * have learned one, no quest may use it. Each step of `Roadmap/Quest System` takes something off these lists.
 */
type EffectKind = QuestEffect['kind'];
type ConditionWord = QuestCondition extends infer C ? C extends QuestCondition ? keyof C : never : never;

export const QUEST_EFFECTS_TODAY: Readonly<Record<EffectKind, boolean>> = {
  giveItems: true, takeItems: true, removeQuestItems: true, placeSurfaceItem: true, reward: true, say: true, learnSpell: true, learnRecipe: true, learnMixture: true,
  changeStanding: true, joinGuild: true, leaveGuild: true, finishGuild: true, setGuildRank: true,
  offerReward: false, remember: false,
};
export const QUEST_CONDITIONS_TODAY: Readonly<Record<ConditionWord, boolean>> = {
  allOf: true, anyOf: true, not: true, questState: true, questEnding: true, hasItem: true, bronzeAtLeast: true, skillRank: true, statisticAtLeast: true,
  knowsSpell: true, knowsRecipe: true, timeOfDay: true, season: true, inPlace: true,
  guild: true, noGuild: true, standing: true, storeHolds: true,
  memory: false, wears: false, weather: false, moon: false, partySizeAtLeast: false,
};

/** Whether somebody in the talk of this stage takes what is handed in. */
export const handsInByItself = ({ talks = [] }: QuestStage): boolean => talks.some(({ pages }) => pages.some(({ answers }) => answers.some(({ pulls }) => pulls?.kind === 'handIn')));

/** Counters the content names and nothing in the world raises yet: a goal on one of these would never be done. */
export const QUEST_COUNTERS_ASLEEP: ReadonlySet<string> = new Set(['damage_taken']);

/** Everything in a quest that the game cannot play yet, in words for its author. Empty: it can go in. */
export function questBeyondToday(graph: QuestGraph): readonly string[] {
  const found = new Set<string>();
  const asks = (condition: QuestCondition): void => {
    if ('allOf' in condition) condition.allOf.forEach(asks);
    else if ('anyOf' in condition) condition.anyOf.forEach(asks);
    else if ('not' in condition) asks(condition.not);
    else for (const word of Object.keys(condition) as ConditionWord[]) if (QUEST_CONDITIONS_TODAY[word] !== true) found.add(`the condition "${word}"`);
  };
  const does = (effects: readonly QuestEffect[] | undefined): void => effects?.forEach(({ kind }) => { if (QUEST_EFFECTS_TODAY[kind] !== true) found.add(`the effect "${kind}"`); });
  const goal = (entry: QuestGoal): void => {
    if (entry.kind === 'condition' || entry.kind === 'days') found.add(`a goal of the kind "${entry.kind}"`);
    if (entry.optional === true || entry.hidden === true) found.add('optional and hidden goals');
  };
  const line = ({ conditions, effects }: Pick<QuestLine, 'conditions' | 'effects'>): void => { conditions?.forEach(asks); does(effects); };
  const talk = ({ conditions, pages }: QuestTalk): void => {
    conditions?.forEach(asks);
    for (const { variants, answers } of pages) { variants?.forEach((words) => words.conditions.forEach(asks)); answers.forEach(line); }
  };
  if (graph.repeat?.kind === 'day') found.add('a quest that repeats daily');
  graph.offerWhen?.forEach(asks); does(graph.onStart); does(graph.onAbandon);
  if (graph.offer !== undefined) talk(graph.offer);
  for (const stage of graph.stages) {
    if (stage.clockTicks !== undefined) found.add('a clock');
    if (stage.ordered === true || stage.need !== undefined) found.add('goals in order, and "some of these goals"');
    stage.goals.forEach(goal); stage.lines.forEach(line); does(stage.onEnter); stage.moments?.forEach(({ effects }) => does(effects)); stage.talks?.forEach(talk);
    if (typeof stage.scene === 'object') stage.scene.when?.map(questCondition).forEach(asks);
  }
  // An answer in a person's own talk does not say for which stage it hands in. The talk of a stage does.
  const handsIn = graph.stages.filter(({ lines }) => lines.some(({ trigger }) => trigger.kind === 'handIn'));
  if (handsIn.length > 1 && !handsIn.every(handsInByItself)) found.add('handing in at more than one stage, without a talk of its own at each');
  for (const ending of graph.endings) { does(ending.effects); if (ending.chooseOne !== undefined) found.add('a choice of rewards'); }
  return [...found];
}
