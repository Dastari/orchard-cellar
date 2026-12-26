import { villageOrderRewards, type ContentRegistry } from '@orchard/sim';
import {
  contractMarker,
  fishActions,
  workAction,
  type Offer,
  type WorkBoard,
  type Design,
} from '../../sim/src/living/shortage-contracts.js';
import type { WorldReducerContext } from './index.js';
import { innBoard, runInn, shortageEvents, type InnContext, type InnState } from './inn-orders.js';
import { tradeOffer, carryTrade } from './town-trade.js';
import { innOffer, refreshInnContracts, applyInnReply } from './shortage-contracts.js';

type State = InnState & {
  supplyClaims?: { id: string; actor: string }[];
};
type Reader = {
  sender: WorldReducerContext['sender'];
  db: {
    player_known_recipe: { id: Pick<WorldReducerContext['db']['player_known_recipe']['id'], 'find'> };
    player_village_order_progress: {
      identity: Pick<WorldReducerContext['db']['player_village_order_progress']['identity'], 'find'>;
    };
  };
};

function eligibleRecipe(ctx: Reader, registry: ContentRegistry): Design | null {
  const progress = ctx.db.player_village_order_progress.identity.find(ctx.sender);
  if (!progress) return null;
  const known = ['pantry_lunch', 'cellar_supper'].filter((id) =>
    ctx.db.player_known_recipe.id.find(ctx.sender.toHexString() + ':' + id),
  );
  const [id] = villageOrderRewards(registry, progress, known);
  return id ? { kind: 'recipe', id } : null;
}

function offers(state: State, actor: string, unlock: Design | null) {
  const busy = state.trade?.load?.player === actor || [state.fish, state.farm.ledger].some((l) =>
    l.jobs.some((j) => j.worker === 'porter/' + actor),
  );
  const fish = innOffer(state, { kind: 'player', id: actor }, !busy, unlock);
  const supplies = shortageEvents(state).map((o): Offer => {
    const claim = state.supplyClaims?.find((c) => c.id === o.id);
    const status = !claim ? 'open' : claim.actor === actor ? 'yours' : 'taken';
    return {
      shortageId: o.id,
      revision: state.revision,
      town: o.town,
      business: o.business,
      issuer:
        o.business === 'merchant'
          ? 'npc:willow_storekeeper'
          : o.business === 'farm'
            ? 'npc:willow_resident_farmer'
            : 'npc:willow_cook',
      destination: o.item === 'raw_fish' ? 'landing' : 'farm',
      kind: 'gathering',
      item: o.item,
      quantity: o.quantity,
      budgetBronze: o.budgetBronze,
      deadlineTick: o.deadline,
      unlock,
      status,
      actions: status === 'open' ? ['accept'] : status === 'yours' ? ['complete', 'cancel'] : [],
    };
  });
  return { fish, supplies };
}

export function workNotice(ctx: Reader, registry: ContentRegistry, state: State, includeService = true) {
  const actor = ctx.sender.toHexString();
  const { fish, supplies } = offers(state, actor, eligibleRecipe(ctx, registry));
  const board: WorkBoard = {
    offers: [...(fish ? [fish] : []), ...supplies],
  };
  const freight = tradeOffer(state, actor);
  if (freight) board.offers.unshift(freight);
  return innBoard(state, actor, includeService, registry.definitions) + contractMarker + JSON.stringify(board);
}

export function runWorkOrder(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  state: State,
  revision: number,
  action: string,
  input: InnContext,
) {
  const actor = ctx.sender.toHexString();
  if (input.actor !== actor || revision !== state.revision || !Number.isSafeInteger(revision + 1))
    throw Error('Order changed. Check the board.');
  const { tick } = input;
  if (action.startsWith('work/') && action.includes('/freight/'))
    return carryTrade(state, action, actor, tick, ctx.db.player_position.identity.find(ctx.sender) ?? undefined);
  if (state.trade?.load?.player === actor && (action === 'accept' || action === 'lunch/accept'))
    throw Error('Finish your current order');
  const worker = { kind: 'player', id: actor } as const;
  const unlock = eligibleRecipe(ctx, registry);
  const { fish, supplies } = offers(state, actor, unlock);
  let learned = 0;
  function settle(next: State, pay: number) {
    if (unlock) {
      ctx.db.player_known_recipe.insert({
        id: actor + ':' + unlock.id,
        identity: ctx.sender,
        recipeId: unlock.id,
        learnedAtTick: BigInt(tick),
        sourceKind: 'village_orders',
      });
      learned++;
    }
    return { state: next, pay, learned };
  }
  if (action === 'check') return { state: refreshInnContracts(registry, state, input), pay: 0, learned };
  const verb = fish?.actions.find((a) => fishActions[a] === action);
  if (fish && verb) {
    const result = applyInnReply(
      registry,
      state,
      { ...fish, action: verb },
      { ...input, worker, eligible: true, unlock },
    );
    return result.pay ? settle(result.state, result.pay) : { state: result.state, pay: 0, learned };
  }
  // Reconcile the live procurement book before matching the signed-in player.
  // The source reserves the budget and retires the ID on stock or price changes.
  for (const offer of supplies) {
    const choice = offer.actions.find((a) => workAction({ ...offer, action: a }) === action);
    if (!choice) continue;
    if (tick >= offer.deadlineTick) throw Error('Order expired. Check the board.');
    if (choice === 'complete') {
      const result = runInn(registry, state, revision, 'supply/' + offer.shortageId, input);
      if (result.pay !== offer.budgetBronze) throw Error('Order changed');
      return settle(result.state, result.pay);
    }
    const checked = runInn(registry, state, revision, 'check', input).state;
    if (!shortageEvents(checked).some((o) => o.id === offer.shortageId)) throw Error('Order changed');
    const ids = new Set(supplies.map((o) => o.shortageId));
    const claims = (state.supplyClaims ?? []).filter((c) => ids.has(c.id) && c.id !== offer.shortageId);
    if (choice === 'accept') claims.push({ id: offer.shortageId, actor });
    return { state: { ...checked, revision: revision + 1, supplyClaims: claims }, pay: 0, learned };
  }
  if (action.startsWith('work/') || action.startsWith('supply/')) throw Error('Check the current offer');
  // Legacy accept can create the first posting or reclaim an elapsed lease.
  // Keep the original ledger's stage, ownership and site errors for stale buttons.
  const result = runInn(registry, state, revision, action, input);
  if (action === 'receipt') throw Error('Check the current offer');
  return { ...result, learned };
}
