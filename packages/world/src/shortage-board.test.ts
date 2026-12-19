import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { contractMarker, workAction, type WorkBoard } from '../../sim/src/living/shortage-contracts.js';
import { openInn, type InnState } from './inn-orders.js';
import { activateEconomy, quoteSupplies } from './economy.js';
import { workNotice, runWorkOrder } from './shortage-board.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry();
function player(actor: string, qualified = false) {
  const recipes = new Map<string, string>();
  const ctx = {
    sender: { toHexString: () => actor },
    db: {
      player_village_order_progress: {
        identity: {
          find: () =>
            qualified
              ? {
                  rawKinds: ['potato', 'carrot'],
                  preservedKinds: ['preserved_carrot'],
                  bottleDelivered: false,
                }
              : null,
        },
      },
      player_known_recipe: {
        id: { find: (id: string) => recipes.get(id) ?? null },
        insert: (row: { id: string; recipeId: string }) => recipes.set(row.id, row.recipeId),
      },
    },
  } as unknown as WorldReducerContext;
  const debit = vi.fn();
  function board(state: InnState): WorkBoard {
    return JSON.parse(workNotice(ctx, registry, state).split(contractMarker)[1]!);
  }
  function run(state: InnState, action: string, tick = 1, revision = state.revision) {
    return runWorkOrder(ctx, registry, state, revision, action, {
      actor,
      tick,
      at: () => true,
      learned: false,
      debit,
    });
  }
  return { ctx, board, run, debit, recipes };
}

it('honours one fish receipt across legacy and board actions without exposing workers or bypassing milestones', () => {
  const a = player('secretAlice'),
    b = player('secretBob', true);
  const start = a.run(openInn(registry), 'check').state;
  const claimed = JSON.parse(JSON.stringify(a.run(start, 'accept').state));
  expect(a.board(claimed).offers[0]?.status).toBe('yours');
  expect(b.board(claimed).offers[0]).toMatchObject({ status: 'taken', actions: [] });
  expect(workNotice(b.ctx, registry, claimed)).not.toContain('secretAlice');
  expect(() => b.run(claimed, 'accept', 1, start.revision)).toThrow();
  expect(() => b.run(claimed, 'dispatch')).toThrow();
  const cargo = a.run(claimed, 'dispatch').state;
  const paid = a.run(cargo, 'receipt');
  expect(paid.pay).toBe(30);
  expect(paid.state.fish.accounts[0]?.bronze).toBe(470);
  expect(a.board(paid.state).reputation).toBe(1);
  expect(b.board(paid.state).reputation).toBe(0);
  expect(a.recipes.size).toBe(0);
  expect(() => a.run(paid.state, 'receipt')).toThrow();
});

it('returns expired cargo at the landing for no reward', () => {
  const a = player('alice');
  const start = a.run(openInn(registry), 'check').state;
  const cargo = a.run(a.run(start, 'accept').state, 'dispatch').state;
  const end = a.board(cargo).offers[0]!.deadlineTick;
  expect(() => a.run(cargo, 'receipt', end)).toThrow();
  const expired = a.run(cargo, 'check', end).state;
  expect(a.board(expired).offers[0]?.actions).toEqual(['return']);
  const returned = a.run(expired, 'return', end);
  expect(returned.pay).toBe(0);
  expect(returned.state.fish.bins[0]?.units).toBe(6);
});

it('reserves a live supply quote, releases on cancellation and settles inventory and eligible knowledge once', () => {
  const a = player('secretAlice', true),
    b = player('secretBob');
  const start = openInn(registry);
  activateEconomy(start);
  start.fish.bins[0]!.units = 2;
  quoteSupplies(start, 1);
  const offer = a.board(start).offers[0]!;
  expect(offer.unlock?.id).toBe('pantry_lunch');
  const command = (action: 'complete' | 'accept' | 'cancel') => workAction({ ...offer, action });
  const claimed = b.run(start, command('accept')).state;
  expect(() => a.run(claimed, command('complete'))).toThrow();
  expect(() => a.run(claimed, 'supply/' + offer.shortageId)).toThrow();
  const open = b.run(claimed, command('cancel')).state;
  const mine = JSON.parse(JSON.stringify(a.run(open, command('accept')).state));
  expect(workNotice(b.ctx, registry, mine)).not.toContain('secretAlice');
  expect(() => a.run(mine, command('complete'), offer.deadlineTick)).toThrow();
  const paid = a.run(mine, command('complete'));
  expect(paid.pay).toBe(offer.budgetBronze);
  expect(a.debit).toHaveBeenCalledExactlyOnceWith('raw_fish', 4);
  expect(paid.state.fish.bins[0]?.units).toBe(6);
  expect(() => a.run(paid.state, command('complete'))).toThrow();
  expect([...a.recipes.values()]).toEqual(['pantry_lunch']);
  expect(a.board(paid.state).offers[0]?.unlock).toBeNull();
});
