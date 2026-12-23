import type { ContentRegistry } from '../content/registry.js';
import { questAcceptBaselines, questGraph, type QuestProgressSource, type QuestState, type QuestSurroundings } from '../quests.js';
import type { QuestGoalRun, QuestRun } from './engine.js';
import { questEnding, questStage, type QuestGoal, type QuestGraph } from './model.js';

/** A quest as the world kept it before there were stages, and still keeps it beside them: one word and the starting counts. */
export interface QuestRecord {
  readonly state: QuestState;
  readonly acceptedTick: bigint;
  readonly completedTick?: bigint;
  readonly turnedInTick?: bigint;
}

const graphs = new WeakMap<object, Map<string, QuestGraph | null>>();
/** The drawing of a quest in the live content, read once for each content. Null when it is not there or retired. */
export function runtimeQuestGraph(registry: QuestSurroundings & Pick<ContentRegistry, 'quests'>, questId: string): QuestGraph | null {
  let known = graphs.get(registry);
  if (known === undefined) graphs.set(registry, known = new Map<string, QuestGraph | null>());
  let graph = known.get(questId);
  if (graph === undefined) {
    const definition = registry.quests.get(`quest:${questId}`);
    known.set(questId, graph = definition === undefined || definition.retired === true ? null : questGraph(registry, definition));
  }
  return graph;
}

/** A run as a row of the world. */
export interface QuestRunRow {
  readonly questId: string; readonly run: number; readonly startedTick: bigint; readonly stage: string; readonly enteredTick: bigint; readonly readyTick?: bigint | undefined;
  readonly clockDueTick?: bigint | undefined; readonly clockRemainingTicks?: bigint | undefined;
  readonly goals: readonly { readonly goalId: string; readonly baseline: bigint; readonly doneTick?: bigint | undefined; readonly days?: QuestGoalRun['days'] | undefined }[];
  readonly watch: readonly { readonly lineId: string; readonly value: bigint }[]; readonly road: readonly string[]; readonly said: readonly string[];
  readonly ending?: string | undefined; readonly endedTick?: bigint | undefined;
}
export const questRunFromRow = (row: QuestRunRow): QuestRun => ({
  questId: row.questId, run: row.run, startedTick: row.startedTick, stage: row.stage, enteredTick: row.enteredTick,
  ...(row.readyTick === undefined ? {} : { readyTick: row.readyTick }),
  ...(row.clockDueTick !== undefined ? { clock: { dueTick: row.clockDueTick } } : row.clockRemainingTicks !== undefined ? { clock: { remainingTicks: row.clockRemainingTicks } } : {}),
  goals: Object.fromEntries(row.goals.map(({ goalId, baseline, doneTick, days }) => [goalId, {
    baseline, ...(doneTick === undefined ? {} : { doneTick }), ...(days === undefined ? {} : { days }),
  }])),
  watch: Object.fromEntries(row.watch.map(({ lineId, value }) => [lineId, value])), road: row.road, ...(row.said.length === 0 ? {} : { said: row.said }),
  ...(row.ending === undefined ? {} : { ending: row.ending }), ...(row.endedTick === undefined ? {} : { endedTick: row.endedTick }),
});

/** The goals of the stage the player is in, once they are open. */
export const openQuestGoals = (graph: QuestGraph, run: QuestRun): readonly QuestGoal[] => (
  run.ending !== undefined ? [] : questStage(graph, run.stage)?.goals.filter((goal) => run.goals[goal.id] !== undefined) ?? []
);

/** "Complete" means that somebody waits for the player: the goals are met and the way on is to hand in. */
const waitsForPlayer = (graph: QuestGraph, run: QuestRun): boolean => run.readyTick !== undefined
  && questStage(graph, run.stage)?.lines.some(({ trigger }) => trigger.kind === 'handIn' || (trigger.kind === 'choice' && trigger.needsGoals === true)) === true;

/** What the older rows say about a run. Null once it ended without success: the quest can then be taken again, as if it never was. */
export function questRecordFromRun(graph: QuestGraph, run: QuestRun): QuestRecord | null {
  if (run.ending === undefined) {
    return waitsForPlayer(graph, run) ? { state: 'complete', acceptedTick: run.startedTick, completedTick: run.readyTick! } : { state: 'active', acceptedTick: run.startedTick };
  }
  if (questEnding(graph, run.ending)?.outcome !== 'success') return null;
  const ended = run.endedTick ?? run.enteredTick;
  return { state: 'turned_in', acceptedTick: run.startedTick, completedTick: run.readyTick ?? ended, turnedInTick: ended };
}

/** Whether both speak of the same try and the same place in it. If not, a world without stages has written in between. */
export function questRunAgrees(graph: QuestGraph, run: QuestRun, record: QuestRecord): boolean {
  const said = questRecordFromRun(graph, run);
  return said !== null && said.state === record.state && said.acceptedTick === record.acceptedTick;
}

/**
 * Reads a quest that was taken before there were stages: it stands in the first stage, with the counts it began with,
 * and "complete" is that stage with its goals met. A quest that was handed in ended with success.
 */
export function questRunFromRecord(graph: QuestGraph, record: QuestRecord, baselines: Readonly<Record<string, bigint>>): QuestRun {
  const stage = questStage(graph, graph.start), ready = record.state === 'active' ? undefined : record.completedTick ?? record.turnedInTick ?? record.acceptedTick;
  const run: QuestRun = {
    questId: graph.id, run: 1, startedTick: record.acceptedTick, stage: graph.start, enteredTick: record.acceptedTick,
    // A goal that was added since then has no count: the next look opens it.
    goals: Object.fromEntries((stage?.goals ?? []).flatMap(({ id }) => {
      const baseline = baselines[id];
      return baseline === undefined ? [] : [[id, { baseline, ...(ready === undefined ? {} : { doneTick: ready }) }]];
    })),
    watch: {}, road: [], ...(ready === undefined ? {} : { readyTick: ready }),
  };
  if (record.state !== 'turned_in') return run;
  const won = graph.endings.filter(({ outcome }) => outcome === 'success').map(({ id }) => id), line = stage?.lines.find(({ to }) => won.includes(to));
  const ending = line?.to ?? won[0];
  return ending === undefined ? run : { ...run, road: line === undefined ? [] : [line.id], ending, endedTick: record.turnedInTick ?? ready ?? record.acceptedTick };
}

/** Counts the talk in which a quest was just taken, and only that one. The person must be the one spoken to now. */
export function creditQuestTalk(graph: QuestGraph, run: QuestRun, speakerNpcId: bigint, facts: QuestProgressSource): QuestRun {
  let goals = run.goals;
  for (const goal of openQuestGoals(graph, run)) {
    const known = run.goals[goal.id];
    if (goal.kind !== 'talk' || known === undefined || known.doneTick !== undefined) continue;
    const credited = questAcceptBaselines({ id: graph.id, objectives: [goal] }, facts, speakerNpcId)[goal.id];
    if (credited !== undefined && credited < known.baseline) goals = { ...goals, [goal.id]: { ...known, baseline: credited } };
  }
  return goals === run.goals ? run : { ...run, goals };
}
