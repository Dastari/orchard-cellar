import { bootstrapContentRegistry, parseQuestDefinition } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { questNextPerson } from './quest-next-person.js';

const registry = bootstrapContentRegistry();
const page = (id: string, pulls?: object) => ({ id, body: 'Sample.', answers: [{ id: 'a1', label: 'Yes', ...(pulls === undefined ? {} : { pulls }) }] });
const written = {
  id: 'quest:test_news', kind: 'quest', schemaVersion: 1, title: 'News', summary: 'Sample.', giver: 'npc:marlow', start: 'go',
  offer: { id: 't0', npc: 'npc:marlow', pages: [page('p1', { kind: 'accept' })] },
  stages: [
    { id: 'go', goals: [], talks: [{ id: 't1', npc: 'npc:farmer_bob', pages: [page('p1', { kind: 'choice', choice: 'a' })] }, { id: 't2', npc: 'npc:marlow', pages: [page('p1')] }], lines: [{ id: 'l1', to: 'back', trigger: { kind: 'choice', choice: 'a' } }] },
    { id: 'back', goals: [], lines: [{ id: 'l2', to: 'won', trigger: { kind: 'handIn' } }] },
  ],
  endings: [{ id: 'won', outcome: 'success' }],
};
const quests = (change: (quest: typeof written) => void = () => undefined) => { const quest = structuredClone(written); change(quest); const parsed = parseQuestDefinition(quest); return { npcs: registry.npcs, dialogues: registry.dialogues, quests: new Map([[parsed.id, parsed]]) } as unknown as typeof registry; };

describe('whom a quest wants its player to speak with next', () => {
  it('is the person whose talk leads on, not everybody who has something to say', () => {
    expect(questNextPerson(quests(), 'test_news', 'go')).toBe('npc:farmer_bob');
    expect(questNextPerson(quests(), 'test_news', undefined)).toBe('npc:farmer_bob');
  });
  it('is the giver when the quest is only waiting to be handed in', () => expect(questNextPerson(quests(), 'test_news', 'back')).toBe('npc:marlow'));
  it('is nobody when two people can lead on, or when the quest is unknown', () => {
    expect(questNextPerson(quests(({ stages }) => { stages[0]!.talks![1]!.pages = [page('p1', { kind: 'choice', choice: 'a' })]; }), 'test_news', 'go')).toBeNull();
    expect(questNextPerson(quests(), 'nothing', 'go')).toBeNull();
  });
  it('knows who takes back the quests that are told in a dialogue', () => {
    expect(questNextPerson(registry, 'marlow_important_book', undefined)).toBe('npc:marlow');
    expect(questNextPerson(registry, 'marlow_first_bottle', undefined)).toBe('npc:farmer_bob');
  });
  // A quest that says nothing at all in its list leaves its player standing there.
  it('leaves no stage of any quest without a goal or a person to go to', () => {
    const silent = [...registry.quests.values()].filter(({ retired }) => retired !== true).flatMap(quest => quest.stages
      .filter(stage => stage.goals.length === 0 && questNextPerson(registry, quest.id.slice('quest:'.length), stage.id) === null).map(({ id }) => `${quest.id} ${id}`));
    expect(silent).toEqual([]);
  });
});
