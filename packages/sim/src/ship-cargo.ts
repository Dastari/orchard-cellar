import type { ContainerSnapshot } from './item-containers.js';
import { SHIP_DATA } from './sailing.js';
import { buildDenseContainer, sameContainerCellStack, type StoredStackCodec } from './sparse-containers.js';

/** Ordinary inventory, independent of any future sealed freight bays. */
export function shipCargoCapacity(kind: string): number {
  return SHIP_DATA[kind]?.hold ?? 8;
}

/** The vehicle NPC number is reusable after sinking. Address the permanent hold instead. */
export function cargoAddress(id: bigint): string {
  return `cargo:${id}`;
}

export interface CargoCell {
  index: number;
  itemKind: string;
  quantity: number;
  durability: number;
  lit: boolean;
  /** Names what lies in a filled container. */
  contents?: bigint | undefined;
  /** The stars on farm goods. */
  label?: string | undefined;
}

/** Numbers of cart holds in `ship_hold.boatId`, far above every ship. */
export const CART_HOLD_BASE = 1n << 48n;
export const cartHoldNumber = (cartId: bigint): bigint => CART_HOLD_BASE + cartId;
export const isCartHold = (hold: Pick<ShipCargo, 'boatId'>): boolean => hold.boatId >= CART_HOLD_BASE;

export interface ShipCargo {
  readonly id: bigint;
  readonly boatId: bigint;
  readonly capacity: number;
  /** Everything in it. The world reads them from the shared goods table (`openHold`). */
  readonly cells: readonly CargoCell[];
}

export function cargoContainer(hold: ShipCargo, codec: StoredStackCodec): ContainerSnapshot {
  const { container, spill } = buildDenseContainer({
    id: cargoAddress(hold.id), capacity: hold.capacity, cells: hold.cells, codec, size: 'vehicle',
  });
  if (spill.length) throw new Error('cargo_invalid_capacity');
  return container;
}

/** Convert a successful menu transaction back to occupied cells only. No write for an unchanged hold. */
export function cargoChanges(hold: ShipCargo, after: ContainerSnapshot, codec: StoredStackCodec): CargoCell[] | null {
  if (after.id !== cargoAddress(hold.id) || after.capacity !== hold.capacity || after.slots.length !== hold.capacity) {
    throw new Error('cargo_invalid_hold');
  }
  const cells: CargoCell[] = [];
  after.slots.forEach((stack, index) => {
    if (!stack) return;
    // The current world cell format has no room for a gear record.
    if (stack.gear !== undefined) throw new Error('item_not_tradeable');
    cells.push({ index, ...codec.write(stack) });
  });
  return cells.length === hold.cells.length && cells.every((cell, i) =>
    cell.index === hold.cells[i]!.index && sameContainerCellStack(cell, hold.cells[i]!)) ? null : cells;
}
