import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { decodePng } from "../packages/tools/src/assets/png.js";
import type { AssetSource } from "../packages/tools/src/assets/types.js";
import { isOwnDrawing, ownDrawingFaults } from "../packages/tools/src/own-drawing.js";
import { quayArt } from "./cinderwake-quay-art.js";
import {
  onQuay,
  placeQuay,
  placeQuayBridges,
  plantQuayGroves,
} from "./cinderwake-quay.js";

it("ships reproducible native frames with a common anchor and valid palette", () => {
  for (const art of quayArt) {
    const suffix = art.category === "tiles" ? "tile" : "sprite";
    const path = new URL(
      "../packages/assets/" +
        art.category +
        "/" +
        art.name +
        "." +
        suffix +
        ".json",
      import.meta.url,
    );
    const made = JSON.parse(readFileSync(path, "utf8")) as AssetSource;
    if (isOwnDrawing(made)) {
      // Drawn anew: the exact copy of its own sheet, in the size and on the foot that this file gives it.
      const { name, category, size, anchor } = made;
      expect({ name, category, size, anchor }).toEqual({ name: art.name, category: art.category, size: art.size, anchor: art.anchor });
      const sheet = decodePng(readFileSync(new URL("../" + made.sourcePath, import.meta.url)));
      expect(ownDrawingFaults(made, sheet).every((wrong) => wrong === 0), art.name).toBe(true);
    } else expect(made).toEqual(art);
    for (const frame of art.frames.base) {
      expect(frame.length).toEqual(art.size[1]);
      for (const row of frame) expect(row).toHaveLength(art.size[0]!);
      expect(
        [...frame.join("")].every((c) => c === "." || c in art.sourcePalette),
      ).toBe(true);
    }
  }
});
it("covers the two-level apron once and leaves the arrival and ferry clear", () => {
  const deck = new Set<string>();
  placeQuay((name, x, y) => {
    const k = x + "," + y;
    if (name.startsWith("tile_")) {
      expect(onQuay(x, y)).toBe(true);
      expect(deck.has(k)).toBe(false);
      deck.add(k);
    } else
      expect(["644,207", "652,211", "650,203", "652,214"]).not.toContain(k);
  });
  expect(deck.size).toBe(16 * 12 + 12 * 4);
});
it("finds all four channels even when the western channel bends off centre", () => {
  const spans = [
    [686, 692, 176],
    [749, 757, 142],
    [749, 756, 160],
    [699, 706, 201],
  ] as const;
  const seen = new Set<string>();
  placeQuayBridges(
    (name, x, y) => seen.add([name, x, y].join(",")),
    (x, y) => spans.some(([a, b, row]) => x >= a && x <= b && y === row),
  );
  for (const [a, b, y] of spans)
    for (let x = a - 1; x <= b + 1; x++) {
      expect(seen.has("tile_cf_quay_span," + x + "," + y)).toBe(true);
      for (const side of [y - 1, y + 1]) {
        expect(seen.has("tile_cf_quay_rail," + x + "," + side)).toBe(true);
        if (x === a - 1 || x === b + 1)
          expect(seen.has("prop_cf_quay_pile," + x + "," + side)).toBe(true);
      }
    }
});
it("applies exclusions to every understory plant and avoids stacking", () => {
  const seen = new Set<string>();
  const count = plantQuayGroves(
    (_name, x, y) => {
      expect(x).toBeGreaterThan(720);
      expect(seen.has(x + "," + y)).toBe(false);
      seen.add(x + "," + y);
    },
    (x) => x > 720,
  );
  expect(count).toBeGreaterThan(0);
  expect(seen.size).toBeGreaterThan(count);
});
