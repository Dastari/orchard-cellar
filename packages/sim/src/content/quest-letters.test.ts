import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { contentDefinitionsHash } from './payload-hash.js';
import { parseQuestDefinition, type QuestContentDefinition } from './quest-definition.js';
import { openQuest, openQuestRows, openQuestText, questHasLetters, questOpenWords, questSeals, questWords, readQuestMark, sealQuest, sealQuestRows } from './quest-letters.js';

// Made-up words: a real secret never stands in this repository.
const say = (body: string) => ({ kind: 'say', body, tone: 'calm', durationTicks: 40 });
const talk = (id: string, more: object = {}) => ({ id, npc: 'npc:marlow', label: `About ${id}`, pages: [
  { id: 'one', speaker: 'A sample voice', body: `Sample of ${id}`, variants: [{ conditions: [{ season: 'winter' }], body: 'Sample in the snow' }], answers: [{ id: 'yes', label: 'Sample yes', lacks: 'Sample lack', conditions: [{ bronzeAtLeast: 5 }], effects: [say('Sample thought')], to: 'two' }] },
  { id: 'two', body: 'Sample end' },
], ...more });
const quest = (more: object = {}): QuestContentDefinition => parseQuestDefinition({
  id: 'quest:sample', kind: 'quest', schemaVersion: 1, title: 'Open title', summary: 'Open summary', giver: 'npc:marlow', start: 'a', offer: talk('offer'), onStart: [say('Sample begin')], onAbandon: [say('Sample gone')],
  stages: [{
    id: 'a', title: 'Sample stage', text: 'Sample stage text', goals: [{ id: 'g', kind: 'talk', label: 'Open goal', npcs: ['npc:marlow'], count: 1 }], onEnter: [say('Sample enter')], moments: [{ id: 'm', event: 'water_crop', subjectKind: 'x', effects: [say('Sample moment')] }],
    talks: [talk('stage')], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' }, effects: [say('Sample line')] }],
  }],
  endings: [{ id: 'end', title: 'Sample ending', text: 'Sample ending text', outcome: 'success', effects: [say('Sample over'), { kind: 'remember', key: 'k', value: 1 }] }], ...more,
});
const row = (written: QuestContentDefinition) => ({ id: written.id, kind: 'quest', json: JSON.stringify(written) });

describe('letters nobody can read ahead', () => {
  it('takes every word of a talk, a stage, an ending and a thought out, and puts all of them back', () => {
    const open = quest(), sealed = sealQuest(open)!, json = JSON.stringify(sealed.quest);
    expect(json).not.toMatch(/sample (?!")/iu); expect(json.match(/[Ss]ample/gu)).toEqual(['sample']);
    expect(json).toContain('Open title'); expect(json).toContain('Open summary'); expect(json).toContain('Open goal');
    expect(sealed.letters.words).toHaveLength(26); expect(questSeals(sealed.quest)).toEqual([sealed.letters.seal]); expect(questOpenWords(sealed.quest)).toEqual([]); expect(questOpenWords(open)).toEqual(sealed.letters.words);
    expect(questWords(sealed.quest).map((mark) => readQuestMark(mark)?.index)).toEqual(sealed.letters.words.map((_, index) => index));
    // What is left is still a whole quest for the parser and the engine.
    expect(parseQuestDefinition(json)).toEqual(sealed.quest);
    expect(openQuest(sealed.quest, (seal) => seal === sealed.letters.seal ? sealed.letters.words : undefined)).toEqual(open);
  });

  it('gives other words another seal, and the same words the same', () => {
    const one = sealQuest(quest())!, again = sealQuest(quest())!, other = sealQuest(quest({ offer: talk('offer', { label: 'Another sample' }) }))!, elsewhere = sealQuest(quest({ id: 'quest:sample_two' }))!;
    expect(again).toEqual(one); expect(new Set([one, other, elsewhere].map(({ letters }) => letters.seal)).size).toBe(3);
    expect(contentDefinitionsHash([other.quest])).not.toBe(contentDefinitionsHash([one.quest]));
  });

  it('leaves a quest without talks of its own as it is, and so every quest of today', () => {
    const { offer, ...rest } = quest(); void offer;
    const plain = parseQuestDefinition({ ...rest, stages: rest.stages.map(({ talks, ...stage }) => { void talks; return stage; }) });
    expect(questHasLetters(plain)).toBe(false); expect(sealQuest(plain)).toBeNull(); expect(questOpenWords(plain)).toEqual([]);
    const rows = [row(plain), { id: 'item:x', kind: 'item', json: '{"not":"looked at"}' }], done = sealQuestRows(rows, () => undefined);
    expect(done.letters).toEqual([]); expect(done.rows[0]).toBe(rows[0]); expect(done.rows[1]).toBe(rows[1]); expect(openQuestRows(rows, () => undefined)).toBe(rows);
  });

  it('seals anew what is partly sealed already, and refuses a mark nobody knows', () => {
    const { quest: sealed, letters } = sealQuest(quest())!, known = (seal: string) => seal === letters.seal ? letters.words : undefined;
    expect(sealQuestRows([row(sealed)], known)).toMatchObject({ letters: [letters], rows: [{ json: row(sealed).json }] });
    // Somebody changes one text and sends the rest back as it came.
    const mixed = { ...sealed, stages: [{ ...sealed.stages[0]!, text: 'Sample anew' }] }, again = sealQuestRows([row(mixed)], known);
    expect(again.letters[0]!.words).toEqual(letters.words.map((word) => word === 'Sample stage text' ? 'Sample anew' : word)); expect(again.letters[0]!.seal).not.toBe(letters.seal);
    expect(() => sealQuestRows([row(sealed)], () => undefined)).toThrow('quest_words_unknown');
    expect(openQuestText(`✉${letters.seal}.999`, known)).toBeUndefined(); expect(openQuestText('✉ is only a letter', known)).toBe('✉ is only a letter');
    expect(openQuestRows([row(sealed)], known)[0]!.json).toBe(row(quest()).json);
  });

  it('keeps every quest in the repository sealed: anybody can read it there', () => {
    const open = bootstrapContentDefinitions().flatMap((entry) => entry.kind === 'quest' && questOpenWords(entry).length > 0 ? [entry.id] : []);
    expect(open, 'write the quest on the private wiki and run scripts/quest-letters.ts').toEqual([]);
  });
});
