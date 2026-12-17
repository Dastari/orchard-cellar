/** Rebuild with tsx scripts/cinderwake-flow-art.ts. Add --geology after
 * composing the optional skerry and shelf art from the geology lane. */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type {
  AssetSource,
  PixelGrid,
} from "../packages/tools/src/assets/types.js";

import { shoreMasks } from "./cinderwake-shore.js";
export const falls = "prop_cf_cinder_flow_lavafall";
export const coast = "tile_cf_cinder_flow_surf";
export const reef = "prop_cf_cinder_flow_skerry";
export const shelf = "tile_cf_cinder_flow_shelf";
export const joins = ["base", "wide", "ocean", "ocean_east"];
export const edges: ReadonlyMap<number, string> = new Map([
  [0, "south_east"],
  [1, "south"],
  [2, "south_west"],
  [20, "east"],
  [22, "west"],
  [40, "north_east"],
  [41, "base"],
  [42, "north_west"],
] as const);
export const contour = (i: number) => (i === 0 ? "base" : "contour_" + i);
export function sourceFile(name: string) {
  return new URL(
    "../packages/assets/" +
      (name.startsWith("tile_")
        ? "tiles/" + name + ".tile"
        : "props/" + name + ".sprite") +
      ".json",
    import.meta.url,
  );
}
export const source = (name: string): AssetSource =>
  JSON.parse(readFileSync(sourceFile(name), "utf8"));
const tau = 2 * Math.PI;
const sequence = (n: number, draw: (i: number) => PixelGrid) =>
  Array.from({ length: n }, (_, i) => draw(i));

function curtain(grid: PixelGrid, index: number, phase: number) {
  const sea = index >= 2,
    lip = sea ? 30 : 16,
    foot = sea ? 74 : 44;
  const pixels = grid.map((row) => [...row]);
  // Follow the existing bank silhouette. Each strand travels an integral
  // number of wavelengths per loop, staggered by its fracture in the lip.
  for (let y = lip - 3; y <= foot; y++) {
    const row = pixels[y]!;
    for (let x = 0; x < row.length; x++) {
      if (row[x] === ".") continue;
      const strand = Math.floor((x + Math.sin(y * 0.31 + x * 0.13)) / 5);
      const cycle = tau * ((y - lip) / 24 - phase / 8 + strand * 0.381);
      const pulse = Math.sin(cycle) + 0.38 * Math.cos(cycle * 2 + x * 0.32);
      const tone =
        Number(row[x]) +
        (pulse > 0.72 ? 2 : pulse > 0.25 ? 1 : pulse < -0.68 ? -1 : 0);
      row[x] = String(Math.max(4, Math.min(9, tone)));
    }
  }
  // Broken crests travel out from the impact. The extra transparent tile
  // below the original pivot lets a cold wake run out over the sea.
  if (sea) for (let i = 0; i < 16; i++) pixels.push(Array(144).fill("."));
  const centre = index === 3 ? 64 : 72,
    radius = [47, 63, 49, 41][index]!;
  for (let x = centre - radius; x <= centre + radius; x++) {
    const dx = (x - centre) / radius;
    const wave = (tau * phase) / 8 + x * 0.24;
    const y = foot + Math.round(2 * Math.sin(wave) + 1.3 * Math.cos(x * 0.71));
    pixels[y]![x] = "9";
    pixels[y + 1]![x] = "8";
    if (!sea) continue;
    const front =
      80 +
      Math.round(5 * (1 - dx * dx) + Math.sin(wave) * 2 + Math.cos(x * 0.65));
    for (let j = 79; j <= front; j++) {
      const d = front - j;
      pixels[j]![x] =
        d === 0
          ? "b"
          : d === 1
            ? "c"
            : d === 2
              ? "a"
              : d === 3
                ? "4"
                : Math.sin(wave + x * 0.6 + j) > 0.15
                  ? "7"
                  : "6";
    }
    if (Math.cos(x * 0.39 - wave * 2) > 0.35) pixels[front + 2]![x] = "a";
  }
  if (sea)
    for (let i = 0; i < 13; i++) {
      const age = (phase + 3 * i) % 8;
      const x = centre + Math.round(((i - 6) * radius) / 7 + age * 0.55);
      const y = 81 - age * 2 - Math.round(2 * Math.sin(i));
      const width = 1 + Math.floor(age / 3);
      for (let j = -width; j <= width; j++)
        pixels[y]![x + j] = age < 4 ? "d" : "e";
      pixels[y - 1]![x] = "e";
    }
  return pixels.map((row) => row.join(""));
}

function animate(
  template: AssetSource,
  name: string,
  frames: AssetSource["frames"],
  fps: number,
): AssetSource {
  const groups = Object.keys(frames);
  return {
    ...template,
    name,
    frames,
    frameKinds: Object.fromEntries(
      groups.map((k) => [k, "animation" as const]),
    ),
    animationFps: Object.fromEntries(groups.map((k) => [k, fps])),
    animationLoop: Object.fromEntries(groups.map((k) => [k, true])),
    tags: ["scenery.cinderwake", "decor.animated", "native.manual-placement"],
    placement: { ...template.placement, builderAvailable: true },
  };
}
export function flowAssets(): AssetSource[] {
  const join = source("prop_cf_cinder_lavafall_join"),
    foam = source("tile_cf_cinder_coast_foam");
  const lava = animate(
    join,
    falls,
    Object.fromEntries(
      joins.map((k, i) => [
        k,
        sequence(8, (p) => {
          const rows = curtain(join.frames.base![i]!, i, p);
          return rows.concat(Array(96 - rows.length).fill(".".repeat(144)));
        }),
      ]),
    ),
    8,
  );
  const surf = animate(
    foam,
    coast,
    Object.fromEntries(
      [...edges].map(([i, k]) => [
        k,
        sequence(4, (p) => foam.frames.base![i + p * 5]!),
      ]),
    ),
    4,
  );
  return [
    {
      ...lava,
      size: [144, 96],
      sourcePalette: {
        ...join.sourcePalette,
        "9": "#ffbb43",
        a: "#35a6ed",
        b: "#2083c2",
        c: "#e5faff",
        d: "#ffe9c7bc",
        e: "#cee4ee69",
      },
      emissiveColors: [...join.emissiveColors!, "#ffbb43"],
    },
    {
      ...surf,
      sourceRegions: Object.fromEntries(
        [...edges].map(([i, k]) => [
          k,
          [0, 5, 10, 15].map(
            (offset) => foam.sourceRegions!.base![i + offset]!,
          ),
        ]),
      ),
    },
  ];
}

// Preserve occlusion holes and deep water. Move the white crest across
// the existing distance bands, keeping adjacent shelf cells in phase.
export function contourAsset(input: AssetSource, rock: boolean) {
  const grids = rock
    ? input.frames.base!.map((grid) => grid.slice(64))
    : [
        ...input.frames.base!.slice(36, 51),
        ...input.frames.base!.slice(381, 381 + shoreMasks.length - 16),
      ];
  const frames = Object.fromEntries(
    grids.map((grid, i) => [
      contour(i),
      sequence(8, (p) =>
        grid.map((row, y) =>
          [...row]
            .map((pixel, x) => {
              const band = "xzyw".indexOf(pixel);
              if (band < 0) return pixel;
              const phase =
                tau * (p / 8 + (x + y) / 16 + (rock ? i * 0.37 : 0));
              const d = Math.abs(band - 1.5 - 1.4 * Math.sin(phase));
              return d < 0.48 ? "z" : d < 1 ? "y" : d < 1.6 ? "x" : "w";
            })
            .join(""),
        ),
      ),
    ]),
  );
  const used = new Set(Object.values(frames).flat(2).join(""));
  const base = { ...input };
  delete base.emissiveColors;
  return animate(
    {
      ...base,
      ...(rock ? { size: [96, 32] as const, anchor: [48, 16] as const } : {}),
      sourcePalette: Object.fromEntries(
        Object.entries(input.sourcePalette!).filter(([k]) => used.has(k)),
      ),
    },
    rock ? reef : shelf,
    frames,
    6,
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const assets = flowAssets();
  if (process.argv.includes("--geology")) {
    const dir = process.argv[process.argv.indexOf("--geology") + 1] ?? ".";
    const read = (file: string) =>
      JSON.parse(readFileSync(dir + "/packages/assets/" + file, "utf8"));
    assets.push(
      contourAsset(read("props/prop_cf_cinder_skerry_surf.sprite.json"), true),
      contourAsset(read("tiles/tile_cf_cinder_geology.tile.json"), false),
    );
  }
  for (const asset of assets)
    writeFileSync(
      sourceFile(asset.name),
      JSON.stringify(asset, null, 2) + "\n",
    );
}
