import {
  BLOWS, HEARTH_FUEL, hotWorkExperience, isShaped, metalHeat, newHotPiece, NO_BLOWS, pumpBellows, strikeMetal,
  type Blow, type BlowCounts, type CarriedContainers, type HotPiece, type RecipeDefinition,
} from '@orchard/sim';
import { SenderError } from 'spacetimedb/server';

import type { WorldReducerContext } from './index.js';

/** Hot work on the server (wiki: Systems/Trades). The goods stay in the smith's bag until the piece is finished, so
 * walking away, a full bag or a lost connection costs nothing. One row per character holds the piece on the anvil. */

export type HotWorkRow = Parameters<WorldReducerContext['db']['hot_work']['insert']>[0];
type Actor = WorldReducerContext['sender'];

export interface HotWorkDependencies {
  readonly now: (ctx: WorldReducerContext) => bigint;
  /** Throws unless the recipe is known, allowed and its station in reach. */
  readonly recipe: (ctx: WorldReducerContext, recipeId: string) => RecipeDefinition;
  /** What the smith's skills change about this piece: fewer blows, longer bright. */
  readonly terms: (ctx: WorldReducerContext, recipe: RecipeDefinition) => { readonly brightTicks: bigint; readonly blows: BlowCounts | undefined };
  readonly stationNear: (ctx: WorldReducerContext, station: string) => boolean;
  /** Whether the goods for one piece are in the bag and there is room for it. Throws what is wrong. */
  readonly requireGoods: (ctx: WorldReducerContext, recipe: RecipeDefinition) => void;
  /** Changes what the smith carries, all at once. */
  readonly carry: (ctx: WorldReducerContext, change: (carried: CarriedContainers) => CarriedContainers) => void;
  /** Makes the piece from the bag and credits it. */
  readonly finish: (ctx: WorldReducerContext, recipe: RecipeDefinition) => void;
}

export const pieceOf = (row: HotWorkRow): HotPiece => ({
  recipeId: row.recipeId, pumps: row.pumps, brightTick: row.brightTick ?? null, heats: row.heats, freeTick: row.freeTick,
  done: { draw: row.draw, flatten: row.flatten, bend: row.bend, punch: row.punch },
});
const rowOf = (identity: Actor, piece: HotPiece, fuelHeats: number): HotWorkRow => ({
  identity, recipeId: piece.recipeId, pumps: piece.pumps, brightTick: piece.brightTick ?? undefined, heats: piece.heats, freeTick: piece.freeTick, ...piece.done, fuelHeats,
});

/** Takes one piece of fuel, the cheapest there is, from the backpack, then the hot bar, then the pouches. Null when there
 * is none. */
export function takeHearthFuel(carried: CarriedContainers): { readonly carried: CarriedContainers; readonly heats: number } | null {
  const { backpack, hotbar, pouches = [] } = carried;
  for (const { itemKind, heats } of HEARTH_FUEL) for (const container of [backpack, hotbar, ...pouches]) {
    const at = container.slots.findIndex((stack) => stack?.itemKind === itemKind && stack.quantity > 0);
    if (at < 0) continue;
    const slots = container.slots.map((stack, index) => index !== at || stack === null ? stack : stack.quantity === 1 ? null : { ...stack, quantity: stack.quantity - 1 });
    const burnt = (one: typeof container) => one === container ? { ...container, slots } : one;
    return { carried: { ...carried, backpack: burnt(backpack), hotbar: burnt(hotbar), ...(carried.pouches === undefined ? {} : { pouches: pouches.map(burnt) }) }, heats };
  }
  return null;
}

function save(ctx: WorldReducerContext, row: HotWorkRow): void {
  if (ctx.db.hot_work.identity.find(row.identity) === null) ctx.db.hot_work.insert(row);
  else ctx.db.hot_work.identity.update(row);
}
function current(ctx: WorldReducerContext): HotWorkRow {
  const row = ctx.db.hot_work.identity.find(ctx.sender);
  if (row === null || row.recipeId === '') throw new SenderError('nothing_on_the_anvil');
  return row;
}
function pattern(deps: HotWorkDependencies, ctx: WorldReducerContext, recipe: RecipeDefinition): { readonly blows: BlowCounts; readonly brightTicks: bigint } {
  const { blows, brightTicks } = deps.terms(ctx, recipe);
  if (blows === undefined) throw new SenderError('not_hot_work');
  return { blows, brightTicks };
}

/** Lays the metal for one piece ready. Another piece on the anvil is put away; its goods never left the bag. */
export function startHotWork(deps: HotWorkDependencies, ctx: WorldReducerContext, recipeId: string): void {
  const recipe = deps.recipe(ctx, recipeId);
  pattern(deps, ctx, recipe);
  if (!deps.stationNear(ctx, 'forge_hearth')) throw new SenderError('forge_hearth_required');
  deps.requireGoods(ctx, recipe);
  save(ctx, rowOf(ctx.sender, newHotPiece(recipeId, deps.now(ctx)), ctx.db.hot_work.identity.find(ctx.sender)?.fuelHeats ?? 0));
}

export function pumpHotWork(deps: HotWorkDependencies, ctx: WorldReducerContext): void {
  const row = current(ctx);
  if (!deps.stationNear(ctx, 'forge_hearth')) throw new SenderError('forge_hearth_required');
  const pumped = pumpBellows(pieceOf(row), deps.now(ctx), pattern(deps, ctx, deps.recipe(ctx, row.recipeId)).brightTicks);
  if (!pumped.ok) throw new SenderError(pumped.code);
  let fuel = row.fuelHeats;
  if (pumped.piece.heats > row.heats) {
    if (fuel === 0) deps.carry(ctx, (carried) => {
      const taken = takeHearthFuel(carried);
      if (taken === null) throw new SenderError('hearth_fuel_missing');
      fuel = taken.heats;
      return taken.carried;
    });
    fuel -= 1;
  }
  save(ctx, rowOf(ctx.sender, pumped.piece, fuel));
}

export function strikeHotWork(deps: HotWorkDependencies, ctx: WorldReducerContext, blow: string): void {
  const row = current(ctx), recipe = deps.recipe(ctx, row.recipeId);
  if (!(BLOWS as readonly string[]).includes(blow)) throw new SenderError('unknown_blow');
  const { blows, brightTicks } = pattern(deps, ctx, recipe), struck = strikeMetal(pieceOf(row), blows, blow as Blow, deps.now(ctx), brightTicks);
  if (!struck.ok) throw new SenderError(struck.code);
  save(ctx, rowOf(ctx.sender, struck.piece, row.fuelHeats));
}

/** Hardens the shaped piece. A trough does it at once; without one the metal cools in the air until it is dark. */
export function quenchHotWork(deps: HotWorkDependencies, ctx: WorldReducerContext): void {
  const row = current(ctx), recipe = deps.recipe(ctx, row.recipeId), piece = pieceOf(row), { blows, brightTicks } = pattern(deps, ctx, recipe);
  if (!isShaped(blows, piece.done)) throw new SenderError('piece_not_shaped');
  if (metalHeat(piece, deps.now(ctx), brightTicks).heat !== 'dark' && !deps.stationNear(ctx, 'quench_trough')) throw new SenderError('metal_still_hot');
  deps.finish(ctx, recipe.experience === undefined ? recipe : { ...recipe, experience: hotWorkExperience(recipe.experience, row.heats) });
  save(ctx, rowOf(ctx.sender, { ...newHotPiece('', 0n), done: NO_BLOWS }, row.fuelHeats));
}

/** Takes the metal off the anvil. Fuel already on the hearth stays there for the next piece. */
export function putDownHotWork(ctx: WorldReducerContext): void {
  const row = ctx.db.hot_work.identity.find(ctx.sender);
  if (row !== null) save(ctx, rowOf(ctx.sender, newHotPiece('', 0n), row.fuelHeats));
}
