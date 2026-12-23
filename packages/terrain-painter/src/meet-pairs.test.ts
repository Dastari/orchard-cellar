import { describe, expect, it } from 'vitest';
import { PAIRS, proof } from './ground/meet-proof.mjs';
import { LAND_GROUNDS, LAND_NAMES, LAND_PATHS, LAND_TABLE, LAND_WATERS, meetLands, settledLand, tileLand } from './index.js';

describe('table of lands', () => {
  it('names only grounds, waters and paths the painter knows', () => {
    const wrong = LAND_NAMES.flatMap(land => {
      const row = LAND_TABLE[land]!, grounds = row.grounds.map(one => one[0]), waters = row.waters.map(one => one[0]);
      return [
        ...[...grounds, ...Object.values(row.bank), ...row.first].filter(name => !LAND_GROUNDS.includes(name)),
        ...[...waters, ...Object.keys(row.bank).filter(name => name !== 'any')].filter(name => !LAND_WATERS.includes(name)),
        ...row.paths.map(one => one[0]).filter(name => !LAND_PATHS.includes(name)),
        ...row.first.filter(name => !grounds.includes(name)),
      ].map(name => `${land}:${name}`);
    });
    expect(wrong).toEqual([]);
  });

  it('gives every land a ground, a path, a water and a rock, and shares that add up', () => {
    for (const land of LAND_NAMES) {
      const row = LAND_TABLE[land]!;
      for (const list of [row.grounds, row.paths, row.waters, row.rocks]) expect(list.length, land).toBeGreaterThan(0);
      expect(row.grounds.reduce((sum, one) => sum + one[2], 0), land).toBeCloseTo(1);
      if (row.trees.length > 0) expect(row.trees.reduce((sum, one) => sum + one[1], 0), land).toBeCloseTo(1);
    }
  });
});

describe('lands that meet', () => {
  it.each(PAIRS.map((names, seed) => [names.join(' and '), names, seed] as const))('%s leave no hole, no straight edge and no false water', (_, names, seed) => {
    const found = proof(names, seed);
    expect([found.holes, found.wrong]).toEqual([0, 0]);
    expect(found.straight).toBeLessThan(48);
    expect(found.off).toBeLessThanOrEqual(6);
    expect(found.shares).toBeLessThan(1e-9);
  });

  it('thins out evenly over the belt, and has a hard edge where the belt is 0', () => {
    const share = (belt: number, x: number): number => {
      const met = meetLands({ land: at => at < 0 ? 'green' : 'snow', belt: () => belt });
      let snow = 0;
      for (let y = 0; y < 600; y++) if (met.tile(x, y).land === 'snow') snow++;
      return snow / 600;
    };
    expect([share(0, -1), share(0, 0), share(6, -4), share(6, 3)]).toEqual([0, 1, 0, 1]);
    const across = [-3, -2, -1, 0, 1, 2].map(x => share(6, x));
    expect(across).toEqual([...across].sort((a, b) => a - b));
    [1 / 12, 3 / 12, 5 / 12, 7 / 12, 9 / 12, 11 / 12].forEach((asked, i) => expect(Math.abs(across[i]! - asked)).toBeLessThan(0.08));
  });

  it('leaves no land alone on a single tile of a belt, but keeps one that was set by hand', () => {
    const side = 60, met = meetLands({ land: x => x < side / 2 ? 'swamp' : 'snow', belt: () => 8 });
    const lone = (of: (x: number, y: number) => string): number => {
      let count = 0;
      for (let y = 0; y < 400; y++) for (let x = side / 2 - 4; x < side / 2 + 4; x++) {
        if ([[0, -1], [1, 0], [0, 1], [-1, 0]].every(([a, b]) => of(x + a!, y + b!) !== of(x, y))) count++;
      }
      return count;
    };
    expect(lone((x, y) => tileLand(met.mix(x, y), x, y))).toBeGreaterThan(20);
    expect(lone((x, y) => met.tile(x, y).land)).toBeLessThan(3);
    const spot = meetLands({ land: (x, y) => x === 3 && y === 3 ? 'snow' : 'swamp', belt: () => 0 });
    expect([spot.tile(3, 3).land, spot.tile(2, 3).land]).toEqual(['snow', 'swamp']);
  });

  it('lets lava make its own bank in every land', () => {
    const lava = (x: number, y: number): boolean => x === 5 && y < 6 || x === 6 && y === 6;
    for (const land of LAND_NAMES) {
      const met = meetLands({ land: () => land, water: (x, y) => lava(x, y) ? 'lava' : null });
      for (let y = 0; y < 9; y++) for (let x = 2; x < 10; x++) {
        const near = [-1, 0, 1].some(a => [-1, 0, 1].some(b => lava(x + a, y + b)));
        expect(met.tile(x, y).ground === 'lavarock', `${land} ${x},${y}`).toBe(near);
      }
    }
  });

  it('carries a ground that the map sets over the border', () => {
    const met = meetLands({ land: x => x < 0 ? 'green' : 'desert', ground: x => x < 0 ? 'dry' : 'desert' }), seen = new Set<string>();
    let over = 0;
    for (let y = 0; y < 60; y++) for (let x = -6; x < 6; x++) {
      const tile = met.tile(x, y);
      seen.add(`${tile.land} ${tile.ground}`);
      if ((tile.land === 'green') !== x < 0) over++;
    }
    expect([...seen].sort()).toEqual(['desert desert', 'green dry']);
    expect(over).toBeGreaterThan(30);
  });

  it('gives the same answer whoever asks, and keeps what was set by hand', () => {
    const map = { land: (x: number, y: number) => (x + y) % 9 < 4 ? 'swamp' : 'desert', ground: (x: number) => x === 3 ? 'gravel' : null, path: (_x: number, y: number) => y === 2 ? 'brick' : y === 4 ? 'green.paved' : null };
    const a = meetLands(map), b = meetLands(map), tiles = Array.from({ length: 144 }, (_, i) => [i % 12, Math.floor(i / 12)] as const);
    const first = tiles.map(([x, y]) => a.tile(x, y)), second = [...tiles].reverse().map(([x, y]) => b.tile(x, y)).reverse();
    expect(second).toEqual(first);
    first.forEach((tile, i) => {
      const [x, y] = tiles[i]!;
      expect(settledLand((u, v) => [...a.mix(u, v)].reverse(), x, y)).toBe(tile.land);
      if (x === 3 && tile.land === map.land(x, y)) expect(tile.ground).toBe('gravel');
      if (y === 2) expect(['swamp.brick', 'desert.brick']).toContain(tile.path);
      if (y === 4) expect(tile.path).toBe('green.paved');
    });
    expect(() => meetLands({ land: () => 'moon' }).tile(0, 0)).toThrow('unknown_land:moon');
  });
});
