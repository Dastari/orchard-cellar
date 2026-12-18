import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { openInn, runInn, type InnState } from '../packages/world/src/inn-orders.js';

const registry = bootstrapContentRegistry();
const file = process.env.ORCHARD_VILLAGE_CHECKPOINT;
type Save = { inn: InnState; wallets: Record<'alice' | 'bob', number> };

// Simulated callers. The shell runner starts a fresh Vitest process at the
// handover boundary. Ordinary CI uses the same JSON boundary in memory.
it('settles one inn lot after restart, rival claims and lost receipt acknowledgement', () => {
  let save: Save = { inn: openInn(registry), wallets: { alice: 0, bob: 0 } };
  function act(actor: keyof Save['wallets'], action: string, tick: number, revision = save.inn.revision) {
    const result = runInn(registry, save.inn, revision, action, {
      actor,
      tick,
      learned: true,
      at: (site) => site === (action === 'dispatch' ? 'landing' : 'kitchen'),
      debit: () => {
        throw Error('unexpected external stock');
      },
    });
    save.inn = result.state;
    save.wallets[actor] += result.pay;
    conserved();
  }
  function conserved() {
    const { fish, cooked, served } = save.inn;
    const held = fish.jobs.reduce(
      (sum, j) => sum + (['carrying', 'returning'].includes(j.phase) ? j.quantity : 0),
      0,
    );
    expect(fish.bins.reduce((sum, b) => sum + b.units, 0) + held + cooked + served).toBe(6);
    expect(fish.accounts.reduce((sum, a) => sum + a.bronze, 0) + save.wallets.alice + save.wallets.bob).toBe(
      500,
    );
  }
  if (file && process.env.ORCHARD_VILLAGE_RESUME === '1') {
    save = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    act('alice', 'check', 1);
    const rev = save.inn.revision;
    act('alice', 'accept', 2);
    expect(() => act('bob', 'accept', 2, rev)).toThrow('changed');
    expect(() => act('bob', 'accept', 2)).toThrow('open order');
    act('alice', 'dispatch', 3);
    if (file) {
      writeFileSync(file, JSON.stringify(save), { flag: 'wx', mode: 0o600 });
      return;
    }
    save = JSON.parse(JSON.stringify(save));
  }
  conserved();
  expect(save.inn.fish.jobs[0]?.phase).toBe('carrying');
  const revision = save.inn.revision;
  expect(() => act('bob', 'receipt', 4)).toThrow('worker');
  act('alice', 'receipt', 5);
  save = JSON.parse(JSON.stringify(save));
  expect(() => act('alice', 'receipt', 6, revision)).toThrow('changed');
  expect(() => act('alice', 'receipt', 6)).toThrow('No open');
  act('bob', 'check', 2405);
  act('bob', 'serve', 2406);
  expect(save.wallets).toEqual({ alice: 30, bob: 0 });
  expect(save.inn.served).toBe(3);
});
