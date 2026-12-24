/**
 * Which squares of a map get painted cliffs, and what the painter is told about them (wiki: Roadmap/Cliffs). Squares lie on the screen grid: a tile on
 * height l is drawn l rows further north. The walls bring the ground at their foot and on their rim along, so they are only made where the ground is painted too.
 */
import { TRAIL_LONG } from '@orchard/sim/terrain-elevation';
import { PAINTED_CLIFF_FAMILIES } from '@orchard/sim/terrain/tileset-registry';
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { worldChunkHash } from '@orchard/sim/world-chunk';
import type { TerrainArray } from '../terrain-array.js';
import { terrainCliffFamilyAt } from '../terrain-sampling.js';
import { GROUND_PAINTER_VERSION, LAND_PAINTER_VERSION, SQUARE_TILES, TILE_PIXELS, WALL_PAINTER_VERSION, paintGroundSquare, paintLandSquare, paintWallSquare, type PaintedGround, type PaintedWalls, type WallSquareInput, type WallStair } from '@orchard/terrain-painter';
import { groundTiles, type GroundTerrain } from './ground-pictures.js';
import { landTiles, type LandTiles } from './land-tiles.js';

type WallFall = NonNullable<WallSquareInput['falls']>[number];
type WallWay = NonNullable<WallSquareInput['ways']>[number];
export const WALL_PAINTER = 'wall';
/** The rock of each kind of cliff on the map: `stone_4` is the wet dark slate of the pine hills. A square near any other keeps its tiles: the caves have a look of their own. */
const ROCK: Readonly<Record<string, string>> = { ...Object.fromEntries(PAINTED_CLIFF_FAMILIES.map(family => [family, 'layers'])), stone_4: 'forest', volcanic: 'basalt' };
/** The painter looks at most this far, and so does the ground under it. */
const REACH = 12, HIGHEST = 15;

export type WallTerrain = GroundTerrain & Pick<TerrainArray, 'cliffFamilies' | 'cliffFamilyIds' | 'masonryStamps' | 'defaultCliffFamily' | 'terrainOverrides' | 'terrainTransitions'>;
export interface WallSquare {
  readonly squareX: number; readonly squareY: number;
  /** Versions of both painters, then everything on the map that the picture shows. */
  readonly key: string;
  readonly input: Omit<WallSquareInput, 'ground'>;
  /** A rim or a wall of the map lies in it. Another square may get a few stones or a shadow from its neighbour, or nothing at all. */
  readonly certain: boolean;
}

const mapPart = (key: string): string => key.slice(key.lastIndexOf('.') + 1);
const wallKey = (part: string, lands: LandTiles | null): string => `${WALL_PAINTER_VERSION}.${lands === null ? GROUND_PAINTER_VERSION : LAND_PAINTER_VERSION}.${part}`;
/** The picture shows this map, whichever painter made it. */
export const sameWalls = (picture: Pick<TerrainPicture, 'key'>, square: Pick<WallSquare, 'key'>): boolean => mapPart(picture.key) === mapPart(square.key);

/** Reads single squares. Null where there is no wall near, and beside cliffs or ground with a look of their own. */
export function wallSquareReader(terrain: WallTerrain, ground: ReturnType<typeof groundTiles> = groundTiles(terrain, true)): (squareX: number, squareY: number) => WallSquare | null {
  const { kind: soilOf, quiet, level: levelOf, trail, way: wayOf, crest, biome, ember } = ground, engine = terrain as TerrainArray, lands = landTiles(terrain, ground);
  /** Low land has rock of its own only where it stands over a lower sea. */
  const rockOf = (x: number, y: number): string => {
    if (levelOf(x, y) <= 0) return ember?.near(x, y) ? 'basalt' : 'layers';
    const rock = ROCK[terrainCliffFamilyAt(engine, x, y)] ?? 'layers';
    // The common cliff of a high desert is sandstone, without the green rim.
    return rock === 'layers' && biome(x, y) === 'desert' ? 'desert' : rock;
  };
  /** The stones at the foot of a slate cliff are slate too. Elsewhere what lies on low land is the common rock. */
  const slate = new Set<string>();
  terrain.elevations.forEach((from, at) => {
    const x = (terrain.originX ?? 0) + at % terrain.width, y = (terrain.originY ?? 0) + Math.floor(at / terrain.width);
    if (from > 0 && rockOf(x, y) === 'forest') for (let b = -2; b <= 2; b += 1) for (let a = -2; a <= 2; a += 1) slate.add(`${x + a},${y + b}`);
  });
  /** The low sea ends somewhere in open water. A square that sees no land of fire is told nothing of it, so the end is never drawn as a step. */
  const flat = (x: number, y: number): number => Math.max(0, levelOf(x, y)), layers = (x: number, y: number): string => (levelOf(x, y) > 0 ? rockOf(x, y) : slate.size > 0 && slate.has(`${x},${y}`) ? 'forest' : 'layers');
  /** No loose stone lies on a road or a quay. */
  const built = (x: number, y: number): boolean => quiet(x, y) || wayOf(x, y) !== null || terrain.masonryStamps?.[(y - (terrain.originY ?? 0)) * terrain.width + x - (terrain.originX ?? 0)] === 1;
  const crossings = (terrain.terrainTransitions ?? []).filter(({ kind }) => kind !== 'ladder');
  const stairs: readonly WallStair[] = crossings.filter(({ direction }) => direction === 'up')
    .flatMap(({ contourLevel, lowerTileX, lowerTileY, look }) => {
      const step = { level: contourLevel, x: lowerTileX, y: lowerTileY, ...(look === 'ramp' ? { look } : {}) };
      // A ramp down to black sand goes on over the low step of the shore.
      return contourLevel === 1 && ember?.lowSand(lowerTileX, lowerTileY + 1) === true ? [{ ...step, level: 0, y: lowerTileY + 1 }, step] : [step];
    });
  // Falls side by side with the same drop are one fall.
  const falls: WallFall[] = [];
  for (let at = 0; at < terrain.elevations.length; at += 1) {
    const x = (terrain.originX ?? 0) + at % terrain.width, y = (terrain.originY ?? 0) + Math.floor(at / terrain.width), from = terrain.elevations[at]!;
    if ((from <= 0 && ember === null) || !crest(x, y)) continue;
    const to = levelOf(x, y + 1), beside = falls.at(-1);
    if (beside !== undefined && beside.y === y && beside.x + beside.w === x && beside.from === from && beside.to === to) falls[falls.length - 1] = { ...beside, w: beside.w + 1 };
    else falls.push({ x, y, w: 1, from, to, ...(ember?.molten(x, y) ? { water: 'lava', ...(to < 0 ? { sea: true } : {}) } : {}) });
  }
  /** Each step of a trail is one slope for the painter, however many rows it is deep. */
  const slopeList: WallWay[] = [], trails = crossings.filter(({ look }) => look === 'trail');
  for (const { contourLevel, lowerTileX, lowerTileY, direction, long = TRAIL_LONG } of trails.sort((a, b) => a.contourLevel - b.contourLevel || a.lowerTileX - b.lowerTileX || b.lowerTileY - a.lowerTileY)) {
    const dir = direction === 'right' ? 1 : -1, x = dir === 1 ? lowerTileX + 1 : lowerTileX, level = contourLevel - 1, last = slopeList.at(-1);
    if (last !== undefined && last.level === level && last.x === x && last.dir === dir && last.long === long && last.y - last.deep === lowerTileY) slopeList[slopeList.length - 1] = { ...last, deep: last.deep + 1 };
    else slopeList.push({ kind: 'side', x, y: lowerTileY, deep: 1, level, dir, long });
  }
  // Where a trodden trail runs over the slope, that is all the wear it shows.
  const ways = slopeList.map((way): WallWay => (Array.from({ length: way.deep }, (_, row) => way.y - row).some(y => trail(way.x - 1, y) && trail(way.x, y)) ? { ...way, plain: true } : way));
  const sideways = crossings.filter(({ direction, look }) => direction !== 'up' && look !== 'trail');
  return (squareX, squareY) => {
    const x0 = squareX * TERRAIN_PICTURE_SQUARE, y0 = squareY * TERRAIN_PICTURE_SQUARE, end = TERRAIN_PICTURE_SQUARE + REACH;
    const seen: unknown[] = [x0, y0];
    // The row of a square on the screen lies further south on the map where the ground is high.
    const own = lands !== null && (lands.here(squareX, squareY) || lands.here(squareX, squareY + 1)) ? lands : null, soil = own?.soil ?? soilOf;
    let low = Infinity, high = -Infinity, certain = false;
    const fiery = ember?.landIn(x0 - REACH, y0 - REACH, x0 + end, y0 + end + HIGHEST) === true, level = fiery ? levelOf : flat, rock = fiery ? rockOf : layers, kind = own?.rock ?? rock;
    for (let y = y0 - REACH; y < y0 + end + HIGHEST; y += 1) for (let x = x0 - REACH; x < x0 + end; x += 1) {
      const height = level(x, y), row = y - height;
      // High ground counts from further south, because it is drawn further north.
      if (y >= y0 + end && row >= y0 + end) { seen.push(0); continue; }
      if ((height < 0 && !fiery) || height > HIGHEST || (height > 0 && ROCK[terrainCliffFamilyAt(engine, x, y)] === undefined)) return null;
      low = Math.min(low, height); high = Math.max(high, height);
      seen.push(height, own !== null ? own.rock(x, y).map(({ land, share, rock: name }) => `${land}:${share.toFixed(4)}:${name}`).join() : height > 0 || (fiery && ember?.near(x, y)) ? rock(x, y) : 0, soil(x, y), quiet(x, y) ? 1 : 0, ...(trail(x, y) ? ['trail'] : []), ...(wayOf(x, y) === null ? [] : [wayOf(x, y)]), ...(fiery && built(x, y) ? ['built'] : []));
      if (height >= 0 && x >= x0 && x < x0 + TERRAIN_PICTURE_SQUARE && row >= y0 - 1 && row < y0 + TERRAIN_PICTURE_SQUARE) {
        const south = level(x, y + 1) < height;
        if (row >= y0 ? south || level(x - 1, y) < height || level(x + 1, y) < height || level(x, y - 1) < height : south) certain = true;
      }
    }
    if (low === high) return null;
    const near = ({ x, y }: { readonly x: number; readonly y: number }, room: number): boolean => x >= x0 - room && x < x0 + TERRAIN_PICTURE_SQUARE + room && y >= y0 - room && y < y0 + TERRAIN_PICTURE_SQUARE + room;
    // The painter has slopes that run sideways, but no steps.
    if (sideways.some(({ contourLevel, lowerTileX: x, lowerTileY }) => near({ x, y: lowerTileY - contourLevel }, 3))) return null;
    const here = stairs.filter(({ level: at, x, y }) => near({ x, y: y - at }, REACH)).sort((a, b) => a.level - b.level || a.y - b.y || a.x - b.x);
    const water = falls.filter(({ x, y, w, from }) => near({ x, y: y - from }, REACH) || near({ x: x + w - 1, y: y - from }, REACH))
      .map((fall): WallFall => { const name = own?.water(fall.x, fall.y) ?? 'fresh'; return name === 'fresh' ? fall : { ...fall, water: name }; });
    const slopes = ways.filter(({ level: at, x, y, deep }) => near({ x, y: y - at }, REACH) || near({ x, y: y - deep + 1 - at }, REACH));
    for (const stair of here) seen.push(stair.level, stair.x, stair.y, ...(stair.look === undefined ? [] : [stair.look]));
    for (const fall of water) seen.push('fall', fall.x, fall.y, fall.w, fall.from, fall.to, fall.water === 'lava' ? fall.water : `${fall.water ?? 'river'} 2`);
    for (const { x, y, deep, level: at, dir, long, plain } of slopes) seen.push('way', x, y, deep, at, dir, long, ...(plain ? ['plain'] : []));
    const part = worldChunkHash(new TextEncoder().encode(seen.join(' '))).slice(0, 32);
    return { squareX, squareY, key: wallKey(part, own), certain, input: { x0, y0, level, kind, soil, stairs: here, falls: water, ways: slopes, ...(fiery ? { built } : {}) } };
  };
}

/** Every square of the terrain that may get painted walls, row by row. */
export function wallSquares(terrain: WallTerrain): readonly WallSquare[] {
  const ground = groundTiles(terrain, true), read = wallSquareReader(terrain, ground), left = terrain.originX ?? 0, top = terrain.originY ?? 0, found: WallSquare[] = [];
  // Most of a map is flat: only squares near a height are read.
  const near = new Set<string>(), size = TERRAIN_PICTURE_SQUARE;
  for (let at = 0; at < terrain.elevations.length; at += 1) {
    const own = terrain.elevations[at]!;
    if (own < 0 || (own === 0 && ground.ember === null)) continue;
    const x = left + at % terrain.width, y = top + Math.floor(at / terrain.width), row = y - own;
    // Low land is a cliff only over the lower sea; the end of that sea in open water is none.
    if (own === 0 && ground.ember?.near(x, y) !== true) continue;
    if (own === 0 && ![-1, 1].some(d => ground.level(x + d, y) < 0 || ground.level(x, y + d) < 0)) continue;
    for (const a of [Math.floor((x - 7) / size), Math.floor((x + 7) / size)]) for (const b of [Math.floor((row - 7) / size), Math.floor((row + 7) / size)]) near.add(`${b},${a}`);
  }
  for (const [squareY, squareX] of [...near].map(name => name.split(',').map(Number) as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const square = squareX * size < left || squareY * size < top ? null : read(squareX, squareY);
    if (square !== null) found.push(square);
  }
  return found;
}

/** The ground of a square as one picture, 512 px wide, its tiles in their places. Null where the square has none. */
export type GroundSheet = (squareX: number, squareY: number) => Uint8ClampedArray | null;
/** Puts the packed tiles of a ground picture back in their places. */
export function groundSheet({ pieces, data }: Pick<PaintedGround, 'pieces' | 'data'>): Uint8ClampedArray {
  const size = SQUARE_TILES * TILE_PIXELS, flat = new Uint8ClampedArray(size * size * 4);
  for (const { x, y, w, h, sheetX, sheetY } of pieces) for (let row = 0; row < h * TILE_PIXELS; row += 1) {
    const from = ((sheetY * TILE_PIXELS + row) * size + sheetX * TILE_PIXELS) * 4;
    flat.set(data.subarray(from, from + w * TILE_PIXELS * 4), ((y * TILE_PIXELS + row) * size + x * TILE_PIXELS) * 4);
  }
  return flat;
}
/** Paints the grounds that walls take their colours from, and keeps each for the next square. */
export function groundSheets(terrain: WallTerrain, tiles = groundTiles(terrain, true)): GroundSheet {
  const { kind, quiet, level, trail, way } = tiles, lands = landTiles(terrain, tiles), kept = new Map<string, Uint8ClampedArray | null>();
  return (squareX, squareY) => {
    const name = `${squareX},${squareY}`, known = kept.get(name);
    if (known !== undefined) return known;
    const painted = lands?.here(squareX, squareY) ? paintLandSquare(lands.input(squareX * SQUARE_TILES, squareY * SQUARE_TILES)) : paintGroundSquare({ x0: squareX * SQUARE_TILES, y0: squareY * SQUARE_TILES, kind, quiet, level, trail, way, whole: true });
    const flat = painted === null ? null : groundSheet(painted);
    kept.set(name, flat);
    if (kept.size > 16) kept.delete(kept.keys().next().value!);
    return flat;
  };
}

/** Paints walls one after another. `paint`: for a painter that adds something to the walls, such as the stairs of a farm. */
export function wallPainter(terrain: WallTerrain, tiles = groundTiles(terrain, true), sheetOf = groundSheets(terrain, tiles), paint: (input: WallSquareInput) => PaintedWalls | null = paintWallSquare): (square: Pick<WallSquare, 'input'>) => PaintedWalls | null {
  const size = SQUARE_TILES * TILE_PIXELS;
  /** Land is never see-through; water in the shade of a wall can be, a little. */
  const ground = (mapX: number, mapY: number): readonly number[] | null => {
    // Beside black sand the ground has a painted shore. The sea lies below the walls, so they take nothing from it.
    if (tiles.ember?.lowSea(Math.floor(mapX / TILE_PIXELS), Math.floor(mapY / TILE_PIXELS)) === true) return null;
    const flat = sheetOf(Math.floor(mapX / size), Math.floor(mapY / size));
    if (flat === null) return null;
    const at = ((mapY - Math.floor(mapY / size) * size) * size + mapX - Math.floor(mapX / size) * size) * 4;
    return flat[at + 3]! < 255 ? null : [flat[at]!, flat[at + 1]!, flat[at + 2]!];
  };
  return ({ input }) => paint({ ...input, ground });
}

/** Moments a second of falling water, and of lava, which is thicker. */
const FALL_FPS = 5, LAVA_FPS = 3;
/** The record of a painted square, once its picture has a name. */
export function wallPicture({ squareX, squareY, key, input: { y0, falls = [] } }: Pick<WallSquare, 'squareX' | 'squareY' | 'key' | 'input'>, { pieces }: Pick<PaintedWalls, 'pieces'>, ...images: readonly TerrainPictureImage[]): TerrainPicture {
  /** The river drawn out above the lip lies on the high ground, or the water of the map would cover it. */
  const above = (x: number, y: number, from: number): boolean => falls.some(fall => fall.from === from && x >= fall.x - 1 && x <= fall.x + fall.w && y < fall.y - from && y >= fall.y - from - 3);
  /** The painter names the height the water comes from. People in front of it stand on the one it falls to. */
  const downTo = (x: number, y: number, from: number): number => above(x, y, from) ? from : falls.find(fall => fall.from === from && x >= fall.x - 2 && x < fall.x + fall.w + 2 && y >= fall.y - from - 2 && y <= fall.y - fall.to + 5)?.to ?? from - 1;
  return { squareX, squareY, painter: WALL_PAINTER, version: WALL_PAINTER_VERSION, key, density: TILE_PIXELS, ...(pieces.some(({ frames }) => frames !== undefined) ? { fps: falls.some(({ water }) => water === 'lava') ? LAVA_FPS : FALL_FPS } : {}), images,
    pieces: pieces.map(piece => piece.layer === 'fall' ? { ...piece, level: downTo(squareX * TERRAIN_PICTURE_SQUARE + piece.x, y0 + piece.y, piece.level) + 1 } : piece) };
}
