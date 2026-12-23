import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseQuestDefinition, type QuestContentDefinition } from '@orchard/sim';
import { openQuest, questHasLetters, questSeals, type QuestLetters } from '@orchard/sim/quest-engine';
import { connect, readCredential, subscribe } from './content-head-release.js';
import { assertQuestsKept, git, privateFolder, questsKept, readQuestFiles } from './quest-letters.js';

/**
 * Quests that were written or changed in Studio live only in the world. This copies them, whole, into the folder `quests/` of
 * the private wiki repository:
 *
 *   WORLD_REJOIN_TOKENS_FILE=<private file> npx tsx scripts/quest-letters-world.ts copy|check <folder> <label>
 *
 * `check` changes nothing and fails when the world holds words that were never pushed from the folder; a release does the
 * same by itself. The label names somebody who may write quests. Only names of quests are printed, never their words.
 */
interface Row { readonly id: string; readonly kind: string; readonly json: string }
export interface QuestCopy { readonly written: readonly string[]; readonly same: readonly string[]; /** The folder has a newer version than the world. */ readonly ahead: readonly string[] }

const text = (quest: QuestContentDefinition): string => `${JSON.stringify(quest, null, 2)}\n`;

export async function copyQuests(rows: readonly Row[], ask: (seals: string[]) => Promise<readonly Pick<QuestLetters, 'seal' | 'words'>[]>, given: string): Promise<QuestCopy> {
  const folder = await privateFolder(given);
  // Whatever is written over must be found again in the history of the folder.
  if ((await git(folder, 'status', '--porcelain', '--', '.')).trim() !== '') throw new Error('quest_folder_has_changes_that_are_not_committed');
  const files = new Map((await readQuestFiles(folder)).map(({ quest, name }) => [quest.id, { quest, name }])), kept = new Set((await questsKept(folder)).map(text));
  // A quest without letters has nothing that is not in the open already. It is copied when the folder has it from before.
  const live = rows.filter(({ kind }) => kind === 'quest').map(({ json }) => parseQuestDefinition(json)).filter((quest) => questHasLetters(quest) || files.has(quest.id));
  const seals = [...new Set(live.flatMap(questSeals))], words = new Map((seals.length === 0 ? [] : await ask(seals)).map((found) => [found.seal, found.words]));
  const whole = live.map((quest) => openQuest(quest, (seal) => words.get(seal))), left = whole.filter((quest) => questSeals(quest).length > 0);
  if (left.length > 0) throw new Error(`quest_words_not_given:${left.map(({ id }) => id).join(',')}`);
  const written: string[] = [], same: string[] = [], ahead: string[] = [];
  for (const quest of whole) {
    const now = text(quest), file = files.get(quest.id);
    if (file !== undefined && text(file.quest) === now) same.push(quest.id);
    else if (file !== undefined && kept.has(now)) ahead.push(quest.id);
    else { await writeFile(join(folder, file === undefined ? `${quest.id.slice('quest:'.length)}.json` : file.name), now); written.push(quest.id); }
  }
  return { written, same, ahead };
}

async function main(): Promise<void> {
  const [mode, folder, label] = process.argv.slice(2);
  if ((mode !== 'copy' && mode !== 'check') || folder === undefined || label === undefined) throw new Error('usage: quest-letters-world <copy|check> FOLDER LABEL');
  await privateFolder(folder);
  const connection = await connect(await readCredential(label));
  try {
    await subscribe(connection);
    const rows = [...connection.db.contentDefinition.iter()];
    if (mode === 'check') { await assertQuestsKept(rows, folder); console.log('Every word the world holds is kept.'); return; }
    const { written, same, ahead } = await copyQuests(rows, (seals) => connection.procedures.readQuestLetters({ seals }), folder);
    for (const id of written) console.log(`written  ${id}`);
    for (const id of ahead) console.log(`left     ${id}: the folder has a newer version, which is not live yet`);
    console.log(`${written.length} written, ${same.length} were the same, ${ahead.length} left.${written.length === 0 ? '' : ' Now commit and push the folder.'}`);
  } finally { connection.disconnect(); }
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
