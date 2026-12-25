import type { QuestConditionContent, QuestContentDefinition, QuestEffectContent, QuestEndingContent, QuestGoalContent, QuestLineContent, QuestStageContent } from '@orchard/sim/quest-engine';
import { ASKED } from './board.js';

/** Every change an author can make to a quest. Each takes a quest and gives back another; names that players' progress hangs on never change. */
type Quest = QuestContentDefinition;
type Rewrite<T> = (was: T) => T;
const replace = <T extends { readonly id: string }>(all: readonly T[], id: string, make: Rewrite<T>): readonly T[] => all.map(entry => entry.id === id ? make(entry) : entry);
/** Without the parts that are undefined: the content has no empty places. */
export function tidy<T extends object>(value: T): T { return Object.fromEntries(Object.entries(value).filter(([, part]) => part !== undefined && !(Array.isArray(part) && part.length === 0))) as T; }
const KEEP_EMPTY = ['goals', 'lines', 'items', 'experience'] as const;
const clean = <T extends object>(value: T): T => ({ ...tidy(value), ...Object.fromEntries(KEEP_EMPTY.filter(key => Array.isArray((value as Record<string, unknown>)[key])).map(key => [key, (value as Record<string, unknown>)[key]])) });

/** Every name in use: goals, lines, stages and endings share one book, so nothing can be mistaken for another. Everybody can read these names, so none is made from a title or a letter that is kept back. */
function names(quest: Quest): Set<string> { return new Set([...quest.stages.flatMap(stage => [stage.id, ...stage.goals.map(({ id }) => id), ...stage.lines.map(({ id }) => id), ...(stage.moments ?? []).map(({ id }) => id), ...(stage.talks ?? []).map(({ id }) => id)]), ...quest.endings.map(({ id }) => id), ...(quest.offer ? [quest.offer.id] : [])]); }
export function freeName(quest: Quest, wish: string): string { const used = names(quest), base = wish.toLowerCase().replace(/[^a-z0-9]+/gu, '_').replace(/^[^a-z]+|_+$/gu, '') || 'part'; if (!used.has(base)) return base; for (let next = 2; ; next += 1) if (!used.has(`${base}_${next}`)) return `${base}_${next}`; }

export const changeQuest = (quest: Quest, part: Partial<Pick<Quest, 'title' | 'summary' | 'giver' | 'prerequisites' | 'onStart' | 'onAbandon' | 'offerWhen'>>): Quest => clean({ ...quest, ...part });
export const changeStage = (quest: Quest, id: string, make: Rewrite<QuestStageContent>): Quest => ({ ...quest, stages: replace(quest.stages, id, was => clean(make(was))) });
export const changeEnding = (quest: Quest, id: string, make: Rewrite<QuestEndingContent>): Quest => ({ ...quest, endings: replace(quest.endings, id, was => clean(make(was))) });
/** What lies on a table for a goal changes with what the goal asks for. */
export function changeGoal(quest: Quest, stage: string, goal: string, make: Rewrite<QuestGoalContent>): Quest {
  const next = changeStage(quest, stage, was => ({ ...was, goals: replace(was.goals, goal, make) })), now = next.stages.find(({ id }) => id === stage)?.goals.find(({ id }) => id === goal); if (now?.kind !== 'collect') return next;
  const lay = (effects: readonly QuestEffectContent[] | undefined) => effects?.map(effect => usesGoal(goal)(effect) && effect.kind === 'placeSurfaceItem' && !now.items.some(({ item }) => item === effect.item) ? { ...effect, item: now.items[0]!.item } : effect);
  return { ...next, ...(next.onStart ? { onStart: lay(next.onStart)! } : {}), stages: next.stages.map(entry => entry.onEnter ? { ...entry, onEnter: lay(entry.onEnter)! } : entry) };
}
export const changeLine = (quest: Quest, line: string, make: Rewrite<QuestLineContent>): Quest => ({ ...quest, stages: quest.stages.map(stage => ({ ...stage, lines: replace(stage.lines, line, was => clean(make(was))) })) });
export const lineOf = (quest: Quest, id: string): { readonly stage: QuestStageContent; readonly line: QuestLineContent } | undefined => { for (const stage of quest.stages) { const line = stage.lines.find(entry => entry.id === id); if (line) return { stage, line }; } return undefined; };

/** Puts a way before the one above it: the first that fits is taken. */
export const raiseLine = (quest: Quest, id: string): Quest => ({ ...quest, stages: quest.stages.map(stage => { const at = stage.lines.findIndex(line => line.id === id); return at < 1 ? stage : { ...stage, lines: [...stage.lines.slice(0, at - 1), stage.lines[at]!, stage.lines[at - 1]!, ...stage.lines.slice(at + 1)] }; }) });

export function addGoal(quest: Quest, stage: string, goal: QuestGoalContent): { readonly quest: Quest; readonly id: string } {
  const id = freeName(quest, goal.id); return { id, quest: changeStage(quest, stage, was => ({ ...was, goals: [...was.goals, { ...goal, id }] })) };
}
const usesGoal = (goal: string) => (effect: QuestEffectContent): boolean => effect.kind === 'placeSurfaceItem' && effect.goal === goal;
/** A thing that was laid on a table for this goal goes with it. */
export function removeGoal(quest: Quest, stage: string, goal: string): Quest {
  const without = (effects: readonly QuestEffectContent[] | undefined) => effects?.filter(effect => !usesGoal(goal)(effect));
  return changeQuest({ ...changeStage(quest, stage, was => ({ ...was, goals: was.goals.filter(({ id }) => id !== goal), ...(was.onEnter ? { onEnter: without(was.onEnter)! } : {}), ...(was.need !== undefined && was.need >= was.goals.length ? { need: undefined as never } : {}) })) }, { ...(quest.onStart ? { onStart: without(quest.onStart)! } : {}) });
}

/** A new stage between this one and where its first way leads. What was asked for at that way, such as handing in, is asked for in the new stage, unless only the stage it is in can ask for it. */
export function insertStage(quest: Quest, after: string, title = 'New stage'): { readonly quest: Quest; readonly id: string } {
  const id = freeName(quest, 'stage');
  if (after === ASKED) { const first: QuestStageContent = { id, title, goals: [], lines: [{ id: freeName(quest, `${id}_done`), to: quest.start, trigger: { kind: 'done' } }] }; return { id, quest: { ...quest, start: id, stages: [first, ...quest.stages.map(stage => named(quest, stage))] } }; }
  const at = quest.stages.findIndex(stage => stage.id === after), was = quest.stages[at]; if (!was) return { quest, id: after };
  const ending = quest.endings.find(({ outcome }) => outcome === 'success') ?? quest.endings[0]!, [way = { id: freeName(quest, `${id}_done`), to: ending.id, trigger: { kind: 'done' } } as QuestLineContent, ...others] = was.lines;
  // An answer, a scene and a clock belong to the stage they are in, so that way stays there and the new stage lies behind it.
  const said = was.talks?.some(({ pages }) => pages.some(({ answers = [] }) => answers.some(({ pulls }) => pulls?.kind === 'handIn'))) === true;
  if (way.trigger.kind !== 'done' && !(way.trigger.kind === 'handIn' && !said)) {
    const behind: QuestStageContent = { id, title, goals: [], lines: [{ id: freeName(quest, `${id}_done`), to: way.to, trigger: { kind: 'done' } }] };
    return { id, quest: { ...quest, stages: [...quest.stages.slice(0, at).map(stage => named(quest, stage)), named(quest, { ...was, lines: [{ ...way, to: id }, ...others] }), behind, ...quest.stages.slice(at + 1).map(stage => named(quest, stage))] } };
  }
  const made: QuestStageContent = { id, title, goals: [], lines: [way] }, on: QuestLineContent = { id: freeName({ ...quest, stages: [...quest.stages, made] }, `${was.id}_done`), to: id, trigger: { kind: 'done' } };
  return { id, quest: { ...quest, stages: [...quest.stages.slice(0, at).map(stage => named(quest, stage)), named(quest, { ...was, lines: [on, ...others] }), made, ...quest.stages.slice(at + 1).map(stage => named(quest, stage))] } };
}
/** A quest with one stage needs no name for it; with two, each has its own. */
const named = (quest: Quest, stage: QuestStageContent): QuestStageContent => ({ ...stage, title: stage.title ?? (quest.stages.length === 1 ? 'First' : quest.title) });

/** Takes a stage out; whoever came to it comes to where it led. The last one cannot go. */
export function removeStage(quest: Quest, id: string): Quest | null {
  const gone = quest.stages.find(stage => stage.id === id), rest = quest.stages.filter(stage => stage.id !== id), to = gone?.lines.find(line => line.to !== id)?.to; if (!gone || rest.length === 0) return null;
  const start = quest.start !== id ? quest.start : rest.find(stage => stage.id === to)?.id ?? rest[0]!.id;
  const next = { ...quest, start, stages: rest.map(stage => ({ ...stage, lines: to === undefined ? stage.lines.filter(line => line.to !== id) : stage.lines.map(line => line.to === id ? { ...line, to } : line) })) };
  return gone.goals.reduce((now, goal) => changeQuest(now, now.onStart ? { onStart: now.onStart.filter(effect => !usesGoal(goal.id)(effect)) } : {}), next as Quest);
}

/** Joins two cards. The start leads to one stage only; a stage gets one more way, which asks for something, because the way it has is open to everybody. */
export function joinStages(quest: Quest, from: string, to: string, asks: QuestConditionContent): { readonly quest: Quest; readonly line: string } | null {
  if (!quest.stages.some(stage => stage.id === to) && !quest.endings.some(ending => ending.id === to)) return null;
  if (from === ASKED) return quest.stages.some(stage => stage.id === to) ? { quest: { ...quest, start: to }, line: ASKED } : null;
  const stage = quest.stages.find(entry => entry.id === from); if (!stage) return null;
  const id = freeName(quest, `${from}_to_${to}`), line: QuestLineContent = { id, to, trigger: { kind: stage.lines.some(entry => entry.trigger.kind === 'handIn') ? 'handIn' : 'done' }, ...(stage.lines.length ? { conditions: [asks] } : {}) };
  // The first way that fits is taken, so one that asks for something stands above one that does not.
  return { line: id, quest: changeStage(quest, from, was => ({ ...was, lines: [line, ...was.lines] })) };
}
export const removeLine = (quest: Quest, id: string): Quest => ({ ...quest, stages: quest.stages.map(stage => ({ ...stage, lines: stage.lines.filter(line => line.id !== id) })) });

export function addEnding(quest: Quest, title: string, outcome: QuestEndingContent['outcome']): { readonly quest: Quest; readonly id: string } {
  const id = freeName(quest, 'ending'); return { id, quest: { ...quest, endings: [...quest.endings, { id, title, outcome, ...(outcome === 'success' ? { reward: { bronze: 0, experience: [], items: [] } } : {}) }] } };
}
export function removeEnding(quest: Quest, id: string): Quest | null {
  const rest = quest.endings.filter(ending => ending.id !== id), to = rest.find(({ outcome }) => outcome === 'success') ?? rest[0]; if (!to || rest.length === quest.endings.length) return null;
  return { ...quest, endings: rest, stages: quest.stages.map(stage => ({ ...stage, lines: stage.lines.map(line => line.to === id ? { ...line, to: to.id } : line) })) };
}

/** Where something happens: when the quest is taken or dropped, when a stage begins, on a way, or at an ending. */
export type EffectPlace = { readonly at: 'start' | 'drop' } | { readonly at: 'enter' | 'way' | 'ending'; readonly id: string } | { readonly at: 'moment'; readonly stage: string; readonly id: string };
export function effectsAt(quest: Quest, place: EffectPlace): readonly QuestEffectContent[] {
  switch (place.at) {
    case 'start': return quest.onStart ?? []; case 'drop': return quest.onAbandon ?? [];
    case 'enter': return quest.stages.find(({ id }) => id === place.id)?.onEnter ?? []; case 'way': return lineOf(quest, place.id)?.line.effects ?? [];
    case 'ending': return quest.endings.find(({ id }) => id === place.id)?.effects ?? []; case 'moment': return quest.stages.find(({ id }) => id === place.stage)?.moments?.find(({ id }) => id === place.id)?.effects ?? [];
  }
}
export function changeEffects(quest: Quest, place: EffectPlace, effects: readonly QuestEffectContent[]): Quest {
  switch (place.at) {
    case 'start': return changeQuest(quest, { onStart: effects }); case 'drop': return changeQuest(quest, { onAbandon: effects });
    case 'enter': return changeStage(quest, place.id, was => ({ ...was, onEnter: effects })); case 'way': return changeLine(quest, place.id, was => ({ ...was, effects }));
    case 'ending': return changeEnding(quest, place.id, was => ({ ...was, effects }));
    case 'moment': return changeStage(quest, place.stage, was => ({ ...was, moments: (was.moments ?? []).map(moment => moment.id === place.id ? { ...moment, effects } : moment).filter(moment => moment.effects.length > 0) }));
  }
}

/** A quest that can be played at once: talk to the person who asks, and it is done. */
export function newQuest(id: Quest['id'], title: string, giver: Quest['giver'], name: string): Quest {
  return { id, kind: 'quest', schemaVersion: 1, title, summary: 'What the player reads in the quest log.', giver, start: 'first',
    stages: [{ id: 'first', goals: [{ id: 'talk', kind: 'talk', label: `Talk to ${name}`, npcs: [giver], count: 1 }], lines: [{ id: 'hand_in', to: 'done', trigger: { kind: 'handIn' } }] }],
    endings: [{ id: 'done', outcome: 'success', reward: { bronze: 100, experience: [], items: [] } }] };
}
