import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES } from '@orchard/engine/terrain-sampling';
import { chartPixels, mapInstruments } from './exploration-map.js';
import { Exploration } from './exploration.js';
import recipes from '../../assets/content/recipes.json' with { type: 'json' };
import items from '../../assets/content/items.json' with { type: 'json' };

describe('field map', () => {
  it('crafts a compass, then combines it with coal and leather at the workbench', () => {
    const copper = 'item:copper_bar';
    for (const [id, pattern] of [
      ['compass', [[null, 'item:iron_piece', null], [copper, 'item:coal', copper], [null, copper, null]]],
      ['field_map', [['item:compass', 'item:coal'], ['item:leather', 'item:leather']]],
    ] as const) {
      expect(items.find(i => i.id === 'item:' + id)?.maxStack).toBe(1);
      expect(recipes.find(r => r.id === 'recipe:' + id)).toMatchObject({
        stationRequirement: { objectTag: 'station.workbench' }, output: { item: 'item:' + id, count: 1 },
        recipeKind: 'shaped', pattern,
      });
    }
  });
  it('requires the finished map and never opens for the crafting ingredient', () => {
    const compass = { itemKind: 'compass', quantity: 1 };
    expect(mapInstruments([])).toEqual({ compass: false, fieldMap: false, smokedGlass: false });
    expect(mapInstruments([{ itemKind: 'field_map', quantity: 0 }, compass])).toEqual({ compass: true, fieldMap: false, smokedGlass: false });
    expect(mapInstruments([{ itemKind: 'smoked_glass', quantity: 1 }])).toEqual({ compass: false, fieldMap: false, smokedGlass: true });
    expect(mapInstruments([compass, { itemKind: 'field_map', quantity: 1 }])).toEqual({ compass: true, fieldMap: true, smokedGlass: false });
  });
  it('renders only remembered tiles and buildings, leaving unseen parchment transparent', () => {
    const memory = new Exploration(32,32);
    const page = memory.page(0);
    page.set([0,1,254,255,0]);
    memory.restore(0,page);
    const pixels = new Uint8ClampedArray(page.length*4);
    expect(chartPixels(memory.cells,pixels)).toBe(3);
    expect([3,7,11,15,19].map(i=>pixels[i])).toEqual([0,255,255,255,0]);
    expect(memory.dirty.size).toBe(0);
  });
  it('inks a shore only between two places one has seen, and never one that a map would give away', () => {
    const sea = 1 + SURVIVAL_BIOMES.indexOf('water'), grass = 1 + SURVIVAL_BIOMES.indexOf('forest'), draw = (row: readonly number[]) => { const pixels = new Uint8ClampedArray(row.length * 12); chartPixels(new Uint8Array([...row, ...row, ...row]), pixels, row.length);
      return row.map((_, x) => [...pixels.slice(4 * (row.length + x), 4 * (row.length + x) + 3)].join()); };
    const met = draw([grass, grass, grass, sea, sea, sea]), alone = draw([grass, grass, grass, 0, 0, 0]), land = draw(Array(6).fill(grass)), deep = draw(Array(6).fill(sea));
    expect(met[2]).not.toBe(land[2]); expect(met[3]).not.toBe(deep[3]); expect(alone[2]).toBe(land[2]);
  });
});
