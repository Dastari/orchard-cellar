import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, playerHitboxBounds, runtimeRecipeIdsUnlockedByBook } from './index.js';
import { homesteadBuildDefinitions, homesteadBuildFootprintTiles } from './homestead-build.js';
import { placedObjectObstacles } from './object-bounds.js';
import { recipeIngredientStacks } from './recipes.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';

const registry = bootstrapContentRegistry();
/** Guild-D4: what the owner has said yes to. */
const MATERIALS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  garden_wall: { cut_stone: 3, sand: 1 },
  hedge: { stick: 3, hedge_cutting: 1 },
  garden_bench: { cut_stone: 4 }, garden_bench_side: { cut_stone: 4 },
  garden_urn: { clay: 3, cut_stone: 1 },
  garden_rose_arch_red: { stick: 4, iron_rod: 2, rope: 1 }, garden_rose_arch_white: { stick: 4, iron_rod: 2, rope: 1 },
  garden_pavilion: { cut_stone: 16, timber_frame: 6, plank: 8, nails: 12 },
  // More than twice as high as the pale one, so twice the stone and sand.
  old_stone_wall: { cut_stone: 6, sand: 2 },
};
const pieces = Object.keys(MATERIALS), place = (kind: string, tileX: number, tileY: number) => ({ kind, definitionId: `object:${kind}`, tileX, tileY, open: false });
const SIGNS: Readonly<Record<string, string>> = { '#': 'garden_wall', D: 'old_stone_wall', h: 'hedge', a: 'garden_rose_arch_red', p: 'garden_pavilion', b: 'garden_bench', s: 'garden_bench_side', u: 'garden_urn' };

/** Every place, in pixels, that a player can walk to on a farm with these things: one number for each separate piece of ground. */
function ground(rows: readonly string[]) {
  const width = rows[0]!.length * 16, height = rows.length * 16, free = new Uint8Array(width * height).fill(1), region = new Int32Array(width * height), feet = playerHitboxBounds({ x: 0, y: 0 }), px = (value: number) => value / FIXED_UNITS_PER_PIXEL;
  const things = rows.flatMap((row, tileY) => [...row].flatMap((sign, tileX) => (sign === '.' ? [] : [place(SIGNS[sign]!, tileX, tileY)])));
  for (const box of placedObjectObstacles(registry, things).flat()) {
    const left = Math.floor(px(box.left - feet.right)) + 1, right = Math.ceil(px(box.right + 1 - feet.left)) - 1, top = Math.floor(px(box.top - feet.bottom)) + 1, bottom = Math.ceil(px(box.bottom + 1 - feet.top)) - 1;
    for (let y = Math.max(0, top); y <= Math.min(height - 1, bottom); y += 1) for (let x = Math.max(0, left); x <= Math.min(width - 1, right); x += 1) free[y * width + x] = 0;
  }
  let regions = 0;
  for (let start = 0; start < free.length; start += 1) {
    if (!free[start] || region[start]) continue;
    const queue = [start]; region[start] = regions += 1;
    while (queue.length > 0) {
      const at = queue.pop()!, x = at % width;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) if (next >= 0 && next < free.length && free[next] && !region[next]) { region[next] = regions; queue.push(next); }
    }
  }
  return { regions, at: (tileX: number, tileY: number) => region[(tileY * 16 + 14) * width + tileX * 16 + 8]! };
}

describe('garden pieces that players build', () => {
  it('cost what the owner has decided, and nobody can sell them on at a gain', () => {
    for (const id of pieces) {
      const recipe = registry.compiled.recipes[id]!, stacks = recipeIngredientStacks(recipe), worth = stacks.reduce((sum, { itemKind, quantity }) => sum + quantity * registry.items.get(`item:${itemKind}`)!.economy.sell, 0);
      expect(Object.fromEntries(stacks.map(({ itemKind, quantity }) => [itemKind, quantity])), id).toEqual(MATERIALS[id]);
      expect(recipe.output, id).toEqual({ itemKind: id, quantity: 1 });
      expect(registry.items.get(`item:${id}`)!.economy.sell, id).toBeLessThan(worth);
    }
  });

  it('are learned from one book that the furnisher sells', () => {
    expect([...runtimeRecipeIdsUnlockedByBook(registry, 'garden_plans')].sort()).toEqual([...pieces].sort());
    expect(registry.shops.get('shop:willow_furnisher')!.offers.map(({ item }) => item)).toContain('item:garden_plans');
  });

  it('hedge cuttings are sold by the farmer and the storekeeper and fall from a spruce', () => {
    for (const shop of ['shop:farmer_supplies', 'shop:willow_storekeeper'] as const) expect(registry.shops.get(shop)!.offers.map(({ item }) => item)).toContain('item:hedge_cutting');
    expect(JSON.stringify(registry.loots.get('loot:resource_tree_spruce'))).toContain('item:hedge_cutting');
  });

  it('stand on a farm with as much ground as they need', () => {
    const builds = homesteadBuildDefinitions(registry), room = (id: string) => homesteadBuildFootprintTiles(builds.get(id)!, 10, 10).map(({ tileX, tileY }) => [tileX, tileY]);
    for (const id of pieces) expect(builds.get(id)?.minimumSizeTier, id).toBe(0);
    expect(room('garden_bench')).toEqual([[9, 10], [10, 10], [11, 10]]);
    expect(room('garden_bench_side')).toEqual([[10, 9], [10, 10]]);
    expect(room('garden_pavilion')).toHaveLength(20);
  });

  it.each(['#', 'D', 'h'])('a closed ring of %s keeps everybody out, straight and on a slant, and nobody gets stuck beside it', sign => {
    const ring = ['............', '...xxxx.....', '..x....x....', '.x......x...', '.x......x...', '.x......xxx.', '.x........x.', '.xxxxxxxxxx.', '............'].map(row => row.replaceAll('x', sign));
    // A hedge joins at its sides only, so its corners need the tile between.
    const rows = sign === 'h' ? ['............', '.hhhhhhhh...', '.h......h...', '.h......h...', '.h......hhh.', '.h........h.', '.hhhhhhhhhh.', '............'] : ring;
    const map = ground(rows);
    expect(map.regions).toBe(2);
    expect(map.at(4, 4)).not.toBe(map.at(0, 0));
  });

  it('one walks under the arch and into the pavilion, and round the columns', () => {
    const arch = ground(['..h...', '..h...', '.....', 'hha.hh'].map(row => row.padEnd(9, '.')));
    expect(arch.regions).toBe(1);
    const gate = ground(['.........', '.........', 'hhh.a.hhh', '.........', '.........']);
    expect(gate.at(4, 1)).toBe(gate.at(4, 4));
    const pavilion = ground(['.........', '.........', '.........', '.........', '....p....', '.........']);
    expect(pavilion.regions).toBe(1);
    expect(pavilion.at(4, 3)).toBe(pavilion.at(0, 0));
    // The front columns and the ones two rows further back.
    expect(placedObjectObstacles(registry, [place('garden_pavilion', 4, 4)])[0]).toHaveLength(8);
  });

  it('bench and urn block their own feet only', () => {
    const map = ground(['........', '..b..u..', '........', '..s.....', '........']);
    expect(map.regions).toBe(1);
    expect(placedObjectObstacles(registry, [place('garden_bench', 2, 1), place('garden_urn', 5, 1)]).map(boxes => boxes.length)).toEqual([1, 1]);
  });
});
