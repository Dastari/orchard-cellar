import type { FrameContentDefinition } from '@orchard/sim';
import { frameDefaultEntityCapacity, frameSlotAuthorityRestriction, type ResolvedFrameSlotBinding } from '../../content-frame.js';
import type { UiInventoryCell } from './inventory.js';
import { uiSlotRulesFromRestriction } from './slot-rules.js';
import type { UiContentFrameOptions } from './content-frame.js';

/** Empty station slots show a flat silhouette of an item they take or make (owner decision 2026-09-27, render 03 A),
 * keyed by authored frame id and pane id, one item per slot in pane order (the last repeats). Presentation only:
 * what a slot accepts still comes from its restriction.
 * STOPGAP (S1, PR #219): placeholders belong in the frame content as an authored pane field, so Studio frames get
 * them too. That is a follow-up content-schema change (wiki Roadmap/Item Slot Component); this map then goes. */
export const UI_STATION_PLACEHOLDERS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'frame:furnace': { input: ['iron_ore'], fuel: ['wood'], output: ['iron_bar'] },
  'frame:cooking': { input: ['raw_beef'], fuel: ['wood'], output: ['cooked_beef'] },
  'frame:press': { input: ['apple'], output: ['must', 'pomace'] },
  'frame:fermentation': { input: ['must'], output: ['bottles'] },
};
/** The rules the authority applies to a pane's slots, and nothing it does not: entity panes carry their resolved
 * frame restriction (the server's `frameRestrictions`, so a take-only output is `readOnly`), the equipment paper
 * doll carries the equipment slot rules, and other self panes carry none (the server ignores their restrictions). */
function framePaneSlotRules(pane: FrameContentDefinition['panes'][number], binding: ResolvedFrameSlotBinding): UiInventoryCell['rules'] {
  return uiSlotRulesFromRestriction(frameSlotAuthorityRestriction(pane, binding));
}
/** A frame pane's slot cells, with the rules and placeholders the slots paint and check (S1). */
export function uiFramePaneCells(definition: Pick<FrameContentDefinition, 'id'>, pane: FrameContentDefinition['panes'][number], bindings: readonly ResolvedFrameSlotBinding[]): UiInventoryCell[] {
  const placeholders = UI_STATION_PLACEHOLDERS[definition.id]?.[pane.id];
  return bindings.map((binding, slot) => {
    const rules = framePaneSlotRules(pane, binding), item = placeholders?.[Math.min(slot, placeholders.length - 1)];
    return { id: String(binding.index), index: binding.index, ...(rules ? { rules } : {}), ...(item ? { placeholder: { item } } : {}) };
  });
}
/** The open entity's size, or the frame's default (see frameDefaultEntityCapacity) for a preview. */
export function frameCapacities(options: Pick<UiContentFrameOptions, 'capacities' | 'definition' | 'registry'>) {
  return { entity: options.capacities?.entity ?? frameDefaultEntityCapacity(options.definition, options.registry),
    ...(options.capacities?.backpack === undefined ? {} : { backpack: options.capacities.backpack }) };
}
