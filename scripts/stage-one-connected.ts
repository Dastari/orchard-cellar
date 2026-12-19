import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { staffedTownCandidate } from '@orchard/sim/living/towns';
import { readTownRevision, reviewTown } from '../packages/studio/src/tools/living-world/publication.js';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  AUTHORITY_TICKS_PER_DAY,
  dayProgressAtClockTime,
  bootstrapContentRegistry,
  runtimeHearthFerryNetwork,
} from '../packages/sim/src/index.js';
import {
  subscribeChunkInputs,
  connectWorld,
  withTimeout,
  type WorldConnection,
} from './chunk-authority-live-rows.js';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const target = { host: 'http://127.0.0.1:' + port, database: 'orchard-chunk-soak-stage-one-' + port };
const registry = bootstrapContentRegistry();
const cook = registry.npcs.get('npc:willow_cook')!;
const ferry = runtimeHearthFerryNetwork(registry)!;
const landing = ferry.byId.get('willowharbour')!.arrival;
const kitchen = cook.home;
const clients: WorldConnection[] = [];
const pulses = new Map<number, NodeJS.Timeout>();
function leave(i: number) {
  clearInterval(pulses.get(i));
  clients[i]!.connection.disconnect();
}
async function join(i: number) {
  const local = JSON.parse(readFileSync('identity-' + i + '.json', 'utf8'));
  const world = await connectWorld(target, local.token, 60000);
  clients[i] = world;
  assert.equal(world.identityHex, local.identity);
  const { connection } = world;
  await connection.reducers.acknowledgeInventoryProtocol({
    version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  });
  // Presence expires after 30s, including while the local map is being materialized.
  pulses.set(
    i,
    setInterval(() => {
      void connection.reducers.heartbeat({ active: true }).catch((error) => {
        if (clients[i] === world && connection.isActive) throw error;
      });
    }, 5000),
  );
  await withTimeout(
    'stage_one_subscription',
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error('subscription failed')))
        .subscribe([
          tables.worldNpc.where((row) => row.id.eq(BigInt(cook.runtimeId))),
          tables.playerPublic,
          tables.playerPosition,
          tables.ownWallet,
          tables.ownInnBoard,
          tables.ownAdminMutationPreviews,
        ]);
    }),
    60000,
  );
}
const db = (i: number) => clients[i]!.connection.db;
const npc = (i: number) => db(i).worldNpc.id.find(BigInt(cook.runtimeId))!;
const board = (i: number) => [...db(i).ownInnBoard.iter()][0]!;
const wallet = (i: number) => [...db(i).ownWallet.iter()][0]!.balanceBronze;
const order = (i: number, action: string, revision = board(i).revision) =>
  clients[i]!.connection.reducers.innOrder({ action, revision });
async function until(label: string, check: () => boolean) {
  const end = Date.now() + 45000;
  while (!check()) {
    if (Date.now() > end)
      throw Error('Timeout ' + label + ' ' + npc(0)?.wanderDirection + ' ' + board(0)?.notice);
    await sleep(40);
  }
}
const both = (check: (i: number) => boolean) => [0, 1].every(check);
const revision = (n: number) => until('revision ' + n, () => both((i) => board(i).revision === n));
type Site = { spaceId: number; tileX: number; tileY: number };
type Setup = { hour: number } | { player: number; point: Site };
async function adminAttempt(setup: Setup) {
  const clientMutationId = 'stage-one-' + Date.now() + '-' + sequence++;
  const reducers = clients[0]!.connection.reducers;
  async function apply(preview?: { baseVersion: string; fingerprint: string }) {
    const common = {
      clientMutationId,
      reason: 'Stage one local acceptance',
      dryRun: !preview,
      previewFingerprint: preview?.fingerprint,
    };
    if ('point' in setup)
      return reducers.adminTeleportPlayer({
        ...common,
        identity: clients[setup.player]!.identity,
        ...setup.point,
        expectedBaseVersion: preview?.baseVersion ?? '',
      });
    return reducers.adminSetTime({
      ...common,
      calendarTick: BigInt(Math.round(dayProgressAtClockTime(setup.hour) * AUTHORITY_TICKS_PER_DAY)),
      expectedWorldVersion: preview?.baseVersion ?? '',
    });
  }
  await apply();
  const preview = () =>
    [...db(0).ownAdminMutationPreviews.iter()].find((p) => p.clientMutationId === clientMutationId);
  await until('admin preview', () => !!preview());
  await apply(preview()!);
}
// The authority clock can advance between preview and commit. Only retry
// that specific CAS conflict, always with a new preview.
let sequence = 0;
async function admin(setup: Setup) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await adminAttempt(setup);
    } catch (error) {
      if (attempt >= 60 || !String(error).includes('admin_world_revision_conflict')) throw error;
    }
  }
}
// The other player or furniture can occupy adjacent handover tiles.
async function visit(i: number, site: Site) {
  for (const [dx, dy] of [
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
    [0, 0],
  ] as const) {
    const point = { ...site, tileX: site.tileX + dx, tileY: site.tileY + dy };
    try {
      await admin({ player: i, point });
      console.log('arrival', i, point);
      return;
    } catch (error) {
      if (!String(error).includes('admin_position_blocked')) throw error;
    }
  }
  throw Error('No walkable tile near ' + JSON.stringify(site));
}
const coords = ({ x, y, spaceId }: { x: number; y: number; spaceId: number }) => ({ x, y, spaceId });
function snapshot() {
  return clients.map(({ identity }, i) => ({
    position: coords(db(i).playerPosition.identity.find(identity)!),
    wallet: String(wallet(i)),
    board: { ...board(i) },
    cook: coords(npc(i)),
  }));
}
async function verifyStaging(create: boolean) {
  const draft = decode(JSON.stringify(staffedTownCandidate(registry)));
  const target = draft.towns[0]!.id;
  const { raw } = reviewTown(registry, draft, 0, null);
  const owner = clients[0]!.connection;
  const visitor = clients[1]!.connection;
  if (create) {
    await assert.rejects(visitor.reducers.stageTown({ target, raw }), /studio_scope_required/);
    assert.equal(await owner.procedures.readStagedTown({ target }), '');
    await owner.reducers.stageTown({ target, raw });
    await assert.rejects(owner.reducers.stageTown({ target, raw }), /Stale town revision/);
  }
  const saved = await owner.procedures.readStagedTown({ target });
  assert.equal(readTownRevision(target, saved, raw).revision, 1);
  // This rehearsal town deliberately reuses default residents. Even an
  // operator cannot install it as a second writer for the same people.
  const request = { action: 'activate', target, revision: 1, expectedGeneration: 0 };
  await assert.rejects(visitor.reducers.setTownActivation(request), /studio_scope_required/);
  await assert.rejects(
    owner.reducers.setTownActivation(request),
    /Duplicate resident writer|independent populated town/,
  );
  assert.deepEqual(JSON.parse(await owner.procedures.readTownActivation({})), {
    generation: 0,
    enabled: false,
    running: false,
    town: '',
    revision: 0,
  });
  console.log('Verified staged town revision and activation guards', target);
}
async function exercise() {
  console.log('start', npc(0)?.wanderDirection, kitchen, landing, board(0));
  await verifyStaging(true);
  await admin({ hour: 1 });
  await visit(0, kitchen);
  await visit(1, kitchen);
  await order(0, 'check');
  await until('opening inventory', () => board(0).revision > 0 && board(0).revision === board(1).revision);
  await assert.rejects(order(1, 'accept'), /kitchen is unstaffed/);
  await until('off duty', () => both((i) => npc(i).wanderDirection === 'sleep'));
  const initial = clients.map((_, i) => coords(npc(i)));
  console.log('off duty', initial);
  const moving = new Set<number>();
  clients.forEach((client, i) =>
    client.connection.db.worldNpc.onUpdate((_ctx, _before, row) => {
      if (row.id === BigInt(cook.runtimeId) && row.moving) moving.add(i);
    }),
  );
  await admin({ hour: 14 });
  await until('working', () => both((i) => npc(i).wanderDirection === 'working' && !npc(i).moving));
  for (const i of [0, 1]) assert.notDeepEqual(coords(npc(i)), initial[i]);
  assert.equal(moving.size, 2, 'Both clients must see Nell walking');
  assert.deepEqual(coords(npc(0)), coords(npc(1)));
  console.log('working', coords(npc(0)));
  const balances = [wallet(0), wallet(1)];
  await until('shared offer', () => board(0).revision === board(1).revision);
  const offered = board(0).revision;
  const race = await Promise.allSettled([order(0, 'accept', offered), order(1, 'accept', offered)]);
  const winner = race.findIndex((r) => r.status === 'fulfilled');
  assert(winner >= 0, race.map((r) => (r.status === 'rejected' ? String(r.reason) : '')).join(', '));
  const other = 1 - winner;
  const loser = race[other]!;
  assert(loser.status === 'rejected');
  assert.match(String(loser.reason), /Order changed/);
  await revision(offered + 1);
  assert.match(board(winner).notice, /\(yours\)/);
  assert.match(board(other).notice, /\(taken\)/);
  console.log('winner', winner);
  // Stage the landing only after the shift setup. Clock previews include the
  // authority tick and a loaded island can consume the whole tick budget.
  await subscribeChunkInputs(clients[0]!);
  await publishFixtureMap(
    clients[0]!,
    readFileSync(process.argv[4]!, 'utf8').trim(),
    0,
    process.cwd() + '/fixture',
  );
  // publishFixtureMap restores the previous mode (off on a fresh host).
  // Enable the archived collision geometry for the actual landing and restart.
  await clients[0]!.connection.reducers.setChunkAuthority({ mode: 'on' });
  console.log('Published archived map with chunk authority on');
  await visit(winner, { spaceId: ferry.spaceId, ...landing });
  const pickup = board(winner).revision;
  await order(winner, 'dispatch', pickup);
  await revision(pickup + 1);
  const online = () => db(other).playerPublic.identity.find(clients[winner]!.identity)?.online;
  assert.equal(online(), true);
  const savedPosition = coords(db(winner).playerPosition.identity.find(clients[winner]!.identity)!);
  leave(winner);
  await until('offline', () => online() === false);
  assert.match(board(other).notice, /carrying \(taken\)/);
  await join(winner);
  assert.deepEqual(
    coords(db(winner).playerPosition.identity.find(clients[winner]!.identity)!),
    savedPosition,
  );
  assert.match(board(winner).notice, /carrying \(yours\)/);
  await visit(winner, kitchen);
  // Observe the handover revision even if the merchant replenishes the
  // landing before the next polling interval. Only checkpoint settled stock.
  const handovers = new Set<number>();
  const carried = board(winner).revision;
  clients.forEach((client, i) => {
    client.connection.db.ownInnBoard.onInsert((_ctx, row) => {
      if (row.revision === carried + 1 && /Landing 3\/6 raw fish · kitchen 3 raw/.test(row.notice))
        handovers.add(i);
    });
  });
  await order(winner, 'receipt', carried);
  await until('shared handover', () => handovers.size === 2);
  await until('payment', () => wallet(winner) === balances[winner]! + 30n);
  assert.equal(wallet(other), balances[other]);
  await until('merchant replenishment', () =>
    both(
      (i) =>
        board(i).revision > carried + 1 &&
        /Landing 6\/6 raw fish · kitchen 3 raw/.test(board(i).notice) &&
        /merchant buying 3 raw_fish/.test(board(i).notice),
    ),
  );
  assert.match(board(winner).notice, /Last receipt .*3 raw_fish · 30 bronze to you/);
  assert.match(board(other).notice, /Last receipt .*30 bronze paid/);
  console.log('paid', board(winner).notice);
  console.log(
    'wallet deltas',
    clients.map((_, i) => String(wallet(i) - balances[i]!)),
  );
  await until('resident settled', () =>
    both((i) => ['working', 'home', 'sleep', 'break'].includes(npc(i).wanderDirection) && !npc(i).moving),
  );
  writeFileSync('saved.json', JSON.stringify({ winner, carried, state: snapshot() }));
}
async function verify() {
  await verifyStaging(false);
  const { winner, carried, state } = JSON.parse(readFileSync('saved.json', 'utf8'));
  assert.deepEqual(snapshot(), state);
  await assert.rejects(order(winner, 'receipt', carried), /Order changed/);
  await assert.rejects(order(winner, 'receipt'), /No open order/);
  assert.deepEqual(snapshot(), state);
  console.log(
    'PASS: restored both players, cook, boards, stock, receipts and balances. Duplicate receipts rejected.',
  );
}
try {
  await join(0);
  await join(1);
  assert.notEqual(clients[0]!.identityHex, clients[1]!.identityHex);
  if (process.argv[3] === 'before') await exercise();
  else await verify();
} finally {
  clients.forEach((_, i) => leave(i));
}
