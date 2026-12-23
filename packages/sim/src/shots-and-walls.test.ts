import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeResourceObstacle } from './content/runtime.js';
import { footObstacles, LOW_OBJECTS, objectBounds, placedObjectObstacles, standingObjectObstacles } from './object-bounds.js';
import { anchorAbove, firstProjectileBlock, groundContact, shotObstructed } from './ranged.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap, type CollisionObstacle } from './state.js';

const registry = bootstrapContentRegistry();
const open = (obstacles: readonly CollisionObstacle[]): CollisionMap => ({ width: 32, height: 32, blocked: new Uint8Array(1024), obstacles });
/** Pixels from the foot line of tile 10,10. */
const at = (x: number, y: number) => ({ x: (10 * 16 + 8 + x) * U, y: (11 * 16 + y) * U });
const placed = (kind: string) => placedObjectObstacles(registry, [{ kind, definitionId: `object:${kind}`, tileX: 10, tileY: 10, open: false, stateJson: '{}' }]).flat();
const tree = runtimeResourceObstacle(registry, { kind: 'tree_oak', definitionId: 'resource:tree_oak' }, 10, 10)!;

describe('what stops an arrow or a spell', () => {
  it('stops at a trunk, just before it, and flies through the crown', () => {
    const wood = open([tree]), middle = (tree.top + tree.bottom) / 2 / U - 11 * 16;
    const hit = firstProjectileBlock(at(-60, middle), at(60, middle), wood)!;
    expect(hit.kind).toBe('terrain');
    expect(hit.x).toBeLessThan(tree.left);
    expect(tree.left - hit.x).toBeLessThanOrEqual(2 * U);
    // Two tiles further north the crown covers the way, not the trunk.
    expect(firstProjectileBlock(at(-60, middle - 32), at(60, middle - 32), wood)).toBeNull();
  });

  it('leaves an arrow from the front in front of the trunk and one from behind it behind', () => {
    const wood = open([tree]);
    expect(firstProjectileBlock(at(0, 60), at(0, -60), wood)!.y).toBeGreaterThan(tree.bottom);
    expect(firstProjectileBlock(at(0, -60), at(0, 60), wood)!.y).toBeLessThan(tree.top);
  });

  it('stops at the walls of a house wherever one aims at it', () => {
    const house = open(footObstacles(objectBounds('building_cf_farmhouse')!.feet, 10, 10)), box = house.obstacles![0]!;
    for (const from of [at(0, 90), at(-120, -20), at(120, -20)]) expect(firstProjectileBlock(from, { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, house)).not.toBeNull();
  });

  it('passes behind a house over the ground that its roof covers', () => {
    const house = open(footObstacles(objectBounds('building_cf_farmhouse')!.feet, 10, 10));
    const back = Math.min(...house.obstacles!.map(({ top }) => top)) / U - 11 * 16;
    expect(firstProjectileBlock(at(-120, back - 3), at(120, back - 3), house)).toBeNull();
    expect(firstProjectileBlock(at(-120, back + 3), at(120, back + 3), house)).not.toBeNull();
  });

  it('passes over a fence, a chest and a Crystal Bed, and stops at a Cauldron and a Sawbench', () => {
    for (const kind of ['fence', 'barrel', 'crystal_bed']) expect(firstProjectileBlock(at(0, 60), at(0, -60), open(placed(kind))), kind).toBeNull();
    for (const kind of ['cauldron', 'sawbench', 'ore_mortar']) expect(firstProjectileBlock(at(8, 60), at(8, -60), open(placed(kind))), kind).not.toBeNull();
    expect(standingObjectObstacles('prop_cf_chest', 10, 10)[0]!.low).toBe(true);
    // A target for practice takes the arrow itself, however tall it is.
    expect(LOW_OBJECTS.has('prop_cf_archery_target')).toBe(false);
    expect(firstProjectileBlock(at(0, 60), at(0, -60), open(standingObjectObstacles('prop_cf_archery_target', 10, 10, true)))).toBeNull();
  });

  it('counts a box of the published map as tall', () => {
    expect(firstProjectileBlock(at(0, 60), at(0, -60), open([{ left: at(-4, 0).x, right: at(4, 0).x, top: at(0, -9).y, bottom: at(0, 0).y }]))).not.toBeNull();
  });

  it('measures a spell from shoe to shoe', () => {
    const wood = open([tree]), line = tree.bottom / U - 11 * 16;
    // Side by side with the trunk: their shoes stand behind its foot line, so it is between them.
    expect(shotObstructed(at(-40, line + 4), at(40, line + 4), wood)).toBe(true);
    // Both a step in front of it, or right behind it: nothing is between them.
    expect(shotObstructed(at(-40, line + 9), at(40, line + 9), wood)).toBe(false);
    const behind = tree.top / U - 11 * 16 + 6;
    expect(shotObstructed(at(-40, behind), at(40, behind), wood)).toBe(false);
    expect(anchorAbove(groundContact(at(3, 5)))).toEqual(at(3, 5));
  });
});
