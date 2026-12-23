import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { connectedObjectResolvedFrame } from '@orchard/sim/connected-objects';
import { hexToRgba } from './png.js';
import type { AssetSource } from './types.js';

const EAST = 2, WEST = 8, MASKS = Array.from({ length: 16 }, (_, mask) => mask);
const load = (name: string) => JSON.parse(readFileSync(new URL(`../../../assets/props/${name}.sprite.json`, import.meta.url), 'utf8')) as AssetSource;
/** The picture as colours, without the shadow on the ground. */
const colours = (asset: AssetSource, frame: number) => asset.frames.base![frame]!.map(row => [...row].map(symbol => {
  const hex = symbol === '.' ? undefined : asset.sourcePalette![symbol]!;
  return hex === undefined || hexToRgba(hex)[3] !== 255 ? '' : hex;
}));
const joined = (family: string, mask: number) => {
  const { assetId, frame } = connectedObjectResolvedFrame(family, mask)!;
  return { asset: load(assetId), frame };
};

it.each(['wood_fence', 'wood_small_fence', 'white_fence', 'stone_fence', 'stone_large_fence', 'hedge'])('%s reaches the edge of the tile where a neighbour joins it, and only there', family => {
  const reach = (mask: number, column: number) => {
    const { asset, frame } = joined(family, mask);
    return colours(asset, frame).filter(row => row[asset.anchor[0] + column] !== '').length;
  };
  // The body of a hedge comes close to the edge by itself, so each join is compared with the same one without that arm.
  for (const [side, column] of [[EAST, 7], [WEST, -8]] as const) for (const mask of MASKS.filter(value => (value & side) !== 0)) {
    expect(reach(mask, column), `join ${mask}`).toBeGreaterThan(reach(mask ^ side, column));
  }
});

it('the fence of a farm and the wooden fence show the same picture for the same neighbours', () => {
  const farm = load('prop_cf_willow_boundary_wood_large_connected');
  for (const mask of MASKS) {
    const { asset, frame } = joined('wood_fence', mask);
    expect(colours(asset, frame), `join ${mask}`).toEqual(colours(farm, mask));
  }
});

it.each([['wood_fence', 'wood_large'], ['wood_small_fence', 'wood'], ['white_fence', 'picket'], ['stone_fence', 'stone'], ['stone_large_fence', 'stone_large'], ['hedge', 'hedge']])('%s and the single pieces of %s show the same picture for the same neighbours', (family, single) => {
  for (const mask of single === 'hedge' ? [1, 2, 3, 4, 5, 6, 8, 9, 10, 12] : MASKS) {
    const { asset, frame } = joined(family, mask);
    expect(colours(asset, frame), `join ${mask}`).toEqual(colours(load(`prop_cf_willow_boundary_${single}_${mask}`), 0));
  }
});
