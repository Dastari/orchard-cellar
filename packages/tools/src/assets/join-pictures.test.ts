import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { connectedObjectResolvedFrame } from '@orchard/sim/connected-objects';
import tilesets from '../../../assets/content/tilesets.json' with { type: 'json' };
import { WALLS, wallFamilies } from '../garden-walls.js';
import { hexToRgba } from './png.js';
import type { AssetSource } from './types.js';

interface Role { readonly frame: { readonly assetId: string; readonly frame: number }; readonly variants: readonly { readonly assetId: string; readonly frame: number; readonly weight: number }[] }
const catalogue = tilesets.flatMap(({ ruleCatalogue }) => (ruleCatalogue?.families ?? []) as { id: string; roles: Record<string, Role> }[]);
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

it.each(['wood_fence', 'wood_small_fence', 'white_fence', 'stone_fence', 'stone_large_fence', 'hedge', 'garden_wall', 'garden_wall_ivy', 'garden_wall_pier', 'garden_wall_pier_lamp', 'garden_wall_gate_pier'])('%s reaches the edge of the tile where a neighbour joins it, and only there', family => {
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

const GARDEN = Object.values(WALLS).flat(), sheets = new Map(GARDEN.map(({ asset }) => [asset, load(asset)]));
/** Every picture of a family for these neighbours, the variants too. */
const pictures = (family: string, mask: number) => {
  const role = catalogue.find(entry => entry.id === family)!.roles[`mask_${mask}`]!;
  return [role.frame, ...role.variants].map(({ assetId, frame }) => ({ asset: sheets.get(assetId)!, frame }));
};
/** Heights at which a picture is drawn in one column of the tile, from its foot line. */
const heights = ({ asset, frame }: { asset: AssetSource; frame: number }, column: number) => colours(asset, frame).flatMap((row, y) => (row[asset.anchor[0] + column] === '' ? [] : [y - asset.anchor[1]]));

it('the rules of the garden walls are the ones the tool writes', () => {
  const ids = GARDEN.map(({ family }) => family);
  expect(catalogue.filter(({ id }) => ids.includes(id))).toEqual(Object.values(WALLS).flatMap(wallFamilies));
  for (const { family, asset } of GARDEN) expect(new Set(MASKS.flatMap(mask => pictures(family, mask).map(({ frame }) => frame))).size, family).toBe(sheets.get(asset)!.frames.base!.length);
  // The number that chooses a picture is a multiple of 8 on every tile.
  for (const { family } of GARDEN) for (const mask of [EAST | WEST, 5]) {
    const role = catalogue.find(entry => entry.id === family)!.roles[`mask_${mask}`]!;
    if (role.variants.length > 0) expect(role.variants.reduce((sum, { weight }) => sum + weight, 0) % 2, `${family} ${mask}`).toBe(1);
  }
});

it('a garden wall meets its neighbour at the edge of the tile at the same height, whatever the two are', () => {
  const plain = heights(pictures('garden_wall', EAST | WEST)[0]!, 7);
  // The coping is 41 high; leaves and the cap of a pier may add to it, but leave no hole.
  expect(plain.length).toBeGreaterThan(44);
  for (const { family } of GARDEN) for (const mask of MASKS) for (const picture of pictures(family, mask)) for (const [side, column] of [[EAST, 7], [WEST, -8]] as const) {
    if ((mask & side) === 0) continue;
    const drawn = heights(picture, column);
    expect(plain.filter(y => !drawn.includes(y)), `${family} ${mask}`).toEqual([]);
    if (family === 'garden_wall' && (mask & 4) === 0) expect(drawn, `${mask}`).toEqual(plain);
  }
});

it('a lamp on a pier changes nothing but the lamp when it burns', () => {
  for (const name of ['prop_garden_wall_pier_lamp', 'prop_garden_wall_gate_pier']) {
    const asset = sheets.get(name)!;
    for (const mask of MASKS) {
      const off = asset.frames.base![mask]!, on = asset.frames.on![mask]!;
      const changed = off.reduce((sum, row, y) => sum + [...row].filter((symbol, x) => symbol !== on[y]![x]).length, 0);
      expect(changed, `${name} ${mask}`).toBeGreaterThan(0);
      expect(changed, `${name} ${mask}`).toBeLessThan(40);
    }
  }
});
