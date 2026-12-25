import { describe, expect, it } from 'vitest';
import { quietApplied, quietBlowPermille, quietDamage, standsBehind, type QuietBlow } from './quiet-blow.js';

const blow: QuietBlow = { target: 'common', by: 'melee', behind: true, low: true, shroud: 2, alarmed: false, first: true };
const worth = (change: Partial<QuietBlow> = {}) => quietBlowPermille({ ...blow, ...change });

describe('the blow from behind', () => {
  it('counts in the back third only', () => {
    const at = { x: 0, y: 0, facing: 'down' as const };
    expect(standsBehind(at, { x: 0, y: -256 })).toBe(true);
    expect(standsBehind(at, { x: 200, y: -256 })).toBe(true);
    expect(standsBehind(at, { x: 256, y: -100 })).toBe(false);
    expect(standsBehind(at, { x: 0, y: 256 })).toBe(false);
    expect(standsBehind(at, { x: 0, y: 0 })).toBe(false);
    expect(standsBehind({ ...at, facing: 'left' }, { x: 256, y: 0 })).toBe(true);
  });
  it('is worth less the stronger the target', () => {
    expect([worth(), worth({ target: 'strong' }), worth({ target: 'boss' }), worth({ target: 'animal' })]).toEqual([3_000, 2_000, 1_500, 2_000]);
  });
  it('is nothing special from the front, upright, after the first blow or once somebody is awake', () => {
    for (const change of [{ behind: false }, { low: false }, { first: false }, { alarmed: true }]) expect(worth(change)).toBe(1_000);
    // A boss is always awake, and still only the first blow counts.
    expect(worth({ target: 'boss', alarmed: true })).toBe(1_500);
    expect(worth({ target: 'boss', alarmed: true, first: false })).toBe(1_000);
  });
  it('gives an arrow out of hiding half as much again, from any side', () => {
    expect(worth({ by: 'bow', behind: false })).toBe(1_500);
    expect(worth({ by: 'bow', shroud: 0 })).toBe(1_000);
    expect(worth({ by: 'bow', target: 'boss' })).toBe(1_000);
  });
  it('is never a lucky hit as well', () => {
    expect(quietDamage(1_000, false, 3_000)).toBe(3_000);
    expect(quietDamage(1_500, true, 3_000)).toBe(3_000);
    expect(quietDamage(1_500, true, 1_000)).toBe(1_500);
  });
  it('fells whoever is common, while the strong and the great only stagger', () => {
    expect(quietApplied('common', 20, 20)).toBe(20); expect(quietApplied('animal', 5, 5)).toBe(5);
    expect(quietApplied('strong', 20, 20)).toBe(19); expect(quietApplied('boss', 200, 50)).toBe(50);
    expect(quietApplied('strong', 1, 1)).toBe(0);
  });
});
