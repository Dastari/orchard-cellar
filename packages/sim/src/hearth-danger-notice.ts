import { CAMP_GROUND_PREFIX } from './camp-ground.js';
import type { CombatPosition, CombatRegion, CombatRegionPolicy } from './combat-regions.js';

export type HearthDangerNotice = 'protected' | 'boundary' | 'hostile';
const within = (region: CombatRegion, { tileX, tileY }: CombatPosition, tiles: number): boolean =>
  tileX >= region.minX - tiles && tileX <= region.maxX + 1 + tiles && tileY >= region.minY - tiles && tileY <= region.maxY + 1 + tiles;
const nearCamp = (policy: CombatRegionPolicy, position: CombatPosition): boolean => policy.regions.some(camp => camp.id.startsWith(CAMP_GROUND_PREFIX) && camp.spaceId === position.spaceId && within(camp, position, 3));
/** Danger is the name of a place only on Cinderwake; a camp may stand anywhere. */
export const dangerPlaceAt = (policy: CombatRegionPolicy, position: CombatPosition): string | undefined => nearCamp(policy, position) ? 'Hostile camp' : undefined;
/** Presentation follows installed policy, never scenery, hardcoded island
 * bounds or the candidate-map definition. Damage remains server-authoritative. */
export function hearthDangerNotice(policy: CombatRegionPolicy, position: CombatPosition): HearthDangerNotice | null {
  const region = policy.regionAt(position);
  // A camp stands on peaceful land, which no region covers: the edge of its ground is told from outside.
  if (region === null && nearCamp(policy, position)) return 'boundary';
  if (region === null || (region.id !== 'cinderwake' && region.parentId !== 'cinderwake' && !region.id.startsWith(CAMP_GROUND_PREFIX))) return null;
  if (region.policy === 'hostile') return 'hostile';
  const { tileX: x, tileY: y, spaceId } = position;
  // Inclusive authored maxima have their physical boundary at max+1.
  // Check the other side too: a border with peaceful/unclassified space is
  // not a danger boundary, including sanctuaries touching the island bounds.
  const edges = [
    { distance: x - region.minX, tileX: region.minX - .001, tileY: y },
    { distance: region.maxX + 1 - x, tileX: region.maxX + 1, tileY: y },
    { distance: y - region.minY, tileX: x, tileY: region.minY - .001 },
    { distance: region.maxY + 1 - y, tileX: x, tileY: region.maxY + 1 },
  ];
  return edges.some(edge => edge.distance <= 3 && policy.allowsHostileDamage({ spaceId, ...edge }))
    ? 'boundary' : 'protected';
}
