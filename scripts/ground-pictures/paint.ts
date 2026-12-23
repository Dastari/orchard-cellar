/**
 * Paints the ground of a map: one picture for each square of 16 x 16 tiles that needs one.
 *
 *   WORLD_CHUNKS_TOKEN_FILE=FILE [WORLD_CHUNKS_TOKEN_LABEL=LABEL] \
 *   npx tsx scripts/ground-pictures/paint.ts --host URL --database NAME --origin URL --out <directory> [--list] [--jobs 2]
 *   npx tsx scripts/ground-pictures/paint.ts --map map.json --out <directory> [--content-rows rows.json] [--only x0,y0,x1,y1 (tiles)] [--list] [--jobs 2]
 *
 * The first form reads the published map of a world, and the pictures it shows already; it changes nothing there. The second reads a file.
 * Writes `<hash>.png` for each picture, `pictures.json`, the list of what the map has to say about them, and `painted.json`, everything painted into this
 * directory so far. A square whose name is in there is not painted again, so the second run after a small map change takes seconds.
 * `npm run world:chunks:publish -- plan|publish … --ground-pictures <directory>` then puts them on the map.
 *
 * `--list` paints nothing: it says which squares show tiles because no picture fits, as after a change of the map in Studio. Exit code 3 when there are any.
 */
import { fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_ISLAND_MAP_ID, TOPSIDE_SPACE_ID, activeSurvivalLandmarks, parseMapDocumentV3, serializeMapDocumentV3, type ContentDefinitionRow } from '@orchard/sim';
import { terrainPictureHash, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { decodeWorldChunk, worldChunkHash } from '@orchard/sim/world-chunk';
import { liveIslandTerrain, type LiveMapDocumentRow } from '@orchard/engine/live-map-runtime';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import { publicationRegistry } from '../../packages/studio/src/world-chunks/publication-materialize.js';
import { groundPicture, groundPicturesIn, groundSquareReader, groundSquares, paintGround, type GroundSquare, type GroundTerrain } from '../../packages/studio/src/world-chunks/ground-pictures.js';
import { connectWorld, EXIT, httpOrigin, readPublishedChunks, readTokenFile } from '../world-chunks-publish.js';
import { pictureBytes } from './png.js';

const option = (name: string): string | undefined => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };

/** The terrain of a map: a row with `documentJson`, or the map itself. */
export function terrainOf(source: object, contentRows: readonly ContentDefinitionRow[] | null): TerrainArray {
  const registry = publicationRegistry(contentRows);
  const document = parseMapDocumentV3('documentJson' in source ? String(source.documentJson) : JSON.stringify(source), activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID));
  const documentJson = serializeMapDocumentV3(document);
  const row: LiveMapDocumentRow = { mapId: LIVE_ISLAND_MAP_ID, revision: document.revision, documentJson, contentHash: worldChunkHash(new TextEncoder().encode(documentJson)) };
  const terrain = liveIslandTerrain(row, registry);
  if (terrain === null) throw new Error('map_has_no_terrain');
  return terrain;
}

export function paintToFile(square: GroundSquare, out: string): TerrainPicture {
  const painted = paintGround(square), bytes = pictureBytes(painted.width, painted.height, painted.data), hash = terrainPictureHash(bytes), path = resolve(out, `${hash}.png`);
  if (!existsSync(path)) writeFileSync(path, bytes);
  return groundPicture(square, painted, { hash, byteLength: bytes.length, width: painted.width, height: painted.height });
}

interface Work { readonly terrain: GroundTerrain; readonly squares: readonly (readonly [number, number])[]; readonly out: string }
const WORKER = '--paint-worker';

/** Paints in `jobs` processes. The terrain is read once and handed to them. */
async function paintAll(terrain: TerrainArray, squares: readonly GroundSquare[], out: string, jobs: number): Promise<readonly TerrainPicture[]> {
  const { width, height, originX, originY, biomes, elevations, dirtTerraces, authoredFarmland, cellParts } = terrain;
  const slim = { width, height, biomes, elevations, dirtTerraces, ...(originX === undefined ? {} : { originX }), ...(originY === undefined ? {} : { originY }),
    ...(authoredFarmland === undefined ? {} : { authoredFarmland }), ...(cellParts === undefined ? {} : { cellParts }) };
  const parts = await Promise.all(Array.from({ length: Math.min(jobs, squares.length) }, (_, nth) => new Promise<readonly TerrainPicture[]>((done, fail) => {
    const child = fork(fileURLToPath(import.meta.url), [WORKER], { stdio: 'inherit', serialization: 'advanced' });
    let result: readonly TerrainPicture[] | undefined;
    child.on('message', message => { result = message as readonly TerrainPicture[]; child.disconnect(); });
    child.on('exit', code => result === undefined ? fail(new Error(`painter ${nth} ended with ${code}`)) : done(result));
    child.send({ terrain: slim, out, squares: squares.filter((__, at) => at % jobs === nth).map(({ squareX, squareY }) => [squareX, squareY] as const) } satisfies Work);
  })));
  return parts.flat();
}

interface Source { readonly map: object; readonly contentRows: readonly ContentDefinitionRow[] | null; readonly shown: readonly TerrainPicture[] }

/** The published map and its pictures. Reads only. */
async function fromWorld(host: string, database: string, origin: string): Promise<Source> {
  const tokenFile = process.env['WORLD_CHUNKS_TOKEN_FILE'];
  if (!tokenFile) throw new Error('WORLD_CHUNKS_TOKEN_FILE is missing');
  const world = await connectWorld({ host, database }, await readTokenFile(tokenFile, process.env['WORLD_CHUNKS_TOKEN_LABEL'] || undefined));
  try {
    const state = world.read();
    if (state.mapRow === null) throw new Error('the world has no map');
    return { map: state.mapRow, contentRows: state.contentRows, shown: groundPicturesIn((await readPublishedChunks(state, world, httpOrigin(origin))).map(bytes => decodeWorldChunk(bytes))) };
  } finally { world.close(); }
}

async function source(): Promise<Source> {
  const map = option('map'), host = option('host'), database = option('database'), origin = option('origin'), rows = option('content-rows');
  if (map !== undefined && host === undefined) return { map: JSON.parse(readFileSync(map, 'utf8')) as object, contentRows: rows === undefined ? null : JSON.parse(readFileSync(rows, 'utf8')) as ContentDefinitionRow[], shown: [] };
  if (map !== undefined || host === undefined || database === undefined || origin === undefined) throw new Error('Usage: paint.ts (--map map.json [--content-rows rows.json] | --host URL --database NAME --origin URL) --out directory [--only x0,y0,x1,y1] [--list] [--jobs 2]');
  return fromWorld(host, database, origin);
}

async function main(): Promise<void> {
  const out = resolve(option('out') ?? ''), { map, contentRows, shown } = await source();
  if (option('out') === undefined) throw new Error('--out is missing');
  mkdirSync(out, { recursive: true });
  const started = Date.now(), list = resolve(out, 'pictures.json'), store = resolve(out, 'painted.json');
  const box = option('only')?.split(',').map(Number), terrain = terrainOf(map, contentRows);
  const squares = groundSquares(terrain).filter(({ squareX, squareY }) => box === undefined
    || (squareX * 16 + 16 > box[0]! && squareX * 16 < box[2]! && squareY * 16 + 16 > box[1]! && squareY * 16 < box[3]!));
  const known = new Map((existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) as TerrainPicture[] : [])
    .filter(({ images }) => images.every(({ hash }) => existsSync(resolve(out, `${hash}.png`)))).map(picture => [picture.key, picture]));
  const local = new Set(known.keys());
  // What the world shows already has its files there.
  for (const picture of shown) if (!known.has(picture.key)) known.set(picture.key, picture);
  if (process.argv.includes('--list')) {
    const keys = new Set(shown.map(({ key }) => key)), old = squares.filter(({ key }) => !(shown.length > 0 ? keys : local).has(key));
    for (const { squareX: x, squareY: y } of old) console.log(`square ${x},${y}: tiles ${x * 16}..${x * 16 + 15}, ${y * 16}..${y * 16 + 15}`);
    console.log(JSON.stringify({ squares: squares.length, shown: shown.length, old: old.length }));
    if (old.length > 0) process.exitCode = EXIT.stale;
    return;
  }
  const missing = squares.filter(({ key }) => !known.has(key));
  for (const picture of await paintAll(terrain, missing, out, Number(option('jobs') ?? 2))) known.set(picture.key, picture);
  const pictures = squares.map(({ key }) => known.get(key)!), bytes = new Map(pictures.flatMap(({ images }) => images.map(({ hash, byteLength }) => [hash, byteLength] as const)));
  writeFileSync(store, JSON.stringify([...known.values()].filter(({ images }) => images.every(({ hash }) => existsSync(resolve(out, `${hash}.png`))))));
  writeFileSync(list, JSON.stringify(pictures));
  console.log(JSON.stringify({ squares: squares.length, painted: missing.length, pictures: bytes.size, bytes: [...bytes.values()].reduce((sum, size) => sum + size, 0), seconds: Math.round((Date.now() - started) / 100) / 10 }));
}
if (process.argv[2] === WORKER) {
  process.once('message', message => {
    const { terrain, squares, out } = message as Work, read = groundSquareReader(terrain);
    process.send!(squares.map(([x, y]) => paintToFile(read(x, y)!, out)));
  });
} else if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
