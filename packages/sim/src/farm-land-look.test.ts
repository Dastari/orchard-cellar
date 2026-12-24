import { describe, expect, it } from 'vitest';
import type { FarmChunkSource } from './farm-land-chunks.js';
import { farmLook, farmLookFromChunks, type FarmIslandLook, type FarmLook } from './farm-land-look.js';
import type { CellPart } from './map-cell-parts.js';
import { SURVIVAL_BIOMES } from './survival-biomes.js';
import { terrainPictureRecord, type TerrainPicture } from './terrain-pictures.js';
import { WORLD_CHUNK_HALO, WORLD_CHUNK_SIZE as SIZE, WORLD_CHUNK_STRIDE, type WorldChunk } from './world-chunk.js';

const REACH = 26, plot = { tileX: 30, tileY: 30 }, SIDE = 208, X = plot.tileX * 8 - 80, Y = plot.tileY * 8 - 80;
type Tile = (x: number, y: number) => string;
/** One piece of a map, drawn by functions of the tile. */
function source(kind: Tile, parts: (x: number, y: number) => readonly CellPart[] = () => [], pictures: readonly TerrainPicture[] = [], level: (x: number, y: number) => number = () => 0): FarmChunkSource {
  const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2), elevations = new Int16Array(WORLD_CHUNK_STRIDE ** 2), cellParts: Record<string, readonly CellPart[]> = {};
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const at = (y + WORLD_CHUNK_HALO) * WORLD_CHUNK_STRIDE + x + WORLD_CHUNK_HALO, own = parts(x, y);
    biomes[at] = SURVIVAL_BIOMES.indexOf(kind(x, y) as never); elevations[at] = level(x, y);
    if (own.length > 0) cellParts[String(y * SIZE + x)] = own;
  }
  const chunk = { cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts, records: pictures.map(terrainPictureRecord) } as unknown as WorldChunk;
  return { manifest: { width: SIZE, height: SIZE, metadata: {} } as unknown as FarmChunkSource['manifest'], peekChunk: () => chunk };
}
const island = (...of: Parameters<typeof source>): FarmIslandLook => farmLookFromChunks(source(...of), plot, REACH)!;
/** The look of land that is one kind of ground, but where `kind` says otherwise by island tiles. */
const lookOf = (from: FarmIslandLook, clear: (x: number, y: number) => boolean = () => false): FarmLook => farmLook(from, { x: X, y: Y, width: SIDE, height: SIDE, kind: (x, y) => from.kind(Math.floor(x / 8), Math.floor(y / 8)), level: (x, y) => from.level(Math.floor(x / 8), Math.floor(y / 8)), clear });
const partAt = ({ cellParts }: FarmLook, x: number, y: number, slot: string): string | undefined => cellParts.get((y * 8 + 4 - Y) * SIDE + x * 8 + 4 - X)?.find(part => part.slot === slot)?.family;
const picture = (painter: string, squareX: number, squareY: number, solid = false): TerrainPicture => ({ squareX, squareY, painter, version: 1, key: `${painter}-${squareX}-${squareY}`, density: 32, images: [{ hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 }], pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0, ...(solid ? { solid: true as const } : {}) }] });

describe('the look of the land of a farm', () => {
  it('is that of the island tile by tile, with the line between two lands a little moved', () => {
    const look = lookOf(island(() => 'meadow', x => x < 33 ? [{ slot: 'land', family: 'snow' }, { slot: 'belt', family: '3' }] : [{ slot: 'land', family: 'swamp' }]));
    expect([26, 30, 31, 34, 40].map(x => partAt(look, x, 32, 'land'))).toEqual(['snow', 'snow', 'snow', 'swamp', 'swamp']);
    expect([partAt(look, 30, 32, 'belt'), partAt(look, 40, 32, 'belt')]).toEqual(['3', undefined]);
    const edge = Array.from({ length: 100 }, (_, row) => Array.from({ length: SIDE }, (_, x) => x).filter(x => look.cellParts.get((row + 50) * SIDE + x)?.some(({ family }) => family === 'snow')).length);
    expect(Math.max(...edge) - Math.min(...edge)).toBeGreaterThan(3);
    expect(Math.max(...edge) - Math.min(...edge)).toBeLessThan(24);
  });
  it('gives each part only to tiles that can carry it', () => {
    const kind: Tile = (x, y) => y > 40 ? 'water' : x === 36 || x === 37 ? 'freshwater' : 'meadow';
    const look = lookOf(island(kind, (x, y) => kind(x, y) === 'water' ? [] : kind(x, y) === 'freshwater' ? [{ slot: 'kind_of_water', family: 'bog' }] : [{ slot: 'ground', family: 'moss' }]));
    expect([partAt(look, 32, 32, 'ground'), partAt(look, 36, 32, 'ground'), partAt(look, 32, 32, 'kind_of_water'), partAt(look, 36, 32, 'kind_of_water'), partAt(look, 32, 44, 'ground')]).toEqual(['moss', undefined, undefined, 'bog', undefined]);
  });
  it('keeps the feet of trees off the plot, whatever the line of the forest does', () => {
    const inside = (x: number, y: number): boolean => x >= plot.tileX * 8 && x < plot.tileX * 8 + 40 && y >= plot.tileY * 8 && y < plot.tileY * 8 + 40;
    const forest = island(() => 'forest', (x, y) => x >= plot.tileX && x < plot.tileX + 5 && y >= plot.tileY && y < plot.tileY + 5 ? [] : [{ slot: 'forest', family: 'pine' }]);
    const trees = (look: FarmLook): number => { let count = 0; for (let y = 80; y < 120; y += 1) for (let x = 80; x < 120; x += 1) if (look.cellParts.get(y * SIDE + x)?.some(({ slot }) => slot === 'forest')) count += 1; return count; };
    expect(trees(lookOf(forest))).toBeGreaterThan(0);
    expect(trees(lookOf(forest, inside))).toBe(0);
    expect(partAt(lookOf(forest, inside), 28, 32, 'forest')).toBe('pine');
  });
  it('lets a road keep its stones, and a trail its width', () => {
    const from = island((x, y) => y === 28 && x > 10 ? 'paving' : 'meadow', (x, y) => y === 28 ? [{ slot: 'path:cobble', family: 'green' }] : x === 38 ? [{ slot: 'path:trodden' }] : []);
    expect([from.kind(20, 28), from.kind(38, 40)]).toEqual(['paving', 'meadow']);
    const look = lookOf(from), row = (32 * 8 + 4 - Y) * SIDE, wide = Array.from({ length: SIDE }, (_, x) => x).filter(x => look.cellParts.get(row + x)?.some(({ slot }) => slot === 'path:trodden'));
    expect(partAt(look, 34, 28, 'path:cobble')).toBe('green');
    expect(wide.length).toBeGreaterThan(2);
    expect(wide.length).toBeLessThan(8);
  });
  it('takes from the pictures of the island what hangs on the whole of it', () => {
    const lake: Tile = (x, y) => x > 34 && y > 30 && y < 38 ? 'freshwater' : 'meadow', all = (painter: string, solid = false) => Array.from({ length: 16 }, (_, at) => picture(painter, at % 4, Math.floor(at / 4), solid));
    expect(lookOf(island(lake)).landSquares).toBeUndefined();
    expect(lookOf(island(lake, undefined, all('ground'))).landSquares!.size).toBe(0);
    const moving = lookOf(island(lake, undefined, all('land'))), still = lookOf(island(lake, undefined, all('land', true))), at = (34 * 8 + 4 - Y) * SIDE + 38 * 8 + 4 - X;
    expect([moving.landSquares!.has('5,5'), moving.stillWater![at], still.stillWater![at], still.stillWater![0]]).toEqual([true, 2, 1, 0]);
  });
  it('waits for every piece of the map, and is open sea beyond it', () => {
    expect(farmLookFromChunks({ ...source(() => 'meadow'), peekChunk: () => undefined }, plot, REACH)).toBeNull();
    expect(farmLookFromChunks(source(() => 'meadow'), { tileX: 0, tileY: 0 }, REACH)!.kind(-3, 2)).toBe('water');
  });
});
