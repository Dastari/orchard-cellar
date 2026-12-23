import { terrainPictureHash, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import type { PackedSquare } from '@orchard/terrain-painter';
import { GROUND_PAINTER, groundPicture, groundSquares, paintGround } from './ground-pictures.js';
import { WALL_PAINTER, wallPainter, wallPicture, wallSquares, type WallTerrain } from './wall-pictures.js';
import { squarePng } from './repaint-png.js';

/** Use the workshop's square readers, including their margins, projected heights and
 * exclusions. An optional wall square can contain a shadow even outside the changed tile. */
export function repaint(terrain: WallTerrain, previous: readonly TerrainPicture[]) {
  const known = new Map(previous.map(picture => [picture.painter + ':' + picture.key, picture]));
  const published = new Set(previous.flatMap(picture => picture.images.map(image => image.hash)));
  const uploads = new Map<string, Uint8Array>(), pictures: TerrainPicture[] = [];
  function image(painted: PackedSquare): TerrainPictureImage {
    const bytes = squarePng(painted), hash = terrainPictureHash(bytes);
    if (!published.has(hash)) uploads.set(hash, bytes);
    return { hash, byteLength: bytes.length, width: painted.width, height: painted.height };
  }
  for (const square of groundSquares(terrain, true)) {
    const kept = known.get(GROUND_PAINTER + ':' + square.key);
    if (kept) { pictures.push(kept); continue; }
    const painted = paintGround(square);
    pictures.push(groundPicture(square, painted, image(painted)));
  }
  const paintWalls = wallPainter(terrain);
  for (const square of wallSquares(terrain)) {
    const kept = known.get(WALL_PAINTER + ':' + square.key);
    if (kept) { pictures.push(kept); continue; }
    const painted = paintWalls(square);
    if (painted) pictures.push(wallPicture(square, painted, image(painted)));
    else if (square.certain) throw new Error('terrain_picture_missing_wall');
  }
  return { pictures, images: [...uploads.values()] };
}
