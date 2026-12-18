import { EQUIPMENT_SLOTS, type ContainerSnapshot } from '@orchard/sim';
import type { residentCue } from './residents.js';

// Only public gestures and a coarse expression cross the region subscription.
// Never forward the thought, reason, destination, memory or raw need scores.
const gestures = new Set(['meal', 'service', 'wash', 'rest', 'sleep', 'walking']);
export function publicResidentCue(cue: Pick<ReturnType<typeof residentCue>, 'action' | 'mood'>) {
  return {
    residentAction: gestures.has(cue.action) ? cue.action : '',
    residentMood: cue.mood < 35 ? 'low' : cue.mood < 70 ? 'steady' : 'bright',
  };
}

// The kind already identifies both slot and palette. No instance data or
// unrendered items belong in player_appearance.
export function visibleGear(equipment?: Pick<ContainerSnapshot, 'slots'>): string {
  const kinds: string[] = [];
  for (const { id, index } of EQUIPMENT_SLOTS) {
    const item = equipment?.slots[index];
    if (!item || item.quantity <= 0) continue;
    const match = /^hearth_(common|uncommon|rare|epic|legendary)_(head|body|legs|feet|hands)$/.exec(
      item.itemKind,
    );
    if (match?.[2] === id) kinds.push(item.itemKind);
  }
  return kinds.join(',');
}
