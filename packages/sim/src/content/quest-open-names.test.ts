import { describe, expect, it } from 'vitest';
import { parseQuestDefinition, withoutParts } from './quest-definition.js';
import { sealQuest } from './quest-letters.js';
import { questReadByAll, questTellingNames } from './quest-open-names.js';

/** Made-up words: a real secret never stands in this repository. */
const quest = (names: { readonly answer?: string; readonly line?: string; readonly memory?: string }) => parseQuestDefinition({
  id: 'quest:sample_names', kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Find the missing bread.', giver: 'npc:marlow', start: 'a',
  stages: [{ id: 'a', goals: [{ id: 'bread', kind: 'collect', label: 'Bring bread', items: [{ item: 'item:bread', count: 1 }] }], talks: [{ id: 'marlow_first', npc: 'npc:marlow', pages: [{ id: 'one', body: 'Marlow says: the miller took the bread.', answers: [{ id: names.answer ?? 'b', label: 'So it was the miller', effects: [{ kind: 'remember', key: names.memory ?? 'c', value: true }], pulls: { kind: 'choice', choice: names.line ?? 'l' } }] }] }], lines: [{ id: names.line ?? 'l', to: 'end', trigger: { kind: 'choice', choice: names.line ?? 'l' } }] }],
  endings: [{ id: 'end', outcome: 'success', chooseOne: [{ id: 'x', label: 'A loaf', reward: { bronze: 1, experience: [], items: [] } }, { id: 'y', label: 'A coin', reward: { bronze: 9, experience: [], items: [] } }] }],
});

describe('what everybody can read of a quest with letters', () => {
  it('is the title, the summary, the goals and the rewards to choose', () => {
    expect(questReadByAll(quest({})).map(({ text }) => text)).toEqual(['A sample quest', 'Find the missing bread.', 'Bring bread', 'A loaf', 'A coin']);
    expect(questReadByAll({ ...quest({}), stages: [withoutParts(quest({}).stages[0]!, 'talks')] })).toEqual([]);
  });

  it('is also every inner name, so one that has a word of a letter is named', () => {
    // People, things and words that are open anyway give nothing away.
    expect(questTellingNames(quest({}))).toEqual([]);
    expect(questTellingNames(quest({ answer: 'miller', line: 'blame_the_miller', memory: 'knows_miller' }))).toEqual(['miller', 'knows_miller', 'blame_the_miller']);
  });

  it('cannot be told when the words are not known', () => { expect(questTellingNames(sealQuest(quest({ answer: 'miller' }))!.quest)).toEqual([]); });
});
