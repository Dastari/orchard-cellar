import {
  SURVIVAL_CHUNK_TILES,
  SURVIVAL_WORLD_SIZE,
  TILE_SIZE_FIXED,
  TILE_SIZE_PIXELS,
  TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import {
  TOPSIDE_DYNAMIC_CORE_BASE_QUERIES,
  TOPSIDE_DYNAMIC_DEADBAND_TILES,
  TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  TOPSIDE_SIGHT_RADIUS_TILES,
  TOPSIDE_STATIC_DEADBAND_TILES,
  TOPSIDE_STATIC_RETENTION_MAX_MS,
  TOPSIDE_STATIC_AUXILIARY_QUERIES,
  TOPSIDE_STATIC_TOTAL_QUERIES,
  TopsideStaticRetentionTracker,
  buildTopsideDynamicQueries,
  buildTopsideStaticQueries,
  chunkBoundsCount,
  isTopsideTeleport,
  outsideCenterDeadband,
  tileBoundsArea,
  topsideDynamicWindowBounds,
  topsideStaticWindowBounds,
  type TileBounds,
} from './topside-fog-subscriptions.js';

const LEGACY_MAX_VIEW_RADIUS = 9;
/** Regional tables of the moving core when the two ways were first compared. */
const PRE_FOG_DYNAMIC_CORE_QUERIES = 10;
const PRE_FOG_STATIC_AUXILIARY_QUERIES = 3;
const LEGACY_CHUNK_COUNT = Math.ceil(SURVIVAL_WORLD_SIZE / SURVIVAL_CHUNK_TILES);
const LEGACY_CHUNK_PIXELS = SURVIVAL_CHUNK_TILES * TILE_SIZE_PIXELS;

function legacyViewRadiusForViewport(canvasWidth: number, canvasHeight: number, zoom: number) {
  const clamp = (value: number): number =>
    Math.max(1, Math.min(LEGACY_MAX_VIEW_RADIUS, LEGACY_CHUNK_COUNT, Math.ceil(value)));
  const chunkDiameter = Math.max(0.01, zoom) * LEGACY_CHUNK_PIXELS * 2;
  return {
    x: clamp(Math.ceil(canvasWidth / chunkDiameter) + 1),
    y: clamp(Math.ceil(canvasHeight / chunkDiameter) + 1),
  };
}

function legacySubscriptionChunkBounds(
  chunkX: number,
  chunkY: number,
  radius: { readonly x: number; readonly y: number },
  sizeTiles = SURVIVAL_WORLD_SIZE,
) {
  const chunkCount = Math.max(1, Math.ceil(sizeTiles / SURVIVAL_CHUNK_TILES));
  return {
    minX: Math.max(0, chunkX - radius.x),
    minY: Math.max(0, chunkY - radius.y),
    maxX: Math.min(chunkCount - 1, chunkX + radius.x),
    maxY: Math.min(chunkCount - 1, chunkY + radius.y),
  };
}

export interface SimulatedIslandPopulation {
  readonly movingActors: readonly { readonly x: number; readonly y: number; readonly chunkX: number; readonly chunkY: number }[];
  readonly staticObjects: readonly { readonly tileX: number; readonly tileY: number; readonly chunkX: number; readonly chunkY: number }[];
  readonly portals: readonly { readonly fromTileX: number; readonly fromTileY: number }[];
  readonly fishingCasts: readonly { readonly targetTileX: number; readonly targetTileY: number }[];
}

/** Deterministic populated topside island (320x320 island inside 832x832 ocean world). */
export function buildPopulatedTopsideIsland(): SimulatedIslandPopulation {
  const islandMin = 256;
  const islandSize = 320;
  let state = 0x51a7_c0de;
  const nextInt = (max: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % max;
  };
  const movingActors = Array.from({ length: 480 }, () => {
    const tileX = islandMin + nextInt(islandSize);
    const tileY = islandMin + nextInt(islandSize);
    return {
      x: tileX * TILE_SIZE_FIXED + Math.floor(TILE_SIZE_FIXED / 2),
      y: tileY * TILE_SIZE_FIXED + Math.floor(TILE_SIZE_FIXED / 2),
      chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES),
      chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES),
    };
  });
  const staticObjects = Array.from({ length: 4_800 }, () => {
    const tileX = islandMin + nextInt(islandSize);
    const tileY = islandMin + nextInt(islandSize);
    return {
      tileX,
      tileY,
      chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES),
      chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES),
    };
  });
  const portals = Array.from({ length: 64 }, () => ({
    fromTileX: islandMin + nextInt(islandSize),
    fromTileY: islandMin + nextInt(islandSize),
  }));
  const fishingCasts = Array.from({ length: 16 }, () => ({
    targetTileX: islandMin + nextInt(islandSize),
    targetTileY: islandMin + nextInt(islandSize),
  }));
  return { movingActors, staticObjects, portals, fishingCasts };
}

export interface ViewportComparisonRow {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly legacyChunks: number;
  readonly legacyTileArea: number;
  readonly legacyMovingRows: number;
  readonly legacyStaticRows: number;
  readonly legacyPortalRows: number;
  readonly legacyFishingRows: number;
  readonly legacyGlobalAndRegionalQueries: number;
  readonly fogDynamicChunks: number;
  readonly fogDynamicTileArea: number;
  readonly fogStaticChunks: number;
  readonly fogStaticTileArea: number;
  readonly fogMovingRows: number;
  readonly fogStaticRows: number;
  readonly fogPortalRows: number;
  readonly fogFishingRows: number;
  readonly fogGlobalAndRegionalQueries: number;
  readonly dynamicAreaReductionPct: number;
  readonly staticAreaReductionPct: number;
  readonly movingRowReductionPct: number;
  readonly staticRowReductionPct: number;
}

export interface WalkAndExpiryBenchmark {
  readonly stepsTaken: number;
  readonly distanceTiles: number;
  readonly dynamicHandovers: number;
  readonly staticHandovers: number;
  readonly peakRetainedLeases: number;
  readonly peakRegionalQueries: number;
  readonly settledRetainedLeasesAfter60s: number;
  readonly settledRegionalQueriesAfter60s: number;
  readonly totalUnsubscribes: number;
  readonly teleportEvictedLeases: number;
  readonly elapsedCpuMs: number;
}

export interface TopsideFogBenchmarkReport {
  readonly sightRadiusTiles: number;
  readonly dynamicRadiusTiles: number;
  readonly staticRadiusTiles: number;
  readonly staticRetentionMaxMs: number;
  readonly maxRetainedStaticLeases: number;
  readonly viewports: readonly ViewportComparisonRow[];
  readonly walkAndExpiry: WalkAndExpiryBenchmark;
}

function pctReduction(before: number, after: number): number {
  if (before <= 0) return 0;
  return Number((((before - after) / before) * 100).toFixed(1));
}

function insideTileBounds(x: number, y: number, bounds: TileBounds): boolean {
  return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
}

export function runTopsideFogBenchmark(): TopsideFogBenchmarkReport {
  const population = buildPopulatedTopsideIsland();
  const centerX = 416;
  const centerY = 416;
  const centerChunkX = Math.floor(centerX / SURVIVAL_CHUNK_TILES);
  const centerChunkY = Math.floor(centerY / SURVIVAL_CHUNK_TILES);

  const dynamicWindow = topsideDynamicWindowBounds(centerX, centerY, SURVIVAL_WORLD_SIZE);
  const staticWindow = topsideStaticWindowBounds(centerX, centerY, SURVIVAL_WORLD_SIZE);
  const dynamicBuilt = buildTopsideDynamicQueries(dynamicWindow);
  const staticBuilt = buildTopsideStaticQueries(staticWindow, SURVIVAL_WORLD_SIZE);

  // Pre-fog globals = 10 + 2 (time) = 12 (included activeFishingCasts, willowCart, ownShipment);
  // Pre-fog topside regional = 20 (included rogueEnemyProfile, unbounded spacePortal).
  // A regional table added since then costs one query either way, so it counts on both sides.
  const legacyGlobalAndRegionalQueries = 12 + 20 + (TOPSIDE_DYNAMIC_CORE_BASE_QUERIES - PRE_FOG_DYNAMIC_CORE_QUERIES) + (TOPSIDE_STATIC_AUXILIARY_QUERIES - PRE_FOG_STATIC_AUXILIARY_QUERIES);
  // Post-fog globals = 7 + 2 (time) = 9 (activeFishingCasts/willowCart scoped, ownShipment moved to self);
  // Post-fog topside regional = dynamicBuilt.queryCount + staticBuilt.queryCount (26 outside Willowharbour, 27 inside).
  const fogGlobalAndRegionalQueries = 9 + dynamicBuilt.queryCount + staticBuilt.queryCount;

  const fogMovingRows = population.movingActors.filter((actor) =>
    actor.chunkX >= dynamicWindow.chunkBounds.minX
    && actor.chunkX <= dynamicWindow.chunkBounds.maxX
    && actor.chunkY >= dynamicWindow.chunkBounds.minY
    && actor.chunkY <= dynamicWindow.chunkBounds.maxY
    && actor.x >= dynamicWindow.fixedBounds.minX
    && actor.x <= dynamicWindow.fixedBounds.maxX
    && actor.y >= dynamicWindow.fixedBounds.minY
    && actor.y <= dynamicWindow.fixedBounds.maxY,
  ).length;
  const fogStaticRows = population.staticObjects.filter((obj) =>
    insideTileBounds(obj.tileX, obj.tileY, staticWindow.tileBounds),
  ).length;
  const fogPortalRows = population.portals.filter((portal) =>
    insideTileBounds(portal.fromTileX, portal.fromTileY, staticWindow.tileBounds),
  ).length;
  const fogFishingRows = population.fishingCasts.filter((cast) =>
    insideTileBounds(cast.targetTileX, cast.targetTileY, dynamicWindow.tileBounds),
  ).length;

  const presets = [
    { label: '1080p zoom 1.0x', width: 1920, height: 1080, zoom: 1 },
    { label: '1440p zoom 1.0x', width: 2560, height: 1440, zoom: 1 },
    { label: '4K zoom 1.0x', width: 3840, height: 2160, zoom: 1 },
    { label: '1080p zoom 0.5x', width: 1920, height: 1080, zoom: 0.5 },
    { label: 'Ultrawide zoom 0.25x', width: 3440, height: 1440, zoom: 0.25 },
  ] as const;

  const viewports: ViewportComparisonRow[] = presets.map((preset) => {
    const legacyRadius = legacyViewRadiusForViewport(preset.width, preset.height, preset.zoom);
    const legacyChunksBounds = legacySubscriptionChunkBounds(centerChunkX, centerChunkY, legacyRadius, SURVIVAL_WORLD_SIZE);
    const legacyChunks = chunkBoundsCount(legacyChunksBounds);
    const legacyTileBounds: TileBounds = {
      minX: legacyChunksBounds.minX * SURVIVAL_CHUNK_TILES,
      minY: legacyChunksBounds.minY * SURVIVAL_CHUNK_TILES,
      maxX: Math.min(SURVIVAL_WORLD_SIZE - 1, (legacyChunksBounds.maxX + 1) * SURVIVAL_CHUNK_TILES - 1),
      maxY: Math.min(SURVIVAL_WORLD_SIZE - 1, (legacyChunksBounds.maxY + 1) * SURVIVAL_CHUNK_TILES - 1),
    };
    const legacyTileArea = tileBoundsArea(legacyTileBounds);
    const legacyMovingRows = population.movingActors.filter((actor) =>
      actor.chunkX >= legacyChunksBounds.minX && actor.chunkX <= legacyChunksBounds.maxX
      && actor.chunkY >= legacyChunksBounds.minY && actor.chunkY <= legacyChunksBounds.maxY,
    ).length;
    const legacyStaticRows = population.staticObjects.filter((obj) =>
      obj.chunkX >= legacyChunksBounds.minX && obj.chunkX <= legacyChunksBounds.maxX
      && obj.chunkY >= legacyChunksBounds.minY && obj.chunkY <= legacyChunksBounds.maxY,
    ).length;
    // Pre-fog spacePortal had NO tile filter (all portals in space 0), activeFishingCasts was global!
    const legacyPortalRows = population.portals.length;
    const legacyFishingRows = population.fishingCasts.length;

    const fogDynamicChunks = chunkBoundsCount(dynamicWindow.chunkBounds);
    const fogDynamicTileArea = tileBoundsArea(dynamicWindow.tileBounds);
    const fogStaticChunks = chunkBoundsCount(staticWindow.chunkBounds);
    const fogStaticTileArea = tileBoundsArea(staticWindow.tileBounds);

    return {
      label: preset.label,
      width: preset.width,
      height: preset.height,
      zoom: preset.zoom,
      legacyChunks,
      legacyTileArea,
      legacyMovingRows,
      legacyStaticRows,
      legacyPortalRows,
      legacyFishingRows,
      legacyGlobalAndRegionalQueries,
      fogDynamicChunks,
      fogDynamicTileArea,
      fogStaticChunks,
      fogStaticTileArea,
      fogMovingRows,
      fogStaticRows,
      fogPortalRows,
      fogFishingRows,
      fogGlobalAndRegionalQueries,
      dynamicAreaReductionPct: pctReduction(legacyTileArea, fogDynamicTileArea),
      staticAreaReductionPct: pctReduction(legacyTileArea, fogStaticTileArea),
      movingRowReductionPct: pctReduction(legacyMovingRows, fogMovingRows),
      staticRowReductionPct: pctReduction(legacyStaticRows, fogStaticRows),
    };
  });

  // Simulate a 200-tile sprint across topside (1 tile every 160 ms = 32 s) followed by 60 s stationary,
  // then a cross-island teleport. Measures handover churn, lease cap, stationary expiry, and CPU cost.
  const startCpu = performance.now();
  const tracker = new TopsideStaticRetentionTracker<number>(
    TOPSIDE_STATIC_RETENTION_MAX_MS,
    TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  );
  let nextHandleId = 1;
  let dynamicCenter: readonly [number, number] | null = null;
  let dynamicHandovers = 0;
  let staticHandovers = 0;
  let peakRetainedLeases = 0;
  let peakRegionalQueries = 0;
  let totalUnsubscribes = 0;
  let nowMs = 1_000;
  const startX = 280;
  const y = 416;
  const stepsTaken = 200;

  for (let step = 0; step <= stepsTaken; step += 1) {
    const x = startX + step;
    nowMs += 160;
    tracker.notePlayerTile(x, y, nowMs, SURVIVAL_WORLD_SIZE);
    totalUnsubscribes += tracker.pruneExpired(nowMs).length;

    const prevStaticCenter = tracker.active === null
      ? null
      : ([tracker.active.window.centerX, tracker.active.window.centerY] as const);
    if (outsideCenterDeadband(prevStaticCenter, x, y, TOPSIDE_STATIC_DEADBAND_TILES)) {
      staticHandovers += 1;
      const win = topsideStaticWindowBounds(x, y, SURVIVAL_WORLD_SIZE);
      const evicted = tracker.promoteActive(
        {
          window: win,
          definitionKey: `space:${TOPSIDE_SPACE_ID}`,
          queryCount: TOPSIDE_STATIC_TOTAL_QUERIES,
          handle: nextHandleId++,
        },
        [x, y],
        nowMs,
        isTopsideTeleport(prevStaticCenter, [x, y]),
        SURVIVAL_WORLD_SIZE,
      );
      totalUnsubscribes += evicted.length;
    }
    if (outsideCenterDeadband(dynamicCenter, x, y, TOPSIDE_DYNAMIC_DEADBAND_TILES)) {
      if (dynamicCenter !== null) totalUnsubscribes += 1;
      dynamicCenter = [x, y];
      dynamicHandovers += 1;
    }

    const dynQueries = buildTopsideDynamicQueries(
      topsideDynamicWindowBounds(dynamicCenter![0], dynamicCenter![1], SURVIVAL_WORLD_SIZE),
    ).queryCount;
    const totalRegional = dynQueries + tracker.totalQueryCount();
    if (tracker.retainedLeases.length > peakRetainedLeases) {
      peakRetainedLeases = tracker.retainedLeases.length;
    }
    if (totalRegional > peakRegionalQueries) {
      peakRegionalQueries = totalRegional;
    }
  }

  // Stand completely still for 60 seconds: every retained lease MUST expire without movement.
  nowMs += TOPSIDE_STATIC_RETENTION_MAX_MS;
  totalUnsubscribes += tracker.pruneExpired(nowMs).length;
  const settledRetainedLeasesAfter60s = tracker.retainedLeases.length;
  const settledRegionalQueriesAfter60s =
    buildTopsideDynamicQueries(topsideDynamicWindowBounds(dynamicCenter![0], dynamicCenter![1], SURVIVAL_WORLD_SIZE)).queryCount
    + tracker.totalQueryCount();

  // Walk 30 tiles so a retained lease exists, then teleport 250 tiles across the island.
  for (let step = 1; step <= 30; step += 1) {
    const x = startX + stepsTaken + step;
    nowMs += 160;
    tracker.notePlayerTile(x, y, nowMs, SURVIVAL_WORLD_SIZE);
    const prevStaticCenter = tracker.active === null
      ? null
      : ([tracker.active.window.centerX, tracker.active.window.centerY] as const);
    if (outsideCenterDeadband(prevStaticCenter, x, y, TOPSIDE_STATIC_DEADBAND_TILES)) {
      const win = topsideStaticWindowBounds(x, y, SURVIVAL_WORLD_SIZE);
      totalUnsubscribes += tracker.promoteActive(
        {
          window: win,
          definitionKey: `space:${TOPSIDE_SPACE_ID}`,
          queryCount: TOPSIDE_STATIC_TOTAL_QUERIES,
          handle: nextHandleId++,
        },
        [x, y],
        nowMs,
        false,
        SURVIVAL_WORLD_SIZE,
      ).length;
    }
  }
  const teleportDest: readonly [number, number] = [260, 260];
  const prevBeforeTeleport = tracker.active === null
    ? null
    : ([tracker.active.window.centerX, tracker.active.window.centerY] as const);
  const teleportEvicted = tracker.promoteActive(
    {
      window: topsideStaticWindowBounds(teleportDest[0], teleportDest[1], SURVIVAL_WORLD_SIZE),
      definitionKey: `space:${TOPSIDE_SPACE_ID}`,
      queryCount: TOPSIDE_STATIC_TOTAL_QUERIES,
      handle: nextHandleId,
    },
    teleportDest,
    nowMs + 100,
    isTopsideTeleport(prevBeforeTeleport, teleportDest),
    SURVIVAL_WORLD_SIZE,
  );
  const elapsedCpuMs = Number((performance.now() - startCpu).toFixed(3));

  return {
    sightRadiusTiles: TOPSIDE_SIGHT_RADIUS_TILES,
    dynamicRadiusTiles: dynamicWindow.tileBounds.maxX - dynamicWindow.centerX,
    staticRadiusTiles: staticWindow.tileBounds.maxX - staticWindow.centerX,
    staticRetentionMaxMs: TOPSIDE_STATIC_RETENTION_MAX_MS,
    maxRetainedStaticLeases: TOPSIDE_MAX_RETAINED_STATIC_LEASES,
    viewports,
    walkAndExpiry: {
      stepsTaken,
      distanceTiles: stepsTaken,
      dynamicHandovers,
      staticHandovers,
      peakRetainedLeases,
      peakRegionalQueries,
      settledRetainedLeasesAfter60s,
      settledRegionalQueriesAfter60s,
      totalUnsubscribes,
      teleportEvictedLeases: teleportEvicted.length,
      elapsedCpuMs,
    },
  };
}

export function formatTopsideFogBenchmark(report: TopsideFogBenchmarkReport): string {
  const lines: string[] = [
    `Topside Exploration Fog Network Benchmark (sight=${report.sightRadiusTiles}t, dynamic=${report.dynamicRadiusTiles}t, static=${report.staticRadiusTiles}t, retention<=${report.staticRetentionMaxMs / 1000}s, cap=${report.maxRetainedStaticLeases})`,
    '',
    '| Viewport | Legacy Chunks | Fog Dyn Chunks | Dyn Area Δ | Static Area Δ | Moving Rows (Legacy→Fog) | Static Rows (Legacy→Fog) | Portals (L→F) | Fishing (L→F) | Queries (L→F) |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ];
  for (const row of report.viewports) {
    lines.push(
      `| ${row.label} | ${row.legacyChunks} | ${row.fogDynamicChunks} | -${row.dynamicAreaReductionPct}% | -${row.staticAreaReductionPct}% | ${row.legacyMovingRows}→${row.fogMovingRows} (-${row.movingRowReductionPct}%) | ${row.legacyStaticRows}→${row.fogStaticRows} (-${row.staticRowReductionPct}%) | ${row.legacyPortalRows}→${row.fogPortalRows} | ${row.legacyFishingRows}→${row.fogFishingRows} | ${row.legacyGlobalAndRegionalQueries}→${row.fogGlobalAndRegionalQueries} |`,
    );
  }
  const w = report.walkAndExpiry;
  lines.push(
    '',
    `200-tile sprint + 60s stationary expiry + teleport: dynamicHandovers=${w.dynamicHandovers}, staticHandovers=${w.staticHandovers}, peakRetainedLeases=${w.peakRetainedLeases} (cap ${report.maxRetainedStaticLeases}), peakRegionalQueries=${w.peakRegionalQueries}, after60sStationary={leases:${w.settledRetainedLeasesAfter60s}, regionalQueries:${w.settledRegionalQueriesAfter60s}}, teleportEvicted=${w.teleportEvictedLeases}, cpu=${w.elapsedCpuMs}ms`,
  );
  return lines.join('\n');
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('topside-fog-benchmark.ts')) {
  console.log(formatTopsideFogBenchmark(runTopsideFogBenchmark()));
}
