import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseQuestDefinition, type QuestContentDefinition } from '@orchard/sim';
import { openQuestRows, questSeals, sealQuest, type QuestWords } from '@orchard/sim/quest-engine';

/**
 * Quests with talks of their own are written on the private wiki, whole, one file for each. This repository is public and
 * gets them sealed: `npx tsx scripts/quest-letters.ts seal <folder>` puts them into `quests.json`, `check` says what is not
 * the same. A release reads the words from the same folder (`QUEST_LETTERS_DIR`) and hands them to the world.
 */
const ROOT = fileURLToPath(new URL('..', import.meta.url)), PACK = join(ROOT, 'packages/assets/content/quests.json');

export async function readQuestFolder(folder: string): Promise<readonly QuestContentDefinition[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.json')).sort();
  return Promise.all(files.map(async (name) => {
    try { return parseQuestDefinition(await readFile(join(folder, name), 'utf8')); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  }));
}
export const wordsOfQuests = (quests: readonly QuestContentDefinition[]): QuestWords => {
  const known = new Map(quests.flatMap((quest) => { const letters = sealQuest(quest)?.letters; return letters === undefined ? [] : [[letters.seal, letters.words] as const]; }));
  return (seal) => known.get(seal);
};
export const questWordsFrom = async (folder: string | undefined): Promise<QuestWords> => folder === undefined || folder === '' ? () => undefined : wordsOfQuests(await readQuestFolder(folder));

/** What the world is sent: whole quests. It takes the words out itself. */
export function withQuestWords<Row extends { readonly id: string; readonly kind: string; readonly json: string }>(rows: readonly Row[], words: QuestWords): readonly Row[] {
  const opened = openQuestRows(rows, words), left = opened.filter(({ kind, json }) => kind === 'quest' && questSeals(parseQuestDefinition(json)).length > 0);
  if (left.length > 0) throw new Error(`quest_words_missing:${left.map(({ id }) => id).join(',')} (set QUEST_LETTERS_DIR to the folder with the whole quests)`);
  return opened;
}

/** The pack with the quests of the folder sealed into it. */
export function sealIntoPack(pack: readonly { readonly id: string }[], quests: readonly QuestContentDefinition[]): readonly { readonly id: string }[] {
  const next = new Map(pack.map((entry) => [entry.id, entry]));
  for (const quest of quests) next.set(quest.id, sealQuest(quest)?.quest ?? quest);
  return [...next.values()].sort((left, right) => left.id.localeCompare(right.id));
}

async function main(): Promise<void> {
  const [mode, folder] = process.argv.slice(2);
  if ((mode !== 'seal' && mode !== 'check') || folder === undefined) throw new Error('usage: quest-letters <seal|check> FOLDER');
  if (!relative(ROOT, resolve(folder)).startsWith('..')) throw new Error('quest_folder_in_public_repository');
  const quests = await readQuestFolder(folder), before = await readFile(PACK, 'utf8'), after = `${JSON.stringify(sealIntoPack(JSON.parse(before) as { id: string }[], quests), null, 2)}\n`;
  if (mode === 'check') {
    if (before !== after) throw new Error('quests.json is not what the folder says: run quest-letters seal');
  } else if (before !== after) await writeFile(PACK, after);
  console.log(`${quests.length} quests ${mode === 'check' ? 'agree' : before === after ? 'were sealed already' : 'sealed; now run scripts/pin-content.ts'}`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
