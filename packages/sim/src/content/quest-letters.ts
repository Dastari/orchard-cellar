import { serializeContentDefinitionForTransport } from './definitions.js';
import { tellQuestHours, untellQuestHours } from './quest-hours.js';
import { readQuestMark } from './quest-mark.js';
import { questOwnIssues } from './quest-own.js';
import type { QuestSceneWritten } from './quest-scene.js';
import type { QuestShownList } from './quest-shown.js';
import { parseQuestDefinition, parseQuestScene, parseShownList, type QuestContentDefinition, type QuestEffectContent, type QuestTalkContent } from './quest-definition.js';

export { readQuestMark };

/**
 * Letters nobody can read ahead. Design: wiki `Roadmap/Quest System`, "Letters nobody can read ahead".
 *
 * Everybody who plays is sent the whole content, and the repository can be read by anybody. So a quest that has talks of
 * its own travels sealed: in the place of each text stands a mark, and the words lie in a private table of the world.
 * The world opens a text for the player it is shown to, and Studio asks for the words of the quests it edits.
 *
 * A mark names its words by their seal, a fingerprint of all of them, so other words are another definition and old
 * words can still be found when an older revision is put back.
 */
export interface QuestLetters { readonly seal: string; readonly quest: string; readonly words: readonly string[] }
/** The words that belong to a seal, in order. */
export type QuestWords = (seal: string) => readonly string[] | undefined;

/** What is said when a mark has no words. It must not stop the game. */
export const QUEST_WORDS_LOST = 'These words cannot be read.';

const effects = (written: readonly QuestEffectContent[], word: (text: string) => string): readonly QuestEffectContent[] => written.map((effect) => effect.kind === 'say' ? { ...effect, body: word(effect.body) } : effect);
const talk = (written: QuestTalkContent, word: (text: string) => string): QuestTalkContent => ({
  ...written, ...(written.label === undefined ? {} : { label: word(written.label) }),
  pages: written.pages.map((page) => ({
    ...page, ...(page.speaker === undefined ? {} : { speaker: word(page.speaker) }), body: word(page.body),
    ...(page.variants === undefined ? {} : { variants: page.variants.map((variant) => ({ ...variant, body: word(variant.body) })) }),
    ...(page.answers === undefined ? {} : { answers: page.answers.map((answer) => ({
      ...answer, label: word(answer.label), ...(answer.lacks === undefined ? {} : { lacks: word(answer.lacks) }), ...(answer.effects === undefined ? {} : { effects: effects(answer.effects, word) }),
    })) }),
  })),
});

/** People and things that only the player sees are kept back whole: who they are, where they stand and how they look. */
function shown(list: QuestShownList, word: (text: string) => string): QuestShownList {
  const text = word(typeof list === 'string' ? list : JSON.stringify(list));
  return readQuestMark(text) === null ? parseShownList(JSON.parse(text)) : text;
}
/** A scene is kept back whole too: nobody can read ahead. */
function scene(written: QuestSceneWritten, word: (text: string) => string): QuestSceneWritten {
  const text = word(typeof written === 'string' ? written : JSON.stringify(written));
  return readQuestMark(text) === null ? parseQuestScene(JSON.parse(text)) : text;
}

/** The same quest with other words, asked for in a fixed order. The title, the summary and the goals stay: everybody sees them in the log. */
function withWords(quest: QuestContentDefinition, word: (text: string) => string): QuestContentDefinition {
  const titled = <T extends { readonly title?: string; readonly text?: string }>(part: T): T => ({ ...part, ...(part.title === undefined ? {} : { title: word(part.title) }), ...(part.text === undefined ? {} : { text: word(part.text) }) });
  return {
    ...quest, ...(quest.offer === undefined ? {} : { offer: talk(quest.offer, word) }),
    ...(quest.onStart === undefined ? {} : { onStart: effects(quest.onStart, word) }), ...(quest.onAbandon === undefined ? {} : { onAbandon: effects(quest.onAbandon, word) }),
    stages: quest.stages.map((stage) => ({
      ...titled(stage), ...(stage.onEnter === undefined ? {} : { onEnter: effects(stage.onEnter, word) }),
      ...(stage.moments === undefined ? {} : { moments: stage.moments.map((moment) => ({ ...moment, effects: effects(moment.effects, word) })) }),
      ...(stage.talks === undefined ? {} : { talks: stage.talks.map((entry) => talk(entry, word)) }), ...(stage.shows === undefined ? {} : { shows: shown(stage.shows, word) }),
      ...(stage.scene === undefined ? {} : { scene: scene(stage.scene, word) }),
      lines: stage.lines.map((line) => line.effects === undefined ? line : { ...line, effects: effects(line.effects, word) }),
    })),
    endings: quest.endings.map((ending) => ({ ...titled(ending), ...(ending.effects === undefined ? {} : { effects: effects(ending.effects, word) }) })),
  };
}

/** Quests from before talks of their own have nothing that is not said in the open already. */
export const questHasLetters = (quest: QuestContentDefinition): boolean => quest.offer !== undefined || quest.stages.some(({ talks, shows, scene: plays }) => (talks !== undefined && talks.length > 0) || shows !== undefined || plays !== undefined);

/** Every text of a quest that is kept back, as it is written: words or marks. */
export function questWords(quest: QuestContentDefinition): readonly string[] {
  const words: string[] = [];
  withWords(quest, (text) => { words.push(text); return text; });
  return words;
}
/** The seals that must be known to read a quest. */
export const questSeals = (quest: QuestContentDefinition): readonly string[] => [...new Set(questWords(quest).flatMap((text) => readQuestMark(text)?.seal ?? []))];
/** Texts that lie open in a quest that should be sealed. */
export const questOpenWords = (quest: QuestContentDefinition): readonly string[] => questHasLetters(quest) ? questWords(quest).filter((text) => readQuestMark(text) === null) : [];

/** One text as it is said: words stay words, a mark becomes what it stands for. */
export function openQuestText(text: string, words: QuestWords): string | undefined {
  const mark = readQuestMark(text);
  return mark === null ? text : words(mark.seal)?.[mark.index];
}
/** Puts back every word that is known. A mark that nobody knows stays a mark. */
export const openQuest = (quest: QuestContentDefinition, words: QuestWords): QuestContentDefinition => untellQuestHours(withWords(quest, (text) => openQuestText(text, words) ?? text));

function fingerprint(quest: string, words: readonly string[]): string {
  const text = JSON.stringify([quest, words]);
  let low = 0x811c9dc5, high = 0xcbf29ce4;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    low = Math.imul(low ^ code, 0x01000193);
    // The second half reads the same letters in another way, so the two do not fall together.
    high = Math.imul(high ^ code ^ (high >>> 15), 0x5bd1e995);
  }
  return [low, high].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Takes the words out of a quest. Null when it keeps none back. The quest must be open: a mark cannot be sealed again. */
export function sealQuest(quest: QuestContentDefinition): { readonly quest: QuestContentDefinition; readonly letters: QuestLetters } | null {
  if (!questHasLetters(quest)) return null;
  const words = questWords(quest);
  if (words.some((text) => readQuestMark(text) !== null)) throw new Error('quest_words_unknown');
  const seal = fingerprint(quest.id, words);
  let index = 0;
  return { quest: withWords(tellQuestHours(quest), () => `✉${seal}.${index++}`), letters: { seal, quest: quest.id, words } };
}

/** One quest as content rows carry it. */
interface QuestRow { readonly kind: string; readonly json: string }
const written = (quest: QuestContentDefinition): string => serializeContentDefinitionForTransport(quest);

/** Rows with every known word put back. Rows without a mark stay the very same. */
export function openQuestRows<Row extends QuestRow>(rows: readonly Row[], words: QuestWords): readonly Row[] {
  let changed = false;
  const opened = rows.map((row) => {
    if (row.kind !== 'quest' || !row.json.includes('✉')) return row;
    const json = written(openQuest(parseQuestDefinition(row.json), words));
    if (json === row.json) return row;
    changed = true;
    return { ...row, json };
  });
  return changed ? opened : rows;
}

/**
 * Rows on their way into the open: quests are opened with the words that are known already and sealed anew. A mark nobody
 * knows is refused. A quest whose own people do not add up stays open: nobody could see the mistake any more once it is
 * sealed, and the check of the whole content refuses the change set by the same rule.
 */
export function sealQuestRows<Row extends QuestRow>(rows: readonly Row[], words: QuestWords): { readonly rows: readonly Row[]; readonly letters: readonly QuestLetters[] } {
  const letters: QuestLetters[] = [];
  return { letters, rows: rows.map((row) => {
    if (row.kind !== 'quest') return row;
    const quest = openQuest(parseQuestDefinition(row.json), words), sealed = questOwnIssues(quest).length > 0 ? null : sealQuest(quest);
    if (sealed === null) return row;
    letters.push(sealed.letters);
    return { ...row, json: written(sealed.quest) };
  }) };
}
