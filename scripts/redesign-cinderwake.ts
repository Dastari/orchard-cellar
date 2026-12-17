/** Offline composition on the released Hearth map. Coordinates are world tiles. */
import { dressCinderwakeSummit } from "./cinderwake-summit.js";
import {
  parseMapDocumentV3,
  serializeMapDocumentV3ForTransport,
  HEARTH_ISLANDS,
  type MapDocumentV3,
  type MapPrefabDocumentV2,
} from "../packages/sim/src/index.js";
import type { IslandArtLookup } from "./apply-native-island-designs.js";
import {
  cinderCurbFrame,
  cinderHeatedAshFrame,
} from "./native-island-scenes.js";
type Point = readonly [number, number];
const key = (x: number, y: number) => x + "," + y;
const sheet = "tile_cf_volcano_design_sheet";
const r = HEARTH_ISLANDS.cinderwake;
const inside = (x: number, y: number) =>
  x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
const camps: Point[] = [
  [678, 204],
  [715, 205],
  [725, 169],
  [736, 147],
  [721, 117],
];
// Each profile gives the first row of the lower shelf. Flat reaches hold the
// original three-wide slopes and the full width of each waterfall lip.
function profile(knots: Point[]) {
  return (x: number) => {
    for (let i = 1; i < knots.length; i++) {
      const [a, b] = knots[i - 1]!,
        [c, d] = knots[i]!;
      if (x <= c) {
        const t = Math.max(0, (x - a) / (c - a));
        return Math.round(b + (d - b) * t * t * (3 - 2 * t));
      }
    }
    return knots.at(-1)![1];
  };
}
const summit = profile([
  [650, 83],
  [670, 103],
  [684, 116],
  [696, 116],
  [701, 134],
  [711, 134],
  [727, 129],
  [739, 116],
  [750, 116],
  [766, 91],
  [790, 73],
]);
const middle = profile([
  [620, 91],
  [650, 132],
  [655, 138],
  [665, 138],
  [676, 150],
  [688, 150],
  [702, 152],
  [716, 147],
  [736, 154],
  [749, 152],
  [756, 152],
  [764, 151],
  [772, 151],
  [790, 110],
]);
const low = profile([
  [620, 140],
  [635, 169],
  [646, 198],
  [663, 198],
  [671, 192],
  [682, 182],
  [692, 186],
  [702, 186],
  [719, 177],
  [731, 183],
  [744, 175],
  [757, 179],
  [770, 179],
  [787, 145],
]);
const tributary = profile([
  [119, 690],
  [127, 679],
  [134, 660],
  [141, 660],
  [144, 650],
]);
const west = profile([
  [78, 705],
  [92, 696],
  [103, 697],
  [111, 690],
  [122, 690],
  [134, 682],
  [169, 682],
  [183, 697],
  [192, 697],
  [207, 705],
  [220, 703],
  [231, 711],
]);
const east = profile([
  [78, 730],
  [92, 740],
  [103, 738],
  [112, 744],
  [121, 744],
  [136, 753],
  [165, 753],
  [175, 764],
  [186, 764],
  [213, 781],
]);
const route: Point[] = [
  [645, 209],
  [653, 209],
  [653, 200],
  [652, 200],
  [652, 195],
  [662, 195],
  [662, 188],
  [668, 188],
  [668, 176],
  [691, 176],
  [691, 166],
  [706, 166],
  [706, 160],
  [717, 160],
  [717, 157],
  [731, 157],
  [731, 162],
  [743, 162],
  [743, 160],
  [767, 160],
  [767, 142],
  [744, 142],
  [744, 137],
  [723, 137],
  [723, 142],
  [706, 142],
  [706, 125],
  [715, 125],
  [715, 121],
  [721, 121],
  [721, 100],
];
const spurs: Point[][] = [
  [
    [706, 166],
    [706, 172],
    [725, 172],
    [725, 169],
  ],
  [
    [723, 137],
    [723, 145],
    [736, 145],
  ],
  [
    [678, 204],
    [685, 204],
    [685, 201],
    [715, 201],
    [715, 205],
  ],
  [
    [652, 209],
    [652, 214],
    [644, 214],
  ],
];
const stacks: Point[] = [
  [627, 86],
  [618, 110],
  [616, 129],
  [623, 161],
  [616, 171],
  [627, 192],
  [631, 218],
  [661, 224],
  [687, 231],
  [733, 226],
  [752, 211],
  [774, 207],
  [787, 194],
  [793, 167],
  [792, 128],
  [782, 94],
  [759, 69],
  [739, 56],
  [681, 59],
  [652, 74],
];

export function redesignCinderwake(
  base: MapDocumentV3,
  art: IslandArtLookup,
): { document: MapDocumentV3; report: Record<string, unknown> } {
  if (
    base.id !== "live-island" ||
    !base.objects.some(
      (o) =>
        o.id === "hearth-cinder-caldera-tower" &&
        o.tileX === 721 &&
        o.tileY === 100,
    ) ||
    base.objects.some((o) => o.id.startsWith("summit-"))
  )
    throw Error("Expected released Cinderwake");
  const cells = { ...base.cells },
    prefabs = [...base.prefabs];
  const objects = base.objects.filter(
    (o) =>
      !inside(o.tileX, o.tileY) || !o.id.startsWith("island-update-placement-"),
  );
  const retained = objects.length;
  // Reuse the released masks and visual states (including closed cargo).
  // Only collision-free art can be introduced without a registered prefab.
  const assets = new Map<string, MapPrefabDocumentV2>();
  for (const p of prefabs) {
    const v = p.placements[0];
    if (
      v &&
      p.placements.length === 1 &&
      (p.id.startsWith("island-update-") ||
        p.id === "hearth-prop-cf-barrel" ||
        p.id.startsWith("hearth-cinder-"))
    )
      assets.set(v.assetName + ":" + v.visual?.frameIndex, p);
  }
  const terrain = (x: number, y: number) => cells[key(x, y)];
  const level = (x: number, y: number) => terrain(x, y)?.elevation ?? 0;
  function put(name: string, x: number, y: number, frame = 0) {
    if (!inside(x, y)) throw Error("Cinderwake bounds");
    const ground = name.startsWith("tile_");
    const id = name + ":" + frame;
    let prefab = assets.get(id);
    if (!prefab) {
      const a = art(name);
      if (frame >= a.frames || a.blocksMovement || a.collision.length)
        throw Error("Missing registered prefab " + id);
      const pivot = {
        tileX: Math.floor(a.anchor[0] / 16),
        tileY: Math.floor(a.anchor[1] / 16),
      };
      prefab = {
        schemaVersion: 2,
        kind: "map_prefab",
        id: "summit-art-" + a.assetId + "-" + frame,
        title: name,
        width: Math.ceil(a.width / 16),
        height: Math.ceil(a.height / 16),
        tileSize: 16,
        pivot,
        revision: 1,
        assetRegistryRevision: a.registryRevision,
        collection: { id: "summit", label: "Summit", color: "#946555" },
        tags: ["authored.scenery"],
        behaviors: [{ kind: "static" }],
        cells: [],
        placements: [
          {
            id: "visual",
            assetId: a.assetId,
            assetName: name,
            ...pivot,
            elevation: 0,
            layer: ground ? "ground" : "object",
            quarterTurns: 0,
            flipX: false,
            visual: { kind: a.kind, name: a.group, frameIndex: frame },
          },
        ],
      };
      prefabs.push(prefab);
      assets.set(id, prefab);
    }
    objects.push({
      id: "summit-" + String(objects.length - retained).padStart(6, "0"),
      prefabId: prefab.id,
      prefabRevision: prefab.revision,
      tileX: x,
      tileY: y,
      elevation: level(x, y),
      layer: ground ? "ground" : "objects",
      quarterTurns: 0,
      flipX: false,
      enabled: true,
    });
  }
  const each = (fn: (x: number, y: number) => void) => {
    for (let y = r.minY; y <= r.maxY; y++)
      for (let x = r.minX; x <= r.maxX; x++) fn(x, y);
  };
  const roads = new Set<string>(),
    crossings = new Set<string>();
  const paved = (x: number, y: number) => roads.has(key(x, y));
  for (const path of [route, ...spurs])
    for (let i = 1; i < path.length; i++) {
      const [a, b] = path[i - 1]!,
        [c, d] = path[i]!;
      for (let y = Math.min(b, d) - 1; y <= Math.max(b, d) + 1; y++)
        for (let x = Math.min(a, c) - 1; x <= Math.max(a, c) + 1; x++)
          roads.add(key(x, y));
    }
  const dry = (x: number, y: number) => terrain(x, y)?.biome === "volcanic_ash";
  const lava = (x: number, y: number) => terrain(x, y)?.biome === "lava";
  const land = (x: number, y: number) =>
    inside(x, y) && (dry(x, y) || lava(x, y));
  const ellipse = (
    x: number,
    y: number,
    cx: number,
    cy: number,
    w: number,
    h: number,
  ) => ((x - cx) / w) ** 2 + ((y - cy) / h) ** 2;
  each((x, y) => {
    const noise =
      Math.sin(x * 0.29 + y * 0.11) * 0.048 +
      Math.cos(y * 0.36 - x * 0.18) * 0.032 +
      Math.sin(x * 0.9 - y * 0.51) * 0.017;
    const coast = Math.min(
      ellipse(x, y, 706, 135, 76, 64),
      ellipse(x, y, 716, 106, 57, 44),
      ellipse(x, y, 664, 181, 29, 25),
      ellipse(x, y, 694, 216, 6, 7),
      ellipse(x, y, 680, 204, 12, 20),
      ellipse(x, y, 714, 201, 29, 24),
      ellipse(x, y, 765, 163, 18, 27),
      ellipse(x, y, 648, 123, 25, 24),
      ellipse(x, y, 635, 151, 12, 13),
      ellipse(x, y, 749, 188, 11, 10),
      ellipse(x, y, 777, 140, 11, 9),
      ellipse(x, y, 755, 98, 19, 19),
    );
    const dock =
      (x >= 643 && x <= 658 && y >= 199 && y <= 211) ||
      (x >= 643 && x <= 654 && y >= 211 && y <= 215) ||
      ellipse(x, y, 651, 194, 14, 10) <= 1;
    if (
      ellipse(x, y, 721, 101, 10, 6) <= 1 ||
      ellipse(x, y, 721, 117, 5, 4) <= 1 ||
      (dock && y >= 201 && y <= 210 && x >= 644 && x <= 657)
    )
      roads.add(key(x, y));
    const road = paved(x, y);
    const stack = stacks.some(([a, b]) => ellipse(x, y, a, b, 2.4, 1.7) < 1);
    const solid =
      (x >= 762 && x <= 767 && y === 190) ||
      coast < 1 + noise ||
      dock ||
      road ||
      stack;
    const elevation =
      !solid || stack
        ? 0
        : y < summit(x)
          ? 3
          : y < middle(x)
            ? 2
            : y < low(x)
              ? 1
              : 0;
    const fork = y >= 119 && y <= 144 && Math.abs(x - tributary(y)) < 3.4;
    const flow =
      fork ||
      ellipse(x, y, 719, 80, 19, 6) < 1 + noise ||
      (y >= 78 &&
        (Math.abs(x - west(y)) <= 3.3 + Math.sin(y * 0.35) * 0.7 ||
          Math.abs(x - east(y)) <= 4.1 + 0.65 * Math.cos(y * 0.42))) ||
      ellipse(x, y, 650, 141, 6, 4) < 1 + noise;
    const molten = solid && !stack && flow && !road;
    if (road && flow) crossings.add(key(x, y));
    cells[key(x, y)] = {
      elevation,
      biome: solid ? (molten ? "lava" : "volcanic_ash") : "water",
      surface: solid ? "stone" : "water",
      cliffFamily: "volcanic",
      ...(molten ? { collision: "force_block", collisionReason: "lava" } : {}),
    };
  });
  // Extend the seaward faces into water without extending walkable ground.
  const faces = new Set<string>();
  const heat = new Set<string>();
  const heated = (x: number, y: number) => heat.has(key(x, y));
  each((x, y) => {
    if (!land(x, y)) return;
    if (lava(x, y)) {
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++)
          if (i * i + j * j <= 5 && land(x + i, y + j) && !paved(x + i, y + j))
            heat.add(key(x + i, y + j));
    }
    if (!land(x, y + 1) && !lava(x, y) && !(x >= 640 && x <= 658 && y >= 200)) {
      for (let j = 1; j <= 3 && !land(x, y + j); j++) {
        put(sheet, x, y + j, 12 + (j + 1) * 29);
        faces.add(key(x, y + j));
      }
    }
  });
  const shore = (x: number, y: number) => land(x, y) || faces.has(key(x, y));
  // First pose of the native 20-column surf sheet. Concave corners
  // and diagonal-only contacts must both meet the feet of the sea cliffs.
  function foamFrame(x: number, y: number) {
    const east = shore(x + 1, y),
      west = shore(x - 1, y);
    const column = east ? 0 : west ? 2 : 1;
    if (shore(x, y + 1)) return column;
    if (shore(x, y - 1)) return 40 + column;
    if (east || west) return 20 + column;
    if (shore(x + 1, y + 1)) return 0;
    if (shore(x - 1, y + 1)) return 2;
    if (shore(x + 1, y - 1)) return 40;
    if (shore(x - 1, y - 1)) return 42;
    return null;
  }
  each((x, y) => {
    if (!shore(x, y)) {
      const frame = foamFrame(x, y);
      if (frame !== null) put("tile_cf_cinder_coast_foam", x, y, frame);
      return;
    }
    if (paved(x, y)) {
      put(sheet, x, y, 223);
      return;
    }
    if (lava(x, y)) {
      const col = !lava(x - 1, y) ? 7 : !lava(x + 1, y) ? 9 : 8,
        row = !lava(x, y - 1) ? 6 : !lava(x, y + 1) ? 8 : 7;
      put(sheet, x, y, row * 29 + col);
      if (row === 7 && col === 8 && (x * y + x + 3 * y) % 11 === 1)
        put(sheet, x, y, 29 * (6 + ((x + y) % 3)) + 12 + (x % 3));
      return;
    }
    if (!dry(x, y)) return;
    const curb =
      cinderCurbFrame(
        paved(x, y - 1),
        paved(x + 1, y),
        paved(x, y + 1),
        paved(x - 1, y),
      ) ??
      (paved(x + 1, y + 1)
        ? 101
        : paved(x - 1, y + 1)
          ? 103
          : paved(x + 1, y - 1)
            ? 159
            : paved(x - 1, y - 1)
              ? 161
              : null);
    if (curb !== null) put(sheet, x, y, curb);
    else if (heated(x, y))
      put(
        sheet,
        x,
        y,
        cinderHeatedAshFrame(
          heated(x, y - 1),
          heated(x + 1, y),
          heated(x, y + 1),
          heated(x - 1, y),
        ),
      );
  });
  // Span the entire molten width and one dry abutment at either end.
  for (const [cx, y] of [
    [682, 176],
    [753, 142],
    [753, 160],
    [703, 201],
  ] as const) {
    const span = (x: number) =>
      [-1, 0, 1].some((j) => crossings.has(key(x, y + j)));
    let a = cx,
      b = cx;
    while (span(a)) a--;
    while (span(b)) b++;
    for (let x = a; x <= b; x++)
      for (let j = 0; j < 3; j++)
        put(
          "tile_cf_volcano_design_bridge",
          x,
          y + j - 1,
          j * 8 + (x === a ? 4 : x === b ? 6 : 5),
        );
  }
  const falls: Point[] = [
    [690, 116],
    [744, 116],
    [660, 138],
    [682, 150],
    [753, 152],
    [697, 186],
    [764, 179],
  ];
  const outlets: Point[] = [
    [704, 224],
    [765, 191],
  ];
  // The upper bank is seven or nine tiles wide. The six-tile east mouth
  // ends one tile west of symmetry, so its frame is offset half a tile.
  // Anchor on the receiving plane, 15px above inland lips or 31px at sea level.
  for (const [x, y] of falls)
    put("prop_cf_cinder_lavafall_join", x, y + 2, lava(x - 4, y - 1) ? 1 : 0);
  for (const [x, y] of outlets)
    put("prop_cf_cinder_lavafall_join", x, y + 2, lava(x + 3, y - 1) ? 2 : 3);
  const prop = (name: string, x: number, y: number) =>
    put("prop_cf_cinder_" + name, x, y);
  for (const [x, y] of stacks) {
    prop("broad_pillar", x, y);
    prop("column_cluster", x - 2, y + 1);
    prop("column_cluster", x + 1, y + 1);
  }
  for (const sign of [-1, 1]) {
    // Twin stepped bastions frame the retained gate, with solid basalt feet.
    for (let i = 4; i <= 10; i++) {
      const x = 721 + sign * i,
        foot = 99 + Math.floor((i - 4) / 3),
        height = i <= 5 ? 6 : i <= 8 ? 4 : 3;
      for (let j = 0; j < height; j++) {
        const y = foot - j;
        put(
          sheet,
          x,
          y,
          12 +
            29 *
              (j === 0 ? 4 : j === height - 1 ? 0 : j === height - 2 ? 1 : 2),
        );
        cells[key(x, y)] = {
          ...terrain(x, y),
          collision: "force_block",
          collisionReason: "basalt",
        };
      }
      if (i % 3 === 1) prop("detail_hot_columns", x, foot + 1);
    }
    for (const [a, b] of [
      [12, 103],
      [9, 109],
      [8, 112],
      [12, 96],
      [9, 122],
    ] as const)
      prop("blossom_large", 721 + sign * a, b);
    for (const [dx, y] of [
      [9, 104],
      [6, 107],
      [5, 114],
      [6, 119],
    ] as const) {
      prop("broad_pillar", 721 + sign * dx, y);
      prop("detail_hot_columns", 721 + sign * dx, y - 1);
    }
  }
  for (const [x, y] of [
    [644, 202],
    [645, 202],
    [645, 203],
    [657, 208],
    [657, 209],
    [655, 209],
    [644, 215],
    [652, 215],
  ] as const)
    put("prop_cf_barrel", x, y);
  put("prop_cf_fishing_dock", 642, 211);
  const occupied = new Set(
    objects
      .filter((o) => o.layer === "objects")
      .map((o) => key(o.tileX, o.tileY)),
  );
  // Keep the same groves on every rehearsal regardless of global RNG state.
  let seed = 9163;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function free(x: number, y: number) {
    if (
      Math.hypot(x - 724, y - 125) < 4 ||
      !dry(x, y) ||
      heated(x, y) ||
      camps.some(([a, b]) => Math.hypot(a - x, b - y) < 6) ||
      (x < 661 && y > 192) ||
      (x > 706 && x < 736 && y > 89 && y < 125)
    )
      return false;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++)
        if (
          !dry(x + i, y + j) ||
          level(x + i, y + j) !== level(x, y) ||
          paved(x + i, y + j) ||
          occupied.has(key(x + i, y + j))
        )
          return false;
    return true;
  }
  let clusters = 0;
  for (let i = 0; i < 1150; i++) {
    const x = 621 + Math.floor(random() * 166),
      y = 61 + Math.floor(random() * 161);
    if (!free(x, y)) continue;
    const kind = clusters++ % 5;
    for (let j = 0; j < 12; j++) {
      const a = x + (j ? Math.round(random() * 10 - 5) : 0),
        b = y + (j ? Math.round(random() * 8 - 4) : 0);
      if (!free(a, b)) continue;
      occupied.add(key(a, b));
      prop(
        kind === 0
          ? "column_cluster"
          : kind === 1
            ? "detail_blue_crystal_" + (1 + (j % 3))
            : j % 2
              ? "blossom_small"
              : "blossom_large",
        a,
        b,
      );
      if (kind === 1) prop("detail_violet_crystal_" + (1 + (j % 2)), a + 1, b);
      else prop(j % 2 ? "detail_hot_shrub_2" : "detail_ember_3", a - 1, b + 1);
    }
  }
  // Append after seeded grove placement to preserve existing object IDs and collision.
  dressCinderwakeSummit(put, prefabs, assets);
  return {
    document: parseMapDocumentV3(
      serializeMapDocumentV3ForTransport({ ...base, cells, prefabs, objects }),
    ),
    report: {
      retired: base.objects.length - retained,
      route,
      added: objects.length - retained,
      clusters,
      falls,
      outlets,
      stacks: stacks.length,
    },
  };
}
