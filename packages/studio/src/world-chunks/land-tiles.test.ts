import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type CellPart, type SurvivalBiome } from '@orchard/sim';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { LAND_CLEAR_WATERS, LAND_PAINTER_VERSION, SEA_CLIMATES, landSquareKey } from '@orchard/terrain-painter';
import { fitGroundPictures, groundPicture, groundSquareReader, groundSquares, groundTiles, paintGround, type GroundSquare } from '@orchard/engine/map-painting/ground-pictures';
import { assertLooksWanted, islandsWithNewLook, landIsKnown, landTiles } from '@orchard/engine/map-painting/land-tiles';
import { mapRefusalWords } from './refusal-words.js';
import { seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallSquareReader, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const WIDE = 160, HIGH = 64, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
type Parts = Readonly<Record<string, string>>;
interface Brush { biome(x: number, y: number, name: SurvivalBiome): void; level(x: number, y: number, value: number): void; parts(x: number, y: number, parts: Parts): void }
/** Two islands of meadow, 40 x 40 tiles, with 56 tiles of sea between them. */
function islands(change: (at: Brush) => void = () => undefined): WallTerrain {
  const cells = WIDE * HIGH, biomes = new Uint8Array(cells).fill(code('water')), elevations = new Int16Array(cells), cellParts = new Map<number, readonly CellPart[]>();
  for (let y = 12; y < 52; y += 1) for (let x = 12; x < 52; x += 1) for (const at of [x, x + 96]) biomes[y * WIDE + at] = code('meadow');
  change({ biome: (x, y, name) => { biomes[y * WIDE + x] = code(name); }, level: (x, y, value) => { elevations[y * WIDE + x] = value; }, parts: (x, y, parts) => { cellParts.set(y * WIDE + x, Object.entries(parts).map(([slot, family]) => ({ slot, family }) as CellPart)); } });
  return { width: WIDE, height: HIGH, biomes, elevations, dirtTerraces: new Uint8Array(cells), authoredFarmland: new Uint8Array(cells), cellParts, terrainTransitions: [], defaultCliffFamily: 'stone_1' } as unknown as WallTerrain;
}
const box = (x0: number, y0: number, x1: number, y1: number, each: (x: number, y: number) => void): void => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) each(x, y); };
/** Snow in the east half of the first island. */
const snowy = (change: (at: Brush) => void = () => undefined, parts: Parts = { land: 'snow' }): WallTerrain => islands(at => { box(32, 12, 52, 52, (x, y) => { at.parts(x, y, parts); }); change(at); });
const lands = (terrain: WallTerrain) => landTiles(terrain, groundTiles(terrain, true))!;
const painted = (square: GroundSquare): TerrainPicture => groundPicture(square, { pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0 }] }, { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 });

describe('lands that are painted on a map', () => {
  it('gives an island to the painter of lands as soon as it has one, and leaves the others alone', () => {
    expect(landTiles(islands(), groundTiles(islands(), true))).toBeNull();
    const terrain = snowy(), before = groundSquares(islands()).map(painted), after = groundSquares(terrain).map(painted);
    expect([...new Set(after.filter(({ squareX }) => squareX < 5).map(({ painter }) => painter))]).toEqual(['land']);
    expect(after.filter(({ squareX }) => squareX >= 5)).toEqual(before.filter(({ squareX }) => squareX >= 5));
    expect(after.map(({ squareX, squareY }) => [squareX, squareY])).toEqual(before.map(({ squareX, squareY }) => [squareX, squareY]));
    // A name the painter does not know, or a land the owner has not approved, changes nothing.
    for (const name of ['atlantis', 'crystal']) { expect(landIsKnown(name)).toBe(false); expect(groundSquares(snowy(undefined, { land: name })).map(painted)).toEqual(before); }
  });

  it('lets two lands thin out into each other where they meet, and only there', () => {
    const { input, land } = lands(snowy()), { ground, water } = input(16, 16);
    expect([ground(20, 30), ground(27, 30)]).toEqual(['grass', 'grass']);
    expect(['snow', 'thinsnow']).toContain(ground(44, 30));
    const shown = new Set<string>(); box(29, 14, 35, 50, (x, y) => { shown.add(land(x, y)); }); expect([...shown].sort()).toEqual(['green', 'snow']);
    box(12, 12, 28, 52, (x, y) => { expect(land(x, y)).toBe('green'); }); box(36, 12, 52, 52, (x, y) => { expect(land(x, y)).toBe('snow'); });
    expect(water!(5, 30)).toBe('sea');
    // A hard edge.
    const hard = lands(islands(at => { box(28, 12, 52, 52, (x, y) => { at.parts(x, y, x < 32 ? { belt: '0' } : { land: 'snow', belt: '0' }); }); })); box(12, 12, 52, 52, (x, y) => { expect(hard.land(x, y)).toBe(x < 32 ? 'green' : 'snow'); });
  });

  it('gives a path and a beach the look of their land, or the one the map names', () => {
    const { input } = lands(snowy(({ biome, parts }) => {
      box(12, 36, 52, 38, (x, y) => { biome(x, y, 'paving'); parts(x, y, { ...(x >= 32 ? { land: 'snow' } : {}), 'path:cobble': x < 24 ? 'desert' : 'own' }); });
      box(50, 12, 52, 30, (x, y) => { biome(x, y, 'beach'); });
    })), { ground, water, path } = input(16, 16);
    expect([path!(20, 36), path!(26, 36), path!(42, 36), path!(42, 40)]).toEqual(['desert.cobble', 'green.cobble', 'snow.cobble', null]);
    expect(ground(51, 20)).toBe('beach');
    // Painting never closes or opens a tile: water is where the map has water.
    expect([water!(40, 33), ground(40, 33)]).toEqual([null, expect.any(String)]);
  });

  describe('the water of a lake or a river', () => {
    const moving = new Set(LAND_CLEAR_WATERS), lake = (x0: number, y0: number, x1: number, y1: number, parts: (x: number) => Parts | null) => (at: Brush): void => box(x0, y0, x1, y1, (x, y) => { at.biome(x, y, 'freshwater'); const own = parts(x); if (own) at.parts(x, y, own); });
    const watersOf = (terrain: WallTerrain, x0: number, y0: number, x1: number, y1: number): readonly (string | null)[] => { const { water } = lands(terrain), found = new Set<string | null>(); box(x0, y0, x1, y1, (x, y) => { found.add(water(x, y)); }); return [...found].sort(); };

    it('takes the water of its land where all of it lies there, right up to the next land', () => {
      expect(watersOf(snowy(lake(32, 24, 44, 34, () => ({ land: 'snow' }))), 32, 24, 44, 34)).toEqual(['cold']);
      expect(watersOf(snowy(lake(36, 24, 44, 34, x => ({ land: 'snow', kind_of_water: x < 40 ? 'hole' : 'cold' }))), 36, 24, 44, 34)).toEqual(['cold', 'hole']);
    });

    it('moves all over where a part of it lies in a land whose water moves, and only its banks change', () => {
      const change = lake(24, 24, 44, 34, x => (x < 32 ? null : { land: 'snow' })), terrain = snowy(change), { water, input } = lands(terrain);
      expect(watersOf(terrain, 24, 24, 44, 34)).toEqual(['fresh']); expect(input(32, 16).water!(40, 30)).toBe('fresh'); expect(input(32, 16).ground(45, 30)).toMatch(/snow/);
      // One tile is enough, over a corner too; the next lake is a lake of its own.
      const corner = snowy(at => { change(at); lake(36, 40, 44, 44, () => ({ land: 'snow' }))(at); }); expect(lands(corner).water(40, 42)).toBe('cold');
      expect(watersOf(snowy(at => { lake(33, 24, 44, 34, () => ({ land: 'snow' }))(at); lake(31, 34, 33, 35, () => null)(at); }), 31, 24, 44, 35).filter(name => name !== null)).toEqual(['fresh']);
      expect(water(20, 30)).toBeNull();
    });

    it('moves where it runs into the sea', () => { expect(watersOf(snowy(lake(40, 30, 52, 32, () => ({ land: 'snow' }))), 40, 30, 52, 32)).toEqual(['fresh']); });

    it('never moves in one place and stands painted in another, however the lands are laid', () => {
      let seed = 7; const roll = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; }, seen = new Set<string>();
      for (let round = 0; round < 40; round += 1) {
        const cells = new Map<string, { wet?: true; parts: Record<string, string> }>(), cell = (x: number, y: number) => { const name = `${x},${y}`; if (!cells.has(name)) cells.set(name, { parts: {} }); return cells.get(name)!; };
        for (let one = 0; one < 5; one += 1) { const x0 = 13 + roll(28), y0 = 13 + roll(28); box(x0, y0, Math.min(51, x0 + 1 + roll(16)), Math.min(51, y0 + 1 + roll(9)), (x, y) => { cell(x, y).wet = true; }); }
        for (let one = 0; one < 4; one += 1) { const x0 = 12 + roll(26), y0 = 12 + roll(26), land = ['snow', 'swamp', 'desert', 'green', 'jungle'][roll(5)]!, other: Parts = roll(4) === 0 ? { kind_of_water: ['fresh', 'hole', 'glow'][roll(3)]! } : {}; box(x0, y0, Math.min(52, x0 + 26), Math.min(52, y0 + 26), (x, y) => { cell(x, y).parts = { land, ...other }; }); }
        const terrain = islands(at => { for (const [name, { wet, parts }] of cells) { const [x, y] = name.split(',').map(Number) as [number, number]; if (wet) at.biome(x, y, 'freshwater'); if (parts['land']) at.parts(x, y, parts); } }), { input } = lands(terrain), water = input(16, 16).water!;
        box(12, 12, 52, 52, (x, y) => {
          const own = water(x, y); if (own === null) return; seen.add(own);
          for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]] as const) { const next = water(x + a, y + b); if (next !== null) expect(moving.has(next), `${round}: ${x},${y} ${own} beside ${next}`).toBe(moving.has(own)); }
        });
      }
      expect(seen.size).toBeGreaterThan(4);
    });
  });

  it('keeps the trodden trails of an island that changes its painter', () => {
    const plain = groundSquareReader(snowy())(1, 1)!, worn = groundSquareReader(snowy(({ parts }) => { box(18, 20, 30, 21, (x, y) => { parts(x, y, { 'path:trodden': 'any' }); }); }))(1, 1)!;
    expect(worn.key).not.toBe(plain.key);
    const [before, after] = [paintGround(plain), paintGround(worn)]; expect(Buffer.compare(Buffer.from(before.data), Buffer.from(after.data))).not.toBe(0);
    expect(after.key).toBe(worn.key);
  });

  it('builds the cliffs of a land from its rock, and names it in their picture', () => {
    const hill = (change: (at: Brush) => void = () => undefined, parts?: Parts) => snowy(at => { box(38, 24, 46, 32, (x, y) => { at.level(x, y, 1); }); change(at); }, parts), terrain = hill();
    const read = (from: WallTerrain) => wallSquareReader(from)(2, 1)!, square = read(terrain);
    expect(square.input.kind(42, 28)).toEqual([{ land: 'snow', share: 1, rock: 'snow' }]);
    expect(square.key.split('.')[1]).toBe(String(LAND_PAINTER_VERSION));
    const named = read(hill(undefined, { land: 'snow', rock: 'crag' })); expect(named.input.kind(42, 28)).toEqual([{ land: 'snow', share: 1, rock: 'crag' }]); expect(named.key).not.toBe(square.key);
    const pictures = [square, named].map(one => Buffer.from(wallPainter(terrain)(one)!.data)); expect(Buffer.compare(pictures[0]!, pictures[1]!)).not.toBe(0);
    // The hill of the other island keeps the picture it had.
    const other = (from: (change: (at: Brush) => void) => WallTerrain) => wallSquares(from(({ level }) => { box(134, 24, 142, 32, (x, y) => { level(x, y, 1); }); })).filter(({ squareX }) => squareX > 5).map(({ key }) => key);
    expect(other(snowy)).toEqual(other(islands)); expect(other(islands).length).toBeGreaterThan(0);
  });

  it('builds a high desert from desert rock without any painted land', () => {
    const hill = (biome: SurvivalBiome) => wallSquareReader(islands(at => { box(38, 24, 46, 32, (x, y) => { at.level(x, y, 1); if (x < 43) at.biome(x, y, biome); }); }))(2, 1)!, desert = hill('desert'), green = hill('meadow');
    expect([40, 45].map(x => desert.input.kind(x, 28))).toEqual(['desert', 'layers']); expect([40, 45].map(x => green.input.kind(x, 28))).toEqual(['layers', 'layers']); expect(desert.key).not.toBe(green.key);
    // Low desert is no cliff.
    expect(desert.input.kind(30, 28)).toBe('layers');
  });

  it('leaves an island of ash and fire to its own painter until all of its ash is painted', () => {
    const ash = (parts: Parts | null) => snowy(at => { box(14, 14, 28, 28, (x, y) => { at.biome(x, y, 'volcanic_ash'); if (parts) at.parts(x, y, parts); }); });
    expect(landTiles(ash(null), groundTiles(ash(null), true))).toBeNull();
    const terrain = ash({ land: 'volcanic' }), tiles = lands(terrain);
    expect(tiles.here(1, 1)).toBe(true); expect(['ash', 'cinder']).toContain(tiles.input(16, 16).ground(20, 20));
    // Painted ash does not lower the sea round it.
    expect(groundTiles(terrain, true).level(5, 16)).toBe(0);
  });

  it('keeps pictures that still fit, and names those that a change reaches', () => {
    const terrain = snowy(), pictures = groundSquares(terrain).map(painted);
    expect(fitGroundPictures(terrain, pictures, true)).toEqual({ pictures, older: [], stale: [] });
    const changed = fitGroundPictures(snowy(({ parts }) => { parts(24, 24, { ground: 'heath' }); }), pictures, true);
    expect(changed.stale).toEqual([{ squareX: 1, squareY: 1 }]);
    // Today's pictures of the island do not pass for pictures of its lands.
    expect(fitGroundPictures(terrain, groundSquares(islands()).map(painted), true).stale.every(({ squareX }) => squareX < 5)).toBe(true);
    const older = groundSquares(terrain).map(square => square.lands ? { ...painted(square), version: 1, key: landSquareKey(square.lands, 1)! } : painted(square));
    const kept = fitGroundPictures(terrain, older, true); expect(kept.stale).toEqual([]); expect(kept.older).toHaveLength(16);
  });

  it('tells the sea which land it washes', () => {
    const climates = (terrain: WallTerrain, squareX: number): ReadonlySet<string> => { const { input } = seaSquareReader(terrain, true)(squareX, 1)!, found = new Set<string>(); box(squareX * 16, 16, squareX * 16 + 16, 32, (x, y) => { const one = input.climate?.(x, y); if (one) found.add(String(one)); }); return found; };
    const [plain, cold] = [islands(), snowy()]; expect([...climates(cold, 3)]).not.toEqual([...climates(plain, 3)]);
    expect([...climates(cold, 3)].every(shares => Number(shares.split(',')[SEA_CLIMATES.indexOf('cold')]) > 0)).toBe(true);
    expect([...climates(cold, 9)]).toEqual([...climates(plain, 9)]);
  });

  describe('the look of a whole island', () => {
    const stroke = islands(({ parts }) => { parts(20, 20, { land: 'snow' }); }), first = '0,0,63,63,16';
    it('never changes unnoticed: one stroke names the island that it would change', () => {
      expect(islandsWithNewLook(islands(), islands())).toEqual([]);
      const [island, ...more] = islandsWithNewLook(islands(), stroke); expect(more).toEqual([]);
      expect(island).toMatchObject({ id: first, tiles: { left: 0, top: 0, right: 63, bottom: 63 } }); expect(island!.squares).toHaveLength(16);
      // Every picture that changes far from the stroke lies on an island that is asked about.
      const now = new Map(groundSquares(islands()).map(({ squareX, squareY, key }) => [`${squareX},${squareY}`, key])), changed = groundSquares(stroke).filter(({ squareX, squareY, key }) => now.get(`${squareX},${squareY}`) !== key);
      expect(changed.length).toBeGreaterThan(9); for (const { squareX, squareY } of changed) expect(island!.squares).toContainEqual({ squareX, squareY });
      // Once it has the look, further strokes on it are no question. Another island is one of its own, and so is one that is tied to it.
      expect(islandsWithNewLook(stroke, snowy())).toEqual([]);
      expect(islandsWithNewLook(stroke, snowy(({ parts }) => { parts(130, 30, { land: 'swamp' }); })).map(({ tiles }) => tiles.left)).toEqual([96]);
      expect(islandsWithNewLook(stroke, snowy(({ biome }) => { box(52, 30, 108, 32, (x, y) => { biome(x, y, 'meadow'); }); })).map(({ tiles }) => tiles.left)).toEqual([96]);
    });

    it('comes back completely when the stroke is undone, pictures included', () => {
      const before = groundSquares(islands()).map(painted); expect(fitGroundPictures(stroke, before).stale).toHaveLength(16);
      expect(fitGroundPictures(islands(), before)).toEqual({ pictures: before, older: [], stale: [] });
      expect(groundSquares(islands()).map(({ key }) => key)).toEqual(before.map(({ key }) => key));
    });

    it('does not go live without a yes to this island, nor without its pictures', () => {
      const shown = groundSquares(islands()).map(painted), fresh = groundSquares(stroke).map(painted);
      const publish = (pictures: readonly TerrainPicture[], wanted?: readonly string[]) => (): void => { assertLooksWanted(islands, stroke, fitGroundPictures(stroke, pictures).stale, wanted); };
      // No is what happens when nobody was asked, and a yes to something else is none.
      for (const wanted of [undefined, [], ['0,0,15,15,1']]) expect(publish(fresh, wanted)).toThrow(`island_new_look_not_confirmed:${first}`);
      expect(publish(shown, [first])).toThrow(`island_new_look_not_painted:${first}`); expect(publish([...shown, ...fresh], [first])).not.toThrow();
      // Taking the stroke back, and any change of a map without painted lands, asks nothing.
      expect(() => { assertLooksWanted(() => stroke, islands(), [], []); assertLooksWanted(() => { throw new Error('not read'); }, islands(({ biome }) => { biome(20, 20, 'freshwater'); }), []); }).not.toThrow();
      expect(mapRefusalWords(`island_new_look_not_confirmed:${first}`)).toBe('Not published: a land you painted would change the look of the whole island, and nobody has said yes to that yet.');
    });
  });
});
