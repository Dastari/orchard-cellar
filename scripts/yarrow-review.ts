/** Offline proof. Run tsx scripts/yarrow-review.ts ARCHIVE NEW_DIRECTORY GENERATED_ATLAS.
 * Canvas and depth setup follows native-island-world-evidence.ts. */
import { generateSurvivalProceduralDecorations } from '../packages/sim/src/survival-world.js';
import {
  survivalResourceBlocksMovement,
  survivalResourceObstacle,
  survivalDecorationObstacle,
  survivalDecorationResource,
} from '../packages/sim/src/survival-rules.js';
import { runtimeResourceDefinition } from '@orchard/sim/content/runtime';
import {
  drawAuthoredResourceVisual,
  drawOverworldPoiDecoration,
  overworldPoiDecorationDepthY,
  drawUiAsset,
  loadMapEditorArt,
} from '../packages/engine/src/overworld-art.js';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import {
  candidateMap,
  candidateRegistry,
  YARROW_EDIT_BOUNDS,
  YARROW_GENERATED_SUPPRESSIONS,
} from './second-town.js';
import { site, route } from '../packages/world/src/resident-route.js';
import { compiledLiveIslandRuntime } from '../packages/studio/src/world-chunks/compiled-island.js';
import { runtimeSuppressesGeneratedResource } from '../packages/world/src/content/live-island-composition.js';
import {
  AUTHORITY_TICKS_PER_DAY,
  TILE_SIZE_FIXED,
  compileMapDocument,
  dayProgressAtClockTime,
  mapStreetlampPlans,
  serializeMapDocumentV3,
  positionCollides,
  runtimeHearthFerryNetwork,
  HEARTH_DELVE_APPROACH,
  type CollisionMap,
  type CollisionObstacle,
} from '@orchard/sim';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createCanvas, Image, ImageData, type Canvas } from '@napi-rs/canvas';
import { parseMapDocumentV3, terrainDocumentForMapV3 } from '../packages/sim/src/index.js';
import { loadGeneratedAsset } from '../packages/ui/src/index.js';
import { GroundChunkCache } from '../packages/engine/src/ground-cache.js';
import { terrainArrayForMapDocument } from '../packages/engine/src/editor-terrain.js';
import { enqueueRaisedTerrainDepth } from '../packages/engine/src/raised-terrain-depth.js';
import {
  enqueueMapObjects,
  preloadMapObjectAssets,
  mapObjectAssetsReady,
  mapObjectPointLights,
  mapObjectLightOccluders,
} from '../packages/engine/src/map-object-presentation.js';
import { TERRAIN_ARRAY_MAP_OBJECT_SAMPLER } from '../packages/engine/src/terrain-array-map-object-sampler.js';
import { projectPointLightToTerrain } from '../packages/engine/src/light-projection.js';
import { createLightOcclusionMap } from '../packages/engine/src/light-occlusion.js';
import {
  WorldLightingRenderer,
  celestialCastersFromOcclusion,
} from '../packages/engine/src/world-lighting-renderer.js';
import { celestialLightingAtCalendar } from '../packages/engine/src/celestial-lighting.js';
import { TileLightmap } from '../packages/engine/src/lighting.js';
import { setGroundLightSource } from '../packages/engine/src/ground-light-source.js';
import {
  terrainProjectedDepthAtFoot,
  terrainElevationAtWorldFoot,
  terrainProjectedElevationAtFoot,
  terrainProjectedSortOffset,
} from '../packages/engine/src/terrain-sampling.js';
import { sortWorldDepthItems, type WorldDepthItem } from '../packages/engine/src/renderer.js';

const [input, output, atlas] = process.argv.slice(2);
assert(input && output && atlas, 'Expected ARCHIVE NEW_DIRECTORY GENERATED_ATLAS');
const generated = resolve(atlas);
const raw = readFileSync(input, 'utf8');
const map = candidateMap(raw),
  registry = candidateRegistry();
const original = parseMapDocumentV3(raw);
const inEditBounds = (tileX: number, tileY: number) =>
  tileX >= YARROW_EDIT_BOUNDS.minX &&
  tileX <= YARROW_EDIT_BOUNDS.maxX &&
  tileY >= YARROW_EDIT_BOUNDS.minY &&
  tileY <= YARROW_EDIT_BOUNDS.maxY;

const additions = map.objects.filter((o) => o.id.startsWith('yarrow-'));
const buildings = additions.filter((o) => o.id === 'yarrow-barn' || o.id === 'yarrow-general-store');
assert.deepEqual(buildings.map((o) => o.id).sort(), ['yarrow-barn', 'yarrow-general-store']);
for (const obj of additions) {
  assert(
    inEditBounds(obj.tileX, obj.tileY),
    `Yarrow object ${obj.id} at (${obj.tileX},${obj.tileY}) outside bounded edit zone`,
  );
}

const addedCellKeys = Object.keys(map.cells).filter((k) => !(k in original.cells));
const originalTerrain = compileMapDocument(terrainDocumentForMapV3(original));
for (const key of addedCellKeys) {
  const [x, y] = key.split(',').map(Number) as [number, number];
  assert(inEditBounds(x, y), `Yarrow cell (${key}) outside bounded edit zone`);
  const baseSurface = originalTerrain.surfaces[y * originalTerrain.width + x];
  assert.equal(baseSurface, 'grass', `Yarrow pathway cell (${key}) overwrote non-grass surface ${baseSurface}`);
}

const originalIds = new Set(original.generatedSuppressions);
assert.deepEqual(
  map.generatedSuppressions.filter((id) => !originalIds.has(id)).sort(),
  [...YARROW_GENERATED_SUPPRESSIONS].sort(),
);

const restoredCells = Object.fromEntries(
  Object.entries(map.cells).filter(([k]) => k in original.cells),
);
assert.deepEqual(
  {
    ...map,
    cells: restoredCells,
    objects: map.objects.filter((o) => !additions.includes(o)),
    generatedSuppressions: map.generatedSuppressions.filter((id) => originalIds.has(id)),
  },
  original,
  'unrelated map change',
);

const originalStreetlamps = mapStreetlampPlans(original);
const candidateStreetlamps = mapStreetlampPlans(map);
const yarrowStreetlamps = candidateStreetlamps.filter((p) => p.objectId.startsWith('yarrow-'));
assert.equal(candidateStreetlamps.length, originalStreetlamps.length + yarrowStreetlamps.length);
assert(yarrowStreetlamps.length >= 5, 'Expected Yarrow Fold town streetlamps');

const terrainDoc = terrainDocumentForMapV3(map);
// Use publication collision including authored dock walkability and traversal channels.
const island = compiledLiveIslandRuntime(
  { revision: map.revision, contentHash: 'yarrow-review', documentJson: serializeMapDocumentV3(map) },
  registry,
);
if (!island) throw Error('Failed to compile live island runtime');
const collision = island.ground;
const seed = map.provenance.generatorSeed!;
const suppressed = new Set(map.generatedSuppressions);
const r = { minX: 398, maxX: 520, minY: 298, maxY: 426 };
type Tile = { tileX: number; tileY: number };
const nearby = ({ tileX: x, tileY: y }: Tile) =>
  x >= r.minX - 6 && x <= r.maxX + 6 && y >= r.minY - 6 && y <= r.maxY + 6;
const resources = island
  .generatedResources()
  .filter((o) => !runtimeSuppressesGeneratedResource(island, BigInt(o.id)));
const decor = generateSurvivalProceduralDecorations(seed, registry).filter(
  (o) => ![String(o.id), 'decoration-' + o.id, 'decoration:' + o.id].some((id) => suppressed.has(id)),
);
const fresh: CollisionMap = {
  ...collision,
  obstacles: [
    ...(collision.obstacles ?? []),
    ...resources
      .filter((o) => survivalResourceBlocksMovement(o.kind, registry))
      .map((o) => survivalResourceObstacle(o.kind, o.tileX, o.tileY, registry)),
    ...decor.map((o) => survivalDecorationObstacle(o, 'ground', registry)).filter((o) => o !== null),
  ],
};

function solidTileObstacle(t: Tile): CollisionObstacle {
  const left = t.tileX * TILE_SIZE_FIXED;
  const top = t.tileY * TILE_SIZE_FIXED;
  return { left, top, right: left + TILE_SIZE_FIXED - 1, bottom: top + TILE_SIZE_FIXED - 1 };
}

mkdirSync(output);
const network = runtimeHearthFerryNetwork(registry)!;
const tile = (x: number, y: number) => ({ tileX: x, tileY: y });
const point = (t: Tile) => site(0, t.tileX, t.tileY);
const key = (t: Tile) => [t.tileX, t.tileY].join(',');
const orchard = network.byId.get('orchard')!;
// Independent checkpoints along the resident route, from the lake to Cliffside / Delve.
const trail = [
  tile(406, 305),
  tile(429, 305),
  tile(429, 351),
  tile(464, 365),
  tile(485, 365),
  tile(511, 375),
  tile(511, 418),
  HEARTH_DELVE_APPROACH.return,
  HEARTH_DELVE_APPROACH.threshold,
];
const legs: [Tile, Tile][] = [];
function both(...path: Tile[]) {
  for (let i = 1; i < path.length; i++) legs.push([path[i - 1]!, path[i]!], [path[i]!, path[i - 1]!]);
}
both(...trail);
both(orchard.arrival, trail[0]!, orchard.threshold);
for (const id of ['willowharbour', 'cinderwake']) {
  const stop = network.byId.get(id)!;
  both(stop.arrival, stop.threshold);
}
const doors: Tile[] = [];
const migrationSpots: Tile[] = [];
const footprints = buildings.map((o) => {
  const prefab = map.prefabs.find((p) => p.id === o.prefabId)!;
  const left = o.tileX - prefab.pivot.tileX,
    top = o.tileY - prefab.pivot.tileY;
  const inside = (t: Tile) =>
    t.tileX >= left && t.tileX < left + prefab.width && t.tileY >= top && t.tileY < top + prefab.height;
  const space = [...registry.spaces.values()].find(
    (s) => s.id === o.id.replace('yarrow-', 'space:yarrow_').replaceAll('-', '_'),
  )!;
  const enter = space.portals!.find((p) => p.fromSpace === 'space:island')!,
    exit = space.portals!.find((p) => p.toSpace === 'space:island')!;
  const door = tile(enter.fromTileX, enter.fromTileY),
    landing = tile(exit.toTileX, exit.toTileY),
    walkSouth = tile(enter.fromTileX, enter.fromTileY + 2),
    visitEast = tile(enter.fromTileX + 3, enter.fromTileY + 2);
  assert.deepEqual(door, tile(o.tileX, o.tileY + 1));
  doors.push(door);
  migrationSpots.push(walkSouth, visitEast);
  both(door, landing, walkSouth, trail[3]!);
  both(landing, visitEast);
  return {
    id: o.id,
    left,
    top,
    width: prefab.width,
    height: prefab.height,
    landmarks: map.landmarks.filter(inside),
    foundationResources: resources
      .filter((t) =>
        prefab.cells.some((c) => c.collisionMask && left + c.tileX === t.tileX && top + c.tileY === t.tileY),
      )
      .map((t) => t.id),
    objects: original.objects.filter(inside),
    resources: resources.filter(inside),
  };
});
// Direct link between the two Yarrow doors along the village lane.
both(doors[0]!, tile(468, 363), doors[1]!);

// Legacy homes: verify every legacy Willowharbour exterior portal pair stays unobstructed.
const legacyHomes: { spaceId: string; door: string; landing: string; blocked: boolean }[] = [];
for (const space of registry.spaces.values()) {
  if (space.id.startsWith('space:yarrow_') || space.id === 'space:island') continue;
  const enter = space.portals?.find((p) => p.fromSpace === 'space:island');
  const exit = space.portals?.find((p) => p.toSpace === 'space:island');
  if (!enter || !exit) continue;
  const d = tile(enter.fromTileX, enter.fromTileY);
  const l = tile(exit.toTileX, exit.toTileY);
  legacyHomes.push({
    spaceId: space.id,
    door: key(d),
    landing: key(l),
    blocked: positionCollides(point(d), fresh) || positionCollides(point(l), fresh),
  });
}

function check(world: CollisionMap) {
  const blocked = (t: Tile) => positionCollides(point(t), world);
  const failed = legs
    .filter(([a, b]) => blocked(a) || blocked(b) || !route(world, point(a), point(b)).length)
    .map(([a, b]) => [key(a), key(b)]);
  const clearances = doors.map((d) => {
    const blockedTiles: string[] = [];
    for (let x = d.tileX - 1; x <= d.tileX + 1; x++)
      for (let y = d.tileY; y <= d.tileY + 2; y++)
        if (blocked(tile(x, y))) blockedTiles.push(key(tile(x, y)));
    return { door: key(d), blockedTiles };
  });
  const blockedMigrationSpots = migrationSpots.filter(blocked).map(key);
  return { failed, clearances, blockedMigrationSpots };
}

// Retained-obstruction fixtures:
// 1. Compatible side-yard retained builds (e.g. chests/posts outside lanes and clearances) + suppressed resource rows.
const retainedSideYardTiles = [tile(454, 364), tile(464, 367), tile(481, 359)];
const retainedCompatible: CollisionMap = {
  ...fresh,
  obstacles: [...(fresh.obstacles ?? []), ...retainedSideYardTiles.map(solidTileObstacle)],
};
// 2. Conflict probe: retained player builds blocking the store landing (474,362) and east neck (485,365).
const retainedConflictTiles = [tile(474, 362), tile(485, 365)];
const retainedConflictProbe: CollisionMap = {
  ...fresh,
  obstacles: [...(fresh.obstacles ?? []), ...retainedConflictTiles.map(solidTileObstacle)],
};

const retained = {
  compatibleSideYardTiles: retainedSideYardTiles.map(key),
  compatible: check(retainedCompatible),
  conflictProbeTiles: retainedConflictTiles.map(key),
  conflictProbe: check(retainedConflictProbe),
};

const preservedMatureWoodland = [
  292483, 294982, 292496, 295825, 298323, 291673, 292507, 295844, 296676, 299974, 301642, 304133, 304975,
  304982, 302498, 307484,
].map((id) => ({
  id,
  present: resources.some((res) => res.id === id),
}));

// This is a diagnostic report. Preserve renders even when a check fails.
const report = {
  scenario:
    'Authored collision, mature seed resources, legacy homes, streetlamps, and retained-obstruction fixtures. No live state access.',
  bounds: r,
  seed,
  addedObjectCount: additions.length,
  addedCellCount: addedCellKeys.length,
  addedSuppressions: [...YARROW_GENERATED_SUPPRESSIONS],
  yarrowStreetlamps: yarrowStreetlamps.map((p) => ({ id: p.objectId, tileX: p.tileX, tileY: p.tileY })),
  preservedMatureWoodland,
  legacyHomes,
  footprints,
  legs: legs.map((pair) => pair.map(key)),
  authored: check(collision),
  fresh: check(fresh),
  retained,
};
console.log(report.authored, report.fresh, {
  retainedCompatibleFailed: report.retained.compatible.failed.length,
  retainedConflictProbeFailed: report.retained.conflictProbe.failed.length,
});
await writeFile(resolve(output, 'collision.json'), JSON.stringify(report, null, 2) + '\n');

class LocalImage extends Image {
  constructor() {
    super();
    const nativeSrc = Object.getOwnPropertyDescriptor(Image.prototype, 'src')!;
    Object.defineProperty(this, 'src', {
      get: () => nativeSrc.get!.call(this),
      set: (value: string | Uint8Array) =>
        nativeSrc.set!.call(
          this,
          typeof value === 'string' && value.startsWith('/generated/')
            ? readFileSync(resolve(generated, value.split('?')[0]!.slice('/generated/'.length)))
            : value,
        ),
    });
  }
}
Object.assign(globalThis, {
  document: { createElement: () => createCanvas(1, 1) },
  ImageData,
  Image: LocalImage,
  HTMLImageElement: LocalImage,
});
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith('/generated/')) {
    const bytes = await readFile(resolve(generated, url.split('?')[0]!.slice('/generated/'.length)));
    return new Response(bytes, {
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw Error(url);
};
await preloadMapObjectAssets(map);
if (!mapObjectAssetsReady(map)) throw Error('object_art_not_ready');
// This headless map pass never draws UI.
const art = await loadMapEditorArt(undefined as never, undefined as never, registry);
const cave = await loadGeneratedAsset(HEARTH_DELVE_APPROACH.assetId);
const document = map;
const terrain = terrainArrayForMapDocument(terrainDoc, undefined, map, {
  includeTerrainPlaneCollision: false,
});

const middayTick = BigInt(Math.round(dayProgressAtClockTime(12) * AUTHORITY_TICKS_PER_DAY));
const midnightTick = BigInt(Math.round(dayProgressAtClockTime(0) * AUTHORITY_TICKS_PER_DAY));

// Verify Yarrow streetlamps emit point lights at midnight and stay off at midday.
const middayLights = mapObjectPointLights(document, registry, middayTick, false).filter((l) =>
  inEditBounds(Math.floor(l.worldX / 16), Math.floor(l.worldY / 16)),
);
const midnightLights = mapObjectPointLights(document, registry, midnightTick, false).filter((l) =>
  inEditBounds(Math.floor(l.worldX / 16), Math.floor(l.worldY / 16)),
);
assert.equal(middayLights.length, 0, 'Expected Yarrow streetlamps unlit at midday');
assert.equal(midnightLights.length, yarrowStreetlamps.length, 'Expected every Yarrow streetlamp lit at midnight');

function scaleCrop(source: Canvas, tileX: number, tileY: number, tilesW: number, tilesH: number, zoom: number) {
  const srcX = (tileX - r.minX) * 16;
  const srcY = (tileY - r.minY) * 16;
  const srcW = tilesW * 16;
  const srcH = tilesH * 16;
  const out = createCanvas(srcW * zoom, srcH * zoom);
  const outCtx = out.getContext('2d') as unknown as CanvasRenderingContext2D;
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(source as unknown as CanvasImageSource, srcX, srcY, srcW, srcH, 0, 0, srcW * zoom, srcH * zoom);
  return out;
}

for (const label of ['day', 'night'] as const) {
  const name = 'yarrow';
  const width = (r.maxX - r.minX + 1) * 16,
    height = (r.maxY - r.minY + 1) * 16,
    cameraX = r.minX * 16,
    cameraY = r.minY * 16;
  const calendarTick = label === 'night' ? midnightTick : middayTick;
  const canvas = createCanvas(width, height),
    ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = false;
  const cache = new GroundChunkCache(),
    queue: WorldDepthItem[] = [];
  let lighting: WorldLightingRenderer | undefined, lightmap: TileLightmap | undefined;
  if (label === 'night') {
    const lights = mapObjectPointLights(document, registry, midnightTick, false).map((light) =>
      projectPointLightToTerrain(
        light,
        terrain,
        (x, y) => terrainProjectedDepthAtFoot(terrain, x, y),
        light.receiverDirectionWorldY,
        light.terrainContactX,
      ),
    );
    const occlusion = createLightOcclusionMap(
      terrain,
      [],
      [],
      mapObjectLightOccluders(document, terrain, TERRAIN_ARRAY_MAP_OBJECT_SAMPLER, registry, 0),
      art.terrainAssets?.['tile_cf_volcanic_cliff'] ?? art.cliff,
    );
    const sky = celestialLightingAtCalendar({
      continuousDay: 3.5,
      clockHours: 0,
      lunarProgress: 0.5,
      lunarIllumination: 0,
    });
    lighting = new WorldLightingRenderer(terrain);
    lightmap = new TileLightmap();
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
    lighting.begin(
      sky,
      celestialCastersFromOcclusion(occlusion, lighting.mapper, cameraX, cameraY, width, height),
      [],
      lightmap,
      cameraX,
      cameraY,
      width,
      height,
    );
    const renderer = lighting;
    setGroundLightSource(ctx, (source, x, y, level) => renderer.groundSource(source, x, y, level));
  }
  function frame(canvas: Canvas, cameraX: number, cameraY: number, timeMs: number, records: typeof document) {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = false;
    queue.length = 0;
    cache.draw(ctx, art, terrain, cameraX, cameraY, 1, width, height);
    lighting?.compositeGround(ctx, 1);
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
      lighting
        ? (x, y, level, face, draw) => lighting!.drawReceiver(ctx, x, y, level, face, draw)
        : undefined,
    );
    function enqueue(x: number, y: number, item: WorldDepthItem) {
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
          if (lighting)
            lighting.drawReceiver(
              ctx,
              x,
              y,
              terrainElevationAtWorldFoot(terrain, x, y),
              item.depthPhase === 'surface' ? 'flat' : 'south',
              item.draw,
            );
          else item.draw();
          ctx.restore();
        },
      });
    }
    enqueueMapObjects(records, {
      connectionDocument: document,
      context: ctx,
      cameraX,
      cameraY,
      scale: 1,
      timeMs,
      calendarTick,
      visible: (x, y) =>
        x >= cameraX - 96 && x <= cameraX + width + 96 && y >= cameraY - 96 && y <= cameraY + height + 96,
      enqueue,
    });
    for (const o of resources.filter(nearby)) {
      const x = o.tileX * 16 + 8,
        y = (o.tileY + 1) * 16;
      const def = runtimeResourceDefinition(registry, o);
      if (!def) throw Error('Missing resource definition ' + o.kind);
      enqueue(x, y, {
        footY: y,
        tie: 'resource:' + o.id,
        draw: () =>
          drawAuthoredResourceVisual(
            ctx,
            art,
            def.visual,
            'mature',
            x,
            y,
            cameraX,
            cameraY,
            1,
            o.nodeClass,
            o.richness,
          ),
      });
    }
    for (const o of decor.filter(nearby)) {
      if (survivalDecorationResource(o, registry)) continue;
      const x = o.tileX * 16 + 8,
        y = (o.tileY + 1) * 16;
      enqueue(x, y, {
        footY: overworldPoiDecorationDepthY(o.kind, y),
        tie: 'decoration:' + o.id,
        draw: () => drawOverworldPoiDecoration(ctx, art, o.kind, x, y, cameraX, cameraY, 1, o.variant),
      });
    }
    for (const o of map.landmarks.filter(nearby)) {
      if (!o.enabled) continue;
      const x = o.tileX * 16 + 8,
        y = (o.tileY + 1) * 16;
      enqueue(x, y, {
        footY: overworldPoiDecorationDepthY(o.kind, y),
        tie: 'landmark:' + o.id,
        draw: () => drawOverworldPoiDecoration(ctx, art, o.kind, x, y, cameraX, cameraY, 1, o.variant),
      });
    }
    const { tileX, tileY } = HEARTH_DELVE_APPROACH.facade;
    const x = tileX * 16 + 8,
      y = (tileY + 1) * 16 - 1;
    enqueue(x, y, {
      footY: y,
      elevationLayer: 1,
      tie: 'hearth-lobby:cliff-entrance',
      draw: () => drawUiAsset(ctx, cave, x - cameraX - cave.anchor[0], y - cameraY - cave.anchor[1]),
    });
    for (const item of sortWorldDepthItems(queue)) item.draw();
  }
  frame(canvas, cameraX, cameraY, 0, document);
  await writeFile(resolve(output, `${name}-${label}.png`), canvas.toBuffer('image/png'));
  // 1x native close-up of the village center & doors (576x320)
  const detail = scaleCrop(canvas, 450, 350, 36, 20, 1);
  await writeFile(resolve(output, 'doors-' + label + '.png'), detail.toBuffer('image/png'));
  // 3x crisp pixel-art gameplay-scale viewport (1440x864 covering 30x18 tiles)
  const gameplay = scaleCrop(canvas, 453, 351, 30, 18, 3);
  await writeFile(resolve(output, 'gameplay-' + label + '.png'), gameplay.toBuffer('image/png'));
  // 2x gameplay-scale east approach toward Delve (1152x640 covering 36x20 tiles)
  const approach = scaleCrop(canvas, 455, 353, 36, 20, 2);
  await writeFile(resolve(output, 'gameplay-approach-' + label + '.png'), approach.toBuffer('image/png'));
  console.log(`${name} ${label}: ${queue.length} depth entries, ${label === 'night' ? midnightLights.length : 0} local lights`);
}

for (const res of [report.authored, report.fresh, report.retained.compatible]) {
  assert.deepEqual(res.failed, []);
  assert.deepEqual(res.blockedMigrationSpots, []);
  for (const door of res.clearances) assert.deepEqual(door.blockedTiles, []);
}
assert(
  report.retained.conflictProbe.failed.length > 0,
  'Expected retained-obstruction conflict probe to detect blocked route',
);
assert(
  report.retained.conflictProbe.clearances.some((c) => c.blockedTiles.includes('474,362')),
  'Expected retained-obstruction conflict probe to detect blocked store landing',
);
for (const building of footprints) {
  assert.deepEqual(building.foundationResources, []);
  assert.deepEqual(building.resources, [], `Unexpected resource overlapping ${building.id} footprint`);
}
for (const tree of preservedMatureWoodland) {
  assert(tree.present, `Expected mature woodland tree ${tree.id} to remain preserved`);
}
for (const home of legacyHomes) {
  assert.equal(home.blocked, false, `Legacy home ${home.spaceId} door or landing blocked`);
}
