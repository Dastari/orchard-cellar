import { questObjectiveProgress } from '../quests.js';
import type { QuestShownLook } from '../content/quest-shown.js';
import type { QuestFacts } from './conditions.js';
import type { QuestRun } from './engine.js';
import type { QuestGoal, QuestGraph } from './model.js';
import { openQuestGoals } from './record.js';

/**
 * Steps a quest can ask for beyond counting: work on a thing in several presses, a store everybody fills, time at a
 * place, and standing with one side of two. Design: wiki `Roadmap/Quest System`, "More kinds of steps".
 */

/** Whose good or bad opinion is kept: one side of two that do not get on, or a person. The name of a side says nothing: who it is, the texts of the quests say. */
export const keepsStanding = (holder: string): boolean => /^(?:side|npc):[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(holder);
/** Nobody is loved or hated more than this. */
export const MAX_SIDE_STANDING = 1_000;
export const sideStandingAfter = (standing: number, amount: number): number => Math.max(-MAX_SIDE_STANDING, Math.min(MAX_SIDE_STANDING, standing + amount));

type WorkGoal = Extract<QuestGoal, { readonly kind: 'work' }>;
export interface QuestWorkNow {
  readonly goal: WorkGoal;
  /** What the next press does. Nothing left to do: not there. */
  readonly next?: WorkGoal['steps'][number];
  /** How the thing looks after what was done. Nothing done that changes it: not there. */
  readonly look?: QuestShownLook;
}
/** The work of the stage beside one thing of the quest, first what is still to do. */
export function questWorkAt(graph: QuestGraph, run: QuestRun, npcId: bigint, facts: Pick<QuestFacts, 'statistic'>): QuestWorkNow | null {
  const here = openQuestGoals(graph, run).filter((goal): goal is WorkGoal => goal.kind === 'work' && goal.npcId === npcId).map((goal): QuestWorkNow => {
    const { baseline, doneTick } = run.goals[goal.id]!;
    const done = doneTick !== undefined ? goal.steps.length : Number(questObjectiveProgress(graph, goal, baseline, { statistic: facts.statistic, itemCount: () => 0 }).components[0]?.current ?? 0n);
    const next = goal.steps[done], look = goal.steps.slice(0, done).map((step) => step.look).filter((changed) => changed !== undefined).at(-1);
    return { goal, ...(next === undefined ? {} : { next }), ...(look === undefined ? {} : { look }) };
  });
  return here.find(({ next }) => next !== undefined) ?? here.at(-1) ?? null;
}
