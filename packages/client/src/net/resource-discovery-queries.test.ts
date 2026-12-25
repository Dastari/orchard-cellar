import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Identity } from 'spacetimedb';
import {
  bootstrapContentRegistry, bootstrapContentRows, contentDefinitionRowsHash,
  runtimeResourcePerception, SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { CLIENT_CONTENT_ENGINE_VERSION } from '../content/live-content.js';
import { LatencyInjector } from './netcode.js';
import {
  OverworldConnection,
  REGION_CENTER_DEADBAND_TILES,
  viewRadiusForViewport,
} from './overworld-connection.js';
import { resourceDiscoveryQueries, resourceDiscoveryRadii } from './resource-discovery-queries.js';

const mocked = vi.hoisted(() => ({ build: vi.fn(), ensure: vi.fn() }));
vi.mock('@orchard/world-bindings', async (original) => ({
  ...await original<object>(), DbConnection: { builder: () => mocked.build() },
}));
vi.mock('@orchard/auth', () => ({
  oidcConfigured: true, localProfilesEnabled: false,
  readOidcSession: () => ({ subject: 'discovery-owner', idToken: 'test-token' }),
  ensureOidcSession: mocked.ensure,
}));
vi.mock('../client-error-reporter.js', () => ({
  clientErrorReporter: { attach: vi.fn(), detach: vi.fn(), capture: vi.fn() },
}));

const registry = bootstrapContentRegistry();
const ownedRanks = { prospector: 1, ore_sense: 1, deep_ore_sense: 1, ore_identification: 1, ore_mapping: 1, seasoned_angler: 1, fishing_mapping: 1 };
const radii = resourceDiscoveryRadii(runtimeResourcePerception(registry, ownedRanks));

describe('resource-only discovery subscriptions', () => {
  it('uses actual SDK OR predicates only for enabled ore and fish resources in the same bounded space', () => {
    const [ore, fish] = resourceDiscoveryQueries(12, 20, 20, 832, radii, 8).map((query) => query.toSql());
    expect(ore).toContain('"space_id" = 12');
    expect(ore).toContain('"chunk_x" >= 15');
    expect(ore).toContain('"chunk_x" <= 25');
    expect(ore?.match(/"kind" = 'ore_/gu)).toHaveLength(10);
    expect(ore).toContain(' OR ');
    expect(fish).toContain('"kind" = \'fish_pool\'');
    for (const sql of [ore, fish]) {
      expect(sql).toContain('SELECT * FROM "world_resource"');
      expect(sql).not.toMatch(/tree_|world_npc|world_placeable/gu);
    }
  });

  it.each([0.5, 1, 2, 3, 6])('covers all 60 tiles through the center deadband at zoom %s without widening the viewport', (zoom) => {
    const original = viewRadiusForViewport(1280, 800, zoom);
    const queries = resourceDiscoveryQueries(0, 20, 20, 832, radii, REGION_CENTER_DEADBAND_TILES);
    expect(queries).toHaveLength(2);
    const sql = queries[0]!.toSql();
    const minimum = Number(sql.match(/"chunk_x" >= (\d+)/u)?.[1]) * SURVIVAL_CHUNK_TILES;
    const maximum = (Number(sql.match(/"chunk_x" <= (\d+)/u)?.[1]) + 1) * SURVIVAL_CHUNK_TILES - 1;
    for (let offset = 0; offset < SURVIVAL_CHUNK_TILES; offset += 1) {
      const start = 20 * SURVIVAL_CHUNK_TILES + offset;
      expect(minimum).toBeLessThanOrEqual(start - 8 - 60);
      expect(maximum).toBeGreaterThanOrEqual(start + 8 + 60);
    }
    expect(viewRadiusForViewport(1280, 800, zoom)).toEqual(original);
  });

  it('shrinks query membership from current server-owned ranks and clips world boundaries', () => {
    expect(resourceDiscoveryQueries(0, 0, 0, 32,
      resourceDiscoveryRadii(runtimeResourcePerception(registry, {})), 8)).toEqual([]);
    const fishOnly = resourceDiscoveryQueries(0, 0, 0, 32,
      resourceDiscoveryRadii(runtimeResourcePerception(registry, { seasoned_angler: 1, fishing_mapping: 1 })), 8);
    expect(fishOnly).toHaveLength(1);
    expect(fishOnly[0]!.toSql()).toContain('"chunk_x" >= 0');
    expect(fishOnly[0]!.toSql()).toContain('"chunk_x" <= 1');
    expect(fishOnly[0]!.toSql()).not.toContain("'ore_");
  });

  describe('atomic topside handover for discovery queries', () => {
    const networks: OverworldConnection[] = [];
    beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal('window', globalThis);
      vi.stubGlobal('document', { hidden: false });
      vi.stubGlobal('navigator', { onLine: true });
      mocked.ensure.mockReset().mockResolvedValue({ subject: 'discovery-owner', idToken: 'test-token' });
    });
    afterEach(() => {
      for (const network of networks.splice(0)) network.dispose();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('replaces discovery queries through the actual atomic region handover and counts both subscriptions', async () => {
      type Callback = (...args: unknown[]) => void;
      type Handle = { sql: string[]; active: boolean; closed: boolean; apply: () => void; isActive: () => boolean; unsubscribe: () => void };
      const handles: Handle[] = [];
      const tableMap = new Map<string, { rows: Record<string, unknown>[]; inserted: Callback[]; updated: Callback[]; deleted: Callback[]; iter: () => Iterable<Record<string, unknown>>; onInsert: (cb: Callback) => void; onUpdate: (cb: Callback) => void; onDelete: (cb: Callback) => void }>();
      const table = (name: string) => {
        let entry = tableMap.get(name);
        if (entry === undefined) {
          const base = {
            rows: [] as Record<string, unknown>[],
            inserted: [] as Callback[],
            updated: [] as Callback[],
            deleted: [] as Callback[],
            iter() { return this.rows; },
            onInsert(cb: Callback) { this.inserted.push(cb); },
            onUpdate(cb: Callback) { this.updated.push(cb); },
            onDelete(cb: Callback) { this.deleted.push(cb); },
          };
          const index = { find: () => base.rows[0] ?? null };
          entry = new Proxy(base, { get: (target, key) => key in target ? Reflect.get(target, key) : index });
          tableMap.set(name, entry);
        }
        return entry;
      };
      let onConnect: Callback = () => undefined;
      let askedCharacter = false;
      const connection = {
        db: new Proxy({}, { get: (_target, key) => table(String(key)) }),
        reducers: {
          acknowledgeInventoryProtocol: vi.fn(async () => undefined),
          setMovement: vi.fn(async () => undefined),
          heartbeat: vi.fn(async () => undefined),
        },
        disconnect: vi.fn(),
        connectionId: { isEqual: () => true, toHexString: () => 'conn' },
        isSocketClosed: false,
        subscriptionBuilder: () => {
          let onApplied: (() => void) | undefined;
          const builder = {
            onApplied: (cb: () => void) => { onApplied = cb; return builder; },
            onError: () => builder,
            subscribe: (queries: readonly { toSql?: () => string }[]) => {
              const handle: Handle = {
                sql: queries.map((query) => typeof query.toSql === 'function' ? query.toSql() : String(query)),
                active: false,
                closed: false,
                apply: () => { handle.active = true; onApplied?.(); },
                isActive: () => handle.active && !handle.closed,
                unsubscribe: () => { if (!handle.active) throw new Error('early unsubscribe'); handle.closed = true; },
              };
              // The first question is which character this connection plays. It is answered at once: the account's first one.
              if (askedCharacter) handles.push(handle);
              else { askedCharacter = true; void Promise.resolve().then(handle.apply); }
              return handle;
            },
          };
          return builder;
        },
      };
      const identity = Identity.fromString('2'.padStart(64, '0'));
      const contentRows = bootstrapContentRows();
      const position = {
        identity, spaceId: TOPSIDE_SPACE_ID, chunkX: 20, chunkY: 20,
        x: 320 * TILE_SIZE_FIXED, y: 320 * TILE_SIZE_FIXED, facing: 'down', actionKind: 'none',
      };
      table('worldClock').rows = [{ id: 0, authorityTick: 100n }];
      table('worldEnvironment').rows = [{ id: 0 }];
      table('worldSeed').rows = [{ id: 0, seed: 42 }];
      table('playerPosition').rows = [position];
      table('ownSurvival').rows = [{ identity }];
      table('ownCharacterProfile').rows = [{ identity }];
      table('ownMembership').rows = [{ identity }];
      table('ownPlayerSkillNodes').rows = Object.entries(ownedRanks).map(([nodeId, rank]) => ({
        id: `${identity.toHexString()}:${nodeId}`, identity, nodeId, rank,
      }));
      table('runtimeContentDefinitions').rows = contentRows.map((row) => ({ ...row }));
      table('contentHead').rows = [{
        packId: 'live', revision: 1n, engineVersion: CLIENT_CONTENT_ENGINE_VERSION,
        contentHash: contentDefinitionRowsHash(contentRows), definitionCount: contentRows.length,
      }];
      mocked.build.mockImplementation(() => {
        const builder = {
          withUri: () => builder,
          withDatabaseName: () => builder,
          withToken: () => builder,
          onConnect: (cb: Callback) => { onConnect = cb; return builder; },
          onDisconnect: () => builder,
          onConnectError: () => builder,
          build: () => connection,
        };
        return builder;
      });

      const network = new OverworldConnection('owner', () => undefined, 'http://example.test', 'world', new LatencyInjector(0, 0));
      networks.push(network);
      await vi.advanceTimersByTimeAsync(5);
      await onConnect(connection, identity, 'test-token');
      handles[0]!.apply();
      handles[1]!.apply();
      await vi.advanceTimersByTimeAsync(5);
      handles[2]!.apply();
      await vi.advanceTimersByTimeAsync(5);

      // handles[3]=static aux, handles[4]=static core, handles[5]=dynamic aux, handles[6]=dynamic core
      expect(handles).toHaveLength(7);
      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(32);
      handles[3]!.apply();
      handles[4]!.apply();
      handles[5]!.apply();
      handles[6]!.apply();
      await vi.advanceTimersByTimeAsync(5);

      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(32);
      expect(handles[4]!.sql.filter((sql) => sql.startsWith('SELECT * FROM "world_resource"'))).toHaveLength(1);
      expect(handles[6]!.sql.filter((sql) => sql.startsWith('SELECT * FROM "magic_cast"'))).toHaveLength(1);
      expect(handles[6]!.sql.filter((sql) => sql.startsWith('SELECT * FROM "world_resource"'))).toHaveLength(2);

      // Removing ore_mapping drops ore discovery (32 -> 31) via atomic dynamic handover while
      // keeping active + pending counted; then removing fishing_mapping drops the last discovery query (31 -> 30).
      const skillTable = table('ownPlayerSkillNodes');
      const oreMappingRow = skillTable.rows.find((row) => row.nodeId === 'ore_mapping')!;
      skillTable.deleted[0]?.({ event: { id: 'del-ore-mapping' } }, oreMappingRow);
      await vi.advanceTimersByTimeAsync(5);

      expect(handles).toHaveLength(9);
      // Both active (32) and pending dynamic replacement (21: 19 core + 1 fishing aux + 1 fish discovery) are counted.
      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(32 + 21);
      expect(handles[6]!.closed).toBe(false);
      handles[7]!.apply();
      handles[8]!.apply();
      await vi.advanceTimersByTimeAsync(5);

      expect(handles[6]!.closed).toBe(true);
      expect(handles[4]!.closed).toBe(false);
      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(31);
      expect(handles[8]!.sql.filter((sql) => sql.startsWith('SELECT * FROM "world_resource"'))).toHaveLength(1);

      const fishMappingRow = skillTable.rows.find((row) => row.nodeId === 'fishing_mapping')!;
      skillTable.deleted[0]?.({ event: { id: 'del-fishing-mapping' } }, fishMappingRow);
      await vi.advanceTimersByTimeAsync(5);

      expect(handles).toHaveLength(11);
      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(31 + 20);
      expect(handles[8]!.closed).toBe(false);
      handles[9]!.apply();
      handles[10]!.apply();
      await vi.advanceTimersByTimeAsync(5);

      expect(handles[8]!.closed).toBe(true);
      expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(30);
      expect(handles[10]!.sql.filter((sql) => sql.startsWith('SELECT * FROM "world_resource"'))).toHaveLength(0);

      // Two floors of one house: the numbers of the tiles are close, and still the rows of the new floor are asked for.
      const step = async (spaceId: number, tileX: number, tileY: number) => {
        const row = { ...position, spaceId, chunkX: tileX >> 3, chunkY: tileY >> 3, x: tileX * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED };
        const known = handles.length;
        table('playerPosition').rows = [row];
        table('playerPosition').updated[0]?.({ event: { id: `to-${spaceId}` } }, position, row);
        await vi.advanceTimersByTimeAsync(5);
        const asked = handles.slice(known);
        for (const handle of asked) handle.apply();
        await vi.advanceTimersByTimeAsync(5);
        return asked.flatMap((handle) => handle.sql).filter((sql) => sql.startsWith('SELECT * FROM "space_portal"'));
      };
      expect(await step(65_518, 17, 7)).toEqual([expect.stringContaining('65518')]);
      expect(await step(65_514, 25, 8)).toEqual([expect.stringContaining('65514')]);
    });
  });
});
