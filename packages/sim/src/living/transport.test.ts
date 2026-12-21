import { describe, expect, it } from "vitest";
import { bootstrapContentRegistry } from "../content/bootstrap-registry.js";
import { runtimeMaxStack } from "../content/runtime.js";
import { runtimeStoredStackCodec } from "../sparse-containers.js";
import type { ShipCargo } from "../ship-cargo.js";
import { TOPSIDE_SPACE_ID } from "../spaces.js";
import { TILE_SIZE_FIXED } from "../state.js";
import { parked, type Freight } from "./freight.js";
import {
  cancelCommercialShipment,
  DEFAULT_FREIGHT_PORTS,
  dispatchShipmentByCart,
  loadLotIntoShipCargo,
  loadShipmentToShip,
  recallShipmentToOrigin,
  recoverCommercialShipment,
  reserveCommercialShipment,
  stepCommercialCart,
  unloadShipmentToDepot,
} from "./transport.js";
import {
  createWarehouse,
  depositWarehouseStock,
  setWarehouseBlocked,
  warehouseOccupancy,
  warehouseOwnerStock,
} from "./warehouse.js";

const registry = bootstrapContentRegistry();
const codec = runtimeStoredStackCodec(registry);
const appleMax = runtimeMaxStack(registry, "apple")!;

const willowQuay = DEFAULT_FREIGHT_PORTS["willowharbour:freight_quay"]!;
const orchardQuay = DEFAULT_FREIGHT_PORTS["orchard:quay"]!;

function atTile(tileX: number, tileY: number) {
  return {
    spaceId: TOPSIDE_SPACE_ID,
    x: (tileX + 0.5) * TILE_SIZE_FIXED,
    y: (tileY + 0.5) * TILE_SIZE_FIXED,
  };
}

function roundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("commercial freight transport sim", () => {
  it("completes warehouse -> cart -> quay -> ship hold -> receiving depot with replay safety", () => {
    let origin = createWarehouse({
      id: "willowharbour:stable_warehouse",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "warehouse",
      capacity: 40,
      initialStock: [{ ownerId: "biz:willow-orchard", itemKind: "apple", quantity: 12 }],
    });
    let quay = createWarehouse({
      id: "willowharbour:freight_quay",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "quay",
      capacity: 20,
    });
    let depot = createWarehouse({
      id: "orchard:receiving_depot",
      townId: "orchard",
      ownerId: "municipality",
      role: "depot",
      capacity: 20,
    });

    // Step 1: Reserve 10 apples with destination capacity hold.
    const reserved = reserveCommercialShipment(origin, depot, {
      requestId: "req-reserve-1",
      lotId: "lot-comm-01",
      ownerId: "biz:willow-orchard",
      carrierId: "carrier:captain-fin",
      itemKind: "apple",
      quantity: 10,
      originTownId: "willowharbour",
      originWarehouseId: origin.id,
      originQuayId: quay.id,
      destinationTownId: "orchard",
      destinationDepotId: depot.id,
      destinationQuayId: orchardQuay.quayId,
      reserveDestinationCapacity: true,
      tick: 10,
    });
    let shipment = roundTrip(reserved.shipment);
    origin = roundTrip(reserved.originWarehouse);
    depot = roundTrip(reserved.destinationDepot);
    expect(shipment.status).toBe("reserved_at_warehouse");
    expect(warehouseOwnerStock(origin, "biz:willow-orchard", "apple")).toEqual({
      available: 2,
      reserved: 10,
      total: 12,
    });
    expect(warehouseOccupancy(depot).inboundHeld).toBe(10);

    // Step 2: Dispatch cart from origin warehouse to Willowharbour freight quay.
    const dispatched = dispatchShipmentByCart(shipment, origin, parked, {
      requestId: "req-dispatch-1",
      tick: 11,
    });
    expect(dispatched.applied).toBe(true);
    shipment = roundTrip(dispatched.shipment);
    origin = roundTrip(dispatched.originWarehouse);
    let vehicle: Freight = roundTrip(dispatched.vehicle);

    // Replaying dispatch after reconnect is a no-op.
    expect(
      dispatchShipmentByCart(shipment, origin, vehicle, {
        requestId: "req-dispatch-1",
        tick: 12,
      }).applied,
    ).toBe(false);

    // Step cart to quay with a mid-route roadblock and JSON round-trip.
    let tick = 11;
    let sawRoadblock = false;
    for (let i = 0; i < 3000 && shipment.status === "cart_in_transit"; i++) {
      tick++;
      const blockRoad = tick === 80;
      const stepped = stepCommercialCart(
        shipment,
        vehicle,
        origin,
        quay,
        depot,
        tick,
        () => (blockRoad ? "road" : undefined),
      );
      if (blockRoad) {
        expect(stepped.vehicle.state.obstruction).toBe("road");
        expect(stepped.vehicle.state.progress).toBe(vehicle.state.progress);
        sawRoadblock = true;
      }
      shipment = roundTrip(stepped.shipment);
      vehicle = roundTrip(stepped.vehicle);
      origin = roundTrip(stepped.originWarehouse);
      quay = roundTrip(stepped.quayWarehouse);
      depot = roundTrip(stepped.destinationDepot);
    }
    expect(sawRoadblock).toBe(true);
    expect(shipment.status).toBe("staged_at_quay");
    expect(shipment.cartPackingReceipt).toMatchObject({ quantity: 10, item: "apple" });
    expect(shipment.cartQuayReceipt).toMatchObject({ quantity: 10, item: "apple" });
    expect(warehouseOwnerStock(quay, "biz:willow-orchard", "apple")).toEqual({
      available: 0,
      reserved: 10,
      total: 10,
    });
    expect(warehouseOccupancy(origin).returnHeld).toBe(0);

    // Step 3: Transfer staged lot into ship storage (preserving existing plank stack).
    let hold: ShipCargo = {
      id: 77n,
      boatId: 101n,
      capacity: 16,
      cells: [{ index: 0, itemKind: "plank", quantity: 5, durability: 0, lit: true }],
    };

    // Out of port reach and unauthorized actor are rejected cleanly.
    expect(() =>
      loadShipmentToShip(
        shipment,
        quay,
        hold,
        atTile(250, 400),
        willowQuay,
        codec,
        appleMax,
        { requestId: "req-load-far", actorId: "carrier:captain-fin", tick: tick + 1 },
      ),
    ).toThrow("vessel_out_of_port_reach");
    expect(() =>
      loadShipmentToShip(
        shipment,
        quay,
        hold,
        atTile(221, 400),
        willowQuay,
        codec,
        appleMax,
        { requestId: "req-load-thief", actorId: "stranger", tick: tick + 1 },
      ),
    ).toThrow("freight_unauthorized");

    const loaded = loadShipmentToShip(
      shipment,
      quay,
      hold,
      atTile(221, 400),
      willowQuay,
      codec,
      appleMax,
      { requestId: "req-load-1", actorId: "carrier:captain-fin", tick: ++tick },
    );
    expect(loaded.applied).toBe(true);
    expect(loaded.cells).not.toBeNull();
    hold = { ...hold, cells: loaded.cells! };
    shipment = roundTrip(loaded.shipment);
    quay = roundTrip(loaded.quayWarehouse);
    expect(shipment.status).toBe("aboard_ship");
    expect(warehouseOccupancy(quay).physical).toBe(0);
    expect(hold.cells).toEqual([
      expect.objectContaining({ index: 0, itemKind: "plank", quantity: 5 }),
      expect.objectContaining({ index: 1, itemKind: "apple", quantity: 10 }),
    ]);

    // Replay of ship load after reconnect does not double-load.
    const loadReplay = loadShipmentToShip(
      shipment,
      quay,
      hold,
      atTile(221, 400),
      willowQuay,
      codec,
      appleMax,
      { requestId: "req-load-1", actorId: "carrier:captain-fin", tick: ++tick },
    );
    expect(loadReplay.applied).toBe(false);
    expect(loadReplay.cells).toBeNull();

    // Step 4: Sail to Orchard Island receiving depot. Blocked depot holds cargo on ship.
    depot = setWarehouseBlocked(depot, true);
    expect(() =>
      unloadShipmentToDepot(
        shipment,
        depot,
        hold,
        atTile(445, 291),
        orchardQuay,
        codec,
        { requestId: "req-unload-blocked", actorId: "carrier:captain-fin", tick: ++tick },
      ),
    ).toThrow("destination_blocked");
    expect(hold.cells).toHaveLength(2);

    // Unblock and unload -> exact single receipt, unrelated planks preserved in hold.
    depot = setWarehouseBlocked(depot, false);
    const unloaded = unloadShipmentToDepot(
      shipment,
      depot,
      hold,
      atTile(445, 291),
      orchardQuay,
      codec,
      { requestId: "req-unload-1", actorId: "carrier:captain-fin", tick: ++tick },
    );
    expect(unloaded.applied).toBe(true);
    hold = { ...hold, cells: unloaded.cells! };
    shipment = roundTrip(unloaded.shipment);
    depot = roundTrip(unloaded.destinationDepot);
    expect(shipment.status).toBe("delivered");
    expect(unloaded.receipt).toMatchObject({
      lotId: "lot-comm-01",
      ownerId: "biz:willow-orchard",
      carrierId: "carrier:captain-fin",
      itemKind: "apple",
      quantity: 10,
      boatId: "101",
      holdId: "77",
      destinationDepotId: "orchard:receiving_depot",
    });
    expect(hold.cells).toEqual([
      expect.objectContaining({ index: 0, itemKind: "plank", quantity: 5 }),
    ]);
    expect(warehouseOwnerStock(depot, "biz:willow-orchard", "apple")).toEqual({
      available: 10,
      reserved: 0,
      total: 10,
    });
    expect(warehouseOccupancy(depot).inboundHeld).toBe(0);

    // Replay after reconnect (same requestId AND new requestId) emits no duplicate receipt.
    const replaySame = unloadShipmentToDepot(
      shipment,
      depot,
      hold,
      atTile(445, 291),
      orchardQuay,
      codec,
      { requestId: "req-unload-1", actorId: "carrier:captain-fin", tick: ++tick },
    );
    expect(replaySame.applied).toBe(false);
    expect(replaySame.receipt).toEqual(unloaded.receipt);

    const replayNew = unloadShipmentToDepot(
      shipment,
      depot,
      hold,
      atTile(445, 291),
      orchardQuay,
      codec,
      { requestId: "req-unload-reconnect", actorId: "carrier:captain-fin", tick: ++tick },
    );
    expect(replayNew.applied).toBe(false);
    expect(replayNew.receipt).toEqual(unloaded.receipt);
    expect(warehouseOwnerStock(depot, "biz:willow-orchard", "apple").available).toBe(10);
  });

  it("rejects full ship holds and full receiving depots, and supports recall and recovery", () => {
    const fullHold: ShipCargo = {
      id: 12n,
      boatId: 102n,
      capacity: 1,
      cells: [{ index: 0, itemKind: "plank", quantity: 1, durability: 0, lit: true }],
    };
    expect(() =>
      loadLotIntoShipCargo(fullHold, "apple", 2, codec, appleMax),
    ).toThrow("ship_hold_full");

    let origin = createWarehouse({
      id: "willowharbour:stable_warehouse",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "warehouse",
      capacity: 10,
      initialStock: [{ ownerId: "biz:orchard", itemKind: "apple", quantity: 5 }],
    });
    let quay = createWarehouse({
      id: "willowharbour:freight_quay",
      townId: "willowharbour",
      ownerId: "municipality",
      role: "quay",
      capacity: 10,
    });
    let depot = createWarehouse({
      id: "orchard:receiving_depot",
      townId: "orchard",
      ownerId: "municipality",
      role: "depot",
      capacity: 4,
    });

    // Reserve without destination hold so depot can fill up mid-voyage.
    const res = reserveCommercialShipment(origin, depot, {
      requestId: "r-full-test",
      lotId: "lot-full-01",
      ownerId: "biz:orchard",
      itemKind: "apple",
      quantity: 5,
      originTownId: "willowharbour",
      originWarehouseId: origin.id,
      originQuayId: quay.id,
      destinationTownId: "orchard",
      destinationDepotId: depot.id,
      destinationQuayId: orchardQuay.quayId,
      reserveDestinationCapacity: false,
      tick: 1,
    });
    let shipment = res.shipment;
    origin = res.originWarehouse;

    const disp = dispatchShipmentByCart(shipment, origin, parked, {
      requestId: "d-full-test",
      tick: 2,
    });
    shipment = disp.shipment;
    origin = disp.originWarehouse;
    let vehicle = disp.vehicle;
    let tick = 2;
    while (shipment.status === "cart_in_transit") {
      tick++;
      const s = stepCommercialCart(shipment, vehicle, origin, quay, depot, tick, () => undefined);
      shipment = s.shipment;
      vehicle = s.vehicle;
      origin = s.originWarehouse;
      quay = s.quayWarehouse;
      depot = s.destinationDepot;
    }

    let hold: ShipCargo = { id: 88n, boatId: 108n, capacity: 8, cells: [] };
    const loaded = loadShipmentToShip(
      shipment,
      quay,
      hold,
      atTile(221, 400),
      willowQuay,
      codec,
      appleMax,
      { requestId: "l-full-test", actorId: "biz:orchard", tick: ++tick },
    );
    shipment = loaded.shipment;
    quay = loaded.quayWarehouse;
    hold = { ...hold, cells: loaded.cells! };

    // Destination depot only holds 4 units -> unload rejects cleanly while ship keeps all 5.
    expect(() =>
      unloadShipmentToDepot(shipment, depot, hold, atTile(445, 291), orchardQuay, codec, {
        requestId: "u-full-fail",
        actorId: "biz:orchard",
        tick: ++tick,
      }),
    ).toThrow("destination_full");
    expect(hold.cells).toEqual([
      expect.objectContaining({ itemKind: "apple", quantity: 5 }),
    ]);

    // Direct cancel while aboard ship is rejected; recall at origin quay returns stock safely.
    expect(() =>
      cancelCommercialShipment(shipment, origin, quay, depot, vehicle, {
        requestId: "c-aboard",
        actorId: "biz:orchard",
        tick: ++tick,
      }),
    ).toThrow("cargo_aboard_ship");

    const recalled = recallShipmentToOrigin(
      shipment,
      quay,
      depot,
      hold,
      atTile(221, 400),
      willowQuay,
      codec,
      { requestId: "rec-origin-1", actorId: "biz:orchard", tick: ++tick },
    );
    expect(recalled.applied).toBe(true);
    expect(recalled.shipment.status).toBe("cancelled");
    expect(recalled.shipment.receipt).toBeNull();
    expect(recalled.cells).toEqual([]);
    expect(warehouseOwnerStock(recalled.quayWarehouse, "biz:orchard", "apple").available).toBe(5);

    // Vessel loss recovery path emits exactly one recovery receipt and releases inbound hold.
    depot = depositWarehouseStock(
      createWarehouse({
        id: "orchard:receiving_depot",
        townId: "orchard",
        ownerId: "municipality",
        role: "depot",
        capacity: 10,
      }),
      {
        requestId: "seed-1",
        ownerId: "other",
        itemKind: "pear",
        quantity: 2,
        tick: 1,
      },
    ).warehouse;
    const heldShip = {
      ...shipment,
      lotId: "lot-sink-01",
      status: "aboard_ship" as const,
      boatId: "108",
      holdId: "88",
      requests: [],
    };
    const rec1 = recoverCommercialShipment(heldShip, depot, {
      requestId: "sink-1",
      reason: "vessel_sunk",
      tick: tick + 5,
    });
    expect(rec1.applied).toBe(true);
    expect(rec1.shipment.status).toBe("recovered");
    expect(rec1.recovery).toMatchObject({
      lotId: "lot-sink-01",
      quantity: 5,
      reason: "vessel_sunk",
    });
    const rec2 = recoverCommercialShipment(rec1.shipment, rec1.destinationDepot, {
      requestId: "sink-1",
      reason: "vessel_sunk",
      tick: tick + 6,
    });
    expect(rec2.applied).toBe(false);
    expect(rec2.recovery).toEqual(rec1.recovery);
  });
});
