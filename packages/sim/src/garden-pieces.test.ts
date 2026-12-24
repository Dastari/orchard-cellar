import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, movePlayer, playerHitboxBounds, positionCollides, runtimeRecipeIdsUnlockedByBook } from './index.js';
import { homesteadBuildDefinitions, homesteadBuildFootprintTiles } from './homestead-build.js';
import { openedGate, placedJoinTiles, placedObjectObstacles } from './object-bounds.js';
import { recipeIngredientStacks, recipeMatches } from './recipes.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from './state.js';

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
  garden_low_wall: { cut_stone: 3, sand: 1 }, old_stone_low_wall: { cut_stone: 3, coal: 1 },
  garden_gate: { cut_stone: 8, iron_rod: 6, lantern: 2 },
};
/** The low walls come three at a time. */
const OUTPUT: Readonly<Record<string, number>> = { garden_low_wall: 3, old_stone_low_wall: 3 };
const pieces = Object.keys(MATERIALS), place = (kind: string, tileX: number, tileY: number, open = false) => ({ kind, definitionId: `object:${kind}`, tileX, tileY, open, stateJson: open ? '{"open":true}' : '{}' });
const SIGNS: Readonly<Record<string, string>> = { '#': 'garden_wall', D: 'old_stone_wall', h: 'hedge', a: 'garden_rose_arch_red', p: 'garden_pavilion', b: 'garden_bench', s: 'garden_bench_side', u: 'garden_urn', w: 'garden_low_wall', d: 'old_stone_low_wall', G: 'garden_gate', O: 'garden_gate' };

/** Every place, in pixels, that a player can walk to on a farm with these things: one number for each separate piece of ground. */
function ground(rows: readonly string[]) {
  const width = rows[0]!.length * 16, height = rows.length * 16, free = new Uint8Array(width * height).fill(1), region = new Int32Array(width * height), feet = playerHitboxBounds({ x: 0, y: 0 }), px = (value: number) => value / FIXED_UNITS_PER_PIXEL;
  const things = rows.flatMap((row, tileY) => [...row].flatMap((sign, tileX) => (sign === '.' ? [] : [place(SIGNS[sign]!, tileX, tileY, sign === 'O')])));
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
      expect(recipe.output, id).toEqual({ itemKind: id, quantity: OUTPUT[id] ?? 1 });
      expect(registry.items.get(`item:${id}`)!.economy.sell * (OUTPUT[id] ?? 1), id).toBeLessThan(worth);
    }
  });

  it('the gate can be made in a grid although two lanterns do not stack', () => {
    const slot = (itemKind: string, quantity: number) => ({ itemKind, quantity }), rest = [null, null, null, null, null];
    expect(registry.items.get('item:lantern')!.maxStack).toBe(1);
    expect(recipeMatches(registry.compiled.recipes['garden_gate']!, [slot('cut_stone', 8), slot('iron_rod', 6), slot('lantern', 1), slot('lantern', 1), ...rest])).toBe(true);
    expect(recipeMatches(registry.compiled.recipes['garden_gate']!, [slot('cut_stone', 8), slot('iron_rod', 6), slot('lantern', 1), null, ...rest])).toBe(false);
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
    // The way through and a pier at each side.
    expect(room('garden_gate')).toEqual([[8, 10], [9, 10], [10, 10], [11, 10], [12, 10]]);
    expect(room('garden_low_wall')).toEqual([[10, 10]]);
  });

  it.each(['#', 'D', 'h', 'w', 'd'])('a closed ring of %s keeps everybody out, straight and on a slant, and nobody gets stuck beside it', sign => {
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

  it.each(['#', 'w'])('the gate fills the gap in a wall of %s: shut it keeps everybody out, open it lets them through', sign => {
    const garden = (gate: string) => ground(['...............', '.xxxxxxxxxxxxx.', '.x...........x.', '.x...........x.', '.x...........x.', '.x...........x.', '.xxxx..G..xxxx.', '...............', '...............'].map(row => row.replaceAll('x', sign).replace('G', gate)));
    const shut = garden('G'), open = garden('O');
    expect(shut.regions).toBe(2);
    expect(shut.at(7, 4)).not.toBe(shut.at(7, 8));
    expect(open.regions).toBe(1);
  });

  it('a low wall runs on from a tall one and closes a ring with it', () => {
    for (const [tall, low] of [['#', 'w'], ['D', 'd']] as const) {
      const map = ground(['..........', '.tttttttt.', '.t......t.', '.l......l.', '.l......l.', '.llllllll.', '..........'].map(row => row.replaceAll('t', tall).replaceAll('l', low)));
      expect(map.regions, tall).toBe(2);
    }
  });

  it('an open gate still stands on its piers and leaves, and joins the walls from its piers', () => {
    const shut = place('garden_gate', 6, 4), open = openedGate(registry, shut)!;
    expect(open).toMatchObject({ open: true, stateJson: '{"open":true}' });
    expect(placedJoinTiles(registry, shut).map(({ tileX, tileY }) => [tileX, tileY])).toEqual([[6, 4], [4, 4], [8, 4]]);
    expect(openedGate(registry, place('garden_wall', 3, 4))).toBeNull();
    const boxes = placedObjectObstacles(registry, [open])[0]!, middle = (6 * 16 + 8) * FIXED_UNITS_PER_PIXEL;
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.some(({ left, right }) => left <= middle && right >= middle)).toBe(false);
    // The wall beside a pier reaches for it.
    const alone = placedObjectObstacles(registry, [place('garden_wall', 3, 4)])[0], joined = placedObjectObstacles(registry, [place('garden_wall', 3, 4), shut])[0];
    expect(joined).not.toEqual(alone);
  });

  it('whoever stands in the gate when it shuts can walk out, to either side', () => {
    const map = { width: 14, height: 10, blocked: new Uint8Array(140), obstacles: placedObjectObstacles(registry, [place('garden_gate', 6, 4)]).flat() };
    let caught = 0;
    for (let x = 5 * 16; x < 8 * 16; x += 4) for (let y = 4 * 16; y < 5 * 16 + 14; y += 1) {
      const position = { x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL };
      if (!positionCollides(position, map)) continue;
      // Not where one cannot be while it is open.
      if (positionCollides(position, { ...map, obstacles: placedObjectObstacles(registry, [place('garden_gate', 6, 4, true)]).flat() })) continue;
      caught += 1;
      const ways = (['up', 'down'] as const).filter(direction => {
        let player = { position, facing: direction, moving: false, location: 'estate' } as Parameters<typeof movePlayer>[0];
        for (let step = 0; step < 40; step += 1) player = movePlayer(player, direction, map);
        return !positionCollides(player.position, map) && Math.abs(player.position.y - position.y) > TILE_SIZE_FIXED;
      });
      expect(ways.length, `${x}:${y}`).toBeGreaterThan(0);
    }
    expect(caught).toBeGreaterThan(0);
  });

  it('bench and urn block their own feet only', () => {
    const map = ground(['........', '..b..u..', '........', '..s.....', '........']);
    expect(map.regions).toBe(1);
    expect(placedObjectObstacles(registry, [place('garden_bench', 2, 1), place('garden_urn', 5, 1)]).map(boxes => boxes.length)).toEqual([1, 1]);
  });
});
