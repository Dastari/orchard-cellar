import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseQuestDefinition } from '@orchard/sim';
import { sealQuest, type QuestLetters } from '@orchard/sim/quest-engine';
import { assertQuestsKept, privateFolder, questsNotKept, questWordsFrom, readQuestFolder } from './quest-letters.js';
import { copyQuests } from './quest-letters-world.js';

const made: string[] = [];
afterEach(async () => { for (const folder of made.splice(0)) await rm(folder, { recursive: true }); });
const git = (at: string, ...args: string[]) => execFileSync('git', ['-C', at, '-c', 'user.name=Sample', '-c', 'user.email=sample@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' }).toString();
/** A private repository with a folder of quests, pushed to another one beside it. */
async function repository(files: Readonly<Record<string, unknown>> = {}): Promise<{ readonly quests: string; readonly save: (push?: boolean) => void }> {
  const root = await mkdtemp(join(tmpdir(), 'orchard-quest-copy-')); made.push(root);
  const clone = join(root, 'clone'), quests = join(clone, 'quests'); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'far')]); execFileSync('git', ['clone', '-q', join(root, 'far'), clone], { stdio: 'pipe' });
  await mkdir(quests); await writeFile(join(quests, 'README.md'), 'Quests.'); for (const [name, value] of Object.entries(files)) await writeFile(join(quests, name), JSON.stringify(value));
  const save = (push = true) => { git(clone, 'add', '-A'); git(clone, 'commit', '-qm', 'Quests'); if (push) git(clone, 'push', '-q', '-u', 'origin', 'HEAD:main'); }; save();
  return { quests, save };
}
/** Made-up words: a real secret never stands in this repository. */
const quest = (body: string, facts: object = {}, id = 'quest:sample_letter') => parseQuestDefinition({
  id, kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Everybody sees this.', giver: 'npc:marlow', start: 'a',
  stages: [{ id: 'a', goals: [], talks: [{ id: 't', npc: 'npc:marlow', pages: [{ id: 'one', body }] }], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' } }] }],
  endings: [{ id: 'end', outcome: 'success' }], ...facts,
});
const plain = quest('', { stages: [{ id: 'a', goals: [], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' } }] }] }, 'quest:sample_plain');
/** The world as it is sent to everybody, and its private table. */
function world(...quests: ReturnType<typeof quest>[]) {
  const letters = new Map<string, QuestLetters>();
  const rows = quests.map((entry) => { const sealed = sealQuest(entry); if (sealed) letters.set(sealed.letters.seal, sealed.letters); return { id: entry.id, kind: 'quest', json: JSON.stringify(sealed?.quest ?? entry) }; });
  return { rows: [...rows, { id: 'item:x', kind: 'item', json: '{}' }], ask: (seals: string[]) => Promise.resolve(seals.flatMap((seal) => letters.get(seal) ?? [])) };
}

describe('quests changed in Studio', () => {
  it('are copied whole into the private folder, and a release waits until they are pushed', async () => {
    const { quests, save } = await repository(), { rows, ask } = world(quest('A made-up secret'), plain);
    await expect(assertQuestsKept(rows, quests)).rejects.toThrow('quest_words_not_kept:quest:sample_letter (copy them');
    await expect(assertQuestsKept(rows, undefined)).rejects.toThrow('set QUEST_LETTERS_DIR');
    // A quest without letters lies open anyway and stays out of the folder.
    expect(await copyQuests(rows, ask, quests)).toEqual({ written: ['quest:sample_letter'], same: [], ahead: [] });
    expect(await readQuestFolder(quests)).toEqual([quest('A made-up secret')]);
    expect(await questsNotKept(rows, quests)).toEqual(['quest:sample_letter']); save(false); expect(await questsNotKept(rows, quests)).toEqual(['quest:sample_letter']);
    git(quests, 'push', '-q'); expect(await questsNotKept(rows, quests)).toEqual([]);
    expect(await copyQuests(rows, ask, quests)).toEqual({ written: [], same: ['quest:sample_letter'], ahead: [] });
  });

  it('go over the file they came from, and never over newer words or unsaved ones', async () => {
    const { quests, save } = await repository({ 'one.json': quest('First words') }), changed = world(quest('Changed in Studio'));
    expect((await copyQuests(changed.rows, changed.ask, quests)).written).toEqual(['quest:sample_letter']); expect(await readFile(join(quests, 'one.json'), 'utf8')).toContain('Changed in Studio');
    await expect(copyQuests(changed.rows, changed.ask, quests)).rejects.toThrow('quest_folder_has_changes_that_are_not_committed');
    save(); await writeFile(join(quests, 'one.json'), JSON.stringify(quest('For the next release'))); save();
    // The world still has the words of before: they are in the history of the folder, so nothing stops the release.
    expect(await copyQuests(changed.rows, changed.ask, quests)).toEqual({ written: [], same: [], ahead: ['quest:sample_letter'] }); expect(await questsNotKept(changed.rows, quests)).toEqual([]);
    expect(await readQuestFolder(quests)).toEqual([quest('For the next release')]);
  });

  it('are not written when somebody may not read the words', async () => {
    const { quests } = await repository(), { rows } = world(quest('A made-up secret'));
    await expect(copyQuests(rows, () => Promise.resolve([]), quests)).rejects.toThrow('quest_words_not_given:quest:sample_letter'); expect(await readQuestFolder(quests)).toEqual([]);
  });

  it('never go into this repository or another checkout of it', async () => {
    const { rows, ask } = world(quest('A made-up secret')), here = new URL('.', import.meta.url).pathname, { quests } = await repository();
    await expect(copyQuests(rows, ask, here)).rejects.toThrow('quest_folder_in_public_repository');
    await symlink(here, join(quests, 'link')); await expect(privateFolder(join(quests, 'link'))).rejects.toThrow('quest_folder_in_public_repository');
    git(quests, 'remote', 'add', 'public', 'https://github.com/sample/orchard-cellar.git'); await expect(privateFolder(quests)).rejects.toThrow('quest_folder_in_public_repository');
  });

  it('stop a release when the folder is missing, empty, or pushed nowhere', async () => {
    const { rows } = world(quest('A made-up secret')), { quests } = await repository(), gone = join(quests, 'gone');
    await expect(questWordsFrom(gone)).rejects.toThrow(`quest_folder_missing:${gone}`); await expect(assertQuestsKept(rows, gone)).rejects.toThrow('quest_folder_missing');
    await expect(assertQuestsKept(rows, '')).rejects.toThrow('quest_words_not_kept:quest:sample_letter (set QUEST_LETTERS_DIR'); await expect(assertQuestsKept(rows, quests)).rejects.toThrow('quest_words_not_kept');
    const plainFolder = await mkdtemp(join(tmpdir(), 'orchard-quest-copy-')); made.push(plainFolder); await writeFile(join(plainFolder, 'a.json'), JSON.stringify(quest('A made-up secret')));
    await expect(assertQuestsKept(rows, plainFolder)).rejects.toThrow('quest_folder_is_not_pushed_anywhere');
    for (const folder of [undefined, '', gone]) await expect(assertQuestsKept(world(plain).rows, folder)).resolves.toBeUndefined();
  });

  it('are never quoted, also when a file is broken', async () => {
    const { quests } = await repository(), said = vi.spyOn(console, 'log');
    await writeFile(join(quests, 'broken.json'), '{"body": "A made-up secret" oops}');
    await expect(readQuestFolder(quests)).rejects.toThrow(/^broken\.json: is not valid JSON$/u); expect(said).not.toHaveBeenCalled();
  });
});
