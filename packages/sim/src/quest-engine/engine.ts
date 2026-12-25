import { QUEST_OWN_COUNTER, questAcceptBaselines, questCounterKey, questObjectiveProgress, type QuestObjectiveProgress } from '../quests.js';
import { questConditionMet, questConditionsMet, type QuestFacts } from './conditions.js';
import {
  MAX_QUEST_STEPS_PER_EVENT, questEnding, questStage,
  type QuestCondition, type QuestCounter, type QuestEffect, type QuestEnding, type QuestGoal, type QuestGraph, type QuestLine, type QuestStage,
} from './model.js';

export interface QuestGoalRun {
  /** The counter when the goal opened. Held goals keep 0. */
  readonly baseline: bigint;
  readonly doneTick?: bigint;
  /** For work on different days: how many days count so far, the day looked at last, whether it counts already, and where the counter stood. */
  readonly days?: { readonly count: number; readonly day: number; readonly counted: boolean; readonly from: bigint; readonly seen: bigint };
}

/** One player in one quest. Plain data: the authority stores it, the engine never does. */
export interface QuestRun {
  readonly questId: string;
  /** Counts how often this quest was begun, from 1. */
  readonly run: number;
  readonly startedTick: bigint;
  readonly stage: string;
  readonly enteredTick: bigint;
  /** Set while the goals of the stage are met. A held goal can clear it again. */
  readonly readyTick?: bigint;
  /** Either a tick the stage runs out at, or, while the clock is stopped, what was left. */
  readonly clock?: { readonly dueTick: bigint } | { readonly remainingTicks: bigint };
  /** Goals that are open or done. A goal missing here has not opened yet. */
  readonly goals: Readonly<Record<string, QuestGoalRun>>;
  /** Counters of the "something happened" lines when the stage began. */
  readonly watch: Readonly<Record<string, bigint>>;
  /** Answers of this stage that did something and are gone now. */
  readonly said?: readonly string[];
  /** Every line taken, oldest first: the road the log shows. */
  readonly road: readonly string[];
  readonly ending?: string;
  readonly endedTick?: bigint;
}

export type QuestChange =
  | { readonly kind: 'started' }
  | { readonly kind: 'goalDone'; readonly stage: string; readonly goalId: string }
  | { readonly kind: 'ready' | 'notReady'; readonly stage: string }
  | { readonly kind: 'stage'; readonly from: string; readonly to: string; readonly line: string }
  | { readonly kind: 'ended'; readonly ending: string; readonly outcome: QuestEnding['outcome']; readonly line: string };

export interface QuestStep {
  readonly run: QuestRun;
  readonly changes: readonly QuestChange[];
  /** To be applied by the authority, in this order and in the same transaction as the new run. */
  readonly effects: readonly QuestEffect[];
  /** A stage was passed: apply the effects, then look again, because they may already meet the next goals. */
  readonly again: boolean;
}

export type QuestRefusal =
  | 'quest_ended' | 'quest_choice_unknown' | 'quest_objectives_incomplete' | 'quest_reward_choice_required'
  | 'quest_reward_choice_unknown' | 'quest_stage_missing';
export type QuestAnswer = { readonly ok: true; readonly step: QuestStep } | { readonly ok: false; readonly reason: QuestRefusal };

const COUNTED = new Set(['talk', 'action', 'statistic', 'location', 'give', 'work', 'stay', 'days']);

type DaysGoal = Extract<QuestGoal, { readonly kind: 'days' }>;
/** Brings the count of days up to now. Without a real day from the authority nothing counts. */
function daysNow(goal: DaysGoal, known: QuestGoalRun['days'], facts: QuestFacts): QuestGoalRun['days'] {
  if (facts.day === undefined) return known;
  const value = facts.statistic(goal.counter.statisticKind, goal.counter.subjectKind);
  // What happened since the last look belongs to the day of this look: every event looks at once.
  const today = known === undefined ? { count: 0, day: facts.day, counted: false, from: value, seen: value }
    : known.day === facts.day ? known : { count: known.count, day: facts.day, counted: false, from: known.seen, seen: known.seen };
  const counts = !today.counted && value - today.from >= BigInt(goal.perDay);
  return counts ? { ...today, count: today.count + 1, counted: true, seen: value } : today.seen === value && today === known ? known : { ...today, seen: value };
}

function goalProgress(graph: QuestGraph, goal: QuestGoal, known: Pick<QuestGoalRun, 'baseline' | 'days'>, facts: QuestFacts): QuestObjectiveProgress {
  if (goal.kind === 'days') {
    const count = Math.min(known.days?.count ?? 0, goal.days);
    return { complete: count >= goal.days, components: [{ label: goal.label, current: BigInt(count), target: BigInt(goal.days) }] };
  }
  if (goal.kind !== 'condition') return questObjectiveProgress(graph, goal, known.baseline, facts);
  const complete = questConditionMet(goal.when, facts);
  return { complete, components: [{ label: goal.label, current: complete ? 1n : 0n, target: 1n }] };
}

const baselineOf = (graph: QuestGraph, goal: QuestGoal, facts: QuestFacts, speakerNpcId?: bigint): bigint => (
  goal.kind === 'condition' || goal.kind === 'days' ? 0n : questAcceptBaselines({ id: graph.id, objectives: [goal] }, facts, speakerNpcId)[goal.id] ?? 0n
);
/** A goal the moment it opens. */
const opened = (graph: QuestGraph, goal: QuestGoal, facts: QuestFacts, speakerNpcId?: bigint): QuestGoalRun => {
  const days = goal.kind === 'days' ? daysNow(goal, undefined, facts) : undefined;
  return { baseline: baselineOf(graph, goal, facts, speakerNpcId), ...(days === undefined ? {} : { days }) };
};
/** What a line that waits for something to happen looks at. One that asks where has a count of its own, like such a goal. */
export const questLineCounter = (questId: string, id: string, { counter, place }: Extract<QuestLine['trigger'], { readonly kind: 'event' }>): QuestCounter => (
  place === undefined ? counter : { statisticKind: QUEST_OWN_COUNTER, subjectKind: `${questId}:line:${id}` }
);
const lineCount = (questId: string, { id, trigger }: QuestLine, facts: QuestFacts): bigint => {
  if (trigger.kind !== 'event') return 0n;
  const { statisticKind, subjectKind } = questLineCounter(questId, id, trigger);
  return facts.statistic(statisticKind, subjectKind);
};

/** Opens what may be open, forgets goals that were edited away, and marks what is done now. */
function lookAtGoals(graph: QuestGraph, stage: QuestStage, was: QuestRun['goals'], facts: QuestFacts, tick: bigint, speakerNpcId?: bigint) {
  const goals: Record<string, QuestGoalRun> = {}, doneNow: string[] = [];
  let waiting = false;
  for (const goal of stage.goals) {
    const known = was[goal.id];
    if (known === undefined && waiting) continue;
    const before = known ?? opened(graph, goal, facts, speakerNpcId), days = goal.kind === 'days' ? daysNow(goal, before.days, facts) : undefined;
    const now = { baseline: before.baseline, ...(days === undefined ? {} : { days }) };
    const keeps = goal.sticky === true || stage.ordered === true;
    const complete = (keeps && known?.doneTick !== undefined) || goalProgress(graph, goal, now, facts).complete;
    if (complete && known?.doneTick === undefined) doneNow.push(goal.id);
    goals[goal.id] = complete ? { ...now, doneTick: known?.doneTick ?? tick } : now;
    if (!complete && stage.ordered === true && goal.optional !== true) waiting = true;
  }
  const required = stage.goals.filter((goal) => goal.optional !== true);
  const done = required.filter((goal) => goals[goal.id]?.doneTick !== undefined).length;
  return { goals, doneNow, met: done >= Math.min(stage.need ?? required.length, required.length) };
}

function enter(graph: QuestGraph, stage: QuestStage, facts: QuestFacts, tick: bigint, speakerNpcId?: bigint): Pick<QuestRun, 'stage' | 'enteredTick' | 'goals' | 'watch' | 'clock'> {
  const open: Record<string, QuestGoalRun> = {};
  for (const goal of stage.goals) {
    open[goal.id] = opened(graph, goal, facts, speakerNpcId);
    if (stage.ordered === true && goal.optional !== true) break;
  }
  return {
    stage: stage.id, enteredTick: tick, goals: open,
    watch: Object.fromEntries(stage.lines.filter((line) => line.trigger.kind === 'event').map((line) => [line.id, lineCount(graph.id, line, facts)])),
    ...(stage.clockTicks === undefined ? {} : { clock: { dueTick: tick + BigInt(stage.clockTicks) } }),
  };
}

/** Begins a quest. `speakerNpcId` counts the talk in which it was accepted, and only that one. */
export function startQuest(graph: QuestGraph, facts: QuestFacts, tick: bigint, options: { readonly speakerNpcId?: bigint; readonly run?: number } = {}): QuestStep {
  const stage = questStage(graph, graph.start);
  if (stage === undefined) throw new Error(`quest ${graph.id} has no stage ${graph.start}`);
  return {
    run: { questId: graph.id, run: options.run ?? 1, startedTick: tick, road: [], ...enter(graph, stage, facts, tick, options.speakerNpcId) },
    changes: [{ kind: 'started' }], effects: [...graph.onStart ?? [], ...stage.onEnter ?? []], again: true,
  };
}

function take(graph: QuestGraph, run: QuestRun, line: QuestLine, facts: QuestFacts, tick: bigint, before: readonly QuestChange[], option?: string): QuestStep {
  const road = [...run.road, line.id], base = { questId: run.questId, run: run.run, startedTick: run.startedTick, road };
  const stage = questStage(graph, line.to);
  if (stage !== undefined) return {
    run: { ...base, ...enter(graph, stage, facts, tick) },
    changes: [...before, { kind: 'stage', from: run.stage, to: stage.id, line: line.id }],
    effects: [...line.effects ?? [], ...stage.onEnter ?? []], again: true,
  };
  const ending = questEnding(graph, line.to);
  if (ending === undefined) throw new Error(`quest ${graph.id}: line ${line.id} leads to unknown ${line.to}`);
  const chosen = ending.chooseOne?.find((entry) => entry.id === option);
  return {
    run: { ...base, stage: run.stage, enteredTick: run.enteredTick, goals: run.goals, watch: {}, ...(run.readyTick === undefined ? {} : { readyTick: run.readyTick }), ending: ending.id, endedTick: tick },
    changes: [...before, { kind: 'ended', ending: ending.id, outcome: ending.outcome, line: line.id }],
    effects: [
      ...line.effects ?? [],
      ...(ending.reward === undefined ? [] : [{ kind: 'reward', reward: ending.reward } as const]),
      ...(chosen === undefined ? [] : [{ kind: 'reward', reward: chosen.reward } as const]),
      ...(ending.chooseOne === undefined || chosen !== undefined ? [] : [{ kind: 'offerReward', options: ending.chooseOne } as const]),
      ...ending.effects ?? [],
    ],
    again: false,
  };
}

/** Looks at the current stage. Null when the content no longer has it. */
function look(graph: QuestGraph, run: QuestRun, facts: QuestFacts, tick: bigint, speakerNpcId?: bigint) {
  const stage = questStage(graph, run.stage);
  if (stage === undefined) return null;
  const { goals, doneNow, met } = lookAtGoals(graph, stage, run.goals, facts, tick, speakerNpcId);
  const changes: QuestChange[] = doneNow.map((goalId) => ({ kind: 'goalDone', stage: stage.id, goalId }));
  if (met && run.readyTick === undefined) changes.push({ kind: 'ready', stage: stage.id });
  if (!met && run.readyTick !== undefined) changes.push({ kind: 'notReady', stage: stage.id });
  const watch = Object.fromEntries(stage.lines.filter((line) => line.trigger.kind === 'event').map((line) => [line.id, run.watch[line.id] ?? lineCount(graph.id, line, facts)]));
  // A clock added to a stage later starts now; one that was removed is gone.
  const clock = stage.clockTicks === undefined ? undefined : run.clock ?? { dueTick: tick + BigInt(stage.clockTicks) };
  const next: QuestRun = {
    questId: run.questId, run: run.run, startedTick: run.startedTick, stage: run.stage, enteredTick: run.enteredTick, road: run.road, goals, watch, ...(run.said === undefined ? {} : { said: run.said }),
    ...(met ? { readyTick: run.readyTick ?? tick } : {}), ...(clock === undefined ? {} : { clock }),
  };
  return { stage, next, changes, met };
}

const sameLook = (a: QuestRun, b: QuestRun): boolean => {
  const goals = Object.keys(b.goals), lines = Object.keys(b.watch);
  return a.clock === b.clock && goals.length === Object.keys(a.goals).length && lines.length === Object.keys(a.watch).length
    && goals.every((id) => { const x = a.goals[id], y = b.goals[id]; return x !== undefined && x.doneTick === y?.doneTick && x.days === y?.days; })
    && lines.every((id) => a.watch[id] !== undefined);
};

/** The author took away the stage this player was in: they go on from the last stage of their road that is still there, or from the first. Nothing is given or taken again. */
function backOnTheRoad(graph: QuestGraph, run: QuestRun, facts: QuestFacts, tick: bigint): QuestStep | null {
  const lines = new Map(graph.stages.flatMap((entry) => entry.lines).map(({ id, to }) => [id, to]));
  const been = [graph.start, ...run.road.map((id) => lines.get(id) ?? '')].reverse(), stage = been.map((id) => questStage(graph, id)).find((entry) => entry !== undefined);
  return stage === undefined ? null : {
    run: { questId: run.questId, run: run.run, startedTick: run.startedTick, road: run.road, ...enter(graph, stage, facts, tick) },
    changes: [{ kind: 'stage', from: run.stage, to: stage.id, line: run.road.at(-1) ?? '' }], effects: [], again: true,
  };
}

/**
 * Looks at a running quest after something changed, and takes at most one line. Goals added to a live quest count from
 * now; goals removed from it are forgotten.
 */
export function refreshQuest(graph: QuestGraph, run: QuestRun, facts: QuestFacts, tick: bigint): QuestStep {
  const still: QuestStep = { run, changes: [], effects: [], again: false };
  if (run.ending !== undefined) return still;
  const seen = look(graph, run, facts, tick);
  if (seen === null) return backOnTheRoad(graph, run, facts, tick) ?? still;
  const { stage, next, changes, met } = seen;
  const line = stage.lines.find((entry) => {
    const { id, trigger, conditions } = entry, pulled = trigger.kind === 'done' ? met
      : trigger.kind === 'when' ? true
        : trigger.kind === 'timeout' ? next.clock !== undefined && 'dueTick' in next.clock && tick >= next.clock.dueTick
          : trigger.kind === 'event' ? lineCount(graph.id, entry, facts) - (next.watch[id] ?? 0n) >= BigInt(trigger.count)
            : false;
    return pulled && questConditionsMet(conditions, facts);
  });
  if (line !== undefined) return take(graph, next, line, facts, tick, changes);
  return changes.length === 0 && sameLook(run, next) ? still : { run: next, changes, effects: [], again: false };
}

/** The answers a player can give now, for the talk and the log. */
export function openQuestChoices(graph: QuestGraph, run: QuestRun, facts: QuestFacts): readonly string[] {
  if (run.ending !== undefined) return [];
  const seen = look(graph, run, facts, run.enteredTick);
  if (seen === null) return [];
  return seen.stage.lines.flatMap(({ trigger, conditions }) => (
    trigger.kind === 'choice' && (trigger.needsGoals !== true || seen.met) && questConditionsMet(conditions, facts) ? [trigger.choiceId] : []
  ));
}

/** Whether the goals of the stage are met now. */
export const questGoalsMet = (graph: QuestGraph, run: QuestRun, facts: QuestFacts): boolean => run.ending === undefined && look(graph, run, facts, run.enteredTick)?.met === true;

function answer(graph: QuestGraph, run: QuestRun, facts: QuestFacts, tick: bigint, matches: (line: QuestLine) => boolean, option?: string): QuestAnswer {
  if (run.ending !== undefined) return { ok: false, reason: 'quest_ended' };
  const seen = look(graph, run, facts, tick);
  if (seen === null) return { ok: false, reason: 'quest_stage_missing' };
  const candidates = seen.stage.lines.filter(matches);
  if (candidates.length === 0) return { ok: false, reason: 'quest_choice_unknown' };
  const line = candidates.find(({ trigger, conditions }) => (
    ((trigger.kind === 'choice' && trigger.needsGoals !== true) || seen.met) && questConditionsMet(conditions, facts)
  ));
  if (line === undefined) return { ok: false, reason: seen.met ? 'quest_choice_unknown' : 'quest_objectives_incomplete' };
  const options = questEnding(graph, line.to)?.chooseOne;
  if (options !== undefined) {
    if (option === undefined) return { ok: false, reason: 'quest_reward_choice_required' };
    if (!options.some((entry) => entry.id === option)) return { ok: false, reason: 'quest_reward_choice_unknown' };
  }
  return { ok: true, step: take(graph, seen.next, line, facts, tick, seen.changes, option) };
}

/** An answer that decides where the quest goes. */
export const chooseInQuest = (graph: QuestGraph, run: QuestRun, choiceId: string, facts: QuestFacts, tick: bigint, option?: string): QuestAnswer =>
  answer(graph, run, facts, tick, (line) => line.trigger.kind === 'choice' && line.trigger.choiceId === choiceId, option);
/** Hands in what the stage asked for. Everything is looked at again now; an earlier "ready" is never trusted. */
export const handInQuest = (graph: QuestGraph, run: QuestRun, facts: QuestFacts, tick: bigint, option?: string): QuestAnswer =>
  answer(graph, run, facts, tick, (line) => line.trigger.kind === 'handIn', option);

/**
 * The scene of the stage is over. `ends` is what its last step says, if it says anything. Goals are not asked for. Null:
 * no way of the stage listens for this end, so the quest stays where it is.
 */
export function endSceneInQuest(graph: QuestGraph, run: QuestRun, ends: string | undefined, facts: QuestFacts, tick: bigint): QuestStep | null {
  const seen = run.ending === undefined ? look(graph, run, facts, tick) : null;
  const line = seen?.stage.lines.find(({ trigger, conditions }) => trigger.kind === 'scene' && (trigger.ends === undefined || trigger.ends === ends) && questConditionsMet(conditions, facts));
  return seen === null || line === undefined ? null : take(graph, seen.next, line, facts, tick, seen.changes);
}

/** What dropping a quest gives back. The run itself is thrown away by the authority. */
export const abandonQuestEffects = (graph: QuestGraph): readonly QuestEffect[] => graph.onAbandon ?? [];

/** Stops the clock when the player leaves the game. Dates and times of day are not clocks and go on. */
export function pauseQuestClock(run: QuestRun, tick: bigint): QuestRun {
  if (run.clock === undefined || !('dueTick' in run.clock) || run.ending !== undefined) return run;
  return { ...run, clock: { remainingTicks: run.clock.dueTick > tick ? run.clock.dueTick - tick : 0n } };
}
export function resumeQuestClock(run: QuestRun, tick: bigint): QuestRun {
  return run.clock === undefined || !('remainingTicks' in run.clock) ? run : { ...run, clock: { dueTick: tick + run.clock.remainingTicks } };
}

export interface QuestPast {
  /** Undefined while it is running. */
  readonly outcome?: QuestEnding['outcome'];
  readonly endedTick?: bigint;
  /** The real day it ended on, as the authority counts days. */
  readonly endedDay?: number;
}
export type QuestOffer = 'open' | 'running' | 'done' | 'waiting' | 'prerequisite' | 'condition';

/** Whether a quest can be taken. A failed or open end never closes it for good. */
export function questOffer(graph: QuestGraph, past: QuestPast | null, facts: QuestFacts, now: { readonly tick: bigint; readonly day?: number }): QuestOffer {
  if (past !== null) {
    if (past.outcome === undefined) return 'running';
    if (past.outcome === 'success' && graph.repeat === undefined) return 'done';
    if (graph.repeat?.kind === 'afterTicks' && past.endedTick !== undefined && now.tick < past.endedTick + BigInt(graph.repeat.ticks)) return 'waiting';
    // A failed daily may be tried again the same day; only a finished one waits.
    if (graph.repeat?.kind === 'day' && past.outcome === 'success' && (now.day === undefined || past.endedDay === undefined || now.day <= past.endedDay)) return 'waiting';
  }
  if (graph.prerequisiteQuestIds?.some((questId) => facts.questState?.(questId) !== 'turned_in') === true) return 'prerequisite';
  return questConditionsMet(graph.offerWhen, facts) ? 'open' : 'condition';
}

export interface QuestGoalView {
  readonly goal: QuestGoal;
  readonly state: 'waiting' | 'open' | 'done';
  readonly components: QuestObjectiveProgress['components'];
}
/** The goals of the current stage as the log and the tracker show them. Hidden goals appear once done. */
export function questGoalViews(graph: QuestGraph, run: QuestRun, facts: QuestFacts): readonly QuestGoalView[] {
  const stage = questStage(graph, run.stage);
  if (stage === undefined || run.ending !== undefined) return [];
  return stage.goals.flatMap((goal): QuestGoalView[] => {
    const known = run.goals[goal.id];
    const { complete, components } = goalProgress(graph, goal, known ?? opened(graph, goal, facts), facts);
    const kept = known?.doneTick !== undefined && (goal.sticky === true || stage.ordered === true), done = known !== undefined && (kept || complete);
    if (goal.hidden === true && !done) return [];
    return [{ goal, state: known === undefined ? 'waiting' : done ? 'done' : 'open', components: kept ? components.map((part) => ({ ...part, current: part.target })) : components }];
  });
}

/**
 * What a running quest listens to. The authority keeps one row for each, so an event wakes only the quests that wait
 * for it, and movement looks at places only while a goal asks for one.
 */
export function questTopics(graph: QuestGraph, run: QuestRun): readonly string[] {
  const stage = questStage(graph, run.stage);
  if (run.ending !== undefined) return [];
  // Its stage was taken away: anything at all brings it back on its road.
  if (stage === undefined) return ['stage'];
  const topics = new Set<string>(), counter = (kind: string, subject: string) => topics.add(`statistic:${kind}:${subject}`);
  const facts = (condition: QuestCondition): void => {
    if ('allOf' in condition) condition.allOf.forEach(facts);
    else if ('anyOf' in condition) condition.anyOf.forEach(facts);
    else if ('not' in condition) facts(condition.not);
    else if ('hasItem' in condition) topics.add(`item:${condition.hasItem.itemKind}`);
    else if ('statisticAtLeast' in condition) counter(condition.statisticAtLeast.kind, condition.statisticAtLeast.subject ?? '');
    else if ('inPlace' in condition) topics.add(`place:${condition.inPlace}`);
    else if ('wears' in condition) topics.add('equipment');
    else topics.add(`fact:${Object.keys(condition)[0]}`);
  };
  for (const goal of stage.goals) {
    const known = run.goals[goal.id];
    if (known === undefined || (known.doneTick !== undefined && (COUNTED.has(goal.kind) || goal.sticky === true || stage.ordered === true))) continue;
    if (goal.kind === 'collect') goal.items.forEach((item) => topics.add(`item:${item.itemKind}`));
    else if (goal.kind === 'talk') goal.npcIds.forEach((npcId) => counter('quest_npc_talks', npcId.toString()));
    else if (goal.kind === 'equipment' || goal.kind === 'furnishing') topics.add(goal.kind);
    else if (goal.kind === 'condition') facts(goal.when);
    else if (goal.kind === 'days') counter(goal.counter.statisticKind, goal.counter.subjectKind);
    else { const key = questCounterKey(graph.id, goal); if (key !== null) counter(key.statisticKind, key.subjectKind); }
  }
  for (const { id, trigger, conditions } of stage.lines) {
    if (trigger.kind === 'event') { const of = questLineCounter(graph.id, id, trigger); counter(of.statisticKind, of.subjectKind); }
    if (trigger.kind !== 'choice' && trigger.kind !== 'handIn') conditions?.forEach(facts);
  }
  if (run.clock !== undefined) topics.add('clock');
  return [...topics].sort();
}

/**
 * Carries out a step and everything that follows from it, until the quest rests. `apply` stores the run and carries out
 * the effects; `facts` is read again after it. A quest that still moves after the limit goes on with the next event.
 */
export function settleQuest(
  graph: QuestGraph, before: QuestRun | null, first: QuestStep, facts: () => QuestFacts, tick: bigint, apply: (step: QuestStep) => void,
): QuestRun {
  let step = first, last = before;
  for (let count = 1; ; count += 1) {
    if (step.run !== last) apply(step);
    if (!step.again || count > MAX_QUEST_STEPS_PER_EVENT) return step.run;
    last = step.run;
    step = refreshQuest(graph, step.run, facts(), tick);
  }
}
