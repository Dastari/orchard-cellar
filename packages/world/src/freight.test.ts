import { expect, it, vi } from "vitest";
import { TILE_SIZE_FIXED, type CollisionMap } from "@orchard/sim";
import {
  moveFreight,
  readFreightReceipt,
  reserveFreight,
  vehicleAt,
  withFreightCollision,
} from "./freight.js";
vi.mock("spacetimedb/server", () => ({ SenderError: Error }));

function table() {
  const rows = new Map();
  return {
    insert: (row: { id: unknown }) => rows.set(row.id, row),
    id: {
      find: (id: unknown) => rows.get(id) ?? null,
      update: (row: { id: unknown }) => rows.set(row.id, row),
    },
  };
}
it("reserves one team, yields to a mount, holds at a closed road and retains receipts after parking", () => {
  const ctx = {
    db: {
      willow_cart: table(),
      freight_lot: table(),
      world_clock: { id: { find: () => ({ authorityTick: 2n }) } },
    },
  } as unknown as Parameters<typeof vehicleAt>[0];
  const job = {
    jobId: "leg",
    lotId: "lot",
    townId: "willowharbour",
    fromId: "stable",
    toId: "packing",
  };
  const ground = {
    width: 220,
    height: 480,
    blocked: new Uint8Array(220 * 480),
  } as CollisionMap;
  let closed = false;
  const runtime = {
    staticView: { biomeAt: () => (closed ? "water" : "paving") },
  } as unknown as Parameters<typeof moveFreight>[4];
  const step = (tick: number, npcs: { x: number; y: number }[] = []) =>
    moveFreight(ctx, vehicleAt(ctx), tick, ground, runtime, [], npcs);
  const debit = vi.fn();
  const dispatch = () => reserveFreight(ctx, job, "apple", 2, debit);
  expect(withFreightCollision(ground, vehicleAt(ctx))).toBe(ground);
  const parked = step(1);
  expect(parked.obstacles?.length).toBeGreaterThan(0);
  expect(withFreightCollision(ground, vehicleAt(ctx))).toEqual(parked);
  expect(() =>
    reserveFreight(ctx, job, "apple", 2, () => {
      throw Error("missing stock");
    }),
  ).toThrow("missing stock");
  expect(vehicleAt(ctx)?.stage).toBe("idle");
  dispatch();
  expect(() =>
    reserveFreight(ctx, { ...job, lotId: "other" }, "apple", 2, debit),
  ).toThrow();
  const mount = { x: 109.5 * TILE_SIZE_FIXED, y: 445.5 * TILE_SIZE_FIXED };
  step(3, [mount]);
  expect(vehicleAt(ctx)?.state.obstruction).toBe("traffic");
  closed = true;
  step(4);
  expect(vehicleAt(ctx)?.state.obstruction).toBe("road");
  expect(readFreightReceipt(ctx, job)).toBeNull();
  closed = false;
  let moving = parked;
  for (let t = 5; t <= 60; t++) moving = step(t);
  expect(moving.obstacles).not.toEqual(parked.obstacles);
  const street = withFreightCollision(ground, vehicleAt(ctx));
  expect(street.obstacles).toEqual(moving.obstacles);
  expect(ground.obstacles).toBeUndefined();
  for (let t = 61; t <= 3000 && vehicleAt(ctx)?.stage !== "idle"; t++) step(t);
  expect(vehicleAt(ctx)?.stage).toBe("idle");
  expect(readFreightReceipt(ctx, job)).toMatchObject({ quantity: 2, wage: 0 });
  const second = {
    ...job,
    jobId: "leg/freight",
    fromId: "packing",
    toId: "freight",
  };
  expect(readFreightReceipt(ctx, second)).toMatchObject({
    quantity: 2,
    wage: 0,
  });
  expect(readFreightReceipt(ctx, { ...second, lotId: "other" })).toBeNull();
  expect(dispatch).toThrow();
  expect(debit).toHaveBeenCalledExactlyOnceWith("apple", 2);
});
