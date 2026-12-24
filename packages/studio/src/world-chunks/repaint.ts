import { terrainPictureHash, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { seaSquareKey, type PackedSquare } from '@orchard/terrain-painter';
import { fitGroundPictures, groundPicture, groundSquareReader, groundSquares, paintGround } from '@orchard/engine/map-painting/ground-pictures';
import { fitWallPictures, hasSeaPictures } from './map-pictures.js';
import { fitSeaPictures, paintSea, seaPicture, seaPictureAt, seaSquareReader, seaSquares } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallPicture, wallSquareReader, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { keepWoodPictures } from '@orchard/engine/map-painting/wood-pictures';
import { squarePng } from './repaint-png.js';

// A publication worker handles one request. Its verified starting map distinguishes
// untouched plain tiles from newly edited squares on a partly painted island.
let workerBase: WallTerrain | undefined;
export function setRepaintBase(base: WallTerrain | undefined) { workerBase = base; }

/** Use the workshop's square readers, including their margins, projected heights and
 * exclusions. An optional wall square can contain a shadow even outside the changed tile. */
export function repaint(terrain: WallTerrain, previous: readonly TerrainPicture[], base: WallTerrain | undefined = workerBase) {
  // A partial roll-out can have plain tiles. Leave unchanged ones alone, including
  // empty cliff margins, but paint every square whose input changes.
  const place = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }): string => `${squareX},${squareY}`;
  const plain = (read: ((squareX: number, squareY: number) => { readonly key: string } | null) | undefined, painters: ReadonlySet<string>) => {
    const occupied = new Set(previous.filter(({ painter }) => painters.has(painter)).map(place));
    return (square: { readonly squareX: number; readonly squareY: number; readonly key: string }): boolean => !occupied.has(place(square)) && read?.(square.squareX, square.squareY)?.key === square.key;
  };
  const published = new Set(previous.flatMap(picture => picture.images.map(image => image.hash)));
  const uploads = new Map<string, Uint8Array>(), pictures: TerrainPicture[] = [];
  function image(painted: PackedSquare): TerrainPictureImage {
    const bytes = squarePng(painted), hash = terrainPictureHash(bytes);
    if (!published.has(hash)) uploads.set(hash, bytes);
    return { hash, byteLength: bytes.length, width: painted.width, height: painted.height };
  }
  // Green ground and painted lands are two painters of one ground: a square goes from one to the other.
  const ground = new Map(fitGroundPictures(terrain, previous, true).pictures.map(picture => [place(picture), picture])), plainGround = plain(base && groundSquareReader(base, true), new Set(['ground', 'land']));
  for (const square of groundSquares(terrain, true)) {
    const kept = ground.get(place(square));
    if (kept) { pictures.push(kept); continue; }
    if (plainGround(square)) continue;
    const painted = paintGround(square);
    pictures.push(groundPicture(square, painted, image(painted)));
  }
  const walls = new Map(fitWallPictures(terrain, previous).pictures.map(picture => [place(picture), picture])), plainWall = plain(base && wallSquareReader(base), new Set(['wall'])), paintWalls = wallPainter(terrain);
  for (const square of wallSquares(terrain)) {
    const kept = walls.get(place(square));
    if (kept) { pictures.push(kept); continue; }
    if (plainWall(square)) continue;
    const painted = paintWalls(square);
    if (painted) pictures.push(wallPicture(square, painted, image(painted)));
    else if (square.certain) throw new Error('terrain_picture_missing_wall');
  }
  // A map without any painted sea keeps its water tiles.
  if (hasSeaPictures(previous)) {
    const seas = new Map(fitSeaPictures(terrain, previous, true).pictures.map(picture => [place(picture), picture])), plainSea = plain(base && seaSquareReader(base, true), new Set(['sea']));
    // The open sea has few pictures and many squares.
    const fresh = new Map<string, TerrainPicture>();
    for (const square of seaSquares(terrain, true)) {
      const kept = seas.get(place(square)), made = fresh.get(square.key);
      // A picture that only has the wrong depths may stay on a map that nobody paints. Here somebody does.
      if (kept && (kept.key === square.key || seaSquareKey(square.input, kept.version) === kept.key)) { pictures.push(kept); continue; }
      if (made) { pictures.push(seaPictureAt(made, square)); continue; }
      if (plainSea(square)) continue;
      const painted = paintSea(square); if (!painted) throw new Error('terrain_picture_missing_sea');
      const picture = seaPicture(square, painted, [image(painted.sea), ...(painted.shore ? [image(painted.shore)] : [])]);
      fresh.set(square.key, picture); pictures.push(picture);
    }
  }
  // The trees come from sheets that no browser has here, so a forest is kept, never painted.
  pictures.push(...keepWoodPictures(terrain, previous, base));
  return { pictures, images: [...uploads.values()] };
}
