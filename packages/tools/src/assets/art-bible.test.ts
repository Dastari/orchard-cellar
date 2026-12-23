import { describe, expect, it } from 'vitest';
import { hidingFaults, isStandingThing, pictureFacts, rampFaults, vividFaults } from './art-bible.js';

const picture = (...pixels: readonly (readonly [number, number, number, number])[]) => ({ rgba: Uint8Array.from(pixels.flat()) });

describe('art bible checks', () => {
  it('allows solid pixels, clear pixels and the ground shadow, and counts every other alpha', () => {
    expect(pictureFacts(picture([90, 80, 70, 255], [0, 0, 0, 0], [0, 0, 0, 0x64]))).toEqual({ solid: 1, partial: 0, black: 0, vivid: 0 });
    expect(pictureFacts(picture([0, 0, 0, 0x65], [40, 0, 0, 0x64], [9, 9, 9, 254])).partial).toBe(3);
  });

  it('counts pure black and the share of vivid colour', () => {
    const facts = pictureFacts(picture([0, 0, 0, 255], [230, 40, 40, 255], [122, 63, 44, 255], [150, 147, 143, 255]));
    expect(facts.black).toBe(1);
    expect(facts.vivid).toBe(0.25);
  });

  it('looks for vivid colour only on standing things', () => {
    expect(['building_cf_barn', 'prop_cf_join_hedge'].map(name => isStandingThing('structures', name))).toEqual([true, true]);
    expect(isStandingThing('nature', 'tree_cf_oak_mature')).toBe(true);
    expect([['nature', 'nature_cf_flower_01'], ['village', 'nature_village_rock_a'], ['structures', 'prop_cf_willow_bank_3'], ['icons', 'icon_food_cake'], ['ui', 'ui_cf_button']]
      .some(([folder, name]) => isStandingThing(folder!, name!))).toBe(false);
  });

  it('refuses a new vivid picture and asks for a mended one to leave the list', () => {
    const list = { vivid: ['old_tree', 'mended_tree', 'gone_tree'], vividOnPurpose: { kiln: 'fire' }, hides: [] };
    const result = vividFaults(new Map([['old_tree', 0.5], ['mended_tree', 0.08], ['kiln', 0.4], ['new_tree', 0.16], ['at_the_limit', 0.15]]), list);
    expect(result.faults).toEqual(['new_tree: 16 % vivid colour; at most 15 % for standing things']);
    expect(result.mended).toEqual(['mended_tree', 'gone_tree']);
  });

  it('refuses a new thing that covers a whole player without saying so and lets a mended one leave the list', () => {
    const result = hidingFaults(new Map([['old_barn', { at: [0, -40] }], ['new_barn', { at: [-3, -42] }]]), { vivid: [], vividOnPurpose: {}, hides: ['old_barn', 'mended_barn'] });
    expect(result.faults).toEqual(['new_barn: it covers a whole player at -3, -42; state the part above as an `under` area in content/object-bounds.json']);
    expect(result.mended).toEqual(['mended_barn']);
  });

  it('wants ramps of 5 to 8 steps that get lighter', () => {
    const good = ['#1c0d18', '#38191f', '#58291f', '#7a3f2c', '#a05e3e'];
    expect(rampFaults({ GOOD: { use: '', steps: good } })).toEqual([]);
    expect(rampFaults({ SHORT: { use: '', steps: good.slice(1) }, FALLS: { use: '', steps: [...good].reverse() }, WORD: { use: '', steps: ['red', ...good] } })).toHaveLength(3);
  });
});
