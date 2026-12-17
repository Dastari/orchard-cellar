import { createCanvas, GifEncoder } from "@napi-rs/canvas";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import {
  bootstrapContentRegistry,
  createEmptyMapDocument,
  createMapPrefabDocument,
  migrateMapDocumentV2,
  normalizeMapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  enqueueMapObjects,
  mapObjectPointLights,
  preloadMapObjectAssets,
} from "../packages/engine/src/map-object-presentation.js";
import { enqueueLiveMapObjects } from "../packages/engine/src/live-map-runtime.js";
import { compileEmissiveFrames } from "../packages/tools/src/assets/emissive.js";
import { loadPalette } from "../packages/tools/src/assets/load.js";
import { stableAssetId } from "../packages/tools/src/assets/asset-id.js";
import { hexToRgba } from "../packages/tools/src/assets/png.js";
import { emissiveFrameSpans, type LoadedAsset } from "@orchard/ui";
import {
  coast,
  falls,
  flowAssets,
  reef,
  shelf,
  source,
} from "./cinderwake-flow-art.js";
import { applyCinderwakeFlow } from "./cinderwake-flow.js";
import { redesignCinderwake } from "./redesign-cinderwake.js";

const assets = vi.hoisted(() => new Map<string, LoadedAsset>());
vi.mock("@orchard/ui", async (original) => ({
  ...(await original<typeof import("@orchard/ui")>()),
  loadGeneratedAsset: async (name: string) => assets.get(name),
}));
const tower = createMapPrefabDocument({ id: "tower", title: "Tower" });
const instance = {
  id: "hearth-cinder-caldera-tower",
  tileX: 721,
  tileY: 100,
  elevation: 3,
  prefabId: tower.id,
  prefabRevision: tower.revision,
  layer: "objects",
  quarterTurns: 0,
  flipX: false,
  enabled: true,
} as const;
const base = normalizeMapDocumentV3({
  ...migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "live-island",
      title: "Hearth",
      width: 832,
      height: 832,
    }),
  ),
  prefabs: [tower],
  objects: [instance],
});
const lookup = (name: string) => {
  const timed = [falls, reef, shelf, coast].includes(name);
  const a =
    timed || name === "prop_cf_cinder_lavafall_join" ? source(name) : undefined;
  return {
    assetId: stableAssetId(name),
    registryRevision: "fixture",
    width: a?.size[0] ?? 16,
    height: a?.size[1] ?? 16,
    anchor: a?.anchor ?? ([8, 15] as const),
    group: "base",
    frames: a?.frames.base?.length ?? 261,
    kind: timed ? ("animation" as const) : ("variant" as const),
    blocksMovement: false,
    collision: [],
  };
};
it("retains all projected lips and replaces the authored coast in place", () => {
  const { document } = redesignCinderwake(base, lookup);
  const result = applyCinderwakeFlow(document, lookup);
  const mapping = new Map(result.prefabs.map((p) => [p.id, p.placements[0]]));
  const original = new Map(
    document.prefabs.map((p) => [p.id, p.placements[0]]),
  );
  let inland = 0,
    sea = 0,
    waves = 0;
  for (const [i, o] of document.objects.entries()) {
    const v = original.get(o.prefabId);
    const next = result.objects[i]!;
    if (next.prefabId === o.prefabId) {
      expect(v?.assetName).not.toBe("tile_cf_cinder_coast_foam");
      continue;
    }
    expect(next).toEqual({ ...o, prefabId: next.prefabId });
    const replacement = mapping.get(next.prefabId)!;
    expect(replacement.visual.kind).toBe("animation");
    if (replacement.assetName === falls) {
      expect(replacement.visual.name).toBe(
        ["base", "wide", "ocean", "ocean_east"][v!.visual.frameIndex],
      );
      if (v!.visual.frameIndex < 2) inland++;
      else sea++;
    } else if (replacement.assetName === coast) waves++;
  }
  expect([inland, sea]).toEqual([7, 2]);
  expect(waves).toBeGreaterThan(100);
  expect(applyCinderwakeFlow(result, lookup)).toBe(result);
}, 30000);

// Pack just the selected sources into memory. Only atlas I/O is substituted.
// Both production draw paths use real canvas pixels and native span selection.
it("plays each clip through engine and Studio live-map draws across two wraps", async () => {
  const palette = await loadPalette();
  const registry = bootstrapContentRegistry();
  for (const a of flowAssets()) expect(source(a.name)).toEqual(a);
  const samples = new Map<
    string,
    (ms: number) => import("@napi-rs/canvas").Canvas
  >();
  const examples = [
    [falls, "base", "Inland fall"],
    [falls, "ocean_east", "East sea outlet"],
    [coast, "base", "Open coast"],
    [shelf, "contour_1", "Cliff edge"],
    [reef, "contour_2", "Rock surf"],
  ] as const;
  const proof = createCanvas(144 * 5 + 140, 96 * examples.length),
    proofContext = proof.getContext("2d");
  proofContext.fillStyle = "#152333";
  proofContext.fillRect(0, 0, proof.width, proof.height);
  proofContext.fillStyle = "#edf5ff";
  proofContext.font = "bold 14px sans-serif";
  examples.forEach((example, i) =>
    proofContext.fillText(example[2], 12, 96 * i + 49),
  );
  for (const name of [falls, coast, shelf, reef]) {
    const a = source(name),
      [width, height] = a.size;
    const groups = Object.entries(a.frames);
    const image = createCanvas(width * 8, height * groups.length),
      ctx = image.getContext("2d");
    const colors = new Map(
      Object.entries(a.sourcePalette!).map(([k, v]) => [k, hexToRgba(v)]),
    );
    const animations = Object.fromEntries(
      groups.map(([key, frames], j) => [
        key,
        frames.map((grid, i) => {
          const pixels = ctx.createImageData(width, height);
          grid.forEach((row, y) =>
            [...row].forEach((c, x) => {
              if (c !== ".")
                pixels.data.set(colors.get(c)!, (y * width + x) * 4);
            }),
          );
          ctx.putImageData(pixels, i * width, j * height);
          return {
            x: i * width,
            y: j * height,
            width,
            height,
            durationTicks: 1,
          };
        }),
      ]),
    );
    const animationMeta = Object.fromEntries(
      groups.map(([k]) => [
        k,
        { fps: a.animationFps![k]!, loop: a.animationLoop![k]! },
      ]),
    );
    const asset = {
      name,
      image,
      anchor: a.anchor,
      metadata: { animations, animationMeta },
      emissiveFrames: compileEmissiveFrames(a, palette),
    } as unknown as LoadedAsset;
    assets.set(name, asset);
    for (const [group, frames] of groups) {
      const ground = name.startsWith("tile_");
      const p = {
        ...tower,
        placements: [
          {
            id: "flow",
            assetName: name,
            assetId: stableAssetId(name),
            tileX: 0,
            tileY: 0,
            elevation: 0,
            quarterTurns: 0,
            flipX: false,
            layer: ground ? ("ground" as const) : ("object" as const),
            visual: { kind: "animation" as const, name: group, frameIndex: 0 },
          } as const,
        ],
      };
      const doc = {
        ...base,
        prefabs: [p],
        objects: [
          {
            ...instance,
            layer: ground ? ("ground" as const) : ("objects" as const),
          },
        ],
      };
      await preloadMapObjectAssets(doc);
      const render = (timeMs: number, studio: boolean) => {
        const canvas = createCanvas(width, height);
        (studio ? enqueueLiveMapObjects : enqueueMapObjects)(doc, {
          context: canvas.getContext(
            "2d",
          ) as unknown as CanvasRenderingContext2D,
          cameraX: instance.tileX * 16 + 8 - a.anchor[0],
          cameraY: (instance.tileY + 1) * 16 - (ground ? 16 : a.anchor[1]),
          scale: 1,
          timeMs,
          visible: () => true,
          enqueue: (_x, _y, item) => item.draw(),
        });
        return canvas;
      };
      samples.set(name + "/" + group, (ms) => render(ms, true));
      const fps = animationMeta[group]!.fps;
      expect(animationMeta[group]!.loop).toBe(true);
      const observed = new Set<string>();
      for (let i = 0; i < frames.length; i++) {
        const ms = ((i + 0.1) * 1000) / fps;
        const draw = render(ms, false);
        const rgba = draw.data();
        expect(
          rgba.equals(render(ms + (frames.length * 1000) / fps, true).data()),
        ).toBe(true);
        expect(
          rgba.equals(render(ms + (frames.length * 2000) / fps, false).data()),
        ).toBe(true);
        observed.add(draw.toBuffer("image/png").toString("base64"));
        if (name === falls) {
          const spans = emissiveFrameSpans(asset, animations[group]![i]!)!;
          const mask = new Uint8Array(width * height);
          for (let n = 0; n < spans.length; n += 3) {
            const start = spans[n]! * width + spans[n + 1]!;
            mask.fill(1, start, start + spans[n + 2]!);
          }
          expect(mask).toEqual(
            Uint8Array.from([...frames[i]!.join("")], (c) =>
              Number(/[4-9]/.test(c)),
            ),
          );
          const lights = mapObjectPointLights(
            doc,
            registry,
            BigInt(Math.ceil((i * 1000) / fps / 50)),
          );
          expect(lights).toHaveLength(1);
          let x = 0,
            y = 0,
            n = 0;
          mask.forEach((lit, j) => {
            if (lit) {
              x += (j % width) + 0.5;
              y += Math.floor(j / width) + 0.5;
              n++;
            }
          });
          expect(lights[0]!.worldX).toBeCloseTo(
            instance.tileX * 16 + 8 + x / n - a.anchor[0],
          );
          expect(lights[0]!.worldY).toBeCloseTo(
            (instance.tileY + 1) * 16 + y / n - a.anchor[1],
          );
        }
        if (name === falls && (group === "base" || group === "wide"))
          expect(frames[i]!.join("")).not.toMatch(/[abcde]/);
        const row = examples.findIndex(
          ([asset, clip]) => asset === name && clip === group,
        );
        if (row >= 0 && i % (frames.length / 4) === 0) {
          const y = row * 96 + (96 - height) / 2;
          const offset = (144 - width) / 2;
          proofContext.drawImage(
            draw,
            140 + offset + ((i * 4) / frames.length) * 144,
            y,
          );
          if (!i)
            proofContext.drawImage(
              render((1000 * frames.length) / fps, true),
              716 + offset,
              y,
            );
        }
      }
      expect(observed.size, name + "/" + group).toBe(frames.length);
    }
  }
  // Optional contact proof with the matching geology source behind the surf.
  const root = process.env.CINDERWAKE_GEOLOGY;
  if (root && process.env.CINDERWAKE_FLOW_GIF) {
    const rock = JSON.parse(
      readFileSync(
        root + "/packages/assets/props/prop_cf_cinder_skerries.sprite.json",
        "utf8",
      ),
    ) as ReturnType<typeof source>;
    const canvas = createCanvas(440, 192),
      ctx = canvas.getContext("2d");
    const gif = new GifEncoder(canvas.width, canvas.height, { repeat: 0 });
    ctx.scale(2, 2);
    ctx.imageSmoothingEnabled = false;
    // 4s is the common period of eight frames at 6 and 8 fps.
    for (let i = 0; i < 96; i++) {
      const ms = (i * 1000) / 24;
      ctx.fillStyle = "#104978";
      ctx.fillRect(0, 0, 220, 96);
      ctx.drawImage(samples.get(falls + "/ocean_east")!(ms), -3, 0);
      rock.frames.base![2]!.forEach((row, y) =>
        [...row].forEach((c, x) => {
          if (c !== ".") {
            ctx.fillStyle = rock.sourcePalette![c]!;
            ctx.fillRect(121 + x, y, 1, 1);
          }
        }),
      );
      ctx.drawImage(samples.get(reef + "/contour_2")!(ms), 121, 64);
      gif.addFrame(canvas.data(), canvas.width, canvas.height, {
        delay: i % 6 === 5 ? 50 : 40,
      });
    }
    writeFileSync(process.env.CINDERWAKE_FLOW_GIF, gif.finish());
  }
  if (process.env.CINDERWAKE_FLOW_PROOF)
    writeFileSync(
      process.env.CINDERWAKE_FLOW_PROOF,
      proof.toBuffer("image/png"),
    );
}, 30000);
