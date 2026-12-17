import { expect, it } from "vitest";
import {
  createEmptyMapDocument,
  createMapPrefabDocument,
  migrateMapDocumentV2,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  assertIslandScope,
  validateIslandRedesign,
} from "./native-island-validation.js";

const prefab = createMapPrefabDocument({ id: "tower", title: "Tower" });
const fixture = {
  id: "island-update-placement-000001",
  tileX: 721,
  tileY: 100,
  elevation: 3,
  prefabId: prefab.id,
  prefabRevision: prefab.revision,
  layer: "objects",
  quarterTurns: 0,
  flipX: false,
  enabled: true,
} as const;
const base: MapDocumentV3 = {
  ...migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "live-island",
      title: "Hearth",
      width: 832,
      height: 832,
    }),
  ),
  prefabs: [prefab],
  objects: [fixture],
  cells: { "721,100": { elevation: 3 }, "157,400": { biome: "meadow" } },
};

it("permits retiring Cinderwake decorations only in the summit pass", () => {
  const after = { ...base, objects: [] };
  expect(() => assertIslandScope(base, after, "cinderwake")).not.toThrow();
  expect(() => assertIslandScope(base, after, "willowharbour")).toThrow(
    /unexpected_object/,
  );
  const town = { ...fixture, tileX: 160, tileY: 400, elevation: 0 };
  expect(() =>
    assertIslandScope({ ...base, objects: [town] }, after, "cinderwake"),
  ).toThrow(/unexpected_object/);
  expect(() =>
    assertIslandScope(
      { ...base, objects: [{ ...fixture, id: "tower" }] },
      after,
      "cinderwake",
    ),
  ).toThrow(/unexpected_object/);
});

it("rejects a foreign tile addition, deletion or replacement", () => {
  const check = (cells: MapDocumentV3["cells"]) => () =>
    assertIslandScope(base, { ...base, cells }, "cinderwake");
  expect(check({ ...base.cells, "416,416": { elevation: 1 } })).toThrow(
    /outside_cell/,
  );
  expect(check({ "721,100": { elevation: 3 } })).toThrow(/outside_cell/);
  expect(check({ ...base.cells, "157,400": { biome: "paving" } })).toThrow(
    /outside_cell/,
  );
});

it("preserves shared metadata, prefabs and fixtures and checks new object origins", () => {
  const check = (changes: Partial<MapDocumentV3>) => () =>
    assertIslandScope(base, { ...base, ...changes }, "willowharbour");
  expect(check({ title: "Other" })).toThrow(/world_state_changed/);
  expect(check({ prefabs: [{ ...prefab, title: "Other" }] })).toThrow(
    /unexpected_prefab/,
  );
  expect(check({ objects: [{ ...fixture, tileY: 101 }] })).toThrow(
    /unexpected_object/,
  );
  expect(
    check({ objects: [fixture, { ...fixture, id: "willow-industry-hut" }] }),
  ).toThrow(/unexpected_object/);
});

it("rejects an unrecognized baseline before testing movement", () => {
  expect(() => validateIslandRedesign(base, base, base)).toThrow(
    /archive_mismatch/,
  );
});
