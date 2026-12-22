import { existsSync, readFileSync } from "node:fs";
import { Identity } from "spacetimedb";
import { describe, expect, it, vi } from "vitest";
import {
  bootstrapContentRegistry,
  parseMapDocumentV3,
  TILE_SIZE_FIXED,
  TOPSIDE_SPACE_ID,
  type CollisionMap,
} from "@orchard/sim";
import {
  DEFAULT_FREIGHT_PORTS,
  roads,
  vesselAtPort,
} from "@orchard/sim/living/freight";
import { surveyCart } from "../../sim/src/living/survey.js";
import { cartRoad } from "../../../scripts/willow-cart.js";
import {
  createBusinessFreightService,
  depositToWarehouse,
  ensureWarehouse,
  moveFreight,
  readCommercialReceipt,
  readCommercialShipment,
  readFreightReceipt,
  reserveFreight,
  setWarehouseAccess,
  vehicleAt,
  warehouseStockSummary,
  WILLOWHARBOUR_COMMERCIAL_DEFAULTS,
  type CommercialFreightDb,
  type FreightVessel,
} from "./freight.js";
import { ensureShipHold, pilotHold } from "./ship-cargo.js";
import { checkManifest, freightAction, recoverManifest, shipmentNotice } from "./player-freight.js";

vi.mock("spacetimedb/server", () => ({ SenderError: Error }));

const registry = bootstrapContentRegistry();
const owner = Identity.fromString("a".repeat(64));
const stranger = Identity.fromString("b".repeat(64));

type HoldRow = NonNullable<
  ReturnType<CommercialFreightDb["ship_hold"]["boatId"]["find"]>
>;

function makeWorldFixture() {
  const willowCart = new Map<number, { id: number; motion: string; item: string; quantity: number }>();
  const freightLot = new Map<string, { id: string; ledger: string }>();
  const shipHolds = new Map<bigint, HoldRow>();
  let nextHoldId = 10n;
  let authorityTick = 10n;
  const overflowRows: unknown[] = [];
  const retryDeletes = vi.fn();

  const db = {
    willow_cart: {
      insert: (row: { id: number; motion: string; item: string; quantity: number }) =>
        willowCart.set(row.id, { ...row }),
      id: {
        find: (id: number) => {
          const row = willowCart.get(id);
          return row ? { ...row } : null;
        },
        update: (row: { id: number; motion: string; item: string; quantity: number }) =>
          willowCart.set(row.id, { ...row }),
      },
    },
    freight_lot: {
      insert: (row: { id: string; ledger: string }) => freightLot.set(row.id, { ...row }),
      iter: () => [...freightLot.values()].map((r) => ({ ...r })),
      id: {
        find: (id: string) => {
          const row = freightLot.get(id);
          return row ? { ...row } : null;
        },
        update: (row: { id: string; ledger: string }) => freightLot.set(row.id, { ...row }),
      },
    },
    ship_hold: {
      boatId: {
        find: (boatId: bigint) =>
          [...shipHolds.values()].find((r) => r.boatId === boatId) ?? null,
      },
      insert: (row: HoldRow) => {
        const id = ++nextHoldId;
        shipHolds.set(id, { ...row, id, cells: row.cells.map((c) => ({ ...c })) });
      },
      id: {
        find: (id: bigint) => shipHolds.get(id) ?? null,
        update: (row: HoldRow) =>
          shipHolds.set(row.id, { ...row, cells: row.cells.map((c) => ({ ...c })) }),
        delete: (id: bigint) => shipHolds.delete(id),
      },
    },
    inventory_overflow: {
      insert: (row: unknown) => overflowRows.push(row),
    },
    inventory_overflow_retry: {
      identity: {
        find: () => ({}),
        delete: retryDeletes,
      },
    },
    world_clock: {
      id: {
        find: () => ({ authorityTick }),
      },
    },
  } as unknown as CommercialFreightDb;

  const ctx = { db } as unknown as Parameters<typeof vehicleAt>[0];
  const ground = {
    width: 240,
    height: 480,
    blocked: new Uint8Array(240 * 480),
  } as CollisionMap;
  let roadClosed = false;
  const runtime = {
    staticView: { biomeAt: () => (roadClosed ? "water" : "paving") },
  } as unknown as Parameters<typeof moveFreight>[4];

  const stepWorld = (tick: number, npcs: { x: number; y: number }[] = []) => {
    authorityTick = BigInt(tick);
    return moveFreight(ctx, vehicleAt(ctx), tick, ground, runtime, [], npcs);
  };

  // Seed default Willowharbour -> Orchard warehouses and park cart.
  ensureWarehouse(db, {
    id: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
    townId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originTownId,
    ownerId: "municipality",
    role: "warehouse",
    capacity: 64,
  });
  ensureWarehouse(db, {
    id: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId,
    townId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originTownId,
    ownerId: "municipality",
    role: "quay",
    capacity: 32,
  });
  ensureWarehouse(db, {
    id: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
    townId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardTownId,
    ownerId: "municipality",
    role: "depot",
    capacity: 32,
  });
  stepWorld(1);

  return {
    db,
    ctx,
    stepWorld,
    setRoadClosed: (closed: boolean) => {
      roadClosed = closed;
    },
    setTick: (t: number) => {
      authorityTick = BigInt(t);
    },
    overflowRows,
    retryDeletes,
  };
}

function makeBoat(
  id: bigint,
  tileX: number,
  tileY: number,
  rider: Identity | undefined = owner,
  health = 3,
): FreightVessel {
  return {
    id,
    kind: "orchard_sloop",
    health,
    x: (tileX + 0.5) * TILE_SIZE_FIXED,
    y: (tileY + 0.5) * TILE_SIZE_FIXED,
    spaceId: TOPSIDE_SPACE_ID,
    rider,
  };
}

describe("authoritative commercial freight journey", () => {
  it("accepts the Orchard sea berth and excludes the inland ferry and offshore water", () => {
    const port = DEFAULT_FREIGHT_PORTS["orchard:quay"]!;
    expect(vesselAtPort(makeBoat(1n, 445, 291), port)).toBe(true);
    expect(vesselAtPort(makeBoat(1n, 407, 317), port)).toBe(false);
    expect(vesselAtPort(makeBoat(1n, 447, 291), port)).toBe(false);
  });


  it("moves a business lot from warehouse by cart to quay, into ship storage, and into receiving depot while keeping legacy donations working", () => {
    const f = makeWorldFixture();
    const service = createBusinessFreightService(f.db, registry);

    // Stock the origin warehouse for a business.
    depositToWarehouse(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId, {
      requestId: "stock-1",
      ownerId: "biz:willow-press",
      itemKind: "apple",
      quantity: 16,
      tick: 5,
    });

    // Launch an orchard_sloop owned by owner with pre-existing cargo.
    const sloopId = 201n;
    ensureShipHold(f.db, sloopId, "orchard_sloop", owner);
    const initialHold = pilotHold(f.db, owner, makeBoat(sloopId, 221, 400))!;
    f.db.ship_hold.id.update({
      ...initialHold,
      cells: [{ index: 0, itemKind: "plank", quantity: 3, durability: 0, lit: true }],
    });

    // Reserve and dispatch 10 apples via the business API.
    const order = {
      requestId: "biz-order-1",
      lotId: "lot-willow-orchard-1",
      ownerId: "biz:willow-press",
      carrierId: "pilot:owner-a",
      itemKind: "apple",
      quantity: 10,
      originTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originTownId,
      originWarehouseId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
      originQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId,
      destinationTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardTownId,
      destinationDepotId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
      destinationQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardQuayId,
      reserveDestinationCapacity: true,
      tick: 10,
    };
    const started = service.reserveAndDispatch(order);
    expect(started.applied).toBe(true);
    expect(started.shipment.status).toBe("cart_in_transit");

    // Reconnect replay of the dispatch request returns existing shipment without double reserving.
    const replayedStart = service.reserveAndDispatch(order);
    expect(replayedStart.applied).toBe(false);
    expect(replayedStart.shipment.lotId).toBe("lot-willow-orchard-1");

    // Inject a blocked road and a blocked quay during cart transit.
    let tick = 10;
    f.setRoadClosed(true);
    f.stepWorld(++tick);
    expect(vehicleAt(f.ctx)?.state.obstruction).toBe("road");
    f.setRoadClosed(false);

    setWarehouseAccess(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId, true);
    let sawQuayHold = false;
    for (let i = 0; i < 2000; i++) {
      f.stepWorld(++tick);
      if (vehicleAt(f.ctx)?.leg === 1 && vehicleAt(f.ctx)?.state.obstruction === "depot") {
        sawQuayHold = true;
        break;
      }
    }
    expect(sawQuayHold).toBe(true);
    expect(service.getShipment("lot-willow-orchard-1")?.status).toBe("cart_in_transit");

    // Unblock quay so cart finishes staging the lot and begins returning empty.
    setWarehouseAccess(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId, false);
    f.stepWorld(++tick);
    expect(service.getShipment("lot-willow-orchard-1")?.status).toBe("staged_at_quay");

    // Guest boarding owner's boat cannot load cargo (`pilotHold` rejects).
    expect(() =>
      service.loadAboardShip({
        requestId: "load-guest",
        lotId: "lot-willow-orchard-1",
        actor: stranger,
        actorId: "pilot:owner-a",
        boat: makeBoat(sloopId, 221, 400, stranger),
        tick: ++tick,
      }),
    ).toThrow("cargo_unavailable");

    // Authorized pilot loads lot into sloop hold while berthed at Willowharbour quay.
    const loaded = service.loadAboardShip({
      requestId: "load-1",
      lotId: "lot-willow-orchard-1",
      actor: owner,
      actorId: "pilot:owner-a",
      boat: makeBoat(sloopId, 221, 400, owner),
      tick: ++tick,
    });
    expect(loaded.applied).toBe(true);
    expect(loaded.shipment.status).toBe("aboard_ship");
    expect(pilotHold(f.db, owner, makeBoat(sloopId, 221, 400, owner))?.cells).toEqual([
      expect.objectContaining({ index: 0, itemKind: "plank", quantity: 3 }),
      expect.objectContaining({ index: 1, itemKind: "apple", quantity: 10 }),
    ]);

    // Meanwhile the empty cart finishes returning to stable without disturbing the shipment.
    for (let i = 0; i < 2500 && vehicleAt(f.ctx)?.stage !== "idle"; i++) {
      f.stepWorld(++tick);
    }
    expect(vehicleAt(f.ctx)?.stage).toBe("idle");

    // Sail to Orchard Island dock and unload into receiving depot.
    const unloaded = service.unloadAtDepot({
      requestId: "unload-1",
      lotId: "lot-willow-orchard-1",
      actor: owner,
      actorId: "pilot:owner-a",
      boat: makeBoat(sloopId, 445, 291, owner),
      tick: ++tick,
    });
    expect(unloaded.applied).toBe(true);
    expect(unloaded.receipt).toMatchObject({
      lotId: "lot-willow-orchard-1",
      ownerId: "biz:willow-press",
      carrierId: "pilot:owner-a",
      itemKind: "apple",
      quantity: 10,
      destinationDepotId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
    });
    expect(readCommercialReceipt(f.db, "lot-willow-orchard-1")).toEqual(unloaded.receipt);

    // Replay unload after reconnect emits no duplicate receipt or stock.
    const replayUnload = service.unloadAtDepot({
      requestId: "unload-1",
      lotId: "lot-willow-orchard-1",
      actor: owner,
      actorId: "pilot:owner-a",
      boat: makeBoat(sloopId, 445, 291, owner),
      tick: ++tick,
    });
    expect(replayUnload.applied).toBe(false);
    expect(replayUnload.receipt).toEqual(unloaded.receipt);

    // Check conservation across origin warehouse, quay, ship hold, and receiving depot.
    expect(
      warehouseStockSummary(
        f.db,
        WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
        "biz:willow-press",
        "apple",
      ).ownerStock,
    ).toEqual({ available: 6, reserved: 0, total: 6 });
    expect(
      warehouseStockSummary(
        f.db,
        WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
        "biz:willow-press",
        "apple",
      ).ownerStock,
    ).toEqual({ available: 10, reserved: 0, total: 10 });
    expect(pilotHold(f.db, owner, makeBoat(sloopId, 445, 291, owner))?.cells).toEqual([
      expect.objectContaining({ index: 0, itemKind: "plank", quantity: 3 }),
    ]);

    // Existing legacy donateWillowApples route still works on the same cart & DB!
    f.setTick(++tick);
    const debit = vi.fn();
    const legacyJob = {
      townId: "willowharbour",
      jobId: "legacy-1/packing",
      lotId: "legacy-1",
      fromId: "stable",
      toId: "packing",
    };
    reserveFreight(f.ctx, legacyJob, "apple", 2, debit);
    for (let i = 0; i < 3000 && vehicleAt(f.ctx)?.stage !== "idle"; i++) {
      f.stepWorld(++tick);
    }
    expect(vehicleAt(f.ctx)?.stage).toBe("idle");
    expect(readFreightReceipt(f.ctx, legacyJob)).toMatchObject({ quantity: 2, wage: 0 });
    expect(
      readFreightReceipt(f.ctx, {
        ...legacyJob,
        jobId: "legacy-1/packing/freight",
        fromId: "packing",
        toId: "freight",
      }),
    ).toMatchObject({ quantity: 2, item: "apple" });
    expect(debit).toHaveBeenCalledExactlyOnceWith("apple", 2);
  });

  it("handles mid-cart cancellation return and vessel-loss recovery without duplicates", () => {
    const f = makeWorldFixture();
    const service = createBusinessFreightService(f.db, registry);

    depositToWarehouse(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId, {
      requestId: "stock-cancel",
      ownerId: "biz:cooper",
      itemKind: "apple",
      quantity: 8,
      tick: 5,
    });

    // Shipment A: cancel while carrying on leg 0 -> cart reverses back to origin warehouse.
    service.reserveAndDispatch({
      requestId: "req-a",
      lotId: "lot-cancel-cart",
      ownerId: "biz:cooper",
      itemKind: "apple",
      quantity: 3,
      originTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originTownId,
      originWarehouseId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
      originQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId,
      destinationTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardTownId,
      destinationDepotId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
      destinationQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardQuayId,
      reserveDestinationCapacity: true,
      tick: 10,
    });
    let tick = 10;
    for (let i = 0; i < 50; i++) f.stepWorld(++tick);
    const cancelled = service.cancel({
      requestId: "cancel-a",
      lotId: "lot-cancel-cart",
      actorId: "biz:cooper",
      tick: ++tick,
    });
    expect(cancelled.applied).toBe(true);
    expect(cancelled.shipment.status).toBe("returning_by_cart");

    for (let i = 0; i < 1000 && vehicleAt(f.ctx)?.stage !== "idle"; i++) {
      f.stepWorld(++tick);
    }
    expect(readCommercialShipment(f.db, "lot-cancel-cart")?.status).toBe("cancelled");
    expect(
      warehouseStockSummary(
        f.db,
        WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
        "biz:cooper",
        "apple",
      ).ownerStock,
    ).toEqual({ available: 8, reserved: 0, total: 8 });
    expect(
      warehouseStockSummary(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId).occupancy
        .inboundHeld,
    ).toBe(0);

    // Shipment B: loaded onto ship, then vessel sinks -> recoverShipFreightOnVesselLoss
    // recovers once into inventory_overflow and releases destination inbound hold.
    const sloopId = 305n;
    ensureShipHold(f.db, sloopId, "orchard_sloop", owner);
    service.reserveAndDispatch({
      requestId: "req-b",
      lotId: "lot-sink-ship",
      ownerId: "biz:cooper",
      itemKind: "apple",
      quantity: 5,
      originTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originTownId,
      originWarehouseId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originWarehouseId,
      originQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.originQuayId,
      destinationTownId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardTownId,
      destinationDepotId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId,
      destinationQuayId: WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardQuayId,
      reserveDestinationCapacity: true,
      tick: ++tick,
    });
    while (service.getShipment("lot-sink-ship")?.status === "cart_in_transit") {
      f.stepWorld(++tick);
    }
    service.loadAboardShip({
      requestId: "load-b",
      lotId: "lot-sink-ship",
      actor: owner,
      actorId: "biz:cooper",
      boat: makeBoat(sloopId, 221, 400, owner),
      tick: ++tick,
    });
    expect(
      warehouseStockSummary(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId).occupancy
        .inboundHeld,
    ).toBe(5);

    const rec1 = service.recoverVessel({
      requestId: "sink-b",
      boatId: sloopId,
      reason: "storm_sinking",
      tick: ++tick,
    });
    const rec2 = service.recoverVessel({
      requestId: "sink-b",
      boatId: sloopId,
      reason: "storm_sinking",
      tick: tick + 1,
    });
    expect(rec1.recoveries).toHaveLength(1);
    expect(rec2.recoveries).toEqual(rec1.recoveries);
    expect(service.getShipment("lot-sink-ship")?.status).toBe("recovered");
    expect(f.overflowRows).toEqual([
      expect.objectContaining({ identity: owner, itemKind: "apple", quantity: 5 }),
    ]);
    expect(f.retryDeletes).toHaveBeenCalledTimes(1);
    expect(
      warehouseStockSummary(f.db, WILLOWHARBOUR_COMMERCIAL_DEFAULTS.orchardDepotId).occupancy
        .inboundHeld,
    ).toBe(0);
  });

  const archivePath =
    "/home/toby/.local/state/orchard-release/20261218-bca1d920/readback/live-map.json";
  it.runIf(existsSync(archivePath))(
    "aligns surveyed cart lanes and freight port berths with archived live-map.json",
    () => {
      const map = parseMapDocumentV3(readFileSync(archivePath, "utf8"));
      const road = cartRoad(map);
      const leg0 = surveyCart(roads[0].via, road);
      const leg1 = surveyCart(roads[1].via, road);
      expect(leg0.status).toBe("delivered");
      expect(leg1.status).toBe("delivered");
      expect(leg1.unload?.load).toEqual(
        DEFAULT_FREIGHT_PORTS["willowharbour:freight_quay"]!.cartUnloadTile,
      );
      expect(
        vesselAtPort(makeBoat(1n, 221, 400), DEFAULT_FREIGHT_PORTS["willowharbour:freight_quay"]!),
      ).toBe(true);
      expect(
        vesselAtPort(makeBoat(1n, 445, 291), DEFAULT_FREIGHT_PORTS["orchard:quay"]!),
      ).toBe(true);
      expect(
        vesselAtPort(makeBoat(1n, 641, 207), DEFAULT_FREIGHT_PORTS["cinderwake:quay"]!),
      ).toBe(true);
    },
  );
});


it.each(['orchard','cinderwake'])('ships a private player lot to %s and prevents duplicate withdrawal', (destination)=>{
  const f=makeWorldFixture();
  let bag=2;
  const delivered:number[]=[];
  const access={
    delivered:(quantity:number)=>{delivered.push(quantity);},
    atStable:()=>true, atPort:()=>false, boat:null as FreightVessel|null,
    take:(_item:string,count:number)=>{bag-=count;},
    give:(_item:string,count:number)=>{bag+=count;return true;},
  };
  function act(action:string,expectedLot=shipmentNotice(f.db,owner)[0]?.lotId??''){
    freightAction(f.db,registry,owner,{action,expectedLot},access);
  }
  act(destination);
  expect(bag).toBe(0);
  expect(()=>act(destination,'')).toThrow('Shipment changed');
  expect(shipmentNotice(f.db,stranger)).toEqual([]);
  for(let i=2;i<2200 && shipmentNotice(f.db,owner)[0]?.status!=='staged_at_quay';i++) f.stepWorld(i);
  ensureShipHold(f.db,500n,'orchard_sloop',owner);
  access.boat=makeBoat(500n,221,400);
  act('load');
  expect(()=>checkManifest(f.db,owner,500n,[{itemKind:'apple',quantity:1}])).toThrow('Unload');
  checkManifest(f.db,owner,500n,[{itemKind:'apple',quantity:2}]);
  expect(()=>act('unload')).toThrow();
  if(destination==='cinderwake'){
    recoverManifest(f.db,500n,4000n);
    recoverManifest(f.db,500n,4001n);
    expect(shipmentNotice(f.db,owner)[0]?.status).toBe('recovered');
    expect(f.overflowRows).toMatchObject([{itemKind:'apple',quantity:2}]);
    expect(delivered).toEqual([]);
    return;
  }
  access.boat=makeBoat(500n,445,291);
  act('unload');
  expect(()=>act('unload')).toThrow();
  act('collect');
  expect(()=>act('collect')).toThrow();
  // Journeyman experience: once, for what reached the other port, not for taking it home.
  expect(delivered).toEqual([2]);
  expect(bag).toBe(2);
  expect(shipmentNotice(f.db,owner)[0]?.status).toBe('collected');
});
