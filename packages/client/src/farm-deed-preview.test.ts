import { describe, expect, it, vi } from 'vitest';
import type { FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { WORLD_CHUNK_SIZE, WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { drawFarmPlot, FARM_DEED_REST_MS, FarmDeedPreview, farmDeedWorld } from './farm-deed-preview.js';
import { farmPlotWords, farmRefusalWords } from './farm-deed-words.js';

/** One piece of map: a meadow with a river of one tile at x = 34, and a road at x = 10. */
function map(): FarmChunkSource & { there: boolean } {
  const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2), elevations = new Int16Array(WORLD_CHUNK_STRIDE ** 2);
  for (let i = 0; i < biomes.length; i += 1) biomes[i] = SURVIVAL_BIOMES.indexOf(i % WORLD_CHUNK_STRIDE === 35 ? 'freshwater' : 'meadow');
  const cellParts = Object.fromEntries(Array.from({ length: WORLD_CHUNK_SIZE }, (_, y) => [String(y * WORLD_CHUNK_SIZE + 10), [{ slot: 'surface', family: 'cobble' }]]));
  const source = { there: true, manifest: { width: 64, height: 64, sourceHash: 'one', metadata: {} }, peekChunk: () => source.there ? { cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts, records: [] } : undefined };
  return source as unknown as FarmChunkSource & { there: boolean };
}

describe('the deed in the hand', () => {
  it('says at once whether a farm fits, and shows its land when the pointer has come to rest', () => {
    const canvas = vi.fn((_: Uint8ClampedArray, width: number, height: number) => ({ image: {} as CanvasImageSource, width, height })), deed = new FarmDeedPreview(() => null, canvas), world = farmDeedWorld(map(), [], []);
    const first = deed.at(32, 30, world, 0)!;
    expect(first).toMatchObject({ allowed: true, plot: { tileX: 30, tileY: 28 }, card: { title: 'A farm here', refused: false, picture: null } });
    deed.at(32, 30, world, FARM_DEED_REST_MS - 1);
    expect(deed.at(32, 30, world, FARM_DEED_REST_MS - 1)!.card).toBe(first.card);
    // The land in one frame, its picture in the next.
    deed.at(32, 30, world, FARM_DEED_REST_MS);
    expect(canvas).not.toHaveBeenCalled();
    const shown = deed.at(32, 30, world, FARM_DEED_REST_MS + 16)!;
    expect(shown.card.lines[0]).toBe('River in the east');
    expect(shown.card.picture).not.toBeNull();
    expect(deed.at(32, 30, world, FARM_DEED_REST_MS + 32)!.card).toBe(shown.card);
    expect(canvas).toHaveBeenCalledTimes(1);
  });
  it('gives the reason where no farm can lie', () => {
    const deed = new FarmDeedPreview(() => null, () => null), source = map();
    const why = (tileX: number, world = farmDeedWorld(source, [], [])): string | undefined => { const aim = deed.at(tileX, 30, world, 0)!; return aim.allowed ? undefined : aim.card.lines[0]; };
    expect(why(11)).toBe(farmRefusalWords('road'));
    expect(why(24)).toBeUndefined();
    // Another farm was founded, or a door is known, since the last look.
    expect(why(24, farmDeedWorld(source, [], [{ overworldTileX: 22, overworldTileY: 30 }]))).toBe(farmRefusalWords('taken'));
    expect(new FarmDeedPreview(() => null, () => null).at(24, 30, farmDeedWorld(source, [{ fromSpace: 0, fromTileX: 28, fromTileY: 30 }], []), 0)!.card.lines[0]).toBe(farmRefusalWords('place'));
  });
  it('waits while the map is on its way', () => {
    const deed = new FarmDeedPreview(() => null, () => null), source = map();
    source.there = false;
    expect(deed.at(32, 30, farmDeedWorld(source, [], []), 0)).toBeNull();
    source.there = true;
    expect(deed.at(32, 30, farmDeedWorld(source, [], []), 16)).not.toBeNull();
  });
  it('draws one whole line round the plot, also up a cliff', () => {
    const size = 200, seen = new Set<string>(), context = { fillStyle: '', save() {}, restore() {}, fillRect(x: number, y: number, w: number, h: number) { if (this.fillStyle === '#fff3c4') for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) seen.add(`${x + i},${y + j}`); } };
    // Two rows on a height of one tile, three below: the square is a tile taller on the screen, and closed.
    drawFarmPlot(context as unknown as CanvasRenderingContext2D, { plot: { tileX: 2, tileY: 3 }, allowed: true }, (tileX, tileY) => tileY < 5 && tileX < 5 ? 16 : 0, 0, 0, 1);
    const queue = ['0,0'], outside = new Set(queue);
    while (queue.length > 0) { const [x, y] = queue.pop()!.split(',').map(Number) as [number, number]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const key = `${x + dx},${y + dy}`; if (x + dx < 0 || y + dy < 0 || x + dx >= size || y + dy >= size || seen.has(key) || outside.has(key)) continue; outside.add(key); queue.push(key); } }
    expect(outside.has('72,100')).toBe(false);
    expect(seen.has('60,33')).toBe(true);
  });
  it('speaks in short lines', () => {
    expect(farmPlotWords({ notes: [{ feature: 'wood', side: 'everywhere' }], free: 1444, most: 1444, soil: 1444, trees: 200 })).toEqual(['Woods all over', 'Room to build once felled: 100%']);
    expect(farmPlotWords({ notes: [{ feature: 'cliff', side: 'north' }, { feature: 'stair', side: 'north' }], free: 1400, most: 1444, soil: 700, trees: 0 })).toEqual(['Cliff in the north, with a stair', 'Room to build: 96%', 'Good soil: 50%']);
    expect(farmPlotWords({ notes: [], free: 1444, most: 1444, soil: 0, trees: 0 })).toEqual(['Open land', 'Room to build everywhere', 'Crops need a garden bed here']);
  });
});
