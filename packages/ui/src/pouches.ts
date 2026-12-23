import type { ContentRegistry, ItemHolds, ItemStack } from '@orchard/sim';
import { playerPlaceSize } from '@orchard/sim/container-sizes';
import { runtimeItemContainerSize, runtimeItemDefinition, runtimeItemHolds } from '@orchard/sim/content/runtime';
import type { InventoryMenuPouch } from './game-host/inventory-menus.js';
import type { OverworldUiContainerSlot, OverworldUiInventorySlot } from './overworld-ui.js';

/**
 * Pouches a player opens where they lie (Craft-D5, UI-D4). A pouch is content only: how many places, their arrangement
 * and what goes in all come from `holds` on its item, so a new one needs no code here.
 */
/** What lies in each filled container the player may look into, by the number on its stack (`contents`). */
export interface FilledCells {
  get(contents: bigint): readonly OverworldUiContainerSlot[] | undefined;
  /** Changes whenever any of them does. */
  readonly revision?: number;
}
/** The slot a pouch lies in. */
export interface PouchPlace { readonly container: string; readonly index: number }
type PouchHolds = ItemHolds & Required<Pick<ItemHolds, 'places' | 'takes'>>;
export interface OpenPouch extends InventoryMenuPouch {
  readonly place: PouchPlace;
  readonly holds: PouchHolds;
  readonly itemKind: string;
  readonly contents: bigint | undefined;
  readonly cells: readonly OverworldUiContainerSlot[];
}

/** What a pouch holds, or null for anything that is none: the world opens only what passes here (`loadPouch`). */
export function pouchHolds(registry: ContentRegistry, itemKind: string): PouchHolds | null {
  if (runtimeItemContainerSize(registry, itemKind) !== 'small') return null;
  const holds = runtimeItemHolds(registry, itemKind);
  return holds?.places === undefined || holds.takes === undefined ? null : holds as PouchHolds;
}

/** What a pouch takes, for the player: the words on its item, or the ends of its tags (`ammo.arrow` is "Arrow"). */
export function pouchWords(holds: Pick<PouchHolds, 'takes' | 'words'>): string {
  if (holds.words !== undefined) return holds.words;
  const words = [...new Set(holds.takes.map(tag => tag.slice(tag.lastIndexOf('.') + 1).replaceAll('_', ' ')))].join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Two columns for a pouch of four, three for one of six, then four and five; and at most four rows in sight. */
function arrangement({ places, columns, rows }: PouchHolds): { readonly columns: number; readonly rows: number } {
  return { columns: columns ?? (places <= 3 ? places : places === 4 ? 2 : places <= 6 ? 3 : places <= 8 ? 4 : 5), rows: rows ?? 4 };
}

/** The pouch in the slot `place`, or null when nothing there can be opened. */
export function openPouchAt(
  registry: ContentRegistry, inventory: readonly OverworldUiInventorySlot[], place: PouchPlace, filled: FilledCells | undefined,
): OpenPouch | null {
  const stack = inventory.find(row => row.container === place.container && row.index === place.index);
  const holds = stack === undefined || stack.quantity !== 1 || playerPlaceSize(place.container) === null ? null : pouchHolds(registry, stack.itemKind);
  if (stack === undefined || holds === null) return null;
  return {
    key: `${place.container}:${place.index}:${stack.itemKind}`, place, holds, itemKind: stack.itemKind, contents: stack.contents,
    title: runtimeItemDefinition(registry, stack.itemKind)?.displayName ?? stack.itemKind, takes: pouchWords(holds),
    capacity: holds.places, ...arrangement(holds), cells: stack.contents === undefined ? [] : filled?.get(stack.contents) ?? [],
  };
}

/** The pouches a player has with them: whether there is one, and how many things lie in each filled one, by its slot. */
export function carriedPouches(
  registry: ContentRegistry, inventory: readonly OverworldUiInventorySlot[], filled: FilledCells | undefined,
): { readonly any: boolean; readonly inside: ReadonlyMap<string, number> } {
  const inside = new Map<string, number>();
  let any = false;
  for (const row of inventory) {
    if (pouchHolds(registry, row.itemKind) === null) continue;
    any = true;
    const cells = row.contents === undefined ? undefined : filled?.get(row.contents);
    if (cells) inside.set(`${row.container}:${row.index}`, cells.reduce((sum, cell) => sum + cell.quantity, 0));
  }
  return { any, inside };
}

/** What the label of a pouch says about it, line by line, or null for anything that is no pouch. */
export function pouchLines(registry: ContentRegistry, stack: ItemStack, filled: FilledCells | undefined, hint?: string): readonly string[] | null {
  const holds = pouchHolds(registry, stack.itemKind);
  if (holds === null) return null;
  const cells = stack.contents === undefined ? [] : filled?.get(stack.contents) ?? [], goods = new Map<string, number>();
  for (const { itemKind, quantity } of cells) goods.set(itemKind, (goods.get(itemKind) ?? 0) + quantity);
  const listed = [...goods].map(([itemKind, quantity]) => `${quantity} ${runtimeItemDefinition(registry, itemKind)?.displayName ?? itemKind}`);
  const words = pouchWords(holds), last = words.lastIndexOf(', ');
  return [
    `Pouch, ${cells.length} of ${holds.places} places`,
    `Takes ${(last < 0 ? words : `${words.slice(0, last)} and ${words.slice(last + 2)}`).toLowerCase()}`,
    ...listed.slice(0, 5), ...(listed.length > 5 ? [`and ${listed.length - 5} more kinds`] : []),
    ...(hint === undefined ? [] : [hint]),
  ];
}
