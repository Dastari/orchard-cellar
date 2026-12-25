import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from '../packages/sim/src/content/bootstrap-registry.js';
import type { SupportedContentDefinition } from '../packages/sim/src/content/definitions.js';
import { parseQuestDefinition } from '../packages/sim/src/content/quest-definition.js';
import { numberSaid, questProblems } from './quest-check.js';

const byId = new Map<string, SupportedContentDefinition>(bootstrapContentDefinitions().map((entry) => [entry.id, entry]));
type Written = { offer: { pages: { body: string }[] }; stages: { text: string; goals: object[]; lines: object[]; talks: object[] }[]; endings: object[] };
/** A small whole quest. It is a sample for the check and stands nowhere in the game. */
const sample = (change: (quest: Written) => void = () => undefined): readonly string[] => {
  const talk = { id: 't1', npc: 'npc:marlow', goals: 'done', pages: [{ id: 'p1', body: 'Good wood.', answers: [{ id: 'a1', label: 'Here.', pulls: { kind: 'handIn' } }] }] };
  const quest = {
    id: 'quest:sample', kind: 'quest', schemaVersion: 1, title: 'A Sample', summary: 'For the check only.', giver: 'npc:marlow',
    offer: { id: 't0', npc: 'npc:marlow', pages: [{ id: 'p1', body: 'Bring wood.', answers: [{ id: 'a1', label: 'Yes.', pulls: { kind: 'accept' } }] }] }, start: 's1',
    stages: [{ id: 's1', text: 'Bring two {name:item:plank}.', goals: [{ id: 'g1', kind: 'collect', label: 'Bring two {name:item:plank}', items: [{ item: 'item:plank', count: 2 }] }], talks: [talk], lines: [{ id: 'l1', to: 'a', trigger: { kind: 'handIn' }, effects: [{ kind: 'takeItems', items: [{ item: 'item:plank', count: 2 }] }] }] }],
    endings: [{ id: 'a', outcome: 'success', reward: { bronze: 1, experience: [], items: [] } }],
  };
  change(quest as unknown as Written); return questProblems(parseQuestDefinition(quest), byId);
};

describe('the check of whole quests', () => {
  it('finds nothing in a good one', () => { expect(sample()).toEqual([]); });
  it('finds a name that points at nobody', () => { expect(sample((quest) => { quest.offer.pages[0]!.body = 'Ask {first:npc:nobody}.'; })).toEqual([expect.stringContaining('points at nothing')]); });
  it('finds a text that does not fit its window', () => { expect(sample((quest) => { quest.offer.pages[0]!.body = 'x'.repeat(261); })).toEqual([expect.stringContaining('261 letters')]); });
  it('finds a letter that the game cannot write', () => { expect(sample((quest) => { quest.offer.pages[0]!.body = 'Bring 木.'; })).toEqual([expect.stringContaining('have no 木')]); });
  it('finds a number in words that is not the one it counts', () => { expect(sample((quest) => { quest.stages[0]!.text = 'Bring three {name:item:plank}.'; })).toEqual(['s1: says 3 and counts 2 of item:plank']); });
  it('finds a price nobody was told of', () => { expect(sample((quest) => { quest.stages[0]!.goals = []; })).toContain('s1: takes 2 of item:plank, which it did not ask for'); });
  it('finds an ending no road leads to', () => { expect(sample((quest) => { quest.endings.push({ id: 'b', outcome: 'success' }); })).toContain('no road leads to b'); });
  it('reads numbers as words and as figures', () => {
    expect([numberSaid('a {name:item:plank}', 'item:plank'), numberSaid('12 {name:item:plank}', 'item:plank'), numberSaid('good {name:item:plank}', 'item:plank'), numberSaid('two {name:item:rope}', 'item:plank')]).toEqual([1, 12, undefined, undefined]);
  });
});
