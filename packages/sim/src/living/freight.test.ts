import { expect, it } from "vitest";
import { cartRun } from "./cart.js";
import {
  cancelFreight,
  dispatchFreight,
  freightFrame,
  freightLedger,
  freightReceipt,
  parked,
  roads,
  stepFreight,
} from "./freight.js";

const job = {
  townId: "willowharbour",
  jobId: "case-1",
  lotId: "lot-1",
  fromId: "stable",
  toId: "packing",
};
const start = () => dispatchFreight(job, freightLedger("apple", 2), 10, 2);
it("holds the same team and lot through traffic, packing, reconnect and empty return", () => {
  let { vehicle, ledger } = start();
  const seen = new Set<string>();
  for (let tick = 11; tick < 4000 && vehicle.stage !== "idle"; tick++) {
    const frame = freightFrame(vehicle);
    if (ledger.jobs[1]?.receipt) expect(frame.empty).toBe(true);
    const phase = vehicle.stage + vehicle.leg + frame.phase;
    const block = !seen.has(phase);
    seen.add(phase);
    const next = stepFreight(vehicle, ledger, tick, () =>
      block ? "traffic" : undefined,
    );
    if (block) {
      expect(next.vehicle.state.progress).toBe(vehicle.state.progress);
      expect(next.ledger).toEqual(ledger);
      expect(freightFrame(next.vehicle).rolling).toBe(false);
      expect(
        stepFreight(next.vehicle, next.ledger, tick, () => undefined),
      ).toEqual(next);
    }
    const after = freightFrame(next.vehicle);
    for (const key of ["horse", "cart"] as const)
      expect(
        Math.hypot(
          after[key][0] - frame[key][0],
          after[key][1] - frame[key][1],
        ),
      ).toBeLessThanOrEqual(2.01);
    ({ vehicle, ledger } = JSON.parse(JSON.stringify(next)));
    expect(
      ledger.bins.reduce((sum, b) => sum + b.units, 0) +
        ledger.jobs.filter((j) => j.phase === "carrying").length * 2,
    ).toBe(2);
  }
  expect(vehicle).toEqual(parked);
  expect(ledger.bins.map((b) => b.units)).toEqual([0, 0, 2]);
  expect(ledger.jobs).toHaveLength(2);
  expect(freightReceipt(ledger, job)).toMatchObject({ quantity: 2, wage: 0 });
  const final = {
    ...job,
    jobId: "case-1/freight",
    fromId: "packing",
    toId: "freight",
  };
  expect(freightReceipt(ledger, final)).toMatchObject({
    quantity: 2,
    wage: 0,
    item: "apple",
  });
  expect(freightReceipt(ledger, final)).toEqual(freightReceipt(ledger, final));
  expect(ledger.accounts.every((a) => a.bronze === 0)).toBe(true);
});
it("refuses missing stock, duplicate dispatch and reversed contracts", () => {
  expect(() =>
    dispatchFreight(job, freightLedger("apple", 1), 10, 2),
  ).toThrow();
  expect(() => dispatchFreight(job, start().ledger, 11, 2)).toThrow();
  expect(() =>
    dispatchFreight(
      { ...job, toId: "freight" },
      freightLedger("apple", 2),
      10,
      2,
    ),
  ).toThrow();
});

it("cancels pre-pickup immediately and reverses loaded carts through roadblocks to origin", () => {
  // Pre-pickup cancel on leg 0 returns immediately without losing stock.
  const fresh = start();
  const early = cancelFreight(fresh.vehicle, fresh.ledger, 11);
  expect(early.status).toBe("cancelled");
  expect(early.vehicle).toEqual(parked);
  expect(early.ledger.bins.map((b) => b.units)).toEqual([2, 0, 0]);

  // Mid-carry cancel on leg 1 reverses back through packing to stable while obeying roadblocks.
  let { vehicle, ledger } = start();
  let tick = 10;
  while (vehicle.leg !== 1 || freightFrame(vehicle).custody !== "cart") {
    tick++;
    ({ vehicle, ledger } = stepFreight(vehicle, ledger, tick, () => undefined));
  }
  const cancelled = cancelFreight(vehicle, ledger, ++tick);
  expect(cancelled.status).toBe("returning");
  expect(cancelled.vehicle.stage).toBe("returning");
  expect(freightFrame(cancelled.vehicle).empty).toBe(false);
  ({ vehicle, ledger } = cancelled);

  // Roadblock pauses the returning cart without losing progress.
  const blocked = stepFreight(vehicle, ledger, ++tick, () => "road");
  expect(blocked.vehicle.state.progress).toBe(vehicle.state.progress);
  expect(blocked.vehicle.state.obstruction).toBe("road");
  ({ vehicle, ledger } = blocked);

  for (let i = 0; i < 4000 && vehicle.stage !== "idle"; i++) {
    tick++;
    ({ vehicle, ledger } = stepFreight(vehicle, ledger, tick, () => undefined));
    const inFlight = ledger.jobs
      .filter((j) => j.phase === "carrying" || j.phase === "returning")
      .reduce((sum, j) => sum + j.quantity, 0);
    expect(ledger.bins.reduce((sum, b) => sum + b.units, 0) + inFlight).toBe(2);
  }
  expect(vehicle).toEqual(parked);
  expect(ledger.bins.map((b) => b.units)).toEqual([2, 0, 0]);
  expect(
    freightReceipt(ledger, {
      ...job,
      jobId: "case-1/freight",
      fromId: "packing",
      toId: "freight",
    }),
  ).toBeNull();
});

it("holds at a full quay via siteCheck and supports cartRun.retreat replay", () => {
  let { vehicle, ledger } = start();
  let tick = 10;
  let quayFull = true;
  let heldAtQuay = false;
  for (let i = 0; i < 2500; i++) {
    tick++;
    const next = stepFreight(vehicle, ledger, tick, () => undefined, {
      siteCheck: (site) => (site === "freight" && quayFull ? "depot" : undefined),
    });
    vehicle = next.vehicle;
    ledger = next.ledger;
    if (vehicle.leg === 1 && vehicle.state.obstruction === "depot") {
      heldAtQuay = true;
      quayFull = false;
      break;
    }
  }
  expect(heldAtQuay).toBe(true);
  expect(ledger.bins[2]!.units).toBe(0);
  // Next tick unloads into freight quay cleanly.
  const unloaded = stepFreight(vehicle, ledger, tick + 1, () => undefined);
  expect(unloaded.ledger.bins[2]!.units).toBe(2);

  // Direct cartRun.retreat obeys blocks and replays idempotently.
  const run = cartRun(job, roads[0], 0);
  let state = run.initial;
  for (let t = 1; t <= 40; t++) state = run.advance(state, t, () => undefined).state;
  const paused = run.retreat(state, 41, () => "traffic");
  expect(paused.returned).toBe(false);
  expect(paused.state.progress).toBe(40);
  expect(paused.state.obstruction).toBe("traffic");
  expect(run.retreat(paused.state, 41, () => undefined)).toEqual(paused);
  const moved = run.retreat(paused.state, 42, () => undefined);
  expect(moved.state.progress).toBe(39);
});
