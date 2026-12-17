/** Offline Willowharbour housing overlay. Existing NPC home tiles remain duty stations. */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  bootstrapContentRegistry,
  activeHearthInteriors,
  hearthInteriorCollision,
  hearthInteriorNativePlacements,
  hearthFurnitureCells,
  AUTHORITY_TICKS_PER_DAY as dawn,
  parseMapDocumentV3,
  mapDocumentSemanticHash,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import { bootstrapContentRows } from "../packages/sim/src/content/bootstrap-registry.js";
import { buildContentRegistry } from "../packages/sim/src/content/registry.js";
import {
  innFixture,
  overnightRoute,
  walkInterior,
} from "../packages/sim/src/living/towns.js";
import { rehearseOvernight } from "../packages/sim/src/living/overnight.js";
import { createIslandWalker } from "./native-island-validation.js";
import { harbourPath } from "./harbour-supper.js";

// Anchor the bed and personal storage separately from shop stock and display beds.
type Annex = {
  side: "west" | "east" | "north";
  accent: string;
  desk: string;
  seat: string;
};
const study = (
  side: Annex["side"],
  accent: string,
  desk = "rustic_writing_table",
  seat = "rustic_stool",
): Annex => ({ side, accent, desk, seat });
const homes: [string, string, Annex | [number, number, number, number]][] = [
  ["cook", "inn", [21, 6, 24, 5]],
  ["innkeeper", "inn", [6, 6, 8, 5]],
  ["resident_gardener", "garden-cottage", [20, 19, 23, 18]],
  ["resident_orchard", "orchard-cottage", [7, 19, 10, 18]],
  ["furnisher", "furnisher", [21, 19, 24, 18]],
  ["harbour_guide", "inn", study("west", "rustic_standing_lamp")],
  [
    "resident_reader",
    "inn",
    study(
      "east",
      "rustic_bookshelf",
      "townhouse_side_table",
      "townhouse_armchair",
    ),
  ],
  [
    "archivist",
    "guild",
    study(
      "west",
      "rustic_bookshelf",
      "rustic_writing_table",
      "townhouse_chair",
    ),
  ],
  [
    "carpenter",
    "carpenter",
    study(
      "east",
      "rustic_standing_lamp",
      "rustic_writing_table",
      "rustic_bench",
    ),
  ],
  [
    "smith",
    "smith",
    study(
      "west",
      "townhouse_floor_lamp",
      "townhouse_side_table",
      "rustic_chair",
    ),
  ],
  [
    "storekeeper",
    "general-store",
    study(
      "east",
      "townhouse_flower_planter",
      "rustic_writing_table",
      "townhouse_chair",
    ),
  ],
  [
    "resident_farmer",
    "barn",
    study(
      "north",
      "rustic_potted_fern",
      "rustic_writing_table",
      "rustic_chair",
    ),
  ],
];
const pack = (...coords: number[]) =>
  coords.map((n) => n.toString(36)).join("");
export function harbourHomes() {
  const base = bootstrapContentRegistry();
  // Capture the original east/west rooms before adding two guest rooms.
  const plan = innFixture(base),
    town = plan.towns[0]!;
  const original = activeHearthInteriors(base);
  const tokens = new Map<string, string>();
  const spaces = new Map(base.spaces);
  for (const space of spaces.values()) {
    if (!space.hearthInterior) continue;
    const interior = original.find((i) => i.spaceId === space.spaceId)!;
    const codes = space.hearthInterior[2].split(";");
    interior.furniture.forEach((f, i) => {
      if (codes[i]!.length === 4) tokens.set(f.kind, codes[i]!.slice(0, 2));
    });
  }
  const assignments = homes.map(([role, site, design]) => {
    const actor = base.npcs.get("npc:willow_" + role)!;
    const interior = original.find((i) => i.kind === site)!;
    const space = [...spaces.values()].find(
      (s) => s.spaceId === interior.spaceId,
    )!;
    const runtimeId = actor.runtimeId;
    if (Array.isArray(design))
      return { actor, site, runtimeId, anchors: design };
    const [kind, rooms, items, service] = space.hearthInterior!;
    const { side, accent, desk, seat } = design;
    const x = side === "west" ? 3 : side === "east" ? 19 : 11,
      y = side === "north" ? 2 : 13;
    const link =
      side === "north"
        ? [16, 6, 16, 8]
        : side === "west"
          ? [13, 15, 14, 15]
          : [17, 15, 18, 15];
    function fixture(name: string, dx: number, dy: number) {
      const code = tokens.get("furniture_" + name);
      if (!code) throw Error("Missing native furniture " + name);
      return code + pack(x + dx, y + dy);
    }
    // Put the bed at the quiet end, away from the hall. Two-cell
    // furniture uses its left cell as the native placement anchor.
    const east = side === "east";
    const bedX = east ? 8 : 1,
      storageX = east ? 5 : 3;
    const furniture = [
      fixture("rustic_bed", bedX, 1),
      fixture("rustic_cupboard", storageX, 0),
      fixture("townhouse_washstand", east ? 0 : 8, 0),
      fixture(accent, east ? 9 : 0, 0),
      fixture(desk, east ? 2 : 6, 1),
      fixture(seat, east ? 2 : 6, 2),
      fixture("rustic_runner", storageX, 3),
    ];
    spaces.set(space.id, {
      ...space,
      hearthInterior: [
        kind,
        [rooms, pack(x, y, x + 9, y + 3), pack(...link)].join(";"),
        [items, ...furniture].join(";"),
        ...(service ? ([service] as const) : ([] as const)),
      ],
    });
    return {
      actor,
      site,
      runtimeId,
      anchors: [x + bedX, y + 1, x + storageX, y],
    };
  });
  const built = buildContentRegistry(
    bootstrapContentRows().map((row) =>
      row.kind === "space" ? { ...row, json: spaces.get(row.id)! } : row,
    ),
  );
  if (!built.report.valid)
    throw Error(JSON.stringify(built.report).slice(0, 1000));
  const registry = built.registry;
  plan.contentHash = registry.contentHash;
  const interiors = activeHearthInteriors(registry);
  const inventory = assignments.map(
    ({ actor, site, runtimeId, anchors: [bx, by, sx, sy] }) => {
      const i = interiors.find((i) => i.kind === site)!;
      const { spaceId } = i;
      const space = [...registry.spaces.values()].find(
        (s) => s.spaceId === spaceId,
      )!;
      const enter = space.portals!.find((p) => p.toSpace === space.id)!,
        exit = space.portals!.find((p) => p.fromSpace === space.id)!;
      const bed = i.furniture.find(
        (f) => f.tileX === bx && f.tileY === by && f.kind.endsWith("_bed"),
      )!;
      const storage = i.furniture.find(
        (f) =>
          f.tileX === sx &&
          f.tileY === sy &&
          /_(cupboard|wardrobe)$/.test(f.kind),
      )!;
      const collision = hearthInteriorCollision(registry, spaceId)!;
      walkInterior(collision, i.arrival, {
        tileX: storage.tileX,
        tileY: storage.tileY + 1,
      });
      if (actor.home.spaceId === spaceId)
        walkInterior(collision, i.arrival, actor.home);
      if (site !== "inn") {
        const from = site + "-door";
        town.sites.push(
          {
            id: from,
            spaceId: 0,
            tileX: enter.fromTileX,
            tileY: enter.fromTileY,
          },
          { id: site, spaceId, ...i.arrival },
        );
        town.routes.push({
          id: from,
          from,
          to: site,
          enterPortal: enter.runtimeId,
          exitPortal: exit.runtimeId,
        });
      }
      const prior = town.residents.find((r) => r.runtimeId === runtimeId);
      const room = prior?.room ?? actor.id;
      if (!prior) {
        town.households.push(actor.id);
        town.residents.push({
          runtimeId,
          household: actor.id,
          room,
          walletBronze: 0,
        });
        town.rooms.push({ id: room, site, bed: bed.id });
      }
      return {
        name: actor.displayName,
        runtimeId,
        site,
        spaceId,
        room,
        bed: bed.id,
        storage: storage.id,
      };
    },
  );
  for (const i of interiors.filter((i) =>
    inventory.some((a) => a.spaceId === i.spaceId),
  )) {
    const collision = hearthInteriorCollision(registry, i.spaceId)!;
    const existing = hearthInteriorNativePlacements(registry, i);
    // Village fixtures use open wall cells. Check native layers independently
    // so a rug under a chair or a lamp on a table is legal.
    const occupied = new Set<string>();
    for (const item of existing)
      for (const cell of hearthFurnitureCells(item)) {
        const key = item.shape.layer + "/" + cell.tileX + "/" + cell.tileY;
        if (
          occupied.has(key) ||
          collision.blocked[cell.tileY * i.sizeTiles + cell.tileX] !== 0 ||
          [i.arrival, i.exit].some(
            (p) => p.tileX === cell.tileX && p.tileY === cell.tileY,
          )
        )
          throw Error(i.kind + " invalid footprint " + item.id);
        occupied.add(key);
      }
    const obstacles = collision.obstacles ?? [];
    obstacles.forEach((a, index) => {
      if (
        obstacles
          .slice(index + 1)
          .some(
            (b) =>
              a.left <= b.right &&
              a.right >= b.left &&
              a.top <= b.bottom &&
              a.bottom >= b.top,
          )
      )
        throw Error(i.kind + " overlapping bases " + index);
    });
  }
  const owners = new Map(
    inventory.map((a) => [a.spaceId + "/" + a.storage, a.runtimeId]),
  );
  if (owners.size !== inventory.length) throw Error("Shared personal storage");
  const ownsStorage = (runtimeId: string, spaceId: number, fixtureId: string) =>
    owners.get(spaceId + "/" + fixtureId) === runtimeId;
  return { registry, plan, inventory, interiors, ownsStorage };
}

export function housingReport(document: MapDocumentV3) {
  const { registry, plan, inventory, interiors } = harbourHomes();
  const { walk } = createIslandWalker(document);
  const landing = plan.towns[0]!.sites.find((s) => s.id === "landing")!;
  const routes = inventory.map(({ runtimeId, bed, name }) => {
    const r = overnightRoute(registry, plan, "willowharbour", runtimeId);
    const street = harbourPath(walk, landing, {
      tileX: r.enter.fromTileX,
      tileY: r.enter.fromTileY,
    });
    const back = harbourPath(
      walk,
      { tileX: r.exit.toTileX, tileY: r.exit.toTileY },
      landing,
    );
    if (!street || !back || bed !== r.bed)
      throw Error("Broken round trip for " + name);
    return {
      name,
      street: street.length - 1,
      inbound: r.inbound.length,
      outbound: r.outbound.length,
      back: back.length - 1,
    };
  });
  const commands = inventory.map(({ runtimeId, bed }) => ({
    kind: "check-in" as const,
    runtimeId,
    bed,
    tick: Math.floor(dawn * 0.7),
    generation: 0,
  }));
  const night = rehearseOvernight(registry, plan, commands, dawn - 1);
  const morning = rehearseOvernight(
    registry,
    plan,
    [],
    dawn + 100,
    JSON.parse(JSON.stringify(night.save)),
  );
  if (
    night.occupancy.filter((o) => o.sleeping).length !== inventory.length ||
    morning.residents.some((r) => r.phase !== "returned") ||
    JSON.stringify(morning) !==
      JSON.stringify(rehearseOvernight(registry, plan, commands, dawn + 100))
  )
    throw Error("Overnight replay failed");
  return {
    map: mapDocumentSemanticHash(document),
    plan,
    inventory,
    routes,
    occupancy: night.occupancy,
    returned: morning.residents.length,
    spaces: [...registry.spaces.values()].filter((s) => s.hearthInterior),
    provisional: [
      "Otto occupies a north room at the barn pending a separate farmhouse.",
      "Bram uses a side room at the smithy pending a separate house.",
      "Pip and Ellis use inn wings pending the upper floor.",
      "Shop flats share the business entrance pending private access controls.",
    ],
    unassignedBeds: interiors.flatMap((i) =>
      i.furniture
        .filter(
          (f) =>
            f.kind.endsWith("_bed") &&
            !inventory.some((a) => a.spaceId === i.spaceId && a.bed === f.id),
        )
        .map((f) => [i.kind, f.id]),
    ),
    outstanding: [...registry.npcs.values()]
      .filter(
        (n) =>
          !n.mount &&
          !n.retired &&
          !inventory.some((a) => a.runtimeId === n.runtimeId),
      )
      .map((n) => n.displayName),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(
    JSON.stringify(
      housingReport(parseMapDocumentV3(readFileSync(process.argv[2]!, "utf8"))),
      null,
      2,
    ),
  );
