import type { ContentRegistry } from './content/registry.js';
import { HEARTH_ISLANDS } from './hearth-archipelago.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';

/** Willowharbour: its island with the shore, and every room whose door stands on it, with the rooms behind those. No
 * spell may hurt anyone or break anything here. The rectangle is also the combat region `willowharbour`. */
const { minX, minY, maxX, maxY } = HEARTH_ISLANDS.willowharbour;
const onIsland = (tileX: number, tileY: number) => tileX >= minX && tileX <= maxX && tileY >= minY && tileY <= maxY;

const compiled = new WeakMap<ContentRegistry, ReadonlySet<number>>();
function protectedRooms(registry: ContentRegistry): ReadonlySet<number> {
  const known = compiled.get(registry);
  if (known !== undefined) return known;
  const { spaces } = registry, rooms = new Set<number>(), doors = [...spaces.values()].flatMap(({ portals }) => portals ?? []);
  for (let size = -1; size !== rooms.size;) {
    size = rooms.size;
    for (const door of doors) {
      const from = spaces.get(door.fromSpace)?.spaceId, to = spaces.get(door.toSpace)?.spaceId;
      if (from === undefined || to === undefined || to === TOPSIDE_SPACE_ID) continue;
      if (from === TOPSIDE_SPACE_ID ? onIsland(door.fromTileX, door.fromTileY) : rooms.has(from)) rooms.add(to);
    }
  }
  compiled.set(registry, rooms);
  return rooms;
}
export function isProtectedPlace(registry: ContentRegistry, spaceId: number, tileX: number, tileY: number): boolean {
  return spaceId === TOPSIDE_SPACE_ID ? onIsland(tileX, tileY) : protectedRooms(registry).has(spaceId);
}
