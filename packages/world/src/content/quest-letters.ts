import { SenderError, table, t } from 'spacetimedb/server';
import { fillNames, nameReferenceProblems, parseQuestDefinition, type ContentRegistry } from '@orchard/sim';
import { questSeals, sealQuestRows, type QuestWords } from '@orchard/sim/quest-engine';

/**
 * The words of quests with talks of their own. Design: wiki `Roadmap/Quest System`, "Letters nobody can read ahead".
 *
 * Private: `content_definition` is sent to everybody and has only marks. A row is never changed or removed, so a
 * revision that is put back finds its words. The world opens one text for the player it is shown to; Studio asks for
 * the rest with `readQuestLetters`.
 */
export const quest_letters = table({ name: 'quest_letters' }, { seal: t.string().primaryKey(), quest: t.string(), words: t.array(t.string()) });

interface QuestLetterRow { readonly seal: string; readonly quest: string; readonly words: string[] }
interface LettersRead { readonly quest_letters: { readonly seal: { find(seal: string): QuestLetterRow | null } } }
interface Letters extends LettersRead { readonly quest_letters: LettersRead['quest_letters'] & { insert(row: QuestLetterRow): unknown } }

/** A seal always stands for the same words, so they are read once. */
const read = new Map<string, readonly string[]>();
export const questWordsOf = (db: LettersRead): QuestWords => (seal) => {
  let words = read.get(seal);
  if (words === undefined) {
    words = db.quest_letters.seal.find(seal)?.words;
    if (words !== undefined) read.set(seal, words);
  }
  return words;
};

/** The same words with the names of today in them. They are kept with references, so a new name reaches old letters as well. */
export const shownQuestWords = (words: QuestWords, registry: Pick<ContentRegistry, 'definitions'>): QuestWords => (seal) => {
  const written = words(seal);
  if (written === undefined || !written.some((text) => text.includes('{'))) return written;
  let known = shown.get(registry);
  if (known === undefined) shown.set(registry, known = new Map());
  let filled = known.get(seal);
  if (filled === undefined) known.set(seal, filled = written.map((text) => fillNames(text, registry.definitions)));
  return filled;
};
const shown = new WeakMap<object, Map<string, readonly string[]>>();

/** The check of the content sees only marks, so the names in the words of these quests are looked up here. The answer names the quest and never a word of it. */
export function questsWithLostNames(quests: readonly { readonly kind: string; readonly json: string }[], words: QuestWords, registry: Pick<ContentRegistry, 'definitions'>): readonly string[] {
  return quests.flatMap(({ kind, json }) => {
    if (kind !== 'quest' || !json.includes('✉')) return [];
    const quest = parseQuestDefinition(json);
    return questSeals(quest).some((seal) => words(seal)?.some((text) => nameReferenceProblems(text, registry.definitions).length > 0)) ? [quest.id] : [];
  });
}

/** Takes the words out of the quests of a change set and keeps them. What cannot be read stays as it is, and the check of the whole content names it. */
export function keepQuestLetters(db: Letters, upserts: string): string {
  let sealed;
  try {
    sealed = sealQuestRows(JSON.parse(upserts) as readonly { readonly kind: string; readonly json: string }[], (seal) => db.quest_letters.seal.find(seal)?.words);
  } catch (error) {
    if (error instanceof Error && error.message === 'quest_words_unknown') throw new SenderError(error.message);
    return upserts;
  }
  for (const { seal, quest, words } of sealed.letters) {
    const kept = db.quest_letters.seal.find(seal);
    if (kept === null) db.quest_letters.insert({ seal, quest, words: [...words] });
    else if (kept.quest !== quest || JSON.stringify(kept.words) !== JSON.stringify(words)) throw new SenderError('quest_words_seal_taken');
  }
  return JSON.stringify(sealed.rows);
}
