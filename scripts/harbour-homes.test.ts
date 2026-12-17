import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  bootstrapContentRegistry,
  parseMapDocumentV3,
} from "../packages/sim/src/index.js";
import {
  innFixture,
  overnightRoute,
} from "../packages/sim/src/living/towns.js";
import { rehearseOvernight } from "../packages/sim/src/living/overnight.js";
import { harbourHomes, housingReport } from "./harbour-homes.js";

it("preserves duty posts and supper, with one private bed and cupboard per Willowharbour actor", () => {
  const base = bootstrapContentRegistry();
  const fixture = innFixture(base).towns[0]!;
  const { inventory, registry, plan, ownsStorage } = harbourHomes();
  const town = plan.towns[0]!;
  expect(town.shifts).toEqual(fixture.shifts);
  expect(town.rooms.slice(0, 2)).toEqual(fixture.rooms);
  expect(innFixture(base).towns[0]).toEqual(fixture);
  const locals = [...base.npcs.values()].filter(
    (n) => n.id.startsWith("npc:willow_") && !n.retired,
  );
  expect(inventory.map((a) => a.runtimeId).sort()).toEqual(
    locals.map((n) => n.runtimeId).sort(),
  );
  for (const n of locals) expect(registry.npcs.get(n.id)?.home).toEqual(n.home);
  for (const key of ["bed", "storage"] as const)
    expect(new Set(inventory.map((a) => a.spaceId + "/" + a[key])).size).toBe(
      locals.length,
    );
  for (const a of inventory)
    expect(overnightRoute(registry, plan, town.id, a.runtimeId).bed).toBe(
      a.bed,
    );
  for (const a of inventory) {
    expect(ownsStorage(a.runtimeId, a.spaceId, a.storage)).toBe(true);
    expect(ownsStorage("visitor", a.spaceId, a.storage)).toBe(false);
  }
  const [nell, mara] = inventory;
  const result = rehearseOvernight(
    registry,
    plan,
    [nell!, mara!].map((a) => ({
      runtimeId: a.runtimeId,
      kind: "check-in",
      bed: nell!.bed,
      generation: 0,
      tick: 0,
    })),
    1,
  );
  expect(result.results.map((r) => r.reason)).toEqual([null, "bed-taken"]);
}, 60000);
const candidate = process.env.HARBOUR_SUPPER_MAP;
it.skipIf(!candidate)(
  "walks from the landing to every home, sleeps, reloads and returns to the landing",
  () => {
    const r = housingReport(
      parseMapDocumentV3(readFileSync(candidate!, "utf8")),
    );
    expect(r.routes).toHaveLength(12);
    expect(r.returned).toBe(12);
    expect(r.occupancy.every((o) => o.sleeping)).toBe(true);
    expect(r.outstanding.sort()).toEqual([
      "Farmer Bob",
      "Fisherman Fin",
      "Marlow",
      "Orrin",
    ]);
    expect(r.unassignedBeds).toEqual([
      ["furnisher", "furniture_rustic_bed:6:6"],
    ]);
  },
  90000,
);
