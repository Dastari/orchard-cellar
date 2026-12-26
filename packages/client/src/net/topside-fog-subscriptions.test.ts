import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Identity } from 'spacetimedb';
import {
  bootstrapContentRows,
  contentDefinitionRowsHash,
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_FIXED,
  TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { CLIENT_CONTENT_ENGINE_VERSION } from '../content/live-content.js';
import { LatencyInjector } from './netcode.js';
import {
  OverworldConnection,
  TOPSIDE_DYNAMIC_DEADBAND_TILES,
  TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  TOPSIDE_SIGHT_RADIUS_TILES,
  TOPSIDE_STATIC_DEADBAND_TILES,
  TOPSIDE_STATIC_RETENTION_MAX_MS,
  TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES,
  viewRadiusForViewport,
} from './overworld-connection.js';
import {
  TOPSIDE_STATIC_TOTAL_QUERIES,
  TopsideStaticRetentionTracker,
  WILLOW_CART_CORRIDOR_BOUNDS,
  buildTopsideDynamicQueries,
  buildTopsideStaticQueries,
  isRectCoveredBy,
  isTopsideTeleport,
  topsideDynamicWindowBounds,
  topsideSightBounds,
  topsideStaticWindowBounds,
  topsideWindowCoversWillowCart,
} from './topside-fog-subscriptions.js';
import {
  formatTopsideFogBenchmark,
  runTopsideFogBenchmark,
} from './topside-fog-benchmark.js';

const mocked = vi.hoisted(() => ({ build: vi.fn(), ensure: vi.fn() }));
vi.mock('@orchard/world-bindings', async (original) => ({
  ...await original<object>(), DbConnection: { builder: () => mocked.build() },
}));
vi.mock('@orchard/auth', () => ({
  oidcConfigured: true, localProfilesEnabled: false,
  readOidcSession: () => ({ subject: 'fog-owner', idToken: 'test-token' }),
  ensureOidcSession: mocked.ensure,
}));
vi.mock('../client-error-reporter.js', () => ({
  clientErrorReporter: { attach: vi.fn(), detach: vi.fn(), capture: vi.fn() },
}));

type Row = Record<string, unknown>;
type Callback = (...args: unknown[]) => void;

class FakeTable {
  rows: Row[] = [];
  readonly inserted: Callback[] = [];
  readonly updated: Callback[] = [];
  readonly deleted: Callback[] = [];
  readonly index = { find: () => this.rows[0] ?? null };
  iter(): Iterable<Row> { return this.rows; }
  onInsert(callback: Callback): void { this.inserted.push(callback); }
  onUpdate(callback: Callback): void { this.updated.push(callback); }
  onDelete(callback: Callback): void { this.deleted.push(callback); }
}

class FakeSubscription {
  applied = (): void => undefined;
  error = (): void => undefined;
  queries: readonly { toSql?: () => string }[] = [];
  sql: string[] = [];
  active = false;
  unsubscribed = false;
  unsubscribeCount = 0;

  onApplied(callback: () => void): this { this.applied = callback; return this; }
  onError(callback: () => void): this { this.error = callback; return this; }
  subscribe(queries: readonly { toSql?: () => string }[]): this {
    this.queries = queries;
    this.sql = queries.map((query) => typeof query.toSql === 'function' ? query.toSql() : String(query));
    this.active = true;
    return this;
  }
  isActive(): boolean { return this.active && !this.unsubscribed; }
  unsubscribe(): void {
    this.unsubscribed = true;
    this.active = false;
    this.unsubscribeCount += 1;
  }
}

class FakeConnection {
  readonly subscriptions: FakeSubscription[] = [];
  private askedCharacter = false;
  readonly tableMap = new Map<string, FakeTable>();
  readonly db = new Proxy({}, { get: (_target, key) => this.table(String(key)) });
  readonly reducers = {
    acknowledgeInventoryProtocol: vi.fn(async () => undefined),
    setMovement: vi.fn(async () => undefined),
    heartbeat: vi.fn(async () => undefined),
  };
  readonly disconnect = vi.fn();
  readonly connectionId = { isEqual: () => true, toHexString: () => 'fog-conn' };
  isSocketClosed = false;
  connected: Callback = () => undefined;
  disconnected: Callback = () => undefined;
  errored: Callback = () => undefined;

  table(name: string): FakeTable {
    let table = this.tableMap.get(name);
    if (table === undefined) {
      const base = new FakeTable();
      table = new Proxy(base, { get: (target, key) => key in target ? Reflect.get(target, key) : target.index });
      this.tableMap.set(name, table);
    }
    return table;
  }

  subscriptionBuilder(): FakeSubscription {
    const subscription = new FakeSubscription();
    // The first question is which character this connection plays. It is answered at once: the account's first one.
    if (!this.askedCharacter) { this.askedCharacter = true; void Promise.resolve().then(() => subscription.applied()); return subscription; }
    this.subscriptions.push(subscription);
    return subscription;
  }

  builder(): object {
    const builder = {
      withUri: () => builder,
      withDatabaseName: () => builder,
      withToken: () => builder,
      onConnect: (callback: Callback) => { this.connected = callback; return builder; },
      onDisconnect: (callback: Callback) => { this.disconnected = callback; return builder; },
      onConnectError: (callback: Callback) => { this.errored = callback; return builder; },
      build: () => this,
    };
    return builder;
  }

  activeSubscriptions(): FakeSubscription[] {
    return this.subscriptions.filter((sub) => sub.isActive());
  }

  applyPendingSince(index: number): void {
    for (let i = index; i < this.subscriptions.length; i += 1) {
      this.subscriptions[i]?.applied();
    }
  }
}

const identity = Identity.fromString('f'.padStart(64, '0'));
const contentRows = bootstrapContentRows();

function makePosition(tileX: number, tileY: number, spaceId = TOPSIDE_SPACE_ID, tick = 100n): Row {
  return {
    identity,
    spaceId,
    chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES),
    chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES),
    x: tileX * TILE_SIZE_FIXED,
    y: tileY * TILE_SIZE_FIXED,
    facing: 'down',
    moving: false,
    authorityTick: tick,
    actionKind: 'none',
  };
}

function seedConnection(connection: FakeConnection, startTileX = 400, startTileY = 400): void {
  const position = makePosition(startTileX, startTileY, TOPSIDE_SPACE_ID);
  for (const [tableName, values] of Object.entries({
    worldClock: [{ id: 0, authorityTick: 100n }],
    worldEnvironment: [{ id: 0 }],
    worldSeed: [{ id: 0, seed: 42 }],
    playerPosition: [position],
    ownSurvival: [{ identity }],
    ownCharacterProfile: [{ identity }],
    ownMembership: [{ identity }],
    runtimeContentDefinitions: contentRows,
    contentHead: [{
      packId: 'live',
      revision: 1n,
      engineVersion: CLIENT_CONTENT_ENGINE_VERSION,
      contentHash: contentDefinitionRowsHash(contentRows),
      definitionCount: contentRows.length,
    }],
  })) {
    connection.table(tableName).rows = values.map((row) => ({ ...row }));
  }
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(5);
}

describe('topside exploration fog pure geometry, SQL queries, and static retention tracker', () => {
  it('bounds moving actors tightly around the 24-tile sight radius with seamless handoff cushion', () => {
    expect(TOPSIDE_SIGHT_RADIUS_TILES).toBe(24);
    expect(TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES).toBe(32);
    expect(TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES).toBe(36);

    const centerX = 400;
    const centerY = 400;
    const dyn = topsideDynamicWindowBounds(centerX, centerY);
    const stat = topsideStaticWindowBounds(centerX, centerY);

    // Throughout the entire dynamic deadband (+ 3 tiles RTT travel during handover),
    // the full 24-tile sight square stays 100% inside the subscribed dynamic tile bounds.
    for (let dx = -(TOPSIDE_DYNAMIC_DEADBAND_TILES + 3); dx <= TOPSIDE_DYNAMIC_DEADBAND_TILES + 3; dx += 1) {
      for (let dy = -(TOPSIDE_DYNAMIC_DEADBAND_TILES + 3); dy <= TOPSIDE_DYNAMIC_DEADBAND_TILES + 3; dy += 1) {
        const sight = topsideSightBounds(centerX + dx, centerY + dy);
        expect(sight.minX).toBeGreaterThanOrEqual(dyn.tileBounds.minX);
        expect(sight.maxX).toBeLessThanOrEqual(dyn.tileBounds.maxX);
        expect(sight.minY).toBeGreaterThanOrEqual(dyn.tileBounds.minY);
        expect(sight.maxY).toBeLessThanOrEqual(dyn.tileBounds.maxY);
      }
    }

    // Throughout the entire static deadband (+ 3 tiles RTT travel), the full 24-tile sight square
    // stays 100% inside the subscribed active static tile bounds.
    for (let dx = -(TOPSIDE_STATIC_DEADBAND_TILES + 3); dx <= TOPSIDE_STATIC_DEADBAND_TILES + 3; dx += 1) {
      const sight = topsideSightBounds(centerX + dx, centerY);
      expect(sight.minX).toBeGreaterThanOrEqual(stat.tileBounds.minX);
      expect(sight.maxX).toBeLessThanOrEqual(stat.tileBounds.maxX);
    }
  });

  it('generates tightly bounded SpacetimeDB SQL for dynamic and static tables and scopes willow_cart & active_fishing_casts', () => {
    const farWindow = topsideDynamicWindowBounds(600, 200);
    const farDynamic = buildTopsideDynamicQueries(farWindow);
    const farCoreSql = farDynamic.core.map((q) => q.toSql());
    const farAuxSql = farDynamic.auxiliary.map((q) => q.toSql());

    // Moving actor tables carry BOTH indexed chunk bounds and exact fixed-point coordinate bounds.
    for (const tableName of ['player_position', 'world_npc', 'world_projectile', 'magic_cast', 'world_item', 'world_combat_target']) {
      const sql = farCoreSql.find((line) => line.startsWith(`SELECT * FROM "${tableName}"`));
      expect(sql, tableName).toBeDefined();
      expect(sql).toContain('"space_id" = 0');
      expect(sql).toContain(`"chunk_x" >= ${farWindow.chunkBounds.minX}`);
      expect(sql).toContain(`"chunk_x" <= ${farWindow.chunkBounds.maxX}`);
      expect(sql).toContain(`"x" >= ${farWindow.fixedBounds.minX}`);
      expect(sql).toContain(`"x" <= ${farWindow.fixedBounds.maxX}`);
      expect(sql).toContain(`"y" >= ${farWindow.fixedBounds.minY}`);
      expect(sql).toContain(`"y" <= ${farWindow.fixedBounds.maxY}`);
    }
    // No rogue_enemy_profile on topside, and no willow_cart far from Willowharbour!
    expect(farCoreSql.some((line) => line.includes('rogue_enemy_profile'))).toBe(false);
    expect(farCoreSql.some((line) => line.includes('willow_cart'))).toBe(false);
    expect(farDynamic.includesWillowCart).toBe(false);
    // Remote fishing casts are spatially bounded by target_tile_x / target_tile_y.
    expect(farAuxSql).toHaveLength(1);
    expect(farAuxSql[0]).toContain('SELECT * FROM "active_fishing_casts"');
    expect(farAuxSql[0]).toContain(`"target_tile_x" >= ${farWindow.tileBounds.minX}`);
    expect(farAuxSql[0]).toContain(`"target_tile_x" <= ${farWindow.tileBounds.maxX}`);

    // Near Willowharbour cart corridor, willow_cart IS subscribed.
    const willowWindow = topsideDynamicWindowBounds(
      WILLOW_CART_CORRIDOR_BOUNDS.minX,
      WILLOW_CART_CORRIDOR_BOUNDS.minY,
    );
    expect(topsideWindowCoversWillowCart(willowWindow.tileBounds)).toBe(true);
    const willowDynamic = buildTopsideDynamicQueries(willowWindow);
    expect(willowDynamic.includesWillowCart).toBe(true);
    expect(willowDynamic.core.some((q) => q.toSql().includes('willow_cart'))).toBe(true);

    // Static tables carry chunk + tile bounds, including spatially bounded space_portal!
    const staticWindow = topsideStaticWindowBounds(600, 200);
    const statBuilt = buildTopsideStaticQueries(staticWindow);
    const statCoreSql = statBuilt.core.map((q) => q.toSql());
    const statAuxSql = statBuilt.auxiliary.map((q) => q.toSql());
    for (const tableName of ['world_resource', 'world_soil', 'world_crop', 'world_placeable', 'world_hive', 'world_surface']) {
      const sql = statCoreSql.find((line) => line.startsWith(`SELECT * FROM "${tableName}"`));
      expect(sql, tableName).toBeDefined();
      expect(sql).toContain(`"tile_x" >= ${staticWindow.tileBounds.minX}`);
      expect(sql).toContain(`"tile_x" <= ${staticWindow.tileBounds.maxX}`);
    }
    const portalSql = statAuxSql.find((line) => line.startsWith('SELECT * FROM "space_portal"'));
    expect(portalSql).toContain('"from_space" = 0');
    expect(portalSql).toContain(`"from_tile_x" >= ${staticWindow.tileBounds.minX}`);
    expect(portalSql).toContain(`"from_tile_y" <= ${staticWindow.tileBounds.maxY}`);
  });

  it('subsumes redundant intermediate static windows, enforces the lease cap, expires at <= 60s, and evicts on teleport', () => {
    expect(isRectCoveredBy(
      { minX: 10, minY: 10, maxX: 20, maxY: 20 },
      [
        { minX: 10, minY: 10, maxX: 15, maxY: 20 },
        { minX: 16, minY: 10, maxX: 20, maxY: 20 },
      ],
    )).toBe(true);
    expect(isRectCoveredBy(
      { minX: 10, minY: 10, maxX: 20, maxY: 20 },
      [
        { minX: 10, minY: 10, maxX: 14, maxY: 20 },
        { minX: 16, minY: 10, maxX: 20, maxY: 20 },
      ],
    )).toBe(false);

    const tracker = new TopsideStaticRetentionTracker<string>(TOPSIDE_STATIC_RETENTION_MAX_MS, TOPSIDE_MAX_RETAINED_STATIC_LEASES);
    let now = 10_000;
    const promote = (x: number, y: number, id: string, teleport = false) =>
      tracker.promoteActive(
        { window: topsideStaticWindowBounds(x, y), definitionKey: 'v1', queryCount: TOPSIDE_STATIC_TOTAL_QUERIES, handle: id },
        [x, y],
        now,
        teleport,
      );

    expect(promote(300, 300, 'h0')).toEqual([]);
    // Step 1 tile east: tile 276 leaves visual range at t=10_500.
    now = 10_500;
    tracker.notePlayerTile(301, 300, now);
    // Step to 309: h1 covers h0's seen visual bounds [276..333], so h0 is immediately unsubscribed!
    now = 12_000;
    tracker.notePlayerTile(309, 300, now);
    expect(promote(309, 300, 'h1')).toEqual(['h0']);
    expect(tracker.retainedLeases).toHaveLength(0);

    // Step to 318: h2 ([282..354]) no longer covers tile 276, so h1 IS retained with deadline = 10_500 + 60_000 = 70_500!
    now = 14_000;
    tracker.notePlayerTile(318, 300, now);
    expect(promote(318, 300, 'h2')).toEqual([]);
    expect(tracker.retainedLeases).toHaveLength(1);
    expect(tracker.retainedLeases[0]?.handle).toBe('h1');
    expect(tracker.retainedLeases[0]?.expiresAtMs).toBe(10_500 + TOPSIDE_STATIC_RETENTION_MAX_MS);

    // Before 60s from leaving visual range: still retained.
    expect(tracker.pruneExpired(70_499)).toEqual([]);
    // Exactly at 60s from leaving visual range: expired and returned for unsubscription!
    expect(tracker.pruneExpired(70_500)).toEqual(['h1']);
    expect(tracker.retainedLeases).toHaveLength(0);

    // Long sprint: never exceeds TOPSIDE_MAX_RETAINED_STATIC_LEASES.
    for (let i = 1; i <= 15; i += 1) {
      now += 2_000;
      const x = 318 + i * 20;
      tracker.notePlayerTile(x, 300, now);
      promote(x, 300, `sprint-${i}`);
      expect(tracker.retainedLeases.length).toBeLessThanOrEqual(TOPSIDE_MAX_RETAINED_STATIC_LEASES);
    }
    expect(tracker.retainedLeases.length).toBeGreaterThan(0);

    // Teleport (> 64 tiles): evicts active and ALL retained leases immediately.
    const destX = 100;
    const destY = 100;
    expect(isTopsideTeleport([tracker.active!.window.centerX, tracker.active!.window.centerY], [destX, destY])).toBe(true);
    expect(TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES).toBe(64);
    const evictedOnTp = promote(destX, destY, 'tp-dest', true);
    expect(evictedOnTp.length).toBeGreaterThanOrEqual(2);
    expect(tracker.retainedLeases).toHaveLength(0);
  });
});

describe('OverworldConnection topside exploration fog integration', () => {
  const networks: OverworldConnection[] = [];
  let connections: FakeConnection[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T00:00:00.000Z'));
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { hidden: false });
    vi.stubGlobal('navigator', { onLine: true });
    connections = [];
    mocked.ensure.mockReset().mockResolvedValue({ subject: 'fog-owner', idToken: 'test-token' });
    mocked.build.mockImplementation(() => {
      const connection = new FakeConnection();
      seedConnection(connection);
      connections.push(connection);
      return connection.builder();
    });
  });

  afterEach(() => {
    for (const network of networks.splice(0)) network.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function createReadyTopside(startX = 400, startY = 400): Promise<{
    network: OverworldConnection;
    connection: FakeConnection;
  }> {
    mocked.build.mockImplementationOnce(() => {
      const connection = new FakeConnection();
      seedConnection(connection, startX, startY);
      connections.push(connection);
      return connection.builder();
    });
    const network = new OverworldConnection(
      'owner', () => undefined, 'http://example.test', 'world', new LatencyInjector(0, 0),
    );
    networks.push(network);
    await flush();
    const connection = connections.at(-1)!;
    await connection.connected(connection, identity, 'test-token');
    connection.subscriptions[0]?.applied();
    connection.subscriptions[1]?.applied();
    await flush();
    connection.subscriptions[2]?.applied();
    await flush();
    // Apply static aux/core ([3],[4]) and dynamic aux/core ([5],[6]).
    connection.applyPendingSince(3);
    await flush();
    expect(network.gameplayReady).toBe(true);
    return { network, connection };
  }

  async function moveAuthoritative(
    connection: FakeConnection,
    tileX: number,
    tileY: number,
    spaceId = TOPSIDE_SPACE_ID,
    tick = 101n,
  ): Promise<void> {
    const next = makePosition(tileX, tileY, spaceId, tick);
    connection.table('playerPosition').rows = [next];
    const beforeCount = connection.subscriptions.length;
    connection.table('playerPosition').updated[0]?.({ event: { id: `move-${spaceId}-${tileX}-${tileY}-${tick}` } }, {}, next);
    await flush();
    connection.applyPendingSince(beforeCount);
    await flush();
  }

  it('keeps topside subscriptions zoom-independent and eliminates zoom/viewport churn', async () => {
    const { network, connection } = await createReadyTopside(400, 400);
    const initialSubCount = connection.subscriptions.length;
    const initialFog = network.topsideFogState();
    expect(initialFog.active).toBe(true);
    expect(initialFog.sightRadiusTiles).toBe(24);
    expect(initialFog.dynamicTileBounds).toEqual({ minX: 368, minY: 368, maxX: 432, maxY: 432 });
    expect(initialFog.staticRetention.activeTileBounds).toEqual({ minX: 364, minY: 364, maxX: 436, maxY: 436 });

    // Sweep from 720p zoomed-in to 4K ultra-zoomed-out: ZERO new topside subscriptions!
    for (const [w, h, z] of [[1280, 720, 3], [1920, 1080, 1], [3840, 2160, 0.5], [3440, 1440, 0.25]] as const) {
      network.setViewRadius(viewRadiusForViewport(w, h, z));
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(connection.subscriptions.length).toBe(initialSubCount);
    expect(network.topsideFogState().dynamicTileBounds).toEqual(initialFog.dynamicTileBounds);
    expect(network.topsideFogState().staticRetention.activeTileBounds).toEqual(initialFog.staticRetention.activeTileBounds);
  });

  it('asks for one more small piece of the world only while the world says that one looks through a spyglass', async () => {
    const { network, connection } = await createReadyTopside(400, 400);
    const before = connection.subscriptions.length, table = connection.table('spyglassLook');
    const look = { identity, spaceId: TOPSIDE_SPACE_ID, chunkX: 0, chunkY: 0, way: 4, aboard: false };
    table.rows = [look]; table.inserted[0]?.({ event: { id: 'look' } }, look); await flush();
    expect(connection.subscriptions).toHaveLength(before + 1);
    const far = connection.subscriptions.at(-1)!; far.applied(); await flush();
    expect(network.ownSpyglassLook()).toMatchObject({ way: 4 });
    expect(far.sql.some(sql => sql.includes('world_npc') && sql.includes(String((440 - 14) * TILE_SIZE_FIXED)))).toBe(true);
    expect(network.gameplayReady).toBe(true);
    // One stands on: nothing is asked for again. The usual window stays as it was all the while.
    await moveAuthoritative(connection, 400, 400, TOPSIDE_SPACE_ID, 105n);
    expect(connection.subscriptions).toHaveLength(before + 1);
    expect(network.topsideFogState().dynamicTileBounds).toEqual({ minX: 368, minY: 368, maxX: 432, maxY: 432 });
    table.rows = []; table.deleted[0]?.({ event: { id: 'lowered' } }, look); await flush();
    expect(far.isActive()).toBe(false); expect(network.ownSpyglassLook()).toBeNull();
    expect(connection.subscriptions).toHaveLength(before + 1);
  });

  it('removes willow_cart, active_fishing_casts, and own_shipment from globals and scopes willow_cart to Willowharbour', async () => {
    const { network, connection } = await createReadyTopside(600, 200);
    const globalSql = connection.subscriptions[1]!.sql;
    expect(globalSql.some((sql) => sql.includes('active_fishing_casts'))).toBe(false);
    expect(globalSql.some((sql) => sql.includes('willow_cart'))).toBe(false);
    expect(globalSql.some((sql) => sql.includes('own_shipment'))).toBe(false);
    expect(connection.subscriptions[2]!.sql.some((sql) => sql.includes('own_shipment'))).toBe(true);
    expect(network.topsideFogState().includesWillowCart).toBe(false);
    expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(32);

    // Teleport into Willowharbour cart corridor: willow_cart joins the dynamic subscription.
    await moveAuthoritative(connection, 130, 435, TOPSIDE_SPACE_ID, 120n);
    expect(network.topsideFogState().includesWillowCart).toBe(true);
    expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(33);

    // Teleport back out of Willowharbour: willow_cart is unsubscribed again.
    await moveAuthoritative(connection, 600, 200, TOPSIDE_SPACE_ID, 121n);
    expect(network.topsideFogState().includesWillowCart).toBe(false);
    expect(network.metrics().perSpaceSubscriptionCounts['0']).toBe(32);
  });

  it('actually unsubscribes departed static subscriptions within 60 seconds even with ZERO subsequent movement', async () => {
    const { network, connection } = await createReadyTopside(300, 300);
    const baselineQueries = network.metrics().subscriptionQueryCount;
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(0);

    // Walk east 20 tiles so a departed static window enters retention.
    let tick = 101n;
    for (let x = 301; x <= 320; x += 1) {
      await vi.advanceTimersByTimeAsync(150);
      await moveAuthoritative(connection, x, 300, TOPSIDE_SPACE_ID, tick++);
    }
    const afterWalk = network.topsideFogState();
    expect(afterWalk.staticRetention.retainedCount).toBe(1);
    const retainedLeaseCountBefore = afterWalk.staticRetention.retainedCount;
    const queriesDuringRetention = network.metrics().subscriptionQueryCount;
    expect(queriesDuringRetention).toBe(baselineQueries + TOPSIDE_STATIC_TOTAL_QUERIES);

    const activeStaticSubsBeforeExpiry = connection.activeSubscriptions().filter((sub) =>
      sub.sql.some((sql) => sql.includes('world_placeable') && !sql.includes('room_world_placeable')),
    );
    expect(activeStaticSubsBeforeExpiry).toHaveLength(1 + retainedLeaseCountBefore);

    // Now STOP MOVING COMPLETELY (zero playerPosition updates, zero movement).
    // Keep only normal server worldClock ticks arriving so the live connection watchdog stays healthy.
    let clockTick = 200n;
    for (let elapsed = 0; elapsed < TOPSIDE_STATIC_RETENTION_MAX_MS; elapsed += 5_000) {
      clockTick += 100n;
      const clockRow = { id: 0, authorityTick: clockTick };
      connection.table('worldClock').rows = [clockRow];
      for (const cb of connection.table('worldClock').updated) {
        cb({ event: { id: `clock-${clockTick}` } }, {}, clockRow);
      }
      await vi.advanceTimersByTimeAsync(5_000);
    }

    expect(network.gameplayReady).toBe(true);
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(0);
    expect(network.metrics().subscriptionQueryCount).toBe(baselineQueries);
    const activeStaticSubsAfterExpiry = connection.activeSubscriptions().filter((sub) =>
      sub.sql.some((sql) => sql.includes('world_placeable') && !sql.includes('room_world_placeable')),
    );
    expect(activeStaticSubsAfterExpiry).toHaveLength(1);
    // Verify the departed handle was actually unsubscribed!
    expect(activeStaticSubsBeforeExpiry.some((sub) => sub.unsubscribed)).toBe(true);
  });

  it('bounds retained static leases under long sprint, evicts on teleport, and cleans up across space transitions & reconnect', async () => {
    const { network, connection } = await createReadyTopside(280, 400);
    const baselineQueries = network.metrics().subscriptionQueryCount;

    // Sprint 200 tiles east.
    let tick = 200n;
    for (let x = 285; x <= 480; x += 5) {
      await vi.advanceTimersByTimeAsync(300);
      await moveAuthoritative(connection, x, 400, TOPSIDE_SPACE_ID, tick++);
      expect(network.topsideFogState().staticRetention.retainedCount).toBeLessThanOrEqual(
        TOPSIDE_MAX_RETAINED_STATIC_LEASES,
      );
      // Dynamic actors NEVER retain old handles: always exactly 1 active world_npc subscription!
      const activeNpcSubs = connection.activeSubscriptions().filter((sub) =>
        sub.sql.some((sql) => sql.startsWith('SELECT * FROM "world_npc"')),
      );
      expect(activeNpcSubs).toHaveLength(1);
    }
    expect(network.topsideFogState().staticRetention.retainedCount).toBeGreaterThan(0);

    // Cross-island teleport (> 64 tiles): immediately evicts all retained static leases.
    await moveAuthoritative(connection, 650, 220, TOPSIDE_SPACE_ID, tick++);
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(0);
    expect(network.metrics().subscriptionQueryCount).toBe(baselineQueries);

    // Leave topside into a cellar/instance space: all topside subscriptions are unsubscribed immediately.
    await moveAuthoritative(connection, 10, 10, 65_534, tick++);
    expect(network.topsideFogState().active).toBe(false);
    const topsideActiveAfterLeave = connection.activeSubscriptions().filter((sub) =>
      sub.sql.some((sql) => sql.includes('"space_id" = 0')),
    );
    expect(topsideActiveAfterLeave).toHaveLength(0);

    // Return to topside, accumulate a retained lease, then disconnect & reconnect cleanly.
    await moveAuthoritative(connection, 300, 300, TOPSIDE_SPACE_ID, tick++);
    await moveAuthoritative(connection, 310, 300, TOPSIDE_SPACE_ID, tick++);
    await moveAuthoritative(connection, 320, 300, TOPSIDE_SPACE_ID, tick);
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(1);

    connection.disconnected(connection, new Error('socket_closed'));
    expect(network.gameplayReady).toBe(false);
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(0);

    await vi.advanceTimersByTimeAsync(501);
    const reconnected = connections.at(-1)!;
    expect(reconnected).not.toBe(connection);
    await reconnected.connected(reconnected, identity, 'test-token');
    reconnected.subscriptions[0]?.applied();
    reconnected.subscriptions[1]?.applied();
    await flush();
    reconnected.subscriptions[2]?.applied();
    await flush();
    // Static applied alone is not enough — both static collision and dynamic actors must apply.
    reconnected.subscriptions[4]?.applied();
    await flush();
    expect(network.gameplayReady).toBe(false);
    reconnected.subscriptions[6]?.applied();
    await flush();
    expect(network.gameplayReady).toBe(true);
    expect(network.topsideFogState().staticRetention.retainedCount).toBe(0);
  });

  it('proves concrete query, area, and row reduction in the topside exploration fog benchmark', () => {
    const report = runTopsideFogBenchmark();
    const formatted = formatTopsideFogBenchmark(report);
    expect(formatted).toContain('Topside Exploration Fog Network Benchmark');

    for (const row of report.viewports) {
      expect(row.fogDynamicChunks).toBeLessThan(row.legacyChunks);
      expect(row.fogDynamicTileArea).toBeLessThan(row.legacyTileArea);
      expect(row.fogStaticTileArea).toBeLessThan(row.legacyTileArea);
      expect(row.dynamicAreaReductionPct).toBeGreaterThanOrEqual(80);
      expect(row.staticAreaReductionPct).toBeGreaterThanOrEqual(75);
      expect(row.movingRowReductionPct).toBeGreaterThanOrEqual(75);
      expect(row.staticRowReductionPct).toBeGreaterThanOrEqual(70);
      expect(row.fogPortalRows).toBeLessThan(row.legacyPortalRows);
      expect(row.fogFishingRows).toBeLessThan(row.legacyFishingRows);
      expect(row.fogGlobalAndRegionalQueries).toBeLessThan(row.legacyGlobalAndRegionalQueries);
    }

    // Walk + 60s stationary expiry + teleport guarantees:
    expect(report.walkAndExpiry.peakRetainedLeases).toBeLessThanOrEqual(TOPSIDE_MAX_RETAINED_STATIC_LEASES);
    expect(report.walkAndExpiry.settledRetainedLeasesAfter60s).toBe(0);
    expect(report.walkAndExpiry.settledRegionalQueriesAfter60s).toBe(32);
    expect(report.walkAndExpiry.teleportEvictedLeases).toBeGreaterThanOrEqual(2);
    expect(report.walkAndExpiry.totalUnsubscribes).toBeGreaterThan(0);
  });
});
