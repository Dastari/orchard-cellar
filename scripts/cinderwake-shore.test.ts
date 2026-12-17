import { expect, it } from "vitest";
import {
  canonicalShore,
  shoreFrame,
  shoreMasks,
  shoreClip,
} from "./cinderwake-shore.js";
import { contour, source, shelf } from "./cinderwake-flow-art.js";
import { tile } from "./cinderwake-geology-art.js";
it("covers the 256 neighbourhoods with one open sea and 46 looping shoreline shapes", () => {
  const shapes = source(tile).frames.base!,
    loops = source(shelf).frames;
  expect(shoreMasks).toHaveLength(47);
  expect(Object.keys(loops)).toHaveLength(46);
  const seen = new Set<number>();
  for (let bits = 0; bits < 256; bits++) {
    const layout = [
      [128, 1, 16],
      [8, 0, 2],
      [64, 4, 32],
    ];
    const frame = shoreFrame(0, 0, (x, y) => !!(bits & layout[y + 1]![x + 1]!));
    seen.add(frame);
    const clip = shoreClip(frame);
    if (!bits) {
      expect(clip).toBeNull();
      continue;
    }
    expect(clip).not.toBeNull();
    expect(loops[contour(clip!)]).toHaveLength(8);
    const edge = shapes[frame]!;
    for (const [x, y, bit] of [
      [8, 0, 1],
      [15, 8, 2],
      [8, 15, 4],
      [0, 8, 8],
      [15, 0, 19],
      [15, 15, 38],
      [0, 15, 76],
      [0, 0, 137],
    ] as const) {
      // The darkest water touches the cliff. The moving crest begins a few pixels out.
      const contact = Array.from(
        { length: 4 },
        (_, d) => edge[y + d * Math.sign(8 - y)]![x + d * Math.sign(8 - x)],
      ).join("");
      expect(
        /[wxyz]/.test(contact),
        "mask " + bits + " at " + x + "," + y,
      ).toBe(!!(bits & bit));
    }
    expect(canonicalShore(bits) & 15).toBe(bits & 15);
  }
  expect(seen.size).toBe(47);
});
it("wraps diagonal-only water around the tip of the eastern stair at every phase", () => {
  const frames = source(shelf).frames;
  const nw = shoreClip(shoreFrame(772, 192, (x, y) => x === 771 && y === 191))!;
  for (const phase of frames[contour(nw)]!) {
    expect(phase[0]!.slice(0, 6)).toMatch(/[xyzw]/);
    expect(
      phase
        .slice(0, 6)
        .map((row) => row[0])
        .join(""),
    ).toMatch(/[xyzw]/);
    expect(phase[15]!.slice(8)).not.toMatch(/[xyzw]/);
  }
});
