import { expect, it } from "vitest";
import {
  dispatchFreight,
  freightFrame,
  freightLedger,
  freightReceipt,
  parked,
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
