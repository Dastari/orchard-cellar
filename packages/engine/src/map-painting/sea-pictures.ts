/**
 * Which squares of a map get painted water, sea or fresh, and what the painter is told about them (wiki: Roadmap/Oceans). The picture lies over the ground of
 * its square and covers open water only. How deep the water is follows from the way to the nearest land, and where the current of a river runs from the whole
 * river, so nothing about it has to be put on the map by hand.
 */
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { CURRENT_CELLS as FINE, SEA_PAINTER_VERSION, TILE_PIXELS, paintSeaSquare, sameSeaShape, seaOfMap, seaSquareKey, type PaintedSea, type SeaSquareInput } from '@orchard/terrain-painter';
import { groundSquareReader, groundTiles, paintGround, type GroundTerrain, type PictureFit, type SquarePlace } from './ground-pictures.js';
import { landTiles } from './land-tiles.js';

export const SEA_PAINTER = 'sea';
/** The climate a land gives the water round it. Every other land has the usual one. */
const CLIMATE_OF_BIOME: Readonly<Record<string, string>> = { volcanic_ash: 'volcanic', lava: 'volcanic', black_beach: 'volcanic', desert: 'warm', desert_ridge: 'warm', desert_shore: 'warm', savanna: 'warm' };
const CLIMATE_OF_LAND: Readonly<Record<string, string>> = { snow: 'cold', swamp: 'swamp', jungle: 'warm', desert: 'warm', volcanic: 'volcanic' };
/** Ground one can wade in from. */
const SAND: ReadonlySet<string> = new Set(['sand', 'dsand', 'blackbeach']);
/** Without painted cliffs the land of ash shows tiles, and this near to it the sea ends along them. */
const NEAR = 5;
const FRESH: ReadonlySet<string> = new Set(['freshwater', 'oasis_water']);
/** A bridge crosses at most this many tiles of water. Below it the current runs on. */
const BRIDGE = 3;

export interface SeaSquare {
  readonly squareX: number; readonly squareY: number; readonly key: string;
  /** Water lies in the square itself. One that has it only beside it gets the edge of it, or nothing: only the painter knows. */
  readonly certain: boolean;
  readonly input: SeaSquareInput;
}

/** Reads single squares of a terrain. Null where there is no water. */
export function seaSquareReader(terrain: GroundTerrain, cliffs = false, tiles = groundTiles(terrain, cliffs)): (squareX: number, squareY: number) => SeaSquare | null {
  const { kind, quiet, level, biome, ember } = tiles, lands = landTiles(terrain, tiles), { width: w, height: h } = terrain, left = terrain.originX ?? 0, top = terrain.originY ?? 0;
  const biomes = Array.from({ length: w * h }, (_, i) => biome(left + i % w, top + Math.floor(i / w)));
  const kinds = biomes.map((land, i) => land === 'water' ? 'sea' : kind(left + i % w, top + Math.floor(i / w)));
  // Where somebody painted a land, that land says it, whatever the ground is for feet and animals.
  const painted = (i: number): string | null => { const x = left + i % w, y = top + Math.floor(i / w); return biomes[i] !== 'water' && lands?.here(Math.floor(x / TERRAIN_PICTURE_SQUARE), Math.floor(y / TERRAIN_PICTURE_SQUARE)) ? CLIMATE_OF_LAND[lands.land(x, y)] ?? null : null; };
  const climateOf = (i: number): string | null => painted(i) ?? CLIMATE_OF_BIOME[biomes[i]!] ?? CLIMATE_OF_LAND[kinds[i]!.split('.')[0]!] ?? null;
  const flows = (i: number): boolean => FRESH.has(biomes[i]!) || biomes[i] === 'waterfall';
  const crosses = (i: number, step: number): boolean => { let before = 0, after = 0; for (let k = BRIDGE; k > 0; k -= 1) { if (flows(i - step * k)) before = k; if (flows(i + step * k)) after = k; } return before > 0 && after > 0 && before + after <= BRIDGE + 1; };
  // Water that a painted land draws itself, such as a bog, stays as that land has it.
  const still = lands === null ? undefined : (a: number, b: number): boolean => { const wet = lands.here(Math.floor(a / TERRAIN_PICTURE_SQUARE), Math.floor(b / TERRAIN_PICTURE_SQUARE)) ? lands.water(a, b) : null; return wet !== null && wet !== 'fresh' && wet !== 'sea'; };
  // A quay is a shore too: the water beside it is not the deep sea.
  const sea = seaOfMap({
    w, h, wet: i => biomes[i] === 'water', sand: i => terrain.elevations[i] === 0 && SAND.has(kinds[i]!), climate: climateOf,
    fresh: i => FRESH.has(biomes[i]!) && still?.(left + i % w, top + Math.floor(i / w)) !== true, fall: i => biomes[i] === 'waterfall', under: i => biomes[i] === 'paving' && (kinds[i] === 'fresh' || crosses(i, 1) || crosses(i, w)), level: i => terrain.elevations[i]!,
  });
  const tile = (f: (x: number, y: number) => number) => (x: number, y: number): number => f(x - left, y - top);
  // Such a cliff has no height, but where it stands in the water the sea breaks on it all the same.
  const stamps = terrain.cliffStamps, stamped = (x: number, y: number): boolean => x >= left && y >= top && x < left + w && y < top + h && stamps?.[(y - top) * w + x - left] === 1 && biome(x, y) === 'water';
  // The land of ash stands on painted cliffs over a lower sea: its wall hides one row of water, and at its round corners the water goes on below the land.
  const steep = cliffs && ember !== null, coast = (x: number, y: number): boolean => steep && ember.near(x, y) && !ember.lowSea(x, y) && !ember.lowSand(x, y);
  const touched = (x: number, y: number): boolean => { if (!coast(x, y) || level(x, y) !== 0) return false; for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) if (ember!.lowSea(x + a, y + b)) return true; return false; };
  // Where a rock ends on black sand at the waterline, the water goes on below it for one tile more: the round corner of the shore would stay open there.
  const sandy = (x: number, y: number): boolean => ember!.lowSand(x, y), beside = (x: number, y: number, is: (x: number, y: number) => boolean): boolean => is(x - 1, y) || is(x + 1, y) || is(x, y - 1) || is(x, y + 1);
  const washed = (x: number, y: number): boolean => touched(x, y) || (coast(x, y) && level(x, y) === 0 && (beside(x, y, sandy) || sandy(x - 1, y - 1) || sandy(x + 1, y - 1)) && beside(x, y, touched));
  const standing = steep ? (x: number, y: number): boolean => coast(x, y) || coast(x, y - 1) : stamps === undefined ? undefined : stamped;
  const seen = steep ? (x: number, y: number): string => washed(x, y) ? 'sea' : kind(x, y) : kind, height = steep ? (x: number, y: number): number => coast(x, y) && !washed(x, y) ? Math.max(1, level(x, y)) : Math.max(0, level(x, y)) : level;
  const grounds = lands === null ? null : groundSquareReader(terrain, cliffs, tiles);
  return (squareX, squareY) => {
    const x0 = squareX * TERRAIN_PICTURE_SQUARE, y0 = squareY * TERRAIN_PICTURE_SQUARE, end = TERRAIN_PICTURE_SQUARE + NEAR;
    const alone = !cliffs && ember?.landIn(x0 - NEAR, y0 - NEAR, x0 + end, y0 + end) === true;
    const bank = grounds !== null && lands!.here(squareX, squareY) ? grounds(squareX, squareY) : null;
    const input: SeaSquareInput = { x0, y0, kind: seen, quiet, level: height, depth: tile(sea.depth), sand: tile(sea.sand), climate: (x, y) => sea.climate(x - left, y - top),
      flow: (x, y) => sea.flow!(x - left * FINE, y - top * FINE), mouth: tile(sea.mouth!), under: (x, y) => sea.under!(x - left, y - top), ...(still === undefined ? {} : { still }), ...(bank === null ? {} : { bank: { key: bank.key, paint: () => paintGround(bank) } }), ...(standing === undefined ? {} : { standing }), ...(alone ? { own: () => true } : {}) };
    const key = seaSquareKey(input);
    if (key === null) return null;
    let certain = false;
    for (let y = y0; y < y0 + TERRAIN_PICTURE_SQUARE && !certain; y += 1) for (let x = x0; x < x0 + TERRAIN_PICTURE_SQUARE; x += 1) { const name = seen(x, y); if ((name === 'sea' || name === 'fresh') && still?.(x, y) !== true) { certain = true; break; } }
    return { squareX, squareY, key, certain, input };
  };
}

/** Every square of the terrain with water in it, row by row. */
export function seaSquares(terrain: GroundTerrain, cliffs = false): readonly SeaSquare[] {
  const read = seaSquareReader(terrain, cliffs), left = terrain.originX ?? 0, top = terrain.originY ?? 0, found: SeaSquare[] = [];
  for (let squareY = Math.floor(top / TERRAIN_PICTURE_SQUARE); squareY * TERRAIN_PICTURE_SQUARE < top + terrain.height; squareY += 1) {
    for (let squareX = Math.floor(left / TERRAIN_PICTURE_SQUARE); squareX * TERRAIN_PICTURE_SQUARE < left + terrain.width; squareX += 1) {
      const square = read(squareX, squareY);
      if (square !== null) found.push(square);
    }
  }
  return found;
}

export const paintSea = ({ input }: Pick<SeaSquare, 'input'>): PaintedSea | null => paintSeaSquare(input);

const drawn = new Map<string, boolean>();
/** Whether a square has a picture at all. One without water of its own is painted to find out, once for each name; there are few of them. */
export function hasSeaPicture(square: Pick<SeaSquare, 'key' | 'certain' | 'input'>): boolean {
  if (square.certain) return true;
  const known = drawn.get(square.key) ?? paintSea(square) !== null;
  drawn.set(square.key, known);
  return known;
}

/** The record of a painted square, once its pictures have names. The way to the shore is a picture of its own, for the wash that the game makes from it. */
export const seaPicture = ({ squareX, squareY, key }: Pick<SeaSquare, 'squareX' | 'squareY' | 'key'>, { sea, shore }: Pick<PaintedSea, 'sea' | 'shore'>, images: readonly TerrainPictureImage[]): TerrainPicture =>
  ({ squareX, squareY, painter: SEA_PAINTER, version: SEA_PAINTER_VERSION, key, density: TILE_PIXELS, images, pieces: [...sea.pieces, ...(shore?.pieces ?? []).map(piece => ({ ...piece, image: 1 }))] });

/** The same picture in another place: the open sea has few pictures and many squares. */
export const seaPictureAt = (picture: TerrainPicture, { squareX, squareY }: SquarePlace): TerrainPicture => picture.squareX === squareX && picture.squareY === squareY ? picture : { ...picture, squareX, squareY };

/**
 * Which of the painted squares still fit the terrain. One whose water has the same shape stays although its depth is out of date, and is named among the
 * older ones: a new pier would otherwise bring the old water back for forty tiles round it. A map without any painted sea keeps its water tiles.
 */
export function fitSeaPictures(terrain: GroundTerrain, painted: Iterable<TerrainPicture>, cliffs = false): PictureFit {
  const seas = [...painted].filter(({ painter }) => painter === SEA_PAINTER), known = new Map(seas.map(picture => [picture.key, picture]));
  const pictures: TerrainPicture[] = [], older: SquarePlace[] = [], stale: SquarePlace[] = [];
  if (seas.length === 0) return { pictures, older, stale };
  const before = new Map(seas.map(picture => [`${picture.squareX},${picture.squareY}`, picture]));
  for (const square of seaSquares(terrain, cliffs)) {
    const { squareX, squareY, key, input } = square, now = known.get(key), old = now === undefined ? before.get(`${squareX},${squareY}`) : undefined;
    const picture = now ?? (old !== undefined && sameSeaShape(seaSquareKey(input, old.version) ?? '', old.key) ? old : undefined);
    if (picture === undefined) { if (hasSeaPicture(square)) stale.push({ squareX, squareY }); continue; }
    pictures.push(seaPictureAt(picture, square));
    if (now === undefined) older.push({ squareX, squareY });
  }
  return { pictures, older, stale };
}
