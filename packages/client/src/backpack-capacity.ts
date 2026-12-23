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

/** The stacks a bow may shoot from: the loose ones within reach and what lies in the quivers worn or within reach, as in
 * the world (`quiverAmmunition`). */
export function ammunitionInReach<T extends PlayerContainerCellRef & { readonly itemKind: string; readonly quantity: number; readonly contents?: bigint | undefined }>(
  registry: ContentRegistry, rows: Iterable<T>, filled: { get(contents: bigint): readonly { readonly itemKind: string; readonly quantity: number }[] | undefined } | undefined,
  debugBackpackSlots = 0, deepPockets = 0,
): readonly { readonly itemKind: string; readonly quantity: number }[] {
  const all = [...rows], loose = reachableCarriedRows(registry, all, debugBackpackSlots, deepPockets);
  return [...loose, ...[...all.filter(row => row.container === 'equipment'), ...loose].flatMap(row => (
    row.contents === undefined || runtimeItemContainerSize(registry, row.itemKind) !== 'small' ? [] : filled?.get(row.contents) ?? []))];
}
