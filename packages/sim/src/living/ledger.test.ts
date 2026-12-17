import { describe, expect, it } from 'vitest';
import { applyDelivery, createDeliveryLedger, type DeliveryLedger } from './ledger.js';

const town = 'Willowharbour';
const offer = { town, job: 'supper', kind: 'offer', request: '1', payer: 'Nell', source: 'dock',
  destination: 'kitchen', quantity: 6 - 2 - 1, wage: 30 } as const;
const attempt = { town, job: offer.job, generation: 1, worker: 'Fin' };
const claim = { ...attempt, request: '2', kind: 'claim', expires: 10 } as const;
const pickup = { ...attempt, request: '3', kind: 'pickup', site: 'dock' } as const;
const deliver = { ...attempt, request: '4', kind: 'deliver', site: 'kitchen' } as const;
const cancel = { town, job: offer.job, generation: 1, request: 'cancel', kind: 'cancel' } as const;
const advance = { town, request: 'expire', kind: 'advance' } as const;
const back = { ...pickup, kind: 'return', generation: 2, request: 'return' } as const;

function start(name = town, units = 3, capacity = 3, bronze = 30) {
  return createDeliveryLedger(name, [
    { id: 'dock', item: 'fish', units, capacity: units, blocked: false },
    { id: 'kitchen', item: 'fish', units: 0, capacity, blocked: false },
  ], [
    { id: 'Nell', bronze, carryLimit: 0 },
    { id: 'Fin', bronze: 0, carryLimit: 3 },
    { id: 'Tavi', bronze: 0, carryLimit: 3 },
  ]);
}

function restore(state: DeliveryLedger): DeliveryLedger {
  return JSON.parse(JSON.stringify(state));
}

function carrying(state = start()) {
  const open = applyDelivery(state, 1, offer).state;
  const assigned = applyDelivery(restore(open), 2, claim).state;
  return restore(applyDelivery(restore(assigned), 3, pickup).state);
}

describe('town carriage', () => {
  it('settles three fish for 30 bronze exactly once across restarts', () => {
    const initial = start();
    const loaded = carrying(initial);
    expect(initial).toEqual(start());
    expect(loaded.bins.map(bin => bin.units)).toEqual([0, 0]);
    expect(loaded.jobs[0]).toMatchObject({ phase: 'carrying', worker: 'Fin', quantity: 3 });
    expect(applyDelivery(loaded, 4, pickup).state).toEqual(loaded);
    expect(() => applyDelivery(loaded, 4, { ...pickup, request: 'again' })).toThrow();
    const { state, receipt } = applyDelivery(loaded, 5, deliver);
    expect(receipt).toEqual({ ...attempt, payer: 'Nell', source: 'dock', destination: 'kitchen',
      tick: 5, item: 'fish', quantity: 3, wage: 30 });
    const saved = restore(state);
    expect(applyDelivery(saved, 99, deliver)).toEqual({ state, receipt });
    const retry = applyDelivery(saved, 99, { ...deliver, request: 'retry' });
    expect(retry.receipt).toEqual(receipt);
    expect(retry.state.accounts.map(row => row.bronze)).toEqual([0, 30, 0]);
    expect(retry.state.bins.map(row => row.units)).toEqual([0, 3]);
    expect(retry.state.jobs).toHaveLength(1);
    expect(() => applyDelivery(saved, 6, cancel)).toThrow();
    expect(() => applyDelivery(saved, 6, { ...deliver, worker: 'Tavi' })).toThrow(/reused/);
  });

  it('isolates identical local IDs and rejects mixed towns', () => {
    const other = start('Orchard');
    const open = applyDelivery(other, 1, { ...offer, town: other.town }).state;
    expect(() => applyDelivery(open, 2, claim)).toThrow(/town/);
    expect(applyDelivery(carrying(), 4, deliver).receipt?.town).toBe(town);
    expect(open.jobs[0]?.phase).toBe('offered');
    expect(open.accounts[0]?.bronze).toBe(30);
  });

  it.each([[6, 6, 30, 'funds'], [3, 6, 60, 'stock'], [6, 3, 60, 'full']] as const)(
    'holds resources (%i, %i, %i) and frees them on cancellation', (units, space, bronze, reason) => {
      const open = applyDelivery(start(town, units, space, bronze), 1, offer).state;
      const second = { ...offer, request: 'second', job: 'lunch' };
      expect(applyDelivery(open, 2, { ...offer, request: 'duplicate' }).state.jobs).toHaveLength(1);
      expect(() => applyDelivery(open, 2, { ...second, job: offer.job, wage: 1 })).toThrow(/changed/);
      expect(() => applyDelivery(open, 2, second)).toThrow(reason);
      const freed = applyDelivery(open, 2, cancel).state;
      expect(applyDelivery(freed, 3, second).state.jobs[1]?.phase).toBe('offered');
    });

  it('serializes rival claims and rejects late actions at the lease boundary', () => {
    const open = applyDelivery(start(town, 6, 6, 60), 1, offer).state;
    const assigned = applyDelivery(open, 2, claim).state;
    const rival = { ...claim, worker: 'Tavi', request: 'rival', expires: 20 };
    expect(() => applyDelivery(assigned, 3, rival)).toThrow(/claimed/);
    const second = applyDelivery(assigned, 3, { ...offer, request: 'second', job: 'lunch' }).state;
    expect(() => applyDelivery(second, 4, { ...claim, job: 'lunch', request: 'busy' })).toThrow(/busy/);
    expect(() => applyDelivery(assigned, 10, pickup)).toThrow(/stale/);
    const expired = applyDelivery(assigned, 10, advance).state;
    expect(expired.jobs[0]).toMatchObject({ phase: 'queued', worker: null, generation: 2 });
    const reopened = applyDelivery(expired, 11, { ...cancel, kind: 'reoffer', generation: 2 }).state;
    const next = applyDelivery(reopened, 12, { ...rival, generation: 2 }).state;
    expect(() => applyDelivery(next, 13, pickup)).toThrow(/stale/);
    expect(applyDelivery(next, 13, claim).state).toEqual(next);
    const replacement = { worker: 'Tavi', generation: 2 };
    const loaded = applyDelivery(next, 14, { ...pickup, ...replacement }).state;
    const paid = applyDelivery(loaded, 15, { ...deliver, ...replacement }).state;
    expect(paid.accounts.map(row => row.bronze)).toEqual([30, 0, 30]);
  });

  it('releases all holds on expiry and must fund a reoffer again', () => {
    const open = applyDelivery(start(), 1, offer).state;
    const assigned = applyDelivery(open, 2, claim).state;
    const competing = applyDelivery(assigned, 10, { ...offer, request: 'second', job: 'lunch' }).state;
    expect(() => applyDelivery(competing, 11, { ...cancel, kind: 'reoffer', generation: 2 })).toThrow(/funds/);
  });

  it.each([cancel, advance])('retains custody through $kind and requires a revisioned return', command => {
    const loaded = carrying();
    expect(() => applyDelivery(loaded, 10, deliver)).toThrow(/stale/);
    const pending = restore(applyDelivery(loaded, command === cancel ? 4 : 10, command).state);
    expect(pending.jobs[0]).toMatchObject({ phase: 'returning', worker: 'Fin', generation: 2 });
    expect(pending.bins[0]?.units).toBe(0);
    expect(() => applyDelivery(pending, 11, { ...back, worker: 'Tavi' })).toThrow();
    const returned = applyDelivery(pending, 11, back).state;
    expect(returned.bins).toEqual(start().bins);
    expect(returned.accounts).toEqual(start().accounts);
    expect(applyDelivery(restore(returned), 12, back).state).toEqual(returned);
    expect(() => applyDelivery(returned, 12, { ...back, request: 'twice' })).toThrow();
  });

  it('keeps blocked freight safe until reopening and renewal', () => {
    const access = { town, request: 'close', kind: 'access', bin: 'kitchen', blocked: true } as const;
    const blocked = applyDelivery(carrying(), 4, access).state;
    expect(() => applyDelivery(blocked, 5, deliver)).toThrow(/blocked/);
    const extended = applyDelivery(blocked, 9, { ...claim, kind: 'renew', expires: 15, request: 'renew' }).state;
    const open = applyDelivery(extended, 12, { ...access, request: 'open', blocked: false }).state;
    expect(applyDelivery(open, 13, deliver).receipt?.tick).toBe(13);
  });

  it('protects the return space and rechecks physical capacity on arrival', () => {
    const loaded = carrying(start(town, 3, 3, 60));
    loaded.bins.push({ id: 'boat', item: 'fish', units: 3, capacity: 3, blocked: false });
    expect(() => applyDelivery(loaded, 4, { ...offer, source: 'boat', destination: 'dock', job: 'other', request: 'other' })).toThrow(/full/);
    loaded.bins[1]!.units = 1;
    expect(() => applyDelivery(loaded, 4, deliver)).toThrow(/full/);
    expect(loaded.jobs[0]?.phase).toBe('carrying');
  });

  it('rejects unsafe amounts and rolls back a failed credit', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => applyDelivery(start(), bad, offer)).toThrow();
      expect(() => applyDelivery(start(), 1, { ...offer, wage: bad })).toThrow();
      expect(() => applyDelivery(start(), 1, { ...offer, quantity: bad })).toThrow();
    }
    const loaded = carrying();
    loaded.accounts[1]!.bronze = Number.MAX_SAFE_INTEGER;
    const before = restore(loaded);
    expect(() => applyDelivery(loaded, 2, deliver)).toThrow();
    expect(() => applyDelivery(loaded, 4, deliver)).toThrow();
    expect(loaded).toEqual(before);
  });
});
