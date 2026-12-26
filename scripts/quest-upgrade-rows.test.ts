import { describe, expect, it } from 'vitest';
import { sameRowsAfterUpdate, type UpgradeTable } from './quest-upgrade-rows.js';

const table = (names: readonly string[], ...rows: (readonly unknown[])[]): UpgradeTable => ({ schema: { elements: names.map(some => ({ name: { some } })) }, rows });
const before = table(['id', 'quantity'], ['chest', 3], ['bag', 1]);

describe('the rows of a table after an update', () => {
  it('may stand in another order', () => { expect(sameRowsAfterUpdate('cells', before, table(['id', 'quantity'], ['bag', 1], ['chest', 3]))).toBe(0); });
  it('may have a new column behind the old ones, with the same in every row', () => {
    expect(sameRowsAfterUpdate('cells', before, table(['id', 'quantity', 'label'], ['chest', 3, [1, []]], ['bag', 1, [1, []]]))).toBe(1);
  });
  it('must all be there, with their values', () => {
    expect(() => sameRowsAfterUpdate('cells', before, table(['id', 'quantity', 'label'], ['chest', 3, [1, []]]))).toThrow(/cells changed/);
    expect(() => sameRowsAfterUpdate('cells', before, table(['id', 'quantity'], ['chest', 2], ['bag', 1]))).toThrow(/cells changed/);
  });
  it('must keep every column in its place', () => {
    expect(() => sameRowsAfterUpdate('cells', before, table(['id', 'label', 'quantity'], ['chest', 'x', 3], ['bag', 'x', 1]))).toThrow(/another shape/);
    expect(() => sameRowsAfterUpdate('cells', before, table(['id'], ['chest'], ['bag']))).toThrow(/another shape/);
  });
  it('hold no different things in a new column', () => {
    expect(() => sameRowsAfterUpdate('cells', before, table(['id', 'quantity', 'label'], ['chest', 3, 'a'], ['bag', 1, 'b']))).toThrow(/different things/);
  });
});
