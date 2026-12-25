import {
  firstPieceKey, itemContainerContentResolver, madeItemKinds, makePiece, pieceResult, tradeBalance,
  type CarriedContainers, type ContentRegistry, type RecipeDefinition, type SkillTrack,
} from '@orchard/sim';
import { SenderError } from 'spacetimedb/server';

import type { WorldReducerContext } from './index.js';

/** Making things at a trade bench, and the Journeyman experience for every piece (wiki: Systems/Trades). */

type Actor = WorldReducerContext['sender'];
export interface TradeDependencies {
  readonly contentRegistry?: (ctx: WorldReducerContext) => Pick<ContentRegistry, 'balances'>;
  readonly grantSkillExperience: (ctx: WorldReducerContext, identity: Actor, track: SkillTrack, amount: bigint) => void;
}

/** Makes a recipe up to `count` times from what somebody carries. It stops when the goods or the room run out, and
 * refuses when not even one can be made. */
export function makePieces(
  registry: ContentRegistry, containers: CarriedContainers, recipe: RecipeDefinition, count: number,
): { readonly containers: CarriedContainers; readonly pieces: number } {
  if (count < 1 || count > tradeBalance(registry).benchBatchMaximum) throw new SenderError('invalid_quantity');
  const content = itemContainerContentResolver(registry);
  let pieces = 0, carried = containers;
  while (pieces < count) {
    const made = makePiece(carried, recipe, content, registry);
    if (!made.ok) {
      if (pieces === 0) throw new SenderError(made.code);
      break;
    }
    carried = made.containers;
    pieces += 1;
  }
  return { containers: carried, pieces };
}

/** Journeyman experience for pieces made by hand. The first piece of a kind is remembered with the first machines, so
 * each character gets that bonus once, however often the thing is taken apart and made again. */
export function creditCrafted(
  deps: TradeDependencies, ctx: WorldReducerContext, identity: Actor, recipe: RecipeDefinition, pieces: number,
): void {
  if (recipe.experience === undefined || recipe.experience <= 0 || pieces < 1) return;
  const row = ctx.db.player_industry.identity.find(identity), record = row?.machineKinds ?? [];
  const made = madeItemKinds(record), { firstPieceFactor } = tradeBalance(deps.contentRegistry?.(ctx));
  const { itemKind, experience } = pieceResult(recipe, pieces, made, firstPieceFactor);
  if (!made.has(itemKind)) {
    const machineKinds = [...record, firstPieceKey(itemKind)];
    if (row === null) ctx.db.player_industry.insert({ identity, machineKinds, boostTick: undefined });
    else ctx.db.player_industry.identity.update({ ...row, machineKinds });
  }
  if (experience > 0) deps.grantSkillExperience(ctx, identity, 'explorer', BigInt(experience));
}
