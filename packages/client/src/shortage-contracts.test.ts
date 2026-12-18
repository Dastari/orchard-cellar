import { it, expect } from 'vitest';
import { contractDialogue } from './shortage-contracts.js';
it('shows coin denominations and sends identifiers only', () => {
  const line = contractDialogue(
    {
      shortageId: 'abc',
      town: 'town',
      business: 'inn',
      issuer: 'nell',
      destination: 'room',
      kind: 'construction',
      item: 'bed',
      quantity: 1,
      budgetBronze: 12000,
      deadlineTick: 50,
      unlock: { kind: 'blueprint', id: 'chest' },
      actions: ['accept'],
      status: 'open',
      revision: 3,
    },
    (id) => id,
  );
  expect(line.text).toContain('1 gold 20 silver');
  expect(line.text).toContain('chest blueprint');
  expect(line.replies[0]?.reply).toEqual({
    shortageId: 'abc',
    revision: 3,
    action: 'accept',
  });
});
