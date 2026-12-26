import { describe, expect, it, vi } from "vitest";
import { decksOver, TILE_SIZE_FIXED, type CollisionMap, type MapDeck, type Standing } from "@orchard/sim";
import { freightFrame } from "@orchard/sim/living/freight";
import { moveFreight, reserveFreight, vehicleAt } from "./freight.js";
vi.mock("spacetimedb/server", () => ({ SenderError: Error }));

/** A river from 124 to 130 across the road of the cart (its two lanes are the rows 430 and 431), with a deck over it. */
const WIDTH = 220, HEIGHT = 480, river = (x: number): boolean => x >= 124 && x <= 130;
const deck: MapDeck = { id: "bridge-field", tileX: 124, tileY: 430, height: 0, rows: [".......", "......."],
  ends: [430, 431].flatMap(tileY => [{ tileX: 124, tileY, side: "w", way: "level" }, { tileX: 130, tileY, side: "e", way: "level" }] as const) };
const at = (x: number, y: number, more: Partial<Standing> = {}): Standing => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.9) * TILE_SIZE_FIXED, ...more });

function trip(over: MapDeck | null = deck) {
  const table = () => { const rows = new Map(); return { insert: (row: { id: unknown }) => rows.set(row.id, row), id: { find: (id: unknown) => rows.get(id) ?? null, update: (row: { id: unknown }) => rows.set(row.id, row) } }; };
  const ctx = { db: { willow_cart: table(), freight_lot: table(), world_clock: { id: { find: () => ({ authorityTick: 1n }) } } } } as unknown as Parameters<typeof vehicleAt>[0];
  const blocked = new Uint8Array(WIDTH * HEIGHT); for (let y = 0; y < HEIGHT; y += 1) for (let x = 124; x <= 130; x += 1) blocked[y * WIDTH + x] = 1;
  const ground: CollisionMap = { width: WIDTH, height: HEIGHT, blocked, ...(over === null ? {} : decksOver("ground", [over])) };
  const runtime = { staticView: { biomeAt: (x: number) => river(x) ? "freshwater" : "paving" } } as unknown as Parameters<typeof moveFreight>[4];
  let tick = 1; const step = (players: Standing[] = [], npcs: Standing[] = []) => moveFreight(ctx, vehicleAt(ctx), ++tick, ground, runtime, players, npcs);
  step(); reserveFreight(ctx, { jobId: "leg", lotId: "lot", townId: "willowharbour", fromId: "stable", toId: "packing" }, "apple", 2, () => undefined);
  const cart = () => vehicleAt(ctx)!, horse = () => freightFrame(cart()).horse[0] / 16 - 1;
  /** As far as the horse has its feet on the bridge. */
  const ontoBridge = () => { for (let n = 0; n < 2000 && horse() < 126 && cart().state.obstruction === null; n += 1) step(); return horse(); };
  return { step, cart, horse, ontoBridge };
}

describe("the freight cart on a deck", () => {
  it("goes over it to the packing yard and all the way back, and stops at the river without one", () => {
    const over = trip(); expect(over.ontoBridge()).toBeGreaterThanOrEqual(126);
    for (let n = 0; n < 6000 && over.cart().stage !== "idle"; n += 1) { over.step(); expect(over.cart().state.obstruction).toBeNull(); }
    expect(over.cart().stage).toBe("idle");
    const open = trip(null); open.ontoBridge(); expect(open.cart().state.obstruction).toBe("road"); expect(open.horse()).toBeLessThan(124);
  });

  it("does not trust a deck that is higher than its road, or too weak for carts", () => {
    for (const other of [{ ...deck, height: 2 }, { ...deck, bears: "horse" as const }]) { const run = trip(other); run.ontoBridge(); expect(run.cart().state.obstruction).toBe("road"); expect(run.horse()).toBeLessThan(124); }
  });

  it("waits for whoever stands on the bridge, and not for a boat or a duck below it", () => {
    const run = trip(); run.ontoBridge(); const way = [Math.round(run.horse()), 430] as const;
    const waits = (players: Standing[], npcs: Standing[] = []) => { run.step(players, npcs); return run.cart().state.obstruction; };
    expect(waits([at(...way, { deck: true })])).toBe("traffic"); expect(waits([])).toBeNull();
    // Set down on the bridge, without the mark of the level yet.
    expect(waits([at(...way)])).toBe("traffic"); expect(waits([], [at(...way, { deck: true })])).toBe("traffic");
    expect(waits([at(...way, { afloat: true })], [at(...way)])).toBeNull();
  });

  it("puts nothing in the way below the bridge, and lets people on it by", () => {
    const run = trip(), feet = (map: CollisionMap) => (map.obstacles ?? []).map(box => Math.floor(box.left / TILE_SIZE_FIXED));
    expect(feet(run.step()).length).toBeGreaterThan(0); run.ontoBridge(); const now = feet(run.step());
    expect(now.length).toBeGreaterThan(0); expect(now.filter(river)).toEqual([]);
  });
});
