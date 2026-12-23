import type { ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { isMarkedStone } from '@orchard/sim/memory-stones';
import { TRAVEL } from '@orchard/sim/travel';
import { runtimeDurabilityDefinition, runtimeNormalizeDurability } from '@orchard/sim/content/runtime';

/** What a memory stone holds. Its cell has only a number; the place and the journeys stand in the player's own records. */
export interface MemoryStoneView { readonly journeys: (number: number) => number | null; readonly note: (itemKind: string, durability: number | undefined) => string | null }
let memory: MemoryStoneView = { journeys: () => null, note: () => null };
export function showMemoryStones(view: MemoryStoneView): void { memory = view; }
/** What the label of a memory stone says below its name; null for anything else. */
export const memoryStoneNote = (itemKind: string, durability: number | undefined): string | null => memory.note(itemKind, durability);

/** Live inventory surfaces use their active authored item metadata. */
export function uiDurabilityFraction(
  itemKind: string,
  durability: number | undefined,
  registry?: ContentRegistry,
): number | null {
  if (isMarkedStone(itemKind)) {
    const journeys = durability === undefined ? null : memory.journeys(durability);
    return journeys === null ? null : journeys / TRAVEL.stoneCharges;
  }
  const activeRegistry = registry ?? bootstrapContentRegistry();
  const definition = runtimeDurabilityDefinition(activeRegistry, itemKind);
  return definition === null ? null
    : runtimeNormalizeDurability(activeRegistry, itemKind, durability) / definition.maximum;
}
