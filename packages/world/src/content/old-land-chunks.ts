import { SenderError } from 'spacetimedb/server';
import { validateRuntimeManifest } from '@orchard/sim/chunk-runtime';
import { worldChunkHash, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import { dropChunk, hasChunk, type CheckedChunk, type ChunkTables } from './checked-chunks.js';

/**
 * Chunks of a land that has been published anew (wiki: Architecture/Large Lands). A publication takes the place of the one before, and the old chunks
 * stay behind: a land has no history as the island has. This finds those that nothing needs any more, says which, and removes them when it is told so.
 *
 * A chunk goes only when all of this holds:
 *   1. It was made for a land. No chunk of the island is ever looked at: the maps of its history need them. A publication and a history take only chunks
 *      of their own space (`validateShadowPublication`), so no map of the island can name one of a land.
 *   2. It is not the chunk that is shown at its place, and no manifest of any space or of the history names it.
 *   3. It does not wait for a publication that is being handed in.
 *   4. The way back does not name it. The world does not know what a land looked like before, so whoever asks brings the manifest of that publication, or
 *      says for each land that there is no way back.
 * Whatever cannot be read stops everything. 2 and 3 are asked again in the very transaction that removes the chunk.
 */
type Table<Row> = { iter(): Iterable<Row>; count(): bigint };
type ByKey<Key, Row> = { find(key: Key): Row | null };
export interface OldLandChunkTables extends ChunkTables {
  readonly world_chunk_blob: ChunkTables['world_chunk_blob'] & { count(): bigint };
  readonly world_chunk_checked: ChunkTables['world_chunk_checked'] & Table<CheckedChunk>;
  readonly world_chunk_head: Pick<Table<{ readonly spaceId: bigint; readonly contentHash: string }>, 'iter'> & { readonly id: ByKey<string, { readonly contentHash: string }> };
  readonly world_chunk_shadow: Pick<Table<{ readonly spaceId: bigint; readonly revision: number; readonly manifestJson: string }>, 'iter'>;
  readonly world_chunk_blob_stage: { readonly contentHash: ByKey<string, unknown> };
  readonly live_map_revision: Pick<Table<{ readonly id: bigint }>, 'iter'>;
  readonly live_map_chunk_revision: Pick<Table<unknown>, 'count'> & { readonly id: ByKey<bigint, { readonly manifestJson: string }> };
}
/** One transaction, with the right of the caller looked at. */
export type InTransaction = <T>(run: (db: OldLandChunkTables) => T) => T;

export interface ClearRequest {
  /** The manifests of the publications one may want to go back to. */
  readonly wayBack: readonly string[];
  /** Lands of which nobody wants the ground from before. */
  readonly withoutWayBack: readonly bigint[];
  /** Empty: only say what would go. Else the `confirm` of that answer, which holds for exactly those chunks. */
  readonly confirm: string;
}
export interface LandInChunks {
  readonly spaceId: number;
  /** The revision that is shown, or null for a land that is not published. */
  readonly revision: number | null;
  readonly shown: number; readonly waiting: number; readonly wayBack: number | 'none' | 'not said';
  readonly old: number; readonly oldBytes: number;
}
export interface ClearAnswer { readonly lands: readonly LandInChunks[]; readonly old: number; readonly oldBytes: number;
  /** Chunks from before there was a row for their check: nobody can say what they are without reading them, so they are only counted. */ readonly unlisted: number;
  readonly confirm: string; readonly removed: number }

/** A chunk is some hundred KB, and the log of the world keeps what goes: a few in one transaction, so that the clock does not wait (BUG-228). */
export const OLD_CHUNKS_AT_ONCE = 8;
const ISLAND = 0n;
const refuse = (why: string): never => { throw new SenderError(why); };

function manifestOf(json: string, whose: string): WorldChunkManifest {
  try { return validateRuntimeManifest(JSON.parse(json)); } catch { return refuse(`old_chunks_manifest_unreadable:${whose}`); }
}
/** Shown at its place, or waiting to be published. Two looks by key, for the transaction that removes it. */
const inUse = (db: OldLandChunkTables, { spaceId, cx, cy, contentHash }: Pick<CheckedChunk, 'spaceId' | 'cx' | 'cy' | 'contentHash'>): boolean =>
  db.world_chunk_head.id.find(`${spaceId}:${cx}:${cy}`)?.contentHash === contentHash || db.world_chunk_blob_stage.contentHash.find(contentHash) !== null;

function plan(within: InTransaction, { wayBack, withoutWayBack }: ClearRequest) {
  const { chunks, waiting, heads, shadows, unlisted, revisions, archives } = within(db => {
    const chunks = [...db.world_chunk_checked.iter()].filter(({ spaceId }) => spaceId !== ISLAND).map(({ contentHash, byteLength, spaceId, cx, cy }) => ({ contentHash, byteLength, spaceId, cx, cy }));
    return { chunks, waiting: new Set(chunks.filter(({ contentHash }) => db.world_chunk_blob_stage.contentHash.find(contentHash) !== null).map(({ contentHash }) => contentHash)),
      heads: [...db.world_chunk_head.iter()].map(({ spaceId, contentHash }) => ({ spaceId, contentHash })),
      shadows: [...db.world_chunk_shadow.iter()].map(({ spaceId, revision, manifestJson }) => ({ spaceId, revision, manifestJson })),
      unlisted: Number(db.world_chunk_blob.count() - db.world_chunk_checked.count()), revisions: [...db.live_map_revision.iter()].map(({ id }) => id), archives: db.live_map_chunk_revision.count() };
  });
  const named = new Set(heads.map(({ contentHash }) => contentHash)), shown = new Map<bigint, Set<string>>();
  for (const { spaceId, manifestJson } of shadows) {
    const hashes = new Set(manifestOf(manifestJson, `space ${spaceId}`).chunks.map(({ contentHash }) => contentHash)); shown.set(spaceId, hashes);
    for (const hash of hashes) named.add(hash);
    // The heads and the manifest of a space are written together. If they ever differ, nobody knows which of them is right.
    const own = heads.filter(head => head.spaceId === spaceId); if (own.length !== hashes.size || own.some(({ contentHash }) => !hashes.has(contentHash))) refuse(`old_chunks_heads_differ:${spaceId}`);
  }
  for (const { spaceId } of heads) if (!shown.has(spaceId)) refuse(`old_chunks_heads_differ:${spaceId}`);
  // One map of the history after the other: each is large, and the clock must not wait for all of them.
  let read = 0n;
  for (const id of revisions) {
    const archive = within(db => db.live_map_chunk_revision.id.find(id)?.manifestJson ?? null); if (archive === null) continue;
    read += 1n; for (const { contentHash } of manifestOf(archive, `history ${id}`).chunks) named.add(contentHash);
  }
  if (read !== archives) refuse('old_chunks_history_unread');
  const here = new Set(chunks.map(({ contentHash }) => contentHash)), back = new Map<bigint, Set<string>>();
  for (const json of wayBack) {
    const { spaceId, chunks: wanted } = manifestOf(json, 'way back'), hashes = new Set(wanted.map(({ contentHash }) => contentHash)), space = BigInt(spaceId), now = shown.get(space);
    if (space === ISLAND) refuse('old_chunks_way_back_of_the_island');
    // The one that is shown is no way back: whoever brings it has taken the wrong file, and the right one would be cleared away.
    if (now !== undefined && now.size === hashes.size && [...hashes].every(hash => now.has(hash))) refuse(`old_chunks_way_back_is_shown:${spaceId}`);
    if ([...hashes].some(hash => !here.has(hash))) refuse(`old_chunks_way_back_incomplete:${spaceId}`);
    back.set(space, new Set([...back.get(space) ?? [], ...hashes])); for (const hash of hashes) named.add(hash);
  }
  for (const spaceId of withoutWayBack) if (back.has(spaceId)) refuse(`old_chunks_way_back_twice:${spaceId}`);
  const old = chunks.filter(({ contentHash }) => !named.has(contentHash) && !waiting.has(contentHash)).sort((a, b) => a.contentHash < b.contentHash ? -1 : 1);
  const lands = [...new Set([...chunks.map(({ spaceId }) => spaceId), ...shown.keys()])].filter(spaceId => spaceId !== ISLAND).sort((a, b) => a < b ? -1 : 1).map((spaceId): LandInChunks => {
    const own = old.filter(chunk => chunk.spaceId === spaceId);
    return { spaceId: Number(spaceId), revision: shadows.find(shadow => shadow.spaceId === spaceId)?.revision ?? null, shown: shown.get(spaceId)?.size ?? 0,
      waiting: chunks.filter(chunk => chunk.spaceId === spaceId && waiting.has(chunk.contentHash)).length, wayBack: back.get(spaceId)?.size ?? (withoutWayBack.includes(spaceId) ? 'none' : 'not said'),
      old: own.length, oldBytes: own.reduce((sum, { byteLength }) => sum + byteLength, 0) };
  });
  return { old, answer: { lands, old: old.length, oldBytes: old.reduce((sum, { byteLength }) => sum + byteLength, 0), unlisted,
    confirm: old.length === 0 ? '' : worldChunkHash(new TextEncoder().encode(old.map(({ contentHash }) => contentHash).join('\n'))) } };
}

export function clearOldLandChunks(within: InTransaction, request: ClearRequest): ClearAnswer {
  const { old, answer } = plan(within, request);
  if (request.confirm === '') return { ...answer, removed: 0 };
  if (request.confirm !== answer.confirm) refuse('old_chunks_changed');
  const unsaid = answer.lands.find(land => land.old > 0 && land.wayBack === 'not said'); if (unsaid !== undefined) refuse(`old_chunks_way_back_not_said:${unsaid.spaceId}`);
  let removed = 0;
  for (let at = 0; at < old.length; at += OLD_CHUNKS_AT_ONCE) removed += within(db => {
    // Somebody may have published in the meantime: what is in use by now stays.
    const now = old.slice(at, at + OLD_CHUNKS_AT_ONCE).filter(chunk => hasChunk(db, chunk.contentHash) && !inUse(db, chunk));
    for (const { contentHash } of now) dropChunk(db, contentHash); return now.length;
  });
  return { ...answer, removed };
}
