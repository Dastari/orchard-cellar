/** The finished pictures a map shows, of its ground, its cliffs, its sea and its dense forest (wiki: Roadmap/Cliffs, Roadmap/Oceans), and how they get through a publication. */
import { TERRAIN_PICTURE_RECORD, parseTerrainPicture, terrainPictureRecord, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import type { WorldChunk } from '@orchard/sim/world-chunk';
import { WALL_PAINTER_VERSION } from '@orchard/terrain-painter';
import { GROUND_PAINTER, LAND_PAINTER, fitGroundPictures, type PictureFit, type SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import { SEA_PAINTER, fitSeaPictures } from '@orchard/engine/map-painting/sea-pictures';
import type { WorldChunkSnapshot } from './materialize.js';
import { WOOD_PAINTER, fitWoodPictures } from '@orchard/engine/map-painting/wood-pictures';
import { WALL_PAINTER, sameWalls, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const PAINTERS: ReadonlySet<string> = new Set([GROUND_PAINTER, LAND_PAINTER, WALL_PAINTER, SEA_PAINTER, WOOD_PAINTER]);

/** The pictures that chunks speak of. */
export const mapPicturesIn = (chunks: Iterable<Pick<WorldChunk, 'records'>>): TerrainPicture[] => [...chunks].flatMap(({ records }) => records.filter(({ kind }) => kind === TERRAIN_PICTURE_RECORD)
  .flatMap(record => { const picture = parseTerrainPicture(record); return picture !== null && PAINTERS.has(picture.painter) ? [picture] : []; }));

/** With painted cliffs the heights no longer borrow the green of today's rims, and the painters are told so. */
export const hasWallPictures = (painted: Iterable<Pick<TerrainPicture, 'painter'>>): boolean => [...painted].some(({ painter }) => painter === WALL_PAINTER);

export const hasSeaPictures = (painted: Iterable<Pick<TerrainPicture, 'painter'>>): boolean => [...painted].some(({ painter }) => painter === SEA_PAINTER);

export function fitWallPictures(terrain: WallTerrain, painted: Iterable<TerrainPicture>): PictureFit {
  const walls = [...painted].filter(({ painter }) => painter === WALL_PAINTER), known = new Map(walls.map(picture => [picture.key, picture]));
  const pictures: TerrainPicture[] = [], older: SquarePlace[] = [], stale: SquarePlace[] = [];
  if (walls.length === 0) return { pictures, older, stale };
  for (const square of wallSquares(terrain)) {
    const { squareX, squareY, key, certain } = square;
    const now = known.get(key), picture = now ?? walls.find(old => old.squareX === squareX && old.squareY === squareY && sameWalls(old, square));
    if (picture === undefined) { if (certain) stale.push({ squareX, squareY }); continue; }
    pictures.push(picture);
    if (now === undefined || now.version !== WALL_PAINTER_VERSION) older.push({ squareX, squareY });
  }
  return { pictures, older, stale };
}

export interface MapPictureFit extends PictureFit { readonly walls: PictureFit; readonly sea: PictureFit; readonly wood: PictureFit }
/** Which of the pictures still fit the terrain. Each is known by its key, which names everything the painter read: a wrong one cannot slip through. */
export function fitMapPictures(terrain: WallTerrain, painted: Iterable<TerrainPicture>): MapPictureFit {
  const all = [...painted], cliffs = hasWallPictures(all), ground = fitGroundPictures(terrain, all, cliffs), walls = fitWallPictures(terrain, all), sea = fitSeaPictures(terrain, all, cliffs), wood = fitWoodPictures(terrain, all);
  return { pictures: [...ground.pictures, ...walls.pictures, ...sea.pictures, ...wood.pictures], older: [...ground.older, ...walls.older, ...sea.older, ...wood.older], stale: [...ground.stale, ...walls.stale, ...sea.stale, ...wood.stale], walls, sea, wood };
}

/**
 * Every publication makes the chunks of a map anew, and knows nothing of pictures. This puts back the ones that still fit, so that neither a release nor
 * a change in Studio takes the painted land away.
 */
export function withMapPictures(snapshot: WorldChunkSnapshot, painted: Iterable<TerrainPicture>): { readonly snapshot: WorldChunkSnapshot; readonly fit: MapPictureFit } {
  const fit = fitMapPictures(snapshot.terrain, painted);
  return { fit, snapshot: fit.pictures.length === 0 ? snapshot : { ...snapshot, records: [...snapshot.records, ...fit.pictures.map(terrainPictureRecord)] } };
}
