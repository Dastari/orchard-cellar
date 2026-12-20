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
import { candidateMap, candidateRegistry } from './second-town.js';
import { site, route } from '../packages/world/src/resident-route.js';
import { compiledLiveIslandRuntime } from '../packages/studio/src/world-chunks/compiled-island.js';
import {
  serializeMapDocumentV3,
  positionCollides,
  runtimeHearthFerryNetwork,
  HEARTH_DELVE_APPROACH,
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
const additions = map.objects.filter((o) => o.id.startsWith('yarrow-'));
assert.deepEqual(additions.map((o) => o.id).sort(), ['yarrow-barn', 'yarrow-general-store']);
const originalIds = new Set(original.generatedSuppressions);
assert.deepEqual(
  map.generatedSuppressions.filter((id) => !originalIds.has(id)).sort(),
  ['resource-297486', 'resource-298316', 'resource-300827'],
);
assert.deepEqual(
  {
    ...map,
    objects: map.objects.filter((o) => !additions.includes(o)),
    generatedSuppressions: map.generatedSuppressions.filter((id) => originalIds.has(id)),
  },
  original,
  'unrelated map change',
);

const terrainDoc = terrainDocumentForMapV3(map);
// Use publication collision including authored dock walkability and traversal channels.
const island = compiledLiveIslandRuntime(
  { revision: map.revision, contentHash: 'yarrow-review', documentJson: serializeMapDocumentV3(map) },
  registry,
);
assert(island);
const collision = island.ground;
const seed = map.provenance.generatorSeed!;
const suppressed = new Set(map.generatedSuppressions);
const r = { minX: 398, maxX: 520, minY: 298, maxY: 426 };
type Tile = { tileX: number; tileY: number };
const nearby = ({ tileX: x, tileY: y }: Tile) =>
  x >= r.minX - 6 && x <= r.maxX + 6 && y >= r.minY - 6 && y <= r.maxY + 6;
const resources = island.generatedResources().filter((o) => !suppressed.has('resource-' + o.id));
const decor = generateSurvivalProceduralDecorations(seed, registry).filter(
  (o) => ![String(o.id), 'decoration-' + o.id, 'decoration:' + o.id].some((id) => suppressed.has(id)),
);
const fresh = {
  ...collision,
  obstacles: [
    ...(collision.obstacles ?? []),
    ...resources
      .filter((o) => survivalResourceBlocksMovement(o.kind, registry))
      .map((o) => survivalResourceObstacle(o.kind, o.tileX, o.tileY, registry)),
    ...decor.map((o) => survivalDecorationObstacle(o, 'ground', registry)).filter((o) => o !== null),
  ],
};

mkdirSync(output);
const network = runtimeHearthFerryNetwork(registry)!;
const tile = (x: number, y: number) => ({ tileX: x, tileY: y });
const point = (t: Tile) => site(0, t.tileX, t.tileY);
const key = (t: Tile) => [t.tileX, t.tileY].join(',');
const orchard = network.byId.get('orchard')!;
// Independent checkpoints along the resident route, from the lake to Cliffside.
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
const footprints = additions.map((o) => {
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
    landing = tile(exit.toTileX, exit.toTileY);
  assert.deepEqual(door, tile(o.tileX, o.tileY + 1));
  doors.push(door);
  both(door, landing, trail[3]!);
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
function check(world: typeof collision) {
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
  return { failed, clearances };
}
// This is a diagnostic report. Preserve both images even when a route fails.
const report = {
  scenario:
    'Authored collision alone and with all unsuppressed mature seed resources. No persisted player state.',
  bounds: r,
  seed,
  footprints,
  legs: legs.map((pair) => pair.map(key)),
  authored: check(collision),
  fresh: check(fresh),
};
console.log(report.authored, report.fresh);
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
for (const label of ['day', 'night']) {
  const name = 'yarrow';
  const width = (r.maxX - r.minX + 1) * 16,
    height = (r.maxY - r.minY + 1) * 16,
    cameraX = r.minX * 16,
    cameraY = r.minY * 16;
  const canvas = createCanvas(width, height),
    ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = false;
  const cache = new GroundChunkCache(),
    queue: WorldDepthItem[] = [];
  let lighting: WorldLightingRenderer | undefined, lightmap: TileLightmap | undefined;
  if (label === 'night') {
    const lights = mapObjectPointLights(document, registry, 0n, true).map((light) =>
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
      visible: (x, y) =>
        x >= cameraX - 96 && x <= cameraX + width + 96 && y >= cameraY - 96 && y <= cameraY + height + 96,
      enqueue,
    });
    for (const o of resources.filter(nearby)) {
      const x = o.tileX * 16 + 8,
        y = (o.tileY + 1) * 16;
      const def = runtimeResourceDefinition(registry, o);
      assert(def, o.kind);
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
  const detail = createCanvas(576, 320);
  detail
    .getContext('2d')
    .drawImage(canvas, (450 - r.minX) * 16, (350 - r.minY) * 16, 576, 320, 0, 0, 576, 320);
  await writeFile(resolve(output, 'doors-' + label + '.png'), detail.toBuffer('image/png'));
  console.log(`${name} ${label}: ${queue.length} depth entries`);
}
for (const check of [report.authored, report.fresh]) {
  assert.deepEqual(check.failed, []);
  for (const door of check.clearances) assert.deepEqual(door.blockedTiles, []);
}
for (const building of footprints) assert.deepEqual(building.foundationResources, []);
