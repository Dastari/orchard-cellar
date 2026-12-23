import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry } from '@orchard/sim';
import { compileEmissiveFrames } from './emissive.js';
import type { AssetSource, PaletteSource } from './types.js';
const palette: PaletteSource = { name: 'test', colors: {}, markerDefaults: {} };
const asset: AssetSource = { name: 'fire', category: 'props', size: [4, 2], anchor: [2, 1],
  sourcePalette: { f: '#ffa214', w: '#91533b', n: '#ffa215' }, emissiveColors: ['#ffa214'],
  frames: { burn: [['.ffw', 'fn..']], off: [['.www', 'ww..']] } };
describe('authored flame emission', () => {
  it('selects only exact flame colours and keeps off frames non-emissive', () => {
    expect(compileEmissiveFrames(asset, palette)).toEqual({ burn: [[0, 1, 2, 1, 0, 1]], off: [[]] });
    const ordinary = { ...asset }; delete ordinary.emissiveColors;
    expect(compileEmissiveFrames(ordinary, palette)).toBeUndefined();
    expect(() => compileEmissiveFrames({ ...asset, emissiveColors: ['orange'] }, palette)).toThrow('emissiveColors');
  });
  it('gives every piece that has styles a light of its own where its drawing shines', () => {
    // Without one the game lets it flicker like a torch, orange in every style.
    const dark = [...bootstrapContentRegistry().objects.values()].filter(({ components: { states, light, sprite } }) => states?.style !== undefined && light === undefined && sprite !== undefined
      && (JSON.parse(readFileSync(new URL(`../../../assets/props/${sprite.asset}.sprite.json`, import.meta.url), 'utf8')) as AssetSource).emissiveColors !== undefined);
    expect(dark.map(({ id }) => id)).toEqual([]);
  });
});
