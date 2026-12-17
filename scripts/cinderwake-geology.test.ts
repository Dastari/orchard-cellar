import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { applyCinderwakeFlow } from "./cinderwake-flow.js";
import {
  contour,
  contourAsset,
  reef,
  shelf,
  source,
} from "./cinderwake-flow-art.js";
import {
  createEmptyMapDocument,
  migrateMapDocumentV2,
  normalizeMapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  geologyAssets,
  tile,
  patch,
  rocks,
  surf,
} from "./cinderwake-geology-art.js";
import {
  applyCinderwakeGeology,
  geologyPlacements,
} from "./cinderwake-geology.js";
import { compileEmissiveFrames } from "../packages/tools/src/assets/emissive.js";
import type {
  AssetSource,
  PaletteSource,
} from "../packages/tools/src/assets/types.js";
const assets = geologyAssets();
it("keeps every shelf and skerry loop aligned with the current geology art", () => {
  expect(source(reef)).toEqual(contourAsset(source(surf), true));
  expect(source(shelf)).toEqual(contourAsset(source(tile), false));
});
it("rebuilds checked-in pixel grids and emits only hot rock and molten flow", () => {
  for (const a of assets) {
    const file = new URL(
      "../packages/assets/" +
        a.category +
        "/" +
        a.name +
        (a.category === "tiles" ? ".tile" : ".sprite") +
        ".json",
      import.meta.url,
    );
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(a);
    for (const frame of a.frames.base) {
      expect(frame.length).toBe(a.size[1]);
      expect(frame.every((row) => row.length === a.size[0])).toBe(true);
    }
  }
  const spans = compileEmissiveFrames(
    assets[0] as unknown as AssetSource,
    {} as PaletteSource,
  )!.base!;
  expect(spans.slice(32, 51).every((s) => !s.length)).toBe(true);
  expect(spans.slice(67, 131).every((s) => s.length)).toBe(true);
  expect(spans.slice(131, 141).some((s) => s.length)).toBe(true);
});
it("reskins summit scenery only and preserves masks, elevations, foreign objects and cells", () => {
  const base = migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "live-island",
      title: "Hearth",
      width: 832,
      height: 832,
    }),
  );
  const original = {
    schemaVersion: 2,
    kind: "map_prefab",
    id: "pillar",
    title: "pillar",
    width: 1,
    height: 1,
    tileSize: 16,
    pivot: { tileX: 0, tileY: 0 },
    revision: 1,
    assetRegistryRevision: "fixture",
    collection: null,
    tags: [],
    behaviors: [{ kind: "static" }],
    cells: [
      { id: "rock", tileX: 0, tileY: 0, elevation: 0, collisionMask: 1234 },
    ],
    placements: [
      {
        id: "visual",
        assetId: 1,
        assetName: "prop_cf_cinder_broad_pillar",
        visual: { kind: "state", name: "base", frameIndex: 0 },
        tileX: 0,
        tileY: 0,
        elevation: 0,
        layer: "object",
        quarterTurns: 0,
        flipX: false,
      },
    ],
  } as const;
  const o = {
    id: "summit-00001",
    prefabId: "pillar",
    prefabRevision: 1,
    tileX: 681,
    tileY: 59,
    elevation: 0,
    layer: "objects",
    quarterTurns: 0,
    flipX: false,
    enabled: true,
  } as const;
  const doc = normalizeMapDocumentV3({
    ...base,
    cells: {
      ...Object.fromEntries(
        Array.from({ length: 16 }, (_, i) => [
          700 + (i % 4) + "," + (100 + Math.floor(i / 4)),
          { biome: "volcanic_ash", elevation: 2 },
        ]),
      ),
      "681,59": { biome: "volcanic_ash", elevation: 0 },
      "680,59": { biome: "water", elevation: 0 },
    },
    objects: [o, { ...o, id: "foreign", tileX: 200 }],
    prefabs: [original],
  });
  const lookup = (name: string) => {
    const a = assets.find((v) => v.name === name)!;
    return {
      assetId: [tile, patch, rocks, surf].indexOf(name) + 2,
      anchor: [a.anchor[0]!, a.anchor[1]!] as const,
      width: a.size[0]!,
      height: a.size[1]!,
      group: "base",
      kind: "variant" as const,
      frames: a.frames.base.length,
      blocksMovement: false,
      registryRevision: "fixture",
      collision: [],
    };
  };
  const result = applyCinderwakeGeology(doc, lookup);
  expect(result.cells).toEqual(doc.cells);
  const ash = geologyPlacements(result).filter((p) => p.elevation === 2);
  expect(new Set(ash.map((p) => p.object)).size).toBe(1);
  expect(new Set(ash.map((p) => p.x + "," + p.y)).size).toBe(16);
  expect(ash.every((p) => p.asset === tile && p.layer === "ground")).toBe(true);
  expect(result.objects.find((v) => v.id === "foreign")).toEqual(
    doc.objects.find((v) => v.id === "foreign"),
  );
  const id = result.objects.find((v) => v.id === o.id)!.prefabId;
  const replacement = result.prefabs.find((p) => p.id === id)!;
  expect(replacement.cells).toEqual(original.cells);
  expect(replacement.placements.map((p) => p.assetName)).toEqual([surf, rocks]);
  expect(replacement.placements[0]?.visual?.frameIndex).toBe(
    replacement.placements[1]?.visual?.frameIndex,
  );
  const animated = applyCinderwakeFlow(result, (name) => {
    const clip = source(name);
    return {
      ...lookup(surf),
      assetId: name === reef ? 7 : 8,
      kind: "animation",
      frames: clip.frames.base!.length,
      width: clip.size[0],
      height: clip.size[1],
      anchor: clip.anchor,
    };
  });
  const pair = geologyPlacements(animated).filter((p) => p.object === o.id);
  expect(pair).toMatchObject([
    { asset: reef, clip: contour(pair[1]!.frame), layer: "ground" },
    { asset: rocks, frame: replacement.placements[1]!.visual.frameIndex },
  ]);
  expect(animated.cells).toEqual(result.cells);
  expect(animated.prefabs.find((p) => p.id === pair[0]!.prefab)?.cells).toEqual(
    original.cells,
  );
  expect(() => applyCinderwakeGeology(result, lookup)).toThrow("untreated");
});

it("provides matching, independently placeable rock and surf variants without opaque overlap", () => {
  const rockFrames = assets.find((a) => a.name === rocks)!.frames.base;
  const surfFrames = assets.find((a) => a.name === surf)!.frames.base;
  expect(assets.every((a) => a.placement.builderAvailable)).toBe(true);
  expect(new Set(rockFrames.map((rows) => rows.join(""))).size).toBe(32);
  expect(surfFrames.length).toBe(rockFrames.length);
  for (const [i, frame] of rockFrames.entries()) {
    const foam = surfFrames[i]!.join("");
    expect(foam).toContain("z");
    expect(
      [...frame.join("")].every(
        (pixel, index) => pixel === "." || foam[index] === ".",
      ),
    ).toBe(true);
  }
});

it("keeps the column recesses darker than the ash field and the cap readable", () => {
  const geology = assets.find((a) => a.name === tile)!;
  const luma = (pixel: string) => {
    const hex = (geology.sourcePalette as Record<string, string>)[pixel]!;
    return [0.2126, 0.7152, 0.0722].reduce(
      (sum, weight, i) =>
        sum + weight * parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16),
      0,
    );
  };
  const mean = (pixels: string) =>
    [...pixels].reduce((sum, pixel) => sum + luma(pixel), 0) / pixels.length;
  const wall = mean(geology.frames.base[33]!.join(""));
  const floor = mean(geology.frames.base.slice(51, 59).flat().join(""));
  expect(wall).toBeLessThan(floor);
  expect(luma("a")).toBeLessThan(wall);
  expect(luma("i")).toBeGreaterThan(floor);
});
