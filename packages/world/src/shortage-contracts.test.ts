import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { openInn, runInn } from './inn-orders.js';
import {
  innOffer,
  refreshInnContracts,
  replyToInn,
  publishShortage,
  expireContract,
  replyToContract,
  type ContractTransaction,
} from './shortage-contracts.js';
import type { Contract, Reply, Shortage } from '../../sim/src/living/shortage-contracts.js';

const registry = bootstrapContentRegistry();
const worker = { kind: 'player', id: 'alice' } as const;
const unlock = { kind: 'recipe', id: 'test_fish_pie' } as const;
function rewards() {
  const known = new Set<string>();
  return {
    credit: vi.fn(),
    reputation: vi.fn(),
    canLearn: () => !known.has(unlock.id),
    teachOnce: vi.fn(() => known.add(unlock.id)),
  };
}
const ctx = {
  worker,
  eligible: true,
  unlock,
  at: () => true,
  learned: false,
  debit: vi.fn(),
  tick: 1,
};
function kitchen() {
  return runInn(registry, openInn(registry), 0, 'check', {
    ...ctx,
    actor: worker.id,
  }).state;
}
it('takes a real funded inn shortage through reconnect, pickup, receipt and a single reward', () => {
  const tx = rewards();
  let state = kitchen();
  function command(action: Reply['action']) {
    const offer = innOffer(state, worker, true, unlock)!;
    return { action, revision: offer.revision, shortageId: offer.shortageId };
  }
  expect(innOffer(state, worker, true, unlock)).toMatchObject({
    quantity: 3,
    budgetBronze: 30,
    item: 'raw_fish',
  });
  const accept = command('accept');
  state = replyToInn(registry, state, accept, { ...ctx, tick: 2 }, tx);
  state = JSON.parse(JSON.stringify(state));
  expect(() => replyToInn(registry, state, accept, ctx, tx)).toThrow();
  expect(() => replyToInn(registry, state, command('complete'), { ...ctx, tick: 3 }, tx)).toThrow();
  state = replyToInn(registry, state, command('pickup'), { ...ctx, tick: 3 }, tx);
  const complete = command('complete');
  expect(() => replyToInn(registry, state, complete, { ...ctx, tick: 4, at: () => false }, tx)).toThrow();
  expect(tx.credit).not.toHaveBeenCalled();
  state = replyToInn(registry, state, complete, { ...ctx, tick: 4 }, tx);
  expect(state.fish.bins.map((b) => b.units)).toEqual([3, 3]);
  expect(state.fish.accounts[0]?.bronze).toBe(470);
  expect(innOffer(state, worker, true, unlock)).toBeNull();
  expect(() => replyToInn(registry, state, complete, { ...ctx, tick: 5 }, tx)).toThrow();
  expect(tx.credit).toHaveBeenCalledExactlyOnceWith(worker, 30n);
  expect(tx.reputation).toHaveBeenCalledExactlyOnceWith(worker, 'willowharbour', 1);
  expect(tx.teachOnce).toHaveBeenCalledExactlyOnceWith(worker, unlock);
});
it('suppresses unfunded or covered requests and rejects stale deadlines', () => {
  const state = kitchen();
  const offer = innOffer(state, worker, true, null)!;
  expect(() =>
    replyToInn(
      registry,
      state,
      { ...offer, action: 'accept' },
      { ...ctx, tick: offer.deadlineTick },
      rewards(),
    ),
  ).toThrow();
  state.fish.accounts[0]!.bronze = 29;
  expect(innOffer(state, worker, true, null)).toBeNull();
  state.fish.accounts[0]!.bronze = 30;
  state.fish.bins[1]!.units = 3;
  expect(innOffer(state, worker, true, null)).toBeNull();
});
it('reserves once per occurrence, refunds cancellation and timeout, repeats wages without relearning', () => {
  const rows = new Map<string, Contract>();
  const tx: ContractTransaction = {
    ...rewards(),
    find: (id) => rows.get(id),
    save: (row) => rows.set(row.shortageId, row),
    eligible: () => true,
    funds: vi.fn(),
    applyOnce: vi.fn(),
    evidence: (row) => ({ ...row, worker, tick: 4, receiptId: row.shortageId }),
  };
  const terms: Shortage = {
    shortageId: 'a',
    town: 'town',
    business: 'inn',
    issuer: 'nell',
    destination: 'room',
    kind: 'manufacturing',
    item: 'bed',
    quantity: 1,
    budgetBronze: 12000,
    deadlineTick: 50,
    unlock,
  };
  for (const shortageId of ['a', 'b', 'c', 'd']) {
    publishShortage(tx, { ...terms, shortageId }, 1);
    publishShortage(tx, { ...terms, shortageId }, 2);
    replyToContract(tx, worker, { shortageId, revision: 1, action: 'accept' }, 3);
    if (shortageId === 'a') {
      expireContract(tx, shortageId, 50);
      expireContract(tx, shortageId, 51);
    } else
      replyToContract(
        tx,
        worker,
        {
          shortageId,
          revision: 2,
          action: shortageId === 'b' ? 'cancel' : 'complete',
        },
        5,
      );
    expect(() => replyToContract(tx, worker, { shortageId, revision: 2, action: 'complete' }, 6)).toThrow();
  }
  expect(vi.mocked(tx.funds).mock.calls.map((c) => c[1])).toEqual([
    'reserve',
    'refund',
    'reserve',
    'refund',
    'reserve',
    'consume',
    'reserve',
    'consume',
  ]);
  expect(tx.credit).toHaveBeenCalledTimes(2);
  expect(tx.teachOnce).toHaveBeenCalledTimes(1);
});
it('reposts unclaimed shortages and recovers an expired cargo without payment', () => {
  const initial = kitchen();
  const old = innOffer(initial, worker, true, null)!;
  const tick = old.deadlineTick;
  const check = { ...ctx, actor: worker.id, tick };
  let state = refreshInnContracts(registry, initial, check);
  const offer = innOffer(state, worker, true, null)!;
  expect(offer.shortageId).not.toBe(old.shortageId);
  const tx = rewards();
  state = replyToInn(registry, state, { ...offer, action: 'accept' }, { ...ctx, tick }, tx);
  state = replyToInn(
    registry,
    state,
    { ...offer, revision: state.revision, action: 'pickup' },
    { ...ctx, tick: tick + 1 },
    tx,
  );
  state = refreshInnContracts(registry, state, { ...check, tick: offer.deadlineTick });
  const recovery = innOffer(state, worker, true, null)!;
  expect(recovery.actions).toEqual(['return']);
  state = replyToInn(
    registry,
    state,
    { ...recovery, action: 'return' },
    { ...ctx, tick: offer.deadlineTick + 1 },
    tx,
  );
  expect(state.fish.bins.map((b) => b.units)).toEqual([6, 0]);
  expect(tx.credit).not.toHaveBeenCalled();
});
