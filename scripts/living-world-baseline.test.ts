import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { advanceReplay, restoreReplay, runSupper, startReplay, supperFixture } from './living-world-baseline.js';

describe('Living World stage 0 supper replay', () => {
  it('starts with a reproducible roster and settles three fish at the real cooking boundaries', () => {
    const fixture = supperFixture(false);
    const before = structuredClone(fixture);
    const run = runSupper(fixture);
    expect(fixture).toEqual(before);
    expect(runSupper(supperFixture(false))).toEqual(run);
    expect(fixture.contentHash).toBe(bootstrapContentRegistry().contentHash);
    expect(fixture.towns[0]?.rooms).toEqual({ east: '4294966931', west: '4294966930' });
    expect(run.trace.map(event => event.tick)).toEqual([18800, 19600, 27600]);
    expect(run.trace[0]?.checkpoint.towns[0]).toMatchObject({
      pantryCooked: 3, pierRaw: 0, startedTick: 18800, slots: [{ itemKind: 'raw_fish', quantity: 3 }, null, null],
    });
    expect(run.trace[1]?.checkpoint.towns[0]).toMatchObject({
      startedTick: 19600, slots: [{ itemKind: 'raw_fish', quantity: 2 }, { itemKind: 'cooked_fish', quantity: 1 }, null],
    });
    expect(run.trace[2]?.checkpoint.towns[0]).toMatchObject({
      served: 6, pantryCooked: 0, budgetBronze: 470, porterBronze: 30, slots: [null, null, null], startedTick: null,
    });
  });

  it('keeps a blocked shipment and its fee at origin without affecting the control town', () => {
    const open = runSupper(supperFixture(false));
    const blocked = runSupper(supperFixture(true));
    expect(blocked.finalHash).not.toBe(open.finalHash);
    expect(blocked.trace.map(step => step.checkpoint.towns[1])).toEqual(open.trace.map(step => step.checkpoint.towns[1]));
    expect(blocked.trace[2]?.checkpoint.towns[0]).toMatchObject({
      served: 3, bookings: 6, pierRaw: 3, budgetBronze: 500, porterBronze: 0, slots: [null, null, null],
    });
  });

  it.each([false, true])('resumes from every serialized checkpoint exactly once (blocked=%s)', blocked => {
    const fixture = supperFixture(blocked);
    const expected = runSupper(fixture).trace;
    let state = startReplay(fixture);
    for (const { checkpoint } of expected) {
      state = advanceReplay(fixture, restoreReplay(fixture, JSON.stringify(state)));
      expect(state).toEqual(checkpoint);
    }
    const done = restoreReplay(fixture, JSON.stringify(state));
    expect(() => advanceReplay(fixture, done)).toThrow('No remaining supper event');
  });

  it('refuses changed stock, shifted cursors, other scenarios and changed content', () => {
    const fixture = supperFixture();
    const state = advanceReplay(fixture, startReplay(fixture));
    expect(() => restoreReplay(fixture, '{"cursor":-1}')).toThrow('Invalid replay cursor');
    expect(() => restoreReplay(fixture, JSON.stringify({ ...state, cursor: 2 }))).toThrow('Checkpoint mismatch');
    expect(() => restoreReplay(supperFixture(false), JSON.stringify(state))).toThrow('Checkpoint mismatch');
    state.towns[0]!.pierRaw++;
    expect(() => restoreReplay(fixture, JSON.stringify(state))).toThrow('Checkpoint mismatch');
    expect(() => startReplay({ ...fixture, contentHash: 'old' })).toThrow('Replay content or timing changed');
  });

  it('rejects overlapping identities and a delivery scheduled after service', () => {
    const fixture = supperFixture();
    expect(() => startReplay({ ...fixture, towns: [...fixture.towns, fixture.towns[0]!] })).toThrow('Duplicate town');
    expect(() => startReplay({ ...fixture, deliveryTick: fixture.supperTick + 1 })).toThrow('Invalid supper timeline');
  });
});
