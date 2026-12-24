import { BASE_BACKPACK_CAPACITY, accessibleBackpackCapacity, pocketedBagCapacity, runtimeItemContainerSize, runtimeItemInventoryCapacity, type ContentRegistry, type PlayerContainerCellRef } from '@orchard/sim';
import { BACKPACK_EQUIPMENT_INDEX, isAccessibleCarriedCell } from '@orchard/ui';

/** The equipped bag's authored capacity: the base 8 with no bag, a retired bag or a bag without an authored capacity.
 * The world reads the same (`equippedInventoryCapacity`). */
export function equippedBackpackCapacity(registry: ContentRegistry, equipped: { readonly itemKind: string; readonly quantity: number } | undefined): number {
  return equipped === undefined || equipped.quantity <= 0
    ? BASE_BACKPACK_CAPACITY
    : runtimeItemInventoryCapacity(registry, equipped.itemKind) ?? BASE_BACKPACK_CAPACITY;
}

/** The backpack cells the client shows as usable (BUG-054): the world's own rule, `accessibleBackpackCapacity`, so a
 * bag authored below 8 cells still opens the base 8 the server accepts. `deepPockets` is the Deep Pockets rank. */
export function clientBackpackSlotCapacity(registry: ContentRegistry, equipped: { readonly itemKind: string; readonly quantity: number } | undefined, debugBackpackSlots = 0, deepPockets = 0): number {
  return accessibleBackpackCapacity(pocketedBagCapacity(equippedBackpackCapacity(registry, equipped), deepPockets), debugBackpackSlots);
}

/** The equipped bag's row: the Pack equipment cell. */
export function equippedBackpackRow<T extends PlayerContainerCellRef>(rows: Iterable<T>): T | undefined {
  for (const row of rows) if (row.container === 'equipment' && row.index === BACKPACK_EQUIPMENT_INDEX) return row;
  return undefined;
}

/** The carried rows the world's bow draws ammunition from (BUG-068): the hotbar and the accessible backpack cells,
 * for the equipped bag and debug slots. Stranded cells past a smaller bag, equipment, the crafting grid and the stash
 * are left out, so the client refuses a draw the server would refuse. */
export function reachableCarriedRows<T extends PlayerContainerCellRef & { readonly itemKind: string; readonly quantity: number }>(
  registry: ContentRegistry, rows: Iterable<T>, debugBackpackSlots = 0, deepPockets = 0,
): T[] {
  const all = [...rows];
  const capacity = clientBackpackSlotCapacity(registry, equippedBackpackRow(all), debugBackpackSlots, deepPockets);
  return all.filter(row => isAccessibleCarriedCell(row, capacity));
}

type CarriedStack = PlayerContainerCellRef & { readonly itemKind: string; readonly quantity: number; readonly contents?: bigint | undefined };
type Goods = { readonly itemKind: string; readonly quantity: number };

/** The filled pouches worn or within reach, each with what lies in it, as in the world (`goodsInPouches`): worn first,
 * then the hotbar and the accessible backpack. What is in them counts for a bow, a quest and a bench. */
export function pouchesInReach<T extends CarriedStack, G extends Goods>(
  registry: ContentRegistry, rows: Iterable<T>, filled: { get(contents: bigint): readonly G[] | undefined } | undefined,
  debugBackpackSlots = 0, deepPockets = 0,
): { readonly pouch: T; readonly goods: readonly G[] }[] {
  const all = [...rows], reach = ['equipment', 'hotbar', 'backpack'];
  return [...all.filter(row => row.container === 'equipment'), ...reachableCarriedRows(registry, all, debugBackpackSlots, deepPockets)]
    .sort((left, right) => reach.indexOf(left.container) - reach.indexOf(right.container) || left.index - right.index)
    .flatMap(pouch => {
      const goods = pouch.contents === undefined || runtimeItemContainerSize(registry, pouch.itemKind) !== 'small' ? undefined : filled?.get(pouch.contents);
      return goods === undefined ? [] : [{ pouch, goods }];
    });
}

/** The stacks a bow may shoot from: the loose ones within reach and what lies in the pouches worn or within reach. */
export function ammunitionInReach<T extends CarriedStack>(
  registry: ContentRegistry, rows: Iterable<T>, filled: { get(contents: bigint): readonly Goods[] | undefined } | undefined,
  debugBackpackSlots = 0, deepPockets = 0,
): readonly Goods[] {
  const all = [...rows];
  return [...reachableCarriedRows(registry, all, debugBackpackSlots, deepPockets),
    ...pouchesInReach(registry, all, filled, debugBackpackSlots, deepPockets).flatMap(({ goods }) => goods)];
}

/** How many of each kind a player has with them, as the world counts them for quests (`questServices.counts`): every
 * carried cell, the stack in the hand and what lies in the pouches within reach. */
export function carriedItemCounts(
  registry: ContentRegistry, rows: Iterable<CarriedStack>, hand: Goods | null, filled: { get(contents: bigint): readonly Goods[] | undefined } | undefined,
  debugBackpackSlots = 0, deepPockets = 0,
): ReadonlyMap<string, number> {
  const all = [...rows], counts = new Map<string, number>();
  for (const { itemKind, quantity } of [...all, ...(hand === null ? [] : [hand]),
    ...pouchesInReach(registry, all, filled, debugBackpackSlots, deepPockets).flatMap(({ goods }) => goods)]) {
    if (itemKind !== 'empty' && quantity > 0) counts.set(itemKind, (counts.get(itemKind) ?? 0) + quantity);
  }
  return counts;
}
