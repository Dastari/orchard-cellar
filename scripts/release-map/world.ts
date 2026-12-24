/**
 * Cuts the finished map of a release into chunks, with its painted ground, cliffs and sea in them, and writes what a private world needs. Offline.
 *   npx tsx scripts/release-map/world.ts <directory of make.ts> --pictures <folder of paint.ts> --out <folder>
 * Refuses when a square has no picture that fits, when a picture file is missing or is not what its name says, and when the chunks do not give back
 * the map (the parity check of every publication).
 * Writes live-map-row.json, content-rows.json, manifest.json, world.json (hashes and counts) and world-chunks/0, the folder a client is served from
 * (ORCHARD_WORLD_CHUNK_DIR).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { ContentDefinitionRow } from '../../packages/sim/src/index.js';
import { materializeLiveMapPublication } from '../../packages/studio/src/world-chunks/publication-materialize.js';
import { fileChunkStore, readPaintedGround } from '../world-chunks-publish.js';
import { manifestRoom } from './manifest-room.js';

const { values, positionals } = parseArgs({ args: process.argv.slice(2), options: { pictures: { type: 'string' }, out: { type: 'string' } }, allowPositionals: true });
if (positionals.length !== 1 || values.pictures === undefined || values.out === undefined) throw new Error('world.ts <directory of make.ts> --pictures <folder> --out <folder>');
const directory = resolve(positionals[0]!), out = resolve(values.out), text = (name: string) => readFileSync(join(directory, name), 'utf8'), painted = await readPaintedGround(resolve(values.pictures));
const state = JSON.parse(text('live-state.json')) as { mapRow: { revision: number; documentJson: string }; contentRows: ContentDefinitionRow[] };
const publication = materializeLiveMapPublication({
  head: state.mapRow, deltaJson: text('candidate-delta.json'), expectedRevision: state.mapRow.revision, clientMutationId: `release-map-r${state.mapRow.revision}`, contentRows: state.contentRows,
  painted: painted.pictures, atlasIndexSource: readFileSync(fileURLToPath(new URL('../../packages/assets/generated/atlas.packs.json', import.meta.url)), 'utf8'),
}, phase => console.log(phase));
const stale = publication.stalePictures ?? []; if (stale.length > 0) throw new Error(`${stale.length} squares have no picture that fits, such as ${stale.slice(0, 8).map(({ squareX, squareY }) => `${squareX},${squareY}`).join(' ')}: paint the map again`);
console.log(manifestRoom(publication.manifestJson));

mkdirSync(out, { recursive: true, mode: 0o700 });
const store = fileChunkStore(join(out, 'world-chunks')), hashes = [...new Set(painted.pictures.flatMap(({ images }) => images.map(({ hash }) => hash)))];
for (const { contentHash, bytes } of publication.blobs) await store.install(0, contentHash, bytes);
for (const hash of hashes) { const bytes = await painted.bytes(hash); if (bytes === null) throw new Error(`the picture ${hash} is missing`); await store.installPicture(0, hash, bytes); }
const facts = { revision: publication.row.revision, contentHash: publication.row.contentHash, content: publication.registryContentHash, chunks: publication.blobs.length, chunkBytes: publication.blobs.reduce((sum, { bytes }) => sum + bytes.length, 0),
  largestChunk: Math.max(...publication.blobs.map(({ bytes }) => bytes.length)), manifestBytes: publication.manifestJson.length, paintedSquares: painted.pictures.length, pictureFiles: hashes.length, stale: 0 };
writeFileSync(join(out, 'live-map-row.json'), JSON.stringify(publication.row), { mode: 0o600 });
writeFileSync(join(out, 'manifest.json'), publication.manifestJson); writeFileSync(join(out, 'world.json'), `${JSON.stringify(facts, null, 1)}\n`);
copyFileSync(join(directory, 'content-rows.json'), join(out, 'content-rows.json'));
console.log(JSON.stringify(facts));
