import { describe, expect, it } from "vitest";
import {
  cancelWarehouseReservation,
  createWarehouse,
  depositWarehouseStock,
  dispatchReservedLot,
  receiveWarehouseLot,
  releaseInboundCapacity,
  releaseWarehouseReturnHold,
  reserveInboundCapacity,
  reserveWarehouseLot,
  returnLotToWarehouse,
  setWarehouseBlocked,
  stageReservedLot,
  warehouseOccupancy,
  warehouseOwnerStock,
} from "./warehouse.js";

describe("warehouse lot storage", () => {
  it("isolates per-owner stock, enforces capacity, and guarantees return slots", () => {
    let wh = createWarehouse({
      id: "willowharbour:stable_warehouse",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "warehouse",
      capacity: 10,
      initialStock: [
        { ownerId: "biz-orchard", itemKind: "apple", quantity: 4 },
        { ownerId: "biz-mill", itemKind: "apple", quantity: 3 },
      ],
    });
    expect(warehouseOccupancy(wh)).toEqual({
      capacity: 10,
      physical: 7,
      available: 7,
      reserved: 0,
      inboundHeld: 0,
      returnHeld: 0,
      free: 3,
    });

    // biz-mill cannot reserve biz-orchard's stock.
    expect(() =>
      reserveWarehouseLot(wh, {
        requestId: "r-steal",
        lotId: "lot-steal",
        ownerId: "biz-mill",
        itemKind: "apple",
        quantity: 4,
        tick: 1,
      }),
    ).toThrow("insufficient_stock");

    // Reserve 4 apples for biz-orchard and dispatch with return-slot guarantee.
    wh = reserveWarehouseLot(wh, {
      requestId: "r-1",
      lotId: "lot-1",
      ownerId: "biz-orchard",
      itemKind: "apple",
      quantity: 4,
      tick: 1,
    }).warehouse;
    expect(warehouseOwnerStock(wh, "biz-orchard", "apple")).toEqual({
      available: 0,
      reserved: 4,
      total: 4,
    });

    wh = dispatchReservedLot(wh, {
      requestId: "d-1",
      lotId: "lot-1",
      tick: 2,
      holdReturnSlot: true,
    }).warehouse;
    expect(warehouseOccupancy(wh)).toMatchObject({
      physical: 3,
      returnHeld: 4,
      free: 3,
    });

    // Filling the remaining 3 free slots still leaves room for lot-1 to return.
    wh = depositWarehouseStock(wh, {
      requestId: "dep-1",
      ownerId: "biz-mill",
      itemKind: "pear",
      quantity: 3,
      tick: 3,
    }).warehouse;
    expect(warehouseOccupancy(wh).free).toBe(0);
    expect(() =>
      depositWarehouseStock(wh, {
        requestId: "dep-overflow",
        ownerId: "biz-mill",
        itemKind: "pear",
        quantity: 1,
        tick: 4,
      }),
    ).toThrow("warehouse_full");

    // Cancelled lot returns cleanly into its guaranteed return slot.
    const ret = returnLotToWarehouse(wh, {
      requestId: "ret-1",
      lotId: "lot-1",
      ownerId: "biz-orchard",
      itemKind: "apple",
      quantity: 4,
      tick: 5,
    });
    expect(ret.applied).toBe(true);
    expect(warehouseOccupancy(ret.warehouse)).toEqual({
      capacity: 10,
      physical: 10,
      available: 10,
      reserved: 0,
      inboundHeld: 0,
      returnHeld: 0,
      free: 0,
    });
    expect(warehouseOwnerStock(ret.warehouse, "biz-orchard", "apple")).toEqual({
      available: 4,
      reserved: 0,
      total: 4,
    });

    // Replaying return is idempotent and never duplicates stock.
    const replay = returnLotToWarehouse(ret.warehouse, {
      requestId: "ret-1",
      lotId: "lot-1",
      ownerId: "biz-orchard",
      itemKind: "apple",
      quantity: 4,
      tick: 6,
    });
    expect(replay.applied).toBe(false);
    expect(replay.receipt).toEqual(ret.receipt);
    expect(warehouseOccupancy(replay.warehouse).physical).toBe(10);

    // Releasing return hold on a dispatched warehouse frees space for new deposits.
    const freed = releaseWarehouseReturnHold(wh, "lot-1");
    expect(warehouseOccupancy(freed)).toMatchObject({
      physical: 6,
      returnHeld: 0,
      free: 4,
    });
  });

  it("handles blocked depots, inbound capacity holds, cancellation, and duplicate receipts", () => {
    let depot = createWarehouse({
      id: "orchard:receiving_depot",
      townId: "orchard",
      ownerId: "municipality",
      role: "depot",
      capacity: 6,
    });

    // Reserve inbound space for lot-A (4 units).
    depot = reserveInboundCapacity(depot, {
      requestId: "hold-a",
      lotId: "lot-a",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 4,
      tick: 10,
    }).warehouse;
    expect(warehouseOccupancy(depot)).toMatchObject({ inboundHeld: 4, free: 2 });

    // Cannot deposit 3 unrelated units while 4 are held inbound.
    expect(() =>
      depositWarehouseStock(depot, {
        requestId: "dep-too-big",
        ownerId: "biz-b",
        itemKind: "pear",
        quantity: 3,
        tick: 11,
      }),
    ).toThrow("warehouse_full");

    // Blocking depot prevents receiving without losing the inbound hold.
    depot = setWarehouseBlocked(depot, true);
    expect(() =>
      receiveWarehouseLot(depot, {
        requestId: "recv-a",
        lotId: "lot-a",
        ownerId: "biz-a",
        itemKind: "apple",
        quantity: 4,
        tick: 12,
      }),
    ).toThrow("destination_blocked");

    // Unblocking allows receiving once, consuming the inbound hold.
    depot = setWarehouseBlocked(depot, false);
    const first = receiveWarehouseLot(depot, {
      requestId: "recv-a",
      lotId: "lot-a",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 4,
      tick: 13,
    });
    expect(first.applied).toBe(true);
    expect(warehouseOccupancy(first.warehouse)).toMatchObject({
      physical: 4,
      inboundHeld: 0,
      free: 2,
    });

    // Replay with same requestId or new requestId for same lot emits no duplicate credit.
    const sameReq = receiveWarehouseLot(first.warehouse, {
      requestId: "recv-a",
      lotId: "lot-a",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 4,
      tick: 14,
    });
    expect(sameReq.applied).toBe(false);
    expect(sameReq.receipt).toEqual(first.receipt);

    const retryNewReq = receiveWarehouseLot(first.warehouse, {
      requestId: "recv-a-reconnect",
      lotId: "lot-a",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 4,
      tick: 15,
    });
    expect(retryNewReq.applied).toBe(false);
    expect(retryNewReq.receipt).toEqual(first.receipt);
    expect(warehouseOwnerStock(retryNewReq.warehouse, "biz-a", "apple").available).toBe(4);

    // Reusing requestId with different payload is rejected.
    expect(() =>
      receiveWarehouseLot(first.warehouse, {
        requestId: "recv-a",
        lotId: "lot-a",
        ownerId: "biz-a",
        itemKind: "pear",
        quantity: 4,
        tick: 16,
      }),
    ).toThrow("request_id_reused");

    // Staging + cancelling at a quay restores owner available stock and releases holds.
    let quay = createWarehouse({
      id: "willowharbour:freight_quay",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "quay",
      capacity: 6,
    });
    quay = stageReservedLot(quay, {
      requestId: "stage-b",
      lotId: "lot-b",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 3,
      tick: 20,
    }).warehouse;
    expect(warehouseOwnerStock(quay, "biz-a", "apple")).toEqual({
      available: 0,
      reserved: 3,
      total: 3,
    });
    quay = cancelWarehouseReservation(quay, {
      requestId: "cancel-b",
      lotId: "lot-b",
      tick: 21,
    }).warehouse;
    expect(warehouseOwnerStock(quay, "biz-a", "apple")).toEqual({
      available: 3,
      reserved: 0,
      total: 3,
    });

    // Releasing an inbound hold frees capacity cleanly.
    const held = reserveInboundCapacity(first.warehouse, {
      requestId: "hold-c",
      lotId: "lot-c",
      ownerId: "biz-a",
      itemKind: "apple",
      quantity: 2,
      tick: 22,
    }).warehouse;
    expect(warehouseOccupancy(held).free).toBe(0);
    expect(warehouseOccupancy(releaseInboundCapacity(held, "lot-c")).free).toBe(2);
  });
});
