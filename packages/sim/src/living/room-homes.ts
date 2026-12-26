import type { ContentRegistry } from '../content/registry.js';
import type { SpaceContentDefinition } from '../content/world-definition.js';
import type { HearthInterior, HearthInteriorFurniture } from '../hearth-interiors.js';

const TILE = 16;
/** What one can sit on in a room, by the end of its name; the last group is the side it shows. A joiner's or a gardener's bench is no seat,
 * and the throne of a castle and the high chair beside it are kept for those they belong to: nobody else sits down there. */
export const HOME_SEAT = /(?<!_joiner|_potting|_castle_high)_(bench|stool|loveseat|side_bench_(?:left|right)|council_chair(?:_back)?_[a-z]+|(chair|armchair|settle)(_up|_left|_right)?)$/;
/** To which side somebody looks who sits on this, or null where nobody can sit. A bench along the left wall of a hall looks to the right. */
export function seatSide(kind: string): 'up' | 'down' | 'left' | 'right' | null {
  const seat = HOME_SEAT.exec(`_${kind}`);
  if (seat === null) return null;
  if (seat[1] === 'side_bench_left') return 'right';
  if (seat[1] === 'side_bench_right') return 'left';
  if (seat[1]!.startsWith('council_chair_back_')) return 'up';
  return (seat[3]?.slice(1) ?? 'down') as 'up' | 'down' | 'left' | 'right';
}
/**
 * Rooms drawn from a floor plan in which somebody can live or serve, in the same words as the houses of the village.
 *
 * Things of a plan stand on pixels, and people rest, eat and work on tiles. The tile of a thing is the one its foot stands on. A bed
 * counts only if its foot ends a tile and its middle is the middle of one: only then does the sleeper lie in it.
 */
function plannedHome(registry: ContentRegistry, space: SpaceContentDefinition): HearthInterior | null {
  if (space.retired === true || space.roomPlan === undefined) return null;
  const furniture = new Map<string, HearthInteriorFurniture>();
  for (const { object, at: [x, y] } of space.roomPlan.things ?? []) {
    const row = registry.objects.get(object), kind = object.slice('object:'.length);
    if (row?.components.identity?.tags?.includes('furniture') !== true || row.components.identity.tags.includes('wall_mounted')) continue;
    if (kind.endsWith('_bed') && (y % TILE !== 0 || (x - TILE / 2) % TILE !== 0)) continue;
    const tileX = Math.floor(x / TILE), tileY = Math.floor((y - 1) / TILE), id = `${kind}:${tileX}:${tileY}`;
    if (!furniture.has(id)) furniture.set(id, { id, kind, definitionId: row.id as HearthInteriorFurniture['definitionId'], tileX, tileY, halfWidth: 0, depth: 0 });
  }
  const { house } = space.roomPlan;
  if (house === undefined && ![...furniture.values()].some(({ kind }) => kind.endsWith('_bed'))) return null;
  const tile = ([tileX, tileY]: readonly [number, number]) => ({ tileX, tileY }), arrival = tile(space.roomPlan.arrival), exit = tile(space.roomPlan.exit);
  return { kind: house?.kind ?? 'room', spaceId: space.spaceId, name: space.name, sizeTiles: space.sizeTiles, rooms: [], furniture: [...furniture.values()], arrival, exit,
    service: house === undefined ? arrival : tile(house.service), approach: house === undefined ? exit : tile(house.approach) };
}
export function roomPlanHomes(registry: ContentRegistry): readonly HearthInterior[] {
  return [...registry.spaces.values()].flatMap((space) => plannedHome(registry, space) ?? []);
}
/** The house of the village in this space, if its plan says that it is one. */
export function roomPlanHome(registry: ContentRegistry, spaceId: number): HearthInterior | null {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId && space.retired !== true) return space.roomPlan?.house === undefined ? null : plannedHome(registry, space);
  return null;
}
