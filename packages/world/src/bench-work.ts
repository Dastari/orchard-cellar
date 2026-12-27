import { chance } from './chance.js';
import {
  BENCH_SHOWS_END_TICKS, BENCH_STATE, BENCH_WORK_REACH, benchLuck, benchMotion, benchWorkTerms, craftingStationWithinReach, lastGrade, LIQUOR_TAG, luckyRecipe,
  madeLabel, makePiece, itemContainerContentResolver, placeableObjectDefinition, quickMoveItemStack, recipeIngredientStacks, soakedGrade, SOAKED_TAG, soakGrades, soakPlaces, soakState, statelessRoll, takeGoods, TILE_SIZE_FIXED,
  type BenchLook, type CarriedContainers, type ContentRegistry, type RecipeDefinition, type SkillCheckSeedPart, type SoakPlace,
} from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';

import type { WorldReducerContext } from './index.js';

/** Work at a trade bench on the server (wiki: Systems/Trades). One row per character holds the work in hand. A piece
 * takes its goods from the bag when it is finished, so walking away, a full bag or a lost connection costs nothing. */

type Actor = WorldReducerContext['sender'];
export type BenchPlaceable = NonNullable<ReturnType<WorldReducerContext['db']['world_placeable']['id']['find']>>;

/** What a character makes now, and at which bench. Private; `own_bench_work` shows it to its owner. */
export const bench_work = table(
  { name: 'bench_work', indexes: [{ accessor: 'by_bench', algorithm: 'btree', columns: ['placeableId'] }] },
  {
    identity: t.identity().primaryKey(), placeableId: t.u64(), recipeId: t.string(),
    /** Pieces still to make, with the one in hand, and those made since the work began. */ left: t.u16(), made: t.u16(),
    startTick: t.u64(), endsTick: t.u64(),
  },
);
export type BenchWorkRow = Parameters<WorldReducerContext['db']['bench_work']['insert']>[0];

export const BENCH_TIMER = 'authority.bench-work';

export interface BenchWorkDependencies {
  readonly now: (ctx: WorldReducerContext) => bigint;
  readonly registry: (ctx: WorldReducerContext) => ContentRegistry;
  readonly ranks: (ctx: WorldReducerContext, identity: Actor) => Readonly<Record<string, number>>;
  /** Throws unless the sender knows the recipe and has the skill for it. */
  readonly allowed: (ctx: WorldReducerContext, recipe: RecipeDefinition) => void;
  readonly carried: (ctx: WorldReducerContext) => { readonly carried: CarriedContainers; readonly keep: (left: CarriedContainers) => void };
  /** Statistics, experience and quests for pieces the sender made. */
  readonly credit: (ctx: WorldReducerContext, recipe: RecipeDefinition, pieces: number, quantity: number) => void;
  /** Wakes the bench at a tick. */
  readonly wake: (ctx: WorldReducerContext, placeableId: bigint, tick: bigint) => void;
  /** Acts for a character while a timer runs. */
  readonly as: (ctx: WorldReducerContext, identity: Actor) => void;
}

const stationOf = (deps: BenchWorkDependencies, ctx: WorldReducerContext, bench: BenchPlaceable) => {
  const object = placeableObjectDefinition(deps.registry(ctx), bench), tags = object?.components.identity?.tags ?? [];
  return { object, tags, station: tags.find((tag) => tag.startsWith('station.'))?.slice('station.'.length) };
};
const stateOf = (bench: BenchPlaceable): Readonly<Record<string, unknown>> => {
  try {
    const state: unknown = JSON.parse(bench.stateJson);
    return state !== null && typeof state === 'object' && !Array.isArray(state) ? state as Record<string, unknown> : {};
  } catch { return {}; }
};
const inReach = (ctx: WorldReducerContext, identity: Actor, bench: BenchPlaceable): boolean => {
  const at = ctx.db.player_position.identity.find(identity);
  return at !== null && bench.carriedBy === undefined
    && craftingStationWithinReach({ spaceId: at.spaceId, tileX: Math.floor(at.x / TILE_SIZE_FIXED), tileY: Math.floor(at.y / TILE_SIZE_FIXED) }, bench, BENCH_WORK_REACH);
};

/** Shows on the bench how the work goes. Everybody near sees it. */
function show(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint, look: BenchLook, more: Partial<BenchPlaceable> = {}, state: Readonly<Record<string, number>> = {}): void {
  const bench = ctx.db.world_placeable.id.find(placeableId);
  if (bench === null) return;
  const { object } = stationOf(deps, ctx, bench), before = stateOf(bench);
  const after = { ...before, ...state, ...(object?.components.states?.[BENCH_STATE] === undefined ? {} : { [BENCH_STATE]: look }) };
  const stateJson = JSON.stringify(after);
  if (stateJson !== bench.stateJson || Object.keys(more).length > 0) ctx.db.world_placeable.id.update({ ...bench, ...more, stateJson });
  if (look === 'done' || look === 'blocked') deps.wake(ctx, placeableId, deps.now(ctx) + BENCH_SHOWS_END_TICKS);
}

/** Puts somebody's hands to the work or takes them off it. */
function hands(deps: BenchWorkDependencies, ctx: WorldReducerContext, identity: Actor, bench: BenchPlaceable | null): void {
  const at = ctx.db.player_position.identity.find(identity);
  if (at === null) return;
  if (bench === null) {
    if (at.actionKind.startsWith('work_')) ctx.db.player_position.identity.update({ ...at, actionKind: 'none', actionStartedTick: deps.now(ctx) });
    return;
  }
  const { tags, object } = stationOf(deps, ctx, bench), wide = object?.components.collision?.footprint?.[0]?.length ?? 1;
  const dx = (bench.tileX + wide / 2) * TILE_SIZE_FIXED - at.x, dy = (bench.tileY + 0.5) * TILE_SIZE_FIXED - at.y;
  const facing = Math.abs(dx) > Math.abs(dy) + (wide - 1) * TILE_SIZE_FIXED / 2 ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down';
  ctx.db.player_position.identity.update({ ...at, facing, moving: false, actionKind: `work_${benchMotion(tags)}`, actionStartedTick: deps.now(ctx) });
}

/** Begins to make a recipe `count` times at this bench. */
export function startBenchWork(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint, recipeId: string, count: number): void {
  const registry = deps.registry(ctx), recipe = registry.compiled.recipes[recipeId], bench = ctx.db.world_placeable.id.find(placeableId);
  if (recipe === undefined || registry.recipes.get(`recipe:${recipeId}`)?.retired === true) throw new SenderError('recipe_not_found');
  if (recipe.workSeconds === undefined) throw new SenderError('not_bench_work');
  if (bench === null || stationOf(deps, ctx, bench).station !== recipe.station || !inReach(ctx, ctx.sender, bench)) throw new SenderError('station_required');
  if (!Number.isInteger(count) || count < 1 || count > 99) throw new SenderError('invalid_quantity');
  if ([...ctx.db.world_npc.by_rider.filter(ctx.sender)].length > 0) throw new SenderError('dismount_first');
  if ([...ctx.db.bench_work.by_bench.filter(placeableId)].some(({ identity }) => !identity.isEqual(ctx.sender))) throw new SenderError('bench_busy');
  deps.allowed(ctx, recipe);
  const ready = makePiece(deps.carried(ctx).carried, recipe, itemContainerContentResolver(registry), registry, deps.ranks(ctx, ctx.sender));
  if (!ready.ok) throw new SenderError(ready.code);
  stopBenchWork(deps, ctx, ctx.sender);
  const now = deps.now(ctx), endsTick = now + BigInt(benchWorkTerms(registry, recipe, deps.ranks(ctx, ctx.sender)).ticks);
  ctx.db.bench_work.insert({ identity: ctx.sender, placeableId, recipeId, left: count, made: 0, startTick: now, endsTick });
  show(deps, ctx, placeableId, 'working');
  hands(deps, ctx, ctx.sender, ctx.db.world_placeable.id.find(placeableId));
  deps.wake(ctx, placeableId, endsTick);
}

/** Ends somebody's work. The goods of the piece in hand never left the bag. */
export function stopBenchWork(deps: BenchWorkDependencies, ctx: WorldReducerContext, identity: Actor, look: BenchLook = 'idle'): void {
  const row = ctx.db.bench_work.identity.find(identity);
  if (row === null) return;
  ctx.db.bench_work.identity.delete(identity);
  show(deps, ctx, row.placeableId, look);
  hands(deps, ctx, identity, null);
}

/** The piece in hand is finished, if somebody still stands at it. */
function finishPiece(deps: BenchWorkDependencies, ctx: WorldReducerContext, row: BenchWorkRow): void {
  const registry = deps.registry(ctx), recipe = registry.compiled.recipes[row.recipeId], bench = ctx.db.world_placeable.id.find(row.placeableId), now = deps.now(ctx);
  const at = ctx.db.player_position.identity.find(row.identity);
  if (recipe === undefined || bench === null || at === null || !at.actionKind.startsWith('work_') || !inReach(ctx, row.identity, bench)) { stopBenchWork(deps, ctx, row.identity); return; }
  deps.as(ctx, row.identity);
  const ranks = deps.ranks(ctx, row.identity), terms = benchWorkTerms(registry, recipe, ranks), content = itemContainerContentResolver(registry), { carried, keep } = deps.carried(ctx);
  let throws = 0;
  const lucky = luckyRecipe(recipe, benchLuck(terms, () => statelessRoll(chance(ctx.db, [row.identity.toHexString(), row.recipeId, now.toString(), throws++, 'bench.luck']), 100)));
  let came = lucky, piece = makePiece(carried, lucky, content, registry, ranks);
  // Without room for the extra one, the ordinary piece still goes in the bag.
  if (!piece.ok && lucky !== recipe) { came = recipe; piece = makePiece(carried, recipe, content, registry, ranks); }
  if (!piece.ok) { stopBenchWork(deps, ctx, row.identity, 'blocked'); return; }
  keep(piece.containers);
  deps.credit(ctx, recipe, 1, came.output.quantity);
  const left = row.left - 1;
  if (left < 1) { stopBenchWork(deps, ctx, row.identity, 'done'); return; }
  if (!makePiece(piece.containers, recipe, content, registry, ranks).ok) { stopBenchWork(deps, ctx, row.identity, 'blocked'); return; }
  const endsTick = now + BigInt(terms.ticks);
  ctx.db.bench_work.identity.update({ ...row, left, made: row.made + 1, startTick: now, endsTick });
  deps.wake(ctx, row.placeableId, endsTick);
}

/** The timer of a bench. It fires for the end of a piece, for a vat that is ready, and when a bench has shown its end
 * long enough. Timers follow the clock on the wall, work follows the ticks of the world: a slow world is not at the end
 * yet when the timer fires, so the bench wakes again. */
export function benchTimerFires(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint): void {
  const bench = ctx.db.world_placeable.id.find(placeableId), now = deps.now(ctx), rows = [...ctx.db.bench_work.by_bench.filter(placeableId)];
  if (rows.length > 0) { for (const row of rows) if (row.endsTick <= now) finishPiece(deps, ctx, row); else deps.wake(ctx, placeableId, row.endsTick); return; }
  if (bench === null) return;
  const { object } = stationOf(deps, ctx, bench);
  if (soakPlaces(object?.components.states, {}).length > 0) { settleVat(deps, ctx, bench, bench.processStartedBy); return; }
  show(deps, ctx, placeableId, 'idle');
}

// ---- the tanning vat ----

function vat(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint) {
  const bench = ctx.db.world_placeable.id.find(placeableId);
  if (bench === null || !inReach(ctx, ctx.sender, bench) || ctx.db.active_placeable.identity.find(ctx.sender)?.placeableId !== placeableId) throw new SenderError('station_required');
  const { object, station } = stationOf(deps, ctx, bench), places = soakPlaces(object?.components.states, stateOf(bench));
  if (places.length === 0 || station === undefined) throw new SenderError('station_required');
  return { bench, station, places, grades: soakGrades(deps.registry(ctx), station, deps.ranks(ctx, ctx.sender)) };
}
/** Keeps the places, and shows whether something still soaks. While anything lies in the vat it cannot be taken down. */
function settleVat(deps: BenchWorkDependencies, ctx: WorldReducerContext, bench: BenchPlaceable, by: Actor | undefined, places = soakPlaces(stationOf(deps, ctx, bench).object?.components.states, stateOf(bench))): void {
  const { station } = stationOf(deps, ctx, bench), now = Number(deps.now(ctx)), used = places.filter(({ since }) => since > 0);
  const grades = soakGrades(deps.registry(ctx), station ?? '', by === undefined ? {} : deps.ranks(ctx, by));
  const ends = used.map((place) => place.since + (lastGrade(grades, place)?.ticks ?? 0)).filter((end) => end > now);
  const since = used.length === 0 ? undefined : BigInt(Math.min(...used.map((place) => place.since)));
  const look: BenchLook = used.length === 0 ? 'idle' : ends.length > 0 ? 'working' : 'done';
  const state = { ...stateOf(bench), ...soakState(places), [BENCH_STATE]: look };
  ctx.db.world_placeable.id.update({ ...bench, stateJson: JSON.stringify(state), processStartTick: since, processStartedBy: since === undefined ? undefined : by, processInputKind: undefined });
  if (ends.length > 0) deps.wake(ctx, bench.id, BigInt(Math.min(...ends)));
}

/** Lays a hide in the vat with as much liquor as the longest bath takes, or as much as there is. */
export function layInVat(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint): void {
  const { bench, places, grades } = vat(deps, ctx, placeableId), free = places.findIndex(({ since }) => since === 0);
  if (free < 0) throw new SenderError('vat_full');
  const { carried, keep } = deps.carried(ctx), registry = deps.registry(ctx);
  let laid: { readonly containers: CarriedContainers; readonly liquor: number } | null = null;
  for (const { recipe, liquor } of [...grades].reverse()) {
    const containers = takeGoods(carried, recipe, registry);
    if (containers !== null) { laid = { containers, liquor }; break; }
  }
  if (laid === null) throw new SenderError('recipe_inputs_missing');
  keep(laid.containers);
  settleVat(deps, ctx, bench, ctx.sender, places.map((place, index): SoakPlace => index === free ? { since: Number(deps.now(ctx)), liquor: laid.liquor } : place));
}

/** Takes a hide out as it is now. What it did not drink of the liquor goes back in the jug. */
export function takeFromVat(deps: BenchWorkDependencies, ctx: WorldReducerContext, placeableId: bigint, index: number): void {
  const { bench, places, grades } = vat(deps, ctx, placeableId), place = places[index], registry = deps.registry(ctx), content = itemContainerContentResolver(registry);
  if (place === undefined || place.since === 0) throw new SenderError('vat_place_empty');
  const grade = soakedGrade(grades, place, Number(deps.now(ctx))), { carried, keep } = deps.carried(ctx);
  const kinds = recipeIngredientStacks((grade ?? grades[0]!).recipe).map(({ itemKind }) => itemKind), tagged = (tag: string) => kinds.find((kind) => registry.items.get(`item:${kind}`)?.tags.includes(tag) === true);
  const hide = tagged(SOAKED_TAG), jug = tagged(LIQUOR_TAG), back = place.liquor - (grade?.liquor ?? 0);
  // The dice were thrown when the hide went in, so taking it out twice changes nothing.
  const lucky = grade !== null && benchLuck({ ...benchWorkTerms(registry, grade.recipe, deps.ranks(ctx, ctx.sender)), spare: [] },
    () => statelessRoll(chance(ctx.db, [ctx.sender.toHexString(), placeableId.toString(), index, place.since, 'vat.luck']), 100)).extra > 0;
  const label = grade === null ? undefined : madeLabel(registry, grade.recipe, [], deps.ranks(ctx, ctx.sender)), named = label === undefined ? {} : { label };
  const filled = (extra: number): CarriedContainers | null => {
    let after = carried;
    for (const stack of [grade === null ? hide === undefined ? null : { itemKind: hide, quantity: 1 } : { ...grade.recipe.output, ...named, quantity: grade.recipe.output.quantity + extra }, back > 0 && jug !== undefined ? { itemKind: jug, quantity: back } : null]) {
      if (stack === null) continue;
      const put = quickMoveItemStack({ output: { id: 'output', capacity: 1, slots: [{ ...stack }] }, hotbar: after.hotbar, backpack: after.backpack },
        { fromContainer: 'output', fromIndex: 0, toContainers: ['backpack', 'hotbar'] }, content);
      if (!put.ok || put.movedQuantity !== stack.quantity) return null;
      after = { ...after, hotbar: put.containers.hotbar!, backpack: put.containers.backpack! };
    }
    return after;
  };
  // Without room for the second piece, the first still comes out.
  const more = lucky ? filled(1) : null, after = more ?? filled(0);
  if (after === null) throw new SenderError('recipe_output_blocked');
  keep(after);
  settleVat(deps, ctx, bench, ctx.sender, places.map((old, at): SoakPlace => at === index ? { since: 0, liquor: 0 } : old));
  if (grade !== null) deps.credit(ctx, grade.recipe, 1, grade.recipe.output.quantity + (more === null ? 0 : 1));
}

/** How the pieces of one order come out, each with its own dice. */
export function piecesOf(registry: ContentRegistry, recipe: RecipeDefinition, ranks: Readonly<Record<string, number>>, seed: readonly SkillCheckSeedPart[]): () => RecipeDefinition {
  const terms = benchWorkTerms(registry, recipe, ranks);
  let throws = 0;
  return () => luckyRecipe(recipe, benchLuck(terms, () => statelessRoll([...seed, throws++, 'bench.luck'], 100)));
}
