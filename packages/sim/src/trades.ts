import { TRADES, type TradeId } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import { grimoireSpellPagesEnabled, isGrimoireRecipeOutput } from './grimoire.js';
import {
  isSingleCopy, quickMoveItemStack, slotIsTakeOnly,
  type ContainerSnapshot, type ItemContainerContentResolver, type ItemQuality, type ItemRuleErrorCode, type ItemStack,
} from './item-containers.js';
import { recipeIngredientStacks, type RecipeDefinition } from './recipes.js';
import { labelStars, takesStars } from './stars.js';
import { madeLabel } from './trade-stars.js';

/** What the five trades share (wiki: Systems/Trades). A trade is content: its recipes name the trade and the station,
 * and a placed object with that station tag opens the bench. Nothing here knows a single trade by name. */

export const TRADE_NAMES: Readonly<Record<TradeId, string>> = {
  smithing: 'Smithing', leather: 'Leather', tailoring: 'Tailoring', woodwork: 'Woodwork', jewels: 'Jewels',
};

/** The first piece of its kind counts this many times when no balance row overrides it. */
export const FIRST_PIECE_FACTOR = 5;
/** The most pieces one request makes when no balance row overrides it. */
export const BENCH_BATCH_MAXIMUM = 99;

export interface TradeBalance {
  /** How many times the first piece of a kind counts for Journeyman experience. 1 turns the bonus off. */
  readonly firstPieceFactor: number;
  /** The most pieces one request at a trade bench may make at once. */
  readonly benchBatchMaximum: number;
}
const USUAL_TRADE_BALANCE: TradeBalance = { firstPieceFactor: FIRST_PIECE_FACTOR, benchBatchMaximum: BENCH_BATCH_MAXIMUM };

/** Authored trade crafting numbers from `balance.json`, falling back to defaults when absent or retired. */
export function tradeBalance(registry?: Pick<ContentRegistry, 'balances'>): TradeBalance {
  if (registry === undefined) return USUAL_TRADE_BALANCE;
  const read = (id: string, usual: number): number => {
    const row = registry.balances.get(`balance:${id}`);
    const value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : usual;
  };
  return {
    firstPieceFactor: read('trade_first_piece_factor', USUAL_TRADE_BALANCE.firstPieceFactor),
    benchBatchMaximum: read('trade_bench_batch_maximum', USUAL_TRADE_BALANCE.benchBatchMaximum),
  };
}

const FIRST_PIECE = 'made:';
/** How a first piece stands in the record that also holds the first machines (`player_industry.machineKinds`). */
export const firstPieceKey = (itemKind: string): string => `${FIRST_PIECE}${itemKind}`;
/** The kinds of piece that record says somebody has made. */
export function madeItemKinds(record: readonly string[]): ReadonlySet<string> {
  return new Set(record.flatMap((key) => key.startsWith(FIRST_PIECE) ? [key.slice(FIRST_PIECE.length)] : []));
}

/** A trade book record: how many distinct pieces of one trade a character has made. It is a record, not a level. */
export interface TradeBookSummary {
  readonly trade: TradeId;
  readonly name: string;
  readonly made: number;
  readonly total: number;
  readonly madeKinds: readonly string[];
}

/** Counts the distinct non-retired, experience-bearing pieces of one trade, and how many of them are in `made`. */
export function tradeBookSummary(
  registry: Pick<ContentRegistry, 'compiled' | 'recipes'>, trade: TradeId, made: ReadonlySet<string>,
): TradeBookSummary {
  const kinds = new Set<string>();
  for (const recipe of Object.values(registry.compiled.recipes)) {
    if (recipe.trade !== trade || recipe.experience === undefined || recipe.experience <= 0) continue;
    if (registry.recipes.get(`recipe:${recipe.id}`)?.retired === true) continue;
    kinds.add(recipe.output.itemKind);
  }
  const madeKinds = [...kinds].filter((kind) => made.has(kind)).sort();
  return { trade, name: TRADE_NAMES[trade], made: madeKinds.length, total: kinds.size, madeKinds };
}

/** The five trade books in canonical trade order. */
export function tradeBooks(
  registry: Pick<ContentRegistry, 'compiled' | 'recipes'>, made: ReadonlySet<string>,
): readonly TradeBookSummary[] {
  return TRADES.map((trade) => tradeBookSummary(registry, trade, made));
}

/** What making `pieces` of one recipe gives. The server hands this out and the bench shows it beforehand, so a later
 * quality step has one place to change. */
export interface PieceResult {
  readonly itemKind: string;
  readonly quantity: number;
  /** Every piece is plain until skill decides about quality. */
  readonly quality: ItemQuality;
  readonly experience: number;
  /** The part of `experience` that comes from it being the first of its kind. */
  readonly firstBonus: number;
}
export function pieceResult(
  recipe: RecipeDefinition, pieces: number, made: ReadonlySet<string>, firstPieceFactor = FIRST_PIECE_FACTOR,
): PieceResult {
  const each = recipe.experience !== undefined && recipe.experience > 0 ? recipe.experience : 0;
  const { itemKind, quantity } = recipe.output;
  const factor = Math.max(1, Math.floor(firstPieceFactor));
  const firstBonus = pieces > 0 && each > 0 && !made.has(itemKind) ? each * (factor - 1) : 0;
  return { itemKind, quantity: quantity * pieces, quality: 'common', experience: each * pieces + firstBonus, firstBonus };
}

/** Everything that is made at a station, trade by trade and from the first piece to the last. */
export function benchRecipes(registry: ContentRegistry, station: string): readonly RecipeDefinition[] {
  const order = ({ id, trade, output }: RecipeDefinition) => {
    const item = registry.items.get(`item:${output.itemKind}`);
    return { trade: trade === undefined ? TRADES.length : TRADES.indexOf(trade), level: item?.equip?.itemLevel ?? 0, name: item?.displayName ?? id };
  };
  const grimoireOn = grimoireSpellPagesEnabled(registry);
  return Object.values(registry.compiled.recipes)
    .filter((recipe) => recipe.station === station && registry.recipes.get(`recipe:${recipe.id}`)?.retired !== true
      && (grimoireOn || !isGrimoireRecipeOutput(registry, recipe.output.itemKind)))
    .map((recipe) => ({ recipe, ...order(recipe) }))
    .sort((a, b) => a.trade - b.trade || a.level - b.level || a.name.localeCompare(b.name) || a.recipe.id.localeCompare(b.recipe.id))
    .map(({ recipe }) => recipe);
}

/** The containers a bench takes from and gives to. It takes from the filled pouches within reach too, but what it makes
 * always goes to the backpack or the hot bar. */
export interface CarriedContainers {
  readonly hotbar: ContainerSnapshot; readonly backpack: ContainerSnapshot; readonly pouches?: readonly ContainerSnapshot[];
}
/** Where goods are taken from, in this order. The backpack goes first, so the tools on the hot bar stay where they are
 * for as long as possible; the pouches go last, so the loose goods are used up before a pouch is emptied. */
const sourcesOf = ({ backpack, hotbar, pouches = [] }: CarriedContainers): readonly ContainerSnapshot[] => [backpack, hotbar, ...pouches];

/** A cell the bench may empty. A copy with its own gear record or with things in it is somebody's own piece, so the
 * bench leaves it alone. */
const usable = (container: ContainerSnapshot, index: number, itemKind: string): boolean => {
  const stack = container.slots[index];
  return stack?.itemKind === itemKind && stack.quantity > 0 && !isSingleCopy(stack) && !slotIsTakeOnly(container, index);
};

export interface BenchNeed { readonly itemKind: string; readonly needed: number; readonly carried: number }
export function benchNeeds(recipe: RecipeDefinition, containers: CarriedContainers): readonly BenchNeed[] {
  return recipeIngredientStacks(recipe).map(({ itemKind, quantity }) => ({
    itemKind, needed: quantity,
    carried: sourcesOf(containers).reduce((total, container) => total + container.slots.reduce((sum, stack, index) =>
      sum + (stack && usable(container, index, itemKind) ? stack.quantity : 0), 0), 0),
  }));
}
/** How often the carried goods are enough. There may still be no room for the result. */
export function benchPieces(needs: readonly BenchNeed[], batchMaximum = BENCH_BATCH_MAXIMUM): number {
  const cap = Math.max(1, Math.floor(batchMaximum));
  return needs.length === 0 ? 0 : Math.min(cap, ...needs.map(({ needed, carried }) => Math.floor(carried / needed)));
}

export type MakePieceResult =
  | { readonly ok: true; readonly containers: CarriedContainers; readonly label?: string; readonly used: readonly ItemStack[] }
  | { readonly ok: false; readonly code: ItemRuleErrorCode };
/** Takes the goods of one piece from what somebody carries, or null when they are not all there. With `registry` the
 * finest goods go into something that takes stars, and the plainest into everything else. `used` gets what was taken. */
export function takeGoods(
  containers: CarriedContainers, recipe: RecipeDefinition, registry?: ContentRegistry, used: ItemStack[] = [],
): CarriedContainers | null {
  const fine = registry !== undefined && takesStars(registry, recipe.output.itemKind);
  const left = sourcesOf(containers).map((container) => ({ container, slots: [...container.slots] }));
  for (const { itemKind, quantity } of recipeIngredientStacks(recipe)) {
    let missing = quantity;
    const cells = left.flatMap(({ container, slots }) => slots.flatMap((stack, index) => (
      stack !== null && usable(container, index, itemKind) ? [{ slots, index, stars: labelStars(stack.label) }] : [])));
    for (const { slots, index } of cells.sort((one, two) => fine ? two.stars - one.stars : one.stars - two.stars)) {
      if (missing === 0) break;
      const stack = slots[index]!, taken = Math.min(missing, stack.quantity);
      used.push({ ...stack, quantity: taken });
      slots[index] = taken === stack.quantity ? null : { ...stack, quantity: stack.quantity - taken };
      missing -= taken;
    }
    if (missing > 0) return null;
  }
  const [backpack, hotbar, ...pouches] = left.map(({ container, slots }) => ({ ...container, slots }));
  return { hotbar: hotbar!, backpack: backpack!, ...(containers.pouches === undefined ? {} : { pouches }) };
}

/** Makes a recipe once, straight from what somebody carries, and puts the result there. All of it happens or nothing.
 * With `registry` it gets the stars it has earned: those of its goods, and for the work of a trade those of the `ranks`. */
export function makePiece(
  containers: CarriedContainers, recipe: RecipeDefinition, content: ItemContainerContentResolver, registry?: ContentRegistry, ranks?: Readonly<Record<string, number>>,
): MakePieceResult {
  const used: ItemStack[] = [], left = takeGoods(containers, recipe, registry, used);
  if (left === null) return { ok: false, code: 'recipe_inputs_missing' };
  const { hotbar, backpack, pouches = [] } = left;
  const label = registry === undefined ? undefined : madeLabel(registry, recipe, used, ranks), named = label === undefined ? {} : { label };
  const placed = quickMoveItemStack({
    output: { id: 'output', capacity: 1, slots: [{ ...recipe.output, ...named }] },
    hotbar, backpack,
  }, { fromContainer: 'output', fromIndex: 0, toContainers: ['backpack', 'hotbar'] }, content);
  if (!placed.ok) return { ok: false, code: placed.code === 'container_full' ? 'recipe_output_blocked' : placed.code };
  if (placed.movedQuantity !== recipe.output.quantity) return { ok: false, code: 'recipe_output_blocked' };
  return { ok: true, used, ...named, containers: { hotbar: placed.containers.hotbar!, backpack: placed.containers.backpack!, ...(containers.pouches === undefined ? {} : { pouches }) } };
}

