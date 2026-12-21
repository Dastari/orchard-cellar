/* global window, document, requestAnimationFrame, performance, fetch, PerformanceObserver */
/**
 * Browser-side gameplay benchmark harness for `scripts/profile-gpu.mjs`.
 *
 * Exercises the actual gameplay rendering, lighting, culling, scrolling, and
 * exploration fog stack across Cinderwake and Willowharbour using either the
 * offline `live-map.json` archive or the native island scene fixtures.
 */
import {
  AUTHORITY_TICKS_PER_DAY,
  bootstrapContentRegistry,
  terrainDocumentForMapV3,
} from '@orchard/sim';
import {
  loadGeneratedAsset,
  loadGeneratedAssetRegistry,
  renderOperationCounters,
  resetRenderOperationCounters,
} from '@orchard/ui';
import { loadMapEditorArt } from '../packages/engine/src/overworld-art.js';
import { UnifiedRenderer } from '../packages/engine/src/renderer.js';
import { GroundChunkCache } from '../packages/engine/src/ground-cache.js';
import { drawAnimatedTerrain } from '../packages/engine/src/animated-terrain.js';
import { terrainArrayForMapDocument } from '../packages/engine/src/editor-terrain.js';
import { enqueueRaisedTerrainDepth } from '../packages/engine/src/raised-terrain-depth.js';
import {
  enqueueMapObjects,
  preloadMapObjectAssets,
  mapObjectAssetsReady,
  mapObjectPointLights,
  mapObjectLightOccluders,
  mapObjectLightFrameKey,
} from '../packages/engine/src/map-object-presentation.js';
import { TERRAIN_ARRAY_MAP_OBJECT_SAMPLER } from '../packages/engine/src/terrain-array-map-object-sampler.js';
import { projectPointLightToTerrain } from '../packages/engine/src/light-projection.js';
import { createLightOcclusionMap } from '../packages/engine/src/light-occlusion.js';
import { celestialLightingAtTick } from '../packages/engine/src/celestial-lighting.js';
import { CAMPFIRE_LIGHT_RADIUS_TILES, TileLightmap } from '../packages/engine/src/lighting.js';
import { setGroundLightSource } from '../packages/engine/src/ground-light-source.js';
import { cameraAxisOffset, visibleWorldBounds, worldPointVisible } from '../packages/engine/src/camera.js';
import {
  terrainBaseDatum,
  terrainElevationAtWorldFoot,
  terrainMaximumElevation,
  terrainMinimumElevation,
  terrainProjectedDepthAtFoot,
  terrainProjectedDepthForElevation,
  terrainProjectedElevationAtFoot,
  terrainProjectedSortOffset,
  terrainProjectedWorldYAtFoot,
  terrainVisualProjectionRowsPerLevel,
} from '../packages/engine/src/terrain-sampling.js';
import { WebGLGpuTimer } from '../packages/engine/src/webgl/gpu-timer.js';
import { GameplayCelestialPass } from '../packages/client/src/gameplay-celestial-pass.js';
import { snapGameplayCamera } from '../packages/client/src/gameplay-camera.js';
import { createGameplayPainter, sortGameplayWorldDepthItems } from '../packages/client/src/gameplay-painter.js';
import { Exploration, sightCircle, visibleGround } from '../packages/client/src/exploration.js';
import { installRenderCanvasProbe } from '../packages/client/src/render-canvas-probe.js';
import { createNativeIslandRenderer } from './native-island-preview/core.js';
import { cinderwakeDesign, willowharbourDesign } from './native-island-scenes.js';

const registry = bootstrapContentRegistry();
const art = await loadMapEditorArt(undefined, undefined, registry);
const displayCanvas = document.querySelector('canvas');
const renderer = new UnifiedRenderer(displayCanvas);
installRenderCanvasProbe();

// Empty keyed-store stub matching OverworldView['homesteads'] for Exploration.observe().
const emptyHomes = Object.assign([], { revision: 0 });

// Pre-built live-map cache so Cinderwake and Willowharbour share one 832x832 parse.
let cachedLiveMap = null;
const nativeCache = new Map();

// Focal coordinates (tile units) and smooth scroll amplitudes (world pixels)
// chosen on dense, realistic gameplay regions of each island.
const LIVE_MAP_ISLANDS = {
  cinderwake: {
    id: 'cinderwake',
    label: 'Cinderwake (live-map summit & ascent)',
    region: { minX: 608, minY: 48, maxX: 799, maxY: 239 },
    anchorTileX: 724,
    anchorTileY: 132,
    scrollRadiusX: 192,
    scrollRadiusY: 96,
  },
  willowharbour: {
    id: 'willowharbour',
    label: 'Willowharbour (live-map town & coves)',
    region: { minX: 64, minY: 320, maxX: 223, maxY: 479 },
    anchorTileX: 156,
    anchorTileY: 396,
    scrollRadiusX: 176,
    scrollRadiusY: 88,
  },
};

function computeProjectionMeta(terrain) {
  const baseDatum = terrainBaseDatum(terrain);
  const minElevation = terrainMinimumElevation(terrain);
  const maxElevation = terrainMaximumElevation(terrain);
  const rowsPerLevel = terrainVisualProjectionRowsPerLevel(terrain);
  const minProjection = (minElevation - baseDatum) * rowsPerLevel * 16;
  const maxProjection = (maxElevation - baseDatum) * rowsPerLevel * 16;
  return {
    minProjection,
    maxProjection,
    margin: Math.max(Math.abs(maxProjection), Math.abs(minProjection)),
  };
}

async function loadLiveMapFixture(islandId) {
  const spec = LIVE_MAP_ISLANDS[islandId];
  if (!spec) throw new Error(`Unknown live-map island: ${islandId}`);
  if (!cachedLiveMap) {
    const response = await fetch('/fixtures/live-map.json');
    if (!response.ok) throw new Error(`Failed to fetch live-map fixture (${response.status})`);
    const records = await response.json();
    await preloadMapObjectAssets(records);
    const ready = mapObjectAssetsReady(records);
    const terrain = terrainArrayForMapDocument(terrainDocumentForMapV3(records), undefined, records, {
      includeTerrainPlaneCollision: false,
    });
    const baseOcclusion = createLightOcclusionMap(
      terrain,
      [],
      [],
      mapObjectLightOccluders(records, terrain, TERRAIN_ARRAY_MAP_OBJECT_SAMPLER, registry, 0),
      art.cliff,
    );
    cachedLiveMap = {
      records,
      terrain,
      baseOcclusion,
      assetsReady: ready,
      projectionMeta: computeProjectionMeta(terrain),
      initialFrameKey: mapObjectLightFrameKey(records, registry, 0),
    };
  }
  const regionObjects = cachedLiveMap.records.objects.filter(
    (o) =>
      o.enabled !== false &&
      o.tileX >= spec.region.minX &&
      o.tileX <= spec.region.maxX &&
      o.tileY >= spec.region.minY &&
      o.tileY <= spec.region.maxY,
  ).length;
  return {
    ...cachedLiveMap,
    islandId: spec.id,
    label: spec.label,
    sourceKind: 'live-map',
    worldPixelsX: cachedLiveMap.terrain.width * 16,
    worldPixelsY: cachedLiveMap.terrain.height * 16,
    anchorX: spec.anchorTileX * 16 + 8,
    anchorY: spec.anchorTileY * 16 + 8,
    scrollRadiusX: spec.scrollRadiusX,
    scrollRadiusY: spec.scrollRadiusY,
    fallbackEmitters: [],
    totalObjects: cachedLiveMap.records.objects.length,
    islandObjects: regionObjects,
  };
}

async function loadNativeFixture(islandId) {
  if (!nativeCache.has(islandId)) {
    const scene = islandId === 'willowharbour' ? willowharbourDesign() : cinderwakeDesign();
    const assets = new Map();
    await Promise.all(
      [...new Set(scene.placements.map((p) => p.asset))].map(async (name) =>
        assets.set(name, await loadGeneratedAsset(name)),
      ),
    );
    const native = createNativeIslandRenderer(
      art,
      assets,
      String((await loadGeneratedAssetRegistry()).revision),
    );
    const records = native.editable(scene);
    await preloadMapObjectAssets(records);
    if (!mapObjectAssetsReady(records)) throw new Error('Incomplete native object atlas');
    const terrain = terrainArrayForMapDocument(terrainDocumentForMapV3(records), undefined, records, {
      includeTerrainPlaneCollision: false,
    });
    const baseOcclusion = createLightOcclusionMap(
      terrain,
      [],
      [],
      mapObjectLightOccluders(records, terrain, TERRAIN_ARRAY_MAP_OBJECT_SAMPLER, registry, 0),
      art.cliff,
    );
    const view = scene.views[0];
    nativeCache.set(islandId, {
      records,
      terrain,
      baseOcclusion,
      assetsReady: true,
      projectionMeta: computeProjectionMeta(terrain),
      initialFrameKey: mapObjectLightFrameKey(records, registry, 0),
      islandId: scene.id,
      label: `${scene.id} (native fixture)`,
      sourceKind: 'native',
      worldPixelsX: terrain.width * 16,
      worldPixelsY: terrain.height * 16,
      anchorX: view.x + view.width / 2,
      anchorY: view.y + view.height / 2,
      scrollRadiusX: Math.min(128, Math.max(48, Math.floor(view.width * 0.22))),
      scrollRadiusY: Math.min(64, Math.max(32, Math.floor(view.height * 0.16))),
      fallbackEmitters: native.emitters(scene),
      totalObjects: records.objects.length,
      islandObjects: records.objects.length,
    });
  }
  return nativeCache.get(islandId);
}

let activeFixture = null;
let activeRunner = null;

function createMovingActorCasters(localX, localY, i, terrain, mapper) {
  const casters = [];
  const positions = [
    { owner: 'bench:player', x: localX, y: localY },
    { owner: 'bench:npc-1', x: localX + 48 * Math.cos(i / 28), y: localY + 28 * Math.sin(i / 28) },
    { owner: 'bench:npc-2', x: localX - 64 + 24 * Math.sin(i / 35), y: localY - 36 + 18 * Math.cos(i / 35) },
    { owner: 'bench:npc-3', x: localX + 72 + 20 * Math.sin(i / 41), y: localY + 44 + 16 * Math.cos(i / 41) },
    { owner: 'bench:npc-4', x: localX - 32 + 30 * Math.cos(i / 23), y: localY + 56 + 14 * Math.sin(i / 23) },
  ];
  for (const pos of positions) {
    const level = terrainElevationAtWorldFoot(terrain, pos.x, pos.y);
    casters.push({
      owner: pos.owner,
      worldX: pos.x,
      worldY: mapper.logicalY(pos.y, level),
      baseHeightSubunits: mapper.heightAtLevel(level),
      heightSubunits: 6,
      contact: true,
      footprint: { left: -5, right: 5, top: -3, bottom: 2 },
    });
  }
  return casters;
}

window.setupIsland = async function ({
  islandId,
  source = 'live-map',
  viewportWidth = 1920,
  viewportHeight = 1080,
  zoom = 2,
  worldScale = 'native',
}) {
  displayCanvas.style.width = `${viewportWidth}px`;
  displayCanvas.style.height = `${viewportHeight}px`;
  renderer.setWorldScale(worldScale);
  renderer.resize(viewportWidth, viewportHeight, 1);
  const clampedZoom = Math.max(renderer.minimumZoom(832 * 16), zoom);
  activeFixture =
    source === 'live-map' ? await loadLiveMapFixture(islandId) : await loadNativeFixture(islandId);

  const { records, terrain, projectionMeta, fallbackEmitters } = activeFixture;
  const groundCache = new GroundChunkCache();
  const lightmap = new TileLightmap();
  const celestialPass = new GameplayCelestialPass();
  let occlusion = activeFixture.baseOcclusion;
  let frameKey = activeFixture.initialFrameKey;
  let authoredInvalidations = 0;

  // Start at summer dusk (~18:08) so sun directional shadows, authored streetlamps,
  // animated beacons/lava, and flickering flame lights are ALL simultaneously active.
  const baseDayTick = Math.floor(AUTHORITY_TICKS_PER_DAY * 45.506);

  const projectionAt = (worldX, worldFootY) => terrainProjectedDepthAtFoot(terrain, worldX, worldFootY);
  const projectionFromElevation = (elevation) => terrainProjectedDepthForElevation(terrain, elevation);

  let explored = new Exploration(terrain.width, terrain.height);

  function resetExploration(seedX, seedY) {
    explored = new Exploration(terrain.width, terrain.height);
    // Pre-explore a small patch around the anchor so both explored-fog and unexplored-void render.
    explored.observe({ x: seedX / 16, y: seedY / 16 }, terrain, records, emptyHomes);
    explored.observe({ x: (seedX - 112) / 16, y: seedY / 16 }, terrain, records, emptyHomes);
  }

  function stepFrame(i, { moving, fog }) {
    resetRenderOperationCounters();
    const frameStart = performance.now();
    const timeMs = (i * 1000) / 60;
    const calendarTick = BigInt(baseDayTick + Math.floor(i / 3));
    const fractionalTick = (i % 3) / 3;

    const dx = moving ? Math.round(activeFixture.scrollRadiusX * Math.sin(i / 38)) : 0;
    const dy = moving ? Math.round(activeFixture.scrollRadiusY * Math.sin(i / 24)) : 0;
    const localX = activeFixture.anchorX + dx;
    const localY = activeFixture.anchorY + dy;
    const projectedLocalY = terrainProjectedWorldYAtFoot(terrain, localX, localY);

    const frame = renderer.beginWorld(clampedZoom);
    const ctx = frame.world;
    const scale = frame.layout.integerScale;
    const viewW = frame.layout.width / scale;
    const viewH = frame.layout.height / scale;
    const cameraX = snapGameplayCamera(
      cameraAxisOffset(localX, viewW, activeFixture.worldPixelsX),
      scale,
    );
    const cameraY = snapGameplayCamera(
      cameraAxisOffset(projectedLocalY, viewH, activeFixture.worldPixelsY),
      scale,
    );

    // 1. Exploration fog observation + sight crop (actual overworld-main.ts path)
    const tExploreStart = performance.now();
    let sightCrop = null;
    if (fog) {
      explored.observe({ x: localX / 16, y: localY / 16 }, terrain, records, emptyHomes);
      sightCrop = visibleGround(
        cameraX,
        cameraY,
        frame.layout.width,
        frame.layout.height,
        scale,
        localX,
        projectedLocalY,
      );
    }
    const explorationObserveMs = performance.now() - tExploreStart;

    const cropLeft = cameraX + (sightCrop?.left ?? 0) / scale;
    const cropTop = cameraY + (sightCrop?.top ?? 0) / scale;
    const cropWidth = sightCrop?.width ?? frame.layout.width;
    const cropHeight = sightCrop?.height ?? frame.layout.height;
    const visible = visibleWorldBounds(
      cropLeft,
      cropTop,
      cropWidth,
      cropHeight,
      scale,
      Math.max(64, projectionMeta.margin),
    );
    const lightVisible = visibleWorldBounds(
      cropLeft,
      cropTop,
      cropWidth,
      cropHeight,
      scale,
      (CAMPFIRE_LIGHT_RADIUS_TILES + 1) * 16,
    );

    // 2. Animated sky, authored lights, flickering flames, and animated occluders
    const tLightsStart = performance.now();
    const sky = celestialLightingAtTick(calendarTick, 0.2, fractionalTick);
    const nextKey = mapObjectLightFrameKey(records, registry, timeMs);
    if (frameKey !== nextKey) {
      const authored = mapObjectLightOccluders(
        records,
        terrain,
        TERRAIN_ARRAY_MAP_OBJECT_SAMPLER,
        registry,
        timeMs,
      );
      occlusion = createLightOcclusionMap(terrain, [], [], authored, art.cliff, occlusion);
      frameKey = nextKey;
      authoredInvalidations++;
    }
    const lights = mapObjectPointLights(records, registry, calendarTick, false, lightVisible).map(
      (light) =>
        projectPointLightToTerrain(
          light,
          terrain,
          projectionAt,
          light.receiverDirectionWorldY,
          light.terrainContactX,
        ),
    );
    if (!lights.length && fallbackEmitters.length) {
      for (const emitter of fallbackEmitters) {
        if (worldPointVisible(emitter.worldX, emitter.worldY, lightVisible)) lights.push(emitter);
      }
    }
    const playerElev = terrainElevationAtWorldFoot(terrain, localX, localY);
    lights.push(
      {
        worldX: localX,
        worldY: projectedLocalY,
        radiusTiles: 7.2 + 0.35 * Math.sin(i / 4),
        color: { r: 255, g: 165, b: 78 },
        strengthPerMille: 880 + Math.round(90 * Math.sin(i / 5)),
        profile: 'flame',
        elevationLayer: playerElev,
      },
      {
        worldX: localX + Math.round(48 * Math.cos(i / 28)),
        worldY: projectedLocalY + Math.round(28 * Math.sin(i / 28)),
        radiusTiles: 5.5 + 0.25 * Math.cos(i / 6),
        color: { r: 255, g: 188, b: 96 },
        strengthPerMille: 840 + Math.round(70 * Math.cos(i / 7)),
        profile: 'flame',
        elevationLayer: playerElev,
      },
    );
    const lightsAndOcclusionMs = performance.now() - tLightsStart;

    // 3. TileLightmap solve (bounded guard-band flooding & occlusion raster)
    const tLightmapStart = performance.now();
    lightmap.prepare(
      terrain,
      cameraX,
      cameraY,
      scale,
      frame.layout.width,
      frame.layout.height,
      sky.diffuse,
      lights,
      occlusion,
      'unified',
      true,
    );
    const lightmapPrepareMs = performance.now() - tLightmapStart;

    // 4. Celestial directional shadow pass & moving actor casters
    const tCelestialStart = performance.now();
    const movingCasters = celestialPass.renderer
      ? createMovingActorCasters(localX, localY, i, terrain, celestialPass.renderer.mapper)
      : [];
    celestialPass.prepare(
      terrain,
      occlusion,
      movingCasters,
      sky,
      lightmap,
      cameraX,
      cameraY,
      viewW,
      viewH,
      projectionMeta.margin,
      frameKey,
      false,
    );
    const worldLighting = celestialPass.renderer;
    setGroundLightSource(ctx, (source, x, y, level) => worldLighting.groundSource(source, x, y, level));
    const celestialPrepareMs = performance.now() - tCelestialStart;

    // 5. Ground chunk cache + animated water/grass/waterfalls (cropped to sight disk)
    const tGroundStart = performance.now();
    let groundDraws = 0;
    let animatedTerrainDraws = 0;
    if (sightCrop) {
      ctx.save();
      ctx.translate(sightCrop.left, sightCrop.top);
    }
    try {
      if (cropWidth > 0 && cropHeight > 0) {
        groundDraws = groundCache.draw(
          ctx,
          art,
          terrain,
          cropLeft,
          cropTop,
          scale,
          cropWidth,
          cropHeight,
        );
        animatedTerrainDraws = drawAnimatedTerrain(
          ctx,
          art,
          terrain,
          cropLeft,
          cropTop,
          scale,
          cropWidth / scale,
          cropHeight / scale,
          timeMs,
          0.35,
          1,
        );
      }
    } finally {
      if (sightCrop) ctx.restore();
    }
    const groundAndAnimatedMs = performance.now() - tGroundStart;

    // 6. Ground lighting composite + flame halos
    const tGroundLightStart = performance.now();
    worldLighting.compositeGround(ctx, scale);
    worldLighting.compositeFlameGlows(ctx, lights, scale);
    const groundLightingMs = performance.now() - tGroundLightStart;

    // 7. Gameplay painter build: raised terrain depth + spatially culled map objects
    const tPainterBuildStart = performance.now();
    const painter = createGameplayPainter({
      terrain,
      context: ctx,
      scale,
      seasonalDynamic: true,
      projectionAt,
      projectionFromElevation,
      drawWorldReceiver: (x, y, draw, face = 'south') =>
        worldLighting.drawReceiver(ctx, x, y, terrainElevationAtWorldFoot(terrain, x, y), face, draw),
    });
    const localCutawayElevation = terrainProjectedElevationAtFoot(terrain, localX, localY);
    const visibleCircle = fog ? sightCircle(localX, projectedLocalY, scale) : undefined;
    enqueueRaisedTerrainDepth(
      painter.worldDepthItems,
      ctx,
      art,
      terrain,
      groundCache,
      cameraX,
      cameraY,
      scale,
      viewW,
      viewH,
      {
        worldX: localX,
        projectedFootY: projectedLocalY,
        depth: {
          footY: projectedLocalY,
          depthOffset: terrainProjectedSortOffset(localCutawayElevation),
          elevationLayer: Math.ceil(Math.max(0, localCutawayElevation - 0.001)),
          depthPhase: 'entity',
          tie: 'player:bench',
        },
      },
      (x, y, level, face, draw) => worldLighting.drawReceiver(ctx, x, y, level, face, draw),
      sightCrop ? visibleWorldBounds(cropLeft, cropTop, cropWidth, cropHeight, scale, 0) : undefined,
      visibleCircle,
    );
    const mapObjectItems = enqueueMapObjects(records, {
      connectionDocument: records,
      context: ctx,
      viewport: frame.layout,
      visibleBounds: visible,
      visibleCircle,
      projectionAt,
      projectionRange: { min: projectionMeta.minProjection, max: projectionMeta.maxProjection },
      cameraX,
      cameraY,
      scale,
      timeMs,
      calendarTick,
      materializedStreetlamps: true,
      contentRegistry: registry,
      visible: (worldX, worldY) => worldPointVisible(worldX, worldY, visible),
      enqueue: (worldX, worldFootY, item) => painter.enqueueWorldDepth(worldX, worldFootY, item),
    });
    const painterBuildMs = performance.now() - tPainterBuildStart;

    // 8. Depth sort + draw queue
    const tSortStart = performance.now();
    const sorted = sortGameplayWorldDepthItems(painter.worldDepthItems);
    const painterSortMs = performance.now() - tSortStart;

    const tDrawStart = performance.now();
    for (let k = 0; k < sorted.length; k++) sorted[k].draw();
    const painterDrawMs = performance.now() - tDrawStart;

    // 9. Exploration fog overlay (screen-space masked fog blit)
    const tFogStart = performance.now();
    if (fog) {
      explored.draw(
        ctx,
        cameraX,
        cameraY,
        frame.layout.width,
        frame.layout.height,
        scale,
        localX,
        projectedLocalY,
      );
    }
    const explorationFogMs = performance.now() - tFogStart;

    // 10. Final world composite to display canvas
    const tCompositeStart = performance.now();
    renderer.compositeWorld();
    const worldCompositeMs = performance.now() - tCompositeStart;

    const totalMs = performance.now() - frameStart;
    const totalPixels = Math.max(1, frame.layout.width * frame.layout.height);
    const cropPixels = sightCrop ? sightCrop.width * sightCrop.height : totalPixels;
    const lightsFlame = lights.reduce((n, l) => n + (l.profile === 'flame' ? 1 : 0), 0);

    return {
      totalMs,
      stages: {
        explorationObserve: explorationObserveMs,
        lightsAndOcclusion: lightsAndOcclusionMs,
        lightmapPrepare: lightmapPrepareMs,
        lightmapBoundsResize: lightmap.boundsResizeMs,
        lightmapRasterize: lightmap.rasterizeMs,
        lightmapFlood: lightmap.floodMs,
        lightmapMerge: lightmap.mergeMs,
        lightmapUpload: lightmap.uploadMs,
        lightmapReceiver: lightmap.receiverMs,
        celestialPrepare: celestialPrepareMs,
        groundAndAnimated: groundAndAnimatedMs,
        groundLighting: groundLightingMs,
        worldLightingMerge: worldLighting.mergeMs,
        worldLightingUpload: worldLighting.uploadMs,
        worldLightingReceiver: worldLighting.receiverMs,
        painterBuild: painterBuildMs,
        painterSort: painterSortMs,
        painterDraw: painterDrawMs,
        explorationFog: explorationFogMs,
        worldComposite: worldCompositeMs,
      },
      work: {
        groundDraws,
        animatedTerrainDraws,
        mapObjectItems,
        depthQueueItems: sorted.length,
        lightsTotal: lights.length,
        lightsFlame,
        staticCasters: worldLighting.scene.diagnostics.staticCasters,
        movingCasters: movingCasters.length,
        sightCropActive: sightCrop !== null ? 1 : 0,
        sightCropAreaRatio: +(cropPixels / totalPixels).toFixed(3),
        floodTexelsVisited: lightmap.floodTexelsVisited,
      },
      counters: { ...renderOperationCounters },
    };
  }

  activeRunner = {
    resetScenario(fog) {
      if (fog) resetExploration(activeFixture.anchorX, activeFixture.anchorY);
      celestialPass.clearStatic();
      authoredInvalidations = 0;
    },
    stepFrame,
    snapshotTotals() {
      const diag = celestialPass.renderer?.scene.diagnostics ?? {};
      return {
        authoredInvalidations,
        lightmapFieldRebuilds: lightmap.fieldRebuilds,
        staticCoverageBuilds: diag.staticCoverageBuilds ?? 0,
        movingCoverageBlits: diag.movingCoverageBlits ?? 0,
        movingCastersBlitted: diag.movingCastersBlitted ?? 0,
        rgbMerges: diag.rgbMerges ?? 0,
        stampLayouts: diag.stampLayouts ?? 0,
        geometrySwaps: diag.geometrySwaps ?? 0,
        geometryFadeSteps: diag.geometryFadeSteps ?? 0,
        explorationRevision: explored.revision,
        retainedLightingBytes: celestialPass.renderer?.bytes ?? 0,
      };
    },
    capturePng(i, opts) {
      stepFrame(i, opts);
      return displayCanvas.toDataURL();
    },
    dispose() {
      celestialPass.resetRenderer();
      lightmap.reset();
    },
  };

  const probeFrame = renderer.beginWorld(clampedZoom);
  renderer.compositeWorld();
  return {
    islandId: activeFixture.islandId,
    label: activeFixture.label,
    sourceKind: activeFixture.sourceKind,
    totalObjects: activeFixture.totalObjects,
    islandObjects: activeFixture.islandObjects,
    assetsReady: activeFixture.assetsReady,
    terrainWidth: terrain.width,
    terrainHeight: terrain.height,
    viewportWidth,
    viewportHeight,
    activeLayoutWidth: probeFrame.layout.width,
    activeLayoutHeight: probeFrame.layout.height,
    integerScale: probeFrame.layout.integerScale,
    worldPassWidth: renderer.worldWidth,
    worldPassHeight: renderer.worldHeight,
    zoom: clampedZoom,
    worldScale,
  };
};

window.runScenario = async function ({ moving, fog, warmup = 20, count = 120 }) {
  if (!activeRunner) throw new Error('Call setupIsland before runScenario');
  activeRunner.resetScenario(fog);

  for (let w = 0; w < warmup; w++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    activeRunner.stepFrame(w, { moving, fog });
  }

  // Rewind to frame 0 for deterministic camera path; reset exploration for fog scenarios.
  if (fog) activeRunner.resetScenario(true);
  activeRunner.stepFrame(0, { moving, fog });

  const longTasks = [];
  const longTasksSupported =
    typeof PerformanceObserver !== 'undefined' &&
    Array.isArray(PerformanceObserver.supportedEntryTypes) &&
    PerformanceObserver.supportedEntryTypes.includes('longtask');
  let observer = null;
  let sampleStart = Infinity;
  let sampleEnd = Infinity;
  if (longTasksSupported) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.startTime >= sampleStart && entry.startTime <= sampleEnd) {
          longTasks.push(entry.duration);
        }
      }
    });
    observer.observe({ type: 'longtask' });
  }

  const startTotals = activeRunner.snapshotTotals();
  const times = [];
  const costs = [];
  const stageSeries = {};
  const workSeries = {};
  const counterTotals = {};

  try {
    for (let i = 0; i <= count; i++) {
      const ts = await new Promise((resolve) => requestAnimationFrame(resolve));
      times.push(ts);
      if (i === 0) sampleStart = performance.now();
      if (i === count) {
        sampleEnd = performance.now();
        break;
      }
      const res = activeRunner.stepFrame(i, { moving, fog });
      costs.push(res.totalMs);
      for (const [k, v] of Object.entries(res.stages)) {
        (stageSeries[k] ??= []).push(v);
      }
      for (const [k, v] of Object.entries(res.work)) {
        (workSeries[k] ??= []).push(v);
      }
      for (const [k, v] of Object.entries(res.counters)) {
        counterTotals[k] = (counterTotals[k] ?? 0) + v;
      }
    }
  } finally {
    observer?.disconnect();
  }

  const endTotals = activeRunner.snapshotTotals();
  const intervals = times.slice(1).map((t, idx) => t - times[idx]);
  const deltaTotals = {
    authoredInvalidations: endTotals.authoredInvalidations - startTotals.authoredInvalidations,
    lightmapFieldRebuilds: endTotals.lightmapFieldRebuilds - startTotals.lightmapFieldRebuilds,
    staticCoverageBuilds: endTotals.staticCoverageBuilds - startTotals.staticCoverageBuilds,
    movingCoverageBlits: endTotals.movingCoverageBlits - startTotals.movingCoverageBlits,
    movingCastersBlitted: endTotals.movingCastersBlitted - startTotals.movingCastersBlitted,
    rgbMerges: endTotals.rgbMerges - startTotals.rgbMerges,
    stampLayouts: endTotals.stampLayouts - startTotals.stampLayouts,
    geometrySwaps: endTotals.geometrySwaps - startTotals.geometrySwaps,
    geometryFadeSteps: endTotals.geometryFadeSteps - startTotals.geometryFadeSteps,
    explorationRevisions: endTotals.explorationRevision - startTotals.explorationRevision,
    retainedLightingBytes: endTotals.retainedLightingBytes,
    renderOperationCountersTotal: counterTotals,
  };

  return {
    intervals,
    costs,
    stageSeries,
    workSeries,
    deltaTotals,
    longTasksSupported,
    longTasks,
  };
};

window.runFramesOnly = async function ({ moving, fog, count = 45 }) {
  if (!activeRunner) throw new Error('Call setupIsland before runFramesOnly');
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    activeRunner.stepFrame(i, { moving, fog });
  }
  return count;
};

window.captureScenarioPng = function ({ i, moving, fog }) {
  if (!activeRunner) throw new Error('Call setupIsland before captureScenarioPng');
  return activeRunner.capturePng(i, { moving, fog });
};

/**
 * Isolated WebGL2 EXT_disjoint_timer_query_webgl2 verification pass.
 * Only called by the driver when hardware GPU verification succeeded AND the
 * extension is genuinely supported on hardware (never on SwiftShader/software).
 */
window.sampleWebglGpuTimer = async function ({ frames = 30, width = 1280, height = 720 } = {}) {
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = width;
  probeCanvas.height = height;
  const gl = probeCanvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return { supported: false, reason: 'webgl2_context_unavailable' };
  const timer = new WebGLGpuTimer(gl);
  if (!timer.diagnostics.gpuTimingAvailable) {
    timer.dispose();
    probeCanvas.width = probeCanvas.height = 0;
    return { supported: false, reason: 'ext_disjoint_timer_query_webgl2_unavailable' };
  }
  const samples = [];
  let lastCompleted = 0;
  try {
    for (let i = 0; i < frames + 8; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      timer.begin();
      gl.viewport(0, 0, width, height);
      gl.clearColor((i % 16) / 16, 0.25, 0.4, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      timer.end();
      const d = timer.diagnostics;
      if (d.gpuCompletedSamples > lastCompleted && d.gpuTimeMs !== null) {
        samples.push(d.gpuTimeMs);
        lastCompleted = d.gpuCompletedSamples;
      }
    }
    const finalDiag = timer.diagnostics;
    return {
      supported: true,
      samples,
      completedSamples: finalDiag.gpuCompletedSamples,
      disjointSamples: finalDiag.gpuDisjointSamples,
    };
  } finally {
    timer.dispose();
    probeCanvas.width = probeCanvas.height = 0;
  }
};
