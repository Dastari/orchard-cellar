import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQuestDefinition } from '@orchard/sim';
import { questsWithLostNames, questWordsFrom, readQuestFolder, sealIntoPack, withQuestWords } from './quest-letters.js';

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await rm(folder, { recursive: true }); });
const folder = async (files: Readonly<Record<string, unknown>>): Promise<string> => {
  const made = await mkdtemp(join(tmpdir(), 'orchard-quest-letters-')); folders.push(made);
  for (const [name, value] of Object.entries(files)) await writeFile(join(made, name), JSON.stringify(value));
  return made;
};
/** Made-up words: a real secret never stands in this repository. */
const quest = (body: string) => ({
  id: 'quest:sample_letter', kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Everybody sees this.', giver: 'npc:marlow', start: 'a',
  stages: [{ id: 'a', goals: [], talks: [{ id: 't', npc: 'npc:marlow', pages: [{ id: 'one', body, answers: [{ id: 'yes', label: 'Sample yes', pulls: { kind: 'handIn' } }] }] }], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' } }] }],
  endings: [{ id: 'end', outcome: 'success' }],
});
const rows = (pack: readonly { readonly id: string }[]) => pack.map((entry) => ({ id: entry.id, kind: entry.id.split(':')[0]!, json: JSON.stringify(entry) }));

describe('quests written on the private wiki', () => {
  it('go into the public pack sealed, and to the world whole', async () => {
    const private_ = await folder({ 'sample.json': quest('A made-up secret') }), pack = sealIntoPack([{ id: 'quest:z' }, { id: 'quest:sample_letter' }, { id: 'quest:a' }], await readQuestFolder(private_));
    expect(pack.map(({ id }) => id)).toEqual(['quest:a', 'quest:sample_letter', 'quest:z']); expect(JSON.stringify(pack)).not.toMatch(/made-up|Sample yes/u); expect(JSON.stringify(pack)).toContain('Everybody sees this.');
    const sent = withQuestWords(rows([pack[1]!]), await questWordsFrom(private_)); expect(JSON.parse(sent[0]!.json)).toEqual(parseQuestDefinition(quest('A made-up secret')));
  });

  it('stops a release that lacks words, or has those of another version', async () => {
    const pack = sealIntoPack([], await readQuestFolder(await folder({ 'sample.json': quest('A made-up secret') }))), sealed = rows(pack), other = await folder({ 'sample.json': quest('Other words') });
    expect(() => withQuestWords(sealed, () => undefined)).toThrow('quest_words_missing:quest:sample_letter');
    const later = await questWordsFrom(other); expect(() => withQuestWords(sealed, later)).toThrow('quest_words_missing');
    const nothing = [{ id: 'item:x', kind: 'item', json: '{}' }]; expect(withQuestWords(nothing, await questWordsFrom(undefined))).toBe(nothing);
    await expect(readQuestFolder(await folder({ 'broken.json': { kind: 'quest' } }))).rejects.toThrow('broken.json');
  });

  it('finds a name in the words that points at nobody, before they are sealed', () => {
    const marlow = { id: 'npc:marlow', kind: 'npc', displayName: 'Marlow' }, names = new Map([[marlow.id, marlow as never]]);
    expect(questsWithLostNames([parseQuestDefinition(quest('{name:npc:marlow} knows a made-up secret'))], names)).toEqual([]);
    expect(questsWithLostNames([parseQuestDefinition(quest('{name:npc:nobody_here} knows a made-up secret'))], names)).toEqual(['quest:sample_letter']);
  });
});
