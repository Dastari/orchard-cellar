/**
 * Which squares of a map get painted forest, and what the painter is told about them (wiki: Roadmap/Cliffs). A tile says which kind of forest stands on
 * it, or that a way runs below the crowns of the trees beside it; the picture and the closed ground follow from that. Squares lie on the screen grid,
 * like those of the cliffs, because crowns reach over the tiles north of their trunks.
 */
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { pictureOutline } from '../picture-outline.js';
import type { TerrainArray } from '../terrain-array.js';
import { TILE_PIXELS, WOOD_COVERED, WOOD_KINDS, WOOD_PAINTER_VERSION, WOOD_WAY, paintWoodRoof, paintWoodSquare, woodSquareKey, type PaintedWood, type WoodPicture, type WoodSet, type WoodSquareInput } from '@orchard/terrain-painter/wood';
import type { PictureFit, SquarePlace } from './ground-pictures.js';

export const WOOD_PAINTER = 'wood';
export const WOOD_SLOT = 'forest';
/** Nobody walks there, so no trunk has to keep a way open. */
const WET: ReadonlySet<string> = new Set(['water', 'freshwater', 'oasis_water', 'waterfall', 'lava']);
const KNOWN: ReadonlySet<string> = new Set([...WOOD_KINDS, WOOD_WAY, WOOD_COVERED]);
/** How far the trees of a square can stand from it, in tiles: at its sides, north of it and south of it. */
const REACH = { side: 9, north: 8, south: 17 } as const, HIGHEST = 15;

export type WoodTerrain = Pick<TerrainArray, 'width' | 'height' | 'originX' | 'originY' | 'biomes' | 'elevations' | 'cellParts'>;
export interface WoodSquare {
  readonly squareX: number; readonly squareY: number;
  /** Everything on the map that the picture shows, and the version of the painter. */
  readonly key: string;
  readonly input: WoodSquareInput;
  /** A tree stands in it for all to see. Another square may get a few crowns from its neighbour, or nothing at all. */
  readonly certain: boolean;
}

/** The forest a map names: tile by tile, and all its tiles. A kind the painter does not have counts as open ground and is named in `unknown`. */
export function woodTiles(terrain: WoodTerrain): Required<Pick<WoodSquareInput, 'level' | 'wood' | 'wet'>> & { readonly tiles: readonly (readonly [x: number, y: number])[]; readonly unknown: readonly string[] } {
  const { width, height } = terrain, left = terrain.originX ?? 0, top = terrain.originY ?? 0, named = new Map<number, string>(), tiles: [number, number][] = [], unknown = new Set<string>();
  for (const [at, parts] of terrain.cellParts ?? []) {
    const name = parts.find(({ slot }) => slot === WOOD_SLOT)?.family;
    if (name === undefined) continue;
    if (!KNOWN.has(name)) { unknown.add(name); continue; }
    named.set(at, name);
    if (name !== WOOD_WAY) tiles.push([left + at % width, top + Math.floor(at / width)]);
  }
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;
  return {
    tiles, unknown: [...unknown].sort(),
    level: (x, y) => { const i = at(x, y); return i < 0 ? 0 : Math.max(0, terrain.elevations[i]!); },
    wood: (x, y) => named.get(at(x, y)) ?? null,
    wet: (x, y) => { const i = at(x, y); return i < 0 || WET.has(SURVIVAL_BIOMES[terrain.biomes[i]!] ?? 'water'); },
  };
}

/** Reads single squares. Null where no tree is near; `certain` is not said, because one square alone does not tell. */
export function woodSquareReader(terrain: WoodTerrain, { level, wood, wet }: Pick<ReturnType<typeof woodTiles>, 'level' | 'wood' | 'wet'> = woodTiles(terrain)): (squareX: number, squareY: number) => Omit<WoodSquare, 'certain'> | null {
  return (squareX, squareY) => {
    const input: WoodSquareInput = { x0: squareX * TERRAIN_PICTURE_SQUARE, y0: squareY * TERRAIN_PICTURE_SQUARE, level, wood, wet }, key = woodSquareKey(input);
    return key === null ? null : { squareX, squareY, key, input };
  };
}

/** Every square of the terrain that may show painted forest, row by row. */
export function woodSquares(terrain: WoodTerrain): readonly WoodSquare[] {
  const forest = woodTiles(terrain), { level, tiles } = forest, read = woodSquareReader(terrain, forest), size = TERRAIN_PICTURE_SQUARE, near = new Map<string, boolean>(), found: WoodSquare[] = [];
  /** Higher ground in front hides the tile. */
  const hidden = (x: number, y: number): boolean => { const own = level(x, y); for (let l = own + 1; l <= HIGHEST; l += 1) if (level(x, y - own + l) >= l) return true; return false; };
  for (const [x, y] of tiles) {
    const row = y - level(x, y), ownX = Math.floor(x / size), ownY = Math.floor(row / size);
    for (let b = Math.floor((row - REACH.south) / size); b <= Math.floor((row + REACH.north) / size); b += 1) for (let a = Math.floor((x - REACH.side) / size); a <= Math.floor((x + REACH.side) / size); a += 1) {
      const name = `${b},${a}`;
      if (near.get(name) !== true) near.set(name, a === ownX && b === ownY && !hidden(x, y));
    }
  }
  for (const [squareY, squareX, certain] of [...near].map(([name, sure]) => [...name.split(',').map(Number), sure] as [number, number, boolean]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    // A record cannot name a square beyond the map's corner.
    if (squareX < 0 || squareY < 0) continue;
    const square = read(squareX, squareY);
    if (square !== null) found.push({ ...square, certain });
  }
  return found;
}

/** Paints squares one after another. `sets`: the trees of every kind that the map names. Each kind has one closed roof that all squares share. */
export function woodPainter(sets: Readonly<Record<string, WoodSet>>): { readonly square: (square: Pick<WoodSquare, 'input'>) => PaintedWood | null; readonly roof: (kind: string) => WoodPicture } {
  const roofs: Record<string, WoodPicture> = Object.fromEntries(Object.entries(sets).map(([kind, set]) => [kind, paintWoodRoof(set)]));
  return { square: ({ input }) => paintWoodSquare(input, sets, roofs), roof: kind => roofs[kind]! };
}

/** The kinds whose roof a painted square is cut from, in the order of its pictures. */
export const woodRoofs = ({ pieces }: Pick<PaintedWood, 'pieces'>): readonly string[] => [...new Set(pieces.flatMap(({ roof }) => roof ?? []))].sort();
/** What a picture covers, for the opening round a player: worked out here, because the game reads no pixels back. */
export function withOutline(image: TerrainPictureImage, { data, width, height }: WoodPicture): TerrainPictureImage {
  const outline = pictureOutline(data, width, height, TILE_PIXELS);
  return outline === undefined ? image : { ...image, outline };
}
/**
 * The record of a painted square, once its pictures have names. `own`: the picture of the square itself, if it has one. `roofs`: those of `woodRoofs`.
 * Null when nothing of the forest shows; its ground can be closed all the same.
 */
export function woodPicture({ squareX, squareY, key }: Pick<WoodSquare, 'squareX' | 'squareY' | 'key'>, painted: Pick<PaintedWood, 'pieces'>, own: TerrainPictureImage | null, roofs: Readonly<Record<string, TerrainPictureImage>>): TerrainPicture | null {
  if (painted.pieces.length === 0) return null;
  const kinds = woodRoofs(painted), first = own === null ? 0 : 1;
  return { squareX, squareY, painter: WOOD_PAINTER, version: WOOD_PAINTER_VERSION, key, density: TILE_PIXELS, images: [...(own === null ? [] : [own]), ...kinds.map(kind => roofs[kind]!)],
    pieces: painted.pieces.map(({ roof, ...piece }) => { const image = roof === undefined ? 0 : first + kinds.indexOf(roof); return image === 0 ? piece : { ...piece, image }; }) };
}

/**
 * Which of the painted squares still fit the terrain. No tiles can stand in for a missing forest: its ground is closed, and a player would walk into
 * nothing. So a square with trees keeps the picture it had until somebody paints it again, and is named among the stale ones even on a map that has
 * no painted forest yet.
 */
export function fitWoodPictures(terrain: WoodTerrain, painted: Iterable<TerrainPicture>, squares = woodSquares(terrain)): PictureFit {
  const woods = [...painted].filter(({ painter }) => painter === WOOD_PAINTER), known = new Map(woods.map(picture => [picture.key, picture])), before = new Map(woods.map(picture => [`${picture.squareX},${picture.squareY}`, picture]));
  const pictures: TerrainPicture[] = [], older: SquarePlace[] = [], stale: SquarePlace[] = [];
  for (const { squareX, squareY, key, input, certain } of squares) {
    const now = known.get(key), old = now === undefined ? before.get(`${squareX},${squareY}`) : undefined, place = { squareX, squareY };
    if (now !== undefined) pictures.push(now);
    else if (old !== undefined && old.version !== WOOD_PAINTER_VERSION && woodSquareKey(input, old.version) === old.key) { pictures.push(old); older.push(place); }
    else if (certain) { stale.push(place); if (old !== undefined) pictures.push(old); }
  }
  return { pictures, older, stale };
}

/**
 * The forest of a map that somebody publishes with the browser: it can paint ground, cliffs and sea, but has no trees. What still fits stays. A forest that
 * had no pictures on `base`, the map as it was, and did not change is left alone. Anything else is refused: the trees would stand where the map has none.
 */
export function keepWoodPictures(terrain: WoodTerrain, painted: Iterable<TerrainPicture>, base?: WoodTerrain): readonly TerrainPicture[] {
  const place = ({ squareX, squareY }: SquarePlace): string => `${squareX},${squareY}`, all = [...painted], squares = woodSquares(terrain), { pictures, stale } = fitWoodPictures(terrain, all, squares), old = new Set(stale.map(place));
  const had = new Set(all.filter(({ painter }) => painter === WOOD_PAINTER).map(place)), kept = new Map(pictures.filter(picture => !old.has(place(picture))).map(picture => [place(picture), picture]));
  let before: ReadonlyMap<string, string> | undefined; // Asked only when a forest has no picture.
  const was = (at: string): string | undefined => (before ??= new Map(base === undefined ? [] : woodSquares(base).map(square => [place(square), square.key]))).get(at);
  for (const square of squares) {
    const at = place(square); if (kept.has(at) || (!had.has(at) && was(at) === square.key)) continue;
    // A square beside a forest may show nothing of it. Without a map to compare with, only those that surely do count.
    if (square.certain || had.has(at) || base !== undefined) throw new Error(`terrain_picture_missing_wood:${square.squareX},${square.squareY}`);
  }
  return [...kept.values()];
}
