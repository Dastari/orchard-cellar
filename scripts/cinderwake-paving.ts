/** Rebuild the reusable masonry layer without changing the source atlas. */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const paving = "tile_cf_masonry_overlay";
// Keep a compact, stable editor order: field, four edges, four outside and
// four inside corners. Source indices are shared with cinderCurbFrame.
export const masonryFrames = [
  223, 102, 132, 160, 130, 101, 103, 161, 159, 104, 105, 133, 134,
];
export function pavingAsset() {
  const sheet = JSON.parse(
    readFileSync(
      new URL(
        "../packages/assets/tiles/tile_cf_volcano_design_sheet.tile.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as { frames: { base: string[][] } };
  const base = masonryFrames.map((index) =>
    sheet.frames.base[index]!.map((row, y) =>
      [...row]
        .map((pixel, x) => {
          // The original dark backing and mortar must reveal the actual floor.
          // Preserve a translucent contact shadow along the bevel, never an ash fill.
          if (index === 223) {
            const u = (x + (y < 8 ? 0 : 8)) % 16,
              v = y % 8;
            if (v === 7 || u === 15) return ".";
            if (v === 6 || u === 14) return "s";
            if (v === 0 || u === 0) return "h";
            if (u + v === 2 || (u === 9 && v === 1)) return "l";
            return v === 5 ? "d" : "m";
          }
          switch (pixel) {
            case ".":
              return ".";
            case "F":
              return "s";
            case "D":
              return ".";
            case "7":
              return "d";
            case "8":
              return "h";
            case "9":
              return "m";
            default:
              throw Error("Unknown curb material " + pixel);
          }
        })
        .join(""),
    ),
  );
  return {
    name: paving,
    category: "tiles",
    size: [16, 16],
    anchor: [8, 15],
    frames: { base },
    frameKinds: { base: "variant" },
    sourcePalette: JSON.parse(
      readFileSync(
        new URL("../art/custom/masonry-overlay.palette.json", import.meta.url),
        "utf8",
      ),
    ) as Record<string, string>,
    importedFrom: "masonry-overlay.palette.json",
    sourcePath: "art/custom/masonry-overlay.palette.json",
    sourcePaletteMode: "exact",
    approved: true,
    tags: [
      "scenery.cinderwake",
      "scenery.path",
      "scenery.road",
      "native.manual-placement",
    ],
    placement: {
      layer: "ground",
      footprint: [1, 1],
      blocksMovement: false,
      builderAvailable: false,
    },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  writeFileSync(
    new URL(
      "../packages/assets/tiles/" + paving + ".tile.json",
      import.meta.url,
    ),
    JSON.stringify(pavingAsset(), null, 2) + "\n",
  );
