import { execFile } from 'node:child_process';
import { access, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { bootstrapContentDefinitions, nameReferenceProblems, parseQuestDefinition, type NamedDefinitions, type QuestContentDefinition } from '@orchard/sim';
import { openQuestRows, questSeals, questTellingNames, questWords, sealQuest, type QuestWords } from '@orchard/sim/quest-engine';

/**
 * Quests with talks of their own are written on the private wiki, whole, one file for each. This repository is public and
 * gets them sealed: `npx tsx scripts/quest-letters.ts seal <folder>` puts them into `quests.json`, `check` says what is not
 * the same. A release reads the words from the same folder (`QUEST_LETTERS_DIR`) and hands them to the world.
 * What was written in Studio is copied into the folder by `quest-letters-world.ts`. Nothing here ever prints a word of a quest.
 */
const QUESTS = 'packages/assets/content/quests.json', PACK = join(fileURLToPath(new URL('..', import.meta.url)), QUESTS);

const missing = (folder: string): never => { throw new Error(`quest_folder_missing:${folder} (QUEST_LETTERS_DIR is the folder quests/ of a clone of the private wiki repository)`); };
export async function readQuestFiles(folder: string): Promise<readonly { readonly name: string; readonly quest: QuestContentDefinition }[]> {
  const files = (await readdir(folder).catch(() => missing(folder))).filter((name) => name.endsWith('.json')).sort();
  return Promise.all(files.map(async (name) => {
    let written: unknown;
    // What JSON.parse says of a mistake quotes the words around it, so that is not passed on.
    try { written = JSON.parse(await readFile(join(folder, name), 'utf8')); } catch { throw new Error(`${name}: is not valid JSON`); }
    try { return { name, quest: parseQuestDefinition(written) }; } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  }));
}
export const readQuestFolder = async (folder: string): Promise<readonly QuestContentDefinition[]> => (await readQuestFiles(folder)).map(({ quest }) => quest);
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

/** Quests with a name in their words that points at nobody. Sealed words cannot be checked with the rest of the content, so this is the place. */
export const questsWithLostNames = (quests: readonly QuestContentDefinition[], definitions: NamedDefinitions): readonly string[] =>
  quests.filter((quest) => questWords(quest).some((text) => nameReferenceProblems(text, definitions).length > 0)).map(({ id }) => id);

/** The folder itself, wherever a link leads. This repository can be read by everybody, and so can every other checkout of it. */
export async function privateFolder(folder: string): Promise<string> {
  const real = await realpath(folder).catch(() => missing(folder));
  for (let at = real; ; at = dirname(at)) {
    if (await access(join(at, QUESTS)).then(() => true, () => false)) throw new Error('quest_folder_in_public_repository');
    if (dirname(at) === at) break;
  }
  const remotes = await git(real, 'remote', '-v').catch(() => '');
  if (/orchard-cellar(?:\.git)?\s/iu.test(remotes)) throw new Error('quest_folder_in_public_repository');
  return real;
}
export const git = async (folder: string, ...args: readonly string[]): Promise<string> => (await promisify(execFile)('git', ['-C', folder, ...args], { maxBuffer: 256 * 1024 * 1024 })).stdout;

/** Every version of every quest that was ever pushed from the folder: what is there cannot be lost any more. */
export async function questsKept(folder: string): Promise<readonly QuestContentDefinition[]> {
  const pushed = await git(folder, 'rev-parse', '--verify', '--quiet', '@{upstream}').catch(() => { throw new Error('quest_folder_is_not_pushed_anywhere'); });
  const files = await git(folder, 'log', '--raw', '--no-abbrev', '--no-renames', '--format=', pushed.trim(), '--', '.');
  const blobs = [...new Set([...files.matchAll(/^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) [AM]\t.*\.json$/gmu)].map((found) => found[1]!))], kept: QuestContentDefinition[] = [];
  for (const blob of blobs) {
    // An old version may be from before a change of the form. It is not a quest of today then.
    try { kept.push(parseQuestDefinition(JSON.parse(await git(folder, 'cat-file', 'blob', blob)))); } catch { continue; }
  }
  return kept;
}

/** The quests whose words, as the world has them, were never pushed from the folder. Without a folder that is every quest with words of its own. */
export async function questsNotKept(rows: readonly { readonly id: string; readonly kind: string; readonly json: string }[], folder: string | undefined): Promise<readonly string[]> {
  const sealed = rows.flatMap(({ id, kind, json }) => { const seals = kind === 'quest' && json.includes('✉') ? questSeals(parseQuestDefinition(json)) : []; return seals.length === 0 ? [] : [{ id, seals }]; });
  if (sealed.length === 0) return [];
  const words = folder === undefined || folder === '' ? undefined : new Set((await questsKept(await privateFolder(folder))).flatMap((quest) => sealQuest(quest)?.letters.seal ?? []));
  return [...new Set(sealed.filter(({ seals }) => !seals.every((seal) => words?.has(seal))).map(({ id }) => id))].sort();
}
/** Stops a release when the world holds words that exist nowhere else. */
export async function assertQuestsKept(rows: Parameters<typeof questsNotKept>[0], folder: string | undefined): Promise<void> {
  const left = await questsNotKept(rows, folder);
  if (left.length > 0) throw new Error(`quest_words_not_kept:${left.join(',')} (${folder ? 'copy them with scripts/quest-letters-world.ts, then commit and push the folder' : 'set QUEST_LETTERS_DIR to the folder with the whole quests'})`);
}

async function main(): Promise<void> {
  const [mode, folder] = process.argv.slice(2);
  if ((mode !== 'seal' && mode !== 'check') || folder === undefined) throw new Error('usage: quest-letters <seal|check> FOLDER');
  const quests = await readQuestFolder(await privateFolder(folder)), before = await readFile(PACK, 'utf8'), after = `${JSON.stringify(sealIntoPack(JSON.parse(before) as { id: string }[], quests), null, 2)}\n`;
  const lost = questsWithLostNames(quests, new Map([...bootstrapContentDefinitions(), ...quests].map((entry) => [entry.id, entry] as const)));
  if (lost.length > 0) throw new Error(`quest_name_reference_lost:${lost.join(',')} (a {name:…} or {first:…} in the words of this quest points at nothing)`);
  if (mode === 'check') {
    if (before !== after) throw new Error('quests.json is not what the folder says: run quest-letters seal');
  } else if (before !== after) await writeFile(PACK, after);
  // These names stand in the open already, so they can be said here.
  for (const quest of quests) for (const name of questTellingNames(quest)) console.warn(`${quest.id}: everybody can read the inner name ${name}, and it has a word of a letter. Call it a, b or c.`);
  console.log(`${quests.length} quests ${mode === 'check' ? 'agree' : before === after ? 'were sealed already' : 'sealed; now run scripts/pin-content.ts'}`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
