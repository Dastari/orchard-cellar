import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  createEmptyMapDocument,
  createMapPrefabDocument,
  migrateMapDocumentV2,
  parseMapDocumentV3,
  mapObjectCollisionCells,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import type { IslandArtLookup } from "./apply-native-island-designs.js";
import { redesignWillowharbour } from "./redesign-willowharbour.js";
import { validateWillowharbourRedesign } from "./native-island-validation.js";
import { willowCart } from "./willow-cart.js";
import { picketMoves } from "./willow-picket-moves.js";

const art: IslandArtLookup = (name) => {
  const dir = name.startsWith("building_") ? "buildings" : "props";
  const source = JSON.parse(
    readFileSync(
      new URL(
        "../packages/assets/" + dir + "/" + name + ".sprite.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  return {
    assetId: source.name.length + 1,
    anchor: source.anchor,
    width: source.size[0],
    height: source.size[1],
    group: "base",
    kind: "state",
    frames: 1,
    blocksMovement: false,
    collision: [],
    registryRevision: "test",
  };
};
function town() {
  const cells: Record<string, MapDocumentV3["cells"][string]> = {};
  for (let x = 105; x <= 206; x++)
    for (let y = 385; y <= 455; y++)
      cells[x + "," + y] = { biome: "meadow", surface: "grass" };
  const names = [
    "hearth-streetlamp",
    "barrel",
    "chest",
    "hearth-trough",
    "barrel-apples",
    "interior-table",
    "camp-round-stool",
    "farm-potted-flowers",
    "hearth-stall-blue",
    "hearth-stall-red",
    "hearth-stall-gold",
    "farm-hay-stack",
    "farm-hay-bale",
    "workbench",
    "hearth-bench",
    "willow-cobble",
    "poi-fallen-log",
    "anvil",
    "hearth-harbour-sign",
    ...[2, 8, 10].map((i) => "willow-boundary-wood-" + i),
  ];
  return {
    ...migrateMapDocumentV2(
      createEmptyMapDocument({
        id: "live-island",
        title: "Town",
        width: 832,
        height: 832,
      }),
    ),
    cells,
    prefabs: names.map((name) =>
      createMapPrefabDocument({ id: "hearth-prop-cf-" + name, title: name }),
    ),
  };
}
it("keeps passenger and cart lanes clear and refuses double application", () => {
  const base = town(),
    { document } = redesignWillowharbour(base, art);
  expect(base.objects).toHaveLength(0);
  expect(base.cells["201,408"]?.biome).toBe("meadow");
  expect(document.cells["201,408"]?.biome).toBe("paving");
  const blocked = new Set(
    document.objects.flatMap((o) =>
      mapObjectCollisionCells(document, o).map((c) => c.tileX + "," + c.tileY),
    ),
  );
  expect(blocked.has("188,391")).toBe(true);
  for (let x = 201; x <= 209; x++) expect(blocked.has(x + ",400")).toBe(false);
  for (let x = 157; x <= 196; x++)
    for (const y of [415, 416]) expect(blocked.has(x + "," + y)).toBe(false);
  expect(() => redesignWillowharbour(document, art)).toThrow(
    /already composed/,
  );
});
it("rejects altered terrain or an occupied receiving yard instead of overwriting it", () => {
  const base = town();
  expect(() =>
    redesignWillowharbour(
      { ...base, cells: { ...base.cells, "189,393": { biome: "water" } } },
      art,
    ),
  ).toThrow(/189,393/);
  const result = redesignWillowharbour(base, art).document;
  const hut = result.objects[0]!;
  expect(() =>
    redesignWillowharbour(
      {
        ...base,
        prefabs: [
          ...base.prefabs,
          {
            ...result.prefabs.find((p) => p.id === hut.prefabId)!,
            id: "retained-hut",
          },
        ],
        objects: [{ ...hut, id: "retained", prefabId: "retained-hut" }],
      },
      art,
    ),
  ).toThrow(/overlaps retained/);
});

it("refuses to relocate an original picket into an occupied paddock", () => {
  const base = town();
  const move = picketMoves[1];
  const fence = createMapPrefabDocument({
    id: "hearth-prop-cf-willow-boundary-picket-2",
    title: "Fence",
  });
  const picket = {
    ...redesignWillowharbour(base, art).document.objects[0]!,
    prefabId: fence.id,
    id: move.id,
    tileX: move.from[0],
    tileY: move.from[1],
  };
  const neighbor = {
    ...picket,
    id: "retained",
    tileX: move.to[0],
    tileY: move.to[1],
  };
  expect(() =>
    redesignWillowharbour(
      {
        ...base,
        prefabs: [...base.prefabs, fence],
        objects: [picket, neighbor],
      },
      art,
    ),
  ).toThrow(/Unexpected picket relocation/);
});

// Supply the archived R14 candidate externally to keep the game repository small.
const archive = process.env.WILLOWHARBOUR_BASE;
it.skipIf(!archive)(
  "round trips the released map and walks from the ferry to all ten buildings",
  () => {
    const base = parseMapDocumentV3(readFileSync(archive!, "utf8"));
    const { document, report: composition } = redesignWillowharbour(base, art);
    expect(composition.relocations).toEqual(picketMoves);
    for (const leg of Object.values(willowCart(document))) {
      expect(leg.obstructions).toEqual([]);
      expect(leg.status).toBe("delivered");
      expect(leg.unload).toBeDefined();
    }
    expect(document.objects.slice(0, base.objects.length)).toEqual(
      base.objects.map((o) => {
        const move = picketMoves.find((m) => m.id === o.id);
        return move ? { ...o, tileX: move.to[0], tileY: move.to[1] } : o;
      }),
    );
    expect(document.prefabs.slice(0, base.prefabs.length)).toEqual(
      base.prefabs,
    );
    for (const [key, c] of Object.entries(document.cells)) {
      if (c === base.cells[key]) continue;
      const [x, y] = key.split(",").map(Number);
      expect(x! >= 105 && x! <= 206 && y! >= 385 && y! <= 455).toBe(true);
      expect(c.biome).toBe("paving");
    }
    const { report } = validateWillowharbourRedesign(base, document);
    expect(report.baseHash).toBe("f81aa41d");
    expect(report.reachability.willowharbour!.goals).toHaveLength(14);
  },
  120000,
);
