import { describe, expect, it } from 'vitest';
import { joinWardrobe } from './more.js';

const base = { schemaVersion: 2, pieces: { head_a: { slot: 'head' } }, layouts: [['idle_down:1']], maps: ['0'], sheets: { worn_head_a: { layout: 0, map: 0, cells: 1, size: 40 } } };
const part = { pieces: { body_b: { slot: 'body' } }, layouts: [['idle_down:2']], maps: ['0 1'], sheets: { worn_body_b: { layout: 0, map: 0, cells: 2, size: 40 } } };

describe('added wardrobe files', () => {
  it('keep pointing at their own frame lists and maps after the join', () => {
    const { catalogue, folders } = joinWardrobe(base, [part, { ...part, pieces: {}, layouts: [['idle_up:1']], maps: ['3'], sheets: { third: { layout: 0, map: 0, cells: 4, size: 40 } } }]);
    const at = (name: keyof typeof base.sheets) => [catalogue.layouts[catalogue.sheets[name].layout], catalogue.maps[catalogue.sheets[name].map]];
    expect(at('worn_head_a')).toEqual([['idle_down:1'], '0']);
    expect(at('worn_body_b' as never)).toEqual([['idle_down:2'], '0 1']);
    expect(at('third' as never)).toEqual([['idle_up:1'], '3']);
    expect(Object.keys(catalogue.pieces)).toEqual(['head_a', 'body_b']);
    expect(folders).toEqual({ worn_head_a: '', worn_body_b: 'more/', third: 'more/' });
    expect(base.layouts).toHaveLength(1);
  });
  it('are refused when a name is already taken', () => {
    expect(() => joinWardrobe(base, [{ ...part, pieces: { head_a: {} } }])).toThrow('head_a');
    expect(() => joinWardrobe(base, [part, { ...part, pieces: {} }])).toThrow('worn_body_b');
  });
});
