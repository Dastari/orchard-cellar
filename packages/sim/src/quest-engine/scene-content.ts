import { parseQuestScene } from '../content/quest-definition.js';
import { openQuestText, readQuestMark, type QuestWords } from '../content/quest-letters.js';
import type { QuestScene, QuestSceneWritten } from '../content/quest-scene.js';
import { questConditionsMet, type QuestFacts } from './conditions.js';
import { questCondition } from './content.js';

/** A mark, and the text of a scene that somebody tries, always stand for the same scene, so each is read once. */
const read = new Map<string, QuestScene>();
const KEPT = 64;
function readOnce(key: string, text: () => string | undefined): QuestScene | null {
  const known = read.get(key);
  if (known !== undefined) return known;
  const found = text();
  if (found === undefined || readQuestMark(found) !== null) return null;
  const scene = parseQuestScene(JSON.parse(found));
  if (typeof scene === 'string') return null;
  if (read.size >= KEPT) read.delete(read.keys().next().value!);
  read.set(key, scene);
  return scene;
}
/** The scene of a stage. Null when there is none, or when the words of a sealed one are lost. */
export const openQuestScene = (written: QuestSceneWritten | undefined, words: QuestWords): QuestScene | null =>
  typeof written !== 'string' ? written ?? null : readOnce(written, () => openQuestText(written, words));
/** A scene that was kept as text. */
export const readQuestScene = (text: string): QuestScene | null => readQuestMark(text) === null ? readOnce(text, () => text) : null;

/** Whether a scene that has not begun yet may begin now: at night, in autumn, with a coin in the bag. */
export const questSceneMayBegin = ({ when }: QuestScene, facts: QuestFacts): boolean => questConditionsMet(when?.map(questCondition), facts);
