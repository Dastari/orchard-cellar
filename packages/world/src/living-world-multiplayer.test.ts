import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { expect, it, vi } from 'vitest';
import { innAttendance, innBoard, innLot, openInn, runInn, type InnState } from './inn-orders.js';

const registry = bootstrapContentRegistry();
const site = (spaceId: number, x: number, y: number) =>
  innAttendance(registry, { spaceId, x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED });
const kitchen = site(65520, 18, 13);
const landing = site(0, 204, 400);
const farm = site(0, 128, 457);

// Every command starts from persisted data, including retries after a lost response.
function scenario() {
  let snapshot = JSON.stringify(openInn(registry));
  const read = (): InnState => JSON.parse(snapshot);
  const wages = { alice: 0, bob: 0 };
  const debit = vi.fn();
  function act(actor: keyof typeof wages, tick: number, action: string, at = kitchen, revision = read().revision) {
    const result = runInn(registry, read(), revision, action, { actor, tick, at, learned: true, debit });
    snapshot = JSON.stringify(result.state);
    wages[actor] += result.pay;
  }
  return { act, read, wages, debit };
}

it('keeps concurrent farm and fish deliveries separate across reconnect and lost acknowledgements', () => {
  const { act, read, wages, debit } = scenario();
  act('bob', 0, 'plant', farm);
  act('bob', 18000, 'harvest', farm);
  act('bob', 54000, 'open', farm);
  act('bob', 54000, 'cook', farm);
  const board = read().revision;
  act('alice', 54001, 'accept');
  expect(() => act('bob', 54001, 'accept', kitchen, board)).toThrow('changed');
  expect(() => act('alice', 54002, 'lunch/accept')).toThrow('Finish');
  act('bob', 54002, 'lunch/accept');
  act('alice', 54003, 'dispatch', landing);
  const carrying = read();
  act('bob', 54004, 'lunch/dispatch', farm);
  expect(() => act('alice', 54005, 'receipt', kitchen, carrying.revision)).toThrow('changed');
  expect(() => act('bob', 54005, 'receipt')).toThrow('worker');
  expect(innLot(read().fish)).toEqual(innLot(carrying.fish));
  const retry = read().revision;
  act('alice', 54006, 'receipt');
  expect(read().last).toMatchObject({ quantity: 3, item: 'raw_fish', wage: 30 });
  act('bob', 54007, 'lunch/receipt');
  expect(() => act('alice', 54008, 'receipt', kitchen, retry)).toThrow('changed');
  expect(() => act('alice', 54008, 'receipt')).toThrow('No open');
  act('bob', 54009, 'lunch/serve');
  act('alice', 56406, 'serve');
  expect(read().served).toBe(3);
  expect(read().fish.accounts[0]?.bronze).toBe(470);
  expect(wages).toEqual({ alice: 30, bob: 10 });
  expect(debit.mock.calls).toEqual([['carrot_seeds', 2], ['potato_seeds', 1]]);
});

it('lets a second player recover expired fish and earn the wage only on redelivery', () => {
  const { act, read, wages } = scenario();
  act('alice', 0, 'accept');
  act('alice', 1, 'dispatch', landing);
  const old = read();
  act('bob', 12000, 'check');
  expect(read().fish.jobs[0]?.phase).toBe('returning');
  act('bob', 12001, 'return', landing);
  expect(read().fish.bins[0]?.units).toBe(6);
  expect(wages).toEqual({ alice: 0, bob: 0 });
  act('bob', 12002, 'accept');
  act('bob', 12003, 'dispatch', landing);
  expect(innLot(read().fish)?.lotId).not.toBe(innLot(old.fish)?.lotId);
  expect(() => act('alice', 12004, 'receipt', kitchen, old.revision)).toThrow('changed');
  expect(() => act('alice', 12004, 'receipt')).toThrow('worker');
  act('bob', 12005, 'receipt');
  expect(innBoard(read(), 'bob')).toContain('30 bronze to you');
  expect(innBoard(read(), 'alice')).toContain('30 bronze paid');
  expect(wages).toEqual({ alice: 0, bob: 30 });
  expect(read().fish.bins.map(bin => bin.units)).toEqual([3, 3]);
});
