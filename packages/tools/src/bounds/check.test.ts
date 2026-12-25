import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, objectBounds, type ObjectBounds } from '@orchard/sim';
import { boundsFitProblems, boundsRuleProblems, hangProblems, machinesWithoutBounds, objectBoundsProblems, objectsWithoutBounds, resourceBoundsProblems, standInProblems } from './check.js';
import { depthProblem, everyFrame, HIDDEN_SHARE, hidingPlace } from './hiding.js';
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
    const machines = new Map([...registry.machines, added('new_tower', 'prop_lodestone'), added('new_belt', 'automation_belt_straight')]);
    expect(machinesWithoutBounds({ ...registry, machines }, new SpritePixels()))
      .toEqual(['machine:new_tower: prop_lodestone stands up, but has no entry in object-bounds.json']);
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
  it('refuses an arch whose way is blocked or that hangs at the height of feet', () => {
    const arch = { line: 0, feet: [[-14, -8, -10, 0], [10, -8, 14, 0]] } satisfies ObjectBounds;
    expect(boundsRuleProblems('arch', { ...arch, under: [[-10, -40, 10, -20]] })).toEqual([]);
    expect(boundsRuleProblems('low arch', { ...arch, under: [[-10, -40, 10, -8]] })).toHaveLength(1);
    expect(boundsRuleProblems('walled arch', { ...arch, feet: [[-14, -8, 14, 0]], under: [[-10, -40, 10, -20]] })).toHaveLength(1);
  });
  it('wants every stage of a tree on the ground that the tree blocks', () => {
    const registry = bootstrapContentRegistry(), oak = registry.resources.get('resource:tree_oak')!;
    const wide = { ...oak, collision: { ...oak.collision, footprint: { left: -8, right: 7, top: -12, bottom: -1 } } } as typeof oak;
    expect(resourceBoundsProblems({ ...registry, resources: new Map([[wide.id, wide]]) })).toHaveLength(3);
  });
  it('wants six fruit in front of leaves', () => {
    const pictures = new SpritePixels(), apple = objectBounds('tree_cf_apple_mature')!;
    expect(hangProblems('tree_cf_apple_mature', apple, pictures)).toEqual([]);
    const points = apple.hang!['base']!;
    expect(hangProblems('tree_cf_apple_mature', { ...apple, hang: { ...apple.hang, base: [...points.slice(0, 5), [27, -62]] } }, pictures)).toHaveLength(1);
    expect(hangProblems('tree_cf_apple_mature', { ...apple, hang: { ...apple.hang, base: points.slice(0, 5) } }, pictures)).toHaveLength(1);
  });
  it('lets grapes hang out under the leaves of a vine, but not off it', () => {
    const pictures = new SpritePixels(), vine = objectBounds('vine_red')!, points = vine.hang!['full']!;
    expect(hangProblems('vine_red', vine, pictures)).toEqual([]);
    expect(hangProblems('vine_red', { ...vine, hang: { ...vine.hang, full: [...points.slice(0, 5), [17, -2]] } }, pictures)).toHaveLength(1);
    expect(hangProblems('vine_red', { ...vine, hang: { full: points } }, pictures)).toHaveLength(1);
  });
  it('wants leaves in front of everybody who stands in a plant', () => {
    const plant = (left: number, top: number, right: number, bottom: number) => ({ plant: 'bush', area: [left, top, right, bottom] }) as const;
    const half: DrawnFoot = { left: -20, right: 20, bottom: 0, body: { left: -24, top: -20, right: 24, bottom: 0 } };
    expect(standInProblems('new_bush_front', plant(-19, -15, 19, -1), half, half)).toEqual([]);
    expect(standInProblems('new_bush_front', plant(-19, -15, 19, -1), half, null)).toHaveLength(1);
    expect(standInProblems('new_bush', plant(-19, -15, 19, -1), half, half)).toHaveLength(1);
    // Past the drawing, and behind the half that is drawn behind.
    expect(standInProblems('new_bush_front', plant(-30, -15, 19, -1), half, half)).toHaveLength(1);
    expect(standInProblems('new_bush_front', plant(-19, -22, 19, -1), half, half)).toHaveLength(1);
  });
  it('lets a tall thing hide a player, and wants its footprint to go with its height', () => {
    const frames = everyFrame(new SpritePixels(), 'tree_cf_oak_mature'), oak = objectBounds('tree_cf_oak_mature')!;
    expect(hidingPlace(frames, oak).share).toBeGreaterThan(HIDDEN_SHARE);
    expect(depthProblem(oak, frames)).toBeNull();
    expect(depthProblem({ feet: oak.feet }, frames)).toContain('states no `height`');
    // Feet pulled up to the outline of the crown.
    expect(depthProblem({ ...oak, feet: [[-4, -80, 4, -4]] }, frames)).toContain('too much ground');
    expect(depthProblem({ ...oak, height: (oak.height as number) - 20 }, frames)).toContain('too little ground');
  });
  it('gives each wing of a house its own height', () => {
    const inn = objectBounds('building_cf_hearth_inn')!, frames = everyFrame(new SpritePixels(), 'building_cf_hearth_inn');
    expect(inn.height).toHaveLength(inn.feet.length);
    expect(depthProblem({ feet: [inn.feet[0]!, [-72, -60, -24, -11], [41, -60, 88, -11]], height: inn.height! }, frames)).toBeNull();
  });
});
