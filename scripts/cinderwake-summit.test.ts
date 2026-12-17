import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  createMapPrefabDocument,
  type MapPrefabDocumentV2,
} from "../packages/sim/src/index.js";
import { dressCinderwakeSummit } from "./cinderwake-summit.js";

it("lights both sides of each stair without importing village collision", () => {
  const source = {
    ...createMapPrefabDocument({ id: "hearth-prop-cf-standing-torch" }),
    cells: [
      { id: "solid", tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 },
    ],
  };
  const prefabs: MapPrefabDocumentV2[] = [source];
  const assets = new Map<string, MapPrefabDocumentV2>();
  const lights = new Set<string>();
  dressCinderwakeSummit(
    (name, x, y) => {
      if (name === "prop_cf_standing_torch") lights.add(x + "," + y);
    },
    prefabs,
    assets,
    [
      [685, 693, 176],
      [748, 758, 142],
      [748, 757, 160],
      [698, 707, 201],
    ],
  );
  expect(source.cells).toHaveLength(1);
  expect(assets.get("prop_cf_standing_torch:0")?.cells).toEqual([]);
  expect(lights.size).toBe(41);
  expect(lights.has("684,175")).toBe(true);
  expect(lights.has("694,177")).toBe(true);
  for (const [x, y] of [
    [652, 198],
    [706, 134],
    [767, 151],
  ] as const)
    for (const row of [y - 1, y + 2]) {
      expect(lights.has(x - 2 + "," + row)).toBe(true);
      expect(lights.has(x + 2 + "," + row)).toBe(true);
    }
});

it("aligns emissive glass with the persistent tower without painting over the gate", () => {
  const read = (file: string) =>
    JSON.parse(
      readFileSync(
        new URL("../packages/assets/" + file + ".sprite.json", import.meta.url),
        "utf8",
      ),
    );
  const tower = read("buildings/building_cf_cinder_tower"),
    glass = read("props/prop_cf_cinder_fort_glass");
  expect(glass.anchor).toEqual([tower.anchor[0], tower.anchor[1] + 16]);
  const rows = tower.frames.base[0].map((row: string) =>
    [...row]
      .map((c) =>
        glass.emissiveColors.includes(tower.sourcePalette[c]) ? c : ".",
      )
      .join(""),
  );
  expect(glass.frames.base[0].slice(0, rows.length)).toEqual(rows);
  expect(glass.placement.blocksMovement).toBe(false);
});
