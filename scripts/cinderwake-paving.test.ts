import { expect, it } from "vitest";
import { source } from "./cinderwake-flow-art.js";
import { ash, ashFrame, tile, patch } from "./cinderwake-geology-art.js";
import { masonryFrames, paving, pavingAsset } from "./cinderwake-paving.js";
it("wraps both ash banks across tile, 4x4 stamp and field boundaries", () => {
  const frames = source(tile).frames.base!,
    stamps = source(patch).frames.base!;
  for (const hot of [false, true])
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const index = ashFrame(x, y, hot),
          grid = frames[index]!;
        expect(ashFrame(x - 8, y + 8, hot)).toBe(index);
        for (let row = 0; row < 16; row++) {
          expect(grid[row]).toBe(
            Array.from({ length: 16 }, (_, col) =>
              ash(x * 16 + col - 128, y * 16 + row + 128, hot),
            ).join(""),
          );
          if (!hot)
            expect(grid[row]).toBe(
              stamps[4 + (x >> 2) + 2 * (y >> 2)]![(y % 4) * 16 + row]!.slice(
                (x % 4) * 16,
                ((x % 4) + 1) * 16,
              ),
            );
        }
      }
});
it("ships portable paving with solid mortar and transparent outside edges", () => {
  const overlay = pavingAsset(),
    old = source("tile_cf_volcano_design_sheet").frames.base!;
  expect(source(paving)).toEqual(overlay);
  expect(overlay.placement.blocksMovement).toBe(false);
  for (const [i, grid] of overlay.frames.base.entries()) {
    const pixels = grid.join("");
    if (i === 0) {
      expect(pixels).toContain("j");
      for (const symbol of new Set(pixels))
        expect(overlay.sourcePalette[symbol]).toMatch(/^#[0-9a-f]{6}$/);
    } else expect(pixels).toContain(".");
    expect(pixels).toContain("h");
    const mask = old[masonryFrames[i]!]!.join("");
    for (let j = 0; j < mask.length; j++)
      if (mask[j] === ".") expect(pixels[j]).toBe(".");
  }
});
