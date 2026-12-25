import { expect, it, vi } from 'vitest';
import { sameBytes, WorkAhead } from './work-ahead.js';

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

it('knows the bytes of a row again only when every one of them is the same', () => {
  for (const size of [0, 1, 3, 4, 7, 64, 1001]) for (const offset of [0, 1, 4]) {
    const one = new Uint8Array(new ArrayBuffer(size + offset), offset).map((_, index) => index * 7), two = Uint8Array.from(one), work = new WorkAhead();
    expect(sameBytes(one, two)).toBe(true); expect(work.blob('h', one)).toBe(one); expect(work.blob('h', two)).toBe(one);
    for (const index of new Set([0, size >> 1, size - 1])) if (index >= 0 && index < size) {
      const other = Uint8Array.from(one); other[index]! ^= 1;
      expect(sameBytes(one, other)).toBe(false); expect(work.blob('h', other)).toBe(other); expect(work.blob('h', one)).toBe(one);
    }
    expect(sameBytes(one, new Uint8Array(size + 1))).toBe(false);
  }
});
