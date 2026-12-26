import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  bootstrapContentRegistry,
  cargoAddress,
  dockTiles,
  wayOff,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  TILE_SIZE_FIXED,
  TOPSIDE_SPACE_ID,
  type CollisionMap,
  type Vec2Fixed,
} from '@orchard/sim';
import { DEFAULT_FREIGHT_PORTS, vesselAtPort } from '@orchard/sim/living/freight';
import {
  assembleChunkLiveIslandRuntime,
  composeChunkIslandCollision,
} from '../packages/world/src/content/chunk-authority-runtime.js';
import {
  connectWorld,
  loadMaterialized,
  subscribeChunkInputs,
  withTimeout,
  type WorldConnection,
} from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import {
  assertExactHoldCargo,
  assertOwnerPrivacyAndShipment,
  planSloopRouteToPort,
  planSloopTilePath,
  simplifySloopWaypoints,
  steeringDirectionToward,
  tileCenterFixed,
  tileOfFixed,
  type ShipHoldLike,
  type ShipmentNoticeLike,
} from './freight-voyage-helpers.js';

const port = Number(process.argv[2]);
const mapPath = process.argv[3]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535, 'Expected valid loopback port');
assert(typeof mapPath === 'string' && mapPath.length > 0, 'Expected local live-map.json path');

const target = {
  host: 'http://127.0.0.1:' + port,
  database: 'orchard-freight-voyage-' + port,
};
const registry = bootstrapContentRegistry();
const willowPort = DEFAULT_FREIGHT_PORTS['willowharbour:freight_quay']!;
const orchardPort = DEFAULT_FREIGHT_PORTS['orchard:quay']!;
const cinderwakePort = DEFAULT_FREIGHT_PORTS['cinderwake:quay']!;

const destination = process.argv[4] ?? 'cinderwake';
assert(destination === 'orchard' || destination === 'cinderwake');
const toOrchard = destination === 'orchard';
const receivingPort = toOrchard ? orchardPort : cinderwakePort;
const orchardMooring = tileCenterFixed(445, 291);

const clients: (WorldConnection | undefined)[] = [];
const pulses = new Map<number, NodeJS.Timeout>();
let voyageStarted = false;

function leave(i: number): void {
  clearInterval(pulses.get(i));
  pulses.delete(i);
  clients[i]?.connection.disconnect();
  clients[i] = undefined;
}

async function join(i: number): Promise<void> {
  const local = JSON.parse(readFileSync('identity-' + i + '.json', 'utf8')) as {
    identity: string;
    token: string;
  };
  const world = await connectWorld(target, local.token, 60_000);
  clients[i] = world;
  assert.equal(world.identityHex, local.identity);
  const { connection } = world;
  await connection.reducers.acknowledgeInventoryProtocol({
    version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  });
  pulses.set(
    i,
    setInterval(() => {
      void connection.reducers.heartbeat({ active: true }).catch((error) => {
        if (clients[i] === world && connection.isActive) throw error;
      });
    }, 5_000),
  );
  await withTimeout(
    `freight_voyage_subscription_${i}`,
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error(`subscription failed for client ${i}`)))
        .subscribe([
          tables.worldNpc.where((row) => row.kind.eq('orchard_sloop')),
          tables.playerPublic,
          tables.playerPosition,
          tables.ownWallet,
          tables.ownPlayerContainerCells,
          tables.ownShipHolds,
          tables.ownShipment,
          tables.willowCart,
          tables.worldClock,
          tables.worldEnvironment,
          tables.contentHead,
          tables.ownAdminMutationPreviews,
        ]);
    }),
    60_000,
  );
}

const client = (i: number): WorldConnection => {
  const world = clients[i];
  assert(world, `Client ${i} is not connected`);
  return world;
};
const db = (i: number) => client(i).connection.db;

function shipments(i: number): ShipmentNoticeLike[] {
  return [...db(i).ownShipment.iter()].map((row) => ({
    lotId: row.lotId,
    status: row.status,
    itemKind: row.itemKind,
    quantity: row.quantity,
    destination: row.destination,
    atQuay: row.atQuay,
  }));
}

function shipHolds(i: number): ShipHoldLike[] {
  return [...db(i).ownShipHolds.iter()].map((row) => ({
    id: row.id,
    boatId: row.boatId,
    capacity: row.capacity,
    cells: row.cells.map((cell) => ({
      index: cell.index,
      itemKind: cell.itemKind,
      quantity: cell.quantity,
    })),
  }));
}

function itemCount(i: number, itemKind: string): number {
  let total = 0;
  for (const cell of db(i).ownPlayerContainerCells.iter()) {
    if (cell.itemKind === itemKind) total += cell.quantity;
  }
  return total;
}

function playerPos(i: number) {
  const row = db(i).playerPosition.identity.find(client(i).identity);
  assert(row, `Missing player_position row for client ${i}`);
  return row;
}

function boatRow(i: number, boatId: bigint) {
  return db(i).worldNpc.id.find(boatId) ?? undefined;
}

const shipFreight = (i: number, action: string, expectedLot: string) =>
  client(i).connection.reducers.shipFreight({ action, expectedLot });

async function until(label: string, check: () => boolean, timeoutMs = 60_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) {
      throw Error(`Timeout waiting for ${label}`);
    }
    await sleep(40);
  }
}

type Site = { spaceId: number; tileX: number; tileY: number };
type AdminSetup =
  | {
      slot: {
        player: number;
        area: 'hotbar' | 'backpack' | 'equipment';
        index: number;
        itemKind: string;
        quantity: number;
      };
    }
  | { player: number; point: Site };

let adminSeq = 0;

async function adminAttempt(setup: AdminSetup): Promise<void> {
  assert(!voyageStarted, 'Forbidden: admin positioning or fixture mutation after voyage departure');
  const clientMutationId = `freight-voyage-${Date.now()}-${adminSeq++}`;
  const reducers = client(0).connection.reducers;

  async function apply(preview?: { baseVersion: string; fingerprint: string }) {
    const common = {
      clientMutationId,
      reason: 'Freight voyage pre-voyage fixture setup',
      dryRun: !preview,
      previewFingerprint: preview?.fingerprint,
    };
    if ('slot' in setup) {
      const targetClient = client(setup.slot.player);
      return reducers.adminSetSlot({
        ...common,
        identity: targetClient.identity,
        expectedBaseVersion:
          preview?.baseVersion ??
          (
            JSON.parse(
              await client(0).connection.procedures.adminPlayerInventory({
                identity: targetClient.identityHex,
              }),
            ) as { version: string }
          ).version,
        area: setup.slot.area,
        index: setup.slot.index,
        stack: {
          itemKind: setup.slot.itemKind,
          quantity: setup.slot.quantity,
          durability: undefined,
        },
      });
    }
    return reducers.adminTeleportPlayer({
      ...common,
      identity: client(setup.player).identity,
      ...setup.point,
      expectedBaseVersion: preview?.baseVersion ?? '',
    });
  }

  await apply();
  const findPreview = () =>
    [...db(0).ownAdminMutationPreviews.iter()].find((p) => p.clientMutationId === clientMutationId);
  await until('admin preview', () => !!findPreview());
  await apply(findPreview()!);
}

async function admin(setup: AdminSetup): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await adminAttempt(setup);
      return;
    } catch (error) {
      if (
        attempt >= 60 ||
        !/admin_world_revision_conflict|admin_preview_stale|admin_version_conflict/.test(String(error))
      ) {
        throw error;
      }
    }
  }
}

async function visitBeforeVoyage(i: number, site: Site): Promise<void> {
  for (const [dx, dy] of [
    [0, 0],
    [0, 1],
    [-1, 0],
    [1, 0],
    [0, -1],
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ] as const) {
    const point = { ...site, tileX: site.tileX + dx, tileY: site.tileY + dy };
    try {
      await admin({ player: i, point });
      return;
    } catch (error) {
      if (!String(error).includes('admin_position_blocked')) throw error;
    }
  }
  throw Error('No walkable tile near ' + JSON.stringify(site));
}

// Monotonic client-side movement clock & sequence preserved across reconnects.
const clockOriginPerf = performance.now();
let inputSeq = BigInt(Date.now());
let lastClientTick = 0n;
let totalSailInputsSent = 0;
let totalDistanceSailedFixed = 0;

function nextClientTick(): bigint {
  const tick = BigInt(Math.floor(((performance.now() - clockOriginPerf) * 60) / 1000)) + 1n;
  lastClientTick = tick > lastClientTick ? tick : lastClientTick + 1n;
  return lastClientTick;
}

async function sendSteerInput(i: number, direction: string): Promise<bigint> {
  const seq = ++inputSeq;
  await client(i).connection.reducers.setInput({
    direction,
    sequence: seq,
    clientTick: nextClientTick(),
    sprinting: false,
  });
  totalSailInputsSent += 1;
  return seq;
}

async function stopSloop(i: number, boatId: bigint): Promise<void> {
  await sendSteerInput(i, 'idle');
  await sleep(150);
  await until(
    'sloop movement settled idle',
    () => {
      const pos = playerPos(i);
      const boat = boatRow(i, boatId);
      return !pos.moving && (!boat || (!boat.moving && boat.x === pos.x && boat.y === pos.y));
    },
    15_000,
  );
}

/** Sail the mounted Sloop under genuine `setInput` game controls through a
 * sequence of waypoints, optionally stopping early once `stopCondition` holds. */
async function sailWaypoints(
  i: number,
  boatId: bigint,
  waypoints: readonly Vec2Fixed[],
  options: {
    readonly label: string;
    readonly water: CollisionMap;
    readonly stopCondition?: () => boolean;
    readonly timeoutMs?: number;
  },
): Promise<{ readonly stepsSent: number; readonly distanceTiles: number }> {
  const timeoutMs = options.timeoutMs ?? 600_000; // On a busy computer the same way takes several times as long.
  const deadline = Date.now() + timeoutMs;
  let stepsSent = 0;
  let distanceFixed = 0;

  // Close any stale idle window before opening a steering run.
  await sendSteerInput(i, 'idle');
  let prevPos = { x: playerPos(i).x, y: playerPos(i).y };
  let activeWaypoints = [...waypoints];
  let wpIdx = 0;
  let lastProgressAt = Date.now();
  let lastProgressPos = { ...prevPos };
  let currentDir = 'idle';
  let movedAt = Date.now(), movedPos = { ...prevPos }, replans = 0;

  while (wpIdx < activeWaypoints.length) {
    if (Date.now() > deadline) {
      await stopSloop(i, boatId);
      const cur = playerPos(i);
      throw Error(
        `Sailing timeout (${options.label}) at tile (${(cur.x / TILE_SIZE_FIXED).toFixed(1)}, ${(cur.y / TILE_SIZE_FIXED).toFixed(1)}), wp ${wpIdx}/${activeWaypoints.length}`,
      );
    }

    const pos = playerPos(i);
    const boat = boatRow(i, boatId);
    assert(boat && boat.rider?.toHexString() === client(i).identityHex, 'Lost sloop mount mid-voyage');
    const segDist = Math.hypot(pos.x - prevPos.x, pos.y - prevPos.y);
    distanceFixed += segDist;
    totalDistanceSailedFixed += segDist;
    prevPos = { x: pos.x, y: pos.y };

    if (Math.hypot(pos.x - lastProgressPos.x, pos.y - lastProgressPos.y) >= TILE_SIZE_FIXED * 0.5) {
      lastProgressAt = Date.now();
      lastProgressPos = { x: pos.x, y: pos.y };
    }

    if (Math.hypot(pos.x - movedPos.x, pos.y - movedPos.y) >= TILE_SIZE_FIXED * 1.5) {
      movedAt = Date.now();
      movedPos = { x: pos.x, y: pos.y };
    } else if (Date.now() - movedAt > 60_000) {
      const target = activeWaypoints[wpIdx]!;
      throw Error(`The ship lies still for a minute (${options.label}) at (${(pos.x / TILE_SIZE_FIXED).toFixed(2)}, ${(pos.y / TILE_SIZE_FIXED).toFixed(2)}), wants ${currentDir} to (${(target.x / TILE_SIZE_FIXED).toFixed(2)}, ${(target.y / TILE_SIZE_FIXED).toFixed(2)}), ${replans} new plans; ship ${JSON.stringify(boat, (_, value: unknown) => typeof value === 'bigint' ? String(value) : value)}; captain ${JSON.stringify(pos, (_, value: unknown) => typeof value === 'bigint' ? String(value) : value)}`);
    }

    if (options.stopCondition?.()) {
      break;
    }

    const isFinal = wpIdx === activeWaypoints.length - 1;
    const tolerance = isFinal ? Math.floor(TILE_SIZE_FIXED * 0.35) : Math.floor(TILE_SIZE_FIXED * 1.1);
    const targetPt = activeWaypoints[wpIdx]!;
    // Usually a quarter of a tile beside the way is near enough. Past a bank the hull may need the very line that was planned.
    const held = Date.now() - movedAt > 4_000;
    const dir = steeringDirectionToward(pos, targetPt, tolerance, held ? Math.floor(TILE_SIZE_FIXED / 16) : undefined);
    if (dir === null) {
      wpIdx += 1;
      continue;
    }

    // Safety replan if a coastline shoal stalls the boat for >3s.
    if (Date.now() - lastProgressAt > 3_000) {
      await stopSloop(i, boatId);
      const cur = playerPos(i);
      const finalTarget = activeWaypoints[activeWaypoints.length - 1]!;
      const goalTile = tileOfFixed(finalTarget);
      const replanned = planSloopTilePath(
        options.water,
        tileOfFixed(cur),
        goalTile,
        (tx, ty) => tx === goalTile.tileX && ty === goalTile.tileY,
      );
      assert(replanned, `Unable to replan open-water route from (${cur.x}, ${cur.y}) to (${goalTile.tileX}, ${goalTile.tileY})`);
      activeWaypoints = simplifySloopWaypoints(options.water, replanned, 16);
      wpIdx = activeWaypoints.length > 1 ? 1 : 0;
      replans += 1;
      lastProgressAt = Date.now();
      lastProgressPos = { x: cur.x, y: cur.y };
      currentDir = 'idle';
      continue;
    }

    if (currentDir === 'idle') {
      await sendSteerInput(i, dir);
      currentDir = dir;
      stepsSent += 1;
    } else {
      // Periodic setInput closes the prior ~85ms run (~5 ticks at 60Hz) and opens the next.
      await sendSteerInput(i, dir);
      currentDir = dir;
      stepsSent += 1;
    }
    await sleep(85);
  }

  await stopSloop(i, boatId);
  // The answer to "stop" may come late, and the ship slides on past the quay: short strokes bring it back.
  for (let stroke = 0; options.stopCondition && !options.stopCondition() && stroke < 60; stroke += 1) {
    const back = steeringDirectionToward(playerPos(i), activeWaypoints[activeWaypoints.length - 1]!, Math.floor(TILE_SIZE_FIXED * 0.35));
    if (back === null) break;
    await sendSteerInput(i, back);
    stepsSent += 1;
    await sleep(85);
    await stopSloop(i, boatId);
  }
  const endPos = playerPos(i);
  const finalDelta = Math.hypot(endPos.x - prevPos.x, endPos.y - prevPos.y);
  distanceFixed += finalDelta;
  totalDistanceSailedFixed += finalDelta;
  return { stepsSent, distanceTiles: Math.round((distanceFixed / TILE_SIZE_FIXED) * 10) / 10 };
}

async function run(): Promise<void> {
  await join(0);
  await join(1);
  assert.notEqual(client(0).identityHex, client(1).identityHex, 'Expected two distinct client identities');

  // --- Phase 0: Publish archived offline map & load authoritative water collision ---
  await subscribeChunkInputs(client(0));
  await publishFixtureMap(
    client(0),
    readFileSync(mapPath, 'utf8').trim(),
    0,
    process.cwd() + '/fixture',
  );
  await client(0).connection.reducers.setChunkAuthority({ mode: 'on' });

  const materialized = await loadMaterialized(process.cwd() + '/fixture/chunks');
  const blobsByHash = new Map(materialized.blobs.map((b) => [b.contentHash, b.bytes]));
  const chunkRuntime = assembleChunkLiveIslandRuntime(
    materialized.manifest,
    (hash) => blobsByHash.get(hash),
    registry,
  );
  assert(chunkRuntime.complete, 'Expected complete assembled chunk runtime for offline map');
  const waterCollision = composeChunkIslandCollision(chunkRuntime, 'water');
  console.log(
    'Published archived offline map with chunk authority ON;',
    `water collision ${waterCollision.width}x${waterCollision.height}`,
  );

  // Both destinations must be reachable, even when sailing just one route.
  // From the first of the places for the launch below where the hull floats free.
  const routeTo = (port: typeof orchardPort) => planSloopRouteToPort(waterCollision, { tileX: 221, tileY: 403 }, port) ?? planSloopRouteToPort(waterCollision, { tileX: 222, tileY: 401 }, port);
  const orchardRoute = routeTo(orchardPort), cinderwakeProbe = routeTo(cinderwakePort);
  assert(orchardRoute, 'Expected an open-sea route to orchard:quay');
  assert(vesselAtPort({ ...orchardMooring, spaceId: TOPSIDE_SPACE_ID }, orchardPort));
  const island = chunkRuntime.staticView, way = wayOff({ ...orchardMooring, kind: 'orchard_sloop' }, 'left', null,
    { ground: composeChunkIslandCollision(chunkRuntime, 'ground'), water: waterCollision, docks: dockTiles(island), biomeAt: (x, y) => island.biomeAt(x, y) }, []);
  assert(way.by !== 'none', 'Expected a way ashore from the Orchard mooring: a dock, or the boat of the ship');
  assert(cinderwakeProbe && cinderwakeProbe.length > 100, 'Expected open-sea sloop route to cinderwake:quay');
  console.log('Open-sea route diagnostics from Willowharbour:', {
    orchardQuaySteps: orchardRoute.length,
    cinderwakeQuaySteps: cinderwakeProbe.length,
    cinderwakeBerthTile: cinderwakeProbe[cinderwakeProbe.length - 1],
  });

  // --- Phase 1: Pre-voyage setup & regular-player freight dispatch ---
  await until('willow_cart initialized idle', () => {
    const cart = db(1).willowCart.id.find(0);
    return !!cart && (JSON.parse(cart.motion) as { stage: string }).stage === 'idle';
  });

  await admin({ slot: { player: 1, area: 'backpack', index: 0, itemKind: 'apple', quantity: 4 } });
  await admin({ slot: { player: 1, area: 'backpack', index: 1, itemKind: 'plank', quantity: 3 } });
  await admin({ slot: { player: 1, area: 'hotbar', index: 0, itemKind: 'orchard_sloop', quantity: 1 } });
  await until(
    'seeded regular player freight supplies',
    () => itemCount(1, 'apple') >= 4 && itemCount(1, 'plank') >= 3 && itemCount(1, 'orchard_sloop') >= 1,
  );

  // Out-of-reach dispatch guard away from stable loading pad.
  await visitBeforeVoyage(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 105, tileY: 445 });
  await assert.rejects(
    shipFreight(1, destination, ''),
    /Visit the stable loading pad|player_not_ready/,
  );

  // Keep client 0 (enrolled owner / non-owner bystander) clear of Bramble's swept corridor.
  await visitBeforeVoyage(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 105, tileY: 445 });
  await admin({ player: 1, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 109, tileY: 445 } });

  const applesBeforeDispatch = itemCount(1, 'apple');
  const planksBeforeDispatch = itemCount(1, 'plank');
  const bystanderApplesBefore = itemCount(0, 'apple');

  await shipFreight(1, destination, '');
  await until('shipment cart_in_transit', () => shipments(1).length === 1, 20_000);
  const transit = assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    status: 'cart_in_transit',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: false,
  });
  assert.equal(
    itemCount(1, 'apple'),
    applesBeforeDispatch - 2,
    'Expected exact 2 apples debited from regular player on dispatch',
  );

  // Duplicate dispatch & cross-owner mutation guards.
  await assert.rejects(shipFreight(1, destination, ''), /Shipment changed/);
  await assert.rejects(shipFreight(1, destination, transit.lotId), /Finish the current shipment first/);
  await assert.rejects(shipFreight(0, 'cancel', transit.lotId), /Shipment changed/);
  await assert.rejects(shipFreight(0, 'load', transit.lotId), /Shipment changed/);

  // Step clear of Bramble's swept cart corridor and wait for both Willowharbour haul legs.
  await visitBeforeVoyage(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 106, tileY: 445 });
  await until(
    'Bramble cart moving',
    () => (JSON.parse(db(1).willowCart.id.find(0)!.motion) as { stage: string }).stage !== 'idle',
  );
  console.log('PASS Phase 1 dispatch as regular player:', transit.lotId, 'waiting for quay staging...');

  await until(
    'shipment staged_at_quay',
    () => shipments(1)[0]?.status === 'staged_at_quay' && shipments(1)[0]?.atQuay === true,
    180_000,
  );
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'staged_at_quay',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  console.log('PASS Phase 1 Bramble staged lot at Willowharbour freight quay:', transit.lotId);

  // --- Phase 2: Pre-voyage sloop launch, boarding, non-manifested cargo + freight load ---
  // Final allowed pre-voyage positioning: place client 1 on Willowharbour freight pier deck (219, 401).
  await admin({ player: 1, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 } });
  await client(1).connection.reducers.selectHotbar({ slot: 0 });
  const existingBoatIds = new Set(
    [...db(1).worldNpc.iter()].filter((n) => n.kind === 'orchard_sloop').map((n) => n.id),
  );
  let launched = false;
  for (const [tileX, tileY] of [
    [221, 403],
    [222, 401],
    [219, 404],
  ] as const) {
    try {
      await client(1).connection.reducers.useSelected({
        verb: 'place',
        targetKind: '',
        entityId: 0n,
        tileX,
        tileY,
        actionId: '',
        quantity: 0,
        phase: '',
        aimX: 0,
        aimY: 0,
        chargeMs: 0,
        equipmentIndex: 0,
      });
      launched = true;
      break;
    } catch (error) {
      if (!/boat_requires_water|boat_out_of_range|invalid_boat_tile/.test(String(error))) throw error;
    }
  }
  assert(launched, 'Failed to launch orchard_sloop at Willowharbour freight pier');
  await until(
    'launched orchard_sloop at quay',
    () => [...db(1).worldNpc.iter()].some((n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id)),
    30_000,
  );
  const boat = [...db(1).worldNpc.iter()].find(
    (n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id),
  )!;
  await client(1).connection.reducers.interactHorse({ horseId: boat.id });
  await until(
    'mounted orchard_sloop',
    () => boatRow(1, boat.id)?.rider?.toHexString() === client(1).identityHex,
  );
  await until('owner ship hold created', () => shipHolds(1).some((h) => h.boatId === boat.id));
  const initialHold = shipHolds(1).find((h) => h.boatId === boat.id)!;
  assert.equal(shipHolds(0).length, 0, 'Non-owner must see zero ship_hold rows');

  // Lock out any further admin fixture positioning/mutation from this point onward.
  voyageStarted = true;

  // Stash 3 unrelated planks in the sloop hold to prove exact cargo isolation on unload.
  await client(1).connection.reducers.moveInventoryItem({
    fromContainer: 'backpack',
    fromIndex: 1,
    toContainer: cargoAddress(initialHold.id),
    toIndex: 0,
    quantity: 3,
  });
  await until(
    'non-manifested planks stowed in sloop hold',
    () =>
      shipHolds(1)
        .find((h) => h.boatId === boat.id)
        ?.cells.some((c) => c.itemKind === 'plank' && c.quantity === 3) ?? false,
  );
  assert.equal(itemCount(1, 'plank'), planksBeforeDispatch - 3);

  // Load commercial freight lot aboard Sloop.
  await shipFreight(1, 'load', transit.lotId);
  await until('shipment aboard_ship', () => shipments(1)[0]?.status === 'aboard_ship');
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'aboard_ship',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  await until(
    'manifested apples loaded into ship hold',
    () =>
      (shipHolds(1)
        .find((h) => h.boatId === boat.id)
        ?.cells.reduce((sum, c) => (c.itemKind === 'apple' ? sum + c.quantity : sum), 0) ?? 0) === 2,
  );
  const loadedHold = shipHolds(1).find((h) => h.boatId === boat.id)!;
  assertExactHoldCargo(loadedHold, { apple: 2, plank: 3 });

  // Duplicate load guard.
  await assert.rejects(shipFreight(1, 'load', transit.lotId), /Shipment changed/);

  // Manifest lock guard: cannot withdraw manifested apples from ship hold before unloading at destination.
  const appleHoldCell = loadedHold.cells.find((c) => c.itemKind === 'apple')!;
  await assert.rejects(
    client(1).connection.reducers.moveInventoryItem({
      fromContainer: cargoAddress(loadedHold.id),
      fromIndex: appleHoldCell.index,
      toContainer: 'backpack',
      toIndex: 5,
      quantity: 1,
    }),
    /Unload the freight at its destination first/,
  );

  // Wrong-port guard #1: Origin port (willowharbour:freight_quay) must reject unload & collect.
  const departBoat = boatRow(1, boat.id)!;
  assert.equal(vesselAtPort(departBoat, willowPort), true, 'Expected sloop within Willowharbour berth at load');
  assert.equal(vesselAtPort(departBoat, receivingPort), false, 'Expected sloop outside destination berth at load');
  await assert.rejects(shipFreight(1, 'unload', transit.lotId), /vessel_out_of_port_reach/);
  await assert.rejects(shipFreight(1, 'collect', transit.lotId), /Shipment changed/);
  await assert.rejects(shipFreight(0, 'unload', transit.lotId), /Shipment changed/);
  console.log('PASS Phase 2 sloop loaded, manifest lock & origin wrong-port guard verified:', {
    boatId: String(boat.id),
    holdId: String(loadedHold.id),
    startTile: tileOfFixed(departBoat),
  });

  // --- Phase 3: Real open-sea sailing under game controls (setInput) + mid-voyage guards & reconnect ---
  const fullTilePath = planSloopRouteToPort(waterCollision, tileOfFixed(departBoat), receivingPort);
  assert(fullTilePath && fullTilePath.length > 100, 'Expected valid sloop route from departure tile to destination quay');
  const midpointIdx = Math.floor(fullTilePath.length / 2);
  const leg1Waypoints = simplifySloopWaypoints(waterCollision, fullTilePath.slice(0, midpointIdx + 1), 40);
  assert(leg1Waypoints.length >= 2, 'Expected non-trivial Leg 1 waypoints');

  console.log(
    `Sailing Leg 1 under game controls (Willowharbour -> open sea midpoint): ${leg1Waypoints.length} waypoints...`,
  );
  const leg1 = await sailWaypoints(1, boat.id, leg1Waypoints.slice(1), {
    label: 'leg1_open_sea_midpoint',
    water: waterCollision,
  });
  const midBoat = boatRow(1, boat.id)!;
  const midPos = playerPos(1);
  const minimumLeg = toOrchard ? 100 : 120;
  assert(leg1.distanceTiles >= minimumLeg, `Expected at least ${minimumLeg} tiles on Leg 1, got ${leg1.distanceTiles}`);
  assert.equal(vesselAtPort(midBoat, willowPort), false, 'Expected sloop far from Willowharbour mid-voyage');
  assert.equal(vesselAtPort(midBoat, receivingPort), false, 'Expected sloop far from destination mid-voyage');

  // Wrong-port guard #2: Open sea must reject unload & collect.
  await assert.rejects(shipFreight(1, 'unload', transit.lotId), /vessel_out_of_port_reach/);
  await assert.rejects(shipFreight(1, 'collect', transit.lotId), /Shipment changed/);
  await assert.rejects(shipFreight(0, 'unload', transit.lotId), /Shipment changed/);
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'aboard_ship',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  console.log('PASS Phase 3a open-sea Leg 1 & open-sea wrong-port guard:', {
    ...leg1,
    midTile: tileOfFixed(midBoat),
  });

  // Reconnect guard #1: Disconnect & reconnect client 1 mid-voyage on open sea.
  const savedMid = { x: midPos.x, y: midPos.y, spaceId: midPos.spaceId, boatX: midBoat.x, boatY: midBoat.y };
  leave(1);
  await sleep(500);
  // Non-owner still sees nothing while owner is offline mid-voyage.
  assert.deepEqual(shipments(0), [], 'own_shipment must stay empty for non-owner while owner is disconnected');
  assert.deepEqual(shipHolds(0), [], 'own_ship_holds must stay empty for non-owner while owner is disconnected');
  await assert.rejects(shipFreight(0, 'unload', transit.lotId), /Shipment changed/);

  await join(1);
  const reconnectedPos = playerPos(1);
  const reconnectedBoat = boatRow(1, boat.id)!;
  assert.equal(reconnectedPos.spaceId, savedMid.spaceId, 'Mid-voyage reconnect changed spaceId');
  assert.equal(reconnectedPos.x, savedMid.x, 'Mid-voyage reconnect drifted player x');
  assert.equal(reconnectedPos.y, savedMid.y, 'Mid-voyage reconnect drifted player y');
  assert.equal(reconnectedBoat.x, savedMid.boatX, 'Mid-voyage reconnect drifted boat x');
  assert.equal(reconnectedBoat.y, savedMid.boatY, 'Mid-voyage reconnect drifted boat y');
  assert.equal(
    reconnectedBoat.rider?.toHexString(),
    client(1).identityHex,
    'Mid-voyage reconnect must preserve sloop mount custody',
  );
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'aboard_ship',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  assertExactHoldCargo(
    shipHolds(1).find((h) => h.boatId === boat.id),
    { apple: 2, plank: 3 },
  );
  console.log('PASS Phase 3b mid-voyage reconnect preserved mount, open-sea position, shipment & hold');

  // Leg 2: Resume real sailing under game controls from open-sea midpoint to destination quay!
  const leg2TilePath = planSloopRouteToPort(waterCollision, tileOfFixed(reconnectedBoat), receivingPort);
  assert(leg2TilePath && leg2TilePath.length > 50, 'Expected valid sloop route for Leg 2 to destination quay');
  const leg2Waypoints = simplifySloopWaypoints(waterCollision, leg2TilePath, 40);
  // Final point slightly deeper inside the Cinderwake berth pocket (641.0, 207.5 = 3.5 tiles from 644.5, 207.5)
  // so berth reach has comfortable margin even after stopping.
  const berthDockTarget: Vec2Fixed = toOrchard ? orchardMooring : { x: 641 * TILE_SIZE_FIXED, y: 207.5 * TILE_SIZE_FIXED };
  const leg2Targets = [...leg2Waypoints.slice(1), berthDockTarget];
  console.log(
    `Sailing Leg 2 under game controls (open sea midpoint -> ${destination} quay): ${leg2Targets.length} waypoints...`,
  );
  const leg2 = await sailWaypoints(1, boat.id, leg2Targets, {
    label: 'leg2_' + destination + '_berth',
    water: waterCollision,
    stopCondition: () => {
      const b = boatRow(1, boat.id);
      if (!b) return false;
      const anchorX = (receivingPort.tileX + 0.5) * TILE_SIZE_FIXED;
      const anchorY = (receivingPort.tileY + 0.5) * TILE_SIZE_FIXED;
      return vesselAtPort(b, receivingPort) && Math.hypot(b.x - anchorX, b.y - anchorY) <= 3.85 * TILE_SIZE_FIXED;
    },
  });

  const arrivedBoat = boatRow(1, boat.id)!;
  assert.equal(
    vesselAtPort(arrivedBoat, receivingPort),
    true,
    `Expected sailed sloop inside destination quay reach; got (${(arrivedBoat.x / TILE_SIZE_FIXED).toFixed(2)}, ${(arrivedBoat.y / TILE_SIZE_FIXED).toFixed(2)})`,
  );
  const minimumVoyage = toOrchard ? 240 : 450;
  assert(
    totalDistanceSailedFixed / TILE_SIZE_FIXED >= minimumVoyage,
    `Expected >=${minimumVoyage} tiles sailed across open sea, got ${(totalDistanceSailedFixed / TILE_SIZE_FIXED).toFixed(1)}`,
  );
  console.log('PASS Phase 3c arrived at ' + destination + ' quay under real game controls:', {
    leg2,
    totalDistanceTiles: Math.round((totalDistanceSailedFixed / TILE_SIZE_FIXED) * 10) / 10,
    totalSailInputsSent,
    berthPosTiles: {
      x: Number((arrivedBoat.x / TILE_SIZE_FIXED).toFixed(2)),
      y: Number((arrivedBoat.y / TILE_SIZE_FIXED).toFixed(2)),
    },
  });

  // --- Phase 4: Unload, no-duplicate settlement, out-of-reach collect guard, reconnect, collect & exact cargo ---
  await shipFreight(1, 'unload', transit.lotId);
  await until('shipment delivered at destination', () => shipments(1)[0]?.status === 'delivered');
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'delivered',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  // Unload removes exact 2 manifested apples while leaving the 3 unrelated planks intact.
  await until(
    'ship hold updated after unload',
    () =>
      (shipHolds(1)
        .find((h) => h.boatId === boat.id)
        ?.cells.reduce((sum, c) => (c.itemKind === 'apple' ? sum + c.quantity : sum), 0) ?? -1) === 0,
  );
  assertExactHoldCargo(
    shipHolds(1).find((h) => h.boatId === boat.id),
    { apple: 0, plank: 3 },
  );

  // No duplicate settlement #1: second unload must reject, hold & shipment unchanged.
  await assert.rejects(shipFreight(1, 'unload', transit.lotId), /Shipment changed/);
  await assert.rejects(shipFreight(0, 'collect', transit.lotId), /Shipment changed/);

  // Wrong-port / out-of-reach collect guard: sail offshore beyond berth reach under game controls!
  const offshorePoint = toOrchard ? tileCenterFixed(451, 291) : tileCenterFixed(634, 207);
  await sailWaypoints(1, boat.id, [offshorePoint], {
    label: 'offshore_collect_guard',
    water: waterCollision,
    stopCondition: () => {
      const b = boatRow(1, boat.id);
      return !!b && !vesselAtPort(b, receivingPort);
    },
    timeoutMs: 30_000,
  });
  assert.equal(vesselAtPort(boatRow(1, boat.id)!, receivingPort), false, 'Expected sloop outside destination berth');
  await assert.rejects(shipFreight(1, 'collect', transit.lotId), /Visit the collection point/);

  // Sail back into destination berth reach under real game controls!
  await sailWaypoints(1, boat.id, [berthDockTarget], {
    label: 'return_to_' + destination + '_berth',
    water: waterCollision,
    stopCondition: () => {
      const b = boatRow(1, boat.id);
      if (!b) return false;
      const anchorX = (receivingPort.tileX + 0.5) * TILE_SIZE_FIXED;
      const anchorY = (receivingPort.tileY + 0.5) * TILE_SIZE_FIXED;
      return vesselAtPort(b, receivingPort) && Math.hypot(b.x - anchorX, b.y - anchorY) <= 3.85 * TILE_SIZE_FIXED;
    },
    timeoutMs: 30_000,
  });
  assert.equal(vesselAtPort(boatRow(1, boat.id)!, receivingPort), true, 'Expected sloop back at destination berth');

  // Reconnect guard #2: disconnect & reconnect between unload and collect.
  leave(1);
  await sleep(400);
  await join(1);
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'delivered',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  await assert.rejects(shipFreight(1, 'unload', transit.lotId), /Shipment changed/);

  // Collect delivered shipment at destination berth.
  await shipFreight(1, 'collect', transit.lotId);
  await until('shipment collected', () => shipments(1)[0]?.status === 'collected');
  await until('collected apples credited to regular player', () => itemCount(1, 'apple') === applesBeforeDispatch);

  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'collected',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  assert.equal(itemCount(1, 'apple'), applesBeforeDispatch, 'Exact apple count must match pre-dispatch total');
  assert.equal(itemCount(0, 'apple'), bystanderApplesBefore, 'Bystander inventory must remain untouched');
  assertExactHoldCargo(
    shipHolds(1).find((h) => h.boatId === boat.id),
    { apple: 0, plank: 3 },
  );

  // No duplicate settlement #2: duplicate collect & unload rejected immediately.
  await assert.rejects(shipFreight(1, 'collect', transit.lotId), /No open shipment/);
  await assert.rejects(shipFreight(1, 'unload', transit.lotId), /No open shipment/);
  await assert.rejects(shipFreight(0, 'collect', transit.lotId), /Shipment changed/);
  assert.equal(itemCount(1, 'apple'), applesBeforeDispatch, 'Duplicate collect must not credit extra apples');

  // Reconnect guard #3: post-collect reconnect preserves collected state & blocks replay.
  leave(1);
  await sleep(400);
  await join(1);
  assertOwnerPrivacyAndShipment(shipments(1), shipments(0), shipHolds(0), {
    lotId: transit.lotId,
    status: 'collected',
    itemKind: 'apple',
    quantity: 2,
    destination,
    atQuay: true,
  });
  assert.equal(itemCount(1, 'apple'), applesBeforeDispatch, 'Post-collect reconnect must preserve exact apple count');
  assertExactHoldCargo(
    shipHolds(1).find((h) => h.boatId === boat.id),
    { apple: 0, plank: 3 },
  );
  await assert.rejects(shipFreight(1, 'collect', transit.lotId), /No open shipment/);

  console.log('PASS Phase 4 unload, collect, exact cargo conservation, no duplicate settlement & reconnect guards:', {
    lotId: transit.lotId,
    destination,
    applesBeforeDispatch,
    applesAfterCollect: itemCount(1, 'apple'),
    unrelatedPlanksInHold: 3,
    totalDistanceTiles: Math.round((totalDistanceSailedFixed / TILE_SIZE_FIXED) * 10) / 10,
    totalSailInputsSent,
  });
}

try {
  await run();
} finally {
  leave(0);
  leave(1);
}
