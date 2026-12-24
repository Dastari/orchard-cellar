import { it, expect } from 'vitest';
import { contractDialogue, minutesLeft } from './shortage-contracts.js';
import type { Offer } from '../../sim/src/living/shortage-contracts.js';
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
    0,
  );
  expect(line.text).toContain('1 gold 20 silver');
  expect(line.text).toContain('chest blueprint');
  expect(line.replies[0]?.reply).toEqual({
    shortageId: 'abc',
    revision: 3,
    action: 'accept',
  });
});

it('says how much time is left in minutes and hours, never in ticks', () => {
  const offer: Offer = {
    shortageId: 'abc', town: 'town', business: 'inn', issuer: 'nell', destination: 'room', kind: 'delivery',
    item: 'fish', quantity: 3, budgetBronze: 5, deadlineTick: 12_100, unlock: null, actions: [], status: 'open', revision: 1,
  };
  const text = (tick: number, deadlineTick: number = offer.deadlineTick) => contractDialogue({ ...offer, deadlineTick }, (id) => id, tick).text;
  expect(text(100)).toBe('Deliver 3 × fish to room within 10 minutes. Earn 5 bronze and 1 reputation in town.');
  expect(text(12_099)).toContain(' within a minute.');
  expect(text(0, 20 * 3_600 * 5)).toContain(' within 5 hours.');
  expect(minutesLeft(offer, 101)).toBe(10);
  expect(text(100)).not.toContain('tick');
});
