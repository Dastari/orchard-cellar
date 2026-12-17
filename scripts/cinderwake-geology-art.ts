/** Original indexed pixel art. Run with tsx to rebuild the five source assets. */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { shoreMasks } from "./cinderwake-shore.js";
const sourcePalette = JSON.parse(
  readFileSync(
    new URL("../art/custom/cinderwake.palette.json", import.meta.url),
    "utf8",
  ),
) as Record<string, string>;
export const surf = "prop_cf_cinder_skerry_surf";
export const cliff = "tile_cf_cinder_escarpment",
  tile = "tile_cf_cinder_geology",
  patch = "prop_cf_cinder_swell",
  rocks = "prop_cf_cinder_skerries";
function hash(x: number, y: number) {
  let n = Math.imul(x + 471, 374761393) + Math.imul(y + 113, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function grid(size: number, pixel: (x: number, y: number) => string) {
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => pixel(x, y)).join(""),
  );
}
// Sample a toroidal 128px field. Keep pre-existing non-floor frame IDs stable.
export function ashFrame(x: number, y: number, hot = false) {
  const phase = (x & 7) + 8 * (y & 7);
  return phase < 8 ? (hot ? 59 : 51) + phase : (hot ? 325 : 269) + phase - 8;
}
export function ash(x: number, y: number, hot: boolean) {
  x &= 127;
  y &= 127;
  const cellX = 128 / 13,
    cellY = 128 / 14;
  // Two nearest fracture centres define the joint and its lit lip.
  let first = Infinity,
    second = Infinity,
    tone = 0;
  for (let j = Math.floor(y / cellY) - 1; j <= Math.floor(y / cellY) + 1; j++)
    for (
      let i = Math.floor(x / cellX) - 1;
      i <= Math.floor(x / cellX) + 1;
      i++
    ) {
      const u = (i + 13) % 13,
        v = (j + 14) % 14;
      const dist = Math.hypot(
        x - i * cellX - 2 - 6 * hash(u, v),
        y - j * cellY - 2 - 5 * hash(v, u),
      );
      if (dist < first) {
        second = first;
        first = dist;
        tone = hash(u + 91, v);
      } else second = Math.min(second, dist);
    }
  const seam = second - first;
  if (seam < 0.79) return hot && tone > 0.51 ? (seam < 0.17 ? "o" : "k") : "c";
  // Catch the light on the narrow chipped lip without raising the whole field.
  if (seam < 1.55) return hot && tone > 0.51 ? "j" : tone > 0.34 ? "R" : "f";
  return hash(x, y) < 0.04
    ? "d"
    : tone < 0.24
      ? "e"
      : tone > 0.84
        ? "g"
        : tone > 0.73
          ? "R"
          : "f";
}
function lava(x: number, y: number, mask: number) {
  const angle = Math.PI / 64;
  const wave =
    Math.sin(y * angle * 2 + Math.sin(x * angle)) +
    Math.sin(x * angle * 3 + y * angle);
  const channel = x * angle * 3 + 1.5 * Math.sin(y * angle) + 0.35 * wave;
  const flow =
    Math.sin(channel) +
    0.43 * Math.cos(channel * 2 + y * angle * 3) +
    0.19 * Math.sin(x * angle * 9 + wave * 2) +
    hash(x, y) * 0.08;
  const bank =
    Math.min(
      mask & 1 ? y : 40,
      mask & 2 ? 15 - (x % 16) : 40,
      mask & 4 ? 15 - (y % 16) : 40,
      mask & 8 ? x % 16 : 40,
    ) +
    0.85 * wave +
    hash(x, y) * 0.7;
  if (bank < 1.2) return "j";
  if (bank < 3) return "k";
  if (bank < 5) return "l";
  if (bank < 7) return "m";
  if (mask) return bank < 10 ? "m" : "n";
  return flow > 1.44
    ? "p"
    : flow > 1.02
      ? "o"
      : flow > -0.48
        ? "n"
        : flow > -1.47
          ? "m"
          : "l";
}
function column(x: number, y: number, row: number) {
  const u = x % 8,
    top = [2, 1, 1, 0, 0, 1, 1, 2][u]!,
    depth = row * 16 + y;
  if (depth < top + 2) return "f";
  if (depth === top + 2) return "h";
  if (depth === top + 3) return "i";
  if (depth === top + 4) return "b";
  if (depth > 43 + top) return depth === 44 + top ? "d" : "a";
  return (hash(x, Math.floor(depth / 6)) < 0.14 ? "abddccbb" : "acfedccb")[u]!;
}
function sea(x: number, y: number) {
  const ripple = hash(Math.floor((x + (y % 5)) / 5), y);
  return ripple > 0.988 ? "v" : ripple > 0.88 ? "u" : ripple < 0.09 ? "s" : "t";
}
function foam(x: number, y: number, mask: number) {
  const d =
    Math.min(
      mask & 1 ? y : 40,
      mask & 2 ? 15 - x : 40,
      mask & 4 ? 15 - y : 40,
      mask & 8 ? x : 40,
      mask & 16 ? Math.hypot(15 - x, y) : 40,
      mask & 32 ? Math.hypot(15 - x, 15 - y) : 40,
      mask & 64 ? Math.hypot(x, 15 - y) : 40,
      mask & 128 ? Math.hypot(x, y) : 40,
    ) +
    Math.sin(((x + y) * Math.PI) / 8) +
    hash(x, y);
  return d < 1
    ? "v"
    : d < 2
      ? "x"
      : d < 3
        ? "z"
        : d < 4
          ? "y"
          : d < 6
            ? "w"
            : d < 9
              ? "v"
              : sea(x, y);
}
function skerry(seed: number, foamOnly = false) {
  const pixels = Array.from({ length: 96 }, () => Array<string>(96).fill("."));
  const contact = Array.from({ length: 96 }, () =>
    Array<number>(96).fill(Infinity),
  );
  function spire(cx: number, base: number, r: number, height: number) {
    for (let y = -10; y <= 10; y++)
      for (let x = -r - 9; x <= r + 9; x++) {
        const d = Math.hypot(Math.max(0, Math.abs(x) - r + 3), y * 1.28);
        contact[base + y]![cx + x] = Math.min(contact[base + y]![cx + x]!, d);
      }
    for (let y = -height; y <= 4; y++)
      for (let x = -r; x <= r; x++) {
        const slope = Math.floor(Math.abs(x) * 0.47);
        const h = y + height - slope,
          edge = r - Math.abs(x) - Math.floor(-y / 22);
        if (h < 0 || edge < 0 || y > 4 - slope) continue;
        pixels[base + y]![cx + x] =
          edge === 0 || h === 0 || y === 4 - slope
            ? "a"
            : h < 4
              ? "g"
              : h === 4
                ? "i"
                : h === 5
                  ? "b"
                  : edge === 1 && x < 0
                    ? "h"
                    : y > 0
                      ? "b"
                      : x < -r * 0.4
                        ? hash(x, Math.floor(y / 9)) > 0.8
                          ? "f"
                          : "e"
                        : x < 1
                          ? "d"
                          : x < r * 0.65
                            ? "c"
                            : "b";
      }
  }
  const big = seed < 12,
    count = big ? 3 + (seed % 3) : 1 + (seed % 4);
  for (let j = 0; j < count; j++) {
    const radius = big
      ? 7 + Math.floor(hash(seed, j + 8) * 5)
      : 4 + Math.floor(hash(j, seed) * 4);
    const base = (big ? 70 : 76) + Math.floor(hash(j + 19, seed) * 4) + j;
    spire(
      48 + Math.round((j - (count - 1) / 2) * (big ? 13 : 9)),
      base,
      radius,
      Math.floor((big ? 18 : 5) + hash(seed, j) * (big ? 48 : 26)),
    );
  }
  if (foamOnly)
    return grid(96, (x, y) => {
      if (pixels[y]![x] !== ".") return ".";
      const d = contact[y]![x]! + hash(x, y) * 1.6;
      return d < 5
        ? "r"
        : d < 6
          ? "x"
          : d < 7
            ? "z"
            : d < 8
              ? "y"
              : d < 9
                ? "w"
                : ".";
    });
  return pixels.map((row) => row.join(""));
}
export function geologyAssets() {
  const frames: string[][] = [];
  // Transparent shelf at the limits of an authored ocean region.
  function shelf(distance: number, x: number, y: number) {
    return "BCDEFGHIJKLMNOPQ"[
      Math.min(15, Math.floor(distance / 4 + hash(x, y)))
    ]!;
  }
  for (let i = 0; i < 16; i++)
    frames.push(
      grid(16, (x, y) =>
        shelf((i % 4) * 16 + [y, 15 - x, 15 - y, x][Math.floor(i / 4)]!, x, y),
      ),
    );
  for (let mask = 0; mask < 16; mask++)
    frames.push(grid(16, (x, y) => lava(x, y, mask)));
  for (let row = 0; row < 3; row++)
    frames.push(grid(16, (x, y) => column(x, y, row)));
  for (let mask = 0; mask < 16; mask++)
    frames.push(grid(16, (x, y) => foam(x, y, mask)));
  for (let i = 0; i < 16; i++)
    frames.push(grid(16, (x, y) => ash(x + (i % 8) * 16, y, i >= 8)));
  // Tile a continuous eight-cell river field across broad pools.
  for (let i = 0; i < 64; i++)
    frames.push(
      grid(16, (x, y) => lava(x + (i % 8) * 16, y + Math.floor(i / 8) * 16, 0)),
    );
  // Impact pool, centred on a fall and broken into five tiles across two rows.
  for (let i = 0; i < 10; i++)
    frames.push(
      grid(16, (x, y) => {
        const u = (i % 5) * 16 + x - 40,
          v = Math.floor(i / 5) * 16 + y;
        const d =
          Math.hypot(u * 0.65, v * 1.35) +
          Math.sin(u * 0.54) * 1.6 +
          hash(u, v) * 3;
        return d < 15
          ? "p"
          : d < 18
            ? "n"
            : d < 20
              ? "m"
              : d < 22
                ? "k"
                : d < 24
                  ? "y"
                  : d < 26
                    ? "w"
                    : d < 29
                      ? "v"
                      : sea(x, y);
      }),
    );
  // The caldera has slower recirculating eddies instead of descending channels.
  for (let i = 0; i < 128; i++)
    frames.push(
      grid(16, (a, b) => {
        const x = ((a + (i % 16) * 16) * Math.PI) / 128,
          y = ((b + Math.floor(i / 16) * 16) * Math.PI) / 64;
        const current =
          Math.sin(x * 3 + Math.sin(y * 2)) + 0.55 * Math.sin(x * 6 - y * 3);
        const curl =
          Math.cos(y * 3 + current * 2 + Math.cos(x * 2)) +
          0.31 * Math.sin(7 * x + y * 3) +
          hash(a, b) * 0.08;
        return curl > 1.28 ? "p" : curl > 0.92 ? "o" : curl > -0.76 ? "n" : "m";
      }),
    );
  const masks = JSON.parse(
    readFileSync(
      new URL(
        "../packages/assets/tiles/tile_cf_volcanic_cliff.tile.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ).frames.base as string[][];
  const cliffs = masks.map((frame, i) =>
    grid(16, (x, y) => {
      const value = frame[y]![x]!;
      if (value === ".") return ".";
      if (value === "2") return "A";
      if (i >= 6 && i < 15) {
        const row = Math.floor(i / 3) - 2;
        if (i % 3 !== 1 && (x === 4 || x === 11)) return "a";
        if (row === 2 && y >= 11 + Math.floor(Math.abs(x - 8) / 3))
          return y === 11 ? "d" : "a";
        return column(x, y, row);
      }
      return "abAefh"[Number(value)]!;
    }),
  );
  for (const hot of [false, true])
    for (let i = 8; i < 64; i++)
      frames.push(
        grid(16, (x, y) =>
          ash(x + (i % 8) * 16, y + Math.floor(i / 8) * 16, hot),
        ),
      );
  for (const mask of shoreMasks.slice(16))
    frames.push(grid(16, (x, y) => foam(x, y, mask)));
  const patches = Array.from({ length: 8 }, (_, i) =>
    grid(64, (x, y) =>
      i < 4
        ? sea(x + i * 64, y)
        : ash(x + (i % 2) * 64, y + Math.floor((i - 4) / 2) * 64, false),
    ),
  );
  for (const side of [1, 2, 4, 8, 3, 6, 12, 9])
    patches.push(
      grid(64, (x, y) =>
        shelf(
          Math.min(
            side & 1 ? y : 64,
            side & 2 ? 63 - x : 64,
            side & 4 ? 63 - y : 64,
            side & 8 ? x : 64,
          ),
          x,
          y,
        ),
      ),
    );
  function asset(
    name: string,
    size: number,
    anchor: number[],
    base: string[][],
  ) {
    const used = new Set(base.flat().join(""));
    return {
      name,
      category: name === tile || name === cliff ? "tiles" : "props",
      size: [size, size],
      anchor,
      frames: { base },
      frameKinds: { base: "variant" },
      sourcePalette: Object.fromEntries(
        Object.entries(sourcePalette).filter(([k]) => used.has(k)),
      ),
      importedFrom: "cinderwake.palette.json",
      sourcePath: "art/custom/cinderwake.palette.json",
      sourcePaletteMode: "exact",
      tags: ["scenery.cinderwake", "native.manual-placement"],
      placement: {
        layer: name === rocks ? "object" : "ground",
        footprint: [1, 1],
        blocksMovement: false,
        builderAvailable: true,
      },
      approved: true,
    };
  }
  return [
    {
      ...asset(tile, 16, [8, 15], frames),
      emissiveColors: ["l", "m", "n", "o", "p"].map((k) =>
        sourcePalette[k]!.slice(0, 7),
      ),
    },
    asset(patch, 64, [24, 32], patches),
    asset(
      rocks,
      96,
      [48, 80],
      Array.from({ length: 32 }, (_, i) => skerry(i)),
    ),
    asset(cliff, 16, [8, 15], cliffs),
    asset(
      surf,
      96,
      [48, 80],
      Array.from({ length: 32 }, (_, i) => skerry(i, true)),
    ),
  ];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const a of geologyAssets())
    writeFileSync(
      new URL(
        "../packages/assets/" +
          a.category +
          "/" +
          a.name +
          (a.category === "tiles" ? ".tile" : ".sprite") +
          ".json",
        import.meta.url,
      ),
      JSON.stringify(a, null, 2) + "\n",
    );
