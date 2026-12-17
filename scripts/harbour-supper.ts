/** Local job rehearsal. No client, server or database connection. */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  bootstrapContentRegistry,
  hearthInteriorCollision,
  HEARTH_ISLANDS,
  mapDocumentSemanticHash,
  parseMapDocumentV3,
  SIM_STEPS_PER_AUTHORITY_TICK,
  TILE_SIZE_PIXELS,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import { innFixture, walkInterior } from "../packages/sim/src/living/towns.js";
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
const ticks = (tiles: Tile[]) =>
  Math.ceil(
    ((tiles.length - 1) * TILE_SIZE_PIXELS) / SIM_STEPS_PER_AUTHORITY_TICK,
  );

interface HarbourReport {
  map: string;
  paths: {
    approach: Record<string, Tile[] | null>;
    receiving: Tile[] | null;
    door: Tile[] | null;
    kitchen: Tile[];
  };
  travel: SupperTravel | null;
  portal: string;
  regular: ReturnType<typeof rehearseSupper>;
  scenarios: ReturnType<typeof rehearseSupper>[];
}

export function harbourSupper(document: MapDocumentV3): HarbourReport {
  const registry = bootstrapContentRegistry();
  const plan = innFixture(registry);
  const town = plan.towns.find((t) => t.id === "willowharbour")!;
  const site = (id: string) => town.sites.find((s) => s.id === id)!;
  const [tileX, tileY] = serviceStops.fish;
  const desk = { tileX, tileY };
  const { walk } = createIslandWalker(document);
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
  const paths = { approach, receiving, door, kitchen };
  const travel =
    receiving && door
      ? {
          approach: Object.fromEntries(
            Object.entries(approach).map(([id, path]) => [
              id,
              path ? ticks(path) : null,
            ]),
          ),
          toDesk: ticks(receiving),
          toKitchen: ticks(door) + 1 + ticks(kitchen),
        }
      : null;
  return {
    map: mapDocumentSemanticHash(document),
    paths,
    travel,
    portal: town.routes[0]!.enterPortal,
    regular: rehearseSupper(registry, plan, "normal", travel),
    scenarios: (["normal", "tired", "blocked", "interrupted"] as const).map(
      (s) => rehearseSupper(registry, plan, s, travel, "planned"),
    ),
  };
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
