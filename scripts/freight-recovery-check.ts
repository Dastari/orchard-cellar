import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  cargoAddress,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import {
  connectWorld,
  subscribeChunkInputs,
  withTimeout,
  type WorldConnection,
} from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import {
  computeBowAimToBoat,
  verifyFreightRecoveryLedger,
  verifyOwnerShipHold,
  verifyOwnerShipment,
  verifyRecoveredBalancesAndInventory,
  type SqlSnapshotResult,
} from './freight-recovery-helpers.js';

const port = Number(process.argv[2]);
const phase = process.argv[3]!;
const mapPath = process.argv[4]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535, `Invalid ephemeral port: ${String(port)}`);

const target = {
  host: 'http://127.0.0.1:' + port,
  database: 'orchard-freight-recovery-' + port,
};
const DESTINATION_DEPOT_ID = 'orchard:receiving_depot';
const INITIAL_OWNER_APPLES = 4;
const INITIAL_OWNER_PLANKS = 3;
const MANIFEST_QUANTITY = 2;

const clients: WorldConnection[] = [];
const pulses = new Map<number, NodeJS.Timeout>();

function leave(i: number) {
  clearInterval(pulses.get(i));
  pulses.delete(i);
  clients[i]?.connection.disconnect();
}

async function join(i: number) {
  const local = JSON.parse(readFileSync('identity-' + i + '.json', 'utf8')) as {
    identity: string;
    token: string;
  };
  const world = await connectWorld(target, local.token, 60000);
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
    }, 5000),
  );
  await withTimeout(
    `freight_recovery_subscription_${i}`,
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error(`Subscription failed for client ${i}`)))
        .subscribe([
          tables.playerPublic,
          tables.playerPosition,
          tables.ownWallet,
          tables.ownStats,
          tables.ownSurvival,
          tables.ownPlayerContainerCells,
          tables.ownInventoryOverflow,
          tables.ownShipHolds,
          tables.ownShipment,
          tables.ownAdminMutationPreviews,
          tables.worldClock,
          tables.worldEnvironment,
          tables.willowCart,
          tables.worldNpc.where((row) => row.kind.eq('orchard_sloop')),
          tables.contentHead,
        ]);
    }),
    60000,
  );
}

const db = (i: number) => clients[i]!.connection.db;
const wallet = (i: number) => [...db(i).ownWallet.iter()][0]!.balanceBronze;
const stats = (i: number) => [...db(i).ownStats.iter()][0]!;
const clock = () => db(0).worldClock.id.find(0)!.authorityTick;
const shipments = (i: number) => [...db(i).ownShipment.iter()];
const holds = (i: number) => [...db(i).ownShipHolds.iter()];
const overflow = (i: number) => [...db(i).ownInventoryOverflow.iter()];
const positionOf = (i: number) => db(i).playerPosition.identity.find(clients[i]!.identity)!;

function itemCount(i: number, itemKind: string): number {
  return [...db(i).ownPlayerContainerCells.iter()]
    .filter(
      (cell) =>
        (cell.container === 'hotbar' || cell.container === 'backpack') && cell.itemKind === itemKind,
    )
    .reduce((sum, cell) => sum + cell.quantity, 0);
}

function findCarriedCell(i: number, itemKind: string) {
  return [...db(i).ownPlayerContainerCells.iter()].find(
    (cell) =>
      (cell.container === 'hotbar' || cell.container === 'backpack') &&
      cell.itemKind === itemKind &&
      cell.quantity > 0,
  );
}

async function until(label: string, check: () => boolean, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) {
      throw Error(
        `Timeout waiting for ${label} (tick=${String(db(0).worldClock.id.find(0)?.authorityTick ?? -1n)})`,
      );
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

let sequence = 0;

async function adminAttempt(setup: AdminSetup) {
  const clientMutationId = 'freight-recovery-' + Date.now() + '-' + sequence++;
  const reducers = clients[0]!.connection.reducers;
  async function apply(preview?: { baseVersion: string; fingerprint: string }) {
    const common = {
      clientMutationId,
      reason: 'Freight recovery local regression',
      dryRun: !preview,
      previewFingerprint: preview?.fingerprint,
    };
    if ('slot' in setup) {
      return reducers.adminSetSlot({
        ...common,
        identity: clients[setup.slot.player]!.identity,
        expectedBaseVersion:
          preview?.baseVersion ??
          (
            JSON.parse(
              await clients[0]!.connection.procedures.adminPlayerInventory({
                identity: clients[setup.slot.player]!.identityHex,
              }),
            ) as { version: string }
          ).version,
        area: setup.slot.area,
        index: setup.slot.index,
        stack: { itemKind: setup.slot.itemKind, quantity: setup.slot.quantity, durability: undefined },
      });
    }
    return reducers.adminTeleportPlayer({
      ...common,
      identity: clients[setup.player]!.identity,
      ...setup.point,
      expectedBaseVersion: preview?.baseVersion ?? '',
    });
  }
  await apply();
  const preview = () =>
    [...db(0).ownAdminMutationPreviews.iter()].find((p) => p.clientMutationId === clientMutationId);
  await until('admin preview', () => !!preview());
  await apply(preview()!);
}

async function admin(setup: AdminSetup) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await adminAttempt(setup);
    } catch (error) {
      if (
        attempt >= 60 ||
        !/admin_world_revision_conflict|admin_preview_stale|admin_version_conflict/.test(
          String(error),
        )
      ) {
        throw error;
      }
    }
  }
}

async function visit(i: number, site: Site) {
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
    [0, 2],
    [0, -2],
    [2, 0],
    [-2, 0],
  ] as const) {
    const point = { ...site, tileX: site.tileX + dx, tileY: site.tileY + dy };
    try {
      await admin({ player: i, point });
      return point;
    } catch (error) {
      if (!String(error).includes('admin_position_blocked')) throw error;
    }
  }
  throw Error('No walkable tile near ' + JSON.stringify(site));
}

async function querySql(sql: string): Promise<readonly [SqlSnapshotResult, ...SqlSnapshotResult[]]> {
  const ownerCreds = JSON.parse(readFileSync('identity-0.json', 'utf8')) as { token: string };
  const response = await fetch(`${target.host}/v1/database/${target.database}/sql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerCreds.token}` },
    body: sql,
  });
  const text = await response.text();
  assert(response.ok, `SQL readback failed (${response.status}): ${text}`);
  return JSON.parse(text) as readonly [SqlSnapshotResult, ...SqlSnapshotResult[]];
}

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(fileName, 'utf8')) as T;
}

interface RecoveryCheckpoint {
  readonly lotId: string;
  readonly boatId: string;
  readonly ownerId: string;
  readonly baselineWallets: readonly [string, string];
  readonly tickAfterLoss: string;
  readonly tickAfterReconnect: string;
  readonly shotsFired: number;
}

const shipFreight = (i: number, action: string, expectedLot: string) =>
  clients[i]!.connection.reducers.shipFreight({ action, expectedLot });

async function assertPostRecoveryRetriesRejected(lotId: string, label: string) {
  for (const action of ['load', 'unload', 'collect', 'cancel'] as const) {
    await assert.rejects(
      shipFreight(1, action, lotId),
      /Shipment changed/,
      `[${label}] Expected post-recovery retry shipFreight(${action}, ${lotId}) to reject`,
    );
  }
  await assert.rejects(
    shipFreight(1, 'collect', ''),
    /Shipment changed/,
    `[${label}] Expected stale empty expectedLot collect retry to reject`,
  );
  // Non-owner cannot collect or unload the owner's recovered lot.
  await assert.rejects(
    shipFreight(0, 'collect', lotId),
    /Shipment changed|No open shipment/,
    `[${label}] Expected non-owner collect attempt to reject`,
  );
  await assert.rejects(
    shipFreight(0, 'unload', lotId),
    /Shipment changed|No open shipment/,
    `[${label}] Expected non-owner unload attempt to reject`,
  );
}

async function runScenario() {
  // 1. Publish archived live map with chunk authority enabled.
  await subscribeChunkInputs(clients[0]!);
  await publishFixtureMap(
    clients[0]!,
    readFileSync(mapPath, 'utf8').trim(),
    0,
    process.cwd() + '/fixture',
  );
  await clients[0]!.connection.reducers.setChunkAuthority({ mode: 'on' });
  console.log('Published archived live-map.json with chunk authority enabled');

  // 2. Wait for Willowharbour cart initialization and seed player inventories.
  await until('willow_cart initialized idle', () => {
    const cart = db(1).willowCart.id.find(0);
    return !!cart && (JSON.parse(cart.motion) as { stage?: string }).stage === 'idle';
  });

  const baselineWallets: readonly [bigint, bigint] = [wallet(0), wallet(1)];

  // Client 1 (unenrolled regular player, PR #499 / BUG-119): apples + planks + orchard_sloop.
  await admin({
    slot: { player: 1, area: 'backpack', index: 0, itemKind: 'apple', quantity: INITIAL_OWNER_APPLES },
  });
  await admin({
    slot: { player: 1, area: 'backpack', index: 1, itemKind: 'plank', quantity: INITIAL_OWNER_PLANKS },
  });
  await admin({
    slot: { player: 1, area: 'hotbar', index: 0, itemKind: 'orchard_sloop', quantity: 1 },
  });

  await until(
    'seeded freight cargo and starter bow',
    () =>
      itemCount(1, 'apple') === INITIAL_OWNER_APPLES &&
      itemCount(1, 'plank') === INITIAL_OWNER_PLANKS &&
      itemCount(1, 'orchard_sloop') === 1 &&
      itemCount(0, 'bow') >= 1 &&
      itemCount(0, 'arrow') >= 16,
  );
  assert.equal(itemCount(0, 'apple'), 0);
  assert.equal(itemCount(0, 'plank'), 0);

  // 3. Dispatch commercial shipment from Willowharbour stable as regular player (client 1).
  await visit(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 105, tileY: 445 });
  await admin({ player: 1, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 109, tileY: 445 } });
  await shipFreight(1, 'orchard', '');
  await until('shipment cart_in_transit', () => shipments(1).length === 1, 20000);
  const transit = verifyOwnerShipment(shipments(1), shipments(0), {
    status: 'cart_in_transit',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: false,
  });
  assert.equal(
    itemCount(1, 'apple'),
    INITIAL_OWNER_APPLES - MANIFEST_QUANTITY,
    'Expected 2 apples debited from sender at dispatch',
  );
  await assert.rejects(shipFreight(1, 'orchard', ''), /Shipment changed/);
  await assert.rejects(shipFreight(1, 'orchard', transit.lotId), /Finish the current shipment first/);

  // Step clear of Bramble's swept road corridor while waiting for quay staging.
  await visit(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 106, tileY: 445 });
  await until(
    'Bramble cart moving',
    () => (JSON.parse(db(1).willowCart.id.find(0)!.motion) as { stage?: string }).stage !== 'idle',
  );
  console.log('PASS dispatched commercial manifest', transit.lotId, 'awaiting Bramble quay haul');

  await until(
    'shipment staged_at_quay',
    () => shipments(1)[0]?.status === 'staged_at_quay' && shipments(1)[0]?.atQuay === true,
    180000,
  );
  verifyOwnerShipment(shipments(1), shipments(0), {
    lotId: transit.lotId,
    status: 'staged_at_quay',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: true,
  });
  console.log('PASS commercial shipment staged_at_quay', transit.lotId);

  // 4. Launch Orchard Sloop at Willowharbour freight pier, board it, and load the manifest.
  await admin({ player: 1, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 } });
  await clients[1]!.connection.reducers.selectHotbar({ slot: 0 });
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
      await clients[1]!.connection.reducers.useSelected({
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
      if (!/boat_requires_water|boat_out_of_range|invalid_boat_tile/.test(String(error))) {
        throw error;
      }
    }
  }
  assert(launched, 'Failed to launch orchard_sloop at Willowharbour freight pier');
  await until(
    'launched orchard_sloop',
    () => [...db(1).worldNpc.iter()].some((n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id)),
    30000,
  );
  const boat = [...db(1).worldNpc.iter()].find(
    (n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id),
  )!;
  assert(boat.health >= 2, `Expected healthy orchard_sloop, got health=${boat.health}`);

  await clients[1]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until(
    'client 1 mounted sloop',
    () => db(1).worldNpc.id.find(boat.id)?.rider?.toHexString() === clients[1]!.identityHex,
  );

  await shipFreight(1, 'load', transit.lotId);
  await until('shipment aboard_ship', () => shipments(1)[0]?.status === 'aboard_ship');
  verifyOwnerShipment(shipments(1), shipments(0), {
    lotId: transit.lotId,
    status: 'aboard_ship',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: true,
  });
  await until(
    'manifested apples in ship hold',
    () =>
      holds(1).some(
        (h) => h.boatId === boat.id && h.cells.some((c) => c.itemKind === 'apple' && c.quantity === 2),
      ),
  );
  const initialHold = verifyOwnerShipHold(holds(1), holds(0), boat.id, { apple: MANIFEST_QUANTITY });
  const holdContainer = cargoAddress(initialHold.id);

  // Confirm destination depot inbound capacity hold exists before loss.
  const preLossDepotRows = await querySql(
    `SELECT * FROM freight_lot WHERE id = 'warehouse:${DESTINATION_DEPOT_ID}'`,
  );
  const ledgerCol = preLossDepotRows[0].schema.elements.findIndex((e) => e.name.some === 'ledger');
  assert(ledgerCol >= 0, 'Missing ledger column in freight_lot SQL readback');
  assert(
    preLossDepotRows[0].rows.length === 1,
    `Expected destination depot row warehouse:${DESTINATION_DEPOT_ID}, got ${preLossDepotRows[0].rows.length}`,
  );
  const preLossDepot = JSON.parse(String(preLossDepotRows[0].rows[0]![ledgerCol])) as {
    holds: { lotId: string; quantity: number }[];
  };
  assert.equal(
    preLossDepot.holds
      .filter((h) => h.lotId === transit.lotId)
      .reduce((sum, h) => sum + h.quantity, 0),
    MANIFEST_QUANTITY,
    'Expected destination depot inbound capacity hold while aboard ship',
  );

  // Also load 3 personal planks into the same ship hold to verify full hold conservation.
  const plankCell = findCarriedCell(1, 'plank')!;
  assert(plankCell, 'Expected planks in client 1 backpack');
  await clients[1]!.connection.reducers.quickMoveMenuItem({
    fromContainer: plankCell.container,
    fromIndex: plankCell.index,
    toContainers: [holdContainer],
  });
  await until(
    'personal planks loaded in ship hold',
    () =>
      itemCount(1, 'plank') === 0 &&
      holds(1).some(
        (h) =>
          h.boatId === boat.id &&
          h.cells.some((c) => c.itemKind === 'plank' && c.quantity === INITIAL_OWNER_PLANKS),
      ),
  );
  const loadedHold = verifyOwnerShipHold(holds(1), holds(0), boat.id, {
    apple: MANIFEST_QUANTITY,
    plank: INITIAL_OWNER_PLANKS,
  });
  const appleHoldCell = loadedHold.cells.find((c) => c.itemKind === 'apple')!;
  const plankHoldCell = loadedHold.cells.find((c) => c.itemKind === 'plank')!;

  // 5. Verify commercial hold removal guard across all menu removal surfaces,
  //    while allowing internal hold sorting and non-manifested cargo movement.
  await assert.rejects(
    clients[1]!.connection.reducers.quickMoveMenuItem({
      fromContainer: holdContainer,
      fromIndex: appleHoldCell.index,
      toContainers: ['backpack', 'hotbar'],
    }),
    /Unload the freight at its destination first/,
    'quickMoveMenuItem must reject removing manifested freight from hold',
  );
  await assert.rejects(
    clients[1]!.connection.reducers.throwMenuItem({
      container: holdContainer,
      index: appleHoldCell.index,
      wholeStack: false,
    }),
    /Unload the freight at its destination first/,
    'throwMenuItem must reject dropping manifested freight from hold',
  );
  await assert.rejects(
    clients[1]!.connection.reducers.moveInventoryItem({
      fromContainer: holdContainer,
      fromIndex: appleHoldCell.index,
      toContainer: 'backpack',
      toIndex: 4,
      quantity: 1,
    }),
    /Unload the freight at its destination first/,
    'moveInventoryItem must reject withdrawing manifested freight from hold',
  );
  await assert.rejects(
    clients[1]!.connection.reducers.inventoryCursorClick({
      container: holdContainer,
      index: appleHoldCell.index,
      button: 'left',
    }),
    /Unload the freight at its destination first/,
    'inventoryCursorClick must reject lifting manifested freight into cursor',
  );
  await assert.rejects(
    shipFreight(1, 'unload', transit.lotId),
    /vessel_out_of_port_reach|wrong_destination_quay/i,
    'Cannot unload at origin quay',
  );
  await assert.rejects(
    shipFreight(1, 'cancel', transit.lotId),
    /Shipment changed/,
    'Cannot cancel commercial freight once loaded aboard ship',
  );

  // Sorting manifested apples inside the same hold remains allowed.
  const freeHoldSlot = Array.from({ length: loadedHold.capacity }, (_, idx) => idx).find(
    (idx) => !loadedHold.cells.some((c) => c.index === idx),
  )!;
  await clients[1]!.connection.reducers.moveInventoryItem({
    fromContainer: holdContainer,
    fromIndex: appleHoldCell.index,
    toContainer: holdContainer,
    toIndex: freeHoldSlot,
    quantity: MANIFEST_QUANTITY,
  });
  await until(
    'manifested apples sorted inside hold',
    () =>
      holds(1)
        .find((h) => h.boatId === boat.id)
        ?.cells.some((c) => c.index === freeHoldSlot && c.itemKind === 'apple' && c.quantity === MANIFEST_QUANTITY) ===
      true,
  );
  // Non-manifested cargo (1 plank) can move out and back in without tripping manifest guard.
  await clients[1]!.connection.reducers.moveInventoryItem({
    fromContainer: holdContainer,
    fromIndex: plankHoldCell.index,
    toContainer: 'backpack',
    toIndex: 5,
    quantity: 1,
  });
  await until('non-manifested plank moved to backpack', () => itemCount(1, 'plank') === 1);
  await clients[1]!.connection.reducers.moveInventoryItem({
    fromContainer: 'backpack',
    fromIndex: 5,
    toContainer: holdContainer,
    toIndex: plankHoldCell.index,
    quantity: 1,
  });
  await until(
    'non-manifested plank returned to hold',
    () =>
      itemCount(1, 'plank') === 0 &&
      holds(1)
        .find((h) => h.boatId === boat.id)
        ?.cells.some((c) => c.itemKind === 'plank' && c.quantity === INITIAL_OWNER_PLANKS) === true,
  );
  console.log('PASS hold removal guard verified (removals rejected, internal sort & non-manifested move allowed)');

  // 6. Verify non-owner isolation even when non-owner boards owner's sloop.
  await clients[1]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until('client 1 dismounted sloop', () => db(1).worldNpc.id.find(boat.id)?.rider === undefined);
  await visit(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 217, tileY: 401 });
  await visit(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 });
  await clients[0]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until(
    'client 0 temporarily boarded sloop',
    () => db(0).worldNpc.id.find(boat.id)?.rider?.toHexString() === clients[0]!.identityHex,
  );
  assert.deepEqual(holds(0), [], 'Boarding another player’s boat must grant zero own_ship_holds');
  assert.deepEqual(shipments(0), [], 'Boarding another player’s boat must grant zero own_shipment');
  await assert.rejects(
    clients[0]!.connection.reducers.quickMoveMenuItem({
      fromContainer: holdContainer,
      fromIndex: freeHoldSlot,
      toContainers: ['backpack', 'hotbar'],
    }),
    /container_not_found|cargo_unavailable/,
    'Non-owner cannot access another player’s ship hold',
  );
  await assert.rejects(
    shipFreight(0, 'unload', transit.lotId),
    /hands_occupied|Shipment changed/,
    'Non-owner cannot act on another player’s commercial shipment',
  );
  await clients[0]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until('client 0 dismounted sloop', () => db(0).worldNpc.id.find(boat.id)?.rider === undefined);

  // Client 1 remounts so authoritative sinkBoat also exercises occupied-vessel dismount + recovery.
  await visit(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 217, tileY: 401 });
  await visit(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 });
  await clients[1]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until(
    'client 1 remounted sloop',
    () => db(1).worldNpc.id.find(boat.id)?.rider?.toHexString() === clients[1]!.identityHex,
  );
  console.log('PASS non-owner hold & shipment isolation verified');

  // 7. Destroy the vessel through the real authoritative combat projectile -> sinkBoat path.
  await visit(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 });
  const bowCell = [...db(0).ownPlayerContainerCells.iter()].find(
    (cell) => cell.container === 'hotbar' && cell.itemKind === 'bow',
  );
  assert(bowCell, 'Expected starter bow in client 0 hotbar');
  await clients[0]!.connection.reducers.selectHotbar({ slot: bowCell.index });
  const initialHealth = db(0).worldNpc.id.find(boat.id)!.health;
  let shotsFired = 0;
  const chargeMs = 500;
  for (let shot = 0; shot < initialHealth + 6; shot++) {
    const liveBoat = db(0).worldNpc.id.find(boat.id);
    if (!liveBoat) break;
    const beforeHealth = liveBoat.health;
    await until('shooter vigour ready', () => stats(0).vigourCenti >= 2500, 15000);
    const shooterPos = positionOf(0);
    const { aimX, aimY } = computeBowAimToBoat(shooterPos, liveBoat, chargeMs);
    await clients[0]!.connection.reducers.useSelected({
      verb: 'aimed_use',
      targetKind: '',
      entityId: 0n,
      tileX: 0,
      tileY: 0,
      actionId: '',
      quantity: 0,
      phase: 'begin',
      aimX: 0,
      aimY: 0,
      chargeMs: 0,
      equipmentIndex: 0,
    });
    await sleep(540);
    await clients[0]!.connection.reducers.useSelected({
      verb: 'aimed_use',
      targetKind: '',
      entityId: 0n,
      tileX: 0,
      tileY: 0,
      actionId: '',
      quantity: 0,
      phase: 'fire',
      aimX,
      aimY,
      chargeMs,
      equipmentIndex: 0,
    });
    shotsFired += 1;
    await until(
      `boat damaged by arrow ${shotsFired}`,
      () => {
        const next = db(0).worldNpc.id.find(boat.id);
        return next == null || next.health < beforeHealth;
      },
      10000,
    );
    // Allow minimum bow swing cooldown to clear before next draw.
    await sleep(350);
  }
  await until(
    'boat sunk on both clients',
    () => db(0).worldNpc.id.find(boat.id) == null && db(1).worldNpc.id.find(boat.id) == null,
    15000,
  );
  assert(
    shotsFired >= initialHealth,
    `Expected at least ${initialHealth} authoritative hits to sink sloop, observed ${shotsFired}`,
  );
  console.log('PASS authoritative vessel destruction via real bow projectiles -> sinkBoat', {
    boatId: String(boat.id),
    initialHealth,
    shotsFired,
  });

  // 8. Verify owner-only exactly-once cargo recovery (ship_hold -> inventory_overflow -> backpack/hotbar).
  await until('shipment transitioned to recovered', () => shipments(1)[0]?.status === 'recovered', 15000);
  verifyOwnerShipment(shipments(1), shipments(0), {
    lotId: transit.lotId,
    status: 'recovered',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: true,
  });
  await until(
    'owner recovered exact goods and drained overflow',
    () =>
      itemCount(1, 'apple') === INITIAL_OWNER_APPLES &&
      itemCount(1, 'plank') === INITIAL_OWNER_PLANKS &&
      overflow(1).length === 0 &&
      holds(1).length === 0,
    15000,
  );
  // Let an extra 1 Hz maintenance cycle run to prove no second drain or duplicate goods appear.
  await sleep(1500);
  verifyRecoveredBalancesAndInventory({
    phase: 'post-loss',
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    expectedOwnerApples: INITIAL_OWNER_APPLES,
    expectedOwnerPlanks: INITIAL_OWNER_PLANKS,
    expectedBystanderApples: 0,
    expectedBystanderPlanks: 0,
    ownerOverflow: overflow(1),
    bystanderOverflow: overflow(0),
    ownerHolds: holds(1),
    bystanderHolds: holds(0),
    currentWallets: [wallet(0), wallet(1)],
    baselineWallets,
  });
  const tickAfterLoss = clock();
  console.log('PASS owner-only exactly-once cargo recovery verified', {
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    wallets: [String(wallet(0)), String(wallet(1))],
  });

  // 9. Verify post-recovery retries are rejected without duplicate goods or payout.
  await assertPostRecoveryRetriesRejected(transit.lotId, 'post-loss');
  verifyRecoveredBalancesAndInventory({
    phase: 'post-retry',
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    expectedOwnerApples: INITIAL_OWNER_APPLES,
    expectedOwnerPlanks: INITIAL_OWNER_PLANKS,
    expectedBystanderApples: 0,
    expectedBystanderPlanks: 0,
    ownerOverflow: overflow(1),
    bystanderOverflow: overflow(0),
    ownerHolds: holds(1),
    bystanderHolds: holds(0),
    currentWallets: [wallet(0), wallet(1)],
    baselineWallets,
  });
  console.log('PASS post-recovery retries rejected with no duplicate goods or payout');

  // 10. Verify full SDK disconnect + reconnect of both clients.
  leave(0);
  leave(1);
  await sleep(300);
  await join(0);
  await join(1);
  await sleep(1500);
  assert(
    db(0).worldNpc.id.find(boat.id) == null && db(1).worldNpc.id.find(boat.id) == null,
    'Sunk boat must stay absent after reconnect',
  );
  verifyOwnerShipment(shipments(1), shipments(0), {
    lotId: transit.lotId,
    status: 'recovered',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: true,
  });
  verifyRecoveredBalancesAndInventory({
    phase: 'post-reconnect',
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    expectedOwnerApples: INITIAL_OWNER_APPLES,
    expectedOwnerPlanks: INITIAL_OWNER_PLANKS,
    expectedBystanderApples: 0,
    expectedBystanderPlanks: 0,
    ownerOverflow: overflow(1),
    bystanderOverflow: overflow(0),
    ownerHolds: holds(1),
    bystanderHolds: holds(0),
    currentWallets: [wallet(0), wallet(1)],
    baselineWallets,
  });
  await assertPostRecoveryRetriesRejected(transit.lotId, 'post-reconnect');
  const tickAfterReconnect = clock();
  assert(tickAfterReconnect >= tickAfterLoss, 'World clock regressed across reconnect');

  const checkpoint: RecoveryCheckpoint = {
    lotId: transit.lotId,
    boatId: String(boat.id),
    ownerId: clients[1]!.identityHex,
    baselineWallets: [String(baselineWallets[0]), String(baselineWallets[1])],
    tickAfterLoss: String(tickAfterLoss),
    tickAfterReconnect: String(tickAfterReconnect),
    shotsFired,
  };
  writeFileSync('checkpoint.json', JSON.stringify(checkpoint, null, 2));
  console.log('PASS reconnect continuity and retry rejection verified', checkpoint);
}

function checkLedgerSnapshot(prefix: string) {
  const checkpoint = readJson<RecoveryCheckpoint>('checkpoint.json');
  const summary = verifyFreightRecoveryLedger({
    freightLotSnapshot: readJson(`${prefix}-freight_lot.json`),
    shipHoldSnapshot: readJson(`${prefix}-ship_hold.json`),
    overflowSnapshot: readJson(`${prefix}-inventory_overflow.json`),
    sloopSnapshot: readJson(`${prefix}-orchard_sloop.json`),
    lotId: checkpoint.lotId,
    ownerId: checkpoint.ownerId,
    boatId: BigInt(checkpoint.boatId),
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destinationDepotId: DESTINATION_DEPOT_ID,
  });
  console.log(`PASS SQL ledger snapshot verified (${prefix})`, summary);
}

async function runRestartVerification() {
  checkLedgerSnapshot('post-restart');
  const checkpoint = readJson<RecoveryCheckpoint>('checkpoint.json');
  const boatId = BigInt(checkpoint.boatId);
  const baselineWallets: readonly [bigint, bigint] = [
    BigInt(checkpoint.baselineWallets[0]),
    BigInt(checkpoint.baselineWallets[1]),
  ];

  // Wait an extra 1 Hz maintenance interval after disk restart to ensure no ghost drain occurs.
  await sleep(1500);
  assert(clock() >= BigInt(checkpoint.tickAfterReconnect), 'World clock regressed across disk restart');
  assert(
    db(0).worldNpc.id.find(boatId) == null && db(1).worldNpc.id.find(boatId) == null,
    'Sunk boat must stay absent after disk restart',
  );
  verifyOwnerShipment(shipments(1), shipments(0), {
    lotId: checkpoint.lotId,
    status: 'recovered',
    itemKind: 'apple',
    quantity: MANIFEST_QUANTITY,
    destination: 'orchard',
    atQuay: true,
  });
  verifyRecoveredBalancesAndInventory({
    phase: 'post-disk-restart',
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    expectedOwnerApples: INITIAL_OWNER_APPLES,
    expectedOwnerPlanks: INITIAL_OWNER_PLANKS,
    expectedBystanderApples: 0,
    expectedBystanderPlanks: 0,
    ownerOverflow: overflow(1),
    bystanderOverflow: overflow(0),
    ownerHolds: holds(1),
    bystanderHolds: holds(0),
    currentWallets: [wallet(0), wallet(1)],
    baselineWallets,
  });
  await assertPostRecoveryRetriesRejected(checkpoint.lotId, 'post-disk-restart');

  // Verify recovery does not permanently wedge future commercial shipping:
  // calling shipFreight('orchard', lotId) away from the stable must hit the
  // location guard rather than 'Finish the current shipment first.'.
  await assert.rejects(
    shipFreight(1, 'orchard', checkpoint.lotId),
    /Visit the stable loading pad on foot/,
    'Expected recovered shipment to unblock future dispatch (only blocked by distance from stable)',
  );

  // Confirm post-restart retries left goods and wallets completely unchanged.
  verifyRecoveredBalancesAndInventory({
    phase: 'post-disk-restart-after-retries',
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    bystanderApples: itemCount(0, 'apple'),
    bystanderPlanks: itemCount(0, 'plank'),
    expectedOwnerApples: INITIAL_OWNER_APPLES,
    expectedOwnerPlanks: INITIAL_OWNER_PLANKS,
    expectedBystanderApples: 0,
    expectedBystanderPlanks: 0,
    ownerOverflow: overflow(1),
    bystanderOverflow: overflow(0),
    ownerHolds: holds(1),
    bystanderHolds: holds(0),
    currentWallets: [wallet(0), wallet(1)],
    baselineWallets,
  });
  console.log('PASS disk restart continuity, ledger durability, and retry rejection verified', {
    lotId: checkpoint.lotId,
    boatId: checkpoint.boatId,
    tick: String(clock()),
    ownerApples: itemCount(1, 'apple'),
    ownerPlanks: itemCount(1, 'plank'),
    wallets: [String(wallet(0)), String(wallet(1))],
  });
}

try {
  if (phase === 'ledger-check') {
    checkLedgerSnapshot('post-loss');
  } else {
    await join(0);
    await join(1);
    if (phase === 'scenario') {
      await runScenario();
    } else if (phase === 'restart') {
      await runRestartVerification();
    } else {
      throw Error(`Unknown freight-recovery phase: ${phase}`);
    }
  }
} finally {
  leave(0);
  leave(1);
}
