import { describe, expect, it } from 'vitest';
import { CAVE_RAISED_CLIFF_TILE_SET } from './cave-autotile.js';
import {
  CAVE_CROSSING, CAVE_FLOOR, CAVE_RIVER, CAVE_ROCK, CAVE_SYSTEM_SIZES, CAVE_WATER, caveTileWalkable, farmCaveCellAt,
  farmCaveScenery, generateCaveSystem, generateFarmCave, type CaveSystem, type FarmCave,
} from './cave-systems.js';
import { cellarExcavationFootprint } from './cellar-excavation.js';
import { resolveRaisedTerrainContoursAt } from './raised-terrain-autotile.js';
import { generateStarterCellarExcavation } from './spaces.js';

const SEEDS = Array.from({ length: 150 }, (_, index) => Math.imul(index + 1, 0x9e3779b1));
const at = (cave: CaveSystem, x: number, y: number): number =>
  x < 0 || y < 0 || x >= cave.width || y >= cave.height ? CAVE_ROCK : cave.tiles[y * cave.width + x]!;

function reachable(cave: CaveSystem): number {
  const seen = new Uint8Array(cave.tiles.length);
  const queue = [cave.entrance.tileY * cave.width + cave.entrance.tileX];
  seen[queue[0]!] = 1;
  for (const index of queue) {
    const x = index % cave.width, y = Math.floor(index / cave.width);
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      const next = (y + dy) * cave.width + x + dx;
      if (caveTileWalkable(cave, x + dx, y + dy) && !seen[next]) { seen[next] = 1; queue.push(next); }
    }
  }
  return queue.length;
}

describe.each(CAVE_SYSTEM_SIZES)('%s natural caves', (size) => {
  const caves = SEEDS.map((seed) => generateCaveSystem(size, seed));

  it('can be walked from the entrance to every tile but the deep river', () => {
    for (const cave of caves) {
      expect(caveTileWalkable(cave, cave.entrance.tileX, cave.entrance.tileY)).toBe(true);
      expect(reachable(cave)).toBe(cave.tiles.filter((cell) => cell !== CAVE_ROCK && cell !== CAVE_RIVER).length);
      expect(cave.chambers[0]!.depth).toBeLessThan(12);
      expect(cave.chambers.length).toBeGreaterThanOrEqual(size === 'small' ? 3 : size === 'medium' ? 6 : 14);
    }
  });

  it('uses whole 2x2 blocks inside a solid rim, as the wall tiles need', () => {
    for (const cave of caves) {
      for (let y = 0; y < cave.height; y += 2) for (let x = 0; x < cave.width; x += 2) {
        const cell = at(cave, x, y);
        if (at(cave, x + 1, y) !== cell || at(cave, x, y + 1) !== cell || at(cave, x + 1, y + 1) !== cell) throw new Error('split block');
        if (cell !== CAVE_ROCK && (x < 4 || y < 4 || x >= cave.width - 4 || y >= cave.height - 4)) throw new Error('open rim');
      }
    }
  });

  it('never hides a passage behind the wall in front of it', () => {
    for (const cave of caves) {
      for (let x = 0; x < cave.width; x += 1) {
        let run = 0;
        for (let y = 0; y < cave.height; y += 1) {
          if (at(cave, x, y) !== CAVE_ROCK) { run += 1; continue; }
          if (run > 0) expect(run).toBeGreaterThanOrEqual(4);
          run = 0;
        }
      }
    }
  });

  it('starts its water at a rock face', () => {
    const wet = caves.filter((cave) => cave.spring !== null);
    expect(wet.length).toBeGreaterThan(caves.length / 4);
    for (const cave of wet) {
      expect(at(cave, cave.spring!.tileX, cave.spring!.tileY - 1)).toBe(CAVE_ROCK);
      expect([CAVE_WATER, CAVE_RIVER, CAVE_CROSSING]).toContain(at(cave, cave.spring!.tileX, cave.spring!.tileY));
    }
  });

  it('lets players wade streams and only blocks the way with deep rivers', () => {
    const rivers = caves.filter((cave) => cave.tiles.includes(CAVE_RIVER));
    const share = rivers.length / caves.length;
    if (size === 'small') expect(share).toBe(0);
    else expect(share).toBeGreaterThan(size === 'medium' ? 0.08 : 0.4);
    expect(share).toBeLessThan(size === 'medium' ? 0.35 : 0.8);
    expect(caves.some((cave) => cave.tiles.includes(CAVE_WATER))).toBe(true);
    for (const cave of caves) {
      const river = cave.tiles.includes(CAVE_RIVER);
      if (!river) expect(cave.tiles.includes(CAVE_CROSSING)).toBe(false);
      else if (size === 'large') expect(cave.tiles.includes(CAVE_CROSSING)).toBe(true);
      const water = cave.tiles.indexOf(CAVE_WATER), deep = cave.tiles.indexOf(CAVE_RIVER);
      if (water >= 0) expect(caveTileWalkable(cave, water % cave.width, Math.floor(water / cave.width))).toBe(true);
      if (deep >= 0) expect(caveTileWalkable(cave, deep % cave.width, Math.floor(deep / cave.width))).toBe(false);
    }
  });

  it('repeats for a seed and differs between seeds', () => {
    expect(generateCaveSystem(size, SEEDS[3]!)).toEqual(caves[3]);
    expect(new Set(caves.map((cave) => cave.tiles.join(''))).size).toBe(caves.length);
  });
});

describe('the cave under a new farm', () => {
  const starter = generateStarterCellarExcavation();
  const SIZE = starter.width;
  // The southern cellar room ends here; its middle column is the ladder's.
  const cellar = { tileX: SIZE / 2, tileY: (SIZE - 32) / 2 + 28 };
  const farms = SEEDS.map((seed) => generateFarmCave(seed, cellar));
  const open = (farm: FarmCave, x: number, y: number): boolean =>
    starter.dug[y * SIZE + x] === 1 || farmCaveCellAt(farm, x, y) !== CAVE_ROCK;
  const window = (farm: FarmCave) => ({
    left: Math.min(farm.originX, SIZE / 2 - 20) - 4, right: Math.max(farm.originX + farm.cave.width, SIZE / 2 + 20) + 4,
    top: (SIZE - 32) / 2 - 4, bottom: farm.originY + farm.cave.height + 4,
  });

  it('is small or medium and never large', () => {
    expect(new Set(farms.map(({ cave }) => cave.size))).toEqual(new Set(['small', 'medium']));
    for (const { cave } of farms) {
      expect(cave.tiles.includes(CAVE_RIVER)).toBe(false);
      expect(cave.tiles.includes(CAVE_CROSSING)).toBe(false);
    }
  });

  it('keeps every stream and every route open around the feet of the scenery', () => {
    for (const farm of farms) {
      const { cave, originX, originY, passage } = farm;
      const { pieces, obstacles } = farmCaveScenery(farm);
      expect(pieces.filter(p => p.kind === 'glowcap' || p.kind === 'crystal').length).toBeGreaterThanOrEqual(2);
      const tiles = cave.tiles.slice();
      const entrance = { tileX: passage.minX - originX, tileY: passage.maxY + 1 - originY };
      for (const { tileX, tileY, kind } of pieces) {
        if (kind !== 'crystal' && kind !== 'glowcap' && kind !== 'stalagmite') continue;
        const index = (tileY - originY) * cave.width + tileX - originX;
        if (tiles[index] !== CAVE_FLOOR) throw new Error('Scenery overlaps rock, water or another base');
        tiles[index] = CAVE_ROCK;
      }
      const floor = tiles.filter(t => t !== CAVE_ROCK).length;
      expect(floor + obstacles.length).toBe(cave.tiles.filter(t => t !== CAVE_ROCK).length);
      expect(reachable({ ...cave, tiles, entrance })).toBe(floor);
    }
  });

  it('can be walked to from the starter cellar and leaves that cellar as it is', () => {
    for (const farm of farms) {
      const { left, right, top, bottom } = window(farm);
      expect(left).toBeGreaterThan(0);
      expect(right).toBeLessThan(SIZE);
      expect(bottom).toBeLessThan(SIZE);
      expect(starter.dug[(cellar.tileY - 1) * SIZE + farm.passage.minX]).toBe(1);
      for (let y = top; y < cellar.tileY; y += 1) for (let x = left; x < right; x += 1) {
        if (farmCaveCellAt(farm, x, y) !== CAVE_ROCK) throw new Error('cave runs into the starter cellar');
      }
      const { minX, maxY } = farm.passage;
      expect(caveTileWalkable(farm.cave, minX - farm.originX, maxY + 1 - farm.originY)).toBe(true);
    }
  });

  it('rebuilds complete walls around whatever a player mines', () => {
    for (const [index, farm] of farms.slice(0, 16).entries()) {
      const { left, right, top, bottom } = window(farm);
      const mined = new Set<string>();
      const isOpen = (x: number, y: number): boolean => open(farm, x, y) || mined.has(`${x}:${y}`);
      const elevationAt = (x: number, y: number): number => isOpen(x, y) ? 0 : 1;
      const check = (): void => {
        for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) {
          const plan = resolveRaisedTerrainContoursAt(elevationAt, 1, CAVE_RAISED_CLIFF_TILE_SET, 'tall', x, y)[0]?.plan;
          const where = `farm ${index} at ${x}:${y}`;
          if (isOpen(x, y)) {
            // Both rows of the wall stand on the floor below solid rock.
            const depth = !isOpen(x, y - 1) ? 1 : !isOpen(x, y - 2) ? 2 : 0;
            const row = plan?.faceLayers.find((face) => face.direct)?.rowId;
            if (row !== [undefined, 'wall', 'lower_wall'][depth]) throw new Error(`${where} shows ${row} at depth ${depth}`);
            continue;
          }
          const north = isOpen(x, y - 1), east = isOpen(x + 1, y), south = isOpen(x, y + 1), west = isOpen(x - 1, y);
          const side = west ? '_left' : east ? '_right' : '';
          const edge = north ? `top${side}` : south ? `bottom${side}` : west ? 'left' : east ? 'right' : null;
          if ((plan?.edgeRole ?? null) !== edge) throw new Error(`${where} has edge ${plan?.edgeRole}, not ${edge}`);
          if (edge !== null && plan?.edgeFrame == null) throw new Error(`${where} has no picture for ${edge}`);
          const corner = edge === null && [[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dy]) => isOpen(x + dx!, y + dy!));
          if (corner !== (edge === null && (plan?.insetFrames.length ?? 0) > 0)) throw new Error(`${where} has the wrong inner corner`);
        }
      };
      check();
      let dug = 0;
      for (let attempt = 0; dug < 40 && attempt < 4000; attempt += 1) {
        const roll = Math.imul(index * 4000 + attempt + 1, 0x9e3779b1) >>> 0;
        const x = left + 4 + roll % (right - left - 8), y = top + 4 + (roll >>> 9) % (bottom - top - 8);
        const cells = cellarExcavationFootprint(x, y, SIZE, SIZE);
        const { tileX, tileY } = cells[0]!;
        const touches = isOpen(tileX - 1, tileY) || isOpen(tileX + 2, tileY) || isOpen(tileX, tileY - 1) || isOpen(tileX, tileY + 2);
        if (isOpen(tileX, tileY) || !touches) continue;
        for (const cell of cells) mined.add(`${cell.tileX}:${cell.tileY}`);
        dug += 1;
        if (dug % 20 === 0) check();
      }
      expect(dug).toBe(40);
    }
  });
});
