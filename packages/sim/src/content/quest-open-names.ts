import { questHasLetters, questWords, readQuestMark } from './quest-letters.js';
import { questSceneTexts } from './quest-scene.js';
import { questShownTexts } from './quest-shown.js';
import { questContentGoals, type QuestContentDefinition } from './quest-definition.js';

/** Where a quest has names of its own making. They are how it is built, so everybody who plays is sent them. */
const NAMED = new Set(['id', 'to', 'start', 'choice', 'key', 'value', 'with', 'rank', 'ends']);
/** Names that Studio gives by itself, and that say nothing. */
const STOCK = new Set(['accepted', 'another', 'answer', 'done', 'ending', 'first', 'good', 'goal', 'hand', 'letter', 'more', 'offer', 'part', 'quest', 'request', 'stage', 'tell', 'thanks', 'turned']);
const split = (text: string): readonly string[] => text.toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/u).filter((word) => word.length > 3);

/** Every word that lies open in a quest whose letters are kept back, for the person who writes it. Nothing when it keeps none back. */
export const questReadByAll = (quest: QuestContentDefinition): readonly { readonly what: 'title' | 'summary' | 'goal' | 'reward'; readonly text: string }[] => !questHasLetters(quest) ? [] : [
  { what: 'title', text: quest.title }, { what: 'summary', text: quest.summary },
  ...questContentGoals(quest).map(({ goal }) => ({ what: 'goal' as const, text: goal.label })),
  ...quest.endings.flatMap(({ chooseOne = [] }) => chooseOne.map(({ label }) => ({ what: 'reward' as const, text: label }))),
];

/**
 * Inner names that give away a word of the letters, such as an answer that is called by what it says. A word that is said
 * in the open too gives nothing away.
 */
export function questTellingNames(quest: QuestContentDefinition): readonly string[] {
  if (!questHasLetters(quest)) return [];
  const names = new Set<string>(), others: string[] = [];
  const walk = (value: unknown, key: string): void => {
    // A name with a colon belongs to something else in the game, a person or an item, and is open as well.
    if (typeof value === 'string') { if (value.startsWith('own:')) names.add(value.slice('own:'.length)); else if (/^[a-z]+:[a-z0-9_]+$/u.test(value)) others.push(value); else if (NAMED.has(key) && readQuestMark(value) === null) names.add(value); }
    else if (Array.isArray(value)) value.forEach((entry) => walk(entry, key));
    else if (typeof value === 'object' && value !== null) for (const [name, entry] of Object.entries(value)) if (name !== 'shows' && name !== 'scene') walk(entry, name);
  };
  walk(quest, '');
  const open = new Set([...STOCK, ...others.flatMap(split), ...questReadByAll(quest).flatMap(({ text }) => split(text))]);
  // Who is seen only by the player travels as one sealed list, and so does a scene: what is read of them counts, not how they are built.
  const lists = quest.stages.flatMap(({ shows }) => shows === undefined || typeof shows === 'string' ? [] : [shows]), scenes = quest.stages.flatMap(({ scene }) => scene === undefined || typeof scene === 'string' ? [] : [scene]);
  const built = new Set([...lists, ...scenes].map((entry) => JSON.stringify(entry)));
  const kept = new Set([...questWords(quest).filter((text) => readQuestMark(text) === null && !built.has(text)), ...lists.flatMap(questShownTexts), ...scenes.flatMap(questSceneTexts)].flatMap(split).filter((word) => !open.has(word)));
  return [...names].filter((name) => split(name).some((word) => kept.has(word)));
}
