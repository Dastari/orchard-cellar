/**
 * Paints single squares of a map that somebody is working on (wiki: Roadmap/Studio Redesign, The land brush). It holds the whole map, because what a square
 * looks like depends on the land, the lakes and the shores round it, and takes every change of it as a few tiles. The names it gives a square are those of a
 * publication, so a picture that the world shows already fits without being painted again. Runs in square-painter.worker.ts; knows nothing of a screen.
 */
import type { TerrainPicture, TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import type { PackedSquare } from '@orchard/terrain-painter';
import { groundPicture, groundSquareReader, groundTiles, paintGround } from '@orchard/engine/map-painting/ground-pictures';
import { paintSea, seaPicture, seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallPicture, wallSquareReader, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

/** The ground of a square, its cliffs, and the sea over its open water. Cliffs lie by the grid of the screen: height l is drawn l rows further north. */
export type SquareLayer = 'ground' | 'wall' | 'sea';
export interface SquareSpot { readonly layer: SquareLayer; readonly squareX: number; readonly squareY: number }

const ARRAYS = ['biomes', 'elevations', 'dirtTerraces', 'authoredFarmland', 'masonryStamps', 'cliffStamps', 'cliffFamilies'] as const;
type ArrayField = typeof ARRAYS[number];
type CellParts = NonNullable<WallTerrain['cellParts']>;
type Overrides = NonNullable<WallTerrain['terrainOverrides']>;
type Rest = Pick<WallTerrain, 'cliffFamilyIds' | 'defaultCliffFamily' | 'terrainTransitions'>;

/** A map on its way to a painter. */
export interface MapToPaint extends Pick<WallTerrain, 'width' | 'height' | 'originX' | 'originY' | ArrayField | 'cellParts'>, Rest { readonly overrides: ReadonlyMap<number, Overrides[number]> }
/** What changed on some tiles, by their place in the arrays of the map. */
export interface TilesToPaint extends Rest {
  readonly tiles: readonly number[];
  readonly values: { readonly [K in ArrayField]?: readonly number[] };
  readonly cellParts: readonly (CellParts extends ReadonlyMap<number, infer Parts> ? Parts | null : never)[];
  readonly overrides: readonly (Overrides[number] | null)[];
}

const restOf = ({ cliffFamilyIds, defaultCliffFamily, terrainTransitions }: WallTerrain): Rest => ({
  ...(cliffFamilyIds === undefined ? {} : { cliffFamilyIds: [...cliffFamilyIds] }), ...(defaultCliffFamily === undefined ? {} : { defaultCliffFamily }), ...(terrainTransitions === undefined ? {} : { terrainTransitions }),
});
export function mapToPaint(terrain: WallTerrain): MapToPaint {
  const { width, height, originX, originY, biomes, elevations, dirtTerraces, authoredFarmland, masonryStamps, cliffStamps, cliffFamilies, cellParts } = terrain, overrides = new Map<number, Overrides[number]>();
  // Nearly every tile has none, and a list of nothing for each of them is slow to send.
  terrain.terrainOverrides?.forEach((own, i) => { if (own !== null && own !== undefined) overrides.set(i, own); });
  return {
    width, height, biomes, elevations, dirtTerraces, overrides, ...restOf(terrain),
    ...(originX === undefined ? {} : { originX }), ...(originY === undefined ? {} : { originY }), ...(authoredFarmland === undefined ? {} : { authoredFarmland }), ...(masonryStamps === undefined ? {} : { masonryStamps }),
    ...(cliffStamps === undefined ? {} : { cliffStamps }), ...(cliffFamilies === undefined ? {} : { cliffFamilies }), ...(cellParts === undefined ? {} : { cellParts }),
  };
}
export function tilesToPaint(terrain: WallTerrain, tiles: readonly number[]): TilesToPaint {
  return {
    tiles, ...restOf(terrain), cellParts: tiles.map(i => terrain.cellParts?.get(i) ?? null), overrides: tiles.map(i => terrain.terrainOverrides?.[i] ?? null),
    values: Object.fromEntries(ARRAYS.flatMap(field => { const from = terrain[field]; return from === undefined ? [] : [[field, tiles.map(i => from[i]!)]]; })),
  };
}

/** A painted square with its pixels. `images` tells their sizes; they have no name yet. */
export interface SquarePainting { readonly spot: SquareSpot; readonly key: string; readonly picture: TerrainPicture; readonly sheets: readonly Pick<PackedSquare, 'width' | 'height' | 'data'>[] }

/** Every reader is made when it is first asked for, and again after a change: the sea takes seconds, and most changes do not reach it. */
interface Readers {
  readonly tiles: ReturnType<typeof groundTiles>;
  ground?: ReturnType<typeof groundSquareReader>;
  wall?: ReturnType<typeof wallSquareReader>;
  walls?: ReturnType<typeof wallPainter>;
  sea?: ReturnType<typeof seaSquareReader>;
}

export class SquarePainter {
  #terrain: WallTerrain | null = null;
  #readers: Readers | null = null;

  take(map: MapToPaint): void {
    const { overrides, cellParts, ...rest } = map, terrainOverrides: Overrides[number][] = [];
    for (const [i, own] of overrides) terrainOverrides[i] = own;
    // The painter writes into its map, so it must not be anybody else's.
    const own = Object.fromEntries(ARRAYS.flatMap(field => { const from = map[field]; return from === undefined ? [] : [[field, from.slice()]]; }));
    this.#terrain = { ...rest, ...own as Partial<Pick<WallTerrain, ArrayField>>, cellParts: new Map(cellParts ?? []), terrainOverrides }; this.#readers = null;
  }
  change({ tiles, values, cellParts, overrides, ...rest }: TilesToPaint): void {
    const terrain = this.#map(), parts = terrain.cellParts as Map<number, NonNullable<typeof cellParts[number]>>, families = terrain.terrainOverrides as Overrides[number][], own: { -readonly [K in ArrayField]?: Uint8Array } = {};
    for (const field of ARRAYS) {
      const next = values[field]; if (next === undefined) continue;
      // The first field on a map makes this list.
      const into = (terrain[field] ?? (own[field] = new Uint8Array(terrain.width * terrain.height))) as Uint8Array;
      tiles.forEach((i, at) => { into[i] = next[at]!; });
    }
    tiles.forEach((i, at) => {
      const part = cellParts[at] ?? null, override = overrides[at] ?? null;
      if (part === null) parts.delete(i); else parts.set(i, part);
      if (override === null) delete families[i]; else families[i] = override;
    });
    this.#terrain = { ...terrain, ...own as Partial<Pick<WallTerrain, ArrayField>>, ...rest }; this.#readers = null;
  }

  /** The name of a square's picture, which names everything it shows. Null where it has none: the square then shows its tiles. */
  name({ layer, squareX, squareY }: SquareSpot): string | null { return this.#square(layer, squareX, squareY)?.key ?? null; }
  /** Null as well where a name turns out to stand for nothing, as beside a cliff that does not reach into the square. */
  make(spot: SquareSpot): SquarePainting | null {
    const { layer, squareX, squareY } = spot, readers = this.#read();
    if (layer === 'ground') { const square = readers.ground!(squareX, squareY); if (square === null) return null; const painted = paintGround(square); return this.#done(spot, square.key, [painted, painted.glow], images => groundPicture(square, painted, ...images)); }
    if (layer === 'sea') {
      const square = this.#sea()(squareX, squareY), painted = square === null ? null : paintSea(square); if (square === null || painted === null) return null;
      const sheets = [painted.sea, ...(painted.shore === null ? [] : [painted.shore])];
      return { spot, key: square.key, sheets, picture: seaPicture(square, painted, sheets.map(noName)) };
    }
    const square = readers.wall!(squareX, squareY), painted = square === null ? null : (readers.walls ??= wallPainter(this.#map(), readers.tiles))(square);
    return square === null || painted === null ? null : this.#done(spot, square.key, [painted, painted.glow], images => wallPicture(square, painted, ...images));
  }

  #done(spot: SquareSpot, key: string, [painted, glow]: readonly [PackedSquare, Uint8ClampedArray | undefined], record: (images: readonly TerrainPictureImage[]) => TerrainPicture): SquarePainting {
    const { width, height, data } = painted, sheets = [{ width, height, data }, ...(glow === undefined ? [] : [{ width, height, data: glow }])];
    return { spot, key, sheets, picture: record(sheets.map((sheet, at) => ({ ...noName(sheet), ...(at === 0 ? {} : { glowOf: 0 }) }))) };
  }
  #square(layer: SquareLayer, squareX: number, squareY: number): { readonly key: string } | null {
    const readers = this.#read(); return layer === 'ground' ? readers.ground!(squareX, squareY) : layer === 'wall' ? readers.wall!(squareX, squareY) : this.#sea()(squareX, squareY);
  }
  #map(): WallTerrain { if (this.#terrain === null) throw new Error('square_painter_has_no_map'); return this.#terrain; }
  #read(): Readers {
    if (this.#readers !== null) return this.#readers;
    const terrain = this.#map(), tiles = groundTiles(terrain, true);
    return this.#readers = { tiles, ground: groundSquareReader(terrain, true, tiles), wall: wallSquareReader(terrain, tiles) };
  }
  #sea(): NonNullable<Readers['sea']> { const readers = this.#read(); return readers.sea ??= seaSquareReader(this.#map(), true, readers.tiles); }
}
const noName = ({ width, height }: Pick<PackedSquare, 'width' | 'height'>): TerrainPictureImage => ({ hash: '', byteLength: 0, width, height });
