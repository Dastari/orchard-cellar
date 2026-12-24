import { expect, it } from "vitest";
import { planHarbour } from "./harbour-supper.js";
import { workingDay } from "./working-day.js";
import { bootstrapContentRegistry } from "@orchard/sim";

const named = (id: string) => bootstrapContentRegistry().npcs.get(id)!.displayName;

// Keep collision-independent replay tests runnable without an external map.
// The harbour-supper integration test covers the real candidate's hitboxes.
const plan = planHarbour(() => true, "test-map");
const day = workingDay(plan, { raw_fish: 3 });
const offer = day.advance(day.initial, "next");

it("resumes a player at every boundary and settles exactly once", () => {
  let state = day.advance(offer, "take");
  expect(() => day.advance(state, "deliver")).toThrow();
  const restart = workingDay(plan, { raw_fish: 3 });
  while (state.tick < day.arrival) {
    state = day.advance(state, "next");
    const resumed = restart.restore(JSON.stringify(state));
    expect(restart.view(resumed)).toEqual(day.view(state));
    const { ledger } = restart.view(resumed);
    expect(ledger.jobs[0]?.phase).toBe("carrying");
    expect(ledger.bins.map((b) => b.units)).toEqual([0, 0]);
    expect(ledger.accounts.map((a) => a.bronze)).toEqual([500, 0, 0]);
    state = resumed;
  }
  expect(day.view(state).courier?.position).toMatchObject({
    tileX: 17,
    tileY: 13,
  });
  const paid = restart.restore(JSON.stringify(day.advance(state, "deliver")));
  expect(() => restart.advance(paid, "deliver")).toThrow();
  expect(restart.view(paid).food).toEqual({ remaining: 3, cooked: 0 });
  const final = restart.view(
    restart.restore(JSON.stringify(day.advance(paid, "next"))),
  );
  expect(final.ledger.accounts.map((a) => a.bronze)).toEqual([470, 0, 30]);
  expect(final.food).toEqual({ remaining: 0, cooked: 3 });
  expect(final.served).toBe(6);
});

it("moves staffed shifts and pays the willing substitute when the orchard keeper sleeps", () => {
  expect(day.view(day.initial).staff[0]?.position).not.toEqual(
    day.view(offer).staff[0]?.position,
  );
  expect(day.bids[0]).toMatchObject({ name: named("npc:willow_resident_orchard"), preferred: "bed" });
  let state = day.advance(offer, "delegate");
  expect(day.view(state).courier?.name).toBe(named("npc:willow_resident_farmer"));
  expect(day.view(day.advance(state, "walk")).courier?.position).not.toEqual(
    day.view(state).courier?.position,
  );
  while (state.tick < day.service) state = day.advance(state, "next");
  expect(day.view(state).ledger.jobs[0]?.receipt).toEqual(
    plan.report.scenarios[1]?.receipt,
  );
  expect(day.view(state).served).toBe(6);
});

it("leaves unfilled stock untouched and rejects stale or impossible saves", () => {
  let state = day.advance(offer, "pass");
  while (state.tick < day.service) state = day.advance(state, "next");
  const final = day.view(state);
  expect(final.served).toBe(3);
  expect(final.ledger.bins[0]?.units).toBe(3);
  expect(final.ledger.accounts[0]?.bronze).toBe(500);
  const scarce = workingDay(plan, { raw_fish: 2 });
  expect(scarce.actions(scarce.advance(scarce.initial, "next"))).toEqual([
    "pass",
  ]);
  expect(() => scarce.restore(JSON.stringify(state))).toThrow();
  expect(() =>
    day.restore(JSON.stringify({ ...state, choice: "take" })),
  ).toThrow();
  expect(() =>
    day.restore(JSON.stringify({ ...offer, delivered: true })),
  ).toThrow();
});
