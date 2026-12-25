import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry } from '@orchard/sim';
import { encodeFarmSnapshot } from '@orchard/sim/farm-snapshot';
import { TREE_ART_NAMES, VINE_ART } from '@orchard/engine/tree-art';
import { describe, expect, it } from 'vitest';
import { FARM_TENT, farmMiniaturePlan } from './farm-miniature-plan.js';

const registry = bootstrapContentRegistry();
const plan = (things: readonly (readonly [string, number, number])[]) => farmMiniaturePlan(encodeFarmSnapshot(things.map(([look, x, y]) => ({ look, x, y }))), registry);

describe('which drawings stand in the small picture of a farm', () => {
  it('keeps the tent marker for land with nothing on it but wild trees', () => {
    expect(plan([])).toBeNull();
    expect(plan([['resource:tree_oak/mature', 4, 7], ['resource:tree_spruce/small', 9, 7]])).toBeNull();
    expect(plan([['resource:tree_oak/mature', 4, 7], ['soil', 9, 7]])).not.toBeNull();
  });
  it('draws each thing with the art of the game at its own tile', () => {
    const { pieces, soil } = plan([['object:barn', 25, 7], ['crop:tomato/2', 3, 20], ['soil', 3, 20], ['resource:tree_apple/mature', 5, 14], ['resource:tree_apple/fruitless', 9, 14], ['resource:tree_oak/small', 12, 14], ['machine:mill/east', 19, 22]])!;
    expect(pieces).toContainEqual(expect.objectContaining({ asset: 'crop_cf_tomato', frame: 2, role: 'crop', x: 3, y: 20 }));
    expect(pieces).toContainEqual(expect.objectContaining({ role: 'building', x: 25, y: 7 }));
    expect(pieces).toContainEqual(expect.objectContaining({ asset: 'tree_cf_apple_fruiting', role: 'tree' }));
    expect(pieces).toContainEqual(expect.objectContaining({ asset: 'tree_cf_apple_mature', role: 'tree' }));
    expect(pieces.some(piece => piece.x === 19 && piece.y === 22 && piece.anchor !== undefined)).toBe(true);
    expect(pieces.some(piece => piece.x === FARM_TENT.x && piece.asset.includes('homestead_tent'))).toBe(true);
    expect([...soil]).toEqual([20 * 32 + 3]);
  });
  it('closes the land with a fence that is open at the gate, and joins fences to their neighbours', () => {
    const { pieces } = plan([['object:fence', 10, 10], ['object:fence', 11, 10]])!, edge = pieces.filter(({ role, y }) => role === 'fence' && y === 31);
    expect(edge).toHaveLength(31);
    expect(edge.some(({ x }) => x === 16)).toBe(false);
    const [west, east] = [10, 11].map(x => pieces.find(piece => piece.x === x && piece.y === 10)!);
    expect(west!.frame).not.toBe(east!.frame);
  });
  it('lies flat things down first and shows the rest from back to front', () => {
    const { pieces } = plan([['object:barn', 25, 20], ['machine:belt_straight/east', 20, 28], ['object:barn', 25, 10]])!;
    expect(pieces[0]!.role).toBe('flat');
    const standing = pieces.filter(({ role }) => role !== 'flat').map(({ y }) => y);
    expect(standing).toEqual([...standing].sort((a, b) => a - b));
  });
  it('knows a drawing for everything one can place, plant, dig or build on a farm', () => {
    const names = [...registry.objects.values()].filter(({ retired, components }) => retired !== true && components.placement !== undefined && components.sprite !== undefined).map(({ id }) => id);
    expect(names.length).toBeGreaterThan(20);
    for (const look of [...names, ...[...registry.resources.values()].filter(({ tags }) => tags.includes('tree')).map(({ id }) => `${id}/mature`)]) {
      const own = plan([['soil', 1, 1], [look, 20, 20]])!.pieces.filter(({ x, y }) => x === 20 && y === 20);
      expect(own, look).toHaveLength(1);
    }
  });
  it('draws every kind of tree in every stage, standing and chopped', () => {
    const trees = [...registry.resources.values()].filter(({ retired, visual }) => retired !== true && visual.kind === 'tree' && !VINE_ART.includes(visual.asset)).map(({ id }) => id);
    expect(trees.length).toBeGreaterThan(8);
    for (const tree of trees) {
      const drawn = ['mature', 'fruitless', 'medium', 'small', 'depleted', 'depleted_medium', 'depleted_small'].map(state =>
        plan([['soil', 1, 1], [`${tree}/${state}`, 20, 20]])!.pieces.find(({ x, y }) => x === 20 && y === 20)?.asset);
      const [mature, , ...others] = drawn;
      for (const asset of drawn.slice(1)) expect(TREE_ART_NAMES, tree).toContain(asset);
      expect(mature, tree).toMatch(/^(tree|resource)_cf_/u);
      expect(new Set([mature, ...others]).size, tree).toBe(6);
    }
  });
  it('draws a vine as it looks on this day of the year', () => {
    const vines = [...registry.resources.values()].filter(({ vine }) => vine !== undefined).map(({ id, visual }) => [id, visual.asset] as const);
    expect(vines.map(([, asset]) => asset).sort()).toEqual([...VINE_ART].sort());
    for (const [id, asset] of vines) {
      const drawn = JSON.parse(readFileSync(new URL(`../../assets/props/${asset}.sprite.json`, import.meta.url), 'utf8')) as { frames: Record<string, unknown> };
      for (const look of ['bare', 'bud', 'leaf', 'full', 'red', 'cut', 'small_bare', 'young_leaf']) {
        const piece = plan([['soil', 1, 1], [`${id}/${look}`, 20, 20]])!.pieces.find(({ x, y }) => x === 20 && y === 20);
        expect(piece, `${id}/${look}`).toMatchObject({ asset, animation: look, role: 'tree' }); expect(drawn.frames, look).toHaveProperty(look);
      }
    }
  });
  it('lights the tent and the first lamps, never more than three', () => {
    expect(plan([['soil', 0, 0]])!.lights).toEqual([{ x: 16, y: 7 }]);
    expect(plan([1, 5, 9, 13].map(x => ['object:standing_torch', x, 20] as const))!.lights).toHaveLength(3);
    expect(plan([['object:standing_torch/off', 3, 20]])!.lights).toHaveLength(1);
  });
  it('leaves out what it does not know', () => {
    expect(() => plan([['object:not_a_thing', 3, 3], ['resource:not_a_tree/mature', 4, 4], ['machine:not_a_machine/east', 5, 5], ['rail/east-west', 6, 6], ['comet/9', 7, 7]])).not.toThrow();
  });
});
