import { describe, expect, it } from 'vitest';
import { BoundedKeyedQueue, KeyedStore, StoreWithout } from './keyed-store.js';

describe('persistent keyed store', () => {
  it('versions mutations without invalidating identical snapshots', () => {
    const store = new KeyedStore<number, object>(), row = {};
    expect(store.revision).toBe(0); store.set(1, row); expect(store.revision).toBe(1);
    store.set(1, row); store.delete(99); expect(store.revision).toBe(1);
    store.set(1, {}); expect(store.revision).toBe(2); store.delete(1); expect(store.revision).toBe(3);
    store.clear(); expect(store.revision).toBe(3); store.set(2, row); store.clear(); expect(store.revision).toBe(5);
  });
  it('updates in place and iterates values without rebuilding arrays', () => {
    const store = new KeyedStore<number, { id: number; name: string }>();
    store.set(1, { id: 1, name: 'apple' });
    store.set(1, { id: 1, name: 'pear' });
    store.set(2, { id: 2, name: 'plum' });
    expect([...store].map((row) => row.name)).toEqual(['pear', 'plum']);
    expect(store.find((row) => row.id === 2)?.name).toBe('plum');
    expect(store.length).toBe(2);
    store.delete(1);
    expect(store.get(1)).toBeUndefined();
  });
});

describe('bounded keyed queue', () => {
  it('caps background commits per identity and drains retained order', () => {
    const queue = new BoundedKeyedQueue<string, number>(3);
    for (let value = 0; value < 10; value += 1) queue.push('alice', value);
    queue.push('bob', 20);
    expect(queue.size).toBe(4);
    const drained: number[] = [];
    queue.drain((value) => drained.push(value));
    expect(drained).toEqual([7, 8, 9, 20]);
    expect(queue.size).toBe(0);
  });
});

describe('a store without some of its rows', () => {
  it('leaves them out everywhere, and says that it changed', () => {
    const all = new KeyedStore<number, string>(), seen = new StoreWithout(all);
    all.set(1, 'one'); all.set(2, 'two'); const before = seen.revision;
    expect([...seen]).toEqual(['one', 'two']);
    seen.hide(new Set([2, 9]));
    expect([...seen]).toEqual(['one']); expect([seen.size, seen.length, seen.get(2), seen.get(1), seen.hides(2)]).toEqual([1, 1, undefined, 'one', true]);
    expect(seen.find((value) => value === 'two')).toBeUndefined(); expect(all.get(2)).toBe('two');
    const hidden = seen.revision; expect(hidden).toBeGreaterThan(before); seen.hide(new Set([9, 2])); expect(seen.revision).toBe(hidden);
    all.set(3, 'three'); expect(seen.revision).toBeGreaterThan(hidden); seen.hide(new Set()); expect(seen.size).toBe(3);
  });
});
