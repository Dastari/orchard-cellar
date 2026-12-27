import { expect, it, vi } from 'vitest';
import { KeyedStore } from './net/keyed-store.js';
import { rememberLast, rememberRows } from './remember-last.js';

it('works out an answer again only when an input is another one', () => {
  const work = vi.fn((list: readonly number[], times: number) => list.map(value => value * times)), remembered = rememberLast(work);
  const list = [1, 2], first = remembered(list, 2);
  expect(first).toEqual([2, 4]);
  expect(remembered(list, 2)).toBe(first);
  expect(work).toHaveBeenCalledTimes(1);
  expect(remembered(list, 3)).toEqual([3, 6]);
  expect(remembered([1, 2], 3)).toEqual([3, 6]);
  expect(work).toHaveBeenCalledTimes(3);
});

it('reads the rows of a store again after every change, and those of another store', () => {
  const ranks = rememberRows<{ readonly id: string; readonly rank: number }, Record<string, number>>(rows => Object.fromEntries([...rows].map(({ id, rank }) => [id, rank])));
  const store = new KeyedStore<string, { id: string; rank: number }>();
  const none = ranks(store);
  expect(none).toEqual({});
  store.set('a', { id: 'a', rank: 1 });
  const one = ranks(store);
  expect(one).toEqual({ a: 1 });
  expect(ranks(store)).toBe(one);
  store.set('a', { id: 'a', rank: 2 });
  expect(ranks(store)).toEqual({ a: 2 });
  store.delete('a');
  expect(ranks(store)).toEqual({});
  const other = new KeyedStore<string, { id: string; rank: number }>(); other.set('b', { id: 'b', rank: 3 });
  expect(ranks(other)).toEqual({ b: 3 });
});

it('never keeps the rows of a list that cannot say when it changes', () => {
  const count = rememberRows<number, number>(rows => [...rows].length), list = [1];
  expect(count(list)).toBe(1);
  list.push(2);
  expect(count(list)).toBe(2);
});
