import type { openAuthoring } from './authoring.js';
import type { MapHost } from '@orchard/engine/developer-mode';
import type { DbConnection } from '@orchard/world-bindings';
import { validateRuntimeManifest } from '@orchard/sim/chunk-runtime';
import type { MapChangeRowTables } from '@orchard/engine';
import { StudioRowsProjection, type StudioLiveAdapter, type StudioPreviousMaps } from '../shell/studio-connection.js';
import { loadChunkMapHead, type ChunkMapHead, type ChunkMapLoadProgress } from '../world-chunks/map-head.js';
import { publishLiveMapWithChunks, type LiveMapPublicationPort, type LiveMapPublicationProgress } from '../world-chunks/publication.js';
import { studioChunkBlobReader, studioChunkPublicationPort, studioTerrainPictureReader, STUDIO_GAME_ATLAS_INDEX_PATH } from '../world-chunks/studio-port.js';

/** Studio normally reaches the game through its proxy. Here we are already on the game origin. */
const gameFetch: typeof fetch = (path, init) => {
  if (path === STUDIO_GAME_ATLAS_INDEX_PATH) return fetch('/generated/atlas.packs.json', init);
  if (typeof path !== 'string' || !path.startsWith('/game/world/')) throw new Error('unexpected_map_path');
  return fetch(path.slice(5), { ...init, headers: { Accept: 'application/octet-stream' } });
};

export type LiveGame = Pick<MapHost<DbConnection>, 'connection' | 'role' | 'hash' | 'current'>;

/** Borrow the game socket and its existing topside manifest subscription. The map needs all the
 * chunks, but only the ones by the character have live markers. The world checks the whole island. */
export function liveMap(
  game: LiveGame,
  changed: () => void,
  author?: Awaited<ReturnType<typeof openAuthoring>>,
  options?: { readonly port?: (connection: DbConnection, fetchImpl: typeof fetch) => LiveMapPublicationPort },
) {
  const { connection } = game, { db } = connection, rows = new StudioRowsProjection();
  const read = studioChunkBlobReader(connection, gameFetch);
  const shadow = () => db.worldChunkShadow.spaceId.find(0n);
  let target: ReturnType<typeof shadow>, head: ChunkMapHead | null = null;
  let verifiedBlobs = new Map<string, Uint8Array>();
  let load: AbortController | null = null, connected = false, error: string | null = null;
  let progress: LiveMapPublicationProgress | null = null, reading: ChunkMapLoadProgress | null = null;
  function active() {
    if (!connected || !game.current()) throw new Error('not_connected');
    if (author && (!author.valid() || author.failed())) throw new Error('access_changed');
    if (db.contentHead.packId.find('live')?.contentHash !== (author?.sent() ?? game.hash)) throw new Error('Content changed. Reopen the map.');
    return connection;
  }

  function sync() {
    if (connected && author?.refresh()) changed();
    const next = shadow();
    if (!connected || next?.revision === target?.revision && next?.manifestJson === target?.manifestJson) return;
    load?.abort(); target = next; head = null; reading = null;
    if (!next) { error = 'Waiting for the game map.'; changed(); return; }
    load = new AbortController();
    const { signal } = load;
    error = null;
    const state = { verifiedBlobs: new Map(verifiedBlobs), onProgress(value: ChunkMapLoadProgress) {
      if (!signal.aborted) { reading = value; if (value.verifiedChunks % 16 === 0) changed(); }
    } };
    void loadChunkMapHead('live-island', next.manifestJson, read, 12, signal, state).then(result => {
      if (signal.aborted || !game.current()) return;
      const manifest = validateRuntimeManifest(JSON.parse(next.manifestJson));
      verifiedBlobs = new Map(manifest.chunks.map(({ contentHash }) => [contentHash, state.verifiedBlobs.get(contentHash)!]));
      head = result; reading = null; changed();
    }).catch(() => {
      if (signal.aborted) return;
      error = 'Could not verify the game map. Reopen it to retry.'; reading = null; changed();
    });
    changed();
  }

  const adapter: StudioLiveAdapter = {
    ...(author && {
      contentDrafts: author.contentDrafts, nameOf: author.nameOf,
      publishContentChangeSet: async request => active().reducers.publishContentChangeSet(request),
      restoreContentRevision: async request => active().reducers.restoreContentRevision(request),
      tryScene: async (scene, path) => { active(); await connection.reducers.tryScene({ scene, path: [...path] }); },
    }),
    connect() { connected = true; rows.refresh(db); sync(); changed(); },
    disconnect() { author?.close(); connected = false; load?.abort(); target = null; verifiedBlobs.clear(); },
    view: () => ({
      connected, synchronizing: false, identity: connection.identity?.toHexString() ?? null, role: game.role,
      ...author?.view(), scopes: author?.scopes ?? ['map'], contentRevision: db.contentHead.packId.find('live')?.revision ?? null,
      mapDocument: head, mapHeadSource: head ? 'chunks' : null, mapRevision: head?.revision ?? null,
      mapLoadProgress: reading && { ...reading, attempt: 1 }, mapError: error,
      mapPublishProgress: progress, publishingMap: !!progress, worldMutating: false, error: null, rows: rows.rows(),
    }),
    thingsOnTheIsland: async () => JSON.parse(await active().procedures.thingsOnTheIsland({})) as MapChangeRowTables,
    terrainPicture: async hash => studioTerrainPictureReader(active(), gameFetch)(hash),
    previousMaps: async limit => JSON.parse(await active().procedures.previousLiveMaps({ limit })) as StudioPreviousMaps,
    previousMapDocument: async id => active().procedures.previousLiveMapDocument({ revisionId: BigInt(id) }),
    bringBackMap: async (id, expectedRevision) => { await active().procedures.bringBackLiveMapInSteps({ revisionId: BigInt(id), expectedRevision, clientMutationId: crypto.randomUUID() }); },
    nameMap: async (revision, words) => active().reducers.nameLiveMap({ revision, words }),
    async publishMap(document, deltaJson, expectedRevision, newLooks = []) {
      const from = target, contentHash = active().db.contentHead.packId.find('live')?.contentHash;
      if (progress || !from || !head || document.id !== head.mapId || head.revision !== expectedRevision) throw new Error('live_map_head_unavailable');
      const stillCurrent = () => {
        if (shadow()?.revision !== from.revision || db.contentHead.packId.find('live')?.contentHash !== contentHash) throw new Error('revision_conflict');
        return active().reducers;
      };
      const manifest = validateRuntimeManifest(JSON.parse(from.manifestJson));
      const contentRows = [...active().db.runtimeContentDefinitions.iter()];
      const port = (options?.port ?? studioChunkPublicationPort)(connection, gameFetch);
      try {
        await publishLiveMapWithChunks({ head, expectedRevision, deltaJson, contentRows, repaint: true, newLooks, clientMutationId: crypto.randomUUID() }, {
          ...port,
          publishedChunks: async () => ({
            revision: Number(from.revision), assetRevision: manifest.assetRevision,
            contentHashes: new Set(manifest.chunks.map(chunk => chunk.contentHash)),
            blobs: async () => manifest.chunks.map(chunk => verifiedBlobs.get(chunk.contentHash)!),
          }),
          stagePictures: async pictures => stillCurrent().stageTerrainPictures({ pictures }),
          stageBlob: async bytes => stillCurrent().stageWorldChunkBlob({ bytes }),
          commit: async request => { stillCurrent(); await active().procedures.publishLiveMapInSteps(request); },
        }, value => { progress = value; changed(); });
      } finally { progress = null; changed(); }
    },
  };
  /** Somebody sits down again after playing: people and things have moved meanwhile. */
  function again() { rows.markAll(); rows.refresh(db); sync(); changed(); }
  return { adapter, sync, again };
}
