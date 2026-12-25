/** Validate published Willowharbour housing. Existing NPC home tiles remain duty stations. */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  bootstrapContentRegistry,
  hearthInteriorCollision,
  hearthInteriorNativePlacements,
  hearthFurnitureCells,
  AUTHORITY_TICKS_PER_DAY as dawn,
  parseMapDocumentV3,
  mapDocumentSemanticHash,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  villageHomes,
  villageHousing,
} from "../packages/sim/src/living/harbour.js";
import {
  innFixture,
  overnightRoute,
  walkInterior,
} from "../packages/sim/src/living/towns.js";
import {
  rehearseOvernight,
  type OvernightSave,
} from "../packages/sim/src/living/overnight.js";
import { createIslandWalker } from "./native-island-validation.js";
import { harbourPath } from "./harbour-supper.js";

export function harbourHomes() {
  const registry = bootstrapContentRegistry();
  const plan = innFixture(registry);
  const town = plan.towns[0]!;
  const { assignments, interiors, ownsStorage } = villageHousing(registry);
  if (assignments.length !== villageHomes.length)
    throw Error("Incomplete village housing");
  // Who lives outside the town in a room drawn from a floor plan has no part in its nights;
  // packages/tools/src/bounds/room.test.ts and scripts/resident-ways.ts walk through those homes.
  const inventory = assignments.filter((a) => a.interior.kind !== "room").map(
    ({ actor, site, runtimeId, household, interior: i, bed, storage }) => {
      const { spaceId } = i;
      const space = [...registry.spaces.values()].find(
        (s) => s.spaceId === spaceId,
      )!;
      const enter = space.portals!.find((p) => p.toSpace === space.id)!,
        exit = space.portals!.find((p) => p.fromSpace === space.id)!;
      const collision = hearthInteriorCollision(registry, spaceId)!;
      walkInterior(collision, i.arrival, {
        tileX: storage.tileX,
        tileY: storage.tileY + 1,
      });
      if (actor.home.spaceId === spaceId)
        walkInterior(collision, i.arrival, actor.home);
      if (!town.routes.some((route) => route.to === site)) {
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
        town.households.push(household);
        town.residents.push({
          runtimeId,
          household,
          room,
          walletBronze: 0,
        });
        town.rooms.push({ id: room, site, bed: bed.id });
      }
      return {
        name: actor.displayName,
        household,
        runtimeId,
        site,
        spaceId,
        room,
        bed: bed.id,
        storage: storage.id,
      };
    },
  );
  // Floor plans count in pixels, not in tiles: roomPlanProblems, village-room-plans.test.ts and bounds/room.test.ts look after those.
  const planned = new Set([...registry.spaces.values()].filter((s) => s.roomPlan).map((s) => s.spaceId));
  for (const i of interiors.filter((i) =>
    !planned.has(i.spaceId) && inventory.some((a) => a.spaceId === i.spaceId),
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
          // A mat may lie in the doorway; anything solid may not.
          (item.shape.layer !== "floor" && [i.arrival, i.exit].some(
            (p) => p.tileX === cell.tileX && p.tileY === cell.tileY,
          ))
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
  return { registry, plan, inventory, assignments, interiors, ownsStorage };
}

// Only the exact pre-rental rehearsal may cross the plan-key boundary.
// Previously rejected commands for unknown residents must never become valid.
export function restoreHarbourNight(saved: OvernightSave, until: number) {
  const { registry, plan } = harbourHomes();
  if (saved.planKey === JSON.stringify(plan))
    return rehearseOvernight(registry, plan, [], until, saved);
  const prior = structuredClone(plan);
  prior.contentHash = "e951e7a9"; // d09b83e6
  const town = prior.towns[0]!;
  town.rooms.length = town.residents.length = town.households.length = 12;
  if (
    saved.planKey !== JSON.stringify(prior) ||
    saved.commands.some(
      (c) => !town.residents.some((r) => r.runtimeId === c.runtimeId),
    )
  )
    throw Error("Stale overnight plan");
  return rehearseOvernight(registry, plan, [], until, {
    ...saved,
    planKey: JSON.stringify(plan),
  });
}

export function housingReport(document: MapDocumentV3) {
  const { registry, plan, inventory, assignments, interiors } = harbourHomes();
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
    spaces: [...registry.spaces.values()].filter((s) => s.hearthInterior || s.roomPlan?.house),
    provisional: [
      "Bram uses a side room at the smithy pending a separate house.",
      "Pip and Ellis use inn wings pending the upper floor.",
      "Shop flats share the business entrance pending private access controls.",
    ],
    unassignedBeds: interiors.filter((i) => i.kind !== "room").flatMap((i) =>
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
          !assignments.some((a) => a.runtimeId === n.runtimeId),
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
