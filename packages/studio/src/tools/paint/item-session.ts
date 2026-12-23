import { CONTENT_FIELD_SCHEMAS, contentReferenceIndex, type ContentReferenceUse, type ItemContentDefinition, type ItemDefinitionId, type RecipeContentDefinition, type ShopContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import type { DefinitionDiff } from '../items/contracts.js';
import type { ItemsToolModel } from '../items/model.js';

type Definition = SupportedContentDefinition;
interface Changed { readonly id: string; readonly before: Definition | null; readonly after: Definition | null }
interface ItemStep { readonly name: string; readonly changes: readonly Changed[] }

/** Work on items: every change has a name, can be taken back, and is kept on this computer until it goes live. */
export class ItemSession {
  /** Why the last change was not taken. */
  error: string | null = null;
  #done: ItemStep[] = []; #undone: ItemStep[] = []; #left: unknown = null;
  #known: { readonly list: readonly Definition[]; readonly byId: ReadonlyMap<string, Definition>; uses: ReadonlyMap<string, readonly ContentReferenceUse[]> | null } | null = null;
  constructor(readonly model: ItemsToolModel, readonly changed: () => void) { this.#left = model.snapshot().diffs; }

  #all() {
    const { definitions } = this.model.snapshot(); if (this.#known?.list !== definitions) this.#known = { list: definitions, byId: new Map(definitions.map(entry => [entry.id, entry])), uses: null };
    return this.#known!;
  }
  get definitions(): ReadonlyMap<string, Definition> { return this.#all().byId; }
  items(): readonly ItemContentDefinition[] { return this.#all().list.filter((entry): entry is ItemContentDefinition => entry.kind === 'item' && entry.retired !== true); }
  shops(): readonly ShopContentDefinition[] { return this.#all().list.filter((entry): entry is ShopContentDefinition => entry.kind === 'shop'); }
  item(id: string): ItemContentDefinition | null { const found = this.definitions.get(id); return found?.kind === 'item' ? found : null; }
  recipeOf(id: string): RecipeContentDefinition | null { return this.#all().list.find((entry): entry is RecipeContentDefinition => entry.kind === 'recipe' && entry.retired !== true && entry.output.item === id) ?? null; }
  /** Every place that names this item. */
  uses(id: string): readonly ContentReferenceUse[] { const all = this.#all(); all.uses ??= contentReferenceIndex(CONTENT_FIELD_SCHEMAS, all.list); return all.uses.get(id) ?? []; }
  get changes(): readonly DefinitionDiff[] { return this.model.snapshot().diffs; }

  /** One change under one name. `more` joins it to the last one of the same name: typing a price is one step. */
  change(name: string, values: readonly Definition[], options: { readonly removed?: readonly string[]; readonly more?: boolean } = {}): boolean {
    this.#sync(); const before = this.definitions, removed = options.removed ?? [];
    const changes = [...values.map((after): Changed => ({ id: after.id, before: before.get(after.id) ?? null, after })), ...removed.map((id): Changed => ({ id, before: before.get(id) ?? null, after: null }))];
    try { this.#apply(changes, 'after'); } catch (error: unknown) { this.error = error instanceof Error ? error.message : String(error); this.changed(); return false; }
    const last = this.#done.at(-1), joins = options.more === true && this.#undone.length === 0 && last?.name === name && last.changes.length === changes.length && last.changes.every((entry, index) => entry.id === changes[index]!.id);
    if (joins) this.#done[this.#done.length - 1] = { name, changes: changes.map((entry, index) => ({ ...entry, before: last.changes[index]!.before })) }; else this.#done.push({ name, changes });
    this.#undone = []; this.#keep(); return true;
  }
  get undoName(): string | null { this.#sync(); return this.#done.at(-1)?.name ?? null; }
  get redoName(): string | null { this.#sync(); return this.#undone.at(-1)?.name ?? null; }
  undo(): void { this.#sync(); const step = this.#done.pop(); if (!step) return; this.#apply(step.changes, 'before'); this.#undone.push(step); this.#keep(); }
  redo(): void { this.#sync(); const step = this.#undone.pop(); if (!step) return; this.#apply(step.changes, 'after'); this.#done.push(step); this.#keep(); }
  throwAway(): void { this.model.clearDraft(); this.#done = []; this.#undone = []; this.#keep(); }
  /** Lays the changes on what is live now. Where somebody else changed the same thing, `mine` says whose stays. */
  onTop(mine: boolean): void { this.model.rebase(mine ? 'prefer_local' : 'prefer_remote'); this.#done = []; this.#undone = []; this.#keep(); }

  #apply(changes: readonly Changed[], side: 'before' | 'after'): void {
    const values = changes.flatMap(entry => entry[side] ?? []); if (values.length > 0) this.model.upsertDefinitions(values);
    for (const entry of changes) if (entry[side] === null && this.definitions.has(entry.id)) this.model.deleteDefinition(entry.id);
  }
  #keep(): void { this.error = null; this.model.persistDraft(); this.#left = this.model.snapshot().diffs; this.changed(); }
  /** The draft went live, or was changed in the item editor of before: the steps no longer fit what is there. */
  #sync(): void { const { diffs } = this.model.snapshot(); if (this.#left === diffs) return; this.#left = diffs; this.#done = []; this.#undone = []; }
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

// ---------- plain words ----------
/** "station.workbench" and "item:iron_bar" the way a person says them. */
export const plainName = (words: string): string => { const name = words.replace(/^[a-z_]+[:.]/u, '').replaceAll(/[_.]/gu, ' ').trim(); return `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`; };
export const definitionName = (definition: Definition | undefined, id: string): string => {
  const said = definition as { displayName?: unknown; title?: unknown } | undefined; return typeof said?.displayName === 'string' ? said.displayName : typeof said?.title === 'string' ? said.title : plainName(id);
};
const FACTS: Readonly<Record<string, string>> = {
  displayName: 'Name', quality: 'Rarity', maxStack: 'Stack', 'economy.buy': 'Price', 'economy.sell': 'Pays', 'durability.max': 'Uses', 'vigour.costCenti': 'Strength', 'tool.tier': 'Quality',
  'combat.baseDamageCenti': 'Harm', 'food.restoreCenti': 'Food', 'fuel.smelts': 'Fuel', 'equip.itemLevel': 'Level', 'equip.inventoryCapacity': 'Room', 'light.radiusTiles': 'Light', pattern: 'Things on the grid', inputs: 'Things on the grid', recipeKind: 'Places',
  'output.count': 'How many', 'stationRequirement.objectTag': 'Where', trade: 'Trade', experience: 'Points', offers: 'What is sold', food: 'Food', fuel: 'Fuel', stationRequirement: 'Where', droppable: 'Dropping',
};
const at = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null | undefined)?.[key], value);
const say = (value: unknown, path: string): string | null => value === null || value === undefined ? 'none' : typeof value === 'number' ? String(path.endsWith('Centi') ? value / 100 : value) : typeof value === 'string' && !path.startsWith('icon') ? plainName(value.includes(':') || value.includes('.') ? value : `x.${value}`) : null;
/** What a change does, in a line: "Price 20, was 10". */
export function changeWords(diff: DefinitionDiff): string {
  if (diff.kind === 'create') return 'New'; if (diff.kind === 'delete') return 'Taken away';
  const words = new Set(diff.changedPaths.map(full => {
    const path = full.replace(/^\$\.?/u, ''), name = path.startsWith('icon') ? 'Picture' : FACTS[path] ?? 'Other facts', now = say(at(diff.after, path), path), was = say(at(diff.before, path), path);
    return FACTS[path] && now !== null && was !== null ? `${name} ${now}, was ${was}` : name;
  }));
  return [...words].join('. ');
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
export function freshId(kind: 'item' | 'recipe', name: string, taken: { has(id: string): boolean }): string {
  const stem = name.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 48) || 'new', first = `${kind}:${/^[a-z]/u.test(stem) ? stem : `n_${stem}`}`; let id = first;
  for (let more = 2; taken.has(id); more++) id = `${first}_${more}`; return id;
}
