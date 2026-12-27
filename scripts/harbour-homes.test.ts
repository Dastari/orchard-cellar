import { ferryTownPackage } from "../packages/sim/src/living/ferry-town.js";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  bootstrapContentRegistry,
  AUTHORITY_TICKS_PER_DAY as dawn,
  parseMapDocumentV3,
  townLawOf,
} from "../packages/sim/src/index.js";
import {
  innFixture,
  overnightRoute,
} from "../packages/sim/src/living/towns.js";
import { rehearseOvernight } from "../packages/sim/src/living/overnight.js";
import {
  harbourHomes,
  housingReport,
  restoreHarbourNight,
} from "./harbour-homes.js";

it("preserves duty posts and supper, with one private bed and cupboard per resident", () => {
  const base = bootstrapContentRegistry();
  const fixture = innFixture(base).towns[0]!;
  const { inventory, registry, plan, ownsStorage } = harbourHomes();
  const town = plan.towns[0]!;
  expect(town.shifts).toEqual(fixture.shifts);
  expect(town.rooms.slice(0, 2)).toEqual(fixture.rooms);
  expect(innFixture(base).towns[0]).toEqual(fixture);
  // Three people of the main island sleep where they work, in houses of their own.
  const athome = ["npc:farmer_bob", "npc:fisherman_fin", "npc:marlow"];
  // The guards and the buyer of the night are where the town law puts them, hour by hour. They have no household and no night at home.
  const law = townLawOf(base)!,
    byLaw = [...law.guards.map(({ npc }) => npc), law.buyer.npc] as string[];
  expect(byLaw).toHaveLength(3);
  for (const { rest } of law.guards)
    expect(base.spaces.get(rest.space!)?.roomPlan).toBeDefined();
  const otherTown = new Set(ferryTownPackage(base).towns.flatMap(t => t.residents.map(r => r.runtimeId)));
  expect(otherTown.size).toBe(6);
  const locals = [...base.npcs.values()].filter(
    // The people of the roads (`outfit`) sleep out of doors, and the children with whoever takes them in.
    (n) => !n.mount && !n.retired && !n.outfit && !n.child && !athome.includes(n.id) && !byLaw.includes(n.id) && !otherTown.has(n.runtimeId),
  );
  expect(locals).toHaveLength(13);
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
    expect(r.routes).toHaveLength(13);
    expect(r.returned).toBe(13);
    expect(r.occupancy.every((o) => o.sleeping)).toBe(true);
    expect(r.outstanding).toEqual([]);
    // The rooms Bob and Fin rented stay, for guests.
    expect(r.unassignedBeds).toEqual(
      expect.arrayContaining([
        ["river-cottage", "furniture_inn_bed:22:13"],
        ["river-hut", "furniture_inn_bed:9:13"],
      ]),
    );
  },
  90000,
);

it("keeps other tenants out of an occupied rental and its storage", () => {
  const { inventory, plan, registry, ownsStorage } = harbourHomes();
  const town = plan.towns[0]!;
  for (const home of inventory.slice(12)) {
    // Who rents a cottage alone has no neighbour under the same roof; then anyone else is the stranger.
    const others = inventory.filter((a) => a !== home);
    const neighbour =
      others.find((a) => a.spaceId === home.spaceId) ?? others[0]!;
    expect(ownsStorage(neighbour.runtimeId, home.spaceId, home.storage)).toBe(
      false,
    );
    expect(
      town.residents.find((r) => r.runtimeId === home.runtimeId)?.household,
    ).toBe(home.household);
    expect(home.household).not.toBe(neighbour.household);
    const commands = [home, neighbour].map(({ runtimeId }) => ({
      runtimeId,
      bed: home.bed,
      kind: "check-in" as const,
      tick: 0,
      generation: 0,
    }));
    expect(
      rehearseOvernight(registry, plan, commands, 1).results.map(
        (r) => r.reason,
      ),
    ).toEqual([
      null,
      neighbour.spaceId === home.spaceId ? "bed-taken" : "wrong-bed",
    ]);
  }
}, 60000);

it("restores the twelve original sleepers without granting old commands a new bed", () => {
  const { inventory, plan, registry } = harbourHomes();
  const prior = structuredClone(plan);
  const town = prior.towns[0]!;
  town.residents = town.residents.slice(0, 12);
  town.rooms = town.rooms.slice(0, 12);
  town.households = town.households.slice(0, 12);
  const commands = inventory.slice(0, 12).map(({ runtimeId, bed }) => ({
    runtimeId,
    bed,
    kind: "check-in" as const,
    tick: 0,
    generation: 0,
  }));
  const night = rehearseOvernight(registry, prior, commands, dawn - 1);
  prior.contentHash = "e951e7a9";
  const saved = { ...night.save, planKey: JSON.stringify(prior) };
  const restored = restoreHarbourNight(saved, dawn - 1);
  expect(restored.occupancy).toEqual(night.occupancy);
  expect(restored.residents.filter((r) => r.phase === "outside")).toHaveLength(
    1,
  );
  expect(
    restoreHarbourNight(restored.save, dawn + 100).residents.filter(
      (r) => r.phase === "returned",
    ),
  ).toHaveLength(12);
  expect(() =>
    restoreHarbourNight(
      { ...saved, commands: [{ ...commands[0]!, runtimeId: "3" }] },
      dawn,
    ),
  ).toThrow("Stale overnight plan");
}, 60000);
