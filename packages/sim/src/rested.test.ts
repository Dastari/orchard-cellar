import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { restedAfter, restedNumbers, spendRest } from './rested.js';

const HOUR = 3_600_000_000n, numbers = { hours: 12, extraPercent: 50, fullPercent: 4, fullLeast: 200 };

describe('rested', () => {
  it('has its numbers in the content', () => {
    const registry = bootstrapContentRegistry(), balances = new Map(registry.balances), row = balances.get('balance:rested_hours')!;
    expect(restedNumbers(registry)).toEqual(numbers);
    balances.set('balance:rested_hours', { ...row, value: 24 } as typeof row); expect(restedNumbers({ ...registry, balances }).hours).toBe(24);
  });
  it('grows with the time away until it is full, and no further', () => {
    expect([0n, 1n, 6n, 12n, 500n].map((hours) => restedAfter(numbers, 0n, 100_000n, hours * HOUR))).toEqual([0n, 333n, 2_000n, 4_000n, 4_000n]);
    expect(restedAfter(numbers, 3_000n, 100_000n, 6n * HOUR)).toBe(4_000n);
    expect(restedAfter(numbers, 0n, 0n, 12n * HOUR)).toBe(200n);
  });
  it('is never less after a pause than before, also when a clock runs backwards or the numbers shrink', () => {
    for (const away of [-5n, 0n, 1n, HOUR]) for (const left of [0n, 100n, 199n, 200n, 5_000n]) expect(restedAfter(numbers, left, 1_000n, away)).toBeGreaterThanOrEqual(left);
  });
  it('gives half as much again, one more for the smallest piece, and ends exactly', () => {
    expect(spendRest(numbers, 100n, 10n)).toEqual({ extra: 5n, left: 95n }); expect(spendRest(numbers, 100n, 1n)).toEqual({ extra: 1n, left: 99n });
    expect(spendRest(numbers, 3n, 10n)).toEqual({ extra: 3n, left: 0n }); expect(spendRest(numbers, 0n, 10n)).toEqual({ extra: 0n, left: 0n });
    expect(spendRest({ ...numbers, extraPercent: 0 }, 100n, 10n)).toEqual({ extra: 0n, left: 100n });
    let left = 777n, extra = 0n; while (left > 0n) { const next = spendRest(numbers, left, 8n); extra += next.extra; left = next.left; } expect(extra).toBe(777n);
  });
});
