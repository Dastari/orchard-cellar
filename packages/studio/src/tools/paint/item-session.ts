import type { ItemContentDefinition, ItemDefinitionId, RecipeContentDefinition, ShopContentDefinition } from '@orchard/sim';
import { ContentSession, definitionName, freshWord, plainName } from './content-session.js';

/** Work on items, their recipes and the shops that sell them. */
export class ItemSession extends ContentSession {
  items(): readonly ItemContentDefinition[] { return this.all().list.filter((entry): entry is ItemContentDefinition => entry.kind === 'item' && entry.retired !== true); }
  shops(): readonly ShopContentDefinition[] { return this.all().list.filter((entry): entry is ShopContentDefinition => entry.kind === 'shop'); }
  item(id: string): ItemContentDefinition | null { const found = this.definitions.get(id); return found?.kind === 'item' ? found : null; }
  recipeOf(id: string): RecipeContentDefinition | null { return this.all().list.find((entry): entry is RecipeContentDefinition => entry.kind === 'recipe' && entry.retired !== true && entry.output.item === id) ?? null; }
}

/** The name of the picture an item has. Only its name: pictures are shown by the slots. */
export const pictureName = (item: ItemContentDefinition): string => item.icon.asset;
/** The same thing without some of its facts. */
export const without = (value: object, ...facts: readonly string[]): Record<string, unknown> => Object.fromEntries(Object.entries(value).filter(([key]) => !facts.includes(key)));

// ---------- recipes on a grid of three by three ----------
export interface RecipeCell { readonly item: ItemDefinitionId; readonly count: number }
export type RecipeCells = readonly (RecipeCell | null)[];
export const RECIPE_SIDE = 3;
export function recipeCells(recipe: RecipeContentDefinition): RecipeCells {
  return Array.from({ length: RECIPE_SIDE * RECIPE_SIDE }, (_, index) => {
    if (recipe.recipeKind === 'shapeless') { const input = recipe.inputs[index]; return input ? { item: input.item, count: input.count } : null; }
    const item = recipe.pattern[Math.floor(index / RECIPE_SIDE)]?.[index % RECIPE_SIDE]; return item ? { item, count: 1 } : null;
  });
}
/** The recipe with these things on its grid. `placed`: each has its place; otherwise only how many of each counts. Null: nothing is on the grid, or too much for places. */
export function recipeWith(recipe: RecipeContentDefinition, cells: RecipeCells, placed: boolean): RecipeContentDefinition | null {
  const rest = without(recipe, 'recipeKind', 'pattern', 'inputs');
  const filled = cells.filter((cell): cell is RecipeCell => cell !== null); if (filled.length === 0) return null;
  if (!placed) {
    const inputs = new Map<ItemDefinitionId, number>(); for (const { item, count } of filled) inputs.set(item, (inputs.get(item) ?? 0) + count);
    return { ...rest, recipeKind: 'shapeless', inputs: [...inputs].map(([item, count]) => ({ item, count })) } as unknown as RecipeContentDefinition;
  }
  // Heaps are laid out one by one when the places begin to matter.
  let all: RecipeCells = cells; if (filled.some(({ count }) => count > 1)) { all = filled.flatMap(({ item, count }) => Array.from({ length: count }, () => ({ item, count: 1 }))); if (all.length > RECIPE_SIDE * RECIPE_SIDE) return null; }
  const lines = Array.from({ length: RECIPE_SIDE }, (_, row) => Array.from({ length: RECIPE_SIDE }, (_none, column) => all[row * RECIPE_SIDE + column]?.item ?? null));
  // The game matches the smallest pattern anywhere on the bench, so empty edges are cut off.
  const rows = lines.map((line, row) => line.some(Boolean) ? row : -1).filter(row => row >= 0), columns = [0, 1, 2].filter(column => lines.some(line => line[column] !== null));
  return { ...rest, recipeKind: 'shaped', pattern: lines.slice(rows[0], rows.at(-1)! + 1).map(line => line.slice(columns[0], columns.at(-1)! + 1)) } as unknown as RecipeContentDefinition;
}

// ---------- where a thing comes from, and what it is for ----------
export interface ItemUse { readonly id: string; readonly name: string; readonly words: string; /** The item to show for it. */ readonly item?: string; readonly from: boolean }
const GIVES = /reward|drop|loot|yield|output|harvest|grant|give|entries|stock|starting|target/iu;
export function itemUses(session: ItemSession, id: string): readonly ItemUse[] {
  const seen = new Set<string>(), found: ItemUse[] = [];
  const keeper = (shop: string): string => { for (const entry of session.definitions.values()) if (entry.kind === 'npc' && (entry as { shop?: unknown }).shop === shop) return definitionName(entry, entry.id); return plainName(shop); };
  for (const { sourceId, sourceKind, path } of session.uses(id)) {
    const source = session.definitions.get(sourceId), name = definitionName(source, sourceId);
    const use = ((): ItemUse => {
      if (source?.kind === 'recipe') { const made = source.output.item, from = path.startsWith('output'); return { id: sourceId, name: from ? 'Made by players' : definitionName(session.definitions.get(made), made), words: from ? stationName(source) : path.startsWith('unlockHint') ? 'Learned from it' : 'Made from it', item: made, from }; }
      if (source?.kind === 'process') { const out = (source as { outputs?: readonly { item: string }[] }).outputs?.[0]?.item, from = path.startsWith('outputs'), made = out ? definitionName(session.definitions.get(out), out) : name; return { id: sourceId, name: from ? plainName(source.stationTag) : path.startsWith('fuel') ? `Fuel for ${made}` : made, words: from ? 'Made there' : path.startsWith('fuel') ? plainName(source.stationTag) : `Made from it, ${plainName(source.stationTag).toLowerCase()}`, ...(out ? { item: out } : {}), from }; }
      if (source?.kind === 'shop') return { id: sourceId, name: keeper(sourceId), words: 'Sells it', from: true };
      if (source?.kind === 'item') return { id: sourceId, name, words: path.startsWith('durability') ? 'Mended with it' : path.startsWith('ranged') ? 'Shoots it' : path.startsWith('food') ? 'Cooked from it' : 'Needs it', item: sourceId, from: false };
      const from = GIVES.test(path) && !/require|objective|goal|seedItem|cost/iu.test(path), kinds: Readonly<Record<string, string>> = { quest: from ? 'A reward' : 'A task asks for it', loot: 'Found as loot', encounter: 'Left by an enemy', enemy: 'Left by an enemy', creature: from ? 'From an animal' : 'An animal likes it', crop: from ? 'Harvested' : 'Sown', resource: from ? 'Gathered' : 'Needed there', loadout: 'Everybody starts with it', object: from ? 'Gives it' : 'Becomes this', npc: 'With somebody', dialogue: from ? 'Given in a talk' : 'In a talk', machine: 'In a machine', upgrade: 'Needed to build', spell: 'For a spell' };
      return { id: sourceId, name, words: kinds[sourceKind] ?? plainName(`x.${sourceKind}`), from };
    })();
    const key = `${use.id}.${use.from}.${use.words}`; if (!seen.has(key)) { seen.add(key); found.push(use); }
  }
  return found;
}
const STATIONS: Readonly<Record<string, string>> = { 'station.workbench': 'Workbench', 'station.anvil': 'Anvil' };
export const BY_HAND = 'hand';
export const stationTagName = (tag: string): string => tag === BY_HAND ? 'By hand' : STATIONS[tag] ?? plainName(tag);
export const stationName = (recipe: RecipeContentDefinition): string => stationTagName(recipe.stationRequirement?.objectTag ?? BY_HAND);
/** An id for a new thing from its name, that nothing else has. */
export const freshId = (kind: 'item' | 'recipe', name: string, taken: { has(id: string): boolean }): string => freshWord(name, id => taken.has(`${kind}:${id}`), `${kind}:`);
