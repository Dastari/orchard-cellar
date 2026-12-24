import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbConnection } from '@orchard/world-bindings';
import { enterTrial } from '../packages/client/src/developer-mode.js';
import { liveMap } from '../packages/studio/src/embedded/map-live.js';
import { gameMapAdapter, mapDrafts } from '../packages/studio/src/embedded/map.js';
import { chunkHistoryFixture } from '../packages/world/src/live-map-chunk-history.fixture.js';

afterEach(() => { vi.unstubAllGlobals(); });

describe('the embedded map', () => {
  it('requires map admission before importing the frame, independently of the greeting grant', async () => {
    const load = vi.fn(), callReducer = vi.fn().mockRejectedValueOnce(new Error('map_denied'));
    await expect(enterTrial({ callReducer }, () => true, load, true)).rejects.toThrow('map_denied');
    expect(callReducer).toHaveBeenCalledWith('begin_developer_map', new Uint8Array());
    expect(load).not.toHaveBeenCalled();
  });

  it('keeps map uploads and restores paused without blocking inspection or content changes', async () => {
    const write = vi.fn(), read = vi.fn(), publishContentChangeSet = vi.fn();
    const adapter = gameMapAdapter({
      publishMap: write, bringBackMap: write, nameMap: write, previousMaps: read, publishContentChangeSet,
    } as unknown as Parameters<typeof gameMapAdapter>[0]);
    await expect(adapter.publishMap!({} as never, '', 1)).rejects.toThrow('paused');
    await expect(adapter.bringBackMap!('1', 2)).rejects.toThrow('paused');
    await expect(adapter.nameMap!(2, 'Test')).rejects.toThrow('paused');
    expect(write).not.toHaveBeenCalled();
    expect(adapter.previousMaps).toBe(read);
    expect(adapter.publishContentChangeSet).toBe(publishContentChangeSet);
  });

  it('keeps a draft across visits only for the current connection', () => {
    const connection = {} as DbConnection;
    mapDrafts(connection).setItem('draft', 'garden');
    expect(mapDrafts(connection).getItem('draft')).toBe('garden');
    expect(mapDrafts({} as DbConnection).getItem('draft')).toBeNull();
    mapDrafts(connection).removeItem('draft');
    expect(mapDrafts(connection).getItem('draft')).toBeNull();
  });

  it('borrows the running subscription, verifies the head, and follows a restore without re-reading unchanged chunks', async () => {
    const first = chunkHistoryFixture(7), second = chunkHistoryFixture(8);
    let shadow = { revision: 2, manifestJson: first.manifestJson };
    const empty = { iter: () => [] }, read = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', read);
    const bringBackLiveMap = vi.fn(async () => { shadow = { revision: 3, manifestJson: second.manifestJson }; });
    const subscribe = vi.fn(), disconnect = vi.fn();
    const connection = {
      identity: { toHexString: () => 'trial' }, subscriptionBuilder: subscribe, disconnect,
      db: {
        worldChunkShadow: { spaceId: { find: () => ({ ...shadow }) } }, contentHead: { packId: { find: () => ({ contentHash: 'catalogue', revision: 1n }) } },
        playerPublic: empty, playerAppearance: empty, worldWildlifeProfile: empty, worldPlaceable: empty,
        worldCombatTarget: empty, worldResource: empty, worldSurface: empty, worldNpc: empty, playerPosition: empty, homestead: empty,
      },
      procedures: { readWorldChunkBlob: async ({ contentHash }: { contentHash: string }) => first.readBlob(contentHash) },
      reducers: { bringBackLiveMap },
    } as unknown as DbConnection;
    const { adapter, sync } = liveMap({ connection, role: 'admin', hash: 'catalogue', current: () => true }, () => {});
    adapter.connect();
    await vi.waitFor(() => expect(adapter.view().mapDocument?.contentHash).toBe(first.head.contentHash));
    await adapter.bringBackMap!('5', 7);
    sync(); sync();
    await vi.waitFor(() => expect(adapter.view().mapDocument?.contentHash).toBe(second.head.contentHash));
    expect(bringBackLiveMap).toHaveBeenCalledWith(expect.objectContaining({ revisionId: 5n, expectedRevision: 7 }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]).toEqual([expect.stringMatching(/^\/world\/0\//u), expect.anything()]);
    adapter.disconnect();
    expect(subscribe).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    await expect(adapter.bringBackMap!('6', 8)).rejects.toThrow('not_connected');
  });
});
