import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { crownOpacity, SOLID_TRUNK_ROWS, TREE_ART_NAMES, treeArtName, treeVariantFrame } from './tree-art.js';

interface Sprite { readonly size: readonly [number, number]; readonly anchor: readonly [number, number]; readonly frames: Readonly<Record<string, readonly (readonly string[])[]>>; readonly sourcePalette: Readonly<Record<string, string>> }
const path = (name: string): URL => new URL(`../../assets/${name.startsWith('resource_') ? 'props' : 'trees'}/${name}.sprite.json`, import.meta.url);
const sprite = (name: string): Sprite => JSON.parse(readFileSync(path(name), 'utf8')) as Sprite;
const loaded = (name: string): LoadedAsset => {
  const { size: [width, height], anchor, frames } = sprite(name), frame = { x: 0, y: 0, width, height, durationTicks: 1 };
  return { name, anchor, metadata: { animations: { base: [frame] }, states: Object.fromEntries(Object.keys(frames).map(key => [key, frame])) } } as unknown as LoadedAsset;
};

describe('trees at every stage', () => {
  it('gives every kind that can be chopped its own picture for each stage and each stump', () => {
    const trees = [...bootstrapContentRegistry().resources.values()].filter(({ visual }) => visual.kind === 'tree');
    expect(trees.length).toBeGreaterThanOrEqual(12);
    for (const { runtimeKind, visual } of trees) {
      expect(visual.states, runtimeKind).toEqual({
        small: [treeArtName(runtimeKind, 'small'), 1000], medium: [treeArtName(runtimeKind, 'medium'), 1000],
        depletedSmall: [treeArtName(runtimeKind, 'small', true), 1000], depletedMedium: [treeArtName(runtimeKind, 'medium', true), 1000],
        depleted: [treeArtName(runtimeKind, 'big', true), 1000],
      });
      if (runtimeKind !== 'tree') expect(visual.states!.small![0]).toContain(runtimeKind.replace('tree_', ''));
    }
    for (const name of TREE_ART_NAMES) expect(existsSync(path(name)), name).toBe(true);
  });

  it('stands every stage of a kind on one foot, over the ground that it blocks', () => {
    for (const name of TREE_ART_NAMES) {
      const { frames, anchor: [x, y], sourcePalette } = sprite(name);
      for (const [frame, [grid]] of Object.entries(frames)) {
        const solid = (row: string, at: number): boolean => row[at] !== undefined && row[at] !== '.' && sourcePalette[row[at]!]?.length === 7;
        const lowest = grid!.findLastIndex(row => Array.from(row).some((_, at) => solid(row, at)));
        // The roots end 3 to 5 rows above the lower edge of the tile, and the trunk is over the blocked middle.
        expect(y - lowest, `${name} ${frame}`).toBeGreaterThanOrEqual(2);
        expect(y - lowest, `${name} ${frame}`).toBeLessThanOrEqual(7);
        expect([-2, -1, 0, 1].some(dx => solid(grid![y - 7]!, x + dx)), `${name} ${frame}`).toBe(true);
      }
    }
  });

  it('grows the shape of its tile and keeps it at every stage', () => {
    const oak = loaded('tree_cf_oak_mature'), stump = loaded('tree_cf_oak_stump');
    const shapes = new Map<string, number>();
    for (let y = 0; y < 30; y += 1) for (let x = 0; x < 30; x += 1) {
      const shape = treeVariantFrame(oak, x, y);
      shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
      expect(treeVariantFrame(loaded(x % 2 ? 'tree_cf_oak_young' : 'tree_cf_oak_sapling'), x, y)).toBe(shape);
      expect(treeVariantFrame(stump, x, y)).toBe('base');
    }
    expect([...shapes.keys()].sort()).toEqual(['base', 'kind_2', 'kind_3']);
    for (const count of shapes.values()) expect(count).toBeGreaterThan(220);
  });
});

describe('the crown over a player', () => {
  const oak = loaded('tree_cf_oak_mature'), foot = { x: 100, y: 200 };
  it('is solid until they walk behind it, and clears step by step', () => {
    expect(crownOpacity(oak, foot, undefined)).toBe(1);
    expect(crownOpacity(oak, foot, { x: 100, y: 205 })).toBe(1);
    expect(crownOpacity(oak, foot, { x: 150, y: 170 })).toBe(1);
    expect(crownOpacity(oak, foot, { x: 100, y: 100 })).toBe(1);
    const walk = [44, 40, 36, 34, 30, 20, 0].map(dx => crownOpacity(oak, foot, { x: 100 + dx, y: 170 }));
    expect(walk).toEqual([...walk].sort((a, b) => b - a));
    expect(walk.at(-1)).toBeLessThan(0.5);
    expect(walk.some(value => value > 0.5 && value < 1)).toBe(true);
  });
  it('leaves what hides nobody alone', () => {
    for (const name of ['tree_cf_oak_sapling', 'tree_cf_oak_stump', 'tree_cf_palm_sapling']) {
      expect(crownOpacity(loaded(name), foot, { x: 100, y: 185 })).toBe(1);
    }
    expect(crownOpacity({ ...oak, name: 'building_cf_barn' }, foot, { x: 100, y: 170 })).toBe(1);
    expect(SOLID_TRUNK_ROWS).toBeGreaterThan(7);
  });
});
