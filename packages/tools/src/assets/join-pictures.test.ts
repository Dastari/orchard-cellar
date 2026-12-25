import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { connectedObjectResolvedFrame, JOIN_MASKS } from '@orchard/sim/connected-objects';
import tilesets from '../../../assets/content/tilesets.json' with { type: 'json' };
import { RUNS, WALL_FAMILIES, WALLS, wallFamilies } from '../garden-walls.js';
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

it.each(['wood_fence', 'wood_small_fence', 'white_fence', 'stone_fence', 'stone_large_fence', 'hedge', ...WALL_FAMILIES])('%s reaches the edge of the tile where a neighbour joins it, and only there', family => {
  const reach = (mask: number, column: number) => {
    const { asset, frame } = joined(family, mask);
    return colours(asset, frame).filter(row => row[asset.anchor[0] + column] !== '').length;
  };
  // The body of a hedge comes close to the edge by itself, so each join is compared with the same one without that arm.
  for (const [side, column] of [[EAST, 7], [WEST, -8]] as const) for (const mask of MASKS.filter(value => (value & side) !== 0)) {
    // The pier of a thick stone wall is as wide as its tile, joined or not.
    if (/^(old_stone|fortress|palace)(_high)?_wall_pier/u.test(family)) expect(reach(mask, column), `join ${mask}`).toBeGreaterThanOrEqual(reach(mask ^ side, column));
    else expect(reach(mask, column), `join ${mask}`).toBeGreaterThan(reach(mask ^ side, column));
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

const sheets = new Map(WALL_FAMILIES.map(family => [family, load(`prop_${family}`)]));
const rules = tilesets.flatMap(({ ruleCatalogue }) => (ruleCatalogue?.families ?? []) as { id: string; sheet?: { runs: { mask: number; weights: number[] }[] } }[]).filter(({ id }) => WALL_FAMILIES.includes(id));
/** Where a wall runs on to the south, the next tile paints the foot of it. */
const SOUTH = 4, FOOT = 8;
const NORTH_EAST = 16, SOUTH_EAST = 32, SOUTH_WEST = 64, NORTH_WEST = 128;
/** Every picture of a family for these neighbours. The number that chooses one is a multiple of 8 on every tile. */
const pictures = (family: string, mask: number) => [...new Set(Array.from({ length: 64 }, (_, tile) => connectedObjectResolvedFrame(family, mask, undefined, tile * 8)!.frame))];
/** Heights at which a picture is drawn in one column of the tile, from its foot line. */
const heights = (asset: AssetSource, frame: number, column: number) => colours(asset, frame).flatMap((row, y) => (row[asset.anchor[0] + column] === '' ? [] : [y - asset.anchor[1]]));

it('the rules of the stone walls are the ones the tool writes, and every picture of a sheet is used', () => {
  expect(rules).toEqual(Object.values(WALLS).flatMap(wallFamilies));
  expect(JOIN_MASKS).toHaveLength(47);
  for (const family of WALL_FAMILIES) {
    const used = new Set(JOIN_MASKS.flatMap(mask => pictures(family, mask)));
    expect(used.size, family).toBe(sheets.get(family)!.frames.base!.length);
  }
});

it.each(Object.entries(WALLS))('%s meets its neighbour at the edge of the tile at the same height, whatever the two are', (_, wall) => {
  const families = Object.keys(wall.families), plain = families[0]!, own = sheets.get(plain)!;
  // A slanted wall crosses the edge of its tile half a tile higher or lower than a straight one.
  const ways = [[2, 8, 0], [NORTH_EAST, SOUTH_WEST, -8], [SOUTH_EAST, NORTH_WEST, 8]] as const;
  for (const [east, west, shift] of ways) {
    const run = RUNS.indexOf((east | west) as typeof RUNS[number]), mask = RUNS[run]!;
    const eastEdge = heights(own, connectedObjectResolvedFrame(plain, mask)!.frame, 7), westEdge = heights(own, connectedObjectResolvedFrame(plain, mask)!.frame, -8);
    expect(eastEdge.length).toBeGreaterThan(15);
    // The next column of the same wall lies in the next tile.
    expect(Math.abs(Math.min(...eastEdge) - shift - (Math.min(...westEdge) + shift)), `${mask}`).toBeLessThanOrEqual(1);
    for (const family of families) for (const other of JOIN_MASKS) for (const [side, column, edge] of [[east, 7, eastEdge], [west, -8, westEdge]] as const) {
      if ((other & side) === 0) continue;
      if (/^(fortress|palace)_.*_broken$/u.test(family)) {
        // The ruin of a stone wall is lower than the wall. It has no gap under its broken edge but the ground before the stones that fell, and stands on the same foot.
        for (const frame of pictures(family, other)) {
          const drawn = heights(sheets.get(family)!, frame, column), foot = Math.max(...drawn);
          const sameSide = other & (side === east ? 2 | NORTH_EAST | SOUTH_EAST : 8 | NORTH_WEST | SOUTH_WEST);
          if (sameSide === side) expect(drawn.length, `${family} ${other}`).toBeGreaterThan(foot - Math.min(...drawn) - 5);
          if ((other & SOUTH) === 0 && sameSide === side) expect(Math.abs(foot - Math.max(...edge)), `${family} ${other}`).toBeLessThanOrEqual(10);
        }
        continue;
      }
      const missing = pictures(family, other).filter(frame => { const drawn = new Set(heights(sheets.get(family)!, frame, column)); return edge.some(y => !drawn.has(y) && ((other & SOUTH) === 0 || y < -FOOT)); });
      expect(missing, `${family} ${other}`).toEqual([]);
    }
  }
});

it('a lamp on a pier changes nothing but the lamp when it burns', () => {
  for (const name of ['garden_wall_pier_lamp', 'garden_wall_gate_pier', 'old_stone_wall_pier_lamp']) {
    const asset = sheets.get(name)!;
    for (const [place, mask] of JOIN_MASKS.entries()) {
      const off = asset.frames.base![place]!, on = asset.frames.on![place]!;
      const changed = off.reduce((sum, row, y) => sum + [...row].filter((symbol, x) => symbol !== on[y]![x]).length, 0);
      expect(changed, `${name} ${mask}`).toBeGreaterThan(0);
      expect(changed, `${name} ${mask}`).toBeLessThan(40);
    }
  }
});
