import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, type ObjectBounds } from '@orchard/sim';
import { boundsFitProblems, boundsRuleProblems, machinesWithoutBounds, objectBoundsProblems, objectsWithoutBounds } from './check.js';
import { SpritePixels, type DrawnFoot } from './pixels.js';

const foot: DrawnFoot = { left: -6, right: 6, bottom: 0, body: { left: -8, top: -19, right: 8, bottom: 0 } };
const area = (...feet: ObjectBounds['feet']): ObjectBounds => ({ line: 0, feet });

describe('object ground areas', () => {
  it('all fit their drawings, and every solid object has one', () => {
    expect(objectBoundsProblems()).toEqual([]);
  }, 30_000);
  it('names a new solid object that states no area', () => {
    const registry = bootstrapContentRegistry(), barrel = registry.objects.get('object:barrel')!;
    const added = { ...barrel, id: 'object:new_thing', components: { ...barrel.components, sprite: { ...barrel.components.sprite!, asset: 'prop_new_thing' } } } as typeof barrel;
    expect(objectsWithoutBounds({ ...registry, objects: new Map([...registry.objects, [added.id, added]]) }))
      .toEqual(['object:new_thing: blocks movement, but prop_new_thing has no entry in object-bounds.json']);
  });
  it('names a new machine that stands up and states no area, but not one that lies flat', () => {
    const registry = bootstrapContentRegistry(), hopper = registry.machines.get('machine:hopper')!;
    const added = (slug: string, asset: string) => [`machine:${slug}`, { ...hopper, id: `machine:${slug}`, look: { ...hopper.look!, asset } } as typeof hopper] as const;
    const machines = new Map([...registry.machines, added('new_tower', 'tree_cf_birch_mature'), added('new_belt', 'automation_belt_straight')]);
    expect(machinesWithoutBounds({ ...registry, machines }, new SpritePixels()))
      .toEqual(['machine:new_tower: tree_cf_birch_mature stands up, but has no entry in object-bounds.json']);
  });
  it('refuses an area that would draw a player on the wrong side', () => {
    expect(boundsRuleProblems('low', area([-6, -4, 6, 0]))).toHaveLength(1);
    expect(boundsRuleProblems('high', area([-6, -30, 6, -14]))).toHaveLength(1);
    expect(boundsRuleProblems('good', area([-6, -11, 6, 0]))).toEqual([]);
  });
  it('refuses a door or an open side with something in front of it', () => {
    const wall = [-24, -48, 24, 0] as const;
    expect(boundsRuleProblems('open', { ...area(wall), use: [['south', -8, 8]] })).toEqual([]);
    expect(boundsRuleProblems('shut', { ...area(wall, [-4, -12, 4, 9]), use: [['south', -8, 8]] })).toHaveLength(1);
  });
  it('finds an invisible wall, an open foot and a foot in the air', () => {
    expect(boundsFitProblems('wide', area([-16, -11, 6, 0]), foot)).toHaveLength(1);
    expect(boundsFitProblems('narrow', area([-6, -11, 0, 0]), foot)).toHaveLength(1);
    expect(boundsFitProblems('raised', area([-6, -16, 6, -8]), foot)).toHaveLength(1);
    expect(boundsFitProblems('reviewed', { ...area([-6, -16, 6, -8]), differs: 'steps' }, foot)).toEqual([]);
  });
});
