import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { isLearnedMove, knowsLearnedMoves, quietBalance, quietOutcome, quietReach, trails, venomCenti, type ToolTarget } from './quiet-tools.js';
import { stepWithStatus } from './combat-status.js';
import { TILE_SIZE_FIXED } from './state.js';

const T = TILE_SIZE_FIXED, calm: ToolTarget = { nature: 'person', might: 'common', calm: true, asleep: false, wary: false };
describe('what a quiet tool does', () => {
  it('puts common people to sleep who know of nobody', () => {
    expect(quietOutcome('pipe', 'sleep', calm)).toBe('sleeps'); expect(quietOutcome('cosh', null, calm)).toBe('sleeps'); expect(quietOutcome('cloth', null, calm)).toBe('sleeps');
  });
  it('only slows somebody awake with a sleep dart, and offers nothing else', () => {
    const awake = { ...calm, calm: false };
    expect(quietOutcome('pipe', 'sleep', awake)).toBe('slowed'); expect(quietOutcome('cosh', null, awake)).toBeNull(); expect(quietOutcome('cloth', null, awake)).toBeNull();
  });
  it('is shaken off by the strong, and never works on a boss', () => {
    expect(quietOutcome('cosh', null, { ...calm, might: 'strong' })).toBe('shakes_off');
    for (const tool of ['pipe', 'cosh', 'cloth'] as const) expect(quietOutcome(tool, 'sleep', { ...calm, might: 'boss' })).toBeNull();
  });
  it('puts a guard to sleep and never hurts one, and not the same one again soon', () => {
    const guard: ToolTarget = { ...calm, nature: 'guard' };
    expect(quietOutcome('cosh', null, guard)).toBe('sleeps'); expect(quietOutcome('cosh', null, { ...guard, wary: true })).toBeNull();
    expect(quietOutcome('pipe', 'plain', guard)).toBeNull(); expect(quietOutcome('pipe', 'poison', guard)).toBeNull();
  });
  it('poisons what breathes', () => {
    expect(quietOutcome('pipe', 'poison', { ...calm, nature: 'beast' })).toBe('poisoned'); expect(quietOutcome('pipe', 'sleep', { ...calm, nature: 'beast' })).toBeNull(); expect(quietOutcome('pipe', 'poison', { ...calm, nature: 'lifeless' })).toBeNull();
    expect(quietOutcome('pipe', 'plain', { ...calm, nature: 'lifeless' })).toBe('hurt');
  });
});
it('keeps the two moves that have to be learned for common people out of town, and for nobody yet', () => {
  expect(knowsLearnedMoves()).toBe(false); expect(isLearnedMove('line', null)).toBe(true); expect(isLearnedMove('pipe', 'waxed')).toBe(true); expect(isLearnedMove('pipe', 'poison')).toBe(false);
  expect(quietOutcome('line', null, calm)).toBe('falls'); expect(quietOutcome('pipe', 'waxed', calm)).toBe('falls');
  expect(quietOutcome('line', null, { ...calm, might: 'strong' })).toBe('shakes_off'); expect(quietOutcome('pipe', 'waxed', { ...calm, calm: false })).toBe('poisoned');
  for (const other of [{ nature: 'guard' }, { nature: 'beast' }, { nature: 'lifeless' }, { might: 'boss' }] as const) { expect(quietOutcome('line', null, { ...calm, ...other })).toBeNull(); expect(quietOutcome('pipe', 'waxed', { ...calm, ...other })).toBeNull(); }
  expect(quietReach('pipe', { x: 0, y: T, low: false }, { x: 0, y: 0, facing: 'down' }, 7, 'waxed')).toBe(false);
});
it('lets a dart come from any side, and a cosh only from behind in the low walk', () => {
  const target = { x: 0, y: 0, facing: 'down' as const };
  expect(quietReach('pipe', { x: 0, y: 6 * T, low: false }, target, 7)).toBe(true); expect(quietReach('pipe', { x: 0, y: 8 * T, low: false }, target, 7)).toBe(false);
  expect(quietReach('cosh', { x: 0, y: -T, low: true }, target, 7)).toBe(true); expect(quietReach('cosh', { x: 0, y: -T, low: false }, target, 7)).toBe(false); expect(quietReach('cosh', { x: 0, y: T, low: true }, target, 7)).toBe(false);
});
it('takes its numbers from the content', () => {
  const balance = quietBalance(bootstrapContentRegistry());
  expect(balance).toEqual({ sleepTicks: 1_200, guardRestTicks: 36_000, dartTiles: 7, dartCenti: 300, venomCenti: 150, dragSlow: 67 });
  expect(quietBalance({ balances: new Map() } as never)).toEqual(balance);
  expect(venomCenti(balance, 10)).toBe(150); expect(venomCenti(balance, 20)).toBe(195);
});
it('trails a sleeper at arm length, at a third of the pace', () => {
  expect(trails({ x: 0, y: 0 }, { x: .5 * T, y: 0 })).toBeNull(); expect(trails({ x: 0, y: 0 }, { x: 2 * T, y: 0 })).toEqual({ x: Math.round(.8 * T), y: 0 });
  expect(stepWithStatus([{ kind: 'dragging', amount: 67 }], 'left', 1_000)).toEqual({ direction: 'left', permille: 330 });
});
