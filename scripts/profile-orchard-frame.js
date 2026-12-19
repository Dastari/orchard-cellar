/* global window, document, requestAnimationFrame, performance */
import { AUTHORITY_TICKS_PER_DAY } from '../packages/sim/src/time.js';
import { bootstrapContentRegistry, terrainDocumentForMapV3 } from '@orchard/sim';
import { loadGeneratedAsset, loadGeneratedAssetRegistry } from '../packages/ui/src/index.js';
import { loadMapEditorArt } from '../packages/engine/src/overworld-art.js';
import { createNativeIslandRenderer } from './native-island-preview/core.js';
import { cinderwakeDesign, willowharbourDesign } from './native-island-scenes.js';
import { GroundChunkCache } from '../packages/engine/src/ground-cache.js';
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
import {
  WorldLightingRenderer,
  celestialCastersFromOcclusion,
} from '../packages/engine/src/world-lighting-renderer.js';
import { GameplayCelestialPass } from '../packages/client/src/gameplay-celestial-pass.js';
import { celestialLightingAtCalendar, celestialLightingAtTick } from '../packages/engine/src/celestial-lighting.js';
import { TileLightmap } from '../packages/engine/src/lighting.js';
import { setGroundLightSource } from '../packages/engine/src/ground-light-source.js';
import { terrainElevationAtWorldFoot } from '../packages/engine/src/terrain-sampling.js';
import {
  terrainBaseDatum,
  terrainMaximumElevation,
  terrainMinimumElevation,
  terrainVisualProjectionRowsPerLevel,
  terrainProjectedDepthAtFoot,
  terrainProjectedElevationAtFoot,
  terrainProjectedSortOffset,
} from '../packages/engine/src/terrain-sampling.js';
import { createGameplayPainter, sortGameplayWorldDepthItems } from '../packages/client/src/gameplay-painter.js';
import { sortWorldDepthItems } from '../packages/engine/src/renderer.js';

const registry = bootstrapContentRegistry();
const art = await loadMapEditorArt(undefined, undefined, registry);
const canvas = document.querySelector('canvas');
const { width, height } = canvas;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

window.setup = async function (town, gameplay, animated) {
  const scene = town ? willowharbourDesign() : cinderwakeDesign();
  const assets = new Map();
  await Promise.all(
    [...new Set(scene.placements.map((p) => p.asset))].map(async (name) =>
      assets.set(name, await loadGeneratedAsset(name)),
    ),
  );
  // Only use the preview to construct a map. Its cached screenshots never enter the frame loop.
  const native = createNativeIslandRenderer(
    art,
    assets,
    String((await loadGeneratedAssetRegistry()).revision),
  );
  const records = native.editable(scene);
  await preloadMapObjectAssets(records);
  if (!mapObjectAssetsReady(records)) throw Error('Incomplete object atlas');
  const terrain = terrainArrayForMapDocument(terrainDocumentForMapV3(records), undefined, records, {
    includeTerrainPlaneCollision: false,
  });
  let occlusion = createLightOcclusionMap(
    terrain,
    [],
    [],
    mapObjectLightOccluders(records, terrain, TERRAIN_ARRAY_MAP_OBJECT_SAMPLER, registry, 0),
    art.cliff,
  );
  const fixedSky = celestialLightingAtCalendar({
    continuousDay: 3.5,
    clockHours: 0,
    lunarProgress: 0.5,
    lunarIllumination: 0,
  });
  const lighting = new WorldLightingRenderer(terrain),
    lightmap = new TileLightmap(),
    cache = new GroundChunkCache();
  const pass = animated ? new GameplayCelestialPass() : null;
  let frameKey = '', projectionMargin = 0, invalidations = 0;
  if (pass) {
    pass.renderer = lighting;
    frameKey = mapObjectLightFrameKey(records, registry, 0);
    const datum = terrainBaseDatum(terrain);
    projectionMargin = Math.max(
      Math.abs(terrainMaximumElevation(terrain) - datum),
      Math.abs(terrainMinimumElevation(terrain) - datum),
    ) * terrainVisualProjectionRowsPerLevel(terrain) * 16;
  }
  setGroundLightSource(ctx, (source, x, y, level) => lighting.groundSource(source, x, y, level));
  const view = scene.views[0];
  const cx = view.x + view.width / 2,
    cy = view.y + view.height / 2;
  const emitters = native.emitters(scene);
  function frame(i, moving) {
    const timeMs = (i * 1000) / 60;
    const xOffset = moving ? Math.round(60 * Math.sin(i / 30)) : 0;
    const cameraX = cx - width / 2 + xOffset,
      cameraY = cy - height / 2;
    const calendarTick = BigInt(Math.floor(AUTHORITY_TICKS_PER_DAY * (animated ? 0.25 : 0.75) + i / 3));
    const sky = animated ? celestialLightingAtTick(calendarTick, 0.2, (i % 3) / 3) : fixedSky;
    if (pass) {
      const next = mapObjectLightFrameKey(records, registry, timeMs);
      if (frameKey !== next) {
        const authored = mapObjectLightOccluders(records, terrain, TERRAIN_ARRAY_MAP_OBJECT_SAMPLER, registry, timeMs);
        occlusion = createLightOcclusionMap(terrain, [], [], authored, undefined, occlusion);
        frameKey = next;
        invalidations++;
      }
    }
    const lights = mapObjectPointLights(records, registry, calendarTick, false).map((light) =>
      projectPointLightToTerrain(
        light,
        terrain,
        (x, y) => terrainProjectedDepthAtFoot(terrain, x, y),
        light.receiverDirectionWorldY,
        light.terrainContactX,
      ),
    );
    if (!lights.length) lights.push(...emitters);
    lights.push({
      worldX: cx + xOffset,
      worldY: cy,
      radiusTiles: 9,
      color: { r: 255, g: 190, b: 90 },
      strengthPerMille: 900 + Math.round(80 * Math.sin(i / 5)),
      elevationLayer: 0,
    });
    lightmap.prepare(
      terrain,
      cameraX,
      cameraY,
      1,
      width,
      height,
      sky.diffuse,
      lights,
      occlusion,
      'unified',
      true,
    );
    if (pass) {
      pass.prepare(terrain, occlusion, [], sky, lightmap, cameraX, cameraY, width, height,
        projectionMargin, frameKey, false);
    } else lighting.begin(
      sky,
      celestialCastersFromOcclusion(occlusion, lighting.mapper, cameraX, cameraY, width, height),
      [],
      lightmap,
      cameraX,
      cameraY,
      width,
      height,
    );
    const painter = gameplay ? createGameplayPainter({
      context: ctx, terrain, scale: 1, seasonalDynamic: true,
      projectionAt: (x, y) => terrainProjectedDepthAtFoot(terrain, x, y),
      drawWorldReceiver: (x, y, draw, face) =>
        lighting.drawReceiver(ctx, x, y, terrainElevationAtWorldFoot(terrain, x, y), face, draw),
    }) : null;
    const queue = painter?.worldDepthItems ?? [];
    ctx.clearRect(0, 0, width, height);
    cache.draw(ctx, art, terrain, cameraX, cameraY, 1, width, height);
    lighting.compositeGround(ctx, 1);
    enqueueRaisedTerrainDepth(
      queue,
      ctx,
      art,
      terrain,
      cache,
      cameraX,
      cameraY,
      1,
      width,
      height,
      undefined,
      (x, y, level, face, draw) => lighting.drawReceiver(ctx, x, y, level, face, draw),
    );
    enqueueMapObjects(records, {
      connectionDocument: records,
      viewport: { width, height },
      context: ctx,
      cameraX,
      cameraY,
      scale: 1,
      timeMs,
      calendarTick,
      visible: (x, y) =>
        x >= cameraX - 96 && x <= cameraX + width + 96 && y >= cameraY - 96 && y <= cameraY + height + 96,
      ...(painter && { contentRegistry: registry, materializedStreetlamps: true }),
      enqueue: painter?.enqueueWorldDepth ?? ((x, y, item) => {
        const projection = terrainProjectedDepthAtFoot(terrain, x, y),
          elevation = terrainProjectedElevationAtFoot(terrain, x, y);
        queue.push({
          ...item,
          footY: item.footY - projection,
          depthOffset: item.depthOffset ?? terrainProjectedSortOffset(elevation),
          elevationLayer: item.elevationLayer ?? Math.ceil(Math.max(0, elevation - 0.001)),
          draw: () => {
            ctx.save();
            ctx.translate(0, -projection);
            lighting.drawReceiver(
              ctx,
              x,
              y,
              terrainElevationAtWorldFoot(terrain, x, y),
              item.depthPhase === 'surface' ? 'flat' : 'south',
              item.draw,
            );
            ctx.restore();
          },
        });
      }),
    });
    for (const item of painter ? sortGameplayWorldDepthItems(queue) : sortWorldDepthItems(queue)) item.draw();
    return [queue.length, lights.length];
  }
  window.runFrames = async ({ moving, count }) => {
    // Exclude the rewind from the previous block and count only changes
    // between consecutive timed frames, independent of camera crossings.
    if (pass) frame(0, moving);
    invalidations = 0;
    const times = [],
      costs = [],
      work = [];
    for (let i = 0; i <= count; i++) {
      times.push(await new Promise((resolve) => requestAnimationFrame(resolve)));
      if (i === count) break;
      const start = performance.now();
      work.push(frame(i, moving));
      costs.push(performance.now() - start);
    }
    return {
      ...(animated && { authoredInvalidations: invalidations }),
      intervals: times.slice(1).map((t, i) => t - times[i]),
      costs,
      work,
    };
  };
  window.capture = ({ i, moving }) => {
    if (i === 0) pass?.clearStatic();
    frame(i, moving);
    return canvas.toDataURL();
  };
  return { scene: scene.id, objects: records.objects.length };
};
