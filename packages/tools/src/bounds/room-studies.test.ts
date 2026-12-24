import { readdirSync, readFileSync } from 'node:fs';
import { bootstrapContentRegistry, type ContentRegistry } from '@orchard/sim';
import { roomPlanProblems, type RoomPlan } from '@orchard/sim/room-plan';
import { describe, expect, it } from 'vitest';
import { loadAssets } from '../assets/load.js';
import { SpritePixels } from './pixels.js';
import { roomCheck } from './room.js';

const registry = bootstrapContentRegistry(), folder = new URL('../room-studies/', import.meta.url), studies = readdirSync(folder).filter(name => name.endsWith('.json'));

describe.each(studies)('the test room %s', file => {
  const { sizeTiles, ambient, roomPlan } = JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as { sizeTiles: number; ambient: unknown; roomPlan: RoomPlan };
  it('is a sound plan of pieces the game has', () => {
    expect(roomPlanProblems(roomPlan, sizeTiles)).toEqual([]);
    for (const { object } of roomPlan.things ?? []) expect(registry.objects.has(object as never), object).toBe(true);
  });
  it('has no slit where somebody would get caught', () => {
    const space = { id: 'space:study', spaceId: 64_999, sizeTiles, ambient, roomPlan }, own = { ...registry, spaces: new Map<string, unknown>([...registry.spaces, [space.id, space]]) } as unknown as ContentRegistry;
    expect(roomCheck(own, space.spaceId, new SpritePixels()).slits).toEqual([]);
  });
});

describe('windows of the old house', () => {
  it('come for the dark and the pale front, by day and by night, in the same width', async () => {
    const assets = new Map((await loadAssets()).map(asset => [asset.name, asset])), dark = [...registry.objects.keys()].filter(id => id.startsWith('object:furniture_old_house_window') && !id.endsWith('_pale'));
    expect(dark).toHaveLength(7);
    for (const id of dark) {
      const [one, other] = [id, `${id}_pale`].map(name => assets.get(registry.objects.get(name as never)!.components.sprite!.asset)!);
      expect(one!.size[0], id).toBe(other!.size[0]);
      for (const asset of [one!, other!]) expect(Object.keys(asset.frames).sort(), asset.name).toEqual(['base', 'night']);
    }
  });
});
