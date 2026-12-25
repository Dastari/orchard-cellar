import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { flightDirection, flightNumber, statusBalance, STATUS_BALANCE_ROWS, stepWithStatus } from './combat-status.js';

const registry = bootstrapContentRegistry(), row = (kind: string, amount = 0) => ({ kind, amount });
describe('statuses', () => {
  it('read every number from the balance rows', () => {
    for (const id of Object.values(STATUS_BALANCE_ROWS)) expect(registry.balances.get(`balance:${id}`), id).toMatchObject({ group: 'combat.statuses' });
    const rows = new Map(registry.balances); rows.set('balance:status_slowed_slow', { ...registry.balances.get('balance:status_slowed_slow')!, value: 7 } as never);
    expect(statusBalance({ balances: rows } as never).slowed).toBe(7);
  });
  it('fear knows the way from what frightens, whichever side it stands on', () => {
    const at = { x: 0, y: 0 }, away = (x: number, y: number) => flightDirection(flightNumber({ x, y }, at));
    expect([away(0, 10), away(-10, 10), away(-10, 0), away(-10, -10), away(0, -10), away(10, -10), away(10, 0), away(10, 10)])
      .toEqual(['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft']);
  });
  it('take the feet, turn them round, or slow them, and only the worst that slows counts', () => {
    expect(stepWithStatus([], 'left', 1250)).toEqual({ direction: 'left', permille: 1250 });
    expect(stepWithStatus([row('slowed', 40), row('chilled', 25)], 'left', 1000)).toEqual({ direction: 'left', permille: 600 });
    expect(stepWithStatus([row('rooted'), row('slowed', 40)], 'left', 1000).direction).toBeNull();
    expect(stepWithStatus([row('afraid', 2)], 'left', 1000).direction).toBe('right');
    // Fear moves nobody who stands still, and burning no feet.
    expect(stepWithStatus([row('afraid', 2)], null, 1000).direction).toBeNull(); expect(stepWithStatus([row('burning', 900)], 'up', 1000)).toEqual({ direction: 'up', permille: 1000 });
  });
});
