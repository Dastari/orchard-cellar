import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { WORLD_CHUNK_SIZE, WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { drawFarmPlot, FARM_DEED_REST_MS, FarmDeedPreview, farmDeedWorld } from './farm-deed-preview.js';
import { farmParcel, farmPlotWords, farmRefusalWords } from './farm-deed-words.js';

/** One piece of map: a meadow with a river of one tile at x = 34, and a road at x = 10. */
function map(): FarmChunkSource & { there: boolean } {
  const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2), elevations = new Int16Array(WORLD_CHUNK_STRIDE ** 2);
  for (let i = 0; i < biomes.length; i += 1) biomes[i] = SURVIVAL_BIOMES.indexOf(i % WORLD_CHUNK_STRIDE === 35 ? 'freshwater' : 'meadow');
  const cellParts = Object.fromEntries(Array.from({ length: WORLD_CHUNK_SIZE }, (_, y) => [String(y * WORLD_CHUNK_SIZE + 10), [{ slot: 'surface', family: 'cobble' }]]));
  const source = { there: true, manifest: { width: 64, height: 64, sourceHash: 'one', metadata: {} }, peekChunk: () => source.there ? { cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts, records: [] } : undefined };
  return source as unknown as FarmChunkSource & { there: boolean };
}

const registry = bootstrapContentRegistry();
const seen = (source: FarmChunkSource, portals: Parameters<typeof farmDeedWorld>[2] = [], homes: Parameters<typeof farmDeedWorld>[3] = [], region?: Parameters<typeof farmDeedWorld>[5]) => farmDeedWorld(source, registry, portals, homes, 5, region);
describe('the deed in the hand', () => {
  it('says at once whether a farm fits, and has its land surveyed when the pointer has come to rest', () => {
    const preview = new FarmDeedPreview(), world = seen(map());
    const first = preview.at(32, 30, world, 0)!;
    expect(first).toMatchObject({ allowed: true, plot: { tileX: 30, tileY: 28 }, deed: { place: 'Main Island, parcel 167', price: '5', state: 'open', owner: '', survey: null } });
    expect(preview.at(32, 30, world, FARM_DEED_REST_MS - 1)).toBe(first);
    const shown = preview.at(32, 30, world, FARM_DEED_REST_MS)!;
    expect(shown.deed.lines[0]).toBe('Bounded in the east by the river.'); expect(shown.deed.brief[0]).toBe('River in the east');
    expect(preview.at(32, 30, world, FARM_DEED_REST_MS + 32)).toBe(shown);
    // Drawn only when the sheet asks for it, and once.
    const large = shown.deed.survey!(240);
    expect([large.width, shown.deed.survey!(120).width]).toEqual([240, 120]); expect(shown.deed.survey!(240)).toBe(large);
  });
  it('gives the reason where no farm can lie, and still shows the land', () => {
    const preview = new FarmDeedPreview(), source = map();
    const why = (tileX: number, world = seen(source)): string | undefined => { const aim = preview.at(tileX, 30, world, 0)!; return aim.allowed ? undefined : aim.deed.lines[0]; };
    expect(why(11)).toBe(farmRefusalWords('road'));
    expect(preview.at(11, 30, seen(source), FARM_DEED_REST_MS)!.deed).toMatchObject({ state: 'refused', lines: [farmRefusalWords('road')], survey: expect.any(Function) });
    expect(why(24)).toBeUndefined();
    // Another farm was founded, or a door is known, since the last look.
    expect(why(24, seen(source, [], [{ overworldTileX: 22, overworldTileY: 30 }]))).toBe(farmRefusalWords('taken'));
    expect(new FarmDeedPreview().at(24, 30, seen(source, [{ fromSpace: 0, fromTileX: 28, fromTileY: 30 }]), 0)!.deed.lines[0]).toBe(farmRefusalWords('place'));
  });
  it('refuses land where no house can stand, once the surveyor has looked', () => {
    // A rock without a stair fills the plot, but for one low corner that is too small.
    const rough = map(), { elevations } = rough.peekChunk(0, 0)!.arrays as { elevations: Int16Array };
    for (let y = 28; y < 33; y += 1) for (let x = 22; x < 27; x += 1) elevations[(y + 1) * WORLD_CHUNK_STRIDE + x + 1] = x + y > 50 ? 1 : 0;
    const preview = new FarmDeedPreview(), world = seen(rough);
    expect(preview.at(24, 30, world, 0)!.allowed).toBe(true);
    const shown = preview.at(24, 30, world, FARM_DEED_REST_MS)!;
    expect(shown.allowed).toBe(false); expect(shown.deed).toMatchObject({ state: 'refused', lines: [farmRefusalWords('no_house')], survey: expect.any(Function) });
  });
  it('names the region when it has one, and gives every place a lasting number', () => {
    expect(new FarmDeedPreview().at(32, 30, seen(map(), [], [], (x, y) => x === 32 && y === 30 ? 'Willow Bank' : null), 0)!.deed.place).toBe('Willow Bank, parcel 167');
    // Two farms never share a number nearby: they lie at least a plot apart.
    const numbers = new Set<number>();
    for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) numbers.add(farmParcel({ tileX: x * 5 + 3, tileY: y * 5 + 1 }));
    expect(numbers.size).toBe(1024); expect(Math.min(...numbers)).toBe(1); expect(Math.max(...numbers)).toBe(1024);
  });
  it('waits while the map is on its way', () => {
    const deed = new FarmDeedPreview(), source = map();
    source.there = false;
    expect(deed.at(32, 30, seen(source), 0)).toBeNull();
    source.there = true;
    expect(deed.at(32, 30, seen(source), 16)).not.toBeNull();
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
  it('speaks as a clerk on the sheet, and in few words on the slip', () => {
    expect(farmPlotWords({ notes: [{ feature: 'wood', side: 'everywhere' }], free: 1444, most: 1444, soil: 1444, trees: 200 })).toEqual({ lines: ['Woods on every side.', 'Fit to build, once felled: all of it.'], brief: ['Woods all over', 'Room to build: 100%'] });
    expect(farmPlotWords({ notes: [{ feature: 'cliff', side: 'middle' }, { feature: 'stair', side: 'north' }], free: 1400, most: 1444, soil: 700, trees: 0 }))
      .toEqual({ lines: ['A cliff runs through the middle, with a stair.', 'Fit to build: 96 parts in 100.', 'Good soil: 50 parts in 100.'], brief: ['Cliff in the middle', 'Room to build: 96%'] });
    expect(farmPlotWords({ notes: [], free: 1444, most: 1444, soil: 0, trees: 0 }).lines).toEqual(['Open land on every side.', 'Fit to build: all of it.', 'Crops grow only in garden beds.']);
    expect(farmPlotWords({ notes: [{ feature: 'lake', side: 'north_east' }, { feature: 'sea', side: 'scattered' }], free: 1, most: 2, soil: 1, trees: 0 }).lines.slice(0, 2)).toEqual(['Bounded in the north-east by a lake.', 'The sea reaches through it.']);
  });
});
