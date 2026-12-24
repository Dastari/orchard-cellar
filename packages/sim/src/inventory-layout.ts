import { BASE_BACKPACK_CAPACITY, BOOTSTRAP_ITEM_CONTAINER_CONTENT, type ItemContainerContentResolver, type SlotRestriction } from './item-containers.js';
import { MAX_CONTAINER_CAPACITY } from './content/parse-contract.js';

/**
 * One shared carried-inventory layout contract. Hotbar capacity is derived
 * from the bindings, so adding a slot cannot leave client, authority, shops,
 * crafting, or global slot offsets on different numbers.
 */
export const HOTBAR_SLOT_BINDINGS = [
  { label: '1', codes: ['Digit1', 'Numpad1'] },
  { label: '2', codes: ['Digit2', 'Numpad2'] },
  { label: '3', codes: ['Digit3', 'Numpad3'] },
  { label: '4', codes: ['Digit4', 'Numpad4'] },
  { label: '5', codes: ['Digit5', 'Numpad5'] },
  { label: '6', codes: ['Digit6', 'Numpad6'] },
  { label: '7', codes: ['Digit7', 'Numpad7'] },
  { label: '8', codes: ['Digit8', 'Numpad8'] },
  { label: '9', codes: ['Digit9', 'Numpad9'] },
  { label: '0', codes: ['Digit0', 'Numpad0'] },
] as const;

export const HOTBAR_SLOT_COUNT = HOTBAR_SLOT_BINDINGS.length;
/** The backpack's share of the frozen legacy global slot numbering (the `inventory_slot` table the step-4 migration
 * read, and the offsets below). It is not a capacity: a player's backpack is as large as the equipped bag makes it
 * (`accessibleBackpackCapacity`). */
export const BACKPACK_SLOT_COUNT = 20;
export const EQUIPMENT_SLOT_COUNT = 11;
/** The equipment cells the frozen legacy global numbering knew. Equipment may grow; that numbering never does. */
const LEGACY_EQUIPMENT_SLOT_COUNT = 10;
export const CRAFTING_SLOT_COUNT = 9;

export const HOTBAR_SLOT_OFFSET = 0;
export const BACKPACK_SLOT_OFFSET = HOTBAR_SLOT_OFFSET + HOTBAR_SLOT_COUNT;
export const EQUIPMENT_SLOT_OFFSET = BACKPACK_SLOT_OFFSET + BACKPACK_SLOT_COUNT;
export const CRAFTING_SLOT_OFFSET = EQUIPMENT_SLOT_OFFSET + LEGACY_EQUIPMENT_SLOT_COUNT;
export const INVENTORY_SLOT_COUNT = CRAFTING_SLOT_OFFSET + CRAFTING_SLOT_COUNT;

/** Stable paper-doll indices. Body and Cloak are appended; Pack and Watch retain identity. A cell is stored by container
 * and index, so an appended slot moves nothing. Cloak came after the legacy global numbering and has no number in it.
 * Tags resolve against the active content registry in both UI and authority. */
export const EQUIPMENT_SLOTS = [
  { index: 0, id: 'neck', label: 'Neck', iconAnimation: 'neck', requiredTags: ['gear.neck'] },
  { index: 1, id: 'head', label: 'Head', iconAnimation: 'head', requiredTags: ['gear.head'] },
  { index: 2, id: 'watch', label: 'Watch', iconAnimation: 'ring', requiredTags: ['gear.ring','utility.time'] },
  { index: 3, id: 'main_hand', label: 'Main Hand', iconAnimation: 'main_hand', requiredTags: ['gear.hand','item.weapon'] },
  { index: 4, id: 'backpack', label: 'Pack', iconAnimation: 'body', requiredTags: ['gear.back','container.backpack'] },
  { index: 5, id: 'off_hand', label: 'Off Hand', iconAnimation: 'off_hand', requiredTags: ['gear.off_hand'] },
  { index: 6, id: 'hands', label: 'Hands', iconAnimation: 'hands', requiredTags: ['gear.hands'] },
  { index: 7, id: 'legs', label: 'Legs', iconAnimation: 'legs', requiredTags: ['gear.legs'] },
  { index: 8, id: 'feet', label: 'Feet', iconAnimation: 'feet', requiredTags: ['gear.feet'] },
  { index: 9, id: 'body', label: 'Body', iconAnimation: 'body', requiredTags: ['gear.body'] },
  { index: 10, id: 'cloak', label: 'Cloak', iconAnimation: 'cloak', requiredTags: ['gear.cloak'] },
] as const;
export const ACTIVE_EQUIPMENT_SLOTS = EQUIPMENT_SLOTS;
export type ActiveEquipmentSlotId = (typeof ACTIVE_EQUIPMENT_SLOTS)[number]['id'];
export const ACTIVE_EQUIPMENT_SLOT_INDEXES: readonly number[] = EQUIPMENT_SLOTS.map(slot => slot.index);
export const EQUIPMENT_SLOT_RESTRICTIONS: Readonly<Record<number,SlotRestriction>> = Object.fromEntries(
  EQUIPMENT_SLOTS.map(slot => [slot.index,{ requiredTags: [...slot.requiredTags] }]),
);
export function activeEquipmentSlotAt(index: number) {
  return EQUIPMENT_SLOTS.find(slot => slot.index === index) ?? null;
}
export function activeEquipmentSlotAccepts(
  index: number, itemKind: string, content: ItemContainerContentResolver = BOOTSTRAP_ITEM_CONTAINER_CONTENT,
): boolean {
  const slot = activeEquipmentSlotAt(index);
  return slot !== null && content.maxStackFor(itemKind) !== null && slot.requiredTags.every(tag => content.hasTag(itemKind,tag));
}

export function equippedInventorySlot(slotIndex: number): number {
  return EQUIPMENT_SLOT_OFFSET + slotIndex;
}

export type PlayerInventoryContainerId = 'hotbar' | 'backpack' | 'equipment' | 'crafting';

export function inventoryContainerSlotOffset(containerId: PlayerInventoryContainerId): number {
  if (containerId === 'hotbar') return HOTBAR_SLOT_OFFSET;
  if (containerId === 'backpack') return BACKPACK_SLOT_OFFSET;
  return containerId === 'equipment' ? EQUIPMENT_SLOT_OFFSET : CRAFTING_SLOT_OFFSET;
}

/** The cells of a fixed container. The backpack's 20 is the legacy global numbering only; its capacity is
 * `accessibleBackpackCapacity`. */
export function inventoryContainerSlotCount(containerId: PlayerInventoryContainerId): number {
  if (containerId === 'hotbar') return HOTBAR_SLOT_COUNT;
  if (containerId === 'backpack') return BACKPACK_SLOT_COUNT;
  return containerId === 'equipment' ? EQUIPMENT_SLOT_COUNT : CRAFTING_SLOT_COUNT;
}

/** The backpack cells a player may use (BUG-054, Uncapped Storage step 5): the equipped bag's authored capacity, never
 * below the base 8; a developer's debug slots can open more. Nothing clamps it but the shared container ceiling
 * (`MAX_CONTAINER_CAPACITY`, 65,535), which content can't exceed anyway. The world's menu containers and the client's
 * inventory both use this one rule, so the client never shows a usable cell as unavailable. */
export function accessibleBackpackCapacity(equippedCapacity: number, debugBackpackSlots = 0): number {
  const normal = Math.max(BASE_BACKPACK_CAPACITY, Math.min(MAX_CONTAINER_CAPACITY, equippedCapacity));
  return Math.max(normal, Math.min(MAX_CONTAINER_CAPACITY, debugBackpackSlots));
}

/** The carried cells a player draws from outside a menu (BUG-068): the hotbar and the backpack cells the accessible
 * capacity opens. Never equipment, the crafting grid, the stash, or cells stranded past a smaller bag. Container
 * addressed (Uncapped Storage step 5): `backpackCapacity` is the player's accessible backpack capacity as the caller
 * already resolved it (`accessibleBackpackCapacity`, equipped bag and debug slots); this rule adds no ceiling of its own,
 * so a backpack of any size is read the same way. Bow ammunition and expedition readiness both use this. */
export function isAccessibleCarriedCell(
  cell: { readonly container: string; readonly index: number }, backpackCapacity: number,
): boolean {
  if (!Number.isInteger(cell.index) || cell.index < 0) return false;
  if (cell.container === 'hotbar') return cell.index < HOTBAR_SLOT_COUNT;
  return cell.container === 'backpack' && cell.index < backpackCapacity;
}

export function hotbarSlotForInputCode(code: string): number | null {
  const slot = HOTBAR_SLOT_BINDINGS.findIndex((binding) => (
    (binding.codes as readonly string[]).includes(code)
  ));
  return slot < 0 ? null : slot;
}

export function hotbarSlotLabel(slot: number): string | null {
  return HOTBAR_SLOT_BINDINGS[slot]?.label ?? null;
}

export function isHotbarSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < HOTBAR_SLOT_COUNT;
}

/** The spell bars a character can turn to beside the hotbar, which is bar 0. They hold spells only. */
export const SPELL_BAR_COUNT = 3;
/** Where the places of a spell bar start in the numbers the world stores: bar 1 at 32, bar 2 at 64, bar 3 at 96. Saved
 * rows hold these numbers, so this never changes, also when a bar gets more places. */
export const SPELL_BAR_STRIDE = 32;

/** The stored number of a place on a bar. On bar 0 it is the hotbar index itself. */
export function barSlot(bar: number, index: number): number {
  return bar * SPELL_BAR_STRIDE + index;
}
/** Whether a stored number is a place on one of the spell bars, not on the hotbar. */
export function isSpellBarSlot(slot: number): boolean {
  return Number.isInteger(slot) && slot >= SPELL_BAR_STRIDE && slot < SPELL_BAR_STRIDE * (SPELL_BAR_COUNT + 1)
    && slot % SPELL_BAR_STRIDE < HOTBAR_SLOT_COUNT;
}
/** The bar a stored number is on, or null when it is on none. */
export function barOfSlot(slot: number): number | null {
  if (isHotbarSlot(slot)) return 0;
  return isSpellBarSlot(slot) ? Math.floor(slot / SPELL_BAR_STRIDE) : null;
}
