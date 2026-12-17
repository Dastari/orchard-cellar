import { it, expect } from "vitest";
import {
  createEmptyMapDocument,
  createMapPrefabDocument,
  migrateMapDocumentV2,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  cartRoad,
  willowCart,
  navigateCart,
  surveyCart,
  type Tile,
} from "./willow-cart.js";

const lane = [
  [0, 2],
  [8, 2],
] as const;
it("reserves the inside sweep through a corner even beyond the wheel tracks", () => {
  const turn = [
    [0, 0],
    [4, 0],
    [4, 5],
  ] as const;
  const clear = surveyCart(turn, () => undefined);
  expect(clear.status).toBe("delivered");
  const result = surveyCart(turn, ([x, y]) =>
    x === 3 && y === 2 ? "occupied" : undefined,
  );
  expect(result.status).toBe("blocked");
  expect(result.poses.at(-1)?.horse).toEqual([4, 0]);
  expect(result.obstructions).toEqual([{ tile: [3, 2], reason: "occupied" }]);
  expect(() =>
    surveyCart(
      [
        [0, 0],
        [4, 0],
        [2, 0],
      ],
      () => undefined,
    ),
  ).toThrow();
});
it("holds for a queue and refuses to unload into a narrow lane", () => {
  const check = ([, y]: Tile) => (y === 2 || y === 3 ? undefined : "unpaved");
  expect(surveyCart(lane, check).status).toBe("no-unload");
  const held = navigateCart(lane, (t) =>
    t.join() === "6,3" ? "occupied" : check(t),
  );
  expect(held.status).toBe("blocked");
  expect(held.poses.at(-1)?.horse).toEqual([4, 2]);
  expect(held.unload).toBeUndefined();
  expect(
    surveyCart(lane, ([, y]) => (y === 3 ? "terrain" : undefined)).poses,
  ).toHaveLength(0);
});
it("finds and replays a deterministic detour around a queue", () => {
  const check = ([x, y]: Tile) =>
    x < 0 || y < 0 || x > 18 || y > 10
      ? "terrain"
      : x === 8 && y === 2
        ? "occupied"
        : undefined;
  const result = navigateCart(
    [
      [0, 2],
      [17, 2],
    ],
    check,
  );
  expect(result.status).toBe("delivered");
  expect(result.via.length).toBeGreaterThan(2);
  expect(surveyCart(result.via, check)).toEqual(result);
  expect(result.unload).toEqual({ worker: [14, 1], load: [15, 1] });
});
it("compiles terrain, elevation and enabled prefab collision masks", () => {
  const base = migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "test",
      title: "Road",
      width: 32,
      height: 32,
    }),
  );
  const prefab = createMapPrefabDocument({ id: "post", title: "Post" });
  const paving = { biome: "paving", surface: "dirt" } as const;
  const map: MapDocumentV3 = {
    ...base,
    cells: {
      "1,2": { ...paving, collision: "force_block" },
      "2,2": { ...paving, elevation: 1 },
      "3,2": paving,
      "4,2": paving,
      "5,2": paving,
    },
    prefabs: [
      {
        ...prefab,
        cells: [
          { id: "foot", ...prefab.pivot, elevation: 0, collisionMask: 1 },
        ],
      },
    ],
    objects: [
      {
        id: "pole",
        prefabId: prefab.id,
        prefabRevision: prefab.revision,
        tileX: 3,
        tileY: 2,
        layer: "objects",
        elevation: 0,
        quarterTurns: 0,
        flipX: false,
        enabled: true,
      },
    ],
  };
  const check = cartRoad(map, [[4, 2]]);
  expect([1, 2, 3, 4, 5, 6].map((x) => check([x, 2]))).toEqual([
    "terrain",
    "grade",
    "object:pole",
    "occupied",
    undefined,
    "unpaved",
  ]);
});

it("holds only the obstructed stretch when a bridge tile is reserved", () => {
  const base = migrateMapDocumentV2(
    createEmptyMapDocument({
      id: "yards",
      title: "Yards",
      width: 224,
      height: 480,
    }),
  );
  const cells: Record<string, MapDocumentV3["cells"][string]> = {};
  for (let y = 400; y <= 450; y++)
    for (let x = 105; x <= 210; x++)
      cells[x + "," + y] = { biome: "paving", surface: "dirt" };
  const map = { ...base, cells };
  const clear = willowCart(map);
  expect(clear.stableToPacking.status).toBe("delivered");
  expect(clear.packingToFreight.status).toBe("delivered");
  const held = willowCart(map, [[125, 431]]);
  expect(held.bridge.status).toBe("blocked");
  expect(held.bridge.poses.at(-1)?.horse).toEqual([123, 430]);
  expect(held.freight).toEqual(clear.freight);
});
