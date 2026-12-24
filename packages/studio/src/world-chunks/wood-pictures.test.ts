import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type MapCellOverride, type SurvivalBiome } from '@orchard/sim';
import { parseTerrainPicture, terrainPictureRecord, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { WOOD_PAINTER_VERSION, readWoodSet, woodSquareKey, type WoodSet, type WoodSheet } from '@orchard/terrain-painter/wood';
import { fitMapPictures } from './map-pictures.js';
import { WOOD_REASON, squaresToJudge, woodCellChanges } from './wood-ground.js';
import { fitWoodPictures, keepWoodPictures, withOutline, woodPainter, woodPicture, woodRoofs, woodSquares, woodTiles, type WoodSquare, type WoodTerrain } from '@orchard/engine/map-painting/wood-pictures';

const SIZE = 96, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome), at = (x: number, y: number): number => y * SIZE + x;
type Name = (x: number, y: number) => string | null;
/** Meadow with a forest on it. */
function land(wood: Name, level: (x: number, y: number) => number = () => 0, wet: (x: number, y: number) => boolean = () => false): WoodTerrain {
  const biomes = new Uint8Array(SIZE * SIZE).fill(code('meadow')), elevations = new Int16Array(SIZE * SIZE), cellParts = new Map<number, NonNullable<MapCellOverride['parts']>>();
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const family = wood(x, y); elevations[at(x, y)] = level(x, y);
    if (wet(x, y)) biomes[at(x, y)] = code('freshwater');
    if (family !== null) cellParts.set(at(x, y), [{ slot: 'forest', family }]);
  }
  return { width: SIZE, height: SIZE, biomes, elevations, cellParts };
}
/** A wood of 20 x 14 tiles with a way through its middle. */
const grove: Name = (x, y) => (x < 36 || x > 55 || y < 36 || y > 49 ? null : x === 45 || x === 46 ? 'under' : 'pine');
const names = (squares: readonly { readonly squareX: number; readonly squareY: number }[]): string[] => squares.map(({ squareX, squareY }) => `${squareX},${squareY}`);
const image: TerrainPictureImage = { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 };
/** A record without painting: what counts here is the key. */
const record = ({ squareX, squareY, key }: Pick<WoodSquare, 'squareX' | 'squareY' | 'key'>, version = WOOD_PAINTER_VERSION): TerrainPicture =>
  ({ squareX, squareY, painter: 'wood', version, key, density: 32, images: [image], pieces: [{ layer: 'stand', level: 0, x: 0, y: 0, w: 1, h: 1, sheetX: 0, sheetY: 0, foot: 8 }] });

let sets: Record<string, WoodSet> = {};
beforeAll(async () => {
  const file = (name: string): Buffer => readFileSync(new URL(`../../../terrain-painter/src/wood/data/${name}`, import.meta.url));
  sets = { pine: await readWoodSet(file('pine.png'), JSON.parse(file('pine.json').toString()) as WoodSheet) };
});

describe('painted forest of a map', () => {
  it('knows the squares a crown may reach on the screen grid, and which of them surely hold a tree', () => {
    const squares = woodSquares(land(grove));
    expect(names(squares.filter(({ certain }) => certain))).toEqual(['2,2', '3,2', '2,3', '3,3']);
    // Crowns reach far to the north and hardly to the south.
    expect(names(squares)).toContain('2,1'); expect(names(squares)).not.toContain('2,4');
    // On a hill of 14 steps everything stands that much further north.
    expect(names(woodSquares(land(grove, () => 14)).filter(({ certain }) => certain))).toEqual(['2,1', '3,1', '2,2', '3,2']);
    expect(woodSquares(land(() => null))).toEqual([]);
    expect(woodSquares(land((x, y) => (grove(x, y) === null ? null : 'under')))).toEqual([]);
  });

  it('counts a tree behind a hill as hidden, and names a kind of forest nobody can paint', () => {
    const lone: Name = (x, y) => (x === 40 && y === 40 ? 'pine' : null);
    expect(woodSquares(land(lone)).some(({ certain }) => certain)).toBe(true);
    expect(woodSquares(land(lone, (_, y) => (y > 40 ? 3 : 0))).some(({ certain }) => certain)).toBe(false);
    const plum = land((x, y) => (grove(x, y) === null ? null : 'plum'));
    expect(woodTiles(plum).unknown).toEqual(['plum']); expect(woodSquares(plum)).toEqual([]);
  });

  it('keeps the pictures that fit, and never leaves closed ground without its trees', () => {
    const terrain = land(grove), squares = woodSquares(terrain), all = squares.map(square => record(square));
    expect(fitWoodPictures(terrain, all)).toEqual({ pictures: all, older: [], stale: [] });
    // Nothing painted yet: unlike ground and cliffs, a forest has no tiles that could stand in for it.
    expect(names(fitWoodPictures(terrain, []).stale)).toEqual(['2,2', '3,2', '2,3', '3,3']);
    expect(names(fitMapPictures({ ...terrain, dirtTerraces: new Uint8Array(SIZE * SIZE), cliffFamilies: new Uint8Array(SIZE * SIZE), defaultCliffFamily: 'stone_1' }, []).wood.stale)).toHaveLength(4);
    // One tree less: the squares that read it are to be painted again, and until then those with trees keep what they had.
    const felled = land((x, y) => (x === 36 && y === 36 ? null : grove(x, y))), fit = fitWoodPictures(felled, all);
    expect(names(fit.stale)).toContain('2,2'); expect(fit.pictures.map(({ squareX, squareY }) => `${squareX},${squareY}`)).toEqual(expect.arrayContaining(names(fit.stale)));
    // The whole wood gone: its pictures go too.
    expect(fitWoodPictures(land(() => null), all)).toEqual({ pictures: [], older: [], stale: [] });
    // The same wood by an older painter stays, and is named.
    const old = squares.map(square => record({ ...square, key: woodSquareKey(square.input, WOOD_PAINTER_VERSION - 1)! }, WOOD_PAINTER_VERSION - 1)), kept = fitWoodPictures(terrain, old);
    expect(kept.pictures).toEqual(old); expect(kept.older).toHaveLength(squares.length); expect(kept.stale).toEqual([]);
  });

  it('stays when somebody publishes without the trees at hand, and refuses only what would have to be painted', () => {
    const terrain = land(grove), all = woodSquares(terrain).map(square => record(square)), missing = 'terrain_picture_missing_wood';
    expect(keepWoodPictures(terrain, all, terrain)).toEqual(all); expect(keepWoodPictures(terrain, all)).toEqual(all);
    // Out of reach anything may change: a square reads far to the south, but only 14 rows to the north. A forest nobody has painted yet may stay as it is, too.
    const far = land(grove, (_x, y) => (y < 2 ? 1 : 0));
    expect(keepWoodPictures(far, all, terrain)).toEqual(all); expect(keepWoodPictures(far, [], terrain)).toEqual([]);
    const hill = land(grove, (x, y) => (x > 50 && x < 58 && y > 38 && y < 44 ? 1 : 0)), felled = land((x, y) => (x === 36 && y === 36 ? null : grove(x, y)));
    for (const changed of [hill, felled]) for (const before of [terrain, undefined]) expect(() => keepWoodPictures(changed, all, before)).toThrow(missing);
    expect(() => keepWoodPictures(terrain, [], land(() => null))).toThrow(missing);
    // The whole forest gone: its pictures go with it.
    expect(keepWoodPictures(land(() => null), all, terrain)).toEqual([]);
  });

  it('writes a record the game can read, with the outline of its crowns and one shared roof', () => {
    const inside: Name = (x, y) => (x > 2 && y > 2 && x < 93 && y < 93 ? 'pine' : null), square = woodSquares(land(inside)).find(({ squareX, squareY }) => squareX === 0 && squareY === 2)!;
    const { square: paint, roof } = woodPainter(sets), painted = paint(square)!, own = withOutline({ ...image, width: painted.width, height: painted.height }, painted);
    expect(own.outline).toBeDefined(); expect(woodRoofs(painted)).toEqual(['pine']);
    const picture = woodPicture(square, painted, own, { pine: withOutline({ ...image, hash: 'b'.repeat(64), width: 1024, height: 1024 }, roof('pine')) })!;
    expect(parseTerrainPicture(terrainPictureRecord(picture, 0))).toEqual(picture);
    expect(new Set(picture.pieces.map(piece => piece.image ?? 0))).toEqual(new Set([0, 1]));
  });
});

describe('ground closed by painted forest', () => {
  const judge = (cells: Readonly<Record<string, MapCellOverride>>, terrain: WoodTerrain) => { const paint = woodPainter(sets).square, squares = new Map(woodSquares(terrain).map(square => [`${square.squareX},${square.squareY}`, square]));
    return squaresToJudge(cells, terrain, [...squares.values()]).map(place => { const square = squares.get(`${place.squareX},${place.squareY}`); return { ...place, edges: square === undefined ? [] : paint(square)?.edges ?? [] }; }); };
  const cellsOf = (wood: Name): Record<string, MapCellOverride> => Object.fromEntries(Array.from({ length: SIZE * SIZE }, (_, i) => [`${i % SIZE},${Math.floor(i / SIZE)}`, wood(i % SIZE, Math.floor(i / SIZE))] as const).filter(([, family]) => family !== null)
    .map(([key, family]) => [key, { parts: [{ slot: 'forest', family: family! }] } satisfies MapCellOverride]));
  const applied = (cells: Readonly<Record<string, MapCellOverride>>, changes: ReadonlyMap<string, MapCellOverride>): Record<string, MapCellOverride> => ({ ...cells, ...Object.fromEntries(changes) });

  it('closes the ground of the trunks, leaves the way open, and has nothing to do a second time', () => {
    const cells = cellsOf(grove), terrain = land(grove), closed = applied(cells, woodCellChanges(cells, terrain, judge(cells, terrain)));
    expect(closed['40,42']).toEqual({ collision: 'force_block', collisionReason: WOOD_REASON, parts: [{ slot: 'forest', family: 'pine' }] });
    // The way can be walked along its whole length: no tile of it is closed whole.
    for (let y = 36; y < 50; y += 1) for (const x of [45, 46]) expect(closed[`${x},${y}`]?.collision).toBeUndefined();
    // Two tiles beside the wood nothing is closed, behind it least of all: whoever stands there is covered, not stopped.
    for (const key of ['40,34', '40,33', '33,42', '58,42', '40,52']) expect(closed[key]).toBeUndefined();
    const again = land(grove);
    expect(woodCellChanges(closed, again, judge(closed, again)).size).toBe(0);
  });

  it('opens the ground again where the wood was cut down', () => {
    const cells = cellsOf(grove), terrain = land(grove), closed = applied(cells, woodCellChanges(cells, terrain, judge(cells, terrain)));
    const felled = Object.fromEntries(Object.entries(closed).map(([key, cell]) => [key, { ...cell, parts: (cell.parts ?? []).filter(({ slot }) => slot !== 'forest') }])), bare = land(() => null);
    const open = applied(felled, woodCellChanges(felled, bare, judge(felled, bare)));
    expect(Object.values(open).every(({ collision, parts }) => collision === undefined && (parts ?? []).length === 0)).toBe(true);
  });

  it('keeps the kind of land when it closes ground, and when it opens it again', () => {
    const ash = { surface: 'stone', biome: 'volcanic_ash' } as const, bare = land(() => null), terrain = land(grove);
    const cells = Object.fromEntries(Object.entries(cellsOf(grove)).map(([key, cell]) => [key, { ...ash, ...cell }])), closed = applied(cells, woodCellChanges(cells, terrain, judge(cells, terrain)));
    expect(closed['40,42']).toEqual({ ...ash, collision: 'force_block', collisionReason: WOOD_REASON, parts: [{ slot: 'forest', family: 'pine' }] });
    const felled = Object.fromEntries(Object.entries(closed).map(([key, cell]) => [key, { ...cell, parts: (cell.parts ?? []).filter(({ slot }) => slot !== 'forest') }]));
    // Only the land is left, and it is not nothing: a cell without it would turn into the base ground of the map.
    expect(applied(felled, woodCellChanges(felled, bare, judge(felled, bare)))['40,42']).toEqual(ash);
  });

  it('leaves alone what is closed for another reason, and adds to quarters that something else closes', () => {
    const cells = { ...cellsOf(grove), '40,42': { collision: 'force_block', collisionReason: 'lava', parts: [{ slot: 'forest', family: 'pine' }] }, '10,10': { collision: 'force_block', collisionReason: 'a hole' } } satisfies Record<string, MapCellOverride>;
    const terrain = land(grove), changes = woodCellChanges(cells, terrain, judge(cells, terrain), (x, y) => (x === 45 && y === 42 ? 0x000f : 0));
    expect(changes.has('40,42')).toBe(false); expect(changes.has('10,10')).toBe(false);
    const solid = changes.get('45,42')?.parts?.find(({ slot }) => slot === 'solid')?.family;
    expect(solid).toMatch(/^[0-9a-f]{3}f$/);
  });
});
