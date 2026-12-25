import type { ContentRegistry } from './content/registry.js';
import { HEARTH_ISLANDS } from './hearth-archipelago.js';
import type { SpaceContentDefinition } from './content/world-definition.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { townLawOf } from './town-law.js';

/** Willowharbour: its island with the shore, and every room whose door stands on it, with the rooms behind those, and the
 * room in which its law lets somebody sit: that one has no door. No spell may hurt anyone or break anything here. The rectangle is also the combat region `willowharbour`. */
const { minX, minY, maxX, maxY } = HEARTH_ISLANDS.willowharbour;
const onIsland = (tileX: number, tileY: number) => tileX >= minX && tileX <= maxX && tileY >= minY && tileY <= maxY;

const compiled = new WeakMap<ContentRegistry, ReadonlySet<number>>();
function protectedRooms(registry: ContentRegistry): ReadonlySet<number> {
  const known = compiled.get(registry);
  if (known !== undefined) return known;
  const { spaces } = registry, rooms = new Set<number>(), sitting = spaces.get(townLawOf(registry)?.settle.room.space ?? 'space:none')?.spaceId, doors = [...spaces.values()].flatMap(({ portals }) => portals ?? []);
  if (sitting !== undefined) rooms.add(sitting);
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
const lands = new WeakMap<object, ReadonlyMap<number, NonNullable<SpaceContentDefinition['knockoutPlaces']>>>();
/** The peaceful places of a land beside the island. The registry is asked for every target of a spell, so they are kept by space. */
function peaceful(registry: ContentRegistry, spaceId: number) {
  let known = lands.get(registry);
  if (known === undefined) lands.set(registry, known = new Map([...registry.spaces.values()].flatMap(({ spaceId: id, knockoutPlaces }) => knockoutPlaces === undefined ? [] : [[id, knockoutPlaces]])));
  return known.get(spaceId);
}
export function isProtectedPlace(registry: ContentRegistry, spaceId: number, tileX: number, tileY: number): boolean {
  if (spaceId === TOPSIDE_SPACE_ID) return onIsland(tileX, tileY);
  return peaceful(registry, spaceId)?.some(([x, y, radius]) => radius !== undefined && Math.abs(tileX - x) <= radius && Math.abs(tileY - y) <= radius) ?? protectedRooms(registry).has(spaceId);
}
