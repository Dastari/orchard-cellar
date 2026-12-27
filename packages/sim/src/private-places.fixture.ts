import type { ContentRegistry } from './content/registry.js';
import { parsePrivatePlace } from './private-places.js';

/** Made-up places beside the cellar of the tower. A real one never stands in this repository. */
export const OPEN_SPACE = 'space:mage_tower_cellar', OPEN_SPACE_ID = 65_514;
export const openTile = (registry: ContentRegistry): readonly [number, number] => registry.spaces.get(OPEN_SPACE)!.roomPlan!.arrival;
export const SAMPLE = { spaceId: 64_000, in: 4_200_000_000, out: 4_200_000_001, on: 4_200_000_002 } as const, SECOND = { spaceId: 64_001, back: 4_200_000_010 } as const;

const door = (runtimeId: number, from: string, fromTile: readonly [number, number], to: string, toTile: readonly [number, number]) => ({
  runtimeId: String(runtimeId), portalKind: `sample_${runtimeId}`, fromSpace: from, fromTileX: fromTile[0], fromTileY: fromTile[1], toSpace: to, toTileX: toTile[0], toTileY: toTile[1],
});
const place = (id: string, spaceId: number, name: string, portals: readonly ReturnType<typeof door>[]) => ({
  id, kind: 'space', schemaVersion: 1, spaceId, name, sizeTiles: 16, generator: 'room_plan', environment: 'indoor', ambient: { r: 100, g: 100, b: 100 }, weather: false, audioBed: 'homestead',
  roomPlan: { arrival: [5, 7], exit: [5, 7], rooms: [{ id: 'room', shapes: [[48, 80, 144, 160]], height: 40, wall: 'vault', floor: 'cellar_stone' }], doors: [], things: [] }, portals,
});
/** Behind a wall of the cellar. `way in` and `way out` are its own, and it opens on the second place. */
export const sample = (at: readonly [number, number]) => place('space:sample_one', SAMPLE.spaceId, 'Sample One', [
  door(SAMPLE.in, OPEN_SPACE, at, 'space:sample_one', [5, 7]), door(SAMPLE.out, 'space:sample_one', [5, 7], OPEN_SPACE, at), door(SAMPLE.on, 'space:sample_one', [7, 7], 'space:sample_two', [5, 7]),
]);
export const second = () => place('space:sample_two', SECOND.spaceId, 'Sample Two', [door(SECOND.back, 'space:sample_two', [5, 7], 'space:sample_one', [7, 7])]);
export const samplePlaces = (registry: ContentRegistry) => [sample(openTile(registry)), second()].map(parsePrivatePlace);
