import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { RestNews } from './rested.js';

const registry = bootstrapContentRegistry();
describe('the words about rest', () => {
  it('come once on coming back, and once when it is used up', () => {
    const news = new RestNews(), read = (left: bigint, session = 'a') => news.read(session, registry, left);
    expect(read(400n)).toBe('You are well rested: 50% more experience for the next 800 points'); expect(read(400n)).toBeNull(); expect(read(5n)).toBeNull();
    expect(read(0n)).toBe('You are no longer rested'); expect(read(0n)).toBeNull(); expect(read(30n, 'b')).toBeNull(); expect(read(0n, 'c')).toBeNull();
  });
});
