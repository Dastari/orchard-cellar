vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, bootstrapContentRows, parseQuestDefinition } from '@orchard/sim';
import { openQuestRows, questSeals } from '@orchard/sim/quest-engine';
import { describe, expect, it, vi } from 'vitest';
import { planContentPublication, type StoredContentDefinition } from './contracts.js';
import { bootstrapContentSeedPlan } from './seed.js';
import { keepQuestLetters, questsWithLostNames, questWordsOf, shownQuestWords } from './quest-letters.js';

type Row = { seal: string; quest: string; words: string[] };
const world = () => {
  const rows = new Map<string, Row>();
  return { rows, quest_letters: { seal: { find: (seal: string) => rows.get(seal) ?? null }, insert: (row: Row) => { if (rows.has(row.seal)) throw new Error('twice'); rows.set(row.seal, row); } } };
};
/** Made-up words: a real secret never stands in this repository. */
const quest = (body = 'A sample nobody may read ahead', id = 'quest:sample_letter') => ({
  id, kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Everybody sees this.', giver: 'npc:marlow', start: 'a',
  offer: { id: 'ask', npc: 'npc:marlow', pages: [{ id: 'one', body, answers: [{ id: 'yes', label: 'Sample yes', pulls: { kind: 'accept' } }] }] },
  stages: [{ id: 'a', goals: [{ id: 'g', kind: 'talk', label: 'Talk to Marlow', npcs: ['npc:marlow'], count: 1 }], lines: [{ id: 'l', to: 'end', trigger: { kind: 'done' } }] }],
  endings: [{ id: 'end', outcome: 'success' }],
});
const change = (...written: readonly { readonly id: string; readonly kind: string }[]) => JSON.stringify(written.map((entry) => ({ id: entry.id, kind: entry.kind, json: JSON.stringify(entry) })));
const plan = (rows: readonly StoredContentDefinition[], upserts: string, deletes = '[]') => planContentPublication(rows, 2n, { packId: 'live', expectedRevision: 1n, clientMutationId: 'test', upserts, deletes, note: '' });

describe('the words of quests in the world', () => {
  it('never sends them out: not in the definitions, the history or the way back', () => {
    const db = world(), first = plan(bootstrapContentSeedPlan().definitions, keepQuestLetters(db, change(quest())));
    const row = first.definitions.find(({ id }) => id === 'quest:sample_letter')!, seal = questSeals(parseQuestDefinition(row.json))[0]!;
    expect(row.json).toContain('Everybody sees this.'); expect([...db.rows.keys()]).toEqual([seal]); expect(db.rows.get(seal)).toEqual({ seal, quest: 'quest:sample_letter', words: ['A sample nobody may read ahead', 'Sample yes'] });
    const second = plan(first.definitions, keepQuestLetters(db, change(quest('Another sample')))), back = JSON.parse(second.inverseChangeSetJson) as { upserts: { id: string; kind: string; json: string }[] };
    for (const text of [first.changeSetJson, JSON.stringify(first.definitions.map(({ json }) => json)), second.changeSetJson, second.inverseChangeSetJson]) expect(text).not.toMatch(/nobody may read|Another sample|Sample yes/u);
    // Going back brings the old seal, and its words are still here.
    const restored = plan(second.definitions, keepQuestLetters(db, JSON.stringify(back.upserts))); expect(restored.contentHash).toBe(first.contentHash); expect(second.contentHash).not.toBe(first.contentHash); expect(db.rows.size).toBe(2);
    expect(openQuestRows(restored.upserts, questWordsOf(db))[0]!.json).toBe(JSON.stringify(parseQuestDefinition(quest())));
  });

  it('refuses a mark whose words it has not got, and leaves what is broken to the check of the content', () => {
    const db = world(), sealed = keepQuestLetters(db, change(quest()));
    expect(keepQuestLetters(db, sealed)).toBe(sealed); expect(() => keepQuestLetters(world(), sealed)).toThrow('quest_words_unknown');
    const broken = change({ ...quest(), giver: 7 } as never); expect(keepQuestLetters(db, broken)).toBe(broken); expect(() => plan(bootstrapContentSeedPlan().definitions, broken)).toThrow('content_validation_failed');
    const untouched = JSON.stringify(bootstrapContentRows().slice(0, 3).map(({ id, kind, json }) => ({ id, kind, json: JSON.stringify(json) }))); expect(keepQuestLetters(db, untouched)).toBe(untouched); expect(db.rows.size).toBe(1);
  });

  it('says the name somebody has now, and names a quest whose words point at nobody', () => {
    const db = world(), registry = bootstrapContentRegistry(), marlow = registry.npcs.get('npc:marlow')!.displayName;
    const seal = (body: string) => { const rows = JSON.parse(keepQuestLetters(db, change(quest(body)))) as { kind: string; json: string }[]; return { rows, seal: questSeals(parseQuestDefinition(rows[0]!.json))[0]! }; };
    const good = seal('{first:npc:marlow} sent me.'), lost = seal('{name:npc:nobody_here} sent me.'), plain = seal('Nobody sent me.'), words = questWordsOf(db), shown = shownQuestWords(words, registry);
    expect(words(good.seal)![0]).toBe('{first:npc:marlow} sent me.'); expect(shown(good.seal)![0]).toBe(`${marlow} sent me.`); expect(shown(good.seal)).toBe(shown(good.seal));
    expect(shown(lost.seal)![0]).toBe('Nobody Here sent me.'); expect(shown(plain.seal)).toBe(words(plain.seal)); expect(shown('0000000000000000')).toBeUndefined();
    expect(questsWithLostNames([...good.rows, ...plain.rows], words, registry)).toEqual([]); expect(questsWithLostNames(lost.rows, words, registry)).toEqual(['quest:sample_letter']);
  });

  it('is a private table that only somebody who writes quests can ask', () => {
    const source = readFileSync(new URL('../index.ts', import.meta.url), 'utf8'), table = readFileSync(new URL('./quest-letters.ts', import.meta.url), 'utf8');
    expect(table).toContain("table({ name: 'quest_letters' }, {"); expect(source.match(/ctx\.db\.quest_letters|tx\.db\.quest_letters/gu)).toHaveLength(1);
    const read = source.slice(source.indexOf('export const readQuestLetters'), source.indexOf('function requireContentEditor'));
    expect(read.indexOf("includes('narrative')")).toBeGreaterThan(0); expect(read.indexOf("includes('narrative')")).toBeLessThan(read.indexOf('quest_letters.seal.find'));
    const commit = source.slice(source.indexOf('function commitContentPublication('), source.indexOf('ctx.db.content_head.packId.update(nextHead)')); expect(commit).toContain('keepQuestLetters(ctx.db, upserts)'); expect(commit).toContain('upserts: sealed,');
  });
});
