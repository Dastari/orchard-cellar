import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  AUTHORITY_TICKS_PER_DAY,
  bootstrapContentRegistry,
  collisionMapForCompiledMapDocument,
  compileMapDocument,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  dayProgressAtClockTime,
  HOMESTEAD_ENTRY_TILE,
  parseMapDocumentV3,
  PLAYER_HITBOX_FOOT_OFFSET,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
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
  findWillowharbourHomesteadAnchors,
  parseInnHouseholdAccount,
  parseOwnEnterpriseSnapshot,
  verifyCompetingOwnerIsolation,
  verifyShiftWageAndConservation,
  type HouseholdAccountSnapshot,
  type ParsedOwnEnterpriseSnapshot,
  type SqlQueryResult,
} from './workshop-shift-helpers.js';

const port = Number(process.argv[2]);
const phase = process.argv[3]!;
const mapPath = process.argv[4]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
assert(phase === 'shift' || phase === 'restart', `Unknown phase: ${phase}`);

const target = {
  host: 'http://127.0.0.1:' + port,
  database: 'orchard-workshop-shift-' + port,
};

const registry = bootstrapContentRegistry();
const carpenter = registry.npcs.get('npc:willow_carpenter')!;
const carpenterId = BigInt(carpenter.runtimeId);
const carpenterHousehold = 'npc:willow_carpenter';
const carpenterSpace = [...registry.spaces.values()].find((s) => s.spaceId === carpenter.home.spaceId)!;
const carpenterDoor = carpenterSpace.portals!.find((p) => p.toSpace === carpenterSpace.id)!;

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

const SHIFT_START_TICK = atHour(18, 30);
const SHIFT_END_TICK = atHour(20, 30);
const SHIFT_WAGE_BRONZE = 16;
const SHIFT_TARGET_WORK_UNITS = 8; // 8 cranks = 2 wood -> 8 plank
const SHIFT_WORK_CADENCE_TICKS = 5;
const FUND_BRONZE = 40;
const MID_WITHDRAW_BRONZE = 4;
const HAND_MILL_TILE = { tileX: HOMESTEAD_ENTRY_TILE.tileX, tileY: HOMESTEAD_ENTRY_TILE.tileY - 3 } as const;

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
    'workshop_shift_subscription_' + i,
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error('subscription failed for client ' + i)))
        .subscribe([
          tables.worldNpc.where((row) => row.id.eq(carpenterId)),
          tables.playerPublic,
          tables.playerPosition,
          tables.ownWallet,
          tables.ownPlayerContainerCells,
          tables.worldClock,
          tables.spacePortal,
          tables.homestead,
          tables.worldEnvironment,
          tables.ownEnterprise,
          tables.ownWorkshop,
          tables.ownAdminMutationPreviews,
        ]);
    }),
    60000,
  );
}

const db = (i: number) => clients[i]!.connection.db;
const wallet = (i: number) => [...db(i).ownWallet.iter()][0]!.balanceBronze;
const posOf = (i: number) => db(i).playerPosition.identity.find(clients[i]!.identity)!;
const npc = (i: number) => db(i).worldNpc.id.find(carpenterId);
const enterpriseRows = (i: number) => [...db(i).ownEnterprise.iter()];
const workshopRows = (i: number) => [...db(i).ownWorkshop.iter()];
/** What the machines of a workshop hold. The staff view does not carry this. */
const machinesOf = (i: number, spaceId: number) =>
  (
    JSON.parse(workshopRows(i).find((row) => row.spaceId === spaceId)!.stateJson) as {
      machines: { id: number; input: { kind: string; count: number }[]; output: { kind: string; count: number }[] }[];
    }
  ).machines;
const clockTick = () => db(0).worldClock.id.find(0)!.authorityTick;
const calendarOffset = () => db(0).worldEnvironment.id.find(0)!.cropCalendarOffset ?? 0n;
const calendarTickNow = () => clockTick() + calendarOffset();

async function until(label: string, check: () => boolean, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) {
      const n = npc(0);
      const ent = enterpriseRows(0)[0]?.snapshotJson;
      const summary = ent
        ? (() => {
            const parsed = JSON.parse(ent) as ParsedOwnEnterpriseSnapshot;
            return {
              rev: parsed.state.revision,
              contracts: parsed.state.contracts.map((c) => ({
                id: c.id,
                att: c.attendance,
                blocker: c.blocker,
                work: c.currentShift?.workUnits,
                settled: c.currentShift?.settled,
              })),
              receipts: parsed.state.receipts.length,
            };
          })()
        : null;
      throw Error(
        `Timeout ${label}: npc=${JSON.stringify(
          n
            ? {
                spaceId: n.spaceId,
                tileX: Math.floor(n.x / TILE_SIZE_FIXED),
                tileY: Math.floor(n.y / TILE_SIZE_FIXED),
                moving: n.moving,
                dir: n.wanderDirection,
              }
            : null,
        )} cal=${calendarTickNow()} ent=${JSON.stringify(summary)}`,
      );
    }
    await sleep(50);
  }
}

function querySql(sql: string): Promise<SqlQueryResult[]> {
  const publisher = JSON.parse(readFileSync('identity-0.json', 'utf8')) as { token: string };
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: `/v1/database/${target.database}/sql`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${publisher.token}`,
          'Content-Type': 'text/plain',
          'Content-Length': Buffer.byteLength(sql),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode ?? 500) >= 400) {
            reject(new Error(`SQL query failed (${res.statusCode}): ${text}`));
            return;
          }
          resolve(JSON.parse(text) as SqlQueryResult[]);
        });
      },
    );
    req.on('error', reject);
    req.write(sql);
    req.end();
  });
}

async function readHousehold(householdId: string): Promise<HouseholdAccountSnapshot> {
  const results = await querySql("SELECT snapshot FROM inn_supply WHERE town = 'willowharbour'");
  return parseInnHouseholdAccount(results, householdId);
}

type Site = { spaceId: number; tileX: number; tileY: number };
type AdminSetup =
  | { player: number; point: Site }
  | { player: number; slot: { area: string; index: number; itemKind: string; quantity: number } }
  | { player: number; give: { itemKind: string; quantity: number }[] }
  | { player: number; deltaBronze: string };

let adminSeq = 0;

async function adminAttempt(setup: AdminSetup) {
  const clientMutationId = 'workshop-shift-' + Date.now() + '-' + adminSeq++;
  const reducers = clients[0]!.connection.reducers;
  const procedures = clients[0]!.connection.procedures;
  const targetClient = clients[setup.player]!;

  async function apply(preview?: { baseVersion: string; fingerprint: string }) {
    const common = {
      clientMutationId,
      reason: 'Disposable workshop shift fixture',
      dryRun: !preview,
      previewFingerprint: preview?.fingerprint,
    };
    if ('point' in setup) {
      return reducers.adminTeleportPlayer({
        ...common,
        identity: targetClient.identity,
        ...setup.point,
        expectedBaseVersion: preview?.baseVersion ?? '',
      });
    }
    if ('slot' in setup) {
      const expectedBaseVersion =
        preview?.baseVersion ??
        (JSON.parse(await procedures.adminPlayerInventory({ identity: targetClient.identityHex })) as {
          version: string;
        }).version;
      return reducers.adminSetSlot({
        ...common,
        identity: targetClient.identity,
        expectedBaseVersion,
        area: setup.slot.area,
        index: setup.slot.index,
        stack: {
          itemKind: setup.slot.itemKind,
          quantity: setup.slot.quantity,
          durability: undefined,
        },
      });
    }
    if ('give' in setup) {
      const expectedBaseVersion =
        preview?.baseVersion ??
        (JSON.parse(await procedures.adminPlayerInventory({ identity: targetClient.identityHex })) as {
          version: string;
        }).version;
      return reducers.adminGiveItems({
        ...common,
        identity: targetClient.identity,
        expectedBaseVersion,
        stacks: setup.give.map((s) => ({
          itemKind: s.itemKind,
          quantity: s.quantity,
          durability: undefined,
        })),
      });
    }
    const expectedBaseVersion =
      preview?.baseVersion ??
      (JSON.parse(await procedures.adminPlayerSnapshot({ identity: targetClient.identityHex })) as {
        version: string;
      }).version;
    return reducers.adminSetWallet({
      ...common,
      identity: targetClient.identity,
      expectedBaseVersion,
      deltaBronze: setup.deltaBronze,
    });
  }

  await apply();
  const preview = () =>
    [...db(0).ownAdminMutationPreviews.iter()].find((p) => p.clientMutationId === clientMutationId);
  await until('admin preview ' + clientMutationId, () => !!preview());
  await apply(preview()!);
}

async function admin(setup: AdminSetup) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await adminAttempt(setup);
    } catch (error) {
      if (attempt >= 40 || !/admin_world_revision_conflict|admin_preview_stale/.test(String(error))) {
        throw error;
      }
    }
  }
}

async function setShiftClock(day: number, tickOfDay: number) {
  const calendarTick = BigInt(day) * BigInt(AUTHORITY_TICKS_PER_DAY) + BigInt(tickOfDay);
  await clients[0]!.connection.reducers.setWorldTime({ calendarTick });
  await until('clock sync', () => {
    const now = calendarTickNow();
    return now >= calendarTick && now <= calendarTick + 200n;
  });
}

async function establishHomestead(
  i: number,
  anchors: readonly { readonly tileX: number; readonly tileY: number }[],
): Promise<{ spaceId: number; tileX: number; tileY: number }> {
  await admin({
    player: i,
    slot: { area: 'hotbar', index: 0, itemKind: 'homestead_deed', quantity: 1 },
  });
  await until('deed in slot 0', () =>
    [...db(i).ownPlayerContainerCells.iter()].some(
      (c) => c.container === 'hotbar' && c.index === 0 && c.itemKind === 'homestead_deed',
    ),
  );
  await clients[i]!.connection.reducers.selectHotbar({ slot: 0 });

  const place = (tileX: number, tileY: number) => clients[i]!.connection.reducers.useSelected({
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
  if (i === 0) {
    // This site was accepted on the archived map and trapped the Carpenter.
    await admin({ player: i, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 149, tileY: 409 } });
    await assert.rejects(place(149, 407), /homestead_site_blocked/);
    console.log('PASS deed rejected over Carpenter doorway, reusing the same deed');
  }

  for (const anchor of anchors) {
    try {
      await admin({
        player: i,
        point: { spaceId: TOPSIDE_SPACE_ID, tileX: anchor.tileX, tileY: anchor.tileY + 2 },
      });
    } catch (error) {
      if (String(error).includes('admin_position_blocked')) continue;
      throw error;
    }
    try {
      await place(anchor.tileX, anchor.tileY);
      await until('homestead row for ' + i, () =>
        [...db(i).homestead.iter()].some((h) => h.owner.toHexString() === clients[i]!.identityHex),
      );
      const home = [...db(i).homestead.iter()].find(
        (h) => h.owner.toHexString() === clients[i]!.identityHex,
      )!;
      await until('homestead portals for ' + home.spaceId, () =>
        Boolean(db(i).spacePortal.id.find(home.spaceId * 2) && db(i).spacePortal.id.find(home.spaceId * 2 + 1)),
      );
      console.log('Established homestead', i, {
        spaceId: home.spaceId,
        tileX: home.overworldTileX,
        tileY: home.overworldTileY,
      });
      return { spaceId: home.spaceId, tileX: home.overworldTileX, tileY: home.overworldTileY };
    } catch (error) {
      if (/homestead_site_blocked|placement_blocked|tile_blocked|out_of_range/i.test(String(error))) {
        continue;
      }
      throw error;
    }
  }
  throw new Error('Failed to place homestead for client ' + i);
}

async function enterHomestead(i: number, spaceId: number) {
  const enter = db(i).spacePortal.id.find(spaceId * 2)!;
  assert(enter, `Missing enter portal for homestead ${spaceId}`);
  await admin({
    player: i,
    point: { spaceId: TOPSIDE_SPACE_ID, tileX: enter.fromTileX, tileY: enter.fromTileY },
  });
  await clients[i]!.connection.reducers.usePortal({ portalId: enter.id });
  await until(`client ${i} entered homestead ${spaceId}`, () => posOf(i).spaceId === spaceId);
}

async function exitHomestead(i: number, spaceId: number) {
  const exit = db(i).spacePortal.id.find(spaceId * 2 + 1)!;
  assert(exit, `Missing exit portal for homestead ${spaceId}`);
  await admin({
    player: i,
    point: { spaceId, tileX: exit.fromTileX, tileY: exit.fromTileY },
  });
  await clients[i]!.connection.reducers.usePortal({ portalId: exit.id });
  await until(`client ${i} exited homestead ${spaceId}`, () => posOf(i).spaceId === TOPSIDE_SPACE_ID);
}

async function setupHandMill(i: number, spaceId: number) {
  await admin({ player: i, give: [{ itemKind: 'wood', quantity: 12 }] });
  await until('wood in inventory ' + i, () =>
    [...db(i).ownPlayerContainerCells.iter()]
      .filter((c) => c.itemKind === 'wood')
      .reduce((sum, c) => sum + c.quantity, 0) >= 12,
  );
  await until('ownWorkshop ready ' + i, () => workshopRows(i).some((w) => w.spaceId === spaceId));
  await clients[i]!.connection.reducers.workshopAction({
    commandJson: JSON.stringify({
      revision: 0,
      op: 'place',
      kind: 'hand_mill',
      tileX: HAND_MILL_TILE.tileX,
      tileY: HAND_MILL_TILE.tileY,
      direction: 'east',
    }),
  });
  await until('hand_mill placed ' + i, () => {
    const row = workshopRows(i).find((w) => w.spaceId === spaceId);
    if (!row) return false;
    const works = JSON.parse(row.stateJson) as { revision: number; machines: { id: number; kind: string }[] };
    return works.revision === 1 && works.machines.some((m) => m.id === 1 && m.kind === 'hand_mill');
  });
  await clients[i]!.connection.reducers.workshopAction({
    commandJson: JSON.stringify({
      revision: 1,
      op: 'deposit',
      id: 1,
      kind: 'wood',
      count: 4,
    }),
  });
  await until('hand_mill stocked ' + i, () => {
    const row = workshopRows(i).find((w) => w.spaceId === spaceId);
    if (!row) return false;
    const works = JSON.parse(row.stateJson) as {
      revision: number;
      machines: { id: number; input: { kind: string; count: number }[] }[];
    };
    return works.revision === 2 && works.machines[0]?.input.some((s) => s.kind === 'wood' && s.count === 4) === true;
  });
}

async function sendEnterprise(
  i: number,
  requestId: string,
  op: string,
  params: Record<string, unknown> = {},
  explicitRevision?: number,
) {
  let revision = explicitRevision;
  if (revision === undefined) {
    const snap = parseOwnEnterpriseSnapshot(enterpriseRows(i), clients[i]!.identityHex);
    revision = snap.state.revision;
  }
  await clients[i]!.connection.reducers.enterpriseCommand({
    commandJson: JSON.stringify({ requestId, revision, op, ...params }),
  });
}

async function waitForRequest(
  i: number,
  spaceId: number,
  requestId: string,
): Promise<ParsedOwnEnterpriseSnapshot> {
  let latest: ParsedOwnEnterpriseSnapshot | null = null;
  await until(`enterprise request ${requestId}`, () => {
    const rows = enterpriseRows(i);
    if (rows.length !== 1) return false;
    const parsed = parseOwnEnterpriseSnapshot(rows, clients[i]!.identityHex, spaceId);
    if (parsed.state.requests.some((r) => r.id === requestId)) {
      latest = parsed;
      return true;
    }
    return false;
  });
  return latest!;
}

interface PersistedShiftState {
  readonly spaceIdA: number;
  readonly spaceIdB: number;
  readonly initialWalletA: string;
  readonly walletAfterMidWithdrawA: string;
  readonly revisionAfterShift: number;
  readonly receiptId: string;
  readonly householdEarnedBefore: number;
  readonly householdEarnedAfterShift: number;
  readonly operatingAfterMidWithdraw: number;
}

async function runShiftPhase() {
  const archiveRaw = readFileSync(mapPath, 'utf8').trim();
  await subscribeChunkInputs(clients[0]!);
  await publishFixtureMap(clients[0]!, archiveRaw, 0, process.cwd() + '/fixture');
  await clients[0]!.connection.reducers.setChunkAuthority({ mode: 'on' });
  console.log('Published archived map with chunk authority on');

  // Stage clock to off-duty evening (18:05, Day 0) so Carpenter (08:00-18:00) is off village duty.
  await setShiftClock(0, atHour(18, 5));
  await until('carpenter npc present', () => !!npc(0));
  console.log('Carpenter initial state:', {
    spaceId: npc(0)!.spaceId,
    tileX: Math.floor(npc(0)!.x / TILE_SIZE_FIXED),
    tileY: Math.floor(npc(0)!.y / TILE_SIZE_FIXED),
    dir: npc(0)!.wanderDirection,
  });

  // Compute clear Willowharbour homestead sites near Carpenter's door while keeping
  // a clear buffer around every topside portal entrance/exit tile.
  const portalExclusions = [...db(0).spacePortal.iter()].flatMap((p) => [
    ...(p.fromSpace === TOPSIDE_SPACE_ID ? [{ tileX: p.fromTileX, tileY: p.fromTileY }] : []),
    ...(p.toSpace === TOPSIDE_SPACE_ID ? [{ tileX: p.toTileX, tileY: p.toTileY }] : []),
  ]);
  const doc = parseMapDocumentV3(archiveRaw);
  const compiled = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc)));
  const anchorsA = findWillowharbourHomesteadAnchors(
    compiled.blocked,
    compiled.width,
    compiled.height,
    carpenterDoor.fromTileX,
    carpenterDoor.fromTileY,
    portalExclusions,
    32,
  );
  assert(anchorsA.length >= 2, 'Expected clear Willowharbour homestead anchors near Carpenter');
  const homeA = await establishHomestead(0, anchorsA);
  const anchorsB = findWillowharbourHomesteadAnchors(
    compiled.blocked,
    compiled.width,
    compiled.height,
    carpenterDoor.fromTileX,
    carpenterDoor.fromTileY,
    [...portalExclusions, { tileX: homeA.tileX, tileY: homeA.tileY }],
    32,
  );
  assert(anchorsB.length >= 1, 'Expected clear second Willowharbour homestead anchor');
  const homeB = await establishHomestead(1, anchorsB);

  // Give both owners 200 bronze for deterministic debit/credit conservation checks.
  await admin({ player: 0, deltaBronze: '200' });
  await admin({ player: 1, deltaBronze: '200' });
  await until('wallets funded by fixture', () => wallet(0) >= 200n && wallet(1) >= 200n);
  const initialWalletA = wallet(0);

  // Verify ownEnterprise is empty while on topside, then enters and exposes redacted snapshot inside Homestead A.
  assert.deepEqual(enterpriseRows(0), [], 'ownEnterprise must be empty outside homestead');
  await enterHomestead(0, homeA.spaceId);
  await until('ownEnterprise visible in Homestead A', () => enterpriseRows(0).length === 1);
  const initialSnapA = parseOwnEnterpriseSnapshot(enterpriseRows(0), clients[0]!.identityHex, homeA.spaceId);
  assert.equal(initialSnapA.walletBronze, initialWalletA.toString(10));
  console.log('PASS ownEnterprise scoping and privacy redaction verified for Client 0');

  // Place and stock hand mills in both Homestead A and Homestead B.
  await setupHandMill(0, homeA.spaceId);
  await enterHomestead(1, homeB.spaceId);
  await until('ownEnterprise visible in Homestead B', () => enterpriseRows(1).length === 1);
  await setupHandMill(1, homeB.spaceId);
  console.log('PASS hand_mill placed and stocked with 4 wood in both Homestead A and Homestead B');

  // 1. Fund enterprise treasury + verify idempotent replay + reject altered-payload replay.
  await sendEnterprise(0, 'fund-a-1', 'fund', { amountBronze: FUND_BRONZE });
  const fundedSnap = await waitForRequest(0, homeA.spaceId, 'fund-a-1');
  assert.equal(fundedSnap.state.operatingBronze, FUND_BRONZE);
  assert.equal(fundedSnap.availableBronze, FUND_BRONZE);
  assert.equal(wallet(0), initialWalletA - BigInt(FUND_BRONZE));
  assert.equal(fundedSnap.walletBronze, wallet(0).toString(10));

  // Exact replay of fund-a-1 must NOT debit wallet a second time.
  await sendEnterprise(0, 'fund-a-1', 'fund', { amountBronze: FUND_BRONZE }, 0);
  await sleep(150);
  assert.equal(wallet(0), initialWalletA - BigInt(FUND_BRONZE), 'Replayed fund debited wallet twice');
  const afterReplay = parseOwnEnterpriseSnapshot(enterpriseRows(0), clients[0]!.identityHex, homeA.spaceId);
  assert.equal(afterReplay.state.operatingBronze, FUND_BRONZE);

  // Altered-payload replay with same requestId must reject and preserve wallet.
  await assert.rejects(
    sendEnterprise(0, 'fund-a-1', 'fund', { amountBronze: FUND_BRONZE * 2 }, 0),
    /Request ID reused with altered payload/,
  );
  assert.equal(wallet(0), initialWalletA - BigInt(FUND_BRONZE));
  console.log('PASS funding, idempotent replay, and altered-payload rejection verified');

  // 2. Refuse village-duty overlapping shift (10:00-12:00), then accept evening shift (18:30-20:30).
  await sendEnterprise(0, 'offer-duty-overlap', 'offer_shift', {
    residentId: String(carpenterId),
    machineId: 1,
    shiftStartTick: atHour(10, 0),
    shiftEndTick: atHour(12, 0),
    wageBronze: SHIFT_WAGE_BRONZE,
    targetWorkUnits: SHIFT_TARGET_WORK_UNITS,
    workCadenceTicks: SHIFT_WORK_CADENCE_TICKS,
  });
  const overlapSnap = await waitForRequest(0, homeA.spaceId, 'offer-duty-overlap');
  const overlapReq = overlapSnap.state.requests.find((r) => r.id === 'offer-duty-overlap')!;
  assert.equal(overlapReq.decision?.accepted, false);
  assert.equal(overlapReq.decision?.reason, 'village_duty_overlap');
  assert.equal(overlapSnap.state.contracts.length, 0);

  await sendEnterprise(0, 'offer-eve-1', 'offer_shift', {
    residentId: String(carpenterId),
    machineId: 1,
    shiftStartTick: SHIFT_START_TICK,
    shiftEndTick: SHIFT_END_TICK,
    wageBronze: SHIFT_WAGE_BRONZE,
    targetWorkUnits: SHIFT_TARGET_WORK_UNITS,
    workCadenceTicks: SHIFT_WORK_CADENCE_TICKS,
  });
  const hiredSnap = await waitForRequest(0, homeA.spaceId, 'offer-eve-1');
  const hiredReq = hiredSnap.state.requests.find((r) => r.id === 'offer-eve-1')!;
  assert.equal(hiredReq.decision?.accepted, true, `Expected offer acceptance, got ${JSON.stringify(hiredReq.decision)}`);
  assert.equal(hiredSnap.state.contracts.length, 1);
  assert.equal(hiredSnap.state.reservedBronze, SHIFT_WAGE_BRONZE);
  assert.equal(hiredSnap.availableBronze, FUND_BRONZE - SHIFT_WAGE_BRONZE);
  const contract = hiredSnap.state.contracts[0]!;
  console.log('PASS offer accepted for Carpenter', {
    contractId: contract.id,
    commuteTicks: contract.commuteTicks,
    wageBronze: contract.wageBronze,
  });

  // 3. Competing owner isolation (Client 1 in Homestead B, on topside, and visiting Homestead A as worker).
  await sendEnterprise(1, 'fund-b-1', 'fund', { amountBronze: FUND_BRONZE });
  await waitForRequest(1, homeB.spaceId, 'fund-b-1');
  const competitorOwnRows = enterpriseRows(1);

  // Client 1 attempts to hire Client 0's already-employed Carpenter -> refused with already_employed.
  await sendEnterprise(1, 'offer-b-poach', 'offer_shift', {
    residentId: String(carpenterId),
    machineId: 1,
    shiftStartTick: SHIFT_START_TICK,
    shiftEndTick: SHIFT_END_TICK,
    wageBronze: SHIFT_WAGE_BRONZE + 4,
    targetWorkUnits: SHIFT_TARGET_WORK_UNITS,
    workCadenceTicks: SHIFT_WORK_CADENCE_TICKS,
  });
  const poachSnap = await waitForRequest(1, homeB.spaceId, 'offer-b-poach');
  const poachReq = poachSnap.state.requests.find((r) => r.id === 'offer-b-poach')!;
  assert.equal(poachReq.decision?.accepted, false);
  assert.equal(poachReq.decision?.reason, 'already_employed');

  // Grant Client 1 'worker' guest role on Homestead A, exit B, verify topside empty, enter A, verify isolation.
  await clients[0]!.connection.reducers.setHomesteadMemberRole({
    identity: clients[1]!.identity,
    role: 'worker',
  });
  await exitHomestead(1, homeB.spaceId);
  await until('client 1 ownEnterprise empty outside', () => enterpriseRows(1).length === 0);
  const competitorOutsideRows = enterpriseRows(1);

  await enterHomestead(1, homeA.spaceId);
  await sleep(250);
  const competitorInsidePrimaryRows = enterpriseRows(1);
  verifyCompetingOwnerIsolation({
    primaryOwnerHex: clients[0]!.identityHex,
    primarySpaceId: homeA.spaceId,
    competitorOwnerHex: clients[1]!.identityHex,
    competitorSpaceId: homeB.spaceId,
    competitorRowsOutside: competitorOutsideRows,
    competitorRowsInsidePrimary: competitorInsidePrimaryRows,
    competitorRowsInsideOwn: competitorOwnRows,
    hiredResidentId: String(carpenterId),
  });
  await assert.rejects(
    sendEnterprise(1, 'intrude-a-1', 'pause_business', {}, hiredSnap.state.revision),
    /enterprise_unavailable/,
  );
  // Move Client 1 back to Homestead B so Client 1 does not block Homestead A's entry aisle.
  await exitHomestead(1, homeA.spaceId);
  await enterHomestead(1, homeB.spaceId);
  console.log('PASS competing owner isolation, exclusivity refusal, and unauthorized command rejection verified');

  // 4. Stage clock just before Carpenter's departure window so the real physical commute happens promptly.
  const departTick = Math.max(0, contract.shiftStartTick - contract.commuteTicks);
  await setShiftClock(0, Math.max(atHour(18, 5), departTick - 25));

  // Snapshot household account before settlement.
  const householdBefore = await readHousehold(carpenterHousehold);
  console.log('Household before shift:', householdBefore);

  // Observe real physical commute: topside -> through Homestead A portal -> working at hand_mill -> target_complete settlement.
  let sawTopsideCommute = false;
  let sawEnteredHomestead = false;
  let sawProductiveAttendance = false;
  let settledSnap: ParsedOwnEnterpriseSnapshot | null = null;

  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const actor = npc(0);
    if (actor) {
      if (actor.spaceId === TOPSIDE_SPACE_ID) sawTopsideCommute = true;
      if (actor.spaceId === homeA.spaceId) {
        sawEnteredHomestead = true;
      }
    }
    const rows = enterpriseRows(0);
    if (rows.length === 1) {
      const snap = parseOwnEnterpriseSnapshot(rows, clients[0]!.identityHex, homeA.spaceId);
      const activeContract = snap.state.contracts[0];
      if (
        actor?.spaceId === homeA.spaceId &&
        (activeContract?.attendance === 'working' || (activeContract?.currentShift?.workUnits ?? 0) > 0)
      ) {
        sawProductiveAttendance = true;
      }
      if (snap.state.receipts.length > 0) {
        settledSnap = snap;
        break;
      }
    }
    await sleep(40);
  }

  if (!settledSnap) {
    const a = npc(0);
    const snap = enterpriseRows(0)[0]?.snapshotJson;
    throw new Error(
      `Workshop shift did not settle within 120s: sawTopside=${sawTopsideCommute} sawEntered=${sawEnteredHomestead} sawWork=${sawProductiveAttendance} cal=${calendarTickNow()} npc=${JSON.stringify(
        a
          ? {
              spaceId: a.spaceId,
              tileX: Math.floor(a.x / TILE_SIZE_FIXED),
              tileY: Math.floor(a.y / TILE_SIZE_FIXED),
              moving: a.moving,
              dir: a.wanderDirection,
            }
          : null,
      )} ent=${snap ? JSON.stringify((JSON.parse(snap) as ParsedOwnEnterpriseSnapshot).state.contracts) : 'null'}`,
    );
  }
  assert(sawTopsideCommute, 'Carpenter was never observed walking on topside during commute');
  assert(sawEnteredHomestead, 'Carpenter was never observed crossing portal into Homestead A');
  assert(sawProductiveAttendance, 'Carpenter was never observed productively attending the hand_mill');

  // Immediately read household wallet before Carpenter can walk back and spend bronze on provisions.
  const householdAfterShift = await readHousehold(carpenterHousehold);
  console.log('Household immediately after settlement:', householdAfterShift);

  const mill = machinesOf(0, homeA.spaceId).find((m) => m.id === 1)!;
  assert.deepEqual(mill.input, [{ kind: 'wood', count: 2 }], 'Expected 2 wood consumed from 4 wood');
  assert.deepEqual(mill.output, [{ kind: 'plank', count: 8 }], 'Expected 8 real planks produced');

  const receipt = verifyShiftWageAndConservation({
    initialWalletBronze: initialWalletA,
    finalWalletBronze: wallet(0),
    operatingBronze: settledSnap.state.operatingBronze,
    reservedBronze: settledSnap.state.reservedBronze,
    spentBronze: settledSnap.state.spentBronze,
    receipts: settledSnap.state.receipts,
    expectedWageBronze: SHIFT_WAGE_BRONZE,
    householdEarnedBefore: householdBefore.earned,
    householdEarnedAfter: householdAfterShift.earned,
    householdBronzeBefore: householdBefore.bronze,
    householdBronzeAfter: householdAfterShift.bronze,
  });
  console.log('PASS physical portal commute, productive attendance, 8 planks, and exact household settlement', {
    receiptId: receipt.receiptId,
    paidBronze: receipt.paidBronze,
    operatingBronze: settledSnap.state.operatingBronze,
    walletBronze: wallet(0).toString(10),
  });

  // Verify partial withdrawal credit conservation (4 bronze returned from unencumbered treasury to player wallet).
  const walletBeforeWithdraw = wallet(0);
  await sendEnterprise(0, 'withdraw-a-1', 'withdraw_funds', { amountBronze: MID_WITHDRAW_BRONZE });
  const withdrawnSnap = await waitForRequest(0, homeA.spaceId, 'withdraw-a-1');
  assert.equal(wallet(0), walletBeforeWithdraw + BigInt(MID_WITHDRAW_BRONZE));
  assert.equal(withdrawnSnap.state.operatingBronze, FUND_BRONZE - SHIFT_WAGE_BRONZE - MID_WITHDRAW_BRONZE);
  verifyShiftWageAndConservation({
    initialWalletBronze: initialWalletA,
    finalWalletBronze: wallet(0),
    operatingBronze: withdrawnSnap.state.operatingBronze,
    reservedBronze: withdrawnSnap.state.reservedBronze,
    spentBronze: withdrawnSnap.state.spentBronze,
    receipts: withdrawnSnap.state.receipts,
    expectedWageBronze: SHIFT_WAGE_BRONZE,
    householdEarnedBefore: householdBefore.earned,
    householdEarnedAfter: householdAfterShift.earned,
  });
  console.log('PASS partial withdraw_funds debit/credit conservation verified');

  // 5. Wait for Carpenter to physically exit Homestead A portal back to Willowharbour!
  await until(
    'carpenter exited homestead A',
    () => npc(0)?.spaceId === TOPSIDE_SPACE_ID || npc(0)?.spaceId === carpenter.home.spaceId,
    60000,
  );
  await until('carpenter returned home after shift', () => npc(0)?.spaceId === carpenter.home.spaceId, 60000);
  console.log('PASS Carpenter physically exited Homestead A portal and returned home');

  // 6. Client reconnect check (both clients disconnect and reconnect, no duplicate settlement).
  leave(0);
  leave(1);
  await join(0);
  await join(1);
  await until('ownEnterprise restored after client reconnect', () => enterpriseRows(0).length === 1);
  await sleep(1500);
  const afterReconnect = parseOwnEnterpriseSnapshot(enterpriseRows(0), clients[0]!.identityHex, homeA.spaceId);
  const householdAfterReconnect = await readHousehold(carpenterHousehold);
  assert.equal(afterReconnect.state.receipts.length, 1);
  assert.equal(afterReconnect.state.receipts[0]!.receiptId, receipt.receiptId);
  assert.equal(afterReconnect.state.operatingBronze, withdrawnSnap.state.operatingBronze);
  assert.equal(afterReconnect.state.spentBronze, SHIFT_WAGE_BRONZE);
  assert.equal(householdAfterReconnect.earned, householdAfterShift.earned);
  assert.deepEqual(machinesOf(0, homeA.spaceId)[0]!.output, [{ kind: 'plank', count: 8 }]);
  console.log('PASS two-client reconnect preserved enterprise state and zero duplicate settlement');

  const persisted: PersistedShiftState = {
    spaceIdA: homeA.spaceId,
    spaceIdB: homeB.spaceId,
    initialWalletA: initialWalletA.toString(10),
    walletAfterMidWithdrawA: wallet(0).toString(10),
    revisionAfterShift: afterReconnect.state.revision,
    receiptId: receipt.receiptId,
    householdEarnedBefore: householdBefore.earned,
    householdEarnedAfterShift: householdAfterShift.earned,
    operatingAfterMidWithdraw: afterReconnect.state.operatingBronze,
  };
  writeFileSync('shift-state.json', JSON.stringify(persisted));
}

async function runRestartPhase() {
  const persisted = JSON.parse(readFileSync('shift-state.json', 'utf8')) as PersistedShiftState;
  await until('ownEnterprise restored after host restart', () => enterpriseRows(0).length === 1);
  await until('competitor ownEnterprise restored after host restart', () => enterpriseRows(1).length === 1);

  const restoredA = parseOwnEnterpriseSnapshot(enterpriseRows(0), clients[0]!.identityHex, persisted.spaceIdA);
  const restoredB = parseOwnEnterpriseSnapshot(enterpriseRows(1), clients[1]!.identityHex, persisted.spaceIdB);
  assert.equal(restoredA.state.receipts.length, 1);
  assert.equal(restoredA.state.receipts[0]!.receiptId, persisted.receiptId);
  assert.equal(restoredA.state.operatingBronze, persisted.operatingAfterMidWithdraw);
  assert.equal(restoredA.state.spentBronze, SHIFT_WAGE_BRONZE);
  assert.equal(wallet(0).toString(10), persisted.walletAfterMidWithdrawA);
  assert.deepEqual(machinesOf(0, persisted.spaceIdA)[0]!.output, [{ kind: 'plank', count: 8 }]);
  assert.equal(
    restoredB.candidates.find((c) => c.residentId === String(carpenterId))?.alreadyEmployedElsewhere,
    true,
  );

  // Verify zero duplicate household settlement after full SpacetimeDB host restart.
  await sleep(1500);
  const householdAfterRestart = await readHousehold(carpenterHousehold);
  assert.equal(householdAfterRestart.earned, persisted.householdEarnedAfterShift);
  console.log('PASS host restart retained enterprise state, planks, exclusivity, and exactly-once wage');

  // Return to village duty: advance to Day 1 morning village duty (08:05) and wait for Carpenter at post.
  await setShiftClock(1, atHour(8, 5));
  const postX = (carpenter.home.tileX + 0.5) * TILE_SIZE_FIXED;
  const postY = (carpenter.home.tileY + 0.5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET;
  await until(
    'carpenter returned to village duty',
    () => {
      const a = npc(0);
      return (
        !!a &&
        a.spaceId === carpenter.home.spaceId &&
        a.wanderDirection === 'working' &&
        !a.moving &&
        a.x === postX &&
        a.y === postY
      );
    },
    90000,
  );
  // Confirm enterprise stayed off-shift during village duty with zero duplicate payout.
  const duringDuty = parseOwnEnterpriseSnapshot(enterpriseRows(0), clients[0]!.identityHex, persisted.spaceIdA);
  assert.equal(duringDuty.state.receipts.length, 1);
  assert.equal(duringDuty.state.spentBronze, SHIFT_WAGE_BRONZE);
  console.log('PASS Carpenter returned to village duty post without enterprise conflict');

  // Withdraw all remaining unencumbered operating bronze and verify total end-to-end conservation.
  await sendEnterprise(0, 'withdraw-a-final', 'withdraw_funds', {
    amountBronze: duringDuty.state.operatingBronze,
  });
  const drainedSnap = await waitForRequest(0, persisted.spaceIdA, 'withdraw-a-final');
  assert.equal(drainedSnap.state.operatingBronze, 0);
  assert.equal(drainedSnap.availableBronze, 0);
  verifyShiftWageAndConservation({
    initialWalletBronze: BigInt(persisted.initialWalletA),
    finalWalletBronze: wallet(0),
    operatingBronze: 0,
    reservedBronze: 0,
    spentBronze: SHIFT_WAGE_BRONZE,
    receipts: drainedSnap.state.receipts,
    expectedWageBronze: SHIFT_WAGE_BRONZE,
    householdEarnedBefore: persisted.householdEarnedBefore,
    householdEarnedAfter: persisted.householdEarnedAfterShift,
  });
  console.log('PASS final treasury withdrawal and complete bronze conservation verified', {
    initialWalletA: persisted.initialWalletA,
    finalWalletA: wallet(0).toString(10),
    settledWage: SHIFT_WAGE_BRONZE,
  });
}

try {
  await join(0);
  await join(1);
  if (phase === 'shift') await runShiftPhase();
  else await runRestartPhase();
} finally {
  leave(0);
  leave(1);
}
