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
  /** How each piece comes out, with the dice of the skills. */ comesOut: () => RecipeDefinition = () => recipe,
  /** What the maker has learned: it gives the piece its stars. */ ranks: Readonly<Record<string, number>> = {},
): { readonly containers: CarriedContainers; readonly pieces: number; readonly quantity: number } {
  if (count < 1 || count > tradeBalance(registry).benchBatchMaximum) throw new SenderError('invalid_quantity');
  const content = itemContainerContentResolver(registry);
  let pieces = 0, quantity = 0, carried = containers;
  while (pieces < count) {
    const lucky = comesOut();
    let came = lucky, made = makePiece(carried, lucky, content, registry, ranks);
    // Without room for the extra one, the ordinary piece still goes in the bag.
    if (!made.ok && lucky !== recipe) { came = recipe; made = makePiece(carried, recipe, content, registry, ranks); }
    if (!made.ok) {
      if (pieces === 0) throw new SenderError(made.code);
      break;
    }
    carried = made.containers;
    pieces += 1;
    quantity += came.output.quantity;
  }
  return { containers: carried, pieces, quantity };
}

/** Experience for pieces made by hand, Journeyman's where nothing else is said. The first piece of a kind is remembered with the first machines, so
 * each character gets that bonus once, however often the thing is taken apart and made again. */
export function creditCrafted(
  deps: TradeDependencies, ctx: WorldReducerContext, identity: Actor, recipe: RecipeDefinition, pieces: number,
  /** What the work counts for. */ track: SkillTrack = 'explorer',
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
  if (experience > 0) deps.grantSkillExperience(ctx, identity, track, BigInt(experience));
}
