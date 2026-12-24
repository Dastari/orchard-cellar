import { worldChunkHash, type ChunkJson, type WorldChunkRecord } from './world-chunk.js';

/**
 * Painted terrain (wiki: Roadmap/Cliffs): walls and ground of one map square of 16 x 16 tiles as finished pictures. A chunk carries one record for
 * each painted square; the pictures themselves are stored beside the chunks under the hash of their bytes. The world only knows which pictures a
 * record needs (`images`), so a painter or a later record version never needs a new world. A client that cannot read a record draws tiles there.
 */
export const TERRAIN_PICTURE_RECORD = 'terrain.picture';
export const TERRAIN_PICTURE_SCHEMA = 1 as const;
export const TERRAIN_PICTURE_SQUARE = 16;
export const TERRAIN_PICTURE_MAX_BYTES = 1024 * 1024;
const MAX_WIDTH = 2_048, MAX_HEIGHT = 8_192, MAX_IMAGES = 8, MAX_PIECES = 4_096, MAX_LAYERS = 32;

/** Several squares may name the same picture, such as the closed roof of a forest. `glowOf`: light of its own over that picture of the list, at the same places.
 * `outline`: where the picture is not see-through, two bytes a tile (engine: `picture-outline.ts`); without it the picture counts as closed. */
export interface TerrainPictureImage { readonly hash: string; readonly byteLength: number; readonly width: number; readonly height: number; readonly glowOf?: number; readonly outline?: string }
export interface TerrainPicturePiece {
  /** Which part of the hill it shows, a name the painter gives (`foot`, `cap`, `face`, ...). */
  readonly layer: string;
  readonly level: number;
  /** Place in the square and size, in tiles. Rows are picture rows: ground on level l is drawn l rows further north. */
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  /** Which picture of the list it is cut from; missing means the first. */
  readonly image?: number;
  /** Place in that picture, in tiles. */
  readonly sheetX: number; readonly sheetY: number;
  /** Where something that stands ends on the ground, in picture pixels from the top of the square. */
  readonly foot?: number;
  /** Every pixel is opaque. */
  readonly solid?: true;
  /** Moving pieces: this many pictures side by side in the sheet. */
  readonly frames?: number;
}
export interface TerrainPicture {
  readonly squareX: number; readonly squareY: number;
  readonly painter: string; readonly version: number;
  /** Everything the painter read, as one name: the same key is the same picture, so nobody paints it twice. */
  readonly key: string;
  /** Pixels of the picture in one tile. */
  readonly density: number;
  /** Pictures a second of the moving pieces. */
  readonly fps?: number;
  readonly images: readonly TerrainPictureImage[];
  readonly pieces: readonly TerrainPicturePiece[];
}

const OUTLINE = /^[A-Za-z0-9+/]+$/u, HASH = /^[a-f0-9]{64}$/u, NAME = /^[a-z][a-z0-9_-]{0,31}$/u, KEY = /^[\w.:-]{1,128}$/u, PIECE = 12, SOLID = 1;
const whole = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;
const plain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The pictures a record needs, whatever its version; null when it does not say so properly. All the world has to know. */
export function terrainPictureImages(record: Pick<WorldChunkRecord, 'value'>): readonly { readonly hash: string; readonly byteLength: number }[] | null {
  const images = plain(record.value) ? record.value['images'] : undefined;
  if (!Array.isArray(images) || images.length === 0 || images.length > MAX_IMAGES) return null;
  const found = images as unknown[];
  return found.every((image): image is { hash: string; byteLength: number } => plain(image) && typeof image['hash'] === 'string' && HASH.test(image['hash'])
    && whole(image['byteLength'], 1, TERRAIN_PICTURE_MAX_BYTES)) ? found.map(({ hash, byteLength }) => ({ hash, byteLength })) : null;
}

/** `ordinal` is the place of the record among the picture records of the map. */
export function terrainPictureRecord(picture: TerrainPicture, ordinal: number): WorldChunkRecord {
  const layers = [...new Set(picture.pieces.map(({ layer }) => layer))];
  const value: ChunkJson = {
    schema: TERRAIN_PICTURE_SCHEMA, painter: picture.painter, version: picture.version, key: picture.key, density: picture.density, ...(picture.fps === undefined ? {} : { fps: picture.fps }),
    images: picture.images.map(({ hash, byteLength, width, height, glowOf, outline }) => ({ hash, byteLength, width, height, ...(glowOf === undefined ? {} : { glowOf }), ...(outline === undefined ? {} : { outline }) })), layers,
    // Twelve numbers a piece: as objects the list would be five times as long.
    pieces: picture.pieces.flatMap(piece => [layers.indexOf(piece.layer), piece.level, piece.x, piece.y, piece.w, piece.h, piece.sheetX, piece.sheetY, piece.foot ?? -1, piece.solid === true ? SOLID : 0, piece.frames ?? 1, piece.image ?? 0]),
  };
  const record = { kind: TERRAIN_PICTURE_RECORD, ordinal, tileX: picture.squareX * TERRAIN_PICTURE_SQUARE, tileY: picture.squareY * TERRAIN_PICTURE_SQUARE, value };
  if (parseTerrainPicture(record) === null) throw new Error('terrain_picture_invalid');
  return record;
}

/** Null for a version this code does not know and for anything malformed: the square is then drawn with tiles. */
export function parseTerrainPicture(record: Pick<WorldChunkRecord, 'tileX' | 'tileY' | 'value'>): TerrainPicture | null {
  const { value } = record;
  if (!plain(value) || value['schema'] !== TERRAIN_PICTURE_SCHEMA || record.tileX % TERRAIN_PICTURE_SQUARE !== 0 || record.tileY % TERRAIN_PICTURE_SQUARE !== 0) return null;
  const { painter, version, key, density, fps, images, layers, pieces } = value as Record<string, unknown>;
  if (typeof painter !== 'string' || !NAME.test(painter) || !whole(version, 1, 1e6) || typeof key !== 'string' || !KEY.test(key) || !whole(density, 1, 128) || (fps !== undefined && !whole(fps, 1, 60))
    || terrainPictureImages(record) === null || !Array.isArray(layers) || layers.length > MAX_LAYERS || !(layers as unknown[]).every(name => typeof name === 'string' && NAME.test(name))
    || !Array.isArray(pieces) || pieces.length % PIECE !== 0 || pieces.length > MAX_PIECES * PIECE || !(pieces as unknown[]).every(Number.isSafeInteger)) return null;
  const pictures = images as TerrainPictureImage[], numbers = pieces as number[];
  if (!pictures.every(({ width, height, glowOf, outline }, at) => {
    if (!whole(width, 1, MAX_WIDTH) || !whole(height, 1, MAX_HEIGHT)) return false;
    if (outline !== undefined && (typeof outline !== 'string' || !OUTLINE.test(outline) || outline.length !== Math.ceil(Math.floor(width / density) * Math.floor(height / density) * 2 / 3) * 4)) return false;
    const under = glowOf === undefined ? undefined : pictures[glowOf];
    return glowOf === undefined || (glowOf !== at && under !== undefined && under.glowOf === undefined && under.width === width && under.height === height);
  })) return null;
  const found: TerrainPicturePiece[] = [];
  for (let at = 0; at < numbers.length; at += PIECE) {
    const [layer, level, x, y, w, h, sheetX, sheetY, foot, flags, frames, image] = numbers.slice(at, at + PIECE) as [number, number, number, number, number, number, number, number, number, number, number, number];
    const name = (layers as string[])[layer], sheet = pictures[image];
    if (name === undefined || sheet === undefined || sheet.glowOf !== undefined || !whole(level, -128, 127) || x < 0 || y < 0 || w < 1 || h < 1 || x + w > TERRAIN_PICTURE_SQUARE || y + h > TERRAIN_PICTURE_SQUARE || foot < -1 || !whole(frames, 1, 64)
      || sheetX < 0 || sheetY < 0 || (sheetX + w * frames) * density > sheet.width || (sheetY + h) * density > sheet.height) return null;
    found.push({ layer: name, level, x, y, w, h, sheetX, sheetY, ...(foot < 0 ? {} : { foot }), ...((flags & SOLID) === 0 ? {} : { solid: true as const }), ...(frames === 1 ? {} : { frames }), ...(image === 0 ? {} : { image }) });
  }
  return { squareX: record.tileX / TERRAIN_PICTURE_SQUARE, squareY: record.tileY / TERRAIN_PICTURE_SQUARE, painter, version, key, density, ...(fps === undefined ? {} : { fps }), images: pictures, pieces: found };
}

const PNG = [137, 80, 78, 71, 13, 10, 26, 10], HEADER = [73, 72, 68, 82];
/** The name of a picture, after checking that the bytes are a PNG of a size painted terrain can have. Throws a `terrain_picture_*` code. */
export function terrainPictureHash(bytes: Uint8Array): string {
  if (bytes.byteLength > TERRAIN_PICTURE_MAX_BYTES) throw new Error('terrain_picture_too_large');
  if (bytes.byteLength < 45 || PNG.some((value, at) => bytes[at] !== value) || HEADER.some((value, at) => bytes[12 + at] !== value)) throw new Error('terrain_picture_not_png');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!whole(view.getUint32(16), 1, MAX_WIDTH) || !whole(view.getUint32(20), 1, MAX_HEIGHT)) throw new Error('terrain_picture_size');
  return worldChunkHash(bytes);
}
