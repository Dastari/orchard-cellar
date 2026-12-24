import type { ContentRegistry, ItemHolds, ItemHoldsPart, ItemStack } from '@orchard/sim';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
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
export function pouchWords(holds: Pick<PouchHolds, 'takes' | 'words' | 'parts'>): string {
  if (holds.words !== undefined) return holds.words;
  if (holds.parts !== undefined) return holds.parts.map(({ words }) => words).join(', ');
  const words = [...new Set(holds.takes.map(tag => tag.slice(tag.lastIndexOf('.') + 1).replaceAll('_', ' ')))].join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Two columns for a pouch of four, three for one of six, then four and five; and at most four rows in sight. */
function arrangement({ places, columns, rows }: Pick<PouchHolds, 'places' | 'columns' | 'rows'>): { readonly columns: number; readonly rows: number } {
  return { columns: columns ?? (places <= 3 ? places : places === 4 ? 2 : places <= 6 ? 3 : places <= 8 ? 4 : 5), rows: rows ?? 4 };
}

/** The parts of a pouch with several, each with its heading, the number of its first place and its arrangement. */
function partsOf(parts: readonly ItemHoldsPart[]): NonNullable<InventoryMenuPouch['parts']> {
  let next = 0;
  return parts.map((part) => { const first = next; next += part.places; return { label: part.words, first, count: part.places, ...arrangement(part) }; });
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
    capacity: holds.places, ...arrangement(holds), ...(holds.parts ? { parts: partsOf(holds.parts) } : {}), cells: stack.contents === undefined ? [] : filled?.get(stack.contents) ?? [],
  };
}

/** What carries filled containers, for its words: "Chest in the Hold", and "off the ship". */
export interface FilledCarrier { readonly place: string; readonly vehicle: string }
export const SHIP_CARRIER: FilledCarrier = { place: 'Hold', vehicle: 'ship' };
export const CAR_CARRIER: FilledCarrier = { place: 'Car', vehicle: 'car' };
/** A filled container somebody may look into, but not change where it lies (Craft-D5). */
export interface LookInside {
  readonly title: string; readonly note: string; readonly capacity: number; readonly columns: number; readonly rows: number;
  readonly cells: readonly OverworldUiContainerSlot[];
  /** The words on the button that takes it away, for one that is carried in the arms. */ readonly take: string | null;
}
/** How many places a container item has, whatever its size. */
function placesOf(registry: ContentRegistry, itemKind: string): number {
  return runtimeItemHolds(registry, itemKind)?.places ?? placeableObjectDefinition(registry, itemKind)?.components.container?.slotCount ?? 0;
}
/** The one view into a filled chest, barrel or pouch in a hold, for every carrier. Null when nothing is in it. */
export function lookInside(registry: ContentRegistry, stack: Pick<ItemStack, 'itemKind' | 'contents'>, filled: FilledCells | undefined, { place, vehicle }: FilledCarrier): LookInside | null {
  const size = runtimeItemContainerSize(registry, stack.itemKind);
  if (stack.contents === undefined || size === null) return null;
  const cells = filled?.get(stack.contents) ?? [], name = runtimeItemDefinition(registry, stack.itemKind)?.displayName ?? stack.itemKind;
  const pouch = pouchHolds(registry, stack.itemKind);
  return {
    title: `${name} in the ${place}`, note: `Only to look at. Take the ${name.toLowerCase()} off the ${vehicle} to use it.`,
    // Content may have fewer places today than the chest had when it was filled.
    capacity: Math.max(1, placesOf(registry, stack.itemKind), ...cells.map(({ index }) => index + 1)),
    ...(pouch ? arrangement(pouch) : { columns: 4, rows: 4 }), cells, take: size === 'large' ? 'Take in my arms' : null,
  };
}
/** A filled container in the hold of the ship, opened to look into it. */
export function openStowedAt(registry: ContentRegistry, cargo: readonly OverworldUiContainerSlot[], place: PouchPlace, filled: FilledCells | undefined): OpenPouch | null {
  const stack = cargo.find(({ index }) => index === place.index), look = stack ? lookInside(registry, stack, filled, SHIP_CARRIER) : null;
  if (stack === undefined || look === null) return null;
  const { title, capacity, columns, rows, cells, note, take } = look;
  return { key: `${place.container}:${place.index}:${stack.itemKind}`, place, itemKind: stack.itemKind, contents: stack.contents, title, capacity, columns, rows, cells, takes: 'In it',
    // It takes nothing where it lies.
    holds: { places: capacity, takes: [] }, look: { note, ...(take === null ? {} : { take }) } };
}

/** The pouches a player has with them, and what lies filled in the hold of the ship: whether there is something to open, and how many things lie in each filled one, by its slot. */
export function carriedPouches(
  registry: ContentRegistry, inventory: readonly OverworldUiInventorySlot[], filled: FilledCells | undefined, cargo: readonly OverworldUiContainerSlot[] = [],
): { readonly any: boolean; readonly inside: ReadonlyMap<string, number> } {
  const inside = new Map<string, number>();
  let any = cargo.some(({ contents }) => contents !== undefined);
  for (const row of [...inventory, ...cargo.map(cell => ({ ...cell, container: 'cargo' }))]) {
    if (pouchHolds(registry, row.itemKind) === null) continue;
    any ||= row.container !== 'cargo';
    const cells = row.contents === undefined ? undefined : filled?.get(row.contents);
    if (cells) inside.set(`${row.container}:${row.index}`, cells.reduce((sum, cell) => sum + cell.quantity, 0));
  }
  return { any, inside };
}

/** What the label of a pouch or a filled chest says about it, line by line, or null for anything else. */
export function pouchLines(registry: ContentRegistry, stack: ItemStack, filled: FilledCells | undefined, hint?: string): readonly string[] | null {
  const holds = pouchHolds(registry, stack.itemKind);
  if (holds === null && (stack.contents === undefined || runtimeItemContainerSize(registry, stack.itemKind) === null)) return null;
  const cells = stack.contents === undefined ? [] : filled?.get(stack.contents) ?? [], goods = new Map<string, number>();
  for (const { itemKind, quantity } of cells) goods.set(itemKind, (goods.get(itemKind) ?? 0) + quantity);
  const listed = [...goods].map(([itemKind, quantity]) => `${quantity} ${runtimeItemDefinition(registry, itemKind)?.displayName ?? itemKind}`);
  const words = holds === null ? '' : pouchWords(holds), last = words.lastIndexOf(', ');
  return [
    ...(holds === null ? [`Filled, ${cells.length} of ${placesOf(registry, stack.itemKind)} places`] : [`Pouch, ${cells.length} of ${holds.places} places`,
      `Takes ${(last < 0 ? words : `${words.slice(0, last)} and ${words.slice(last + 2)}`).toLowerCase()}`]),
    ...listed.slice(0, 5), ...(listed.length > 5 ? [`and ${listed.length - 5} more kinds`] : []),
    ...(hint === undefined ? [] : [hint]),
  ];
}
