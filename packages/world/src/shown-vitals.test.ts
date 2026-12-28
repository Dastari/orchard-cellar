import { expect, it, vi } from 'vitest';
import { showVitals, WHOLE_VITALS } from './shown-vitals.js';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

it('writes how somebody is doing only when a step has changed, and keeps the numbers to itself', () => {
  type Who = Parameters<typeof showVitals>[1] extends Iterable<infer One> ? One : never;
  const me = 'me' as unknown as Who, gone = 'gone' as unknown as Who;
  let row = { identity: me, x: 1, ...WHOLE_VITALS };
  const update = vi.fn((next: typeof row) => { row = next; return next; });
  const ctx = { db: { player_position: { identity: { find: (who: Who) => who === me ? row : null, update } } } } as unknown as Parameters<typeof showVitals>[0];
  const now = (healthCenti: number, manaCenti: number): void => { showVitals(ctx, [me, gone], () => ({ healthCenti, maxHealthCenti: 14_000, manaCenti, maxManaCenti: 10_000 })); };
  now(14_000, 10_000); expect(update).not.toHaveBeenCalled();
  now(7_000, 10_000); expect(row).toEqual({ identity: me, x: 1, healthStep: 8, manaStep: 16 });
  now(7_010, 10_000); expect(update).toHaveBeenCalledTimes(1);
  now(0, 100); expect(row).toMatchObject({ healthStep: 0, manaStep: 1 });
});
