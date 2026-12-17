/** Offline composition on the released Willowharbour town grid. */
import {
  mapObjectCollisionCells,
  parseMapPrefabDocument,
  type MapDocumentV3,
  type MapPrefabDocumentV2,
} from "../packages/sim/src/index.js";
import type { IslandArtLookup } from "./apply-native-island-designs.js";
import { picketMoves } from "./willow-picket-moves.js";

export const serviceStops = {
  fish: [189, 393],
  freight: [201, 408],
  vendors: [159, 399],
  timber: [164, 414],
  smith: [186, 414],
  packing: [150, 447],
  stable: [115, 445],
} as const;

export function redesignWillowharbour(
  base: MapDocumentV3,
  art: IslandArtLookup,
): { document: MapDocumentV3; report: Record<string, unknown> } {
  const cells = { ...base.cells },
    objects = [...base.objects],
    prefabs = [...base.prefabs];
  const occupied = new Map<string, string>(),
    paved = new Set<string>();
  const key = (x: number, y: number) => x + "," + y;
  // Keep the bridge fence together by the paddock and widen the stable gate.
  // The empty synthetic town used by unit tests has no original fences.
  const relocations = [];
  for (const move of picketMoves) {
    const index = objects.findIndex((o) => o.id === move.id);
    if (index < 0) continue;
    const o = objects[index]!;
    const [tileX, tileY] = move.to;
    if (
      o.tileX !== move.from[0] ||
      o.tileY !== move.from[1] ||
      !o.prefabId.startsWith("hearth-prop-cf-willow-boundary-picket-") ||
      objects.some((other) => other.tileX === tileX && other.tileY === tileY)
    )
      throw Error("Unexpected picket relocation " + o.id);
    objects[index] = { ...o, tileX, tileY };
    relocations.push(move);
  }
  const destinations = new Map(
    relocations.map((m) => [key(m.to[0], m.to[1]), m.id]),
  );
  for (const o of objects) {
    if (o.id.startsWith("willow-industry-"))
      throw Error("Willowharbour already composed");
    if (o.tileX < 95 || o.tileX > 215 || o.tileY < 370 || o.tileY > 465)
      continue;
    for (const c of mapObjectCollisionCells(base, o)) {
      const location = key(c.tileX, c.tileY);
      const picket = destinations.get(location);
      if (picket && picket !== o.id)
        throw Error("Blocked picket destination " + picket);
      occupied.set(location, o.id);
    }
  }
  function land(x: number, y: number) {
    const c = cells[key(x, y)];
    if (
      x < 105 ||
      x > 206 ||
      y < 385 ||
      y > 455 ||
      !c ||
      !["meadow", "plains", "paving"].includes(c.biome ?? "") ||
      (c.elevation ?? base.baseElevation) !== 0 ||
      c.collision === "force_block" ||
      c.ledge
    )
      throw Error("Unexpected Willowharbour ground " + key(x, y));
    return c;
  }
  function yard(
    l: number,
    t: number,
    r: number,
    b: number,
    surface: "stone" | "dirt" = "dirt",
  ) {
    for (let y = t; y <= b; y++)
      for (let x = l; x <= r; x++) {
        const c = land(x, y),
          k = key(x, y);
        if (c.biome !== "paving") {
          cells[k] = { ...c, surface, biome: "paving" };
          paved.add(k);
        }
      }
  }
  // Static outbuildings have a recessed wall footprint. The overhanging
  // roofs do not occupy the road. No portals or simulation entities added.
  function fixture(name: string, rows: number, inset = 0) {
    const a = art(name),
      width = Math.ceil(a.width / 16),
      height = Math.ceil(a.height / 16),
      pivot = {
        tileX: Math.floor(a.anchor[0] / 16),
        tileY: Math.floor(a.anchor[1] / 16),
      };
    const id = "willow-industry-" + name.replaceAll("_", "-");
    if (prefabs.some((p) => p.id === id))
      throw Error("Existing Willowharbour prefab " + id);
    const p: MapPrefabDocumentV2 = {
      schemaVersion: 2,
      kind: "map_prefab",
      id,
      title: name,
      width,
      height,
      tileSize: 16,
      pivot,
      revision: 1,
      assetRegistryRevision: a.registryRevision,
      tags: ["authored.scenery", "hearth.village"],
      collection: {
        id: "hearth-village",
        label: "Willowharbour",
        color: "#d8b38a",
      },
      behaviors: [{ kind: "static" }],
      cells: Array.from({ length: rows * (width - 2 * inset) }, (_, i) => ({
        id: "foot-" + i,
        tileX: inset + (i % (width - 2 * inset)),
        tileY: pivot.tileY - Math.floor(i / (width - 2 * inset)),
        elevation: 0,
        collisionMask: 65535,
      })),
      placements: [
        {
          id: "visual",
          assetId: a.assetId,
          assetName: name,
          ...pivot,
          elevation: 0,
          layer: "object",
          quarterTurns: 0,
          flipX: false,
          visual: { kind: a.kind, name: a.group, frameIndex: 0 },
        },
      ],
    };
    prefabs.push(parseMapPrefabDocument(JSON.stringify(p)));
    return id;
  }
  const hut = fixture("building_cf_fisherman_hut", 3, 1),
    shed = fixture("building_cf_shed", 3, 1),
    mill = fixture("building_cf_windmill", 2),
    press = fixture("prop_basket_press", 1),
    rod = fixture("prop_cf_camp_fishing_rod", 0);
  function put(name: string, x: number, y: number) {
    land(x, y);
    const prefabId = name.startsWith("willow-industry-")
      ? name
      : "hearth-prop-cf-" + name;
    const prefab = prefabs.find((p) => p.id === prefabId);
    if (!prefab) throw Error("Missing village prefab " + prefabId);
    const o = {
      id:
        (name.startsWith("willow-industry-")
          ? name
          : "willow-industry-" + name) +
        "-" +
        x +
        "-" +
        y,
      prefabId,
      prefabRevision: prefab.revision,
      tileX: x,
      tileY: y,
      elevation: 0,
      layer:
        name === "willow-cobble" ? ("ground" as const) : ("objects" as const),
      quarterTurns: 0 as const,
      flipX: false,
      enabled: true,
    };
    for (const c of mapObjectCollisionCells({ ...base, prefabs }, o)) {
      land(c.tileX, c.tileY);
      const k = key(c.tileX, c.tileY);
      if (occupied.has(k))
        throw Error(o.id + " overlaps " + occupied.get(k) + " at " + k);
      occupied.set(k, o.id);
    }
    objects.push(o);
  }
  function rail(x: number, y: number, length: number) {
    for (let i = 0; i < length; i++)
      put(
        "willow-boundary-wood-" + (i === 0 ? 2 : i === length - 1 ? 8 : 10),
        x + i,
        y,
      );
  }
  const lamp = "hearth-streetlamp",
    barrel = "barrel",
    chest = "chest",
    trough = "hearth-trough",
    apples = "barrel-apples",
    table = "interior-table",
    stool = "camp-round-stool",
    pot = "farm-potted-flowers";
  // The north fish lane turns west to the inn without crossing the passenger approach.
  yard(181, 391, 203, 394, "stone");
  yard(198, 395, 204, 399, "stone");
  yard(185, 389, 191, 390);
  yard(196, 391, 201, 392);
  put(hut, 188, 391);
  put(shed, 200, 394);
  put(trough, 185, 392);
  put(rod, 186, 392);
  put(barrel, 190, 392);
  put(barrel, 191, 392);
  put("hearth-stall-blue", 194, 392);
  put(trough, 197, 392);
  put(table, 199, 398);
  put(chest, 198, 396);
  put(barrel, 203, 395);
  put(chest, 204, 395);
  put(lamp, 183, 392);
  put(pot, 192, 392);
  // Freight spur and turning apron south of the ferry.
  yard(199, 403, 205, 407, "stone");
  yard(189, 408, 194, 411);
  yard(199, 408, 204, 411);
  yard(197, 407, 202, 412, "stone");
  put(chest, 204, 404);
  put(chest, 205, 404);
  put(barrel, 205, 405);
  put("workbench", 204, 407);
  put(barrel, 205, 407);
  put(trough, 201, 410);
  put("farm-hay-stack", 203, 411);
  put("hearth-stall-gold", 191, 409);
  put(chest, 193, 409);
  put(barrel, 194, 409);
  rail(189, 412, 5);
  // Inn service garden, shared tables and the west pair of vendor pitches.
  yard(154, 396, 163, 402, "stone");
  yard(155, 395, 160, 395, "stone");
  yard(159, 403, 162, 404, "stone");
  put("hearth-stall-gold", 156, 398);
  put("hearth-stall-red", 160, 398);
  put(apples, 154, 399);
  put(pot, 158, 398);
  put(chest, 161, 399);
  put(table, 159, 401);
  put(stool, 157, 401);
  put(stool, 161, 401);
  put("hearth-bench", 155, 402);
  put(pot, 162, 402);
  put(table, 179, 398);
  put(stool, 177, 398);
  put(stool, 181, 398);
  put("hearth-bench", 172, 401);
  put(pot, 170, 401);
  put(apples, 173, 398);
  for (let y = 397; y <= 401; y++)
    for (let x = 155; x <= 161; x++) put("willow-cobble", x, y);
  for (let y = 407; y <= 410; y++)
    for (let x = 199; x <= 203; x++) put("willow-cobble", x, y);
  put("hearth-bench", 187, 399);
  put(pot, 188, 399);
  put("hearth-bench", 187, 396);
  put(pot, 188, 396);
  // Bypass between carpenter, cabinetmaker, smith and freight road.
  yard(157, 415, 196, 416);
  yard(160, 411, 166, 414);
  yard(167, 417, 170, 423);
  yard(176, 417, 182, 422);
  yard(183, 410, 188, 414);
  yard(187, 412, 196, 413);
  put(shed, 163, 411);
  put("workbench", 166, 412);
  for (const y of [412, 413]) {
    put("poi-fallen-log", 161, y);
    put("poi-fallen-log", 163, y);
  }
  rail(158, 414, 4);
  put(lamp, 168, 414);
  put("workbench", 178, 420);
  put("hearth-bench", 181, 420);
  put(chest, 182, 420);
  put(table, 179, 422);
  put(stool, 181, 422);
  rail(178, 424, 5);
  yard(169, 410, 173, 414);
  yard(173, 413, 178, 414);
  put("workbench", 171, 411);
  put("poi-fallen-log", 173, 411);
  put(chest, 169, 411);
  put("hearth-bench", 171, 413);
  rail(168, 409, 6);
  put(pot, 174, 413);
  put("anvil", 186, 412);
  put("workbench", 188, 412);
  put(barrel, 184, 412);
  put(chest, 185, 412);
  put(trough, 194, 414);
  put(lamp, 195, 413);
  yard(195, 414, 196, 414);

  // Share the turn south of the bridge road in both directions. Run up
  // the east edge of the wheat, west of the lamp and fenced field entrance.
  yard(147, 432, 152, 433);
  yard(149, 434, 152, 435);
  yard(151, 436, 152, 437);
  yard(149, 423, 150, 429);
  yard(151, 423, 152, 426);
  yard(150, 422, 154, 422);
  yard(151, 421, 154, 421);
  yard(152, 420, 154, 420);
  yard(153, 419, 154, 419);
  yard(154, 418, 154, 418);
  yard(157, 417, 158, 417);
  yard(157, 418, 157, 418);
  // A packing court at the field road, and a west-bank stable yard.
  yard(142, 440, 153, 442);
  yard(146, 443, 152, 448);
  yard(150, 449, 151, 453);
  put(mill, 148, 444);
  put(press, 151, 445);
  put(apples, 152, 445);
  put(trough, 147, 446);
  put(barrel, 149, 446);
  put(chest, 152, 447);
  rail(145, 448, 4);
  put(lamp, 152, 449);
  // Swing east through the widened orchard gate before joining the bridge.
  yard(110, 438, 111, 451);
  yard(112, 438, 114, 439);
  yard(112, 440, 113, 440);
  yard(112, 441, 112, 441);
  yard(111, 437, 114, 437);
  yard(112, 436, 114, 436);
  yard(113, 432, 114, 435);
  yard(115, 432, 115, 433);
  yard(116, 432, 116, 432);
  yard(110, 451, 114, 453);
  yard(107, 443, 118, 446);
  put(shed, 115, 443);
  put(trough, 118, 444);
  put("farm-hay-stack", 113, 444);
  put("farm-hay-bale", 112, 445);
  put(barrel, 108, 445);
  put(lamp, 109, 446);
  rail(113, 446, 6);
  rail(107, 442, 3);
  yard(135, 442, 141, 445);
  put("hearth-stall-red", 137, 443);
  put(apples, 139, 443);
  put("farm-hay-stack", 141, 443);
  put("hearth-harbour-sign", 136, 445);
  put("farm-hay-bale", 140, 445);
  put("farm-hay-stack", 109, 441);
  put(trough, 109, 443);
  put("hearth-bench", 119, 441);
  put(pot, 118, 442);
  return {
    document: { ...base, cells, objects, prefabs },
    report: {
      baseRevision: base.revision,
      addedObjects: objects.length - base.objects.length,
      addedPrefabs: prefabs.length - base.prefabs.length,
      pavedTiles: paved.size,
      serviceStops,
      relocations,
    },
  };
}
