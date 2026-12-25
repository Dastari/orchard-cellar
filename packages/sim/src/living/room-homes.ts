import type { ContentRegistry } from '../content/registry.js';
import type { HearthInterior, HearthInteriorFurniture } from '../hearth-interiors.js';

const TILE = 16;
/**
 * Rooms drawn from a floor plan in which somebody can live, in the same words as the houses of the village.
 *
 * Things of a plan stand on pixels, and people rest and eat on tiles. The tile of a thing is the one its foot stands on. A bed
 * counts only if its foot ends a tile and its middle is the middle of one: only then does the sleeper lie in it.
 */
export function roomPlanHomes(registry: ContentRegistry): readonly HearthInterior[] {
  return [...registry.spaces.values()].flatMap((space): HearthInterior[] => {
    if (space.retired === true || space.roomPlan === undefined) return [];
    const furniture = new Map<string, HearthInteriorFurniture>();
    for (const { object, at: [x, y] } of space.roomPlan.things ?? []) {
      const row = registry.objects.get(object), kind = object.slice('object:'.length);
      if (row?.components.identity?.tags?.includes('furniture') !== true || row.components.identity.tags.includes('wall_mounted')) continue;
      if (kind.endsWith('_bed') && (y % TILE !== 0 || (x - TILE / 2) % TILE !== 0)) continue;
      const tileX = Math.floor(x / TILE), tileY = Math.floor((y - 1) / TILE), id = `${kind}:${tileX}:${tileY}`;
      if (!furniture.has(id)) furniture.set(id, { id, kind, definitionId: row.id as HearthInteriorFurniture['definitionId'], tileX, tileY, halfWidth: 0, depth: 0 });
    }
    if (![...furniture.values()].some(({ kind }) => kind.endsWith('_bed'))) return [];
    const tile = ([tileX, tileY]: readonly [number, number]) => ({ tileX, tileY }), arrival = tile(space.roomPlan.arrival), exit = tile(space.roomPlan.exit);
    return [{ kind: 'room', spaceId: space.spaceId, name: space.name, sizeTiles: space.sizeTiles, rooms: [], furniture: [...furniture.values()], arrival, exit, service: arrival, approach: exit }];
  });
}
