import { activeEquipmentSlotAccepts, dyedKind, EQUIPMENT_SLOTS, type ActiveEquipmentSlotId, type ContainerSnapshot, type ItemContainerContentResolver } from '@orchard/sim';
import type { ResidentDialogueCue } from '../../sim/src/living/social.js';
import type { residentCue } from './residents.js';

// Only public gestures and a coarse expression cross the region subscription.
// Never forward the thought, reason, destination, memory or raw need scores.
const gestures = new Set(['meal', 'service', 'wash', 'rest', 'sleep', 'walking', 'visit']);
export function publicResidentCue(cue: Pick<ReturnType<typeof residentCue>, 'action' | 'mood'>) {
  return {
    residentAction: gestures.has(cue.action) ? cue.action : '',
    residentMood: cue.mood < 35 ? 'low' : cue.mood < 70 ? 'steady' : 'bright',
  };
}

/**
 * Interlocutor-only dialogue presentation projection.
 * Strips internal relationship stance/scores and personality diagnostics so
 * only safe conversational cues cross to a player in active dialogue.
 */
export function publicPlayerDialogueCue(cue: ResidentDialogueCue) {
  return {
    tone: cue.tone,
    greeting: cue.greeting,
    remark: cue.remark,
    memoryCue: cue.memoryCue,
    availability: cue.availability,
  };
}

/** What others see a player wear. The Pack, the pendant and the watch stay private, and so does a light in the off hand; a shield and a quiver are seen. */
const VISIBLE_SLOTS = new Set<ActiveEquipmentSlotId>(['head', 'body', 'legs', 'feet', 'hands', 'cloak', 'off_hand']);
/** The visible worn kinds with their dyes (`dyeing.ts`), comma separated. No instance data or unseen items belong in player_appearance. */
export function visibleGear(equipment: Pick<ContainerSnapshot, 'slots'> | undefined, content: ItemContainerContentResolver, dyesOf: (itemKind: string) => string | undefined = () => undefined): string {
  return EQUIPMENT_SLOTS.flatMap(({ id, index }) => {
    const item = equipment?.slots[index];
    return item && item.quantity > 0 && VISIBLE_SLOTS.has(id) && activeEquipmentSlotAccepts(index, item.itemKind, content)
      && (id !== 'off_hand' || content.hasTag(item.itemKind, 'item.shield') || content.hasTag(item.itemKind, 'item.quiver')) ? [dyedKind(item.itemKind, dyesOf(item.itemKind))] : [];
  }).join(',');
}
