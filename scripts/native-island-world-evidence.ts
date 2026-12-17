/** Real engine candidate captures: no alternate renderer or world writes. */
import { readFile, readdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createCanvas,
  GifEncoder,
  Image,
  ImageData,
  type Canvas,
} from "@napi-rs/canvas";
import {
  parseMapDocumentV3,
  bootstrapContentRegistry,
  serializeMapDocumentV3ForTransport,
  terrainDocumentForMapV3,
  HEARTH_ISLANDS,
} from "../packages/sim/src/index.js";
import {
  loadGeneratedAsset,
  type BuiltAssetRecord,
  type LoadedAsset,
} from "../packages/ui/src/index.js";
import { GroundChunkCache } from "../packages/engine/src/ground-cache.js";
import { terrainArrayForMapDocument } from "../packages/engine/src/editor-terrain.js";
import {
  MAP_EDITOR_ASSET_NAMES,
  type OverworldArt,
} from "../packages/engine/src/overworld-art.js";
import { enqueueRaisedTerrainDepth } from "../packages/engine/src/raised-terrain-depth.js";
import {
  enqueueMapObjects,
  preloadMapObjectAssets,
  mapObjectAssetsReady,
  mapObjectPointLights,
  mapObjectLightOccluders,
} from "../packages/engine/src/map-object-presentation.js";
import { TERRAIN_ARRAY_MAP_OBJECT_SAMPLER } from "../packages/engine/src/terrain-array-map-object-sampler.js";
import { projectPointLightToTerrain } from "../packages/engine/src/light-projection.js";
import { createLightOcclusionMap } from "../packages/engine/src/light-occlusion.js";
import {
  WorldLightingRenderer,
  celestialCastersFromOcclusion,
} from "../packages/engine/src/world-lighting-renderer.js";
import { celestialLightingAtCalendar } from "../packages/engine/src/celestial-lighting.js";
import { TileLightmap } from "../packages/engine/src/lighting.js";
import { setGroundLightSource } from "../packages/engine/src/ground-light-source.js";
import { terrainElevationAtWorldFoot } from "../packages/engine/src/terrain-sampling.js";
import { publicationRegistry } from "../packages/studio/src/world-chunks/publication-materialize.js";
import {
  terrainProjectedDepthAtFoot,
  terrainProjectedElevationAtFoot,
  terrainProjectedSortOffset,
} from "../packages/engine/src/terrain-sampling.js";
import {
  sortWorldDepthItems,
  type WorldDepthItem,
} from "../packages/engine/src/renderer.js";
import { redesignWillowharbour } from "./redesign-willowharbour.js";
import {
  applyCinderwakeGeology,
  geologyPlacements,
} from "./cinderwake-geology.js";
import { applyCinderwakeFlow } from "./cinderwake-flow.js";
import { redesignCinderwake } from "./redesign-cinderwake.js";
import {
  validateIslandRedesign,
  validateNativeIslandDesigns,
} from "./native-island-validation.js";
import { applyNativeIslandDesigns } from "./apply-native-island-designs.js";
import { lavaLightProof } from "./native-island-light-proof.js";

const root = resolve(import.meta.dirname, ".."),
  generated = resolve(root, "packages/assets/generated");
const output = resolve(
  process.argv[2] ?? resolve(root, "output/island-world-update-20261002"),
);
class LocalImage extends Image {
  constructor() {
    super();
    const nativeSrc = Object.getOwnPropertyDescriptor(Image.prototype, "src")!;
    Object.defineProperty(this, "src", {
      get: () => nativeSrc.get!.call(this),
      set: (value: string | Uint8Array) =>
        nativeSrc.set!.call(
          this,
          typeof value === "string" && value.startsWith("/generated/")
            ? readFileSync(
                resolve(
                  generated,
                  value.split("?")[0]!.slice("/generated/".length),
                ),
              )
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
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (url.startsWith("/generated/")) {
    const bytes = await readFile(
      resolve(generated, url.split("?")[0]!.slice("/generated/".length)),
    );
    return new Response(bytes, {
      headers: { "Content-Type": "application/json" },
    });
  }
  return realFetch(input, init);
};
const records: Record<string, BuiltAssetRecord> = {};
for (const file of await readdir(generated))
  if (/^atlas_.*\.meta\.json$/.test(file))
    Object.assign(
      records,
      JSON.parse(await readFile(resolve(generated, file), "utf8")).assets,
    );
const revision = JSON.parse(
  await readFile(resolve(generated, "atlas.packs.json"), "utf8"),
).revision;
const lookup = (name: string) => {
  const a = records[name];
  if (!a) throw Error(`asset_missing:${name}`);
  const kind = a.variants.base
      ? ("variant" as const)
      : a.animations.base
        ? ("animation" as const)
        : ("state" as const),
    frames =
      kind === "state"
        ? [a.states.base!]
        : kind === "variant"
          ? a.variants.base!
          : a.animations.base!;
  return {
    blocksMovement: a.placement?.blocksMovement ?? false,
    registryRevision: revision,
    collision: a.collision ?? [],
    assetId: a.assetId,
    anchor: a.anchor,
    width: frames[0]!.width,
    height: frames[0]!.height,
    kind,
    group: "base",
    frames: frames.length,
  };
};
const base = parseMapDocumentV3(
  await readFile(resolve(output, "live-map.json"), "utf8"),
);
const flow = process.argv[3] === "--flow";
const geology = flow || process.argv[3] === "--geology";
const redesign = geology || process.argv[3] === "--redesign";
let comparison = base;
if (process.argv[3] && !redesign) throw Error("unknown_island_mode");
function composeRedesign() {
  const town = redesignWillowharbour(base, lookup);
  const summit = redesignCinderwake(town.document, lookup);
  if (geology) {
    comparison = summit.document;
    summit.document = applyCinderwakeGeology(summit.document, lookup);
    if (flow) summit.document = applyCinderwakeFlow(summit.document, lookup);
  }
  return {
    document: summit.document,
    acceptance: validateIslandRedesign(base, town.document, summit.document),
    report: {
      offline: true,
      lightingRegistry: "bootstrap",
      willowharbour: town.report,
      cinderwake: summit.report,
    },
  };
}
function composeOriginal() {
  const result = applyNativeIslandDesigns(base, lookup);
  return {
    ...result,
    acceptance: validateNativeIslandDesigns(base, result.document),
  };
}
const {
  document: map,
  report,
  acceptance,
} = redesign ? composeRedesign() : composeOriginal();
await writeFile(
  resolve(output, "candidate-map.json"),
  serializeMapDocumentV3ForTransport(map),
);
await writeFile(
  resolve(output, "candidate-delta.json"),
  JSON.stringify(acceptance.delta),
);
await writeFile(
  resolve(output, "walking-report.json"),
  JSON.stringify(acceptance.report, null, 2) + "\n",
);
console.log(JSON.stringify(acceptance.report));
await writeFile(
  resolve(output, "candidate-report.json"),
  JSON.stringify(report, null, 2) + "\n",
);
if (geology) {
  await writeFile(
    resolve(output, "geology-placements.json"),
    JSON.stringify(geologyPlacements(map)),
  );
}
await preloadMapObjectAssets(comparison);
await preloadMapObjectAssets(map);
if (!mapObjectAssetsReady(map)) throw Error("object_art_not_ready");
const assets = new Map<string, LoadedAsset>();
await Promise.all(
  [
    ...new Set([
      ...Object.keys(records).filter((n) => n.startsWith("tile_")),
      ...Object.values(MAP_EDITOR_ASSET_NAMES),
    ]),
  ]
    .filter((n) => records[n])
    .map(async (n) => assets.set(n, await loadGeneratedAsset(n))),
);
const named = MAP_EDITOR_ASSET_NAMES as Record<string, string>,
  terrainAssets = Object.fromEntries(
    [...assets].filter(([n]) => n.startsWith("tile_")),
  );
const art = new Proxy(
  { terrainAssets },
  {
    get: (t, k) =>
      k === "terrainAssets"
        ? t.terrainAssets
        : typeof k === "string"
          ? assets.get(named[k] ?? k)
          : undefined,
  },
) as unknown as OverworldArt;
const registry = redesign
  ? bootstrapContentRegistry()
  : publicationRegistry(
      JSON.parse(await readFile(resolve(output, "live-state.json"), "utf8"))
        .contentRows,
    );
for (const [label, document] of [
  ["before", comparison],
  ["after", map],
  ["night", map],
] as const) {
  // The unmodified candidate uses the original cliff bank as well as its original stamps.
  if (geology) {
    const bank = "tile_cf_cinder_escarpment";
    if (label === "before") delete terrainAssets[bank];
    else terrainAssets[bank] = assets.get(bank)!;
  }
  const terrain = terrainArrayForMapDocument(
    terrainDocumentForMapV3(document),
    undefined,
    document,
    { includeTerrainPlaneCollision: false },
  );
  for (const [name, r] of Object.entries(HEARTH_ISLANDS)) {
    if ((geology || label === "night") && name !== "cinderwake") continue;
    const width = (r.maxX - r.minX + 1) * 16,
      height = (r.maxY - r.minY + 1) * 16,
      cameraX = r.minX * 16,
      cameraY = r.minY * 16;
    const canvas = createCanvas(width, height),
      ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
    ctx.imageSmoothingEnabled = false;
    const cache = new GroundChunkCache(),
      queue: WorldDepthItem[] = [];
    let lighting: WorldLightingRenderer | undefined,
      lightmap: TileLightmap | undefined;
    if (label === "night") {
      const lights = mapObjectPointLights(document, registry, 0n, true).map(
        (light) =>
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
        mapObjectLightOccluders(
          document,
          terrain,
          TERRAIN_ARRAY_MAP_OBJECT_SAMPLER,
          registry,
          0,
        ),
        art.terrainAssets?.["tile_cf_volcanic_cliff"] ?? art.cliff,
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
        "unified",
        true,
      );
      lighting.begin(
        sky,
        celestialCastersFromOcclusion(
          occlusion,
          lighting.mapper,
          cameraX,
          cameraY,
          width,
          height,
        ),
        [],
        lightmap,
        cameraX,
        cameraY,
        width,
        height,
      );
      const renderer = lighting;
      setGroundLightSource(ctx, (source, x, y, level) =>
        renderer.groundSource(source, x, y, level),
      );
      let strongestAshReceiver = { r: 0, g: 0, b: 0 };
      for (const light of lights.filter(
        (l) => l.color.r === 251 && l.color.g === 107,
      )) {
        const level = light.elevationLayer ?? 0;
        const tx = Math.floor(light.worldX / 16),
          ty = Math.floor(renderer.mapper.logicalY(light.worldY, level) / 16);
        for (let dy = -4; dy <= 4; dy++)
          for (let dx = -4; dx <= 4; dx++) {
            const x = tx + dx,
              y = ty + dy,
              cell = document.cells[`${x},${y}`];
            if (
              cell?.biome !== "volcanic_ash" ||
              cell.collisionReason === "lava" ||
              terrainElevationAtWorldFoot(terrain, x * 16 + 8, (y + 1) * 16) !==
                level
            )
              continue;
            const local = lightmap.sampleReceiverLight(
              x * 16 + 8,
              renderer.mapper.projectedY(y * 16 + 8, level),
              level,
              "flat",
            );
            if (local.r > strongestAshReceiver.r) strongestAshReceiver = local;
          }
      }
      if (strongestAshReceiver.r === 0)
        throw Error("native_lava_casts_no_ash_light");
      await writeFile(
        resolve(output, "lava-lighting-report.json"),
        JSON.stringify(
          {
            nativeEmitters: lights.filter(
              (l) =>
                l.worldX >= cameraX &&
                l.worldX <= cameraX + width &&
                l.worldY >= cameraY - 128 &&
                l.worldY <= cameraY + height,
            ).length,
            source:
              "mapObjectPointLights; selected native emissive masks; actual light projection/terrain occlusion/receiver pipeline",
            midnightDiffuse: sky.diffuse,
            strongestAshReceiver,
          },
          null,
          2,
        ) + "\n",
      );
    }
    function frame(
      canvas: Canvas,
      cameraX: number,
      cameraY: number,
      timeMs: number,
      records: typeof document,
    ) {
      const { width, height } = canvas;
      const ctx = canvas.getContext(
        "2d",
      ) as unknown as CanvasRenderingContext2D;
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
          ? (x, y, level, face, draw) =>
              lighting!.drawReceiver(ctx, x, y, level, face, draw)
          : undefined,
      );
      enqueueMapObjects(records, {
        connectionDocument: document,
        context: ctx,
        cameraX,
        cameraY,
        scale: 1,
        timeMs,
        visible: (x, y) =>
          x >= cameraX - 96 &&
          x <= cameraX + width + 96 &&
          y >= cameraY - 96 &&
          y <= cameraY + height + 96,
        enqueue: (x, y, item) => {
          const projection = terrainProjectedDepthAtFoot(terrain, x, y),
            elevation = terrainProjectedElevationAtFoot(terrain, x, y);
          queue.push({
            ...item,
            footY: item.footY - projection,
            depthOffset:
              item.depthOffset ?? terrainProjectedSortOffset(elevation),
            elevationLayer:
              item.elevationLayer ?? Math.ceil(Math.max(0, elevation - 0.001)),
            draw: () => {
              ctx.save();
              ctx.translate(0, -projection);
              if (lighting)
                lighting.drawReceiver(
                  ctx,
                  x,
                  y,
                  terrainElevationAtWorldFoot(terrain, x, y),
                  item.depthPhase === "surface" ? "flat" : "south",
                  item.draw,
                );
              else item.draw();
              ctx.restore();
            },
          });
        },
      });
      for (const item of sortWorldDepthItems(queue)) item.draw();
    }
    frame(canvas, cameraX, cameraY, 0, document);
    await writeFile(
      resolve(output, `${name}-${label}.png`),
      canvas.toBuffer("image/png"),
    );
    console.log(`${name} ${label}: ${queue.length} depth entries`);
    if (flow && label === "after" && name === "cinderwake") {
      // Sample the real scene at 24 Hz for the common four-second loop of
      // the 8 fps falls and 6 fps surf. Keep the original placement order.
      // Leave a gutter between distant cameras so unrelated shores never
      // look like a broken stretch of continuous coastline.
      const width = 336,
        height = 176,
        gutter = 12,
        header = 32;
      const shots = (
        [
          ["Inland lavafall", 697, 186],
          ["South sea outlet", 706, 225],
          ["East sea outlet", 767, 192],
          ["Offshore stacks", 733, 226],
        ] as const
      ).map(([title, x, y], i) => ({
        title,
        left: gutter + (i % 2) * (width + gutter),
        top: header + Math.floor(i / 2) * (height + header),
        x: x * 16 + 8 - width / 2,
        y: y * 16 - height / 2,
        canvas: createCanvas(width, height),
        records: {
          ...document,
          objects: document.objects.filter(
            (o) => Math.abs(o.tileX - x) <= 18 && Math.abs(o.tileY - y) <= 18,
          ),
        },
        first: Buffer.alloc(0),
        changed: false,
      }));
      const board = createCanvas(
          2 * width + 3 * gutter,
          2 * (height + header) + gutter,
        ),
        context = board.getContext("2d");
      context.fillStyle = "#101a26";
      context.fillRect(0, 0, board.width, board.height);
      context.fillStyle = "#e0ebf6";
      context.font = "bold 14px sans-serif";
      for (const shot of shots)
        context.fillText(shot.title, shot.left, shot.top - 10);
      const gif = new GifEncoder(board.width, board.height, { repeat: 0 });
      for (let i = 0; i < 96; i++) {
        for (const shot of shots) {
          frame(shot.canvas, shot.x, shot.y, (i * 1000) / 24, shot.records);
          if (i === 0) {
            shot.first = Buffer.from(shot.canvas.data());
            const reference = ctx.getImageData(
              shot.x - cameraX,
              shot.y - cameraY,
              width,
              height,
            );
            if (!shot.first.equals(Buffer.from(reference.data)))
              throw Error(
                "Cinderwake preview differs from full scene at " + shot.title,
              );
          } else if (!shot.changed)
            shot.changed = !shot.first.equals(shot.canvas.data());
          context.drawImage(shot.canvas, shot.left, shot.top);
        }
        if (i === 0)
          await writeFile(
            resolve(output, "cinderwake-flow.png"),
            board.toBuffer("image/png"),
          );
        gif.addFrame(board.data(), board.width, board.height, {
          delay: i % 6 === 5 ? 50 : 40,
        });
      }
      if (shots.some((shot) => !shot.changed))
        throw Error("static_cinderwake_flow_sample");
      await writeFile(resolve(output, "cinderwake-flow.gif"), gif.finish());
    }
    setGroundLightSource(ctx);
    lighting?.frames.reset();
    lightmap?.reset();
  }
}
const proof = lavaLightProof(art, assets);
if (
  proof.stats.some(
    (stat) =>
      !(stat as { groundPathEmissivePreserved: boolean })
        .groundPathEmissivePreserved,
  )
)
  throw Error("native_lava_ground_emission_lost");
await writeFile(
  resolve(output, "lava-occlusion-proof.png"),
  (proof.board as unknown as Canvas).toBuffer("image/png"),
);
await writeFile(
  resolve(output, "lava-occlusion-proof.json"),
  JSON.stringify(proof.stats, null, 2) + "\n",
);
console.log(JSON.stringify(report));
