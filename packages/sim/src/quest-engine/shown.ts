import { parseShownList } from '../content/quest-definition.js';
import { openQuestText, readQuestMark, type QuestWords } from '../content/quest-letters.js';
import { questOwnNpcId, type QuestShown, type QuestShownList } from '../content/quest-shown.js';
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

/** Everybody and everything of one quest that its player sees now. Who appears again under the same name has moved. */
export function questShownNow(graph: QuestGraph, run: QuestRun | null, words: QuestWords): readonly QuestShown[] {
  if (run === null || !questShowsAnything(graph)) return NOBODY;
  const over = run.ending !== undefined, found = new Map<string, QuestShown>();
  if (over && questEnding(graph, run.ending!) === undefined) return NOBODY;
  for (const id of new Set(stagesOf(graph, run))) for (const entry of openQuestShown(questStage(graph, id)?.shows, words)) {
    if (entry.until === 'ever' || (!over && (entry.until === 'quest' || id === run.stage))) found.set(entry.id, entry);
  }
  return [...found.values()];
}
/** Everybody and everything a quest may ever show, for somebody who is gone while they still speak. */
export const questShownAtAll = ({ stages }: QuestGraph, words: QuestWords): readonly QuestShown[] => stages.flatMap(({ shows }) => openQuestShown(shows, words));
/** One of them by the number it has in the world. */
export const questShownAs = (graph: QuestGraph, shown: readonly QuestShown[], npcId: bigint): QuestShown | undefined => shown.find(({ id }) => questOwnNpcId(graph.id, id) === npcId);

/** Whether pressing the key beside it does anything in this stage. A person with a greeting can always be spoken to. */
export function questShownAnswers(graph: QuestGraph, run: QuestRun, entry: QuestShown): boolean {
  if (entry.kind === 'person' && entry.greeting !== undefined) return true;
  const npcId = questOwnNpcId(graph.id, entry.id);
  return run.ending === undefined && questStage(graph, run.stage)?.talks?.some((talk) => talk.npcId === npcId) === true && (entry.kind === 'person' || entry.line !== undefined);
}
