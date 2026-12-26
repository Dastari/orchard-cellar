/* global window, document, requestAnimationFrame, performance, fetch, PerformanceObserver, ImageData, createImageBitmap */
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
  setWorldArtBudget,
  worldArtDiagnostics,
  worldArtVersion,
  worldAtlasVariants,
} from '@orchard/ui';
import { drawOverworldMerchant, loadMapEditorArt } from '../packages/engine/src/overworld-art.js';
import { setWorldAssetPresentation } from '../packages/engine/src/world-asset-presentation.js';
import { UnifiedRenderer } from '../packages/engine/src/renderer.js';
import { GroundChunkCache } from '../packages/engine/src/ground-cache.js';
import { groundPictureArrived, isGroundPicture, isSeaPicture, seaPaintedAt, setGroundPictures, setSeaPictures, terrainPictureKey } from '../packages/engine/src/ground-pictures.js';
import { isWallPicture, underPaintedFall, underPaintedLand } from '../packages/engine/src/wall-pictures.js';
import { SeaWaves } from '../packages/engine/src/sea-waves.js';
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
import { BasicObjectLight } from '../packages/engine/src/basic-object-light.js';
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
  terrainContactWorldYForPlayer,
} from '../packages/engine/src/terrain-sampling.js';
import { CanvasWorldPassBackend } from '../packages/engine/src/world-pass-canvas.js';
import { WebGLWorldPassBackend } from '../packages/engine/src/webgl/world-pass-webgl.js';
import { WebGLGpuTimer } from '../packages/engine/src/webgl/gpu-timer.js';
import { GameplayCelestialPass } from '../packages/client/src/gameplay-celestial-pass.js';
import {
  drawEnemyAttackTelegraph,
  drawOutdoorSummonMark,
  drawPlayerDefenseCue,
  drawWardenCrest,
} from '../packages/engine/src/combat-telegraph.js';
import { drawFishingLine } from '../packages/engine/src/fishing-line.js';
import {
  createTerrainCutawayMask,
  drawWithTerrainCutaway,
  terrainLevelsOver,
} from '../packages/engine/src/terrain-cutaway.js';
import { lookSheets, wardrobeArt } from '@orchard/ui/wardrobe';
import { carriedPointLight } from '../packages/client/src/carried-light.js';
import { guardLanterns } from '../packages/sim/src/town-law.js';
import { drawWorldResident, lanternLook, npcLook, warmResidentSheets } from '../packages/client/src/gameplay-residents.js';
import { loadAuthoredNpcArt } from '../packages/engine/src/authored-npc-art.js';
import { snapGameplayCamera } from '../packages/client/src/gameplay-camera.js';
import { deckLayer } from '../packages/sim/src/deck.js';
import { deckFloorItems, deckShadeItems, deckView, pieceOnDeck } from '../packages/engine/src/deck-view.js';
import { createGameplayPainter, sortGameplayWorldDepthItems } from '../packages/client/src/gameplay-painter.js';
import { openCoverRoundPlayer } from '../packages/engine/src/player-cover.js';
import { Exploration, sightCircle, visibleGround } from '../packages/client/src/exploration.js';
import { installRenderCanvasProbe } from '../packages/client/src/render-canvas-probe.js';
import { buildSpaceScene, SPACE_SCENES } from './world-detail-scenes.js';
import { receiverColor } from '../packages/engine/src/receiver-frame-source.js';
import { windowHour } from '../packages/engine/src/window-lights.js';
import { enqueueWoodPictures, isWoodPicture } from '../packages/engine/src/wood-pictures.js';
import { runtimeResourceDefinition } from '../packages/sim/src/content/runtime.js';
import { resourceVisualState } from '../packages/sim/src/resource-visual-state.js';
import { drawKeptGround, enqueueKeptThings, keptLights, keptThings } from './willowharbour-village/kept-things.js';
import { createNativeIslandRenderer } from './native-island-preview/core.js';
import { cinderwakeDesign, willowharbourDesign } from './native-island-scenes.js';

let registry = bootstrapContentRegistry();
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
  farm: {
    id: 'farm',
    label: 'Willowharbour farm (live-map)',
    region: { minX: 104, minY: 424, maxX: 164, maxY: 470 },
    anchorTileX: 134,
    anchorTileY: 446,
    scrollRadiusX: 120,
    scrollRadiusY: 72,
  },
  village: {
    id: 'village',
    label: 'Willowharbour village square (live-map)',
    region: { minX: 110, minY: 370, maxX: 200, maxY: 430 },
    anchorTileX: 160,
    anchorTileY: 394,
    scrollRadiusX: 176,
    scrollRadiusY: 88,
  },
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

/** Finished pictures of the map, from a directory of `scripts/ground-pictures/paint.ts`. All are loaded before the first frame. */
let mapPictures = null;
async function loadMapPictures() {
  if (mapPictures) return mapPictures;
  const response = await fetch('/pictures/pictures.json');
  if (!response.ok) throw new Error('No pictures.json: start the harness with picturesDir');
  const list = await response.json();
  const images = new Map();
  await Promise.all([...new Set(list.flatMap((picture) => picture.images.map(({ hash }) => hash)))].map(async (hash) => {
    images.set(hash, await createImageBitmap(await (await fetch(`/pictures/${hash}.png`)).blob(), { colorSpaceConversion: 'none' }));
  }));
  const only = (test) => new Map(list.filter(test).map((picture) => [terrainPictureKey(picture.squareX, picture.squareY), picture]));
  mapPictures = { store: { image: (hash) => images.get(hash) ?? null }, maps: { groundPictures: only(isGroundPicture), wallPictures: only(isWallPicture), seaPictures: only(isSeaPicture), woodPictures: only(isWoodPicture) } };
  return mapPictures;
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
let gpuBackend = null;

/** Rooms have a fixed light and neither sun nor moon, as in the game's painter setup. */
function indoorSky(sky, ambient) {
  const dark = { intensity: 0, illumination: { r: 0, g: 0, b: 0 } };
  return { ...sky, diffuse: ambient, combined: ambient, sun: { ...sky.sun, ...dark }, moon: { ...sky.moon, ...dark } };
}

function selectBackend(kind) {
  gpuBackend = kind === 'webgl' ? new WebGLWorldPassBackend() : null;
  const failure = renderer.replaceWorldBackend(gpuBackend ?? new CanvasWorldPassBackend());
  if (failure) throw failure;
}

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
  backend = 'canvas',
  lighting = 'dynamic',
  at = null,
  artBudget = undefined,
  noon = false,
  /** Day of the calendar with its fraction, for pictures at a chosen hour. */
  day = noon ? 45.25 : 45.506,
  /** Map lamps draw and shine from the map itself, as in an offline preview. */
  mapLamps = false,
  /** What covers the player opens round them, as in the game; false leaves it closed, to compare. */
  openCover = true,
  /** Draw the finished pictures of the map; `sea: false` leaves the old water. */
  pictures = false,
  sea = true,
  wind = { x: 0, y: 1, strength: 0.35 },
  /** Also draw the woods and what the game keeps outside the map objects: fences, crops, wild trees. `rows` are the wild trees and the soil of a world. */
  kept = false,
  rows = null,
  /** Finish the drawing of the ground inside its own time, for measuring it. */
  flushGround = false,
}) {
  selectBackend(backend);
  setWorldArtBudget(artBudget);
  displayCanvas.style.width = `${viewportWidth}px`;
  displayCanvas.style.height = `${viewportHeight}px`;
  renderer.setWorldScale(worldScale);
  renderer.resize(viewportWidth, viewportHeight, 1);
  const clampedZoom = Math.max(renderer.minimumZoom(832 * 16), zoom);
  activeFixture = SPACE_SCENES.has(islandId) ? await buildSpaceScene(islandId, { registry, art, computeProjectionMeta })
    : source === 'live-map' ? await loadLiveMapFixture(islandId) : await loadNativeFixture(islandId);

  if (at) activeFixture = { ...activeFixture, anchorX: at[0] * 16, anchorY: at[1] * 16 };
  if (pictures) {
    const { store, maps: { woodPictures, ...drawn } } = await loadMapPictures(), maps = kept ? { ...drawn, woodPictures } : drawn;
    setSeaPictures(sea); setGroundPictures(store); groundPictureArrived();
    activeFixture = { ...activeFixture, terrain: { ...activeFixture.terrain, ...maps } };
  }
  const seasonal = lighting === 'dynamic';
  // The game takes baked shadows off the art when the light casts its own.
  if (seasonal && (!(await worldAtlasVariants.prepare()) || !worldAtlasVariants.commit())) {
    throw new Error(`Shadow-free pages failed: ${worldAtlasVariants.failure}`);
  }
  const basicLight = new BasicObjectLight();
  const { records, terrain, projectionMeta, fallbackEmitters } = activeFixture;
  const things = kept ? keptThings(records, registry, resourceVisualState, runtimeResourceDefinition, rows) : null;
  const groundCache = new GroundChunkCache();
  const seaWaves = new SeaWaves();
  const lightmap = new TileLightmap();
  const celestialPass = new GameplayCelestialPass();
  let occlusion = activeFixture.baseOcclusion;
  let frameKey = activeFixture.initialFrameKey;
  let authoredInvalidations = 0;

  // Start at summer dusk (~18:08) so sun directional shadows, authored streetlamps,
  // animated beacons/lava, and flickering flame lights are ALL simultaneously active.
  const baseDayTick = Math.floor(AUTHORITY_TICKS_PER_DAY * day);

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
    // A picture taken in parts keeps one camera, whatever height its middle has.
    const projectedLocalY = activeFixture.levelCamera ? localY : terrainProjectedWorldYAtFoot(terrain, localX, localY);

    const frame = renderer.beginWorld(clampedZoom);
    const ctx = frame.world;
    const scale = frame.layout.integerScale;
    setWorldAssetPresentation(ctx, seasonal ? worldAtlasVariants : undefined, seasonal ? 'omit-baked-shadow' : 'original');
    if (activeFixture.background) {
      ctx.fillStyle = activeFixture.background;
      ctx.fillRect(0, 0, frame.layout.width, frame.layout.height);
    }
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
    const outside = celestialLightingAtTick(calendarTick, 0.2, fractionalTick);
    const sky = activeFixture.ambient ? indoorSky(outside, activeFixture.ambient) : outside;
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
    if (!noon) lights.push(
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
    if (activeFixture.pointLights) lights.push(...activeFixture.pointLights(art, calendarTick));
    if (activeFixture.carriedLights) {
      const up = deckView(terrain, deckLayer(records.decks));
      for (const { light, footY, deck } of activeFixture.carriedLights(calendarTick, i)) lights.push(deck && up !== undefined
        ? projectPointLightToTerrain(light, up.terrain, (x, y) => terrainProjectedDepthAtFoot(up.terrain, x, y), footY) : projectPointLightToTerrain(light, terrain, projectionAt, footY));
    }
    if (things) lights.push(...keptLights(things).filter((light) => worldPointVisible(light.worldX, light.worldY, lightVisible)).map((light) => projectPointLightToTerrain(light, terrain, projectionAt, light.receiverDirectionWorldY)));
    const lightsAndOcclusionMs = performance.now() - tLightsStart;

    // 3. TileLightmap solve (bounded guard-band flooding & occlusion raster)
    const tLightmapStart = performance.now();
    if (lighting !== 'basic') {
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
        seasonal ? 'unified' : 'classic',
        seasonal,
      );
    }
    const lightmapPrepareMs = performance.now() - tLightmapStart;

    // 4. Celestial directional shadow pass & moving actor casters
    const tCelestialStart = performance.now();
    const movingCasters = celestialPass.renderer && !mapLamps
      ? createMovingActorCasters(localX, localY, i, terrain, celestialPass.renderer.mapper)
      : [];
    if (seasonal) {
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
    }
    const worldLighting = seasonal ? celestialPass.renderer : undefined;
    setGroundLightSource(
      ctx,
      worldLighting && ((source, x, y, level) => worldLighting.groundSource(source, x, y, level)),
    );
    const drawReceiver = worldLighting
      ? (x, y, level, face, draw) => worldLighting.drawReceiver(ctx, x, y, level, face, draw)
      : (_x, _y, _level, _face, draw) => draw();
    const celestialPrepareMs = performance.now() - tCelestialStart;

    // 5. Ground chunk cache + animated water/grass/waterfalls (cropped to sight disk)
    if (flushGround) ctx.getImageData(0, 0, 1, 1);
    const tGroundStart = performance.now();
    let groundDraws = 0;
    let animatedTerrainDraws = 0;
    if (sightCrop) {
      ctx.save();
      ctx.translate(sightCrop.left, sightCrop.top);
    }
    try {
      if (cropWidth > 0 && cropHeight > 0) {
        groundCache.moveSea(timeMs, wind);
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
        groundDraws += seaWaves.draw(ctx, terrain, cropLeft, cropTop, scale, cropWidth / scale, cropHeight / scale, timeMs, wind);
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
          wind.strength,
          wind.x,
        );
        if (things) drawKeptGround(things, { context: ctx, art, cameraX: cropLeft, cameraY: cropTop, scale, width: cropWidth, height: cropHeight });
      }
    } finally {
      if (sightCrop) ctx.restore();
    }
    if (flushGround) ctx.getImageData(0, 0, 1, 1);
    const groundAndAnimatedMs = performance.now() - tGroundStart;

    // 6. Ground lighting composite + flame halos
    const tGroundLightStart = performance.now();
    worldLighting?.compositeGround(ctx, scale);
    worldLighting?.compositeFlameGlows(ctx, lights, scale);
    const groundLightingMs = performance.now() - tGroundLightStart;

    // 7. Gameplay painter build: raised terrain depth + spatially culled map objects
    const tPainterBuildStart = performance.now();
    // Decks of the map, as in the game (gameplay-painter-setup.ts); nobody of these pictures looks from one.
    const decks = deckView(terrain, deckLayer(records.decks)), at = { context: ctx, cameraX, cameraY, scale };
    const painter = createGameplayPainter({
      terrain,
      decks,
      context: ctx,
      drawDeckReceiver: (x, y, draw, face = 'south') => drawReceiver(x, y, terrainElevationAtWorldFoot(decks.terrain, x, y), face, draw),
      scale,
      seasonalDynamic: seasonal,
      projectionAt,
      projectionFromElevation,
      drawWorldReceiver: (x, y, draw, face = 'south') =>
        drawReceiver(x, y, terrainElevationAtWorldFoot(terrain, x, y), face, draw),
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
        layers: terrainLevelsOver(terrain, localX, projectedLocalY, Math.ceil(Math.max(0, localCutawayElevation - 0.001))),
        depth: {
          footY: projectedLocalY,
          depthOffset: terrainProjectedSortOffset(localCutawayElevation),
          elevationLayer: Math.ceil(Math.max(0, localCutawayElevation - 0.001)),
          depthPhase: 'entity',
          tie: 'player:bench',
        },
      },
      drawReceiver,
      sightCrop ? visibleWorldBounds(cropLeft, cropTop, cropWidth, cropHeight, scale, 0) : undefined,
      visibleCircle,
    );
    if (things) {
      enqueueWoodPictures(painter.worldDepthItems, terrain, { context: ctx, cameraX, cameraY, scale, visible, circle: visibleCircle,
        light: { ground: (level, draw) => drawReceiver(0, 0, level, 'flat', draw),
          at: (x, y, level) => { let colour; drawReceiver(x, y, level, 'south', () => { colour = receiverColor(ctx); }); return colour; } } });
      enqueueKeptThings(things, { context: ctx, art, cameraX, cameraY, scale, hour: windowHour(calendarTick), visible: (x, y) => worldPointVisible(x, y, visible),
        enqueue: (worldX, worldFootY, item) => painter.enqueueWorldDepth(worldX, worldFootY, item) });
    }
    if (decks) for (const { x, footY, item } of deckShadeItems(decks, terrain, visible, at)) painter.enqueueWorldDepth(x, footY, item);
    const mapObjectItems = enqueueMapObjects(records, {
      connectionDocument: records,
      context: ctx,
      viewport: frame.layout,
      visibleBounds: visible,
      visibleCircle,
      projectionAt,
      projectionRange: { min: projectionMeta.minProjection, max: Math.max(projectionMeta.maxProjection, decks?.lift ?? 0) },
      cameraX,
      cameraY,
      scale,
      timeMs,
      // As in the game: an old fall or a piece of the old lands gives way to the painted one.
      replaced: (assetName, tileX, tileY, frame) => underPaintedFall(terrain, assetName, tileX, tileY) || underPaintedLand(terrain, assetName, tileX, tileY, frame),
      calendarTick,
      materializedStreetlamps: !mapLamps,
      contentRegistry: registry,
      seaPainted: (tileX, tileY) => seaPaintedAt(terrain, tileX, tileY),
      visible: (worldX, worldY) => worldPointVisible(worldX, worldY, visible),
      ...(decks === undefined ? { enqueue: (worldX, worldFootY, item) => painter.enqueueWorldDepth(worldX, worldFootY, item) } : {
        deckLift: (elevation, x, footY) => pieceOnDeck(decks, elevation, x, footY) ? projectionFromElevation(elevation) : undefined,
        enqueue: (x, footY, item, piece) => {
          if (piece === undefined || !pieceOnDeck(decks, piece.elevation, x, footY)) painter.enqueueWorldDepth(x, footY, item);
          else for (const part of item.depthPhase === 'surface' ? deckFloorItems(decks, terrain, item, piece, x, footY, at) : [item]) painter.enqueueOnDeck(x, footY, part);
        },
      }),
    });
    activeFixture.enqueue?.({
      context: ctx, art, cameraX, cameraY, scale, timeMs,
      enqueue: (worldX, worldFootY, item) => painter.enqueueWorldDepth(worldX, worldFootY, item),
      enqueueOnDeck: (worldX, worldFootY, item) => painter.enqueueOnDeck(worldX, worldFootY, item),
    });
    const painterBuildMs = performance.now() - tPainterBuildStart;

    // 8. Depth sort + draw queue
    const tSortStart = performance.now();
    const sorted = sortGameplayWorldDepthItems(painter.worldDepthItems);
    const painterSortMs = performance.now() - tSortStart;
    const tCoverStart = performance.now();
    const cover = openCover ? openCoverRoundPlayer(sorted, { context: ctx, cameraX, cameraY, scale, now: timeMs, localTie: 'player:bench' }) : null;
    const openCoverMs = performance.now() - tCoverStart;

    const tDrawStart = performance.now();
    for (let k = 0; k < sorted.length; k++) sorted[k].draw();
    const painterDrawMs = performance.now() - tDrawStart;

    const tFlatLightStart = performance.now();
    if (lighting === 'basic') {
      basicLight.composite(ctx, frame.layout.width, frame.layout.height, scale, cameraX, cameraY, sky.diffuse, lights);
    } else if (!seasonal) lightmap.composite(ctx, cameraX, cameraY, scale);
    const flatLightingMs = performance.now() - tFlatLightStart;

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
    const gpu = gpuBackend?.diagnostics;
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
        flatLighting: flatLightingMs,
        worldLightingMerge: worldLighting?.mergeMs ?? 0,
        worldLightingUpload: worldLighting?.uploadMs ?? 0,
        worldLightingReceiver: worldLighting?.receiverMs ?? 0,
        painterBuild: painterBuildMs,
        painterSort: painterSortMs,
        openCover: openCoverMs,
        painterDraw: painterDrawMs,
        explorationFog: explorationFogMs,
        worldComposite: worldCompositeMs,
      },
      work: {
        groundDraws,
        animatedTerrainDraws,
        mapObjectItems,
        depthQueueItems: sorted.length,
        ...(cover && { coverTests: cover.tests, coverOpened: cover.opened }),
        lightsTotal: lights.length,
        lightsFlame,
        staticCasters: worldLighting?.scene.diagnostics.staticCasters ?? 0,
        movingCasters: movingCasters.length,
        sightCropActive: sightCrop !== null ? 1 : 0,
        sightCropAreaRatio: +(cropPixels / totalPixels).toFixed(3),
        floodTexelsVisited: lightmap.floodTexelsVisited,
        ...(gpu && {
          gpuDrawCalls: gpu.drawCalls,
          gpuQuads: gpu.quads,
          gpuTextureUploadsTotal: gpu.textureUploads,
          gpuVectorPaintsTotal: gpu.vectorPaints,
          gpuLightTargetRenders: gpu.lightTargetRenders,
          gpuTextureBytes: gpu.textureBytes,
        }),
      },
      counters: { ...renderOperationCounters },
    };
  }

  activeRunner = {
    groundPending: () => groundCache.waiting.size + groundCache.provisional.size > 0 || groundCache.washBusy || seaWaves.busy,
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
        rgbMerges: diag.rgbMerges ?? 0,
        stampLayouts: diag.stampLayouts ?? 0,
        geometrySwaps: diag.geometrySwaps ?? 0,
        geometryFadeSteps: diag.geometryFadeSteps ?? 0,
        explorationRevision: explored.revision,
        retainedLightingBytes: celestialPass.renderer?.bytes ?? 0,
        // Chunks are 256 native pixels square, painted at twice that while redrawn art shows.
        washBytes: groundCache.washBytes,
        crestBytes: seaWaves.bytes,
        groundBytes: groundCache.residentCount * 256 * 256 * 4 * (worldArtDiagnostics().ready > 0 ? 4 : 1),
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

/** Looks at another place of the scene that is already set up; `actors` are townsfolk to stand about, one
 * with `self` as the player. A guard has the lantern of the game after dark; `walks`: tiles to the right in each frame. */
window.lookAt = async function ({ x, y, actors }) {
  activeFixture = { ...activeFixture, anchorX: x * 16, anchorY: y * 16, levelCamera: true };
  if (!actors) return;
  await warmResidentSheets();
  await loadAuthoredNpcArt(art, [...registry.npcs.values()]);
  const people = new Map([...registry.npcs.values()].map((npc) => [npc.runtimeKind, npc]));
  // Nobody stands there without the hat that was still on its way.
  const wardrobe = await wardrobeArt.load();
  await Promise.all(actors.flatMap((actor) => { const look = npcLook(people.get(actor.kind) ?? null, actor.activity ?? 'idle'); return look === undefined ? [] : lookSheets(look.figure, wardrobe).flatMap((sheet) => [wardrobeArt.request(sheet, 1), wardrobeArt.request(sheet, 2)]); }));
  let frame = 0, lanterns = null;
  const placeOf = (actor) => ({ worldX: (actor.x + (actor.walks ?? 0) * frame) * 16 + 8, worldY: actor.y * 16 + 14 }), rowOf = (actor) => BigInt(people.get(actor.kind)?.runtimeId ?? 0);
  activeFixture.carriedLights = (calendarTick, i) => {
    frame = i; lanterns = guardLanterns(registry, calendarTick);
    return actors.filter((actor) => lanterns?.lit(rowOf(actor), 0)).map((actor) => { const { worldX, worldY } = placeOf(actor), footY = terrainContactWorldYForPlayer(worldY);
      return { light: carriedPointLight(lanterns.light, worldX, worldY, rowOf(actor), calendarTick), footY, deck: actor.deck === true }; });
  };
  activeFixture.enqueue = ({ context, cameraX, cameraY, scale, enqueue: below, enqueueOnDeck }) => {
    for (const [i, actor] of actors.entries()) {
      const enqueue = actor.deck ? enqueueOnDeck : below;
      const { worldX, worldY } = placeOf(actor), burns = lanterns?.lit(rowOf(actor), 0), facing = actor.facing ?? 'down', activity = actor.activity ?? 'idle';
      const own = npcLook(people.get(actor.kind) ?? null, activity), look = own && burns !== undefined ? lanternLook(own, burns) : own;
      enqueue(worldX, worldY, { footY: worldY, tie: actor.self ? 'player:bench' : `actor:${i}`, draw: () => {
        if (!drawWorldResident(context, look, worldX, worldY, facing, false, i, cameraX, cameraY, scale))
          drawOverworldMerchant(context, art, worldX, worldY, facing, false, i, cameraX, cameraY, scale, actor.kind, activity);
      } }, terrainContactWorldYForPlayer(worldY)); // the game asks for the level at the shoes, too
    }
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
    rgbMerges: endTotals.rgbMerges - startTotals.rgbMerges,
    stampLayouts: endTotals.stampLayouts - startTotals.stampLayouts,
    geometrySwaps: endTotals.geometrySwaps - startTotals.geometrySwaps,
    geometryFadeSteps: endTotals.geometryFadeSteps - startTotals.geometryFadeSteps,
    explorationRevisions: endTotals.explorationRevision - startTotals.explorationRevision,
    retainedLightingBytes: endTotals.retainedLightingBytes,
    groundBytes: endTotals.groundBytes,
    washBytes: endTotals.washBytes,
    crestBytes: endTotals.crestBytes,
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

/** Draws until no redrawn art is on its way and the ground chunks have taken it in. */
window.settleArt = async function ({ moving, fog, limit = 900, quietFrames = 40 }) {
  let quiet = 0;
  let version = -1;
  for (let i = 0; i < limit && quiet < quietFrames; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    activeRunner.stepFrame(moving ? i : 24, { moving, fog });
    const art = worldArtDiagnostics();
    quiet = art.bands === art.ready && version === worldArtVersion() ? quiet + 1 : 0;
    if (quietFrames < 40 && activeRunner.groundPending() && quiet < 40) quiet = Math.min(quiet, quietFrames - 1);
    version = worldArtVersion();
  }
  return worldArtDiagnostics();
};
window.worldArtDiagnostics = () => ({ ...worldArtDiagnostics(), gpuTextureBytes: gpuBackend?.diagnostics.textureBytes ?? 0 });

window.runFramesOnly = async function ({ moving, fog, count = 45 }) {
  if (!activeRunner) throw new Error('Call setupIsland before runFramesOnly');
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    activeRunner.stepFrame(i, { moving, fog });
  }
  return count;
};

/** Every painter effect that is not a plain sprite: paths, dashes, gradients,
 * labels, filters, clips, rotations and the cliff cutaway. */
function drawEffects(ctx, scale) {
  const page = document.createElement('canvas');
  page.width = 32;
  page.height = 48;
  const brush = page.getContext('2d');
  for (let y = 0; y < 48; y += 4) {
    for (let x = 0; x < 32; x += 4) {
      brush.fillStyle = `rgba(${40 + x * 6}, ${220 - y * 3}, ${(x * y) % 200}, ${x + y < 12 ? 0.4 : 1})`;
      brush.fillRect(x, y, 4, 4);
    }
  }
  ctx.fillStyle = '#4d7040';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const flat = (_x, y) => y;
  const attack = (pattern, x, y) => ({
    sequence: 1n, pattern, startedTick: 0n, tellTicks: 10, activeTicks: 10, recoveryTicks: 5,
    originX: x * 16, originY: y * 16, targetX: (x + 60) * 16, targetY: (y + 24) * 16,
  });
  ['pulse', 'charge', 'bolt', 'burst'].forEach((pattern, i) => {
    drawEnemyAttackTelegraph(ctx, attack(pattern, 20 + i * 90, 24), 4n, 0, 0, scale, flat);
    drawEnemyAttackTelegraph(ctx, attack(pattern, 20 + i * 90, 72), 14n, 0, 0, scale, flat);
  });
  drawPlayerDefenseCue(ctx, 'block', 'left', 30, 130, 0, 0, scale);
  drawPlayerDefenseCue(ctx, 'dodge', 'down', 60, 130, 0, 0, scale);
  drawOutdoorSummonMark(ctx, 90, 130, 12n, 0n, 0, 0, scale);
  drawWardenCrest(ctx, 125, 130, 2, 0n, 5n, 0, 0, scale);
  drawFishingLine(ctx, {
    start: { x: 150 * scale, y: 110 * scale }, target: { x: 200 * scale, y: 135 * scale },
    elapsedMs: 2000, timeMs: 500, pixelScale: scale,
  });
  const filters = [
    'none', 'brightness(42%) saturate(55%)', 'brightness(2.15) saturate(0.25)', 'brightness(210%) saturate(40%)',
    'brightness(1.15)', 'grayscale(0.7) sepia(1) hue-rotate(315deg) saturate(3)',
  ];
  filters.forEach((filter, i) => {
    ctx.save();
    ctx.filter = filter;
    ctx.globalAlpha = i > 3 ? 0.62 : 1;
    ctx.drawImage(page, 0, 0, 32, 48, (20 + i * 40) * scale, 170 * scale, 32 * scale, 48 * scale);
    ctx.restore();
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(270 * scale, 176 * scale, 20 * scale, 30 * scale);
  ctx.clip();
  ctx.drawImage(page, 262 * scale, 170 * scale, 32 * scale, 48 * scale);
  ctx.restore();
  ctx.save();
  ctx.translate(320 * scale, 176 * scale);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(page, 0, 0, 32 * scale, 24 * scale);
  ctx.restore();
  ctx.strokeStyle = '#9df38c';
  ctx.lineWidth = scale;
  ctx.strokeRect(340 * scale, 172 * scale, 16 * scale, 16 * scale);
  ctx.font = `${8 * scale}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('+12', 360 * scale, 206 * scale);
  [1, 0.5].forEach((visibility, i) => {
    const mask = createTerrainCutawayMask(
      ctx,
      { worldX: 50 + i * 90, projectedFootY: 268, depth: { footY: 0, tie: '' }, visibility },
      0, 0, scale,
    );
    drawWithTerrainCutaway(ctx, mask, () => {
      ctx.drawImage(page, 0, 0, 32, 48, (20 + i * 90) * scale, 226 * scale, 64 * scale, 48 * scale);
    });
  });
}

function frameDifference(reference, candidate, png) {
  const { width, height, data } = reference;
  const heat = png ? new ImageData(width, height) : null;
  const over = { 0: 0, 1: 0, 2: 0, 4: 0, 8: 0, 16: 0, 32: 0 };
  let total = 0;
  let max = 0;
  for (let p = 0; p < data.length; p += 4) {
    const d = Math.max(
      Math.abs(data[p] - candidate.data[p]),
      Math.abs(data[p + 1] - candidate.data[p + 1]),
      Math.abs(data[p + 2] - candidate.data[p + 2]),
    );
    total += d;
    max = Math.max(max, d);
    for (const limit of Object.keys(over)) if (d > Number(limit)) over[limit]++;
    if (heat) heat.data.set([Math.min(255, d * 8), d > 8 ? 255 : 0, d > 32 ? 255 : 0, 255], p);
  }
  let heatUrl = null;
  if (heat) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(heat, 0, 0);
    heatUrl = canvas.toDataURL();
  }
  const pixels = width * height;
  return {
    frame: reference.frame,
    mean: total / pixels,
    max,
    percentOver: Object.fromEntries(Object.entries(over).map(([k, n]) => [k, (n / pixels) * 100])),
    images: png ? { canvas: reference.url, webgl: candidate.url, heat: heatUrl } : null,
  };
}

/**
 * Renders the same deterministic frames with Canvas and WebGL and reports the
 * per-channel difference. Canvas 2D stays the reference (Decision 47).
 */
window.compareBackends = async function ({ moving, fog, frames = [0, 12, 24], png = false }) {
  if (!activeRunner) throw new Error('Call setupIsland before compareBackends');
  const last = Math.max(...frames);
  const captures = {};
  for (const kind of ['canvas', 'webgl']) {
    selectBackend(kind);
    activeRunner.resetScenario(fog);
    captures[kind] = [];
    const capture = (frame) => {
      const { width, height } = displayCanvas;
      const data = displayCanvas.getContext('2d').getImageData(0, 0, width, height).data;
      captures[kind].push({ frame, width, height, data, url: png ? displayCanvas.toDataURL() : null });
    };
    for (let i = 0; i <= last; i++) {
      activeRunner.stepFrame(i, { moving, fog });
      if (frames.includes(i)) capture(i);
    }
    const effects = renderer.beginWorld(2);
    drawEffects(effects.world, effects.layout.integerScale);
    renderer.compositeWorld();
    capture('effects');
  }
  return captures.canvas.map((reference, at) => frameDifference(reference, captures.webgl[at], png));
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
