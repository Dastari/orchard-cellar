import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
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
import { applyCinderwakeGeology } from "./cinderwake-geology.js";
import { compileEmissiveFrames } from "../packages/tools/src/assets/emissive.js";
import type {
  AssetSource,
  PaletteSource,
} from "../packages/tools/src/assets/types.js";
const assets = geologyAssets();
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
