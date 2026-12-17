/** Local job rehearsal. No client, server or database connection. */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  bootstrapContentRegistry,
  AUTHORITY_TICKS_PER_DAY,
  dayProgressAtClockTime,
  hearthInteriorCollision,
  HEARTH_ISLANDS,
  mapDocumentSemanticHash,
  parseMapDocumentV3,
  SIM_STEPS_PER_AUTHORITY_TICK,
  TILE_SIZE_PIXELS,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  rehearseShifts,
  type WorkplaceShift,
} from "../packages/sim/src/living/shifts.js";
import {
  innFixture,
  walkInterior,
  overnightRoute,
} from "../packages/sim/src/living/towns.js";
import {
  rehearseSupper,
  type SupperTravel,
} from "../packages/sim/src/living/supper.js";
import { createIslandWalker } from "./native-island-validation.js";
import { serviceStops } from "./redesign-willowharbour.js";

type Tile = { tileX: number; tileY: number };
type Walk = ReturnType<typeof createIslandWalker>["walk"];
const key = (p: Tile) => p.tileX + "," + p.tileY;
const region = HEARTH_ISLANDS.willowharbour;
const inside = (p: Tile) =>
  p.tileX >= region.minX &&
  p.tileX <= region.maxX &&
  p.tileY >= region.minY &&
  p.tileY <= region.maxY;

// The first discovery of a tile fixes the shortest route. Keep both directions
// legal so an interrupted worker can physically return the cargo.
export function harbourPath(walk: Walk, from: Tile, to: Tile): Tile[] | null {
  if (!inside(from) || !inside(to) || !walk(from.tileX, from.tileY, 0, 0))
    return null;
  const queue = [{ tileX: from.tileX, tileY: from.tileY }];
  const parents = new Map<string, Tile | null>([[key(from), null]]);
  for (const tile of queue) {
    if (key(tile) === key(to)) {
      const route: Tile[] = [];
      for (let p: Tile | null = tile; p; p = parents.get(key(p))!)
        route.push(p);
      return route.reverse();
    }
    for (const [dx, dy] of [
      [0, -1],
      [-1, 0],
      [1, 0],
      [0, 1],
    ] as const) {
      const next = { tileX: tile.tileX + dx, tileY: tile.tileY + dy };
      if (
        !inside(next) ||
        parents.has(key(next)) ||
        !walk(tile.tileX, tile.tileY, dx, dy) ||
        !walk(next.tileX, next.tileY, -dx, -dy)
      )
        continue;
      parents.set(key(next), tile);
      queue.push(next);
    }
  }
  return null;
}

// One pixel per cardinal simulation step. Round at each service stop.
export const ticks = (tiles: Tile[]) =>
  Math.ceil(
    ((tiles.length - 1) * TILE_SIZE_PIXELS) / SIM_STEPS_PER_AUTHORITY_TICK,
  );

// Shifts consume one waypoint per authority tick. Hold the current tile
// until the same walking budget as the courier reaches the next tile.
function commute(path: Tile[], spaceId: number) {
  return Array.from({ length: ticks(path) + 1 }, (_, tick) => {
    const i = Math.floor(
      (tick * SIM_STEPS_PER_AUTHORITY_TICK) / TILE_SIZE_PIXELS,
    );
    const { tileX, tileY } = path[i]!;
    return { spaceId, tileX, tileY };
  });
}

interface HarbourReport {
  staffing: ReturnType<typeof rehearseShifts>["coverage"];
  vacantKitchen: ReturnType<typeof rehearseSupper>;
  vacantLanding: ReturnType<typeof rehearseSupper>;
  map: string;
  paths: {
    approach: Record<string, Tile[] | null>;
    receiving: Tile[] | null;
    door: Tile[] | null;
    kitchen: Tile[];
    exit: Tile[];
    returnToLanding: Tile[] | null;
  };
  travel: SupperTravel | null;
  portal: string;
  regular: ReturnType<typeof rehearseSupper>;
  scenarios: ReturnType<typeof rehearseSupper>[];
}

export function harbourSupper(document: MapDocumentV3): HarbourReport {
  return planHarbour(
    createIslandWalker(document).walk,
    mapDocumentSemanticHash(document),
  ).report;
}

export function planHarbour(walk: Walk, map: string) {
  const registry = bootstrapContentRegistry();
  const plan = innFixture(registry);
  const town = plan.towns.find((t) => t.id === "willowharbour")!;
  const site = (id: string) => town.sites.find((s) => s.id === id)!;
  const [tileX, tileY] = serviceStops.fish;
  const desk = { tileX, tileY };

  const approach = Object.fromEntries(
    ["willow_resident_orchard", "willow_resident_farmer"].map((role) => {
      const actor = registry.npcs.get("npc:" + role)!;
      return [
        actor.runtimeId,
        actor.home.spaceId === site("landing").spaceId
          ? harbourPath(walk, actor.home, site("landing"))
          : null,
      ] as const;
    }),
  );
  const receiving = harbourPath(walk, site("landing"), desk);
  const door = harbourPath(walk, desk, site("door"));
  const interior = hearthInteriorCollision(registry, site("inn").spaceId)!;
  const kitchen = walkInterior(interior, site("inn"), site("kitchen"));
  const cook = registry.npcs.get("npc:willow_cook")!;
  const bed = overnightRoute(registry, plan, town.id, cook.runtimeId);
  const exit = walkInterior(interior, site("kitchen"), {
    tileX: bed.exit.fromTileX,
    tileY: bed.exit.fromTileY,
  });
  const returnToLanding = harbourPath(
    walk,
    { tileX: bed.exit.toTileX, tileY: bed.exit.toTileY },
    site("landing"),
  );
  const paths = { approach, receiving, door, kitchen, exit, returnToLanding };
  const guide = registry.npcs.get("npc:willow_harbour_guide")!;
  const quay = harbourPath(walk, guide.home, site("landing"));
  const cookPath = walkInterior(interior, bed.inbound.at(-1)!, site("kitchen"));
  const at = (hour: number) =>
    Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
  const landing = quay && commute(quay, site("landing").spaceId);
  const toFire = commute(cookPath, site("kitchen").spaceId);
  const shift = town.shifts.find((s) => s.resident === cook.runtimeId)!;
  const staff: WorkplaceShift[] = [
    {
      town: town.id,
      id: "landing",
      station: site("landing"),
      start: at(13),
      end: at(16),
      worker: landing
        ? {
            runtimeId: guide.runtimeId,
            depart: at(13) - landing.length + 1,
            path: landing,
          }
        : null,
    },
    {
      town: town.id,
      id: "kitchen",
      station: site("kitchen"),
      start: shift.start,
      end: shift.end,
      worker: {
        runtimeId: cook.runtimeId,
        depart: shift.start - toFire.length + 1,
        path: toFire,
      },
    },
  ];
  const attendance = (vacancy?: string) =>
    rehearseShifts(
      staff.map((s) => (s.id === vacancy ? { ...s, worker: null } : s)),
      [],
      at(19),
    );
  const roster = attendance();
  const travel =
    receiving && door && returnToLanding
      ? {
          approach: Object.fromEntries(
            Object.entries(approach).map(([id, path]) => [
              id,
              path ? ticks(path) : null,
            ]),
          ),
          toDesk: ticks(receiving),
          returnFromKitchen: ticks(exit) + 1 + ticks(returnToLanding),
          toKitchen: ticks(door) + 1 + ticks(kitchen),
        }
      : null;
  const report: HarbourReport = {
    map,
    paths,
    travel,
    portal: town.routes[0]!.enterPortal,
    staffing: roster.coverage,
    vacantKitchen: rehearseSupper(
      registry,
      plan,
      "normal",
      travel,
      "planned",
      attendance("kitchen"),
    ),
    vacantLanding: rehearseSupper(
      registry,
      plan,
      "normal",
      travel,
      "planned",
      attendance("landing"),
    ),
    regular: rehearseSupper(
      registry,
      plan,
      "normal",
      travel,
      "regular",
      roster,
    ),
    scenarios: (["normal", "tired", "blocked", "interrupted"] as const).map(
      (s) => rehearseSupper(registry, plan, s, travel, "planned", roster),
    ),
  };
  return { report, roster, registry, town };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (!process.argv[2]) throw Error("Pass an offline candidate map JSON path");
  const report = harbourSupper(
    parseMapDocumentV3(readFileSync(process.argv[2], "utf8")),
  );
  console.log(JSON.stringify(report, null, 2));
}
