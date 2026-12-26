import { readFileSync } from 'node:fs';
vi.mock('spacetimedb/server', () => ({ SenderError: class SenderError extends Error {} }));
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import * as chunkRuntime from '@orchard/sim/chunk-runtime';
import { canonicalChunkJson, decodeWorldChunk, encodeWorldChunk, publicationBlobReader, worldChunkHash, WORLD_CHUNK_STRIDE, type ChunkJson, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import { WORLD_CHUNK_DOCUMENT_METADATA_KEYS, worldChunkAuthoredDocument, worldChunkDocumentCellsByChunk } from '@orchard/sim/world-chunk-document';
import { ChunkAuthorityDispatcher } from './content/chunk-authority-dispatch.js';
import { CHUNK_RESOURCE_GENERATOR } from './content/chunk-authority-runtime.js';
import * as checkedChunks from './content/checked-chunks.js';
import * as shadowRuntime from './content/chunk-shadow-runtime.js';
import * as history from './live-map-chunk-history.js';
import { planLiveMapEntityStates } from './live-map-entity-state.js';
import * as publication from './live-map-publication.js';
import { planLiveMapResourceMoves } from './live-map-resource-placement.js';
import * as mapCheck from './map-change-check.js';
import { memoryTable, type MemoryTable, type Row } from './memory-table.fixture.js';
import { publishedTerrainPictures } from './terrain-pictures.js';
import { SenderError } from 'spacetimedb/server';
import { WorkAhead } from './work-ahead.js';

/** The real functions of index.ts, over a small island in a world of tables that rolls back like the real one. */
const file = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('index.ts', file, ts.ScriptTarget.Latest, true);
const FUNCTIONS = ['liveMapHeadReader', 'commitLiveMapSnapshot', 'historyBlobReader', 'archiveLiveMapChunkRevision', 'liveMapRevisionDocument', 'commitRestoredLiveMapSnapshot',
  'repinnedManifest', 'preparedLiveMapPublication', 'publishMapAndChunks', 'inSteps', 'contentRows', 'rowsOfPublication', 'chunksInPortions', 'namedChunkBlobs', 'requireSamePublicationBase', 'workOnIsland', 'bringBackMap',
  'restoredLiveMapDocument', 'restoreLiveMapFromHistory', 'chunkAuthoritySource', 'withShadowPublicationRefusals', 'commitWorldChunkShadow', 'replaceChunkHeads', 'requireSameChunkAssetRevision',
  'requireServableChunkPublication', 'islandBeforePublication', 'requireIslandHarmsNobody'];
const ACTIONS = ['publishLiveMapWithChunks', 'publishLiveMapInSteps', 'bringBackLiveMap', 'bringBackLiveMapInSteps', 'previousLiveMapDocument'] as const;
const CONSTANTS = ['blobsOfPublication', 'checkedChunksOf', 'MAIN_ISLAND', 'CHUNKS_IN_A_PORTION'] as const;
const text = [...FUNCTIONS.map(name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)),
  ...[...CONSTANTS, ...ACTIONS].map(name => { const all = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []); return `const ${all.find(node => node.name.getText(source) === name)!.getText(source)};`; })].join('\n');
const javascript = ts.transpileModule(`${text}\nreturn { ${ACTIONS.join(', ')} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

const SIZE = 64, CELLS = WORLD_CHUNK_STRIDE ** 2, registry = sim.bootstrapContentRegistry(), CONTENT = registry.contentHash;
const NO_RESOURCES = { count: 0, hash: worldChunkHash(new TextEncoder().encode(canonicalChunkJson([]))) };
const ground: sim.MapDocumentV3 = { ...sim.migrateMapDocumentV2(sim.createEmptyMapDocument({ id: 'live-island', title: 'Island', width: SIZE, height: SIZE })), landmarks: [], cells: { '1,2': { elevation: 1 } },
  provenance: { kind: 'generated', generator: 'survival-island', generatorSeed: 1, generatorVersion: 1 } as never };
/** The chunks of a map: `walls` are tiles nobody can stand on. */
function chunksOf(input: sim.MapDocumentV3, revision: number, walls: readonly (readonly [number, number])[] = [], assetRevision = 'art') {
  const head = sim.liveMapHeadSource(input, revision), normalized = JSON.parse(sim.serializeMapDocumentV3(head.document)) as Record<string, ChunkJson> & { cells: Record<string, Record<string, ChunkJson>> };
  const blocked = new Uint8Array(CELLS); for (const [x, y] of walls) blocked[(y + 1) * WORLD_CHUNK_STRIDE + x + 1] = 1;
  const bytes = encodeWorldChunk({ schema: 1, mediumSchema: 1, authoritySchema: 1, spaceId: 0, cx: 0, cy: 0, assetRevision, assetIds: [], atlasPackIds: [], records: [],
    arrays: { biomes: new Uint8Array(CELLS), medium: new Uint8Array(CELLS), solidBlocked: new Uint8Array(CELLS), 'authority.ground.blocked': blocked, 'authority.ground.elevations': new Int16Array(CELLS),
      'authority.ground.terrainPlaneBlocked': new Uint8Array(CELLS), 'authority.ground.horseJumpableTerrain': new Uint8Array(CELLS), 'authority.water.blocked': new Uint8Array(CELLS).fill(1), 'authority.combatRegion': new Uint8Array(CELLS) },
    documentSchema: 1, documentCells: worldChunkDocumentCellsByChunk(normalized.cells, SIZE, SIZE).get('0:0')! });
  const contentHash = decodeWorldChunk(bytes).contentHash;
  const manifest: WorldChunkManifest = { schema: 1, chunkSize: 64, spaceId: 0, width: SIZE, height: SIZE, assetRevision, sourceRevision: revision, sourceHash: head.contentHash,
    chunks: [{ cx: 0, cy: 0, contentHash, byteLength: bytes.byteLength }],
    metadata: { biomePalette: ['meadow'], channels: { 'authority.ground.terrainPlaneBlocked': { type: 'u8', planes: 1 } },
      document: Object.fromEntries(WORLD_CHUNK_DOCUMENT_METADATA_KEYS.filter(key => normalized[key] !== undefined).map(key => [key, normalized[key]!])),
      authoredDocument: worldChunkAuthoredDocument(normalized, sim.liveMapHeadSource(head.document, 0).contentHash) as unknown as ChunkJson,
      authority: { schema: 1, combatRegions: [], generatedSuppressions: [], resources: NO_RESOURCES, resourcePlacements: NO_RESOURCES, resourceGenerator: CHUNK_RESOURCE_GENERATOR as never,
        collisions: { ground: { hasTraversalChannels: true, terrainMinimumElevation: 0, terrainTransitions: [] }, water: { hasTraversalChannels: true } } } } };
  return { head, bytes, contentHash, manifestJson: canonicalChunkJson(manifest) };
}

/** The rows, one portion of chunks, the writing. */
const LAST = 3;
const NOTHING = { iter: () => [], by_chunk: { filter: () => [] }, by_placer: { filter: () => [] }, id: { find: () => null }, chestId: { find: () => null }, npcId: { find: () => null } };
const WALL = [20, 20] as const, CHEST = { id: 1n, spaceId: 0, tileX: 20, tileY: 20 };
const EDIT: sim.MapDocumentV3 = { ...ground, cells: { ...ground.cells, '20,20': { collision: 'force_block' } } };

function world(between: (world: { tables: Record<string, MemoryTable>; allow: { publish: boolean } }) => void = () => undefined) {
  const tables: Record<string, MemoryTable> = {
    live_map_document: memoryTable('mapId'), world_chunk_shadow: memoryTable('mapId', {}, ['spaceId']), world_chunk_blob: memoryTable('contentHash'), world_chunk_checked: memoryTable('contentHash'), world_chunk_blob_stage: memoryTable('contentHash'),
    world_chunk_head: memoryTable('id', { by_space: row => row['spaceId'] }), live_map_revision: memoryTable('id', { by_map: row => row['mapId'] }), live_map_chunk_revision: memoryTable('id'),
    terrain_picture: memoryTable('contentHash'), content_head: memoryTable('packId'), content_definition: memoryTable('id'), world_chest: memoryTable('id', { by_chunk: row => row['spaceId'] }), audit: memoryTable('id'),
  };
  const db = new Proxy(tables, { get: (_, name: string) => tables[name] ?? NOTHING }), allow = { publish: true };
  const tx = { db, sender: 'somebody', timestamp: { microsSinceUnixEpoch: 0n }, databaseIdentity: 'world' };
  const transaction = <T,>(run: (value: typeof tx) => T): T => {
    const saved = Object.entries(tables).map(([name, table]) => [name, table.save()] as const);
    open = true;
    try { return run(tx); } catch (error) { for (const [name, rows] of saved) tables[name]!.restore(rows); throw error; } finally { open = false; }
  };
  /** Whether a transaction was open each time a former map was put together. */
  let transactions = 0, open = false; const putTogether: boolean[] = [];
  const ctx = { withTx: <T,>(run: (value: typeof tx) => T): T => { if (++transactions === LAST) between({ tables, allow }); return transaction(run); } };
  /** A new instance of the module: every cache is empty. */
  const start = () => {
    const dispatcher = new ChunkAuthorityDispatcher({ worldSize: { width: SIZE, height: SIZE }, logger: { info: () => undefined, warn: () => undefined, time: () => undefined, timeEnd: () => undefined } });
    const dependencies: Record<string, unknown> = { ...sim, ...shadowRuntime, ...checkedChunks, ...history, ...publication, ...mapCheck, ...chunkRuntime, planLiveMapEntityStates, planLiveMapResourceMoves, publishedTerrainPictures, publicationBlobReader, WorkAhead, SenderError,
      chunkAuthorityDispatcher: dispatcher, LIVE_CONTENT_PACK_ID: 'live', LIVE_ISLAND_MAP_ID: 'live-island', TOPSIDE_SPACE_ID: 0, STREETLAMP_DEFINITION: 'none', accountOnly: (run: unknown) => run, mapPublicationInput: {}, mapRestoreInput: {}, t: { unit: () => null, u64: () => null, string: () => null },
      verifiedChunkHistoryDocument: (...all: Parameters<typeof history.verifiedChunkHistoryDocument>) => { putTogether.push(open); return history.verifiedChunkHistoryDocument(...all); },
      spacetimedb: { reducer: (_input: unknown, run: (value: typeof tx, input: unknown) => void) => (input: unknown) => transaction(value => run(value, input)), procedure: (_input: unknown, _answer: unknown, run: (value: typeof ctx, input: unknown) => unknown) => (input: unknown) => { transactions = 0; return run(ctx, input); } },
      requireLiveMapPublisher: () => { if (!allow.publish) throw new SenderError('studio_scope_required:map'); },
      contentRegistry: (value: typeof tx) => { const hash = (value.db['content_head'] as MemoryTable & { packId: MemoryTable['id'] }).packId.find('live')!['contentHash'] as string; return hash === CONTENT ? registry : { ...registry, contentHash: hash }; },
      contentDefinitionRows: () => [], activeTopsideLandmarks: () => undefined, runtimeTraversalPolicy: () => ({}), settleTownStreetlamps: () => undefined, cropCalendarTick: () => 0n, liveIslandCollisionRuntime: () => null,
      insertLegacyAdminAudit: (value: typeof tx, row: Row) => (value.db['audit'] as MemoryTable).insert(row), validatedLiveMapDocument: (_: unknown, id: string, json: string) => { const map = sim.parseMapDocumentV3(json); if (map.id !== id) throw new SenderError('live_map_id_mismatch'); return map; } };
    return { dispatcher, ...new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies)) as Record<typeof ACTIONS[number], (input: Row) => unknown> };
  };
  /** `checked: false`: handed in before there was a row for the check. */
  const stage = ({ contentHash, bytes }: ReturnType<typeof chunksOf>, checked = true) => {
    if (checkedChunks.hasChunk(db as never, contentHash)) return;
    if (checked) checkedChunks.keepChunk(db as never, checkedChunks.checkedChunk(decodeWorldChunk(bytes), bytes.length), bytes as never); else tables['world_chunk_blob']!.insert({ contentHash, bytes });
  };
  const input = (map: sim.MapDocumentV3, chunks: ReturnType<typeof chunksOf>, revision: number, id: string): Row => ({ mapId: 'live-island', expectedRevision: revision, documentJson: JSON.stringify(map), clientMutationId: id, manifestJson: chunks.manifestJson, contentHash: CONTENT, expectedChunkRevision: revision });
  tables['content_head']!.insert({ packId: 'live', revision: 1n, contentHash: CONTENT });
  const first = chunksOf(ground, 1); stage(first); start().publishLiveMapWithChunks(input(ground, first, 0, 'first'));
  const rows = () => Object.fromEntries(Object.entries(tables).map(([name, table]) => [name, table.all()]));
  return { tables, allow, start, stage, input, rows, putTogether, shadow: () => tables['world_chunk_shadow']!.all()[0]! };
}
const refusal = (run: () => unknown): string => { try { run(); } catch (error) { expect(error).toBeInstanceOf(SenderError); return (error as Error).message; } throw new Error('expected a refusal'); };
const edited = () => chunksOf(EDIT, 2, [WALL]);

describe('a publication in steps (BUG-228)', () => {
  it('writes the very same rows as the one transaction does, also in an instance that knows nothing', () => {
    const results = (['publishLiveMapWithChunks', 'publishLiveMapInSteps'] as const).map(action => {
      const here = world(), chunks = edited(); here.stage(chunks);
      here.start()[action](here.input(EDIT, chunks, 1, 'edit'));
      expect(here.shadow()).toMatchObject({ revision: 2, manifestJson: chunks.manifestJson });
      return here.rows();
    });
    expect(results[1]).toEqual(results[0]);
  });

  it('brings a former map back with the same rows as the one transaction does', () => {
    const results = (['bringBackLiveMap', 'bringBackLiveMapInSteps'] as const).map(action => {
      const here = world(), chunks = edited(), module = here.start(); here.stage(chunks);
      module.publishLiveMapInSteps(here.input(EDIT, chunks, 1, 'edit'));
      module[action]({ revisionId: here.tables['live_map_revision']!.all()[0]!['id'], expectedRevision: 2, clientMutationId: 'back' });
      expect(JSON.parse(here.shadow()['manifestJson'] as string)).toMatchObject({ sourceRevision: 3, chunks: JSON.parse(chunksOf(ground, 1).manifestJson).chunks });
      return here.rows();
    });
    expect(results[1]).toEqual(results[0]);
  });

  const here = (between: Parameters<typeof world>[0]) => { const made = world(between), chunks = edited(); made.stage(chunks); return { ...made, chunks, module: made.start() }; };
  /** Between the two transactions somebody else does something. The rows are then as that somebody left them. */
  const refused = (change: NonNullable<Parameters<typeof world>[0]>, alter: Row = {}): string => {
    let left: unknown; const place = here(value => { change(value); left = place.rows(); });
    const release = vi.spyOn(place.module.dispatcher, 'release'), word = refusal(() => place.module.publishLiveMapInSteps({ ...place.input(EDIT, place.chunks, 1, 'edit'), ...alter }));
    if (left !== undefined) expect(place.rows()).toEqual(left);
    expect(release).toHaveBeenCalled();
    return word;
  };
  const change = (table: string, key: unknown, next: Row) => ({ tables }: { tables: Record<string, MemoryTable> }) => { const { id } = tables[table]!; id.update({ ...id.find(key), ...next }); };

  it('refuses when the map, its chunks or the content changed after it was worked out', () => {
    expect(refused(change('live_map_document', 'live-island', { revision: 2 }))).toBe('live_map_revision_conflict');
    expect(refused(change('live_map_document', 'live-island', { contentHash: 'other' }))).toBe('live_map_revision_conflict');
    expect(refused(change('world_chunk_shadow', 'live-island', { revision: 2 }))).toBe('chunk_shadow_revision_conflict');
    expect(refused(change('world_chunk_shadow', 'live-island', { manifestJson: '{}' }))).toBe('chunk_shadow_revision_conflict');
    expect(refused(change('content_head', 'live', { contentHash: 'content-2' }))).toBe('chunk_shadow_source_conflict');
  });

  it('refuses a chunk that is gone, or is another one, when it comes to the writing', () => {
    const { contentHash } = edited();
    expect(refused(({ tables }) => { checkedChunks.dropChunk({ world_chunk_blob: tables['world_chunk_blob'], world_chunk_checked: tables['world_chunk_checked'] } as never, contentHash); })).toBe('chunk_shadow_blob_missing');
    // The hash is made of the bytes, so other bytes are another chunk. A row that says otherwise is broken, and is refused with and without its check.
    for (const checked of [true, false]) for (const action of ['publishLiveMapInSteps', 'publishLiveMapWithChunks'] as const) {
      const place = world(), chunks = edited(), bytes = Uint8Array.from(chunks.bytes); bytes[bytes.length - 1]! ^= 1; place.stage(chunks, checked);
      place.tables['world_chunk_blob']!.id.update({ contentHash, bytes });
      expect(() => place.start()[action](place.input(EDIT, chunks, 1, 'edit'))).toThrow();
      expect(place.shadow()).toMatchObject({ revision: 1 });
    }
  });

  it('refuses a chunk whose check says another place, space, length or art than the manifest', () => {
    const { contentHash } = edited();
    for (const [other, word] of [[{ cx: 1 }, 'chunk_revision_mismatch'], [{ spaceId: 7n }, 'chunk_revision_mismatch'], [{ assetRevision: 'other' }, 'chunk_revision_mismatch'], [{ byteLength: 1 }, 'chunk_size_or_head_mismatch'], [{ picturesJson: 'null' }, 'terrain_picture_record'],
      [{ picturesJson: JSON.stringify([{ hash: 'f'.repeat(64), byteLength: 5 }]) }, 'terrain_picture_missing']] as const) expect(refused(change('world_chunk_checked', contentHash, other))).toBe(word);
  });

  it('checks chunks from before there was a row for it, once, and writes the same rows', () => {
    const results = (['publishLiveMapWithChunks', 'publishLiveMapInSteps'] as const).map(action => {
      const place = world(), chunks = edited(); place.stage(chunks, false); place.tables['world_chunk_checked']!.id.delete(chunks.contentHash);
      place.start()[action](place.input(EDIT, chunks, 1, 'edit'));
      expect(place.tables['world_chunk_checked']!.all()).toContainEqual(checkedChunks.checkedChunk(decodeWorldChunk(chunks.bytes), chunks.bytes.length));
      return place.rows();
    });
    expect(results[1]).toEqual(results[0]);
  });

  it('reads no bytes of a chunk while it writes, however many the map has', () => {
    const place = here(({ tables }) => { const blobs = tables['world_chunk_blob'] as MemoryTable & { contentHash: MemoryTable['id'] }; find = vi.spyOn(blobs.contentHash, 'find'); });
    let find: { mock: { calls: unknown[] } } | undefined;
    place.module.publishLiveMapInSteps(place.input(EDIT, place.chunks, 1, 'edit'));
    expect(place.shadow()).toMatchObject({ revision: 2 }); expect(find!.mock.calls).toEqual([]);
  });

  it('refuses when the right to publish was taken away in between', () => {
    expect(refused(({ allow }) => { allow.publish = false; })).toBe('studio_scope_required:map');
  });

  it('sees a chest that somebody put there in between, where the new map has a wall', () => {
    expect(sim.readMapChangeRefusal(refused(({ tables }) => { tables['world_chest']!.insert(CHEST); }))).toMatchObject({ total: 1, rows: [{ tileX: 20, tileY: 20, fate: 'blocked' }] });
  });

  it('refuses a wrong publication before the second transaction', () => {
    const second = vi.fn(), other = chunksOf({ ...EDIT, title: 'Another' }, 2, [WALL]), art = chunksOf(EDIT, 2, [WALL], 'other-art');
    expect(refused(second, { manifestJson: other.manifestJson })).toBe('chunk_shadow_source_conflict');
    expect(refused(second, { contentHash: 'content-0' })).toBe('chunk_shadow_source_conflict');
    expect(refused(second, { manifestJson: art.manifestJson })).toBe('chunk_shadow_blob_missing');
    expect(second).not.toHaveBeenCalled();
    // What only the rows can say is said by the publication itself.
    expect(refused(second, { expectedRevision: 0 })).toBe('live_map_revision_conflict');
    expect(refused(second, { mapId: 'cellar' })).toMatch(/chunk_shadow_space_not_supported|live_map_id_mismatch/u);
  });

  it('leaves nothing of a refused publication that a later one trusts', () => {
    const place = here(({ tables }) => { if (tables['world_chest']!.all().length === 0 && first) tables['world_chest']!.insert(CHEST); });
    let first = true; const input = place.input(EDIT, place.chunks, 1, 'edit');
    expect(sim.readMapChangeRefusal(refusal(() => place.module.publishLiveMapInSteps(input)))).not.toBeNull(); first = false;
    // The same numbers, another island: what was assembled for the refused one would fit its revision and its content.
    const free: sim.MapDocumentV3 = { ...ground, cells: { ...ground.cells, '30,30': { collision: 'force_block' } } }, chunks = chunksOf(free, 2, [[30, 30]]); place.stage(chunks);
    place.module.publishLiveMapInSteps(place.input(free, chunks, 1, 'free'));
    const cold = world(); cold.stage(place.chunks); cold.stage(chunks); cold.tables['world_chest']!.insert(CHEST); cold.start().publishLiveMapWithChunks(cold.input(free, chunks, 1, 'free'));
    expect(place.rows()).toEqual(cold.rows());
  });

  it('shows a former map without holding up the clock, writes nothing, and only to whoever may publish', () => {
    const place = here(() => undefined), revisionId = place.tables['live_map_revision']!.all()[0]!['id'];
    place.module.publishLiveMapInSteps(place.input(EDIT, place.chunks, 1, 'edit')); place.tables['world_chunk_checked']!.id.delete(chunksOf(ground, 1).contentHash);
    const before = place.rows(); place.putTogether.length = 0;
    expect(sim.parseMapDocumentV3(place.start().previousLiveMapDocument({ revisionId }) as string)).toEqual(chunksOf(ground, 1).head.document);
    expect(place.putTogether).toEqual([false]); expect(place.rows()).toEqual(before);
    expect(refusal(() => place.module.previousLiveMapDocument({ revisionId: 99n }))).toBe('live_map_revision_not_found');
    place.allow.publish = false; expect(refusal(() => place.module.previousLiveMapDocument({ revisionId }))).toBe('studio_scope_required:map');
  });

  it('knows a publication that is handed in twice', () => {
    const place = here(() => undefined), input = place.input(EDIT, place.chunks, 1, 'edit');
    place.module.publishLiveMapInSteps(input); const once = place.rows();
    place.module.publishLiveMapInSteps(input); expect(place.rows()).toEqual(once);
    place.module.publishLiveMapWithChunks(input); expect(place.rows()).toEqual(once);
  });

  it('works out nothing slow inside the second transaction', () => {
    const slow: string[] = []; let inside = false;
    const once = vi.spyOn(WorkAhead.prototype, 'once').mockImplementation(function (this: WorkAhead & { known?: Map<string, { input: readonly unknown[]; answer: unknown }> }, name, input, work) {
      const all = this.known ??= new Map(), known = all.get(name);
      if (known !== undefined && known.input.length === input.length && known.input.every((value, index) => value === input[index])) return known.answer as never;
      if (inside) slow.push(name); const answer = work(); all.set(name, { input, answer }); return answer;
    });
    try {
      const place = here(() => { inside = true; });
      inside = false; place.module.publishLiveMapInSteps(place.input(EDIT, place.chunks, 1, 'edit')); expect(slow).toEqual([]); inside = false;
      place.module.bringBackLiveMapInSteps({ revisionId: place.tables['live_map_revision']!.all()[0]!['id'], expectedRevision: 2, clientMutationId: 'back' }); expect(slow).toEqual([]);
    } finally { once.mockRestore(); }
  });
});

it('only one place writes chunks and their checks, always both', () => {
  expect(file.match(/world_chunk_blob\.(?:insert|contentHash\.(?:delete|update))/gu)).toBeNull();
  expect(file.match(/world_chunk_checked\.(?:insert|contentHash\.(?:delete|update))/gu)).toEqual(['world_chunk_checked.insert']);
});

it('a runtime assembled for one manifest never serves another with the same numbers', () => {
  const dispatcher = new ChunkAuthorityDispatcher({ worldSize: { width: SIZE, height: SIZE }, logger: { info: () => undefined, warn: () => undefined, time: () => undefined, timeEnd: () => undefined } });
  const islands = [chunksOf(ground, 1), chunksOf(ground, 1, [WALL])];
  const [open, walled] = islands.map(({ manifestJson, head }) => dispatcher.select({ shadow: () => ({ revision: 2, mapId: 'live-island', contentHash: CONTENT, manifestJson }), liveMap: () => ({ revision: 1, contentHash: head.contentHash }),
    registryContentHash: () => CONTENT, traversalPolicyActive: () => true, readBlob: hash => islands.find(({ contentHash }) => contentHash === hash)?.bytes }));
  expect([open, walled].map(runtime => runtime!.ground.blocked[WALL[1] * SIZE + WALL[0]])).toEqual([0, 1]);
});
