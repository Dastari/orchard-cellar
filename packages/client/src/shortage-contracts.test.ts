import { it, expect } from 'vitest';
import { boardAction, jobWords, minutesLeft, readWorkNotice, within } from './shortage-contracts.js';
import { contractMarker, type Offer } from '../../sim/src/living/shortage-contracts.js';

const offer: Offer = {
  shortageId: 'abc', town: 'town', business: 'inn', issuer: 'cook', destination: 'kitchen', kind: 'delivery',
  item: 'fish', quantity: 3, budgetBronze: 5, deadlineTick: 12_100, unlock: null, actions: ['accept'], status: 'open', revision: 3,
};
it('says what a job is about, and from where to where', () => {
  const words = (more: Partial<Offer>) => jobWords({ ...offer, ...more }, (id) => `the ${id}`);
  expect(words({ pickupSite: 'landing' })).toEqual({ title: '3 the fish', way: 'From the landing to the kitchen' });
  expect(words({ kind: 'gathering' }).way).toBe('Find it, and bring it to the kitchen');
  expect(words({ kind: 'construction' }).way).toBe('Build it at the kitchen');
  expect(words({ status: 'returning', pickupSite: 'landing' }).way).toBe('Back to the kitchen');
});

it('says how much time is left in minutes and hours, never in ticks', () => {
  expect(minutesLeft(offer, 101)).toBe(10);
  expect(within(minutesLeft(offer, 12_099))).toBe('A minute');
  expect(within(minutesLeft({ ...offer, deadlineTick: 20 * 3_600 * 5 }, 0))).toBe('5 hours');
});

it('reads only the board of today and sends only what still hangs there', () => {
  const notice = `Old lines${contractMarker}${JSON.stringify({ offers: [offer], reputation: 2 })}`;
  expect(readWorkNotice(notice, 3)).toEqual({ notice: 'Old lines', offers: [offer], reputation: 2 });
  expect(readWorkNotice(notice, 4).offers).toHaveLength(0);
  expect(readWorkNotice('Old lines', 3).notice).toBe('Old lines');
  expect(boardAction([offer], { shortageId: 'abc', revision: 3, action: 'accept' })).toBe('work/accept/abc');
  expect(boardAction([{ ...offer, pickupSite: 'landing' }], { shortageId: 'abc', revision: 3, action: 'accept' })).toBe('accept');
  expect(() => boardAction([offer], { shortageId: 'abc', revision: 3, action: 'complete' })).toThrow();
});
