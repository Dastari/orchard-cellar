import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbConnection } from '@orchard/world-bindings';
import { DEVELOPER_MAP_PUBLISHING } from '../packages/sim/src/developer-mode.js';
import { enterTrial } from '../packages/client/src/developer-mode.js';
import { liveMap } from '../packages/studio/src/embedded/map-live.js';
import { gameMapAdapter, mapDrafts } from '../packages/studio/src/embedded/map.js';
import type { LiveMapPublicationInput, LiveMapPublicationPort } from '../packages/studio/src/world-chunks/publication.js';
import { chunkHistoryFixture } from '../packages/world/src/live-map-chunk-history.fixture.js';

afterEach(() => { vi.unstubAllGlobals(); });

describe('the embedded map', () => {
  it('requires map admission before importing the frame, independently of the greeting grant', async () => {
    const load = vi.fn(), callReducer = vi.fn().mockRejectedValueOnce(new Error('map_denied'));
    await expect(enterTrial({ callReducer }, () => true, load, true)).rejects.toThrow('map_denied');
    expect(callReducer).toHaveBeenCalledWith('begin_developer_map', new Uint8Array());
    expect(load).not.toHaveBeenCalled();
  });

  it('passes map writes on, and with publishing off holds uploads and restores without blocking inspection or content changes', async () => {
    const write = vi.fn(), read = vi.fn(), publishContentChangeSet = vi.fn();
    const live = {
      publishMap: write, bringBackMap: write, nameMap: write, previousMaps: read, publishContentChangeSet,
    } as unknown as Parameters<typeof gameMapAdapter>[0];
    expect(gameMapAdapter(live)).toBe(live);
    const adapter = gameMapAdapter(live, false);
    await expect(adapter.publishMap!({} as never, '', 1)).rejects.toThrow('paused');
    await expect(adapter.bringBackMap!('1', 2)).rejects.toThrow('paused');
    await expect(adapter.nameMap!(2, 'Test')).rejects.toThrow('paused');
    expect(write).not.toHaveBeenCalled();
    expect(adapter.previousMaps).toBe(read);
    expect(adapter.publishContentChangeSet).toBe(publishContentChangeSet);
  });

  it('keeps a draft across visits only for the same account', () => {
    const connection = {} as DbConnection;
    mapDrafts(connection).setItem('draft', 'garden');
    expect(mapDrafts(connection).getItem('draft')).toBe('garden');
    expect(mapDrafts({} as DbConnection).getItem('draft')).toBeNull();
    mapDrafts(connection).removeItem('draft');
    expect(mapDrafts(connection).getItem('draft')).toBeNull();
    // The line broke and came back: the same account goes on, another one finds nothing.
    const by = (hex: string) => ({ identity: { toHexString: () => hex } }) as unknown as DbConnection;
    mapDrafts(by('a')).setItem('draft', 'orchard');
    expect(mapDrafts(by('a')).getItem('draft')).toBe('orchard');
    expect(mapDrafts(by('b')).getItem('draft')).toBeNull();
  });

  it('borrows the running subscription, verifies the head, and follows a restore without re-reading unchanged chunks', async () => {
    const first = chunkHistoryFixture(7), second = chunkHistoryFixture(8);
    let shadow = { revision: 2, manifestJson: first.manifestJson };
    const empty = { iter: () => [] }, read = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', read);
    const bringBackLiveMapInSteps = vi.fn(async () => { shadow = { revision: 3, manifestJson: second.manifestJson }; });
    const subscribe = vi.fn(), disconnect = vi.fn();
    const connection = {
      identity: { toHexString: () => 'trial' }, subscriptionBuilder: subscribe, disconnect,
      db: {
        worldChunkShadow: { spaceId: { find: () => ({ ...shadow }) } }, contentHead: { packId: { find: () => ({ contentHash: 'catalogue', revision: 1n }) } },
        playerPublic: empty, playerAppearance: empty, worldWildlifeProfile: empty, worldPlaceable: empty,
        worldCombatTarget: empty, worldResource: empty, worldSurface: empty, worldNpc: empty, playerPosition: empty, homestead: empty,
      },
      procedures: { readWorldChunkBlob: async ({ contentHash }: { contentHash: string }) => first.readBlob(contentHash), bringBackLiveMapInSteps },
      reducers: {},
    } as unknown as DbConnection;
    const { adapter, sync } = liveMap({ connection, role: 'admin', hash: 'catalogue', current: () => true }, () => {});
    adapter.connect();
    await vi.waitFor(() => expect(adapter.view().mapDocument?.contentHash).toBe(first.head.contentHash));
    await adapter.bringBackMap!('5', 7);
    sync(); sync();
    await vi.waitFor(() => expect(adapter.view().mapDocument?.contentHash).toBe(second.head.contentHash));
    expect(bringBackLiveMapInSteps).toHaveBeenCalledWith(expect.objectContaining({ revisionId: 5n, expectedRevision: 7 }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]).toEqual([expect.stringMatching(/^\/world\/0\//u), expect.anything()]);
    adapter.disconnect();
    expect(subscribe).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    await expect(adapter.bringBackMap!('6', 8)).rejects.toThrow('not_connected');
  });

  it('publishes from the game with repaint, and keeps the one switch in all three gates', async () => {
    expect(DEVELOPER_MAP_PUBLISHING).toBe(true);
    for (const rel of [
      '../packages/studio/src/tools/paint/top-band.ts',
      '../packages/studio/src/embedded/map.ts',
      '../packages/world/src/index.ts',
    ]) {
      expect(readFileSync(new URL(rel, import.meta.url), 'utf8')).toContain('DEVELOPER_MAP_PUBLISHING');
    }
    expect(readFileSync(new URL('./developer-mode-entry.ts', import.meta.url), 'utf8')).not.toContain('openMap(host, true)');

    const first = chunkHistoryFixture(7);
    let shadow = { revision: 2, manifestJson: first.manifestJson };
    let rightsValid = true;
    const empty = { iter: () => [] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    const calls: string[] = [];
    const seenInputs: LiveMapPublicationInput[] = [];
    const reducers = {
      stageTerrainPictures: vi.fn(async () => { calls.push('pictures'); }),
      stageWorldChunkBlob: vi.fn(async () => { calls.push('blob'); }),
    };
    const publishLiveMapInSteps = vi.fn(async () => { calls.push('commit'); });
    const connection = {
      identity: { toHexString: () => 'trial' }, subscriptionBuilder: vi.fn(), disconnect: vi.fn(),
      db: {
        worldChunkShadow: { spaceId: { find: () => ({ ...shadow }) } },
        contentHead: { packId: { find: () => ({ contentHash: 'catalogue', revision: 1n }) } },
        runtimeContentDefinitions: empty,
        playerPublic: empty, playerAppearance: empty, worldWildlifeProfile: empty, worldPlaceable: empty,
        worldCombatTarget: empty, worldResource: empty, worldSurface: empty, worldNpc: empty, playerPosition: empty, homestead: empty,
      },
      procedures: { readWorldChunkBlob: async ({ contentHash }: { contentHash: string }) => first.readBlob(contentHash), publishLiveMapInSteps },
      reducers,
    } as unknown as DbConnection;
    const mockPort = (): LiveMapPublicationPort => ({
      publishedChunks: async () => { throw new Error('unused'); },
      atlasIndex: async () => '{"assetPacks":{}}',
      assetRevisionOf: () => JSON.parse(first.manifestJson).assetRevision as string,
      materialize: async input => {
        seenInputs.push(input);
        return {
          row: { mapId: 'live-island', revision: 8, documentJson: '{}', contentHash: 'next' },
          manifestJson: '{"chunks":[]}\n',
          registryContentHash: 'catalogue',
          blobs: [{ contentHash: 'new-blob', bytes: new Uint8Array([9]) }],
          images: [new Uint8Array([1, 2, 3])],
        };
      },
      stageBlob: async () => { throw new Error('unused'); },
      commit: async () => { throw new Error('unused'); },
    });
    const author = {
      scopes: ['map'], valid: () => rightsValid, failed: () => false, refresh: () => false,
      view: () => ({}), sent: () => 'catalogue', contentDrafts: { load: () => null, save: () => {}, remove: () => {} }, close: () => {},
    } as unknown as Parameters<typeof liveMap>[2];
    const { adapter } = liveMap({ connection, role: 'admin', hash: 'catalogue', current: () => true }, () => {}, author, { port: mockPort });
    adapter.connect();
    await vi.waitFor(() => expect(adapter.view().mapDocument?.contentHash).toBe(first.head.contentHash));

    await adapter.publishMap!({ id: 'live-island' } as never, '{"delta":1}', 7);
    expect(seenInputs[0]?.repaint).toBe(true);
    expect(calls).toEqual(['pictures', 'blob', 'commit']);

    // Release script or second publisher advances worldChunkShadow mid-upload: F4 stops before commit.
    calls.length = 0;
    reducers.stageTerrainPictures.mockImplementationOnce(async () => {
      calls.push('pictures');
      shadow = { ...shadow, revision: 3 };
    });
    await expect(adapter.publishMap!({ id: 'live-island' } as never, '{"delta":2}', 7)).rejects.toThrow('revision_conflict');
    expect(calls).toEqual(['pictures']);
    expect(publishLiveMapInSteps).toHaveBeenCalledTimes(1);

    // Permission revoked mid-upload: F4 stops before staging blobs or committing.
    shadow = { ...shadow, revision: 2 };
    calls.length = 0;
    reducers.stageTerrainPictures.mockImplementationOnce(async () => {
      calls.push('pictures');
      rightsValid = false;
    });
    await expect(adapter.publishMap!({ id: 'live-island' } as never, '{"delta":3}', 7)).rejects.toThrow('access_changed');
    expect(calls).toEqual(['pictures']);
    expect(publishLiveMapInSteps).toHaveBeenCalledTimes(1);

    // Release publisher (`scripts/willowharbour-village/publish.ts`) checks manifestRoom and stops on a mid-run F4 publish.
    const releasePublish = readFileSync(new URL('./willowharbour-village/publish.ts', import.meta.url), 'utf8');
    expect(releasePublish).toContain('say(manifestRoom(manifestJson))');
    expect(releasePublish).toContain('if (mapRow.revision !== seen.revision) throw new Error(`somebody else published map revision ${mapRow.revision} in between; nothing of this one is in it`);');
  });
});
