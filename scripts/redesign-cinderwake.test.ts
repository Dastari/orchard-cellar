import { expect, it } from "vitest";
import {
  createEmptyMapDocument,
  createMapPrefabDocument,
  migrateMapDocumentV2,
  normalizeMapDocumentV3,
} from "../packages/sim/src/index.js";
import { redesignCinderwake } from "./redesign-cinderwake.js";

it("keeps fixtures and foreign scenery and joins each lava lip to its receiving plane", () => {
  const tower = createMapPrefabDocument({ id: "tower", title: "Tower" });
  const fixture = {
    id: "hearth-cinder-caldera-tower",
    tileX: 721,
    tileY: 100,
    elevation: 3,
    prefabId: tower.id,
    prefabRevision: tower.revision,
    layer: "objects",
    quarterTurns: 0,
    flipX: false,
    enabled: true,
  } as const;
  const outside = {
    ...fixture,
    id: "island-update-placement-100000",
    tileX: 200,
    tileY: 420,
  };
  const base = normalizeMapDocumentV3({
    ...migrateMapDocumentV2(
      createEmptyMapDocument({
        id: "live-island",
        title: "Hearth",
        width: 832,
        height: 832,
      }),
    ),
    prefabs: [tower],
    objects: [
      fixture,
      outside,
      { ...fixture, id: "island-update-placement-000001" },
    ],
    cells: { "200,420": { elevation: 3 } },
  });
  // Geometry fixture only. The offline release rehearsal uses real registered
  // assets, their collision masks and the complete archived world.
  const ids = new Map<string, number>();
  const { document, report } = redesignCinderwake(base, (name) => {
    if (!ids.has(name)) ids.set(name, ids.size + 1);
    return {
      assetId: ids.get(name)!,
      registryRevision: "fixture",
      width: 16,
      height: 16,
      anchor: [8, 15],
      group: "base",
      frames: 261,
      kind: "variant",
      blocksMovement: false,
      collision: [],
    };
  });
  expect(document.objects.filter((o) => !o.id.startsWith("summit-"))).toEqual(
    base.objects.filter((o) => o.id !== "island-update-placement-000001"),
  );
  expect(document.cells["200,420"]).toEqual(base.cells["200,420"]);
  const at = (x: number, y: number) => document.cells[x + "," + y]!;
  for (const [x, y] of report.falls as [number, number][]) {
    for (let i = x - 2; i <= x + 2; i++) {
      const top = at(i, y - 1),
        bottom = at(i, y);
      expect(top.biome).toBe("lava");
      expect(bottom.biome).toBe("lava");
      expect(top.elevation).toBe((bottom.elevation ?? 0) + 1);
    }
  }
  for (const [x, y] of report.outlets as [number, number][]) {
    expect(at(x, y - 1).biome).toBe("lava");
    expect(at(x, y).biome).toBe("water");
  }
  for (const [x, y, z] of [
    [652, 198, 1],
    [767, 151, 2],
    [706, 134, 3],
  ] as const) {
    for (let i = x - 1; i <= x + 1; i++) {
      expect(at(i, y - 1).elevation).toBe(z);
      expect(at(i, y).elevation ?? 0).toBe(z - 1);
    }
  }
  for (const [x, y, z] of [
    [644, 207, 0],
    [652, 211, 0],
    [650, 202, 0],
    [678, 204, 0],
    [715, 205, 0],
    [725, 169, 1],
    [736, 147, 2],
    [721, 117, 3],
    [721, 100, 3],
    [694, 218, 0],
    [676, 220, 0],
  ] as const) {
    expect(at(x, y).biome).toBe("volcanic_ash");
    expect(at(x, y).elevation ?? 0).toBe(z);
  }
}, 30000);
