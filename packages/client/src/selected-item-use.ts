import { sentenceCase } from '@orchard/ui';
import type { InteractionDefinition, ItemContentDefinition, ItemOnUseEventType, MoveItemRequest, ObjectContentDefinition, PlayerContainerCellRef } from '@orchard/sim';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { OFF_HAND_EQUIPMENT_INDEX } from '@orchard/ui';
import lifecycleMetadata from '@orchard/lifecycle-authoring/metadata' with { type: 'json' };

interface ItemLifecycleClientMetadata {
  readonly itemId: string;
  readonly event: 'onUse';
  readonly id: string;
  readonly prompt: string;
  readonly triggers?: readonly ItemOnUseEventType[];
}

export interface SelectedItemLifecycleAction extends Omit<InteractionDefinition, 'verb'> {
  /** These are code-lifecycle input lanes, not persisted data-graph verbs. */
  readonly verb: InteractionDefinition['verb'] | 'equipment_use' | 'world_item_use' | 'use_at' | 'aimed_use';
}

export type SelectedFarmToolMode = 'cultivate' | 'water' | 'dig';

export interface SelectedFarmToolAction {
  readonly lifecycle: SelectedItemLifecycleAction;
  readonly mode: SelectedFarmToolMode;
  readonly useActionId: 'use';
  readonly restoreActionId: 'restore' | null;
}

export interface SelectedFishingToolAction {
  readonly lifecycle: SelectedItemLifecycleAction;
  readonly castActionId: 'cast';
  readonly reelActionId: 'reel';
}

export interface SelectedCellarToolAction {
  readonly lifecycle: SelectedItemLifecycleAction;
  readonly actionId: 'dig_cellar';
}

const VERB_BY_TRIGGER = {
  secondary: 'secondary',
  equipmentUse: 'equipment_use',
  worldItemUse: 'world_item_use',
  useWith: 'use_with',
  useAt: 'use_at',
  aimedUse: 'aimed_use',
  place: 'place',
} as const satisfies Readonly<Record<ItemOnUseEventType, SelectedItemLifecycleAction['verb']>>;

function codeActionKey(itemId: string, trigger: ItemOnUseEventType): string {
  return `${itemId}\0${trigger}`;
}

const CODE_ACTION_BY_ITEM_EVENT = new Map(
  (lifecycleMetadata.handlers as readonly ItemLifecycleClientMetadata[])
    .filter((handler) => handler.event === 'onUse')
    .flatMap((handler) => (handler.triggers ?? ['secondary']).map((trigger) => [
      codeActionKey(handler.itemId, trigger),
      Object.freeze({
        id: handler.id,
        verb: VERB_BY_TRIGGER[trigger],
        prompt: handler.prompt,
        conditions: Object.freeze([]),
        effects: Object.freeze([]),
      }) satisfies SelectedItemLifecycleAction,
    ] as const)),
);

/** Resolves a code or data lifecycle action for one concrete input event. */
export function selectedItemLifecycleAction(
  definition: ItemContentDefinition | null | undefined,
  trigger: ItemOnUseEventType,
): SelectedItemLifecycleAction | null {
  if (definition === null || definition === undefined) return null;
  const codeAction = CODE_ACTION_BY_ITEM_EVENT.get(codeActionKey(definition.id, trigger));
  if (codeAction !== undefined) return codeAction;
  // Specialized invocation triggers exist only for compiled callbacks; persisted data graphs deliberately
  // retain their existing verb vocabulary and cannot impersonate code authority.
  if (trigger === 'equipmentUse' || trigger === 'worldItemUse'
    || trigger === 'useAt' || trigger === 'aimedUse') return null;
  const verb = VERB_BY_TRIGGER[trigger];
  let selected: SelectedItemLifecycleAction | null = null;
  for (const action of definition.onUse) {
    if (action.verb !== verb) continue;
    if (selected === null
      || (action.priority ?? 0) > (selected.priority ?? 0)
      || ((action.priority ?? 0) === (selected.priority ?? 0) && action.id < selected.id)) {
      selected = action;
    }
  }
  return selected;
}

/** Context-specific world-tool capability used for campfire/chest dismantling.
 * Both authored ownership and the live content specialization must agree. */
export function selectedWoodcuttingUseWithAction(
  definition: ItemContentDefinition | null | undefined,
): SelectedItemLifecycleAction | null {
  if (definition?.tool?.specialization !== 'woodcutting') return null;
  return selectedItemLifecycleAction(definition, 'useWith');
}

/** Resolves an authored farm-tile action without coupling capability to the
 * inventory kind. Explicit content tags distinguish farming tool roles while
 * the lifecycle trigger remains the authority for whether the action exists. */
export function selectedFarmToolAction(
  definition: ItemContentDefinition | null | undefined,
  lifecycle = selectedItemLifecycleAction(definition, 'place'),
): SelectedFarmToolAction | null {
  if (lifecycle === null) return null;
  if (definition?.tool?.specialization === 'mining' && definition.tags.includes('tool.dig')) {
    return { lifecycle, mode: 'dig', useActionId: 'use', restoreActionId: null };
  }
  if (definition?.tool?.specialization !== 'farming') return null;
  const cultivates = definition.tags.includes('tool.farming.cultivate');
  const waters = definition.tags.includes('tool.farming.water');
  if (cultivates === waters) return null;
  return cultivates
    ? { lifecycle, mode: 'cultivate', useActionId: 'use', restoreActionId: 'restore' }
    : { lifecycle, mode: 'water', useActionId: 'use', restoreActionId: null };
}

/** An item used on a placed thing to change how it is, such as gem dust that tints furniture. The action counts only where the
 * thing knows every state the item sets, and only while it would change something, so nothing is used up for nothing. */
export function selectedChangeAction(
  definition: ItemContentDefinition | null | undefined, target: ObjectContentDefinition | null | undefined, state: Readonly<Record<string, unknown>>,
): SelectedItemLifecycleAction | null {
  const action = selectedItemLifecycleAction(definition, 'secondary'), states = target?.components.states;
  const changes = (action?.effects ?? []).flatMap(effect => 'setState' in effect ? Object.entries(effect.setState) : []);
  const known = changes.every(([name, value]) => { const declared = states?.[name]; return declared?.type === 'enum' ? declared.values.includes(value as string) : declared !== undefined && typeof value === typeof declared.default; });
  return changes.length > 0 && known && changes.some(([name, value]) => state[name] !== value) ? action : null;
}

/** Tile-targeted fishing is owned jointly by the authored useAt callback and
 * the live fishing specialization, never by a conventional item kind. */
export function selectedFishingToolAction(
  definition: ItemContentDefinition | null | undefined,
  lifecycle = selectedItemLifecycleAction(definition, 'useAt'),
): SelectedFishingToolAction | null {
  return lifecycle !== null && definition?.tool?.specialization === 'fishing'
    ? { lifecycle, castActionId: 'cast', reelActionId: 'reel' }
    : null;
}

/** Cellar excavation is a precise mining useAt action. */
export function selectedCellarToolAction(
  definition: ItemContentDefinition | null | undefined,
  lifecycle = selectedItemLifecycleAction(definition, 'useAt'),
): SelectedCellarToolAction | null {
  return lifecycle !== null && definition?.tool?.specialization === 'mining'
    ? { lifecycle, actionId: 'dig_cellar' }
    : null;
}

/** What the swing key does for a tool that has an authored swing. A swing is a
 * sector of entity contacts: it cannot excavate terrain or work an anvil, so a
 * damaged tool faced at an anvil keeps its repair, farming tools keep their
 * tile action, and a cellar wall in reach keeps its explicit strike. A targeted resource
 * stays with the swing, which contacts every resource in the arc. */
export function swingKeyIntent(actor: {
  readonly hasAuthoredSwing: boolean;
  readonly resourceTargeted: boolean;
  readonly cellarWallInReach: boolean;
  readonly cellarToolReady: boolean;
  readonly anvilRepairReady?: boolean;
  readonly farmToolReady?: boolean;
}): 'swing' | 'dig_cellar' | 'repair' | 'contextual' {
  if (!actor.hasAuthoredSwing) return 'contextual';
  if (actor.anvilRepairReady === true) return 'repair';
  // Entity swings cannot till, water, or uproot a terrain tile.
  if (actor.farmToolReady === true) return 'contextual';
  return !actor.resourceTargeted && actor.cellarWallInReach && actor.cellarToolReady
    ? 'dig_cellar'
    : 'swing';
}

/** Whether F opens the gate in reach instead of swinging the tool. The hint at a gate offers it to everybody whose hand has no hint of its own; in front of a
 * tree or a rock the tool stays the tool. */
export function swingKeyOpensGate(intent: ReturnType<typeof swingKeyIntent>, resourceTargeted: boolean, definition: Parameters<typeof selectedItemUsePrompt>[0]): boolean {
  return intent === 'swing' && !resourceTargeted && (selectedContextualWorldToolAction(definition) !== null || selectedItemUsePrompt(definition) === null);
}

/** A contextual world tool owns both whiff/direct use and target use. The
 * client uses this to avoid dispatching the direct callback ahead of a valid
 * resource/campfire/chest target. */
export function selectedContextualWorldToolAction(
  definition: ItemContentDefinition | null | undefined,
  secondary = selectedItemLifecycleAction(definition, 'secondary'),
  useWith = selectedItemLifecycleAction(definition, 'useWith'),
): SelectedItemLifecycleAction | null {
  const specialization = definition?.tool?.specialization;
  return secondary !== null && useWith !== null
    && (specialization === 'woodcutting' || specialization === 'mining')
    ? useWith
    : null;
}

/**
 * Resolves the same deterministic first handler that the behaviour registry
 * will consider for an item's direct-use lifecycle. Item definitions, rather
 * than client item-kind switches, are the capability source of truth.
 */
export function selectedItemUseAction(
  definition: ItemContentDefinition | null | undefined,
): SelectedItemLifecycleAction | null {
  const action = selectedItemLifecycleAction(definition, 'secondary');
  // Changing a thing's state needs a thing: `selectedChangeAction` offers it where one is in reach.
  return action?.effects.some(effect => 'setState' in effect) === true ? null : action;
}

function actionLabel(action: SelectedItemLifecycleAction): string | null {
  if (typeof action.prompt === 'string') return action.prompt.trim() || null;
  return action.prompt?.default?.trim() || null;
}

/** Formats the winning authored callback for a concrete input lane. */
export function selectedItemLifecyclePrompt(
  definition: ItemContentDefinition | null | undefined,
  trigger: ItemOnUseEventType,
  key = 'F',
  repairCost = '',
): string | null {
  if (definition === null || definition === undefined) return null;
  const action = selectedItemLifecycleAction(definition, trigger);
  if (action === null) return null;
  const repairLabel = trigger === 'useWith' && definition.durability !== undefined
    ? `Repair ${definition.displayName}${repairCost === '' ? '' : ` (${repairCost})`}`
    : null;
  const label = repairLabel ?? actionLabel(action) ?? `Use ${definition.displayName}`;
  return `[${key.toUpperCase()}] ${sentenceCase(label, [definition.displayName])}`;
}

/** A key is presentation only; changing it never changes item capability. */
export function selectedItemUsePrompt(
  definition: ItemContentDefinition | null | undefined,
  key = 'F',
): string | null {
  if (definition?.tags.includes('alchemy.use')) {
    const button = key.toUpperCase();
    switch (definition.id) {
      case 'item:vial_antidote': return `[${button}] Drink antidote  [Shift+${button}] Give to a friend`;
      case 'item:animal_tonic': return `[${button}] Give tonic to an animal`;
      case 'item:plant_feed': return `[${button}] Feed a planting bed`;
      case 'item:wine_yeast': return `[${button}] Add yeast to a working cask`;
      default: return `[${button}] Coat the first blade on your quick bar`;
    }
  }
  return selectedItemUseAction(definition) === null ? null : selectedItemLifecyclePrompt(definition, 'secondary', key);
}

/** Whether the words of the key come from what the tool would do in front of the player, not from the item. A farm tool names
 * the tile (`farmActionPrompt`): "Use hoe" would hide "Till soil" and "Step closer". */
export function selectedItemSpeaksOfItsTarget(definition: ItemContentDefinition | null | undefined): boolean {
  return selectedContextualWorldToolAction(definition) !== null || selectedFarmToolAction(definition) !== null;
}

/** Hotbar use equips a switchable light (from the selected hotbar cell into the Off Hand) before invoking its
 * equipment lifecycle. */
export function selectedLightEquipRequest(
  definition: ItemContentDefinition | null | undefined, cell: PlayerContainerCellRef | null | undefined,
): MoveItemRequest | null {
  if (definition?.light === undefined || definition.equip?.slot !== 'off_hand'
    || selectedItemLifecycleAction(definition, 'equipmentUse') === null
    || cell?.container !== 'hotbar' || cell.index < 0 || cell.index >= HOTBAR_SLOT_COUNT) return null;
  return { fromContainer: 'hotbar', fromIndex: cell.index, toContainer: 'equipment', toIndex: OFF_HAND_EQUIPMENT_INDEX, quantity: 1 };
}
