import { publishFixtureMap } from './chunk-fixture-publication.js';

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  AUTHORITY_TICKS_PER_DAY,
  dayProgressAtClockTime,
  bootstrapContentRegistry,
  buildContentRegistry,
  runtimeHearthFerryNetwork,
  serializeContentDefinitionForTransport,
  TILE_SIZE_FIXED,
} from '../packages/sim/src/index.js';
import {
  subscribeChunkInputs,
  readLiveRows,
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
          tables.worldNpc.where((row) => row.kind.eq('yarrow_barn')),
          tables.worldNpc.where((row) => row.kind.eq('yarrow_general_store')),
          tables.playerPublic,
          tables.playerPosition,
          tables.ownWallet,
          tables.ownPlayerSkillTracks,
          tables.ownPlayerContainerCells,
          tables.playerAppearance,
          tables.worldClock,
          tables.spacePortal,
          tables.contentHead,
          tables.worldEnvironment,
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
async function until(label: string, check: () => boolean, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end)
      throw Error('Timeout ' + label + ' ' + npc(0)?.wanderDirection + ' ' + board(0)?.notice);
    await sleep(40);
  }
}
const both = (check: (i: number) => boolean) => [0, 1].every(check);
const revision = (n: number) => until('revision ' + n, () => both((i) => board(i).revision === n));
type Site = { spaceId: number; tileX: number; tileY: number };
const helmet = 'hearth_common_head';
type Setup = { gear: true } | { hour: number } | { player: number; point: Site };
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
    if ('gear' in setup)
      return reducers.adminSetSlot({
        ...common,
        identity: clients[1]!.identity,
        expectedBaseVersion:
          preview?.baseVersion ??
          JSON.parse(
            await clients[0]!.connection.procedures.adminPlayerInventory({
              identity: clients[1]!.identityHex,
            }),
          ).version,
        area: 'equipment',
        index: 1,
        stack: { itemKind: helmet, quantity: 1, durability: undefined },
      });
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
// The authority clock can advance between preview and commit. Retry
// only stale previews and version conflicts, always with a new preview.
let sequence = 0;
async function admin(setup: Setup) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await adminAttempt(setup);
    } catch (error) {
      if (attempt >= 60 || !/admin_world_revision_conflict|admin_preview_stale/.test(String(error)))
        throw error;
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

const player = () => clients[1]!.identity;
const position = () => coords(db(1).playerPosition.identity.find(player())!);
const gear = () => [...db(1).ownPlayerContainerCells.iter()].find((r) => r.itemKind === helmet);
function skillProgress(i: number) {
  return [...db(i).ownPlayerSkillTracks.iter()].map((row) => {
    assert.equal(row.identity.toHexString(), clients[i]!.identityHex);
    return {
      track: row.track, experience: String(row.experience), spentPoints: row.spentPoints,
      bonusPoints: row.bonusPoints, respecCount: row.respecCount,
    };
  }).sort((a, b) => a.track.localeCompare(b.track));
}
const balances = () => [wallet(0), wallet(1)].map(String);
const clock = () => db(0).worldClock.id.find(0)!.authorityTick;
const offset = () => db(0).worldEnvironment.id.find(0)!.cropCalendarOffset!;
async function seed() {
  await admin({ hour: 14 });
  await admin({ gear: true });
  await until('equipped', () => !!gear());
  assert.equal(gear()!.container, 'equipment');
  await visit(1, kitchen);
  await order(1, 'check');
  await until('offer', () => board(1).revision > 0);
  await until('cook attending', () => npc(0)?.wanderDirection === 'working' && !npc(0).moving);
  await order(1, 'accept');
  await until('accepted', () => /yours/.test(board(1).notice));
  // Stage the clock while the unpopulated fixture is still cheap enough for
  // the two-phase admin preview to commit in one authority tick. Loading the
  // island advances the clock before the post-upgrade kitchen visit.
  await admin({ hour: 12 });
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

  await visit(1, { spaceId: ferry.spaceId, ...landing });
  const rev = board(1).revision;
  await order(1, 'dispatch');
  await revision(rev + 1);
  assert.match(board(1).notice, /carrying \(yours\)/);
  assert.notEqual(offset(), undefined);
  writeFileSync(
    'seed.json',
    JSON.stringify({
      carried: rev + 1,
      skills: [skillProgress(0), skillProgress(1)],
      balances: balances(),
      position: position(),
      gear: gear()!.id,
      tick: String(clock()),
      offset: String(offset()),
    }),
  );
  console.log('Seeded baseline', balances(), gear()!.itemKind, clock(), offset(), board(1).notice);
}
async function verifyStaging(create: boolean) {
  // A module-only upgrade keeps the installed content head, including spaces.
  const installed = buildContentRegistry(read('fixture/content-rows')).registry;
  const { decode } = await import('../packages/studio/src/tools/living-world/model.js');
  const { staffedTownCandidate } = await import('@orchard/sim/living/towns');
  const { readTownRevision, reviewTown } =
    await import('../packages/studio/src/tools/living-world/publication.js');
  const draft = decode(JSON.stringify(staffedTownCandidate(installed)));
  const target = draft.towns[0]!.id;
  const { raw } = reviewTown(installed, draft, 0, null);
  const owner = clients[0]!.connection;
  const visitor = clients[1]!.connection;
  if (create) {
    assert.notEqual(registry.contentHash, installed.contentHash);
    const bundled = decode(JSON.stringify(staffedTownCandidate(registry)));
    const stale = reviewTown(registry, bundled, 0, null).raw;
    await assert.rejects(owner.reducers.stageTown({ target, raw: stale }), /Stale town plan/);
    await assert.rejects(visitor.reducers.stageTown({ target, raw }), /studio_scope_required/);
    assert.equal(await owner.procedures.readStagedTown({ target }), '');
    await owner.reducers.stageTown({ target, raw });
    await assert.rejects(owner.reducers.stageTown({ target, raw }), /Stale town revision/);
  }
  const saved = await owner.procedures.readStagedTown({ target });
  assert.equal(readTownRevision(target, saved, raw).revision, 1);
  const request = { action: 'activate', target, revision: 1, expectedGeneration: 0 };
  await assert.rejects(visitor.reducers.setTownActivation(request), /studio_scope_required/);
  await assert.rejects(
    owner.reducers.setTownActivation({ ...request, expectedGeneration: 1 }),
    /Stale activation generation/,
  );
  await assert.rejects(owner.reducers.setTownActivation(request), /independent populated town/);
  assert.deepEqual(JSON.parse(await owner.procedures.readTownActivation({})), {
    generation: 0,
    town: '',
    revision: 0,
    enabled: false,
    running: false,
  });
  console.log('Verified staged town revision and activation guards', target);
}

try {
  if (process.argv[3] === 'upgrade') checkMigration();
  await join(0);
  await join(1);
  if (process.argv[3] === 'seed') await seed();
  else if (process.argv[3] === 'yarrow-restart') await verifyAdditionalTown(true);
  else await verify(process.argv[3] === 'upgrade');
  if (process.argv[3] === 'restart') {
    await verifyContentUpdate();
    await verifyAdditionalTown();
  }
} finally {
  clients.forEach((_, i) => leave(i));
}

function read(name: string) {
  return JSON.parse(readFileSync(name + '.json', 'utf8'));
}
function checkMigration() {
  // Compare the actual host schema before opening a candidate connection.
  // A login immediately derives visible gear from the retained equipment.
  const additions = {
    town_routine: [],
    player_appearance: ['visible_gear'],
    world_npc: ['resident_action', 'resident_mood'],
    world_clock: [],
    world_environment: [],
    town_payroll: [],
  };
  type Row = unknown[];
  type Column = { name: { some: string } };
  const rows = (phase: string): Row[][] =>
    Object.entries(additions).map(([table, extra]) => {
      const result = read(phase + '-' + table)[0];
      if (phase === 'migrated') {
        const previous = read('legacy-' + table)[0].schema.elements;
        const columns: Column[] = result.schema.elements;
        assert.deepEqual(columns.slice(0, previous.length), previous);
        assert.deepEqual(
          columns.slice(previous.length).map((column) => column.name.some),
          extra,
        );
      }
      return result.rows;
    });
  const [routines, looks, actors, time, environment, payroll] = rows('legacy');
  const [after, appearances, npcs, now, current, retained] = rows('migrated');
  assert(routines!.length === 12 && routines!.some((r) => String(r[2]) === String(cook.runtimeId)));
  assert.equal(looks!.length, 2);
  assert(actors!.length > 0);
  // Scheduled ticks can run between SQL reads. Long-lived aspiration
  // deadlines distinguish retained state from a freshly started routine.
  for (const row of routines!) {
    const kept = after!.find((r) => r[0] === row[0])!;
    assert.deepEqual(kept.slice(0, 3), row.slice(0, 3));
    assert(Number(kept[3]) >= Number(row[3]));
    assert.equal(Number(kept[4]) - Number(kept[3]), Number(row[4]) - Number(row[3]));
    const continuity = (record: Row) => {
      const autonomy = JSON.parse(String(record[5])).autonomy;
      const aspiration = autonomy.desires.find((goal: { horizon: string }) => goal.horizon === 'aspiration');
      assert(aspiration?.expiresTick);
      return [autonomy.traits, aspiration.target, aspiration.expiresTick];
    };
    assert.deepEqual(continuity(kept), continuity(row));
  }
  for (const look of looks!)
    assert(appearances!.some((r) => JSON.stringify(r) === JSON.stringify([...look, ''])));
  for (const actor of actors!) {
    const migrated = npcs!.find((row) => row[0] === actor[0]);
    assert.deepEqual(migrated?.slice(0, 3), actor.slice(0, 3));
    if (!after!.some((r) => r[2] === actor[0])) assert.deepEqual(migrated?.slice(-2), ['', '']);
  }
  assert.deepEqual(retained, payroll);
  // Authority time advances even with no connected players.
  assert(Number(now![0]![1]) >= Number(time![0]![1]));
  assert.deepEqual(current, environment);
  console.log(
    'Retained',
    routines!.length,
    'resident routines and clocks. Checked',
    actors!.length,
    'NPCs and both players.',
  );
}
async function verify(upgrade: boolean) {
  const seed = read('seed');
  for (const i of [0, 1]) {
    const tracks = skillProgress(i);
    assert.deepEqual(tracks.filter((r) => r.track !== 'magic'), seed.skills[i]);
    assert.deepEqual(tracks.filter((r) => r.track === 'magic'), [
      { track: 'magic', experience: '0', spentPoints: 0, bonusPoints: 0, respecCount: 0 },
    ]);
  }
  console.log('PASS existing skill tracks and private Magic progression for both players');
  const expected = [seed.balances[0], String(BigInt(seed.balances[1]) + 30n)];
  assert.equal(gear()?.id, seed.gear);
  assert.equal(gear()?.quantity, 1);
  await until('visible helmet', () => db(0).playerAppearance.identity.find(player())?.visibleGear === helmet);
  assert(clock() >= BigInt(seed.tick));
  assert.equal(String(offset()), upgrade ? seed.offset : read('paid').offset);
  await verifyStaging(upgrade);
  if (upgrade) {
    assert.deepEqual(balances(), seed.balances);
    assert.deepEqual(position(), seed.position);
    assert.match(board(1).notice, /carrying \(yours\)/);
    assert.match(board(0).notice, /carrying \(taken\)/);
    await visit(1, kitchen);
    // Preserve the actual offset throughout migration. Once the map is
    // loaded a time preview and commit can straddle different ticks.
    console.log('Retained shift tick', Number((clock() + offset()) % BigInt(AUTHORITY_TICKS_PER_DAY)));
    await until('staffed kitchen', () => npc(0).wanderDirection === 'working' && !npc(0).moving, 180000);
    await until('resident mood', () => /^(low|steady|bright)$/.test(npc(0).residentMood));
    await assert.rejects(order(1, 'accept'), /Accept an open order|Finish your current order/);
    await order(1, 'receipt');
    await until('payment', () => String(wallet(1)) === expected[1]);
  } else {
    const paid = read('paid');
    assert(clock() >= BigInt(paid.tick));
    assert.deepEqual(position(), paid.position);
  }
  await until('receipt', () => /Last receipt .*3 raw_fish · 30 bronze to you/.test(board(1).notice));
  await assert.rejects(order(1, 'receipt', seed.carried), /Order changed/);
  // A board tick can race the retry. Require the current-revision rejection
  // even when a stale request reaches the server first.
  for (let attempt = 0; ; attempt++) {
    const seen = board(1).revision;
    const result = await order(1, 'receipt', seen).then(
      () => assert.fail('Duplicate receipt accepted'),
      (error: unknown) => String(error),
    );
    if (attempt < 5 && result.includes('Order changed')) {
      await until('fresh order revision', () => board(1).revision !== seen);
      continue;
    }
    assert.match(result, /No open order/);
    break;
  }
  assert.deepEqual(balances(), expected);
  if (upgrade)
    writeFileSync(
      'paid.json',
      JSON.stringify({ tick: String(clock()), offset: String(offset()), position: position() }),
    );
  console.log('PASS', process.argv[3], balances(), clock(), offset(), 'Single receipt, retries rejected');
}

// Only after all retained-state assertions pass, publish the reviewed portal
// definition to the same disposable database. Reconnecting materializes the
// authored portal rows. Never infer portal availability from the module alone.
async function verifyContentUpdate() {
  const owner = clients[0]!.connection;
  const lobby = registry.spaces.get('space:delve_lobby')!;
  const magic = registry.skillTrees.get('skill_tree:magic')!;
  assert.equal(magic.nodes.length, 13);
  const enter = lobby.portals!.find((p) => p.toSpace === lobby.id)!;
  const exit = lobby.portals!.find((p) => p.fromSpace === lobby.id)!;
  const installed = buildContentRegistry(read('fixture/content-rows')).registry;
  const current = () => db(0).contentHead.packId.find('live')!;
  assert.equal(current().contentHash, installed.contentHash);
  assert(!db(0).spacePortal.id.find(Number(enter.runtimeId)));
  assert(!db(0).spacePortal.id.find(Number(exit.runtimeId)));
  await owner.reducers.publishContentChangeSet({
    packId: 'live',
    expectedRevision: current().revision,
    clientMutationId: 'rehearsal.cliffside',
    note: 'Disposable Cliffside and Magic content update',
    upserts: JSON.stringify([
      { id: lobby.id, kind: lobby.kind, json: serializeContentDefinitionForTransport(lobby) },
      { id: magic.id, kind: magic.kind, json: serializeContentDefinitionForTransport(magic) },
    ]),
    deletes: '[]',
  });
  await until('Cliffside content', () => current().contentHash === registry.contentHash);
  leave(1);
  await join(1);
  for (const portal of [enter, exit]) {
    const row = db(1).spacePortal.id.find(Number(portal.runtimeId));
    assert.equal(row?.kind, portal.portalKind);
    if (portal === enter) {
      await admin({ player: 1, point: { spaceId: 0, tileX: portal.fromTileX, tileY: portal.fromTileY } });
    }
    await clients[1]!.connection.reducers.usePortal({ portalId: Number(portal.runtimeId) });
    await until(portal.portalKind, () => position().spaceId === row!.toSpace);
    assert.equal(position().x, (portal.toTileX + 0.5) * TILE_SIZE_FIXED);
    assert.equal(position().y, (portal.toTileY + 0.5) * TILE_SIZE_FIXED);
  }
  console.log('PASS Cliffside entry and exit after separate content update and reconnect');
}

async function verifyAdditionalTown(restarted = false) {
  const { candidateMap, candidateRegistry } = await import('./second-town.js');
  const { serializeMapDocumentV3, PLAYER_HITBOX_FOOT_OFFSET, liveMapHeadSource } =
    await import('@orchard/sim');
  const { secondTownCandidate } = await import('../packages/sim/src/living/second-town.js');
  const { decode } = await import('../packages/studio/src/tools/living-world/model.js');
  const { reviewTown } = await import('../packages/studio/src/tools/living-world/publication.js');
  const definitions: { id: string; kind: string }[] = read('packages/assets/content/second-town');
  const additions = definitions.map((json) => ({ id: json.id, kind: json.kind, json: JSON.stringify(json) }));
  const candidate = candidateRegistry();
  const plan = secondTownCandidate(candidate);
  const town = plan.towns[0]!;
  const { raw } = reviewTown(candidate, decode(JSON.stringify(plan)), 0, null);
  const target = town.id;
  const owner = clients[0]!.connection;
  const current = () => db(0).contentHead.packId.find('live')!;
  const patched = candidateMap(readFileSync(process.argv[4]!, 'utf8'));
  for (const id of [297486, 298316, 300827]) {
    assert(patched.generatedSuppressions.includes('resource-' + id));
  }
  await subscribeChunkInputs(clients[0]!);
  if (!restarted) {
    await owner.reducers.publishContentChangeSet({
      packId: 'live',
      expectedRevision: current().revision,
      clientMutationId: 'rehearsal.yarrow',
      note: 'Disposable second town schedule verification',
      upserts: JSON.stringify(additions),
      deletes: '[]',
    });
    await until('Yarrow content', () => current().contentHash === candidate.contentHash);
    // This patch reuses installed art. The materializer otherwise defaults
    // to the new content hash, which would request an asset release.
    const { assetRevision } = JSON.parse(readLiveRows(clients[0]!).published.shadow!.manifestJson);
    await publishFixtureMap(clients[0]!, serializeMapDocumentV3(patched), 1, process.cwd() + '/yarrow', {
      assetRevision,
    });
    leave(1);
    await join(1);
    await verifyTravel();
    await setShiftTime(23, 0);
    await owner.reducers.stageTown({ target, raw });
  }
  const rows = readLiveRows(clients[0]!);
  const map = rows.mapRow!;
  const manifest = JSON.parse(rows.published.shadow!.manifestJson);
  assert.equal(manifest.assetRevision, read('fixture/chunks/manifest').assetRevision);
  assert.equal(manifest.sourceRevision, map.revision);
  assert.equal(manifest.sourceHash, map.contentHash);
  assert.equal(manifest.chunks.length, rows.published.heads.length);
  assert.equal(map.revision, 2);
  assert.equal(current().contentHash, candidate.contentHash);
  assert.equal(map.contentHash, liveMapHeadSource(patched, 2).contentHash);
  console.log('PASS Yarrow map', map.revision, map.contentHash, current().contentHash);
  const state = async (generation: number, enabled: boolean) => {
    assert.deepEqual(JSON.parse(await owner.procedures.readTownActivation({})), {
      town: target,
      revision: 1,
      enabled,
      running: enabled,
      generation,
    });
  };
  const change = async (action: string, expectedGeneration: number) => {
    await owner.reducers.setTownActivation({ action, target, revision: 1, expectedGeneration });
    await state(expectedGeneration + 1, action !== 'deactivate');
  };
  const actors = (i: number) => town.shifts.map((job) => db(i).worldNpc.id.find(BigInt(job.resident!))!);
  function uniqueActors() {
    for (const i of [0, 1]) {
      for (const actor of actors(i)) {
        assert.deepEqual(
          [...db(i).worldNpc.iter()].filter((a) => a.kind === actor.kind).map((a) => a.id),
          [actor.id],
        );
      }
    }
    console.log(
      'PASS unique actors on both clients',
      actors(0).map((a) => a.id),
    );
  }
  const staffed = () =>
    both((i) =>
      actors(i).every((actor, index) => {
        const site = town.sites.find((s) => s.id === town.shifts[index]!.service)!;
        return (
          actor?.wanderDirection === 'working' &&
          !actor.moving &&
          !!actor.residentMood &&
          actor.spaceId === site.spaceId &&
          actor.x === (site.tileX + 0.5) * TILE_SIZE_FIXED &&
          actor.y === (site.tileY + 0.5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET
        );
      }),
    );
  if (!restarted) {
    await change('activate', 0);
    await until(
      'both asleep',
      () => both((i) => actors(i).every((a) => a?.wanderDirection === 'sleep')),
      120000,
    );
    console.log('PASS sleeping', actors(0).map(coords));
    await setShiftTime(11.6, 1);
    await Promise.all(
      town.shifts.map(async (job, index) => {
        await until(job.role + ' commuting', () => both((i) => actors(i)[index]!.moving), 45000);
        console.log('PASS commuting', job.role, clock());
      }),
    );
    await until('staffed', staffed, 120000);
    uniqueActors();
    writeFileSync(
      'active.json',
      JSON.stringify({
        snapshot: await owner.procedures.readStagedTown({ target }),
        hash: map.contentHash,
        offset: String(offset()),
      }),
    );
    console.log('PASS both staffed after commute', actors(0).map(coords));
    return;
  }
  const active = read('active');
  assert.equal(map.contentHash, active.hash);
  assert.equal(String(offset()), active.offset);
  assert.equal(await owner.procedures.readStagedTown({ target }), active.snapshot);
  await state(1, true);
  await until('staffed after restart', staffed);
  await change('deactivate', 1);
  await until('paused residents', () =>
    both((i) => actors(i).every((a) => a && !a.moving && !a.residentAction && !a.residentMood)),
  );
  await change('resume', 2);
  await until('staffed after resume', staffed);
  uniqueActors();
  await change('deactivate', 3);
  console.log('PASS retained schedule, staffing, pause, resume and stop');

  // The disposable owner advances to the following morning after the
  // packer's break. Keep the original preview/commit checks in seed().
  async function setShiftTime(hour: number, day: number) {
    const calendarTick = BigInt(Math.round((day + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY));
    await owner.reducers.setWorldTime({ calendarTick });
  }

  async function verifyTravel() {
    let seq = BigInt(Date.now());
    async function walkSouth(i: number) {
      const client = clients[i]!;
      const pos = () => db(i).playerPosition.identity.find(client.identity)!;
      const start = pos().y;
      const input = (direction: string) =>
        client.connection.reducers.setInput({
          direction,
          sequence: ++seq,
          clientTick: BigInt(Math.floor((performance.now() * 60) / 1000)),
          sprinting: false,
        });
      // Movement settles when the client closes the input interval.
      const startCall = input('down');
      await sleep(80);
      await Promise.all([startCall, input('idle')]);
      await until('walk south in ' + pos().spaceId, () => pos().y > start, 10000);
      console.log('Walk', i, start, coords(pos()));
    }
    for (const name of ['yarrow_barn', 'yarrow_general_store', 'delve_lobby']) {
      const space = candidate.spaces.get('space:' + name)!;
      const enter = space.portals!.find((p) => p.toSpace === space.id)!;
      const exit = space.portals!.find((p) => p.fromSpace === space.id)!;
      for (const i of [0, 1]) {
        await admin({
          player: i,
          point: {
            spaceId: 0,
            tileX: enter.fromTileX,
            tileY: enter.fromTileY + (name.startsWith('yarrow_') ? 1 : 0),
          },
        });
        for (const p of [enter, exit]) {
          const portalId = Number(p.runtimeId);
          const row = db(i).spacePortal.id.find(portalId)!;
          assert.equal(row.kind, p.portalKind);
          await clients[i]!.connection.reducers.usePortal({ portalId });
          await until(p.portalKind, () => {
            const pos = db(i).playerPosition.identity.find(clients[i]!.identity)!;
            return (
              pos.spaceId === row.toSpace &&
              pos.x === (p.toTileX + 0.5) * TILE_SIZE_FIXED &&
              pos.y === (p.toTileY + 0.5) * TILE_SIZE_FIXED
            );
          });
          if (name.startsWith('yarrow_')) await walkSouth(i);
        }
        await visit(i, { spaceId: 0, tileX: enter.fromTileX + 3, tileY: enter.fromTileY + 2 });
        console.log('PASS patched map round trip', i, name);
      }
    }
  }
}
