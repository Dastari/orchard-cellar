import { describe, expect, it, vi } from 'vitest';
import { onceFor } from './once-for.js';

describe('onceFor', () => {
  it('computes once per frozen input and always for one that can still change', () => {
    const compute = vi.fn((value: readonly number[]) => value.length), size = onceFor(compute);
    const frozen = Object.freeze([1, 2]), open = [1];
    expect([size(frozen), size(frozen)]).toEqual([2, 2]);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(size(Object.freeze([1, 2]))).toBe(2);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(size(open)).toBe(1); open.push(2);
    expect(size(open)).toBe(2);
  });
});
