import { parseShownList } from '../content/quest-definition.js';
import { openQuestText, readQuestMark, type QuestWords } from '../content/quest-letters.js';
import { isQuestFigure, questOwnNpcId, type QuestShown, type QuestShownFigure, type QuestShownList, type QuestShownPerson } from '../content/quest-shown.js';
import type { QuestRun } from './engine.js';
import { questEnding, questStage, type QuestGraph } from './model.js';

const NOBODY: readonly QuestShown[] = [];
/** A mark always stands for the same list, so it is read once. */
const read = new Map<string, readonly QuestShown[]>();
/** The people and things of a stage. Nobody, when the words of a sealed list are lost. */
export function openQuestShown(list: QuestShownList | undefined, words: QuestWords): readonly QuestShown[] {
  if (typeof list !== 'string') return list ?? NOBODY;
  let known = read.get(list);
  if (known === undefined) {
    const text = openQuestText(list, words);
    if (text === undefined || readQuestMark(text) !== null) return NOBODY;
    const opened = parseShownList(JSON.parse(text));
    read.set(list, known = typeof opened === 'string' ? NOBODY : opened);
  }
  return known;
}

/** Whether a quest ever shows anything to its player only. Most do not, and are not looked at again. */
export const questShowsAnything = ({ stages }: QuestGraph): boolean => stages.some(({ shows }) => shows !== undefined);

/** The stages a player has been in, in order, with the one they are in now or were in last. */
function stagesOf(graph: QuestGraph, run: QuestRun): readonly string[] {
  const ways = new Map(graph.stages.flatMap(({ lines }) => lines.map(({ id, to }) => [id, to])));
  return [graph.start, ...run.road.flatMap((line) => { const to = ways.get(line); return to === undefined || questStage(graph, to) === undefined ? [] : [to]; }), ...(run.ending === undefined ? [run.stage] : [])];
}

/** What is left after these stages, in the order they were first in. `now` is the stage that is played, and nothing once the quest is over. */
export function questShownAfter(visited: Iterable<string>, now: string | undefined, shows: (stage: string) => readonly QuestShown[]): readonly QuestShown[] {
  const found = new Map<string, QuestShown>();
  for (const id of new Set(visited)) for (const entry of shows(id)) {
    if (entry.until === 'ever' || (now !== undefined && (entry.until === 'quest' || id === now))) found.set(entry.id, entry);
  }
  return [...found.values()];
}
/** Everything of one quest that its player sees now, or finds different. Who appears again under the same name has moved. */
export function questShownNow(graph: QuestGraph, run: QuestRun | null, words: QuestWords): readonly QuestShown[] {
  if (run === null || !questShowsAnything(graph) || (run.ending !== undefined && questEnding(graph, run.ending) === undefined)) return NOBODY;
  return questShownAfter(stagesOf(graph, run), run.ending === undefined ? run.stage : undefined, (id) => openQuestShown(questStage(graph, id)?.shows, words));
}
/** What they saw while they were in a stage they came through. A talk goes on with whoever began it, even when an answer took them away. */
export function questShownWhile(graph: QuestGraph, run: QuestRun, stage: string, words: QuestWords): readonly QuestShown[] {
  const road = stagesOf(graph, run), last = road.lastIndexOf(stage);
  return last < 0 ? NOBODY : questShownAfter(road.slice(0, last + 1), stage, (id) => openQuestShown(questStage(graph, id)?.shows, words));
}
/** Everybody and everything a quest may ever show, for somebody who is gone while they still speak. */
export const questShownAtAll = ({ stages }: QuestGraph, words: QuestWords): readonly QuestShown[] => stages.flatMap(({ shows }) => openQuestShown(shows, words));
/** One of them by the number it has in the world. */
export const questShownAs = (graph: QuestGraph, shown: readonly QuestShown[], npcId: bigint): QuestShownFigure | undefined => shown.filter(isQuestFigure).find(({ id }) => questOwnNpcId(graph.id, id) === npcId);
/** How a player finds somebody whom everybody sees. More than one quest can have a say: gone for one of them is gone. */
export function questPersonNow(npc: `npc:${string}`, shown: readonly QuestShown[]): QuestPersonNow {
  let gone = false, greeting: string | undefined;
  for (const entry of shown) if (entry.kind === 'npc' && entry.npc === npc) { gone ||= entry.gone === true; greeting = entry.greeting ?? greeting; }
  const standIn = gone ? shown.find((entry): entry is QuestShownPerson => entry.kind === 'person' && entry.standsFor === npc) : undefined;
  return { gone, greeting: gone ? standIn?.greeting : greeting, standIn };
}
export interface QuestPersonNow { readonly gone: boolean; /** What is said first, in place of the usual words. */ readonly greeting: string | undefined; readonly standIn: QuestShownPerson | undefined }

/** Whether pressing the key beside it does anything in this stage. A person with a greeting can always be spoken to. `work`: something of a goal is still to do there. */
export function questShownAnswers(graph: QuestGraph, run: QuestRun, entry: QuestShownFigure, work = false): boolean {
  if (work) return true;
  if (entry.kind === 'person' && entry.greeting !== undefined) return true;
  const npcId = questOwnNpcId(graph.id, entry.id);
  return run.ending === undefined && questStage(graph, run.stage)?.talks?.some((talk) => talk.npcId === npcId) === true && (entry.kind === 'person' || entry.line !== undefined);
}
