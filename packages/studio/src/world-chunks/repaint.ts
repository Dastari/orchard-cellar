import { terrainPictureHash, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { seaSquareKey, type PackedSquare } from '@orchard/terrain-painter';
import { fitGroundPictures, groundPicture, groundSquareReader, groundSquares, paintGround } from '@orchard/engine/map-painting/ground-pictures';
import { fitWallPictures, hasSeaPictures } from './map-pictures.js';
import { fitSeaPictures, paintSea, seaPicture, seaPictureAt, seaSquareReader, seaSquares } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallPicture, wallSquareReader, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { keepWoodPictures } from '@orchard/engine/map-painting/wood-pictures';
import { paintedParts, paintedSquares, placeName } from './painted-parts.js';
import { squarePng } from './repaint-png.js';

// A publication worker handles one request. Its verified starting map distinguishes
// untouched plain tiles from newly edited squares on a partly painted island.
let workerBase: WallTerrain | undefined;
export function setRepaintBase(base: WallTerrain | undefined) { workerBase = base; }
export const repaintBase = (): WallTerrain | undefined => workerBase;
/** The trees come from sheets that no browser has here, so a forest is kept, never painted; a changed one is refused. Ask before anything slow. */
export const keptWoods = (terrain: WallTerrain, previous: readonly TerrainPicture[], base: WallTerrain | undefined = workerBase) => keepWoodPictures(terrain, previous, base);

/** Use the workshop's square readers, including their margins, projected heights and
 * exclusions. An optional wall square can contain a shadow even outside the changed tile. */
export function repaint(terrain: WallTerrain, previous: readonly TerrainPicture[], base: WallTerrain | undefined = workerBase, woods = keptWoods(terrain, previous, base)) {
  // A partial roll-out can have plain tiles. Leave unchanged ones alone, including empty cliff margins, and changed ones that no painted
  // ground reaches (painted-parts.ts): an island of tiles does not get a painted patch.
  const place = placeName, live = paintedSquares(previous), grounds = groundSquares(terrain, true), cliffs = wallSquares(terrain), seasNow = hasSeaPictures(previous) ? seaSquares(terrain, true) : [];
  type Read = (squareX: number, squareY: number) => { readonly key: string } | null;
  const changed = <Square extends { readonly squareX: number; readonly squareY: number; readonly key: string }>(squares: readonly Square[], read: Read): readonly Square[] => squares.filter(({ squareX, squareY, key }) => read(squareX, squareY)?.key !== key);
  const painted = base === undefined ? () => true : paintedParts(live, new Set(grounds.filter(({ lands }) => lands !== undefined).map(place)), {
    ground: changed(grounds, groundSquareReader(base, true)), wall: changed(cliffs, wallSquareReader(base)), sea: seasNow.length === 0 ? [] : changed(seasNow, seaSquareReader(base, true)) });
  const published = new Set(previous.flatMap(picture => picture.images.map(image => image.hash)));
  const uploads = new Map<string, Uint8Array>(), pictures: TerrainPicture[] = [];
  function image(painted: PackedSquare): TerrainPictureImage {
    const bytes = squarePng(painted), hash = terrainPictureHash(bytes);
    if (!published.has(hash)) uploads.set(hash, bytes);
    return { hash, byteLength: bytes.length, width: painted.width, height: painted.height };
  }
  // Green ground and painted lands are two painters of one ground: a square goes from one to the other.
  const ground = new Map(fitGroundPictures(terrain, previous, true).pictures.map(picture => [place(picture), picture]));
  for (const square of grounds) {
    const kept = ground.get(place(square));
    if (kept) { pictures.push(kept); continue; }
    if (!painted({ layer: 'ground', ...square })) continue;
    const made = paintGround(square);
    pictures.push(groundPicture(square, made, image(made)));
  }
  const walls = new Map(fitWallPictures(terrain, previous).pictures.map(picture => [place(picture), picture])), paintWalls = wallPainter(terrain);
  for (const square of cliffs) {
    const kept = walls.get(place(square));
    if (kept) { pictures.push(kept); continue; }
    if (!painted({ layer: 'wall', ...square })) continue;
    const made = paintWalls(square);
    if (made) pictures.push(wallPicture(square, made, image(made)));
    else if (square.certain) throw new Error('terrain_picture_missing_wall');
  }
  // A map without any painted sea keeps its water tiles.
  if (seasNow.length > 0) {
    const seas = new Map(fitSeaPictures(terrain, previous, true).pictures.map(picture => [place(picture), picture]));
    // The open sea has few pictures and many squares.
    const fresh = new Map<string, TerrainPicture>();
    for (const square of seasNow) {
      const kept = seas.get(place(square)), made = fresh.get(square.key);
      // A picture that only has the wrong depths may stay on a map that nobody paints. Here somebody does.
      if (kept && (kept.key === square.key || seaSquareKey(square.input, kept.version) === kept.key)) { pictures.push(kept); continue; }
      if (!painted({ layer: 'sea', ...square })) continue;
      if (made) { pictures.push(seaPictureAt(made, square)); continue; }
      const fromPainter = paintSea(square); if (!fromPainter) { if (square.certain) throw new Error('terrain_picture_missing_sea'); continue; }
      const picture = seaPicture(square, fromPainter, [image(fromPainter.sea), ...(fromPainter.shore ? [image(fromPainter.shore)] : [])]);
      fresh.set(square.key, picture); pictures.push(picture);
    }
  }
  pictures.push(...woods);
  return { pictures, images: [...uploads.values()] };
}
