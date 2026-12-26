// What the workbench, and the hands alone, can make: the lines of the bench window (wiki: Decisions/Craft-D7).
import type { CarriedContainers, ContentRegistry, CraftingStation, ItemStack, TradeId } from '@orchard/sim';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { runtimeItemContainerSize, runtimeRecipeDefinition } from '@orchard/sim/content/runtime';
import { recipeWayHints, recipesToFind } from '@orchard/sim/recipe-ways';
import { TRADE_NAMES } from '@orchard/sim/trades';
import type { UiCraftingRecipe } from '../kit/components/crafting-frame.js';
import type { UiRecipeGroup } from '../kit/components/recipe-list.js';
import type { OverworldUiInventorySlot } from '../overworld-ui.js';
import type { FilledCells } from '../pouches.js';
import { craftingRecipeStacks, type RecipeBookEntry } from '../recipe-book.js';
import { benchPieceDescriber } from './trade-bench.js';

export interface WorkbenchFacts {
  readonly registry: ContentRegistry;
  /** The recipes this character knows, as the recipe book lists them. */ readonly entries: readonly RecipeBookEntry[];
  readonly known: readonly string[];
  readonly inventory: readonly OverworldUiInventorySlot[]; readonly backpackCapacity: number; readonly filled?: FilledCells | undefined;
  readonly made: ReadonlySet<string>; readonly ranks: Readonly<Record<string, number>>;
  /** Why a recipe cannot be made here. */
  readonly stationNeeded: (station: CraftingStation) => string; readonly skillNeeded: (recipeId: string) => string | null;
}
export interface WorkbenchView { readonly recipes: readonly UiCraftingRecipe[]; readonly groups: readonly UiRecipeGroup[] }

const HOME = 'home', REST = 'rest';
/** One picture for each kind of goods the list can be narrowed to. */
const PICTURES = { leather: 'leather', tailoring: 'linen_cloth', woodwork: 'plank', smithing: 'iron_bar', jewels: 'cut_ruby', [HOME]: 'furniture_farm_chair', [REST]: 'iron_pickaxe' } as const;
export const WORKBENCH_GROUPS: readonly UiRecipeGroup[] = [
  ...(Object.keys(TRADE_NAMES) as TradeId[]).map(trade => ({ id: trade as string, label: TRADE_NAMES[trade], itemKind: PICTURES[trade] as string })),
  { id: HOME, label: 'Home and yard', itemKind: PICTURES[HOME] }, { id: REST, label: 'Tools and the rest', itemKind: PICTURES[REST] },
];
/** What an unknown piece is called: no more than what kind of thing it is. */
const THING: Readonly<Record<string, string>> = { head: 'hat', body: 'jacket', legs: 'trousers', feet: 'boots', hands: 'gloves', cloak: 'cloak', neck: 'necklace', ring: 'ring', back: 'bag' };

/** Everything a bench may take from, as the world does it: the hot bar, the backpack, the pouches and the nine places. */
export function carriedForBench({ registry, inventory, backpackCapacity, filled }: Pick<WorkbenchFacts, 'registry' | 'inventory' | 'backpackCapacity' | 'filled'>): CarriedContainers {
  const dense = (id: string, capacity: number, rows: Iterable<{ readonly index: number; readonly itemKind: string; readonly quantity: number; readonly label?: string | undefined; readonly contents?: bigint | undefined }>) => {
    const slots: (ItemStack | null)[] = Array.from({ length: capacity }, () => null);
    for (const { index, itemKind, quantity, label, contents } of rows) if (index < capacity && quantity > 0 && itemKind !== 'empty')
      slots[index] = { itemKind, quantity, ...(label === undefined ? {} : { label }), ...(contents === undefined ? {} : { contents }) };
    return { id, capacity, slots };
  };
  const rows = (container: string) => inventory.filter(row => row.container === container);
  const pouches = inventory.flatMap(({ container, index, itemKind, contents }) => {
    const reached = container === 'equipment' || container === 'hotbar' || container === 'backpack' && index < backpackCapacity;
    const goods = !reached || contents === undefined || runtimeItemContainerSize(registry, itemKind) !== 'small' ? undefined : filled?.get(contents);
    return goods === undefined ? [] : [dense(`pouch:${container}:${index}`, goods.reduce((most, cell) => Math.max(most, cell.index + 1), 0), goods)];
  });
  return { hotbar: dense('hotbar', HOTBAR_SLOT_COUNT, rows('hotbar')), backpack: dense('backpack', backpackCapacity, rows('backpack')), pouches: [...pouches, dense('crafting', 9, rows('crafting'))] };
}

/** The lines of the workbench: first what this character knows, then what they could still learn in their trades. */
export function workbenchView(facts: WorkbenchFacts): WorkbenchView {
  const { registry, entries, known, made, ranks } = facts, carried = carriedForBench(facts), describe = benchPieceDescriber(registry, made, ranks, carried);
  const itemOf = (kind: string) => registry.items.get(`item:${kind}`);
  const groupOf = (recipeId: string, kind: string): string => runtimeRecipeDefinition(registry, recipeId)?.trade ?? (itemOf(kind)?.tags.includes('item.placeable') === true ? HOME : REST);
  const order = (kind: string) => itemOf(kind)?.equip?.itemLevel ?? 0;
  const own = entries.flatMap((entry): UiCraftingRecipe[] => {
    const recipe = runtimeRecipeDefinition(registry, entry.recipeId); if (recipe === null) return [];
    const { name, output, needs, pieces, line, gives, quality, experience, firstBonus, firstPieceFactor, tradeBook } = describe(recipe);
    return [{ id: entry.recipeId, label: name, output, group: groupOf(entry.recipeId, entry.outputKind), line, gives, pieces, experience, firstBonus,
      // A plain thing says so only where something finer could come out.
      ...(quality === 'Plain' ? {} : { quality }), ...(firstPieceFactor === undefined ? {} : { firstPieceFactor }), ...(tradeBook === undefined ? {} : { tradeBook }),
      pattern: craftingRecipeStacks(entry.recipeId, known, registry)?.map(stack => stack?.itemKind ?? null) ?? [],
      ingredients: needs.map(({ itemKind, name: label, needed, carried: have }) => ({ itemKind, name: label, need: needed, have })),
      status: !entry.skillAvailable ? 'locked' : !entry.stationAvailable ? 'station' : pieces > 0 ? 'ready' : 'missing',
      ...(!entry.skillAvailable ? { reason: facts.skillNeeded(entry.recipeId) ?? 'Recipe requirements not met' } : !entry.stationAvailable && entry.requiredStation !== null ? { reason: facts.stationNeeded(entry.requiredStation) } : {}) }];
  }).sort((a, b) => order(a.output!.itemKind) - order(b.output!.itemKind) || a.label.localeCompare(b.label));
  // Two ways to the same thing are two lines with one name; an unknown one shows only its shape.
  const toFind = recipesToFind(registry, made, new Set(known)).flatMap((id): UiCraftingRecipe[] => {
    const output = runtimeRecipeDefinition(registry, id)!.output, item = itemOf(output.itemKind);
    const thing = THING[item?.equip?.slot ?? ''] ?? (item?.tags.includes('item.weapon') === true ? 'weapon' : item?.tags.includes('item.tool') === true ? 'tool' : 'piece');
    return [{ id, label: `Unknown ${thing}`, output: { itemKind: output.itemKind, quantity: 1 }, group: groupOf(id, output.itemKind), status: 'locked', unknown: recipeWayHints(registry, id) }];
  });
  return { recipes: [...own, ...toFind], groups: WORKBENCH_GROUPS };
}

/** Works the lines out again only when something they stand on has changed; an open bench costs nothing otherwise. */
export class WorkbenchMemo {
  private key: readonly unknown[] = [];
  private view: WorkbenchView = { recipes: [], groups: WORKBENCH_GROUPS };
  read(key: readonly unknown[], facts: () => WorkbenchFacts): WorkbenchView {
    if (key.length === this.key.length && key.every((part, index) => part === this.key[index])) return this.view;
    this.key = key; return this.view = workbenchView(facts());
  }
  forget(): void { this.key = []; }
}
