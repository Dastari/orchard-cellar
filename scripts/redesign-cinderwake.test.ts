import { readFileSync } from "node:fs";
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
  const sprite = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(
          "../packages/assets/props/" + name + ".sprite.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  const join = sprite("prop_cf_cinder_lavafall_join");
  const original = sprite("prop_cf_cinder_lavafall_flow");
  expect(original.sourcePalette).toMatchObject(join.sourcePalette);
  expect(join.emissiveColors).toEqual(original.emissiveColors);
  expect(join.placement.blocksMovement).toBe(false);
  expect(join.size).toEqual([144, 80]);
  expect(join.anchor).toEqual([72, 79]);
  const ids = new Map<string, number>();
  const { document, report } = redesignCinderwake(base, (name) => {
    if (!ids.has(name)) ids.set(name, ids.size + 1);
    const fall = name === join.name;
    return {
      assetId: ids.get(name)!,
      registryRevision: "fixture",
      width: fall ? join.size[0] : 16,
      height: fall ? join.size[1] : 16,
      anchor: fall ? join.anchor : [8, 15],
      group: "base",
      frames: fall ? join.frames.base.length : 261,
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
  const artByPrefab = new Map(
    document.prefabs.map((p) => [p.id, p.placements[0]?.assetName]),
  );
  const lowRoad = new Map(
    document.objects
      .filter((o) => o.layer === "ground" && Math.abs(o.tileY - 204) <= 1)
      .map((o) => [o.tileX + "," + o.tileY, artByPrefab.get(o.prefabId)]),
  );
  for (let x = 658; x <= 678; x++) {
    for (let y = 203; y <= 205; y++) {
      expect(at(x, y).elevation ?? 0).toBe(0);
      expect(lowRoad.get(x + "," + y)).toBe(
        x === 658 ? "tile_cf_quay_bond" : "tile_cf_volcano_design_sheet",
      );
    }
  }
  const lights = document.objects.filter(
    (o) => artByPrefab.get(o.prefabId) === "prop_cf_standing_torch",
  );
  expect(lights).toHaveLength(41);
  for (const light of lights) {
    expect(at(light.tileX, light.tileY).biome).toBe("volcanic_ash");
    expect(
      document.objects.filter(
        (o) =>
          o.tileX === light.tileX &&
          o.tileY === light.tileY &&
          o.layer === "objects",
      ),
    ).toEqual([light]);
  }
  const bridges = report.bridges as [number, number, number][];
  expect(bridges).toHaveLength(4);
  for (const [a, b, y] of bridges) {
    for (const x of [a - 1, b + 1])
      for (const dy of [-1, 1])
        expect(lights.some((o) => o.tileX === x && o.tileY === y + dy)).toBe(
          true,
        );
    for (let x = a; x <= b; x++) {
      const deck = document.objects.filter(
        (o) => o.tileX === x && o.tileY === y && o.layer === "ground",
      );
      expect(deck.map((o) => artByPrefab.get(o.prefabId))).toEqual([
        "tile_cf_quay_span",
      ]);
    }
  }
  expect(report.falls).toHaveLength(7);
  expect(report.outlets).toHaveLength(2);
  const falls = report.falls as [number, number][];
  const outlets = report.outlets as [number, number][];
  for (const [x, y] of [...falls, ...outlets]) {
    const obj = document.objects.find(
      (o) => o.tileX === x && o.tileY === y + 2 && o.layer === "objects",
    )!;
    const prefab = document.prefabs.find((p) => p.id === obj.prefabId)!;
    const placement = prefab.placements[0]!;
    expect(placement.assetName).toBe(join.name);
    expect(placement.layer).toBe("object");
    expect(obj.scale ?? 1).toBe(1);
    expect(prefab.pivot).toEqual({ tileX: 4, tileY: 4 });
    expect(obj.elevation).toBe(at(x, y).elevation ?? 0);
    const rows: string[] = join.frames.base[placement.visual!.frameIndex!];
    // Project the sprite foot and upper bank separately, as the renderer does.
    const lip = y * 16 - (at(x, y - 1).elevation ?? 0) * 16;
    const top = (obj.tileY + 1) * 16 - obj.elevation * 16 - join.anchor[1];
    let left = x,
      right = x;
    while (at(left - 1, y - 1).biome === "lava") left--;
    while (at(right + 1, y - 1).biome === "lava") right++;
    const start = join.anchor[0] + (left - x) * 16 - 8;
    const end = start + (right - left + 1) * 16;
    const height = at(x, y).biome === "water" ? 44 : 32;
    for (let j = lip - top; j < lip - top + height; j++) {
      const row = rows[j]!;
      expect(row.slice(start + 8, end - 8)).toMatch(/^[4-8]+$/);
      expect(row).toMatch(/^[.4-8]+$/);
      expect(row.slice(0, start) + row.slice(end)).toMatch(/^\.*$/);
    }
    for (let i = left; i <= right; i++)
      expect(at(i, y - 1).collision).toBe("force_block");
  }
  for (const [x, y] of falls) {
    for (let i = x - 2; i <= x + 2; i++) {
      const top = at(i, y - 1),
        bottom = at(i, y);
      expect(top.biome).toBe("lava");
      expect(bottom.biome).toBe("lava");
      expect(top.elevation).toBe((bottom.elevation ?? 0) + 1);
    }
  }
  for (const [x, y] of outlets) {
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
