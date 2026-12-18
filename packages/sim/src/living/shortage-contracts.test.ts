import { it, expect } from 'vitest';
import { openContract, presentContract, transition, type Shortage } from './shortage-contracts.js';
const terms: Shortage = {
  shortageId: 'town/repair/1',
  town: 'town',
  business: 'inn',
  issuer: 'cook',
  destination: 'room',
  kind: 'construction',
  item: 'bed',
  quantity: 1,
  budgetBronze: 12000,
  deadlineTick: 50,
  unlock: null,
};
const npc = { kind: 'npc', id: '1' } as const;
const player = { kind: 'player', id: '1' } as const;
const accept = {
  shortageId: terms.shortageId,
  revision: 1,
  action: 'accept',
} as const;
it('resumes only the same character and rejects stale or competing claims', () => {
  const row = openContract(terms, 1);
  expect(() => transition(row, accept, 3, player, false)).toThrow();
  const claimed = transition(row, accept, 3, npc, true);
  expect(presentContract(JSON.parse(JSON.stringify(claimed)), npc, 4, true)?.actions).toEqual([
    'complete',
    'cancel',
  ]);
  expect(presentContract(claimed, player, 4, true)?.actions).toEqual([]);
  expect(presentContract(claimed, npc, 50, true)).toBeNull();
  expect(() => transition(claimed, accept, 5, player, true)).toThrow();
  expect(() => transition(claimed, { ...accept, revision: 2, action: 'cancel' }, 5, player, true)).toThrow();
});
it.each(['construction', 'manufacturing', 'delivery', 'gathering'] as const)(
  'checks %s evidence against the accepted task',
  (kind) => {
    const row = transition(openContract({ ...terms, kind }, 1), accept, 3, player, true);
    const complete = { ...accept, revision: 2, action: 'complete' } as const;
    const proof = { ...terms, kind, receiptId: 'r', worker: player, tick: 4 };
    for (const change of [
      { tick: 2 },
      { worker: npc },
      { quantity: 2 },
      {
        kind: kind === 'delivery' ? ('construction' as const) : ('delivery' as const),
      },
      { destination: 'elsewhere' },
      { shortageId: 'other' },
    ])
      expect(() => transition(row, complete, 5, player, true, { ...proof, ...change })).toThrow();
    expect(() => transition(row, complete, 50, player, true, proof)).toThrow();
    const done = transition(row, complete, 5, player, true, proof);
    expect(done.phase).toBe('settled');
    expect(() => transition(done, complete, 5, player, true, proof)).toThrow();
  },
);
