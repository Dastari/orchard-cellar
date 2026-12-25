import { expect, it, vi } from 'vitest';
import { WorkAhead } from './work-ahead.js';

it('gives an answer again only for exactly the same input', () => {
  const work = new WorkAhead(), row = { a: 1 }, answer = vi.fn(() => ({}));
  const first = work.once('head', ['text', 3, row], answer);
  expect(work.once('head', [`te${'xt'}`, 3, row], answer)).toBe(first);
  expect(answer).toHaveBeenCalledTimes(1);
  // Another text, another number, an equal but different object, more or less input, another name, another call.
  for (const input of [['other', 3, row], ['text', 4, row], ['text', 3, { a: 1 }], ['text', 3], ['text', 3, row, undefined]]) {
    work.once('head', ['text', 3, row], () => first);
    expect(work.once('head', input, answer)).not.toBe(first);
  }
  expect(work.once('chunks', ['text', 3, row], answer)).not.toBe(first);
  expect(new WorkAhead().once('head', ['text', 3, row], answer)).not.toBe(first);
});

it('keeps nothing of work that failed', () => {
  const work = new WorkAhead();
  expect(() => work.once('chunks', ['m'], () => { throw new Error('chunk_shadow_blob_missing'); })).toThrow('missing');
  expect(work.once('chunks', ['m'], () => 'looked at again')).toBe('looked at again');
});
