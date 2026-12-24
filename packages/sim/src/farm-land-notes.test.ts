import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmLand } from './farm-land.js';
import { drawnIsland, northStair } from './farm-land-island.fixture.js';
import { farmPlotNotes, farmSideOf, type FarmPlotNotes } from './farm-land-notes.js';
import { FARM_PLOT } from './farm-land-plots.js';

const names = { g: 'meadow', r: 'freshwater', s: 'water', l: 'lava', d: 'desert', f: 'forest' }, plot = { tileX: 10, tileY: 10 };
const rows = (row: (y: number) => string): string[] => Array.from({ length: 24 }, (_, y) => row(y).padEnd(24, row(y).at(-1)));
const notes = (ground: string[], heights: string[] = [], stairs = [] as ReturnType<typeof northStair>, trees = ''): FarmPlotNotes => {
  const island = drawnIsland(ground, names, heights, stairs, trees);
  return farmPlotNotes(farmLand(island, plot.tileX * B - 1, plot.tileY * B - 1, FARM_PLOT * B + 2, FARM_PLOT * B + 2), plot, island);
};

describe('what the deed says about a place', () => {
  it('has nothing to tell of an open meadow but its room', () => {
    expect(notes(rows(() => 'g'))).toEqual({ notes: [], free: 38 * 38, most: 38 * 38, soil: 38 * 38, trees: 0 });
  });
  it('tells a river from a lake and from the sea, and says where it is', () => {
    expect(notes(rows(() => 'ggggggggggggggrg')).notes).toEqual([{ feature: 'river', side: 'east' }]);
    expect(notes(rows(y => y === 10 ? 'r' : 'g')).notes).toEqual([{ feature: 'river', side: 'north' }]);
    expect(notes(rows(y => y > 12 ? 'r' : 'g')).notes).toEqual([{ feature: 'lake', side: 'south' }]);
    expect(notes(rows(y => y > 12 ? 's' : 'g')).notes).toEqual([{ feature: 'sea', side: 'south' }]);
    expect(notes(rows(() => 'lllllllllllg')).notes).toEqual([{ feature: 'lava', side: 'west' }]);
  });
  it('knows woods all over and at one side', () => {
    const all = notes(rows(() => 'f'), [], [], 'f');
    expect(all.notes).toEqual([{ feature: 'wood', side: 'everywhere' }]);
    expect(all.trees).toBeGreaterThan(40);
    expect(notes(rows(() => 'ggggggggggggggf'), [], [], 'f').notes).toEqual([{ feature: 'wood', side: 'east' }]);
  });
  it('knows a cliff and its stair, and takes the stony row and the stair from the room', () => {
    const high = rows(y => y < 13 ? '1' : '.'), cliff = notes(rows(() => 'g'), high), stair = notes(rows(() => 'g'), high, northStair(1, 11, 13));
    expect(cliff.notes.map(({ feature }) => feature)).toEqual(['cliff']);
    expect(stair.notes.map(({ feature }) => feature)).toEqual(['cliff', 'stair']);
    expect(cliff.most - cliff.free).toBeGreaterThanOrEqual(38);
    expect(cliff.most - cliff.free).toBeLessThan(75);
  });
  it('counts where crops grow in the ground itself', () => {
    const half = notes(rows(() => 'ggggggggggggd'));
    expect(half.free).toBe(38 * 38);
    expect(half.soil / half.free).toBeGreaterThan(.25);
    expect(half.soil / half.free).toBeLessThan(.55);
  });
  it('names the eight sides, the middle and what is strewn about', () => {
    const at = (x: number, y: number): string => farmSideOf([{ x, y }], 9);
    expect([at(4, 0), at(8, 0), at(8, 4), at(8, 8), at(4, 8), at(0, 8), at(0, 4), at(0, 0), at(4, 4)]).toEqual(['north', 'north_east', 'east', 'south_east', 'south', 'south_west', 'west', 'north_west', 'middle']);
    expect(farmSideOf([{ x: 0, y: 4 }, { x: 8, y: 4 }], 9)).toBe('scattered');
  });
});
