import { readFileSync } from 'node:fs';
vi.mock('spacetimedb/server', () => ({ SenderError: class SenderError extends Error {} }));
import { SenderError } from 'spacetimedb/server';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { decodeWorldChunk } from '@orchard/sim/world-chunk';
import * as checkedChunks from './content/checked-chunks.js';
import * as shadowRuntime from './content/chunk-shadow-runtime.js';
import * as lands from './content/lands.js';
import { LAND, land, quiet } from './content/lands.fixture.js';
import { memoryTable, type MemoryTable, type Row } from './memory-table.fixture.js';
import { publishedTerrainPictures } from './terrain-pictures.js';
import { WorkAhead } from './work-ahead.js';

/** Publishing a land (BUG-228): the real functions of index.ts, over tables that roll back like the real ones. */
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const FUNCTIONS = ['inSteps', 'contentRows', 'contentAhead', 'rowsOfPublication', 'chunksInPortions', 'namedChunkBlobs', 'historyBlobReader', 'requireSamePublicationBase', 'chunkAuthoritySource', 'landRuntime',
  'withShadowPublicationRefusals', 'replaceChunkHeads', 'requireLandPublisher', 'requirePublishableLand', 'landBeforePublication', 'workOnLand', 'requireServableLand', 'commitLandChunks'];
const CONSTANTS = ['CHUNKS_IN_A_PORTION', 'checkedChunksOf', 'publishLandChunks'];
const variables = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []);
const text = [...FUNCTIONS.map(name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)),
  ...CONSTANTS.map(name => `const ${variables.find(node => node.name.getText(source) === name)!.getText(source)};`)].join('\n');
const javascript = ts.transpileModule(`${text}\nreturn publishLandChunks;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

const tree = (index: number, tileX: number, kind = 'oak') => ({ id: lands.landResourceId(7, index), kind, tileX, tileY: 3 });
const PLANTED = { id: 1n << 49n, kind: 'oak', tileX: 9, tileY: 9, spaceId: 7, health: 1 };
const FIRST = land(7, 2, undefined, [tree(0, 1), tree(1, 2)]), SECOND = land(7, 3, undefined, [tree(1, 5), tree(2, 6)]);

/** The right to publish, the content, the rows, one portion of chunks, the writing. */
const LAST = 5;
function world(between: (world: { tables: Record<string, MemoryTable>; allow: { publish: boolean } }) => void = () => undefined) {
  const tables: Record<string, MemoryTable> = {
    live_map_document: memoryTable('mapId'), world_chunk_shadow: memoryTable('mapId', {}, ['spaceId']), world_chunk_blob: memoryTable('contentHash'), world_chunk_checked: memoryTable('contentHash'), world_chunk_blob_stage: memoryTable('contentHash'),
    world_chunk_head: memoryTable('id', { by_space: row => row['spaceId'] }), live_map_revision: memoryTable('id'), live_map_chunk_revision: memoryTable('id'), terrain_picture: memoryTable('contentHash'), content_head: memoryTable('packId'),
    world_resource: memoryTable('id', { by_chunk: row => row['spaceId'] }), world_resource_mining_claim: memoryTable('resourceId'),
  };
  const allow = { publish: true }, tx = { db: { ...tables, membership: { identity: { find: () => null } } }, senderAuth: { jwt: null }, sender: 'somebody' };
  /** What the clock of the world has to wait for: the chunks read and the content looked at for the first time, by transaction. */
  const waits: string[][] = [], known = new Map<unknown, object>(); let open = false;
  const blobs = tables['world_chunk_blob'] as MemoryTable & { contentHash: MemoryTable['id'] }, find = blobs.contentHash.find;
  blobs.contentHash.find = (hash) => { if (open) waits.at(-1)!.push('chunk'); return find(hash); };
  const ctx = { withTx: <T,>(run: (value: typeof tx) => T): T => {
    if (waits.length === LAST - 1) between({ tables, allow });
    const saved = Object.entries(tables).map(([name, table]) => [name, table.save()] as const);
    waits.push([]); open = true;
    try { return run(tx); } catch (error) { for (const [name, rows] of saved) tables[name]!.restore(rows); throw error; } finally { open = false; }
  } };
  const walked = vi.fn(), harm = vi.fn();
  const landRuntimes = new lands.LandRuntimes({ logger: quiet });
  const dependencies: Record<string, unknown> = { ...shadowRuntime, ...checkedChunks, ...lands, landRuntimes, publishedTerrainPictures, WorkAhead, SenderError, CHUNK_MANIFEST_MAX_LENGTH: 10_000_000, LIVE_CONTENT_PACK_ID: 'live', LIVE_ISLAND_MAP_ID: 'live-island', TOPSIDE_SPACE_ID: 0,
    chunkAuthorityDispatcher: { release: () => { throw new Error('the island is not touched'); } }, chunkAuthorityMode: () => 'on', runtimeTraversalPolicy: () => null, contentDefinitionRows: () => [], accountOf: (who: unknown) => who, requireCurrentEditor: () => undefined, requireLiveMapPublisher: () => undefined,
    requireWorldOwner: () => { if (!allow.publish) throw new SenderError('owner_required'); },
    contentRegistry: (from: typeof tx) => { const { contentHash } = (from.db as unknown as { content_head: { packId: { find(id: string): Row } } }).content_head.packId.find('live');
      if (!known.has(contentHash)) { if (open) waits.at(-1)!.push('content');
        known.set(contentHash, { contentHash, spaces: new Map([['space:far', { ...LAND, generator: 'land' }], ['space:hall', { spaceId: 9, sizeTiles: 64, generator: 'room_plan' }]]) }); }
      return known.get(contentHash); },
    // Whom a new ground harms has tests of its own (map-change-check.test.ts).
    walkChangedGround: walked, requireNobodyHarmed: (old: unknown, next: unknown) => { harm(old, next); },
    generatedWorldResourceRow: ({ id, kind, tileX, tileY }: Row) => ({ id: BigInt(id as number), kind, tileX, tileY, chunkX: 0, chunkY: 0, health: 5 }),
    spacetimedb: { procedure: (_input: unknown, _answer: unknown, run: (value: typeof ctx, input: unknown) => unknown) => (input: unknown) => run(ctx, input) }, t: { unit: () => null, u32: () => null, string: () => null } };
  const publish = new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies)) as (input: Row) => unknown;
  const stage = (made: ReturnType<typeof land>) => { for (const [contentHash, bytes] of made.blobs) if (!checkedChunks.hasChunk(tx.db as never, contentHash)) {
    checkedChunks.keepChunk(tx.db as never, checkedChunks.checkedChunk(decodeWorldChunk(bytes), bytes.length), bytes as never); tables['world_chunk_blob_stage']!.insert({ contentHash }); } };
  const input = (made: ReturnType<typeof land>, expectedRevision: number): Row => ({ manifestJson: JSON.stringify(made.manifest), contentHash: 'content', expectedRevision });
  tables['content_head']!.insert({ packId: 'live', contentHash: 'content' });
  // The island has its own ground; a publication of a land leaves it alone.
  tables['world_chunk_shadow']!.insert({ mapId: 'live-island', spaceId: 0n, revision: 4 }); tables['world_chunk_head']!.insert({ id: '0:0:0', spaceId: 0n });
  const rows = () => Object.fromEntries(Object.entries(tables).map(([name, table]) => [name, table.all()]));
  const trees = () => tables['world_resource']!.all().map(({ id, tileX, health }) => [Number(id) - lands.landResourceId(7, 0), tileX, health]).filter(([id]) => Number(id) < 9);
  /** The ground that is served for the rows as they are. */
  const served = () => { const shadow = tables['world_chunk_shadow']!.all().find(row => row['spaceId'] === 7n)!;
    return landRuntimes.select(LAND, tables['world_chunk_head']!.id.find('7:0:0') as never, { shadow: () => shadow as never, registryContentHash: () => 'content', traversalPolicyActive: () => false, readBlob: hash => find(hash)?.['bytes'] as Uint8Array | undefined })?.ground; }, height = () => served()?.elevations?.[70];
  return { walked, harm, tables, publish: (input: Row) => { waits.length = 0; return publish(input); }, stage, input, rows, trees, waits, served, height, forbid: () => { allow.publish = false; } };
}
const refusal = (run: () => unknown): string => { try { run(); } catch (error) { expect(error).toBeInstanceOf(SenderError); return (error as Error).message; } throw new Error('expected a refusal'); };

it('publishes a land without a chunk or the content being read while the clock waits for the writing', () => {
  const here = world(), island = [here.tables['world_chunk_shadow']!.all()[0], here.tables['world_chunk_head']!.all()[0]]; here.stage(FIRST);
  here.publish(here.input(FIRST, 0));
  expect(here.waits).toEqual([[], [], [], ['chunk'], []]);
  expect(here.tables['world_chunk_shadow']!.all()).toEqual([island[0], { spaceId: 7n, revision: 1, mapId: 'land-7', contentHash: 'content', manifestJson: JSON.stringify(FIRST.manifest) }]);
  expect(here.tables['world_chunk_head']!.all()).toEqual([island[1], expect.objectContaining({ id: '7:0:0', spaceId: 7n, revision: 1, contentHash: FIRST.manifest.chunks[0]!.contentHash })]);
  expect(here.tables['world_chunk_blob_stage']!.all()).toEqual([]);
  expect(here.trees()).toEqual([[0, 1, 5], [1, 2, 5]]); expect(here.height()).toBe(2);
});

it('takes a new ground for the old one: what is still there keeps its state, what is gone goes, a planted tree stays', () => {
  const here = world(); here.stage(FIRST); here.publish(here.input(FIRST, 0));
  const { id } = here.tables['world_resource']!, kept = BigInt(tree(1, 0).id), gone = BigInt(tree(0, 0).id);
  id.update({ ...id.find(kept), health: 2 }); here.tables['world_resource']!.insert(PLANTED); for (const resourceId of [kept, gone]) here.tables['world_resource_mining_claim']!.insert({ resourceId });
  here.stage(SECOND); here.publish(here.input(SECOND, 1));
  expect(here.waits.at(-1)).toEqual([]);
  expect(here.trees()).toEqual([[1, 5, 2], [2, 6, 5]]); expect(id.find(PLANTED.id)).toEqual(PLANTED); expect(here.height()).toBe(3);
  expect(here.tables['world_resource_mining_claim']!.all()).toEqual([{ resourceId: kept }]);
});

it('asks whom a new ground harms before anything of it is kept, and never for the first ground of a land', () => {
  const here = world(); here.stage(FIRST); here.publish(here.input(FIRST, 0)); expect(here.harm).not.toHaveBeenCalled(); expect(here.walked).not.toHaveBeenCalled();
  here.stage(SECOND); const before = here.rows();
  here.harm.mockImplementationOnce(() => { throw new SenderError('map_change_harms'); });
  expect(refusal(() => here.publish(here.input(SECOND, 1)))).toBe('map_change_harms'); expect(here.rows()).toEqual(before);
  here.publish(here.input(SECOND, 1)); expect(here.waits.at(-1)).toEqual([]);
  const [old, next] = here.harm.mock.calls.at(-1)! as unknown as { ground: { elevations: ArrayLike<number> } }[];
  expect([old!.ground.elevations[70], next!.ground.elevations[70]]).toEqual([2, 3]);
});

it('refuses when something changed after the land was worked out, and leaves nothing of it behind', () => {
  const change = (table: string, key: unknown, next: Row) => ({ tables }: { tables: Record<string, MemoryTable> }) => { const { id } = tables[table]!; id.update({ ...id.find(key), ...next }); };
  // Another land with the same first chunk, by which a land is known: only the manifest says how low it goes.
  const deep = JSON.parse(JSON.stringify(FIRST.manifest)) as { metadata: { authority: { collisions: { ground: { terrainMinimumElevation: number } } } } } & typeof FIRST.manifest; deep.metadata.authority.collisions.ground.terrainMinimumElevation = -3;
  const other = { ...FIRST, manifest: deep };
  for (const [happens, word] of [
    [change('content_head', 'live', { contentHash: 'content-2' }), 'chunk_shadow_source_conflict'],
    [({ tables }) => { tables['world_chunk_shadow']!.insert({ mapId: 'land-7', spaceId: 7n, revision: 1, contentHash: 'content', manifestJson: '{}' }); }, 'chunk_shadow_revision_conflict'],
    [({ allow }) => { allow.publish = false; }, 'owner_required'],
    [({ tables }) => { checkedChunks.dropChunk(tables as never, FIRST.manifest.chunks[0]!.contentHash); }, 'chunk_shadow_blob_missing'],
    [change('world_chunk_checked', FIRST.manifest.chunks[0]!.contentHash, { spaceId: 0n }), 'chunk_revision_mismatch'],
  ] as readonly (readonly [NonNullable<Parameters<typeof world>[0]>, string])[]) {
    let left: unknown, allowed: { publish: boolean } | undefined; const here = world((value) => { if (left !== undefined) return; happens(value); left = here.rows(); allowed = value.allow; });
    here.stage(FIRST); expect(refusal(() => here.publish(here.input(FIRST, 0)))).toBe(word); expect(here.rows()).toEqual(left);
    // The same numbers and another ground: what was put together for the refused one would fit them.
    allowed!.publish = true; here.tables['content_head']!.id.update({ packId: 'live', contentHash: 'content' }); here.tables['world_chunk_shadow']!.id.delete('land-7');
    checkedChunks.dropChunk(here.tables as never, FIRST.manifest.chunks[0]!.contentHash); here.tables['world_chunk_blob_stage']!.id.delete(FIRST.manifest.chunks[0]!.contentHash);
    here.stage(other); here.publish(here.input(other, 0)); expect(here.served()?.terrainMinimumElevation).toBe(-3);
  }
});

it('takes chunks only for a land, only whole, only once, and only from whoever may', () => {
  const here = world(); here.stage(FIRST); const before = here.rows(), input = here.input(FIRST, 0);
  for (const spaceId of [0, 9, 11, null]) expect(refusal(() => here.publish({ ...input, manifestJson: JSON.stringify({ ...FIRST.manifest, spaceId }) }))).toBe('chunk_shadow_space_not_supported');
  expect(refusal(() => here.publish({ ...input, contentHash: 'content-0' }))).toBe('chunk_shadow_source_conflict');
  expect(refusal(() => here.publish(here.input(SECOND, 0)))).toBe('chunk_shadow_blob_missing');
  expect(here.rows()).toEqual(before);
  here.publish(input); expect(refusal(() => here.publish(input))).toBe('chunk_shadow_revision_conflict');
  const stranger = world(); stranger.stage(FIRST); stranger.forbid(); expect(refusal(() => stranger.publish(input))).toBe('owner_required'); expect(stranger.waits).toHaveLength(1);
});

it('checks a chunk from before there was a row for it once, outside the writing', () => {
  const here = world(), { contentHash } = FIRST.manifest.chunks[0]!; here.stage(FIRST); here.tables['world_chunk_checked']!.id.delete(contentHash);
  // One transaction more writes the check down.
  here.publish(here.input(FIRST, 0)); expect(here.waits.at(-1)).toEqual([]); expect(here.tables['world_chunk_checked']!.all()).toHaveLength(1); expect(here.height()).toBe(2);
});
