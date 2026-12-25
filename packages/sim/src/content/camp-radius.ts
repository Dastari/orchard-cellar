import type { EncounterContentDefinition } from './outdoor-encounter-definition.js';
import { zoneAt } from './zone-definition.js';
import { TOPSIDE_SPACE_ID } from '../spaces.js';

/**
 * Enemies never leave the ground of their camp, two tiles beyond its radius. In a smaller camp somebody far below their
 * level runs past before the enemies are sure of them, and the border that levels are meant to be is none.
 */
export const LEAST_LEVEL_CAMP_TILES = 12;
type Camp = EncounterContentDefinition & { readonly spaceId?: number };
/** Every camp that is too small, and what gives it levels: itself, the zone it lies in or one of its enemies. */
export function campRadiusIssues(camps: readonly Camp[], content: Parameters<typeof zoneAt>[0], hasLevel: (enemy: string) => boolean): readonly { readonly id: string; readonly because: string; readonly message: string }[] {
  return camps.flatMap(camp => {
    if (camp.retired === true || camp.radiusTiles >= LEAST_LEVEL_CAMP_TILES) return [];
    const because = camp.levels !== undefined ? camp.id : zoneAt(content, camp.spaceId ?? TOPSIDE_SPACE_ID, camp.tileX, camp.tileY)?.id ?? camp.members.find(({ enemy }) => hasLevel(enemy))?.enemy;
    return because === undefined ? [] : [{ id: camp.id, because, message: `a camp with levels needs a radius of at least ${LEAST_LEVEL_CAMP_TILES} tiles, or one runs past it unharmed; its levels come from ${because}` }];
  });
}
