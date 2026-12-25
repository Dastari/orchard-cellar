import { bootstrapDefinitionsOfKind } from './content/bootstrap-pack-loader.js';
import { BOOTSTRAP_COMPILED_CONTENT } from './content/bootstrap-projection.js';
import type { Modifier } from './modifiers.js';
import { CURSOR_SIZE, goodsRuleAccepts, mayGoInto, type ContainerSize, type GoodsRule } from './container-sizes.js';
import { compareGearInstanceIds, type ItemGear } from './item-gear.js';
import type { ContentRegistry } from './content/registry.js';
import {
  RECIPES,
  recipeGridStacks,
  recipeDefinition,
  recipeMatches,
  shapedRecipeIndexes,
  type RecipeDefinition,
  type RecipeId,
} from './recipes.js';
import { specializationRankTotal } from './skill-trees.js';

/** Shared chest geometry. Keeping capacity derived from its authored grid
 * prevents the client layout and server authority from drifting apart. */
export const CHEST_STORAGE_COLUMNS = 4;
export const CHEST_STORAGE_ROWS = 4;
export const CHEST_STORAGE_CAPACITY = CHEST_STORAGE_COLUMNS * CHEST_STORAGE_ROWS;
/** Inventory slots available without the backpack equipment upgrade. */
export const BASE_BACKPACK_CAPACITY = 8;

/** Explicitly marks a quest-owned artifact. These items are protected from
 * player-to-player transfer, merchant sale, and world dropping. Objective
 * materials such as wood deliberately do not receive this tag. */
export const UNIQUE_QUEST_ITEM_TAG = 'item.quest_unique';
/** Content-owned merchant prohibition used by deeds and future bound items. */
export const TRADE_UNSELLABLE_ITEM_TAG = 'trade.unsellable';

/** A placeable's interaction UI is a data capability, not a hard-coded item
 * kind. Adding one of these tags to any registered placeable gives it the
 * corresponding processor/container contract on both client and authority. */
export const PLACEABLE_INTERFACE_TAGS = {
  cooking: 'interface.cooking',
  furnace: 'interface.furnace',
  barrel: 'interface.barrel',
  press: 'interface.press',
  fermentation: 'interface.fermentation',
} as const;
export type PlaceableInterface = keyof typeof PLACEABLE_INTERFACE_TAGS;

/** Stable presentation tier for an item kind. This is deliberately distinct
 * from a future per-crafted-instance quality roll: no row schema is needed to
 * render the authored inventory-slot treatment for each registered kind. */
export type ItemQuality = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type ToolSpecialization = 'farming' | 'mining' | 'fishing' | 'woodcutting';

export interface ItemDefinition {
  readonly displayName: string;
  readonly iconKey: string;
  readonly iconAnimation?: string;
  readonly quality: ItemQuality;
  readonly maxStack: number;
  readonly tags: readonly string[];
  /** Equipped-item contributions enter the same two-pass stat pipeline as
   * effects and skills. Empty today is valid; adding data needs no reducer. */
  readonly modifiers?: readonly Modifier[];
}

export const ITEM_DEFINITIONS: Readonly<Record<string, ItemDefinition>> =
  BOOTSTRAP_COMPILED_CONTENT.itemDefinitions;

export function toolSpecialization(itemKind: string): ToolSpecialization | null {
  return bootstrapDefinitionsOfKind('item').find(({ id }) => id === `item:${itemKind}`)?.tool?.specialization ?? null;
}

export const TOOL_QUALITY_REQUIRED_SPECIALIZATION_RANKS: Readonly<Record<ItemQuality, number>> = {
  common: 0,
  uncommon: 3,
  rare: 6,
  epic: 10,
  legendary: 15,
};

export function toolQualityRequiredRanks(itemKind: string): number {
  const definition = itemDefinition(itemKind);
  return definition === null || toolSpecialization(itemKind) === null
    ? 0
    : TOOL_QUALITY_REQUIRED_SPECIALIZATION_RANKS[definition.quality];
}

export function canUseToolWithSkillRanks(
  itemKind: string,
  ranks: Readonly<Record<string, number>>,
): boolean {
  const specialization = toolSpecialization(itemKind);
  return specialization === null
    || specializationRankTotal(ranks, specialization) >= toolQualityRequiredRanks(itemKind);
}

export type KnownItemKind = keyof typeof ITEM_DEFINITIONS;

export interface ItemStack {
  readonly itemKind: string;
  readonly quantity: number;
  /** Present only for non-stackable durable tools. Storage authorities must
   * preserve it when moving/swapping the stack. */
  readonly durability?: number;
  /** Item power state. Storage is deliberately definition-agnostic and must
   * preserve this metadata through moves, drops, and container swaps. */
  readonly lit?: boolean;
  /** Per-copy gear record (Gear-D2). A gear stack is exactly one copy: it
   * never merges, splits or sorts together with any other stack, and every
   * move or `{ ...stack }` copy must carry it. */
  readonly gear?: ItemGear;
  /** Names what is stored inside this container. Missing on everything that is empty or no container. Like a gear
   * copy it is one of its kind: it never merges, splits or is used up, and every copy of the stack must carry it. */
  readonly contents?: bigint;
  /** What stands on farm goods: their stars, and later who made them (`stars.ts`). Stacks only join with the same one. */
  readonly label?: string;
}

/** A copy with a record of its own: it only ever moves whole. */
export function isSingleCopy(stack: Pick<ItemStack, 'gear' | 'contents'>): boolean {
  return stack.gear !== undefined || stack.contents !== undefined;
}

export function isUniqueQuestItemKind(itemKind: string): boolean {
  return itemDefinition(itemKind)?.tags.includes(UNIQUE_QUEST_ITEM_TAG) === true;
}

export function stackMetadataMatches(left: ItemStack, right: ItemStack): boolean {
  // Each single copy is unique, even against a clone of itself: merging would
  // destroy one copy's record or duplicate its id.
  if (isSingleCopy(left) || isSingleCopy(right)) return false;
  // Omitted power state has the same true default used by durable storage.
  // Fresh authored outputs and grants must merge with their persisted form;
  // explicitly switched-off items and different durability remain distinct.
  return left.label === right.label && left.durability === right.durability && (left.lit ?? true) === (right.lit ?? true);
}

export function itemStacksCompatible(left: ItemStack, right: ItemStack): boolean {
  return left.itemKind === right.itemKind && stackMetadataMatches(left, right);
}

export interface SlotRestriction {
  /** Allow list by item kind: when present, only these kinds may be inserted. */
  readonly acceptedKinds?: readonly string[];
  /** Item types: every tag must be present on the inserted item. */
  readonly requiredTags?: readonly string[];
  /** Deny list by item kind. A denial always wins over the allow list. */
  readonly rejectedKinds?: readonly string[];
  /** Deny list by item type: an item carrying any of these tags is refused. */
  readonly rejectedTags?: readonly string[];
  /** Output/result cells may be extracted from but never used as a move target. */
  readonly readOnly?: boolean;
}

/** The content-owned item policy used by storage and mutation authorities. */
export interface ItemPolicyResolver {
  readonly maxStackFor: (itemKind: string) => number | null;
  readonly hasTag: (itemKind: string, tag: string) => boolean;
  readonly displayNameFor?: (itemKind: string) => string | null;
  /** The authored size of a container item. Without it nothing filled may be stored. */
  readonly containerSizeFor?: (itemKind: string) => ContainerSize | null;
}

/** Compatibility name retained for container APIs while callers migrate to
 * the broader item-policy terminology. */
export type ItemContainerContentResolver = ItemPolicyResolver;

/** Explicit compatibility resolver for previews and bootstrap-parity tests.
 * Authoritative runtimes must instead derive one from their active registry. */
export const BOOTSTRAP_ITEM_CONTAINER_CONTENT: ItemContainerContentResolver = Object.freeze({
  maxStackFor,
  hasTag: itemHasTag,
  displayNameFor: (itemKind: string) => itemDefinition(itemKind)?.displayName ?? null,
  containerSizeFor: (itemKind: string) => (
    bootstrapDefinitionsOfKind('item').find(({ id }) => id === `item:${itemKind}`)?.containerSize ?? null
  ),
});

/** Safe default for authority boundaries whose caller has not supplied the
 * active content snapshot. It never treats compiled/bootstrap content as live. */
export const FAIL_CLOSED_ITEM_POLICY: ItemPolicyResolver = Object.freeze({
  maxStackFor: () => null,
  hasTag: () => false,
  displayNameFor: () => null,
});

/** Binds inventory rules to one verified content snapshot. Missing definitions
 * and retired definitions intentionally resolve to null/false so stale or
 * unknown mutation inputs fail closed. */
export function itemPolicyResolver(
  registry: Pick<ContentRegistry, 'items'>,
): ItemPolicyResolver {
  const activeDefinition = (itemKind: string) => {
    const definition = registry.items.get(`item:${itemKind}`);
    return definition?.retired === true ? undefined : definition;
  };
  return Object.freeze({
    maxStackFor: (itemKind: string) => activeDefinition(itemKind)?.maxStack ?? null,
    hasTag: (itemKind: string, tag: string) => activeDefinition(itemKind)?.tags.includes(tag) === true,
    displayNameFor: (itemKind: string) => activeDefinition(itemKind)?.displayName ?? null,
    containerSizeFor: (itemKind: string) => activeDefinition(itemKind)?.containerSize ?? null,
  });
}

export function itemContainerContentResolver(
  registry: Pick<ContentRegistry, 'items'>,
): ItemContainerContentResolver {
  return itemPolicyResolver(registry);
}

export interface ContainerSnapshot {
  readonly id: string;
  readonly capacity: number;
  /** Sparse rows from storage are represented as null slots at this boundary. */
  readonly slots: readonly (ItemStack | null)[];
  readonly restrictions?: Readonly<Record<number, SlotRestriction>>;
  /** How big a container this is (`mayGoInto`). A container without a size takes nothing filled. */
  readonly size?: ContainerSize;
  /** The goods this container takes, in every slot or part by part. Missing: all of them. */
  readonly goods?: GoodsRule;
  /** Set while this container itself lies in another one: the size of that place, or null if it has none. Then it may
   * only be filled where it could also have been put with things in it. */
  readonly lyingIn?: ContainerSize | null;
}

export interface MoveItemRequest {
  readonly fromContainer: string;
  readonly fromIndex: number;
  readonly toContainer: string;
  readonly toIndex: number;
  readonly quantity: number;
}

export interface QuickMoveItemRequest {
  readonly fromContainer: string;
  readonly fromIndex: number;
  readonly toContainers: readonly string[];
}

export interface QuickMoveAllMatchingRequest {
  readonly itemKind: string;
  readonly fromContainers: readonly string[];
  readonly toContainers: readonly string[];
}

export interface DistributeItemRequest {
  readonly fromContainer: string;
  readonly fromIndex: number;
  readonly targets: readonly DragDistributionTarget[];
  readonly quantity?: number;
}

export interface DragDistributionTarget {
  readonly container: string;
  readonly index: number;
}

export type CursorClickButton = 'left' | 'right';
export type QuickCraftMode = 'even' | 'one_each';

export interface CursorSlotRequest {
  readonly container: string;
  readonly index: number;
  readonly button: CursorClickButton;
}

export interface CursorQuickCraftRequest {
  readonly targets: readonly DragDistributionTarget[];
  readonly mode: QuickCraftMode;
}

export interface CursorInteractionSuccess {
  readonly ok: true;
  readonly outcome: 'pickup' | 'place' | 'merge' | 'swap' | 'quick_craft' | 'pickup_all';
  readonly movedQuantity: number;
  readonly cursor: ItemStack | null;
  readonly containers: Readonly<Record<string, ContainerSnapshot>>;
}

export type CursorInteractionResult = ItemRuleFailure | CursorInteractionSuccess;

export type ItemRuleErrorCode =
  | 'container_not_found'
  | 'index_out_of_capacity'
  | 'invalid_quantity'
  | 'source_empty'
  | 'source_quantity_changed'
  | 'unknown_item_kind'
  | 'slot_rejects_item'
  | 'target_stack_full'
  | 'partial_swap_forbidden'
  | 'same_slot'
  | 'recipe_not_found'
  | 'recipe_inputs_missing'
  | 'recipe_output_blocked'
  | 'container_full';

export interface ItemRuleFailure {
  readonly ok: false;
  readonly code: ItemRuleErrorCode;
}

export interface MoveItemSuccess {
  readonly ok: true;
  readonly outcome: 'move' | 'split' | 'merge' | 'swap' | 'quick_move' | 'distribute';
  readonly movedQuantity: number;
  readonly containers: Readonly<Record<string, ContainerSnapshot>>;
}

export type MoveItemResult = ItemRuleFailure | MoveItemSuccess;

export interface InsertItemSuccess {
  readonly ok: true;
  readonly insertedQuantity: number;
  readonly container: ContainerSnapshot;
}

export interface InsertItemPartialSuccess extends InsertItemSuccess {
  readonly remainderQuantity: number;
}

export type InsertItemResult = ItemRuleFailure | InsertItemSuccess;
export type InsertItemPartialResult = ItemRuleFailure | InsertItemPartialSuccess;

export interface SortContainerSuccess {
  readonly ok: true;
  readonly outcome: 'sort';
  readonly container: ContainerSnapshot;
}

export type SortContainerResult = ItemRuleFailure | SortContainerSuccess;

export interface CraftRequest {
  readonly recipeId: string;
  readonly gridContainer: string;
  /** A reserved result slot is never consumed as an input. */
  readonly resultIndex: number;
}

export interface CraftSuccess {
  readonly ok: true;
  readonly crafted: ItemStack;
  readonly containers: Readonly<Record<string, ContainerSnapshot>>;
}

export type CraftResult = ItemRuleFailure | CraftSuccess;

export interface ConsumeRecipeSuccess {
  readonly ok: true;
  readonly crafted: ItemStack;
  readonly container: ContainerSnapshot;
}

export type ConsumeRecipeResult = ItemRuleFailure | ConsumeRecipeSuccess;

export function itemDefinition(itemKind: string): ItemDefinition | null {
  return Object.prototype.hasOwnProperty.call(ITEM_DEFINITIONS, itemKind)
    ? ITEM_DEFINITIONS[itemKind as KnownItemKind] ?? null
    : null;
}

export function itemHasTag(itemKind: string, tag: string): boolean {
  return itemDefinition(itemKind)?.tags.includes(tag) === true;
}

export function placeableInterface(itemKind: string): PlaceableInterface | null {
  for (const [capability, tag] of Object.entries(PLACEABLE_INTERFACE_TAGS) as readonly [PlaceableInterface, string][]) {
    if (itemHasTag(itemKind, tag)) return capability;
  }
  return null;
}

export function placeableHasInterface(itemKind: string, capability: PlaceableInterface): boolean {
  return itemHasTag(itemKind, PLACEABLE_INTERFACE_TAGS[capability]);
}

export function itemModifiers(itemKind: string): readonly Modifier[] {
  return itemDefinition(itemKind)?.modifiers ?? [];
}

export function maxStackFor(itemKind: string): number | null {
  return itemDefinition(itemKind)?.maxStack ?? null;
}

/** A take-only cell (`SlotRestriction.readOnly`): station outputs and results.
 * The player may still extract from it (drag, click pickup, shift-click), and
 * nothing may ever be placed in it. It is not an ingredient store, so automatic
 * sourcing such as the recipe-book fill never draws from it (BUG-045). */
export function slotIsTakeOnly(container: ContainerSnapshot, index: number): boolean {
  return container.restrictions?.[index]?.readOnly === true;
}

function takesGoods(container: Pick<ContainerSnapshot, 'goods'>, itemKind: string, content: ItemContainerContentResolver, index?: number): boolean {
  return container.goods === undefined || goodsRuleAccepts(container.goods, tag => content.hasTag(itemKind, tag), index);
}

export function slotAcceptsItem(
  container: ContainerSnapshot, index: number, itemKind: string,
  content: ItemContainerContentResolver = BOOTSTRAP_ITEM_CONTAINER_CONTENT,
): boolean {
  if (content.maxStackFor(itemKind) === null
    || !Number.isSafeInteger(index) || index < 0 || index >= container.capacity) return false;
  const restriction = container.restrictions?.[index];
  if (slotIsTakeOnly(container, index)) return false;
  if (!takesGoods(container, itemKind, content, index)) return false;
  if (!restriction) return true;
  // Deny lists are checked first and always win: an item on both lists, or
  // carrying a rejected tag and every required one, is refused.
  if (restriction.rejectedKinds?.includes(itemKind) === true) return false;
  if ((restriction.rejectedTags ?? []).some((tag) => content.hasTag(itemKind, tag))) return false;
  if (restriction.acceptedKinds && !restriction.acceptedKinds.includes(itemKind)) return false;
  return (restriction.requiredTags ?? []).every((tag) => content.hasTag(itemKind, tag));
}

/** Whether the size and the goods of the container let this stack in at all, whatever the slot. */
export function containerAcceptsStack(
  container: Pick<ContainerSnapshot, 'size' | 'lyingIn' | 'goods'>, stack: ItemStack, content: ItemContainerContentResolver,
): boolean {
  const size = container.size ?? null;
  if (!takesGoods(container, stack.itemKind, content)) return false;
  // A chest that lies in a chest stays empty: filling it there would be the same as putting it in filled.
  if (container.lyingIn !== undefined && !mayGoInto({ size, filled: true }, container.lyingIn)) return false;
  return stack.contents === undefined
    || mayGoInto({ size: content.containerSizeFor?.(stack.itemKind) ?? null, filled: true }, size);
}

/** The check for every way into a slot: the slot's own rules and the storage rule. `stays` is for a stack that is in
 * the container already and only changes its place there. */
export function slotAcceptsStack(
  container: ContainerSnapshot, index: number, stack: ItemStack,
  content: ItemContainerContentResolver = BOOTSTRAP_ITEM_CONTAINER_CONTENT, stays = false,
): boolean {
  return slotAcceptsItem(container, index, stack.itemKind, content)
    && (stays || containerAcceptsStack(container, stack, content));
}

/**
 * Inserts a complete pickup atomically, filling partial stacks before empty
 * slots. If the entire quantity cannot fit, the original container is left
 * untouched and the pickup must remain in the world.
 */
export function insertItemStack(container: ContainerSnapshot, item: ItemStack): InsertItemResult {
  const maxStack = maxStackFor(item.itemKind);
  if (maxStack === null) return failure('unknown_item_kind');
  if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0
    || (isSingleCopy(item) && item.quantity !== 1)) return failure('invalid_quantity');
  const normalized = normalizeContainer(container);
  let available = 0;
  for (let index = 0; index < normalized.capacity; index += 1) {
    if (!slotAcceptsStack(normalized, index, item)) continue;
    const stack = normalized.slots[index];
    if (stack == null) available += maxStack;
    else if (stack.itemKind === item.itemKind && validStack(stack) && stackMetadataMatches(stack, item)) {
      available += maxStack - stack.quantity;
    }
  }
  if (available < item.quantity) return failure('container_full');

  const slots = [...normalized.slots];
  let remaining = item.quantity;
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    const stack = slots[index];
    if (stack?.itemKind !== item.itemKind || !stackMetadataMatches(stack, item)
      || !slotAcceptsStack(normalized, index, item)) continue;
    const inserted = Math.min(remaining, maxStack - stack.quantity);
    if (inserted <= 0) continue;
    slots[index] = { ...stack, quantity: stack.quantity + inserted };
    remaining -= inserted;
  }
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    if (slots[index] !== null || !slotAcceptsStack(normalized, index, item)) continue;
    const inserted = Math.min(remaining, maxStack);
    slots[index] = { ...item, quantity: inserted };
    remaining -= inserted;
  }
  return { ok: true, insertedQuantity: item.quantity, container: withSlots(normalized, slots) };
}

/** Inserts as much as possible without ever discarding the remainder. This is
 * used by durable overflow recovery, where a partially-drained safety stack
 * must stay recorded until more player inventory space becomes available. */
export function insertItemStackPartial(
  container: ContainerSnapshot,
  item: ItemStack,
  content: ItemContainerContentResolver = BOOTSTRAP_ITEM_CONTAINER_CONTENT,
): InsertItemPartialResult {
  const maxStack = content.maxStackFor(item.itemKind);
  if (maxStack === null) return failure('unknown_item_kind');
  if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0
    || (isSingleCopy(item) && item.quantity !== 1)) return failure('invalid_quantity');
  const normalized = normalizeContainer(container);
  const slots = [...normalized.slots];
  let remaining = item.quantity;
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    const stack = slots[index];
    if (stack?.itemKind !== item.itemKind || !stackMetadataMatches(stack, item)
      || !slotAcceptsStack(normalized, index, item, content)) continue;
    const inserted = Math.min(remaining, maxStack - stack.quantity);
    if (inserted <= 0) continue;
    slots[index] = { ...stack, quantity: stack.quantity + inserted };
    remaining -= inserted;
  }
  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    if (slots[index] !== null || !slotAcceptsStack(normalized, index, item, content)) continue;
    const inserted = Math.min(remaining, maxStack);
    slots[index] = { ...item, quantity: inserted };
    remaining -= inserted;
  }
  const insertedQuantity = item.quantity - remaining;
  if (insertedQuantity === 0) return failure('container_full');
  return {
    ok: true,
    insertedQuantity,
    remainderQuantity: remaining,
    container: withSlots(normalized, slots),
  };
}

function validStack(
  stack: ItemStack | null,
  content: ItemContainerContentResolver = BOOTSTRAP_ITEM_CONTAINER_CONTENT,
): stack is ItemStack {
  if (!stack) return false;
  const maxStack = content.maxStackFor(stack.itemKind);
  return maxStack !== null && Number.isSafeInteger(stack.quantity) && stack.quantity > 0 && stack.quantity <= maxStack
    && (!isSingleCopy(stack) || stack.quantity === 1);
}

function normalizeContainer(container: ContainerSnapshot): ContainerSnapshot {
  return {
    ...container,
    slots: Array.from({ length: container.capacity }, (_, index) => container.slots[index] ?? null),
  };
}

function cloneContainers(containers: Readonly<Record<string, ContainerSnapshot>>): Record<string, ContainerSnapshot> {
  return Object.fromEntries(Object.entries(containers).map(([id, container]) => [id, normalizeContainer(container)]));
}

function failure(code: ItemRuleErrorCode): ItemRuleFailure {
  return { ok: false, code };
}

function withSlots(container: ContainerSnapshot, slots: readonly (ItemStack | null)[]): ContainerSnapshot {
  return { ...container, slots };
}

/** Compacts compatible stacks and orders them deterministically. This is the
 * shared rule behind every storage-pane sort button; callers persist the
 * returned snapshot as one authoritative transaction. Item metadata is part
 * of stack identity, so tools and differently powered lanterns never merge. */
export function sortAndStackContainer(
  container: ContainerSnapshot,
  content: ItemContainerContentResolver,
): SortContainerResult {
  const normalized = normalizeContainer(container);
  const groups: { exemplar: ItemStack; quantity: number }[] = [];
  for (const stack of normalized.slots) {
    if (stack === null) continue;
    if (!validStack(stack, content)) return failure('unknown_item_kind');
    const group = groups.find((candidate) => itemStacksCompatible(candidate.exemplar, stack));
    if (group === undefined) groups.push({ exemplar: { ...stack }, quantity: stack.quantity });
    else group.quantity += stack.quantity;
  }
  groups.sort((left, right) => {
    const leftName = content.displayNameFor?.(left.exemplar.itemKind) ?? left.exemplar.itemKind;
    const rightName = content.displayNameFor?.(right.exemplar.itemKind) ?? right.exemplar.itemKind;
    if (leftName !== rightName) {
      return leftName < rightName ? -1 : 1;
    }
    if (left.exemplar.itemKind !== right.exemplar.itemKind) {
      return left.exemplar.itemKind < right.exemplar.itemKind ? -1 : 1;
    }
    const leftDurability = left.exemplar.durability ?? -1;
    const rightDurability = right.exemplar.durability ?? -1;
    if (leftDurability !== rightDurability) return rightDurability - leftDurability;
    const litOrder = Number(right.exemplar.lit ?? false) - Number(left.exemplar.lit ?? false);
    if (litOrder !== 0) return litOrder;
    // Plain stacks first, then gear copies by instance id, so sorting is stable
    // whatever order the copies arrived in.
    const leftGear = left.exemplar.gear, rightGear = right.exemplar.gear;
    if (leftGear !== undefined && rightGear !== undefined) return compareGearInstanceIds(leftGear.instanceId, rightGear.instanceId);
    if (leftGear !== rightGear) return Number(leftGear !== undefined) - Number(rightGear !== undefined);
    const leftContents = left.exemplar.contents ?? 0n, rightContents = right.exemplar.contents ?? 0n;
    if (leftContents !== rightContents) return leftContents < rightContents ? -1 : 1;
    // The finest first.
    const leftLabel = left.exemplar.label ?? '', rightLabel = right.exemplar.label ?? '';
    return leftLabel < rightLabel ? 1 : leftLabel > rightLabel ? -1 : 0;
  });

  const stacks: ItemStack[] = [];
  for (const group of groups) {
    const maximum = content.maxStackFor(group.exemplar.itemKind)!;
    let remaining = group.quantity;
    while (remaining > 0) {
      const quantity = Math.min(maximum, remaining);
      stacks.push({ ...group.exemplar, quantity });
      remaining -= quantity;
    }
  }

  const slots = Array.from({ length: normalized.capacity }, () => null as ItemStack | null);
  for (const stack of stacks) {
    const destination = slots.findIndex((candidate, index) => (
      candidate === null && slotAcceptsStack(normalized, index, stack, content, true)
    ));
    if (destination < 0) return failure('slot_rejects_item');
    slots[destination] = stack;
  }
  return { ok: true, outcome: 'sort', container: withSlots(normalized, slots) };
}

export function moveItemStacks(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  request: MoveItemRequest,
  content: ItemContainerContentResolver,
): MoveItemResult {
  const from = containers[request.fromContainer];
  const to = containers[request.toContainer];
  if (!from || !to) return failure('container_not_found');
  if (![request.fromIndex, request.toIndex].every(Number.isSafeInteger)
    || request.fromIndex < 0 || request.fromIndex >= from.capacity
    || request.toIndex < 0 || request.toIndex >= to.capacity) return failure('index_out_of_capacity');
  if (!Number.isSafeInteger(request.quantity) || request.quantity <= 0) return failure('invalid_quantity');
  if (request.fromContainer === request.toContainer && request.fromIndex === request.toIndex) return failure('same_slot');

  const source = from.slots[request.fromIndex] ?? null;
  if (!source) return failure('source_empty');
  if (!validStack(source, content)) return failure('unknown_item_kind');
  if (request.quantity > source.quantity) return failure('source_quantity_changed');
  const stays = request.fromContainer === request.toContainer;
  if (!slotAcceptsStack(to, request.toIndex, source, content, stays)) return failure('slot_rejects_item');
  const target = to.slots[request.toIndex] ?? null;
  if (target && !validStack(target, content)) return failure('unknown_item_kind');

  const next = cloneContainers(containers);
  const fromSlots = [...next[request.fromContainer]!.slots];
  const toSlots = stays ? fromSlots : [...next[request.toContainer]!.slots];
  const sourceRemainder = source.quantity - request.quantity;

  let outcome: MoveItemSuccess['outcome'];
  let movedQuantity = request.quantity;
  if (!target) {
    fromSlots[request.fromIndex] = sourceRemainder ? { ...source, quantity: sourceRemainder } : null;
    toSlots[request.toIndex] = { ...source, quantity: request.quantity };
    outcome = sourceRemainder ? 'split' : 'move';
  } else if (target.itemKind === source.itemKind && stackMetadataMatches(target, source)) {
    const maxStack = content.maxStackFor(source.itemKind)!;
    movedQuantity = Math.min(request.quantity, maxStack - target.quantity);
    if (movedQuantity <= 0) return failure('target_stack_full');
    fromSlots[request.fromIndex] = source.quantity === movedQuantity ? null : { ...source, quantity: source.quantity - movedQuantity };
    toSlots[request.toIndex] = { ...target, quantity: target.quantity + movedQuantity };
    outcome = 'merge';
  } else {
    if (request.quantity !== source.quantity) return failure('partial_swap_forbidden');
    if (!slotAcceptsStack(from, request.fromIndex, target, content, stays)) return failure('slot_rejects_item');
    fromSlots[request.fromIndex] = target;
    toSlots[request.toIndex] = source;
    outcome = 'swap';
  }

  next[request.fromContainer] = withSlots(next[request.fromContainer]!, fromSlots);
  next[request.toContainer] = withSlots(next[request.toContainer]!, toSlots);
  return { ok: true, outcome, movedQuantity, containers: next };
}

/** Atomically fills every available ingredient for a recipe from carried
 * storage. Missing ingredients deliberately leave empty cells for the client
 * ghost preview. Grid cells holding something the recipe doesn't want are first
 * returned to carried storage (owner decision, 2026-09-25); if any of them
 * doesn't fit, the whole operation fails with `container_full` and nothing
 * moves, so the shortcut never drops or overwrites player items. A stray that
 * cannot be moved at all fails with its own code (for example
 * `unknown_item_kind` for an oversize or malformed stack). Ingredients come
 * only from ordinary carried slots: take-only (`readOnly`) cells are skipped,
 * so an ingredient held only there stays put and its grid cell stays empty. */
export function fillCraftingRecipeFromInventory(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  recipeId: string,
  content: ItemContainerContentResolver,
  recipe: RecipeDefinition | null = recipeDefinition(recipeId),
): MoveItemResult {
  const crafting = containers.crafting;
  if (recipe === null) return failure('recipe_not_found');
  if (crafting === undefined) return failure('container_not_found');
  const desired = recipeGridStacks(recipe, crafting.capacity, kind => content.maxStackFor(kind));
  if (desired === null) return failure('recipe_not_found');

  let next: Readonly<Record<string, ContainerSnapshot>> = containers;
  const carried = (['hotbar', 'backpack'] as const).filter((id) => containers[id] !== undefined);
  for (let index = 0; index < crafting.capacity; index += 1) {
    const current = next.crafting?.slots[index] ?? null;
    const expected = desired[index] ?? null;
    if (current === null || (expected !== null && current.itemKind === expected.itemKind && current.quantity > 0)) continue;
    const returned = quickMoveItemStack(next, { fromContainer: 'crafting', fromIndex: index, toContainers: carried }, content);
    // An unmovable stray (oversize, zero quantity, unknown kind) keeps its own
    // code; `container_full` means only that the pack had too little room.
    if (!returned.ok) return failure(returned.code);
    if ((returned.containers.crafting?.slots[index] ?? null) !== null) return failure('container_full');
    next = returned.containers;
  }
  let movedQuantity = 0;
  for (let targetIndex = 0; targetIndex < desired.length; targetIndex += 1) {
    const target = desired[targetIndex];
    if (!target) continue;
    const itemKind = target.itemKind;
    let needed = target.quantity - (next.crafting?.slots[targetIndex]?.quantity ?? 0);
    while (needed > 0) {
      let source: { readonly container: 'hotbar' | 'backpack'; readonly index: number } | null = null;
      for (const container of ['hotbar', 'backpack'] as const) {
        const targetStack = next.crafting?.slots[targetIndex];
        const snapshot = next[container];
        // Take-only cells are extracted by the player, never raided as
        // ingredient sources by the fill (BUG-045).
        const index = snapshot?.slots.findIndex((stack, slotIndex) => (
          stack !== null && stack.itemKind === itemKind && stack.quantity > 0
          && !isSingleCopy(stack) && !slotIsTakeOnly(snapshot, slotIndex)
          && (!targetStack || itemStacksCompatible(targetStack, stack))
        )) ?? -1;
        if (index >= 0) {
          source = { container, index };
          break;
        }
      }
      if (source === null) break;
      const moved = moveItemStacks(next, {
        fromContainer: source.container,
        fromIndex: source.index,
        toContainer: 'crafting',
        toIndex: targetIndex,
        quantity: Math.min(needed, next[source.container]!.slots[source.index]!.quantity),
      }, content);
      if (!moved.ok) return moved;
      next = moved.containers;
      movedQuantity += moved.movedQuantity;
      needed -= moved.movedQuantity;
    }
  }
  return { ok: true, outcome: 'distribute', movedQuantity, containers: next };
}

/** Minecraft PICKUP authority. The cursor is a real stack, separate from every
 * container slot; mouse-up never implicitly returns it to its source. */
export function clickContainerSlot(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  cursor: ItemStack | null,
  request: CursorSlotRequest,
  content: ItemContainerContentResolver,
): CursorInteractionResult {
  const container = containers[request.container];
  if (!container) return failure('container_not_found');
  if (!Number.isSafeInteger(request.index) || request.index < 0 || request.index >= container.capacity) {
    return failure('index_out_of_capacity');
  }
  const normalized = normalizeContainer(container);
  const slot = normalized.slots[request.index] ?? null;
  if (slot !== null && !validStack(slot, content)) return failure('unknown_item_kind');
  if (cursor !== null && !validStack(cursor, content)) return failure('unknown_item_kind');
  if (cursor === null && slot === null) return failure('source_empty');
  // What comes out of the slot goes into the hand, except where it merges, and nothing filled ever does.
  if (slot !== null && !containerAcceptsStack({ size: CURSOR_SIZE }, slot, content)) return failure('slot_rejects_item');

  const next = cloneContainers(containers);
  const slots = [...next[request.container]!.slots];
  if (cursor === null) {
    const pickedUp = request.button === 'right' ? Math.ceil(slot!.quantity / 2) : slot!.quantity;
    const remainder = slot!.quantity - pickedUp;
    slots[request.index] = remainder === 0 ? null : { ...slot!, quantity: remainder };
    next[request.container] = withSlots(next[request.container]!, slots);
    return {
      ok: true, outcome: 'pickup', movedQuantity: pickedUp,
      cursor: { ...slot!, quantity: pickedUp }, containers: next,
    };
  }

  if (slot === null) {
    if (!slotAcceptsStack(normalized, request.index, cursor, content)) return failure('slot_rejects_item');
    const capacity = content.maxStackFor(cursor.itemKind)!;
    const placed = request.button === 'right' ? 1 : Math.min(cursor.quantity, capacity);
    slots[request.index] = { ...cursor, quantity: placed };
    next[request.container] = withSlots(next[request.container]!, slots);
    return {
      ok: true, outcome: 'place', movedQuantity: placed,
      cursor: cursor.quantity === placed ? null : { ...cursor, quantity: cursor.quantity - placed },
      containers: next,
    };
  }

  if (itemStacksCompatible(slot, cursor)) {
    if (!slotAcceptsStack(normalized, request.index, cursor, content)) return failure('slot_rejects_item');
    const free = content.maxStackFor(cursor.itemKind)! - slot.quantity;
    const moved = Math.min(cursor.quantity, request.button === 'right' ? Math.min(1, free) : free);
    if (moved <= 0) return failure('target_stack_full');
    slots[request.index] = { ...slot, quantity: slot.quantity + moved };
    next[request.container] = withSlots(next[request.container]!, slots);
    return {
      ok: true, outcome: 'merge', movedQuantity: moved,
      cursor: cursor.quantity === moved ? null : { ...cursor, quantity: cursor.quantity - moved },
      containers: next,
    };
  }

  // Both mouse buttons swap incompatible stacks in vanilla PICKUP handling.
  if (!slotAcceptsStack(normalized, request.index, cursor, content)) return failure('slot_rejects_item');
  slots[request.index] = cursor;
  next[request.container] = withSlots(next[request.container]!, slots);
  return { ok: true, outcome: 'swap', movedQuantity: cursor.quantity, cursor: slot, containers: next };
}

/** Minecraft QUICK_CRAFT. Targets are unique and only compatible cells take
 * part. Even mode assigns floor(starting cursor / eligible cells) to each;
 * unlike the old source-slot drag, its remainder stays on the cursor. */
export function quickCraftCursorStack(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  cursor: ItemStack | null,
  request: CursorQuickCraftRequest,
  content: ItemContainerContentResolver,
): CursorInteractionResult {
  if (cursor === null) return failure('source_empty');
  if (!validStack(cursor, content)) return failure('unknown_item_kind');
  const seen = new Set<string>();
  const targets = request.targets.flatMap((target) => {
    const key = `${target.container}:${target.index}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const container = containers[target.container];
    if (!container) return [];
    if (!Number.isSafeInteger(target.index) || target.index < 0 || target.index >= container.capacity) return [];
    if (!slotAcceptsStack(container, target.index, cursor, content)) return [];
    const stack = container.slots[target.index] ?? null;
    if (stack !== null && (!validStack(stack, content) || !itemStacksCompatible(stack, cursor))) return [];
    const available = content.maxStackFor(cursor.itemKind)! - (stack?.quantity ?? 0);
    return available > 0 ? [{ ...target, available }] : [];
  });
  if (targets.length === 0) return failure('container_full');
  const perTarget = request.mode === 'one_each' ? 1 : Math.floor(cursor.quantity / targets.length);
  if (perTarget <= 0) return failure('invalid_quantity');

  const next = cloneContainers(containers);
  let remaining = cursor.quantity;
  let movedQuantity = 0;
  for (const target of targets) {
    if (remaining === 0) break;
    const moved = Math.min(perTarget, target.available, remaining);
    if (moved <= 0) continue;
    const container = next[target.container]!;
    const slots = [...container.slots];
    const stack = slots[target.index];
    slots[target.index] = stack
      ? { ...stack, quantity: stack.quantity + moved }
      : { ...cursor, quantity: moved };
    next[target.container] = withSlots(container, slots);
    remaining -= moved;
    movedQuantity += moved;
  }
  if (movedQuantity === 0) return failure('container_full');
  return {
    ok: true, outcome: 'quick_craft', movedQuantity,
    cursor: remaining === 0 ? null : { ...cursor, quantity: remaining }, containers: next,
  };
}

/** Minecraft PICKUP_ALL traversal, including item metadata in stack identity. */
export function pickupAllToCursor(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  cursor: ItemStack | null,
  containerOrder: readonly string[],
  content: ItemContainerContentResolver,
): CursorInteractionResult {
  if (cursor === null) return failure('source_empty');
  if (!validStack(cursor, content)) return failure('unknown_item_kind');
  const maximum = content.maxStackFor(cursor.itemKind)!;
  let needed = maximum - cursor.quantity;
  if (needed <= 0) return failure('target_stack_full');
  const next = cloneContainers(containers);
  let movedQuantity = 0;
  for (const id of uniqueContainerIds(containerOrder)) {
    const container = next[id];
    if (!container) return failure('container_not_found');
    const slots = [...container.slots];
    for (let index = 0; index < container.capacity && needed > 0; index += 1) {
      const stack = slots[index];
      if (stack == null || !validStack(stack, content) || !itemStacksCompatible(stack, cursor)) continue;
      const moved = Math.min(stack.quantity, needed);
      slots[index] = stack.quantity === moved ? null : { ...stack, quantity: stack.quantity - moved };
      movedQuantity += moved;
      needed -= moved;
    }
    next[id] = withSlots(container, slots);
    if (needed === 0) break;
  }
  if (movedQuantity === 0) return failure('source_empty');
  return {
    ok: true, outcome: 'pickup_all', movedQuantity,
    cursor: { ...cursor, quantity: cursor.quantity + movedQuantity }, containers: next,
  };
}

function uniqueContainerIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Minecraft-style shift click: merge into existing stacks first, then fill
 * empty slots in destination-container order. A partial move is valid. */
export function quickMoveItemStack(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  request: QuickMoveItemRequest,
  content: ItemContainerContentResolver,
): MoveItemResult {
  const sourceContainer = containers[request.fromContainer];
  if (!sourceContainer) return failure('container_not_found');
  if (!Number.isSafeInteger(request.fromIndex) || request.fromIndex < 0 || request.fromIndex >= sourceContainer.capacity) {
    return failure('index_out_of_capacity');
  }
  const source = sourceContainer.slots[request.fromIndex] ?? null;
  if (!source) return failure('source_empty');
  if (!validStack(source, content)) return failure('unknown_item_kind');
  const destinationIds = uniqueContainerIds(request.toContainers).filter((id) => id !== request.fromContainer);
  if (destinationIds.some((id) => containers[id] === undefined)) return failure('container_not_found');

  // Not a question of room: none of these places may ever hold it, so waiting for room would be in vain.
  if (destinationIds.length > 0 && !destinationIds.some((id) => containerAcceptsStack(containers[id]!, source, content))) {
    return failure('slot_rejects_item');
  }

  const next = cloneContainers(containers);
  let remaining = source.quantity;
  const maximum = content.maxStackFor(source.itemKind)!;
  const passes = ['merge', 'empty'] as const;
  for (const pass of passes) for (const id of destinationIds) {
    const destination = next[id]!;
    const slots = [...destination.slots];
    for (let index = 0; index < destination.capacity && remaining > 0; index += 1) {
      if (!slotAcceptsStack(destination, index, source, content)) continue;
      const stack = slots[index];
      if (pass === 'merge' && stack?.itemKind === source.itemKind && stackMetadataMatches(stack, source)) {
        // A persisted stack may exceed a newly authored cap. Preserve it and
        // treat it as full; negative headroom must never increase the source.
        const moved = Math.min(remaining, Math.max(0, maximum - stack.quantity));
        if (moved > 0) slots[index] = { ...stack, quantity: stack.quantity + moved };
        remaining -= moved;
      } else if (pass === 'empty' && stack === null) {
        const moved = Math.min(remaining, maximum);
        slots[index] = { ...source, quantity: moved };
        remaining -= moved;
      }
    }
    next[id] = withSlots(destination, slots);
  }
  const movedQuantity = source.quantity - remaining;
  if (movedQuantity <= 0) return failure('container_full');
  const sourceSlots = [...next[request.fromContainer]!.slots];
  sourceSlots[request.fromIndex] = remaining === 0 ? null : { ...source, quantity: remaining };
  next[request.fromContainer] = withSlots(next[request.fromContainer]!, sourceSlots);
  return { ok: true, outcome: 'quick_move', movedQuantity, containers: next };
}

/** Shift-double-click: transfer every matching stack from the selected
 * inventory side in deterministic slot order. The entire gesture is computed
 * from immutable snapshots so an authority can commit it as one transaction. */
export function quickMoveAllMatchingStacks(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  request: QuickMoveAllMatchingRequest,
  content: ItemContainerContentResolver,
): MoveItemResult {
  if (content.maxStackFor(request.itemKind) === null) return failure('unknown_item_kind');
  const sourceIds = uniqueContainerIds(request.fromContainers);
  if ([...sourceIds, ...request.toContainers].some((id) => containers[id] === undefined)) {
    return failure('container_not_found');
  }
  let next = cloneContainers(containers);
  let movedQuantity = 0, rejected = false;
  for (const sourceId of sourceIds) {
    const capacity = next[sourceId]!.capacity;
    for (let index = 0; index < capacity; index += 1) {
      const stack = next[sourceId]!.slots[index];
      if (stack?.itemKind !== request.itemKind) continue;
      const moved = quickMoveItemStack(next, {
        fromContainer: sourceId,
        fromIndex: index,
        toContainers: request.toContainers,
      }, content);
      if (!moved.ok) {
        // A filled one stays where it is; the empty ones of its kind still go.
        if (moved.code === 'slot_rejects_item') { rejected = true; continue; }
        if (moved.code === 'container_full') return movedQuantity === 0
          ? moved
          : { ok: true, outcome: 'quick_move', movedQuantity, containers: next };
        return moved;
      }
      movedQuantity += moved.movedQuantity;
      next = { ...moved.containers };
    }
  }
  return movedQuantity === 0
    ? failure(rejected ? 'slot_rejects_item' : 'source_empty')
    : { ok: true, outcome: 'quick_move', movedQuantity, containers: next };
}

/** Evenly spreads a held stack over every compatible slot crossed during a
 * shift-drag. Remainders are assigned in first-visited order. */
export function distributeItemStack(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  request: DistributeItemRequest,
  content: ItemContainerContentResolver,
): MoveItemResult {
  const sourceContainer = containers[request.fromContainer];
  if (!sourceContainer) return failure('container_not_found');
  if (!Number.isSafeInteger(request.fromIndex) || request.fromIndex < 0 || request.fromIndex >= sourceContainer.capacity) {
    return failure('index_out_of_capacity');
  }
  const source = sourceContainer.slots[request.fromIndex] ?? null;
  if (!source) return failure('source_empty');
  if (!validStack(source, content)) return failure('unknown_item_kind');
  const requestedQuantity = request.quantity ?? source.quantity;
  if (!Number.isSafeInteger(requestedQuantity) || requestedQuantity <= 0 || requestedQuantity > source.quantity) {
    return failure('invalid_quantity');
  }
  // A single copy only ever moves whole into one empty slot, never merges into
  // another stack and never splits (which would duplicate or drop its record).
  const instanced = isSingleCopy(source);
  if (instanced && source.quantity !== 1) return failure('invalid_quantity');

  const seen = new Set<string>();
  const targets = request.targets.filter((target) => {
    const key = `${target.container}:${target.index}`;
    if (seen.has(key) || (target.container === request.fromContainer && target.index === request.fromIndex)) return false;
    seen.add(key);
    return true;
  });
  const capacities = targets.flatMap((target) => {
    const container = containers[target.container];
    if (!container) return [];
    if (!Number.isSafeInteger(target.index) || target.index < 0 || target.index >= container.capacity) return [];
    if (!slotAcceptsStack(container, target.index, source, content, target.container === request.fromContainer)) return [];
    const stack = container.slots[target.index] ?? null;
    if (stack !== null && (stack.itemKind !== source.itemKind || instanced || isSingleCopy(stack))) return [];
    return [{ ...target, available: (content.maxStackFor(source.itemKind) ?? 0) - (stack?.quantity ?? 0) }];
  }).filter((target) => target.available > 0).slice(0, instanced ? 1 : undefined);
  if (capacities.length === 0) return failure('container_full');
  const movedQuantity = Math.min(requestedQuantity, capacities.reduce((sum, target) => sum + target.available, 0));
  if (movedQuantity <= 0) return failure('container_full');

  const allocations = capacities.map(() => 0);
  let remaining = movedQuantity;
  while (remaining > 0) {
    const eligible = capacities.map((target, index) => ({ target, index }))
      .filter(({ target, index }) => allocations[index]! < target.available);
    if (eligible.length === 0) break;
    const share = Math.max(1, Math.floor(remaining / eligible.length));
    for (const { target, index } of eligible) {
      const moved = Math.min(share, target.available - allocations[index]!, remaining);
      allocations[index] = allocations[index]! + moved;
      remaining -= moved;
      if (remaining === 0) break;
    }
  }

  const next = cloneContainers(containers);
  capacities.forEach((target, allocationIndex) => {
    const quantity = allocations[allocationIndex] ?? 0;
    if (quantity <= 0) return;
    const container = next[target.container]!;
    const slots = [...container.slots];
    const stack = slots[target.index];
    slots[target.index] = stack
      ? { ...stack, quantity: stack.quantity + quantity }
      : { ...source, quantity };
    next[target.container] = withSlots(container, slots);
  });
  const sourceSlots = [...next[request.fromContainer]!.slots];
  const sourceRemainder = source.quantity - movedQuantity;
  sourceSlots[request.fromIndex] = sourceRemainder === 0 ? null : { ...source, quantity: sourceRemainder };
  next[request.fromContainer] = withSlots(next[request.fromContainer]!, sourceSlots);
  return { ok: true, outcome: 'distribute', movedQuantity, containers: next };
}

function inputSlots(grid: ContainerSnapshot, resultIndex: number): readonly (ItemStack | null)[] {
  return grid.slots.filter((_stack, index) => index !== resultIndex);
}

export function matchingRecipeId(
  grid: ContainerSnapshot,
  resultIndex = grid.capacity,
): RecipeId | null {
  const slots = inputSlots(normalizeContainer(grid), resultIndex);
  for (const [recipeId, recipe] of Object.entries(RECIPES)) {
    // Work that takes its time at a trade bench is never laid out in a grid.
    if (recipe.workSeconds === undefined && recipeMatches(recipe, slots)) return recipeId as RecipeId;
  }
  return null;
}

export function craftingRecipeOutput(recipeId: string): ItemStack | null {
  const recipe = recipeDefinition(recipeId);
  return recipe ? { ...recipe.output } : null;
}

export function consumeCraftingRecipe(
  grid: ContainerSnapshot,
  recipeId: string,
  resultIndex = grid.capacity,
): ConsumeRecipeResult {
  const recipe = recipeDefinition(recipeId);
  if (!recipe) return failure('recipe_not_found');
  return consumeCraftingRecipeDefinition(grid, recipe, resultIndex);
}

/** Content-registry entry point which consumes an already resolved recipe. */
export function consumeCraftingRecipeDefinition(
  grid: ContainerSnapshot,
  recipe: RecipeDefinition,
  resultIndex = grid.capacity,
  labelFor?: (outputKind: string, used: readonly ItemStack[]) => string | undefined,
): ConsumeRecipeResult {
  const normalized = normalizeContainer(grid);
  // A container with things in it is never an ingredient: they would be gone with it.
  if (inputSlots(normalized, resultIndex).some((stack) => stack?.contents !== undefined)) return failure('recipe_inputs_missing');
  if (!recipeMatches(recipe, inputSlots(normalized, resultIndex))) return failure('recipe_inputs_missing');
  const slots = [...normalized.slots];
  if (recipe.kind === 'shaped') {
    const indexes = shapedRecipeIndexes(recipe, inputSlots(normalized, resultIndex));
    if (indexes === null) return failure('recipe_inputs_missing');
    indexes.forEach((index) => {
      const stack = slots[index]!;
      slots[index] = stack.quantity === 1 ? null : { ...stack, quantity: stack.quantity - 1 };
    });
  } else {
    for (const [itemKind, quantity] of Object.entries(recipe.inputs)) {
      let remaining = quantity;
      for (let index = 0; index < slots.length && remaining > 0; index += 1) {
        if (index === resultIndex || slots[index]?.itemKind !== itemKind) continue;
        const stack = slots[index]!;
        const consumed = Math.min(stack.quantity, remaining);
        remaining -= consumed;
        slots[index] = stack.quantity === consumed ? null : { ...stack, quantity: stack.quantity - consumed };
      }
    }
  }
  const used = normalized.slots.flatMap((stack, index) => {
    const taken = stack === null || index === resultIndex ? 0 : stack.quantity - (slots[index]?.quantity ?? 0);
    return taken > 0 ? [{ ...stack!, quantity: taken }] : [];
  });
  const label = labelFor?.(recipe.output.itemKind, used);
  return { ok: true, crafted: label === undefined ? recipe.output : { ...recipe.output, label }, container: withSlots(normalized, slots) };
}

export function craftItem(
  containers: Readonly<Record<string, ContainerSnapshot>>,
  request: CraftRequest,
): CraftResult {
  const recipe = recipeDefinition(request.recipeId);
  if (!recipe) return failure('recipe_not_found');
  const grid = containers[request.gridContainer];
  if (!grid) return failure('container_not_found');
  if (!Number.isSafeInteger(request.resultIndex) || request.resultIndex < 0 || request.resultIndex >= grid.capacity) {
    return failure('index_out_of_capacity');
  }
  if (!slotAcceptsItem(grid, request.resultIndex, recipe.output.itemKind)) return failure('recipe_output_blocked');

  const outputStack = grid.slots[request.resultIndex] ?? null;
  const outputMax = maxStackFor(recipe.output.itemKind);
  if (outputMax === null) return failure('unknown_item_kind');
  if (outputStack && (outputStack.itemKind !== recipe.output.itemKind
    || outputStack.quantity + recipe.output.quantity > outputMax)) return failure('recipe_output_blocked');

  const consumed = consumeCraftingRecipe(grid, request.recipeId, request.resultIndex);
  if (!consumed.ok) return consumed;
  const next = cloneContainers(containers);
  const slots = [...consumed.container.slots];
  slots[request.resultIndex] = outputStack
    ? { ...outputStack, quantity: outputStack.quantity + recipe.output.quantity }
    : { ...recipe.output };
  next[request.gridContainer] = withSlots(next[request.gridContainer]!, slots);
  return { ok: true, crafted: recipe.output, containers: next };
}
