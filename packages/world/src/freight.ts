import { SenderError } from "spacetimedb/server";
import {
  boundsOverlap,
  playerHitboxBounds,
  standsUp,
  tileTargetBounds,
  tileTargetIsBlocked,
  type CollisionMap,
  type Standing,
} from "@orchard/sim";
import {
  dispatchFreight,
  freightFrame,
  freightLedger,
  freightReceipt,
  parked,
  stepFreight,
  type CartJob,
  type DeliveryLedger,
  type Freight,
} from "@orchard/sim/living/freight";
import { deckIsRoad, freightBody } from "@orchard/sim/living/freight-road";
import type { WorldReducerContext } from "./index.js";
import type { LiveIslandCollisionRuntime } from "./content/chunk-authority-runtime.js";
import {
  advanceCommercialFreightCart,
  isCommercialShipmentRow,
} from "./freight-transport.js";
import { WAREHOUSE_ROW_PREFIX } from "./warehouse.js";

export function vehicleAt(ctx: WorldReducerContext): Freight | null {
  const row = ctx.db.willow_cart.id.find(0);
  return row ? JSON.parse(row.motion) : null;
}
// One inseparable municipal team. Bramble never enters the rideable NPC
// pool. The singleton owns both IDs until the empty rig returns to stable.
export function reserveFreight(
  ctx: WorldReducerContext,
  job: CartJob,
  item: string,
  quantity: number,
  // Must debit the source in this reducer transaction or throw.
  debit: (item: string, quantity: number) => void,
) {
  const current = vehicleAt(ctx);
  if (
    current?.stage !== "idle" ||
    job.fromId !== "stable" ||
    job.lotId.startsWith(WAREHOUSE_ROW_PREFIX) ||
    ctx.db.freight_lot.id.find(job.lotId)
  )
    throw new SenderError("freight_unavailable");
  const tick = Number(ctx.db.world_clock.id.find(0)!.authorityTick);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 0xffffffff)
    throw new SenderError("invalid_item_quantity");
  const run = dispatchFreight(
    job,
    freightLedger(item, quantity),
    tick,
    quantity,
  );
  debit(item, quantity);
  ctx.db.freight_lot.insert({
    id: job.lotId,
    ledger: JSON.stringify(run.ledger),
  });
  ctx.db.willow_cart.id.update({
    id: 0,
    motion: JSON.stringify(run.vehicle),
    item,
    quantity,
  });
}
export function readFreightReceipt(ctx: WorldReducerContext, job: CartJob) {
  const row = ctx.db.freight_lot.id.find(job.lotId);
  if (!row) return null;
  const parsed: unknown = JSON.parse(row.ledger);
  if (isCommercialShipmentRow(parsed)) {
    return parsed.cartLedger ? freightReceipt(parsed.cartLedger, job) : null;
  }
  return freightReceipt(parsed as DeliveryLedger, job);
}
export function moveFreight(
  ctx: WorldReducerContext,
  current: Freight | null,
  tick: number,
  ground: CollisionMap,
  runtime: LiveIslandCollisionRuntime | null,
  players: readonly Standing[],
  npcs: readonly Standing[],
): CollisionMap {
  const occupied = [...players, ...npcs].map(playerHitboxBounds);
  // On a deck only those are in the way who stand on it, not a boat or a duck below. Animals and residents carry the mark of their level;
  // a player who was set down there may not have it yet.
  let above: typeof occupied | undefined;
  const onDeck = () => (above ??= [
    ...players.filter((one) => one.afloat !== true && standsUp(one, one.deck, ground)),
    ...npcs.filter(({ deck }) => deck === true),
  ].map(playerHitboxBounds));
  const check = ([tileX, tileY]: readonly [number, number]) => {
    const tile = { tileX, tileY }, over = deckIsRoad(ground, tileX, tileY);
    if (over !== undefined) {
      if (!over) return "road";
      const floor = tileTargetBounds(tile);
      return onDeck().some((body) => boundsOverlap(floor, body)) ? "traffic" : undefined;
    }
    if (
      runtime?.staticView.biomeAt(tileX, tileY) !== "paving" ||
      (ground.elevations?.[tileY * ground.width + tileX] ?? 0) !== 0 ||
      tileTargetIsBlocked(ground, tile)
    )
      return "road";
    return tileTargetIsBlocked(ground, tile, occupied) ? "traffic" : undefined;
  };
  let vehicle = current ?? parked;
  if (!current) {
    if (freightFrame(parked).reserved.some(check)) return ground;
    ctx.db.willow_cart.insert({
      id: 0,
      motion: JSON.stringify(parked),
      item: "",
      quantity: 0,
    });
  } else if (current.stage !== "idle") {
    const row = ctx.db.freight_lot.id.find(current.state.job.lotId)!;
    const parsed: unknown = JSON.parse(row.ledger);
    if (isCommercialShipmentRow(parsed)) {
      vehicle = advanceCommercialFreightCart(
        ctx.db,
        current,
        parsed,
        tick,
        check,
      ).vehicle;
    } else {
      const ledger = parsed as DeliveryLedger;
      const next = stepFreight(current, ledger, tick, check);
      if (next.ledger !== ledger)
        ctx.db.freight_lot.id.update({
          ...row,
          ledger: JSON.stringify(next.ledger),
        });
      vehicle = next.vehicle;
      const cart = ctx.db.willow_cart.id.find(0)!;
      ctx.db.willow_cart.id.update({
        ...cart,
        motion: JSON.stringify(vehicle),
        ...(freightFrame(vehicle).empty ? { item: "", quantity: 0 } : {}),
      });
    }
  }
  return withFreightCollision(ground, vehicle);
}

// Residents plan with a different chunk scope from players. Project the same
// physical rig onto both maps without advancing the job a second time.
export function withFreightCollision(ground: CollisionMap, vehicle: Freight | null): CollisionMap {
  if (!vehicle) return ground;
  return { ...ground, obstacles: [...(ground.obstacles ?? []), ...freightBody(vehicle, ground)] };
}

export * from "./warehouse.js";
export * from "./freight-transport.js";
