/**
 * Paints the ground of a map: one picture for each square of 16 x 16 tiles that needs one. With `--cliffs` its cliffs as well, with `--sea` its sea.
 * Dense forest is painted wherever the map names it.
 *
 *   WORLD_CHUNKS_TOKEN_FILE=FILE [WORLD_CHUNKS_TOKEN_LABEL=LABEL] \
 *   npx tsx scripts/ground-pictures/paint.ts --host URL --database NAME --origin URL --out <directory> [--list] [--jobs 2]
 *   npx tsx scripts/ground-pictures/paint.ts --map map.json [--space 1 (a land)] --out <directory> [--content-rows rows.json] [--only x0,y0,x1,y1 (tiles)] [--cliffs] [--sea] [--close closed.json] [--rows rows.json] [--list] [--jobs 2]
 *
 * The first form reads the published map of a world, and the pictures it shows already; it changes nothing there. The second reads a file.
 * Writes `<hash>.png` for each picture, `pictures.json`, the list of what the map has to say about them, and `painted.json`, everything painted into this
 * directory so far. A square whose name is in there is not painted again, so the second run after a small map change takes seconds.
 * A map that shows painted cliffs or a painted sea already gets them without `--cliffs` or `--sea`. High ground has a colour of its own only with them: today's rims are green.
 * `npm run world:chunks:publish -- plan|publish … --ground-pictures <directory>` then puts them on the map.
 *
 * The ground under a forest is closed as its trunks are painted. `--close FILE` writes the map with that ground closed; without it the program only says how many
 * tiles are not. The world never closes them by itself. Wild trees and small growth that stand under the forest are not on the map it writes, and `standing.json`
 * lists them. Whatever is neither is named one by one, stays, and needs a decision. `--rows FILE` hands it the trees and stones of the world of today, as
 * `map-change-rows.ts --read` writes them; without it, it goes by those the island began with, which leaves out what players planted.
 *
 * `--list` paints nothing: it says which squares show tiles because no picture fits, as after a change of the map in Studio. Exit code 3 when there are any.
 */
import { fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_ISLAND_MAP_ID, TOPSIDE_SPACE_ID, activeSurvivalLandmarks, parseMapDocumentV3, serializeMapDocumentV3, type ContentDefinitionRow, type MapDocumentV3 } from '@orchard/sim';
import { terrainPictureHash, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { decodeWorldChunk, worldChunkHash } from '@orchard/sim/world-chunk';
import { liveIslandTerrain, type LiveMapDocumentRow } from '@orchard/engine/live-map-runtime';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import { publicationRegistry } from '../../packages/studio/src/world-chunks/publication-materialize.js';
import { groundPicture, groundSquareReader, groundSquares, paintGround, type GroundSquare, type SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import { hasSeaPictures, hasWallPictures, mapPicturesIn } from '../../packages/studio/src/world-chunks/map-pictures.js';
import { hasSeaPicture, paintSea, seaPicture, seaPictureAt, seaSquareReader, seaSquares } from '@orchard/engine/map-painting/sea-pictures';
import { WALL_PAINTER, wallPainter, wallPicture, wallSquareReader, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { WOOD_PAINTER, woodSquares, type WoodSquare } from '@orchard/engine/map-painting/wood-pictures';
import { countKinds, makeWoodRoom, type WoodRoom, type WoodRow } from '../../packages/studio/src/world-chunks/wood-room.js';
import { connectWorld, EXIT, httpOrigin, readPublishedChunks, readTokenFile } from '../world-chunks-publish.js';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, woodToFiles, writeEdges, type WoodEdges } from './forest.js';
import { pictureBytes } from './png.js';
import { landTerrain } from '../large-lands/land-chunks.js';

const option = (name: string): string | undefined => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };

const documentOf = (source: object, contentRows: readonly ContentDefinitionRow[] | null): MapDocumentV3 =>
  parseMapDocumentV3('documentJson' in source ? String(source.documentJson) : JSON.stringify(source), activeSurvivalLandmarks(publicationRegistry(contentRows), TOPSIDE_SPACE_ID));
/** The terrain of a map: a row with `documentJson`, or the map itself. */
export function terrainOf(source: object, contentRows: readonly ContentDefinitionRow[] | null): TerrainArray {
  const registry = publicationRegistry(contentRows), document = documentOf(source, contentRows);
  // A land beside the island (`--space`, wiki: Architecture/Large Lands) is no island: its map file is all there is of it.
  const space = Number(option('space') ?? TOPSIDE_SPACE_ID);
  if (space !== TOPSIDE_SPACE_ID) return landTerrain(document, space, registry).terrain;
  const documentJson = serializeMapDocumentV3(document);
  const row: LiveMapDocumentRow = { mapId: LIVE_ISLAND_MAP_ID, revision: document.revision, documentJson, contentHash: worldChunkHash(new TextEncoder().encode(documentJson)) };
  const terrain = liveIslandTerrain(row, registry);
  if (terrain === null) throw new Error('map_has_no_terrain');
  return terrain;
}

type Painted = { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray; readonly glow?: Uint8ClampedArray };
/** The picture, and the one of the light in it when something in it shines. */
function toFiles({ width, height, data, glow }: Painted, out: string): readonly TerrainPictureImage[] {
  return [toFile(width, height, data, out), ...(glow === undefined ? [] : [{ ...toFile(width, height, glow, out), glowOf: 0 }])];
}
function toFile(width: number, height: number, data: Uint8ClampedArray, out: string): TerrainPictureImage {
  const bytes = pictureBytes(width, height, data), hash = terrainPictureHash(bytes), path = resolve(out, `${hash}.png`);
  if (!existsSync(path)) writeFileSync(path, bytes);
  return { hash, byteLength: bytes.length, width, height };
}
export function paintToFile(square: GroundSquare, out: string): TerrainPicture {
  const painted = paintGround(square);
  return groundPicture(square, painted, ...toFiles(painted, out));
}

/** Squares to paint: of the ground, of the cliffs and the forest on the screen grid, and of the sea. */
interface Work { readonly terrain: WallTerrain; readonly cliffs: boolean; readonly ground: readonly Place[]; readonly walls: readonly Place[]; readonly seas: readonly Place[]; readonly woods: readonly Place[]; readonly out: string }
type Place = readonly [squareX: number, squareY: number];
/** `empty`: names of squares beside a cliff, a forest or the sea that turned out to hold nothing of it. */
interface Result { readonly pictures: readonly TerrainPicture[]; readonly empty: readonly string[]; readonly edges: WoodEdges }
const WORKER = '--paint-worker';

async function paintAll({ terrain, cliffs, ground, walls, seas, woods, out }: Work): Promise<Result> {
  const read = groundSquareReader(terrain, cliffs), readWalls = wallSquareReader(terrain), paint = wallPainter(terrain), empty: string[] = [];
  const pictures = ground.map(([x, y]) => paintToFile(read(x, y)!, out));
  for (const [x, y] of walls) {
    const square = readWalls(x, y)!, painted = paint(square);
    if (painted === null) empty.push(square.key); else pictures.push(wallPicture(square, painted, ...toFiles(painted, out)));
  }
  const readSea = seas.length === 0 ? null : seaSquareReader(terrain, cliffs);
  for (const [x, y] of seas) {
    const square = readSea!(x, y)!, painted = paintSea(square);
    if (painted === null) empty.push(square.key); else pictures.push(seaPicture(square, painted, [painted.sea, ...(painted.shore === null ? [] : [painted.shore])].map(({ width, height, data }) => toFile(width, height, data, out))));
  }
  const edges: Record<string, WoodEdges[string]> = {};
  if (woods.length > 0) {
    const forest = new Map(woodSquares(terrain).map(square => [`${square.squareX},${square.squareY}`, square])), paintWood = woodToFiles(await woodSets(woodKinds(terrain)), (width, height, data) => toFile(width, height, data, out));
    for (const [x, y] of woods) {
      const square = forest.get(`${x},${y}`)!, { picture, edges: found } = paintWood(square);
      edges[square.key] = found;
      if (picture === null) empty.push(square.key); else pictures.push(picture);
    }
  }
  return { pictures, empty, edges };
}

/** Paints in `jobs` processes. The terrain is read once and handed to them. Each gets a run of neighbours, because walls take their colours from the ground round them. */
async function paintApart(work: Work & { readonly terrain: TerrainArray }, jobs: number): Promise<Result> {
  const { width, height, originX, originY, biomes, elevations, dirtTerraces, authoredFarmland, cellParts, masonryStamps, cliffStamps, cliffFamilies, cliffFamilyIds, defaultCliffFamily, terrainOverrides, terrainTransitions } = work.terrain;
  const terrain = Object.fromEntries(Object.entries({ width, height, originX, originY, biomes, elevations, dirtTerraces, authoredFarmland, cellParts, masonryStamps, cliffStamps, cliffFamilies, cliffFamilyIds, defaultCliffFamily, terrainOverrides, terrainTransitions })
    .filter(([, value]) => value !== undefined)) as unknown as WallTerrain;
  const share = (places: readonly Place[], nth: number): readonly Place[] => places.slice(Math.floor(places.length * nth / jobs), Math.floor(places.length * (nth + 1) / jobs));
  const parts = await Promise.all(Array.from({ length: jobs }, (_, nth) => ({ ...work, terrain, ground: share(work.ground, nth), walls: share(work.walls, nth), seas: share(work.seas, nth), woods: share(work.woods, nth) }))
    .filter(({ ground, walls, seas, woods }) => ground.length + walls.length + seas.length + woods.length > 0).map((part, nth) => new Promise<Result>((done, fail) => {
      const child = fork(fileURLToPath(import.meta.url), [WORKER], { stdio: 'inherit', serialization: 'advanced' });
      let result: Result | undefined;
      child.on('message', message => { result = message as Result; child.disconnect(); });
      child.on('exit', code => result === undefined ? fail(new Error(`painter ${nth} ended with ${code}`)) : done(result));
      child.send(part satisfies Work);
    })));
  return { pictures: parts.flatMap(({ pictures }) => pictures), empty: parts.flatMap(({ empty }) => empty), edges: Object.assign({}, ...parts.map(({ edges }) => edges)) as WoodEdges };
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
    return { map: state.mapRow, contentRows: state.contentRows, shown: mapPicturesIn((await readPublishedChunks(state, world, httpOrigin(origin))).map(bytes => decodeWorldChunk(bytes))) };
  } finally { world.close(); }
}

async function source(): Promise<Source> {
  const map = option('map'), host = option('host'), database = option('database'), origin = option('origin'), rows = option('content-rows');
  if (map !== undefined && host === undefined) return { map: JSON.parse(readFileSync(map, 'utf8')) as object, contentRows: rows === undefined ? null : JSON.parse(readFileSync(rows, 'utf8')) as ContentDefinitionRow[], shown: [] };
  if (map !== undefined || host === undefined || database === undefined || origin === undefined) throw new Error('Usage: paint.ts (--map map.json [--content-rows rows.json] | --host URL --database NAME --origin URL) --out directory [--only x0,y0,x1,y1] [--cliffs] [--sea] [--close closed.json] [--rows rows.json] [--list] [--jobs 2]');
  return fromWorld(host, database, origin);
}

/** What stands under the forest: how much of each kind goes, each thing that needs a decision, and all of it in `standing.json`. */
function sayRoom({ gone, moves, left }: WoodRoom, out: string, taken: boolean): void {
  if (gone.length + moves.length + left.length === 0) return;
  writeFileSync(resolve(out, 'standing.json'), JSON.stringify({ gone, moves, left }, null, 1));
  if (gone.length > 0) console.log(`${taken ? 'taken off the map' : 'has to come off the map'}: ${gone.length} (${countKinds(gone)})`);
  if (moves.length > 0) console.log(`finds another place by itself: ${moves.length} (${countKinds(moves)})`);
  for (const { kind, id, tileX, tileY } of left) console.log(`stands in the forest, needs a decision: ${kind} ${id} at ${tileX},${tileY}`);
}
/** Says which ground of a forest is open and what stands on it, or writes the map with it closed and cleared. */
function closeGround(map: object, contentRows: readonly ContentDefinitionRow[] | null, out: string, terrain: TerrainArray, forest: readonly WoodSquare[], edges: WoodEdges, inBox: (square: SquarePlace) => boolean): void {
  const document = documentOf(map, contentRows), to = option('close'), rows = option('rows'), changes = groundToClose(document.cells, terrain, forest, edges, inBox);
  // Beside the island, the land starts without the island's generated trees,
  // stones or decorations. Closing its painted trunks only changes the cells.
  const room = Number(option('space') ?? TOPSIDE_SPACE_ID) !== TOPSIDE_SPACE_ID ? undefined :
    makeWoodRoom(document, publicationRegistry(contentRows), rows === undefined ? undefined : (JSON.parse(readFileSync(rows, 'utf8')) as { tables: { world_resource: WoodRow[] } }).tables.world_resource);
  if (room !== undefined) sayRoom(room, out, to !== undefined);
  if (to !== undefined) writeFileSync(resolve(to), serializeMapDocumentV3(withCells(room?.document ?? document, changes)));
  if (changes.size > 0) console.log(JSON.stringify(to === undefined ? { notClosedAsPainted: changes.size } : { closed: changes.size, map: resolve(to) }));
}

async function main(): Promise<void> {
  const out = resolve(option('out') ?? ''), { map, contentRows, shown } = await source();
  if (option('out') === undefined) throw new Error('--out is missing');
  mkdirSync(out, { recursive: true });
  const started = Date.now(), list = resolve(out, 'pictures.json'), store = resolve(out, 'painted.json'), nothing = resolve(out, 'empty.json');
  const box = option('only')?.split(',').map(Number), terrain = terrainOf(map, contentRows), cliffs = process.argv.includes('--cliffs') || hasWallPictures(shown);
  const inBox = ({ squareX, squareY }: SquarePlace): boolean => box === undefined
    || (squareX * 16 + 16 > box[0]! && squareX * 16 < box[2]! && squareY * 16 + 16 > box[1]! && squareY * 16 < box[3]!);
  const ground = groundSquares(terrain, cliffs).filter(inBox), walls = cliffs ? wallSquares(terrain).filter(inBox) : [];
  const seas = process.argv.includes('--sea') || hasSeaPictures(shown) ? seaSquares(terrain, cliffs).filter(inBox) : [];
  const forest = woodSquares(terrain), woods = forest.filter(inBox);
  woodKinds(terrain);
  const known = new Map((existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) as TerrainPicture[] : [])
    .filter(({ images }) => images.every(({ hash }) => existsSync(resolve(out, `${hash}.png`)))).map(picture => [picture.key, picture]));
  const local = new Set(known.keys());
  // What the world shows already has its files there.
  for (const picture of shown) if (!known.has(picture.key)) known.set(picture.key, picture);
  if (process.argv.includes('--list')) {
    const keys = shown.length > 0 ? new Set(shown.map(({ key }) => key)) : local, old = ground.filter(({ key }) => !keys.has(key)), oldWalls = walls.filter(({ key, certain }) => certain && !keys.has(key)), oldSeas = seas.filter(square => !keys.has(square.key) && hasSeaPicture(square)), oldWoods = woods.filter(({ key, certain }) => certain && !keys.has(key));
    const say = (what: string, { squareX: x, squareY: y }: { readonly squareX: number; readonly squareY: number }): void => { console.log(`${what} ${x},${y}: tiles ${x * 16}..${x * 16 + 15}, ${y * 16}..${y * 16 + 15}`); };
    for (const square of old) say('square', square);
    for (const square of oldWalls) say('cliffs in square', square);
    for (const square of oldSeas) say('sea in square', square);
    for (const square of oldWoods) say('forest in square', square);
    console.log(JSON.stringify({ squares: ground.length, cliffs: walls.length, sea: seas.length, forest: woods.length, shown: shown.length, old: old.length + oldWalls.length + oldSeas.length + oldWoods.length }));
    if (old.length + oldWalls.length + oldSeas.length + oldWoods.length > 0) process.exitCode = EXIT.stale;
    return;
  }
  const empty = new Set(existsSync(nothing) ? JSON.parse(readFileSync(nothing, 'utf8')) as string[] : []);
  const missing = ground.filter(({ key }) => !known.has(key)), missingWalls = walls.filter(({ key }) => !known.has(key) && !empty.has(key));
  // The open sea has the same few names again and again: each is painted once.
  const missingSeas = [...new Map(seas.filter(({ key }) => !known.has(key) && !empty.has(key)).map(square => [square.key, square])).values()];
  // Closing the ground needs what the painter says about it, so a square whose picture came from the world is painted here once.
  const edges = readEdges(out), missingWoods = woods.filter(({ key }) => edges[key] === undefined || (!known.has(key) && !empty.has(key)));
  const place = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }): Place => [squareX, squareY];
  const painted = await paintApart({ terrain, cliffs, ground: missing.map(place), walls: missingWalls.map(place), seas: missingSeas.map(place), woods: missingWoods.map(place), out }, Number(option('jobs') ?? 2));
  for (const picture of painted.pictures) known.set(picture.key, picture);
  for (const key of painted.empty) empty.add(key);
  const seen = seas.flatMap(square => { const picture = known.get(square.key); return picture === undefined ? [] : [seaPictureAt(picture, square)]; });
  const land = [...ground, ...walls, ...woods].flatMap(({ key }) => known.get(key) ?? []), pictures = [...land, ...seen], bytes = new Map(pictures.flatMap(({ images }) => images.map(({ hash, byteLength }) => [hash, byteLength] as const)));
  writeFileSync(store, JSON.stringify([...known.values()].filter(({ images }) => images.every(({ hash }) => existsSync(resolve(out, `${hash}.png`))))));
  writeFileSync(nothing, JSON.stringify([...empty]));
  writeFileSync(list, JSON.stringify(pictures));
  if (missingWoods.length > 0) writeEdges(out, { ...edges, ...painted.edges });
  closeGround(map, contentRows, out, terrain, forest, { ...edges, ...painted.edges }, inBox);
  console.log(JSON.stringify({ squares: ground.length, cliffs: land.filter(({ painter }) => painter === WALL_PAINTER).length, sea: seen.length, forest: land.filter(({ painter }) => painter === WOOD_PAINTER).length, painted: painted.pictures.length, pictures: bytes.size, bytes: [...bytes.values()].reduce((sum, size) => sum + size, 0), seconds: Math.round((Date.now() - started) / 100) / 10 }));
}
if (process.argv[2] === WORKER) {
  process.once('message', message => { void paintAll(message as Work).then(result => { process.send!(result); }, fault => { console.error(fault); process.exit(1); }); });
} else if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
