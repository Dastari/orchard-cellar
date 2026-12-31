import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { RoomPictures } from './room-picture.js';

const registry = bootstrapContentRegistry(), rooms = new RoomPictures(() => null, () => registry, () => undefined), space = [...registry.spaces.values()].find(entry => entry.hearthInterior && entry.retired !== true) ?? [...registry.spaces.values()].find(entry => entry.roomPlan && entry.retired !== true)!;
describe('a look into a house', () => {
  const walls = rooms.walls(space.spaceId)!, wide = walls.right - walls.left, zoom = 2;
  it('stops at the walls, whichever corner is looked at', () => {
    const viewport = { x: 0, y: 0, width: wide / 2 * zoom, height: 40 * zoom };
    for (const x of [walls.left - 400, walls.right + 400]) { const seen = rooms.inside(space.spaceId, viewport, { zoom, x, y: walls.top }); expect(seen.x).toBeGreaterThanOrEqual(Math.floor(walls.left)); expect(seen.x + viewport.width / zoom).toBeLessThanOrEqual(Math.ceil(walls.right)); }
  });
  it('stands in the middle of a picture that is larger than the house', () => {
    const viewport = { x: 0, y: 0, width: (wide + 80) * zoom, height: 40 * zoom }, seen = rooms.inside(space.spaceId, viewport, { zoom, x: 0, y: 0 }); expect(seen.x).toBe(Math.round(walls.left - 40)); expect(seen.zoom).toBe(zoom);
  });
  it('leaves the look alone for a room nobody knows', () => { const camera = { zoom, x: 3, y: 4 }; expect(rooms.inside(65_401, { x: 0, y: 0, width: 10, height: 10 }, camera)).toBe(camera); });
});
