import { questConditionsMet, type QuestFacts } from './conditions.js';
import { chooseInQuest, handInQuest, questGoalsMet, type QuestRefusal, type QuestRun, type QuestStep } from './engine.js';
import { handsInByItself } from './playable.js';
import { questObjectiveProgress } from '../quests.js';
import { openQuestGoals, runtimeQuestGraph } from './record.js';
import { questStage, type QuestGraph, type QuestStage, type QuestTalk, type QuestTalkAnswer } from './model.js';

/**
 * Talk that belongs to a quest. It is written beside the stage and stands in the person's own menu while the stage
 * lasts, so nobody edits what a person says to everybody. Design: wiki `Roadmap/Quest System`, "Talk".
 */
export interface QuestTalkPlace {
  readonly graph: QuestGraph;
  /** Null for a player who is not in the quest. */
  readonly run: QuestRun | null;
  /** Whether the quest can be taken now. */
  readonly offered: boolean;
  /** Believes what the run says of its goals. For a screen, which does not know everything the world knows. */
  readonly trusted?: boolean;
}
export interface QuestTalkOpening { readonly talk: QuestTalk; readonly label: string; /** `?` for somebody who waits, `!` for a new quest. */ readonly sign?: 'offer' | 'complete' }
export interface QuestAnswerShown {
  readonly id: string;
  readonly label: string;
  readonly tone?: 'accept' | 'decline';
  /** Why it cannot be given yet. */
  readonly lacks?: string;
  /** It decides between ways of the quest. */
  readonly final?: true;
}
export interface QuestPageShown { readonly speaker?: string; readonly body: string; readonly answers: readonly QuestAnswerShown[] }

const runs = (run: QuestRun | null): run is QuestRun => run !== null && run.ending === undefined;
const works = ({ pulls, effects }: QuestTalkAnswer): boolean => pulls !== undefined || (effects?.length ?? 0) > 0;
const saidKey = (talk: QuestTalk, page: string, answer: string): string => `${talk.id}/${page}/${answer}`;

/** A talk by its name, with the stage it belongs to. The offer belongs to none. */
export function findQuestTalk(graph: QuestGraph, id: string): { readonly talk: QuestTalk; readonly stage?: QuestStage } | null {
  if (graph.offer?.id === id) return { talk: graph.offer };
  for (const stage of graph.stages) { const talk = stage.talks?.find((entry) => entry.id === id); if (talk !== undefined) return { talk, stage }; }
  return null;
}

/** What people have to say about this quest now, with `npcId` only that person. */
export function openQuestTalks(place: QuestTalkPlace, facts: QuestFacts, npcId?: bigint): readonly QuestTalkOpening[] {
  const { graph, run, offered } = place;
  const mine = (talk: QuestTalk): boolean => (npcId === undefined || talk.npcId === npcId) && questConditionsMet(talk.conditions, facts);
  const opening = (talk: QuestTalk, sign?: QuestTalkOpening['sign']): QuestTalkOpening => ({ talk, label: talk.label ?? graph.title, ...(sign === undefined ? {} : { sign }) });
  if (!runs(run)) return offered && graph.offer !== undefined && mine(graph.offer) ? [opening(graph.offer, 'offer')] : [];
  const talks = questStage(graph, run.stage)?.talks?.filter(mine) ?? [];
  if (talks.length === 0) return [];
  const ways = waysNow(place, facts), met = ways?.met === true;
  return talks.filter(({ goals }) => goals === undefined || (goals === 'done') === met)
    // Somebody waits for the player when an answer of theirs does something that can be done now.
    .map((talk) => opening(talk, talk.pages.some((page) => page.answers.some((answer) => works(answer) && stateOf(place, talk, page.id, answer, facts, ways) === 'open')) ? 'complete' : undefined));
}

/** What a player can hand to this person now, for goals that take it in parts. `left` is what the goal still needs. */
export interface QuestGift { readonly goalId: string; readonly itemKind: string; readonly count: number; readonly left: number; /** All players fill it together. */ readonly store?: string }
export function openQuestGifts(graph: QuestGraph, run: QuestRun | null, npcId: bigint, facts: Pick<QuestFacts, 'statistic' | 'itemCount'>): readonly QuestGift[] {
  return !runs(run) ? [] : openQuestGoals(graph, run).flatMap((goal): QuestGift[] => {
    if (goal.kind !== 'give' || !goal.npcIds.includes(npcId) || run.goals[goal.id]!.doneTick !== undefined) return [];
    const given = Number(questObjectiveProgress(graph, goal, run.goals[goal.id]!.baseline, facts).components[0]!.current), left = goal.count - given, count = Math.min(left, facts.itemCount(goal.itemKind));
    return count > 0 ? [{ goalId: goal.id, itemKind: goal.itemKind, count, left, ...(goal.store === undefined ? {} : { store: goal.store }) }] : [];
  });
}

interface Ways { readonly met: boolean; readonly handIn: boolean; readonly choices: ReadonlySet<string> }
/** What the stage the player is in waits for, and whether it can be done now. */
function waysNow({ graph, run, trusted }: QuestTalkPlace, facts: QuestFacts): Ways | null {
  const stage = runs(run) ? questStage(graph, run.stage) : undefined;
  if (!runs(run) || stage === undefined) return null;
  const met = trusted === true ? run.readyTick !== undefined : questGoalsMet(graph, run, facts), open = stage.lines.filter(({ conditions }) => questConditionsMet(conditions, facts));
  return { met, handIn: met && open.some(({ trigger }) => trigger.kind === 'handIn'), choices: new Set(open.flatMap(({ trigger }) => trigger.kind === 'choice' && (met || trigger.needsGoals !== true) ? [trigger.choiceId] : [])) };
}

/** Whether a player can give an answer, sees only why not, or does not see it. */
function stateOf({ graph, run, offered }: QuestTalkPlace, talk: QuestTalk, page: string, answer: QuestTalkAnswer, facts: QuestFacts, ways: Ways | null): 'open' | 'lacks' | 'gone' {
  const { pulls } = answer;
  let fits = questConditionsMet(answer.conditions, facts);
  if (pulls?.kind === 'accept') { if (runs(run) || !offered) return 'gone'; } else if (works(answer)) {
    // The talk of a stage may go on after the quest has moved, but it can no longer do anything.
    if (!runs(run) || questStage(graph, run.stage)?.talks?.includes(talk) !== true || run.said?.includes(saidKey(talk, page, answer.id)) === true) return 'gone';
    if (pulls?.kind === 'handIn') fits &&= ways?.handIn === true;
    else if (pulls?.kind === 'choice') fits &&= ways?.choices.has(pulls.choiceId) === true;
  }
  return fits ? 'open' : answer.lacks === undefined ? 'gone' : 'lacks';
}

/** An answer after which another way of the quest is closed. It is marked, and never says what will follow. */
export function questAnswerDecides(stage: QuestStage | undefined, { pulls }: QuestTalkAnswer): boolean {
  if (pulls?.kind !== 'choice' || stage === undefined) return false;
  const ways = new Set(stage.lines.filter(({ trigger }) => trigger.kind === 'choice').map(({ to }) => to));
  return ways.size > 1 && stage.lines.some(({ trigger, to }) => trigger.kind === 'choice' && trigger.choiceId === pulls.choiceId && to !== stage.id);
}

/** One page as this player sees it now. Null when it is not there. */
export function questTalkPage(place: QuestTalkPlace, talkId: string, pageId: string, facts: QuestFacts): QuestPageShown | null {
  const found = findQuestTalk(place.graph, talkId), page = found?.talk.pages.find(({ id }) => id === pageId);
  if (found === null || page === undefined) return null;
  const ways = waysNow(place, facts);
  return {
    ...(page.speaker === undefined ? {} : { speaker: page.speaker }), body: page.variants?.find(({ conditions }) => questConditionsMet(conditions, facts))?.body ?? page.body,
    answers: page.answers.flatMap((answer): QuestAnswerShown[] => {
      const state = stateOf(place, found.talk, page.id, answer, facts, ways);
      return state === 'gone' ? [] : [{
        id: answer.id, label: answer.label, ...(answer.tone === undefined ? {} : { tone: answer.tone }),
        ...(state === 'lacks' ? { lacks: answer.lacks! } : questAnswerDecides(found.stage, answer) ? { final: true } : {}),
      }];
    }),
  };
}

export type QuestTalkAnswered =
  | { readonly ok: true; /** A page of the same talk, the person's menu, or the end. */ readonly to: string | null; readonly accept?: true; readonly step?: QuestStep }
  | { readonly ok: false; readonly reason: QuestRefusal | 'quest_answer_unavailable' };

/** The player says something. What they were shown is never trusted: everything is looked at again. */
export function answerInQuestTalk(place: QuestTalkPlace, talkId: string, pageId: string, answerId: string, facts: QuestFacts, tick: bigint): QuestTalkAnswered {
  const { graph, run } = place, talk = findQuestTalk(graph, talkId)?.talk, answer = talk?.pages.find(({ id }) => id === pageId)?.answers.find(({ id }) => id === answerId);
  if (talk === undefined || answer === undefined || stateOf(place, talk, pageId, answer, facts, waysNow(place, facts)) !== 'open') return { ok: false, reason: 'quest_answer_unavailable' };
  const to = answer.to ?? null, { pulls, effects = [] } = answer;
  if (pulls?.kind === 'accept') return { ok: true, to, accept: true };
  if (pulls === undefined) {
    if (effects.length === 0 || run === null) return { ok: true, to };
    return { ok: true, to, step: { run: { ...run, said: [...run.said ?? [], saidKey(talk, pageId, answerId)] }, changes: [], effects, again: true } };
  }
  const moved = pulls.kind === 'handIn' ? handInQuest(graph, run!, facts, tick) : chooseInQuest(graph, run!, pulls.choiceId, facts, tick);
  return moved.ok ? { ok: true, to, step: { ...moved.step, effects: [...effects, ...moved.step.effects] } } : moved;
}

/** What a screen knows of the player's quests. */
export interface QuestSignPlayer {
  /** Undefined for a quest that is not taken. */
  readonly state: (questId: string) => string | undefined;
  readonly run: (questId: string) => QuestRun | null;
  readonly facts: QuestFacts;
}
/** The one sign over a person's head: `complete` for somebody who waits for the player, before `offer` for a new quest. */
export function questSignOver(registry: Parameters<typeof runtimeQuestGraph>[0], npcId: bigint, player: QuestSignPlayer): 'offer' | 'complete' | null {
  let offer = false;
  for (const { id } of registry.quests.values()) {
    const questId = id.slice('quest:'.length), graph = runtimeQuestGraph(registry, questId);
    if (graph === null) continue;
    const state = player.state(questId);
    if (state === undefined) {
      offer ||= (graph.offer?.npcId ?? graph.giverNpcId) === npcId && graph.prerequisiteQuestIds?.every((before) => player.state(before) === 'turned_in') !== false && questConditionsMet(graph.offerWhen, player.facts);
    } else if (state !== 'turned_in') {
      const run = player.run(questId), stage = questStage(graph, run?.stage ?? graph.start);
      if (state === 'complete' && graph.giverNpcId === npcId && (stage === undefined || !handsInByItself(stage))) return 'complete';
      if (openQuestGifts(graph, run, npcId, player.facts).length > 0) return 'complete';
      if (stage?.talks?.some((talk) => talk.npcId === npcId) === true && openQuestTalks({ graph, run, offered: false, trusted: true }, player.facts, npcId).some(({ sign }) => sign === 'complete')) return 'complete';
    }
  }
  return offer ? 'offer' : null;
}

/** A page of a talk as one name, for the row that says who a player speaks with. */
const PREFIX = 'quest/';
export const questTalkNode = (questId: string, talkId: string, pageId?: string): string => `${PREFIX}${questId}/${talkId}${pageId === undefined ? '' : `/${pageId}`}`;
export function readQuestTalkNode(node: string): { readonly questId: string; readonly talkId: string; readonly pageId?: string } | null {
  const [questId, talkId, pageId, more] = node.startsWith(PREFIX) ? node.slice(PREFIX.length).split('/') : [];
  return !questId || !talkId || more !== undefined ? null : { questId, talkId, ...(pageId === undefined ? {} : { pageId }) };
}
