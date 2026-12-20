import { publishFixtureMap } from './chunk-fixture-publication.js';

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  activeSurvivalLandmarks,
  AUTHORITY_TICKS_PER_DAY,
  bootstrapContentRegistry,
  buildContentRegistry,
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  dayProgressAtClockTime,
  liveMapHeadSource,
  mapStreetlampPlans,
  parseMapDocumentV3,
  runtimeHearthFerryNetwork,
  TILE_SIZE_FIXED,
  TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import {
  connectWorld,
  readLiveRows,
  subscribeChunkInputs,
  withTimeout,
  type WorldConnection,
} from './chunk-authority-live-rows.js';
import {
  BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS,
  validateMigrationSnapshots,
  verifyInnBoardScoping,
  verifyPrivateSocialGreeting,
  verifyShipmentOwnerScoping,
  verifyYarrowStreetlamps,
  verifyYarrowStreetlampsRemoved,
  yarrowStreetlampPlans,
  type MigrationSnapshots,
  type MigrationTableName,
} from './village-migration-helpers.js';

const port = Number(process.argv[2]);
const phase = process.argv[3]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const isCandidate = phase !== 'seed';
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
  clients[i]?.connection.disconnect();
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
  const baseQueries = [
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
    tables.ownActiveDialogue,
    tables.ownAdminMutationPreviews,
  ];
  const candidateQueries = isCandidate
    ? [
        ...baseQueries,
        tables.worldNpc.where((row) => row.kind.eq('orchard_sloop')),
        tables.worldPlaceable.where((row) => row.kind.eq('hearth_streetlamp')),
        tables.ownSurvival,
        tables.willowCart,
        tables.ownShipHolds,
        tables.ownShipment,
      ]
    : baseQueries;
  await withTimeout(
    'stage_one_subscription',
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error('subscription failed')))
        .subscribe(candidateQueries);
    }),
    60000,
  );
}

const db = (i: number) => clients[i]!.connection.db;
const npc = (i: number) => db(i).worldNpc.id.find(BigInt(cook.runtimeId))!;
const board = (i: number) => [...db(i).ownInnBoard.iter()][0]!;
const wallet = (i: number) => [...db(i).ownWallet.iter()][0]!.balanceBronze;
const dialogue = (i: number) => [...db(i).ownActiveDialogue.iter()][0];
const survival = (i: number) => [...db(i).ownSurvival.iter()][0];
const shipments = (i: number) => [...((db(i) as unknown as { ownShipment: { iter(): Iterable<{
  lotId: string;
  status: string;
  itemKind: string;
  quantity: number;
  destination: string;
  atQuay: boolean;
}> } }).ownShipment.iter())];
const order = (i: number, action: string, revision = board(i).revision) =>
  clients[i]!.connection.reducers.innOrder({ action, revision });

async function sendOrder(i: number, action: string) {
  for (let attempt = 0; ; attempt++) {
    const seen = board(i).revision;
    try {
      await order(i, action, seen);
      return;
    } catch (error) {
      if (attempt >= 15 || !String(error).includes('Order changed')) throw error;
      const end = Date.now() + 5000;
      while (board(i).revision === seen && Date.now() < end) await sleep(40);
    }
  }
}

async function until(label: string, check: () => boolean, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end)
      throw Error('Timeout ' + label + ' ' + npc(0)?.wanderDirection + ' ' + board(0)?.notice);
    await sleep(40);
  }
}

const both = (check: (i: number) => boolean) => [0, 1].every(check);
type Site = { spaceId: number; tileX: number; tileY: number };
const helmet = 'hearth_common_head';
type Setup =
  | { gear: true }
  | { slot: { player: number; area: 'hotbar' | 'backpack' | 'equipment'; index: number; itemKind: string; quantity: number } }
  | { vitals: { player: number; hungerCenti: number } }
  | { hour: number }
  | { player: number; point: Site };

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
    if ('slot' in setup)
      return reducers.adminSetSlot({
        ...common,
        identity: clients[setup.slot.player]!.identity,
        expectedBaseVersion:
          preview?.baseVersion ??
          JSON.parse(
            await clients[0]!.connection.procedures.adminPlayerInventory({
              identity: clients[setup.slot.player]!.identityHex,
            }),
          ).version,
        area: setup.slot.area,
        index: setup.slot.index,
        stack: { itemKind: setup.slot.itemKind, quantity: setup.slot.quantity, durability: undefined },
      });
    if ('vitals' in setup)
      return reducers.adminSetVitals({
        ...common,
        identity: clients[setup.vitals.player]!.identity,
        expectedBaseVersion:
          preview?.baseVersion ??
          JSON.parse(
            await clients[0]!.connection.procedures.adminPlayerSnapshot({
              identity: clients[setup.vitals.player]!.identityHex,
            }),
          ).version,
        patch: {
          healthCenti: undefined,
          manaCenti: undefined,
          vigourCenti: undefined,
          hungerCenti: setup.vitals.hungerCenti,
        },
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
      if (
        attempt >= 60 ||
        !/admin_world_revision_conflict|admin_preview_stale|admin_version_conflict/.test(String(error))
      )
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

function itemCount(i: number, itemKind: string) {
  let total = 0;
  for (const cell of db(i).ownPlayerContainerCells.iter()) {
    if (cell.itemKind === itemKind) total += cell.quantity;
  }
  return total;
}

function skillProgress(i: number) {
  return [...db(i).ownPlayerSkillTracks.iter()]
    .map((row) => {
      assert.equal(row.identity.toHexString(), clients[i]!.identityHex);
      return {
        track: row.track,
        experience: String(row.experience),
        spentPoints: row.spentPoints,
        bonusPoints: row.bonusPoints,
        respecCount: row.respecCount,
      };
    })
    .sort((a, b) => a.track.localeCompare(b.track));
}

const balances = () => [wallet(0), wallet(1)].map(String);
const clock = () => db(0).worldClock.id.find(0)!.authorityTick;
const offset = () => db(0).worldEnvironment.id.find(0)!.cropCalendarOffset!;

async function setShiftTime(hour: number, day: number) {
  const calendarTick = BigInt(Math.round((day + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY));
  await clients[0]!.connection.reducers.setWorldTime({ calendarTick });
}

async function seed() {
  await admin({ hour: 14 });
  await admin({ gear: true });
  await until('equipped', () => !!gear());
  assert.equal(gear()!.container, 'equipment');
  await visit(1, kitchen);
  await sendOrder(1, 'check');
  await until('offer', () => board(1).revision > 0);
  await until('cook attending', () => npc(0)?.wanderDirection === 'working' && !npc(0).moving);
  await sendOrder(1, 'accept');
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
  await sendOrder(1, 'dispatch');
  await until(
    'carrying notice on both clients',
    () => /carrying \(yours\)/.test(board(1).notice) && /carrying \(taken\)/.test(board(0).notice),
  );
  const carried = board(1).revision;
  assert.notEqual(offset(), undefined);

  // Leave a real active_dialogue row on client 0 across the 6be9665d -> candidate
  // upgrade so the additive active_dialogue.social_greeting column default is proven live.
  for (let attempt = 0; ; attempt++) {
    const cookNow = npc(0);
    await visit(0, {
      spaceId: cookNow.spaceId,
      tileX: Math.floor(cookNow.x / TILE_SIZE_FIXED),
      tileY: Math.floor(cookNow.y / TILE_SIZE_FIXED),
    });
    try {
      await clients[0]!.connection.reducers.interactNpc({ npcId: BigInt(cook.runtimeId) });
      break;
    } catch (error) {
      if (attempt >= 10 || !/npc_out_of_range|npc_not_interactable/.test(String(error))) throw error;
      await sleep(100);
    }
  }
  await until('seeded active dialogue', () => dialogue(0)?.npcId === BigInt(cook.runtimeId));

  writeFileSync(
    'seed.json',
    JSON.stringify({
      carried,
      skills: [skillProgress(0), skillProgress(1)],
      balances: balances(),
      position: position(),
      gear: gear()!.id,
      tick: String(clock()),
      offset: String(offset()),
      activeDialogueNpcId: String(cook.runtimeId),
    }),
  );
  console.log('Seeded baseline 6be9665d', balances(), gear()!.itemKind, clock(), offset(), board(1).notice);
}

async function verifyStaging(create: boolean) {
  // A module-only upgrade keeps the installed content head, including spaces.
  const installed = buildContentRegistry(read('fixture/content-rows')).registry;
  const { decode } = await import('../packages/studio/src/tools/living-world/model.js');
  const { staffedTownCandidate } = await import('@orchard/sim/living/towns');
  const { readTownRevision, reviewTown } =
    await import('../packages/studio/src/tools/living-world/publication.js');
  const draft = decode(JSON.stringify(staffedTownCandidate(installed)));
  const targetTown = draft.towns[0]!.id;
  const { raw } = reviewTown(installed, draft, 0, null);
  const owner = clients[0]!.connection;
  const visitor = clients[1]!.connection;
  if (create) {
    assert.equal(registry.contentHash, installed.contentHash);
    const tampered = JSON.parse(raw) as Record<string, unknown>;
    tampered.contentHash = '0'.repeat(64);
    await assert.rejects(
      owner.reducers.stageTown({ target: targetTown, raw: JSON.stringify(tampered) }),
      /Stale town plan/,
    );
    await assert.rejects(visitor.reducers.stageTown({ target: targetTown, raw }), /studio_scope_required/);
    assert.equal(await owner.procedures.readStagedTown({ target: targetTown }), '');
    await owner.reducers.stageTown({ target: targetTown, raw });
    await assert.rejects(owner.reducers.stageTown({ target: targetTown, raw }), /Stale town revision/);
  }
  const saved = await owner.procedures.readStagedTown({ target: targetTown });
  assert.equal(readTownRevision(targetTown, saved, raw).revision, 1);
  const request = { action: 'activate', target: targetTown, revision: 1, expectedGeneration: 0 };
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
  console.log('Verified staged town revision and activation guards', targetTown);
}

function read(name: string) {
  return JSON.parse(readFileSync(name + '.json', 'utf8'));
}

function checkMigration() {
  const tableNames = Object.keys(BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS) as MigrationTableName[];
  const loadSnapshots = (prefix: string) =>
    Object.fromEntries(tableNames.map((table) => [table, read(prefix + '-' + table)])) as MigrationSnapshots;
  const summary = validateMigrationSnapshots(loadSnapshots('legacy'), loadSnapshots('migrated'), cook.runtimeId);
  console.log(
    'PASS migration snapshots:',
    summary.routineCount,
    'routines,',
    summary.npcCount,
    'NPCs,',
    summary.appearanceCount,
    'appearances,',
    summary.activeDialogueCount,
    'active_dialogue rows (social_greeting defaulted).',
  );
}

async function verify(upgrade: boolean) {
  const seeded = read('seed');
  for (const i of [0, 1]) {
    const tracks = skillProgress(i);
    assert.deepEqual(tracks, seeded.skills[i]);
    assert(tracks.some((r) => r.track === 'magic'), 'Expected retained magic skill track from 6be9665d');
  }
  console.log('PASS retained skill tracks including Magic for both players');

  if (upgrade) {
    // Verify migrated active_dialogue row carries empty socialGreeting default, then
    // teleport client 0 away (which clears active_dialogue without recording a dialogue_close memory).
    const retainedDialogue = dialogue(0) as { npcId: bigint; socialGreeting?: string } | undefined;
    assert(retainedDialogue && retainedDialogue.npcId === BigInt(seeded.activeDialogueNpcId));
    assert.equal(retainedDialogue.socialGreeting, '');
    await visit(0, { spaceId: ferry.spaceId, ...landing });
    await until('cleared retained dialogue on move', () => !dialogue(0));
    console.log('PASS retained active_dialogue row migrated with empty social_greeting and cleared cleanly');
  }

  const expected = [seeded.balances[0], String(BigInt(seeded.balances[1]) + 30n)];
  assert.equal(gear()?.id, seeded.gear);
  assert.equal(gear()?.quantity, 1);
  await until('visible helmet', () => db(0).playerAppearance.identity.find(player())?.visibleGear === helmet);
  assert(clock() >= BigInt(seeded.tick));
  assert.equal(String(offset()), upgrade ? seeded.offset : read('paid').offset);
  await verifyStaging(upgrade);

  if (upgrade) {
    assert.deepEqual(balances(), seeded.balances);
    assert.deepEqual(position(), seeded.position);
    assert.match(board(1).notice, /carrying \(yours\)/);
    assert.match(board(0).notice, /carrying \(taken\)/);
    await visit(1, kitchen);
    console.log('Retained shift tick', Number((clock() + offset()) % BigInt(AUTHORITY_TICKS_PER_DAY)));
    await until('staffed kitchen', () => npc(0).wanderDirection === 'working' && !npc(0).moving, 180000);
    await until('resident mood', () => /^(low|steady|bright)$/.test(npc(0).residentMood));
    for (let attempt = 0; ; attempt++) {
      const seen = board(1).revision;
      const result = await order(1, 'accept', seen).then(
        () => assert.fail('Unexpected accept while carrying'),
        (error: unknown) => String(error),
      );
      if (attempt < 10 && result.includes('Order changed')) {
        await until('fresh revision before accept retry', () => board(1).revision !== seen);
        continue;
      }
      assert.match(result, /Accept an open order|Finish your current order/);
      break;
    }
    await sendOrder(1, 'receipt');
    await until('payment', () => String(wallet(1)) === expected[1]);
  } else {
    const paid = read('paid');
    assert(clock() >= BigInt(paid.tick));
    assert.deepEqual(position(), paid.position);
  }
  await until('receipt', () => /Last receipt .*3 raw_fish · 30 bronze to you/.test(board(1).notice));
  await assert.rejects(order(1, 'receipt', seeded.carried), /Order changed/);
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
  if (upgrade) {
    writeFileSync(
      'paid.json',
      JSON.stringify({ tick: String(clock()), offset: String(offset()), position: position() }),
    );
  }
  console.log('PASS', phase, balances(), clock(), offset(), 'Single receipt, retries rejected');
}

async function verifyDelveRoundTrip(clientIndex = 1) {
  const lobby = registry.spaces.get('space:delve_lobby')!;
  const enter = lobby.portals!.find((p) => p.toSpace === lobby.id)!;
  const exit = lobby.portals!.find((p) => p.fromSpace === lobby.id)!;
  for (const portal of [enter, exit]) {
    const row = db(clientIndex).spacePortal.id.find(Number(portal.runtimeId));
    assert.equal(row?.kind, portal.portalKind);
    if (portal === enter) {
      await admin({
        player: clientIndex,
        point: { spaceId: 0, tileX: portal.fromTileX, tileY: portal.fromTileY },
      });
    }
    await clients[clientIndex]!.connection.reducers.usePortal({ portalId: Number(portal.runtimeId) });
    await until(portal.portalKind, () => {
      const pos = db(clientIndex).playerPosition.identity.find(clients[clientIndex]!.identity)!;
      return pos.spaceId === row!.toSpace;
    });
    const pos = db(clientIndex).playerPosition.identity.find(clients[clientIndex]!.identity)!;
    assert.equal(pos.x, (portal.toTileX + 0.5) * TILE_SIZE_FIXED);
    assert.equal(pos.y, (portal.toTileY + 0.5) * TILE_SIZE_FIXED);
  }
  console.log('PASS Cliffside Delve lobby entry and exit for client', clientIndex);
}

/** Connected two-client smoke of PR #488: private social memory, evening inn supper, and commercial freight. */
async function verifyVillageServicesSmoke() {
  const { decodeInnServiceNotice } = await import('../packages/sim/src/living/inn-service.js');

  // --- 1. Private resident social dialogue & memory isolation ---
  const calendarDay = Math.floor(Number(clock() + offset()) / AUTHORITY_TICKS_PER_DAY);
  await setShiftTime(14.5, calendarDay);
  await visit(0, { spaceId: ferry.spaceId, ...landing });
  await visit(1, kitchen);
  await until('cook on shift for social smoke', () => npc(0).wanderDirection === 'working' && !npc(0).moving, 90000);

  await clients[1]!.connection.reducers.interactNpc({ npcId: BigInt(cook.runtimeId) });
  await until('client 1 dialogue open', () => dialogue(1)?.npcId === BigInt(cook.runtimeId));
  const firstRow = dialogue(1) as { npcId: bigint; nodeId: string; socialGreeting: string };
  const firstGreeting = firstRow.socialGreeting;
  assert.equal(dialogue(0), undefined, 'Other client must not receive interlocutor active_dialogue row');
  assert(/^(low|steady|bright)$/.test(npc(0).residentMood), 'Public NPC row exposes only coarse mood');

  await clients[1]!.connection.reducers.chooseDialogueOption({ choiceId: 'advice' });
  await until('dialogue moved to advice', () => {
    const d = dialogue(1) as { nodeId: string; socialGreeting: string } | undefined;
    return d?.nodeId === 'advice' && d.socialGreeting === '';
  });
  await clients[1]!.connection.reducers.chooseDialogueOption({ choiceId: 'leave' });
  await until('client 1 dialogue closed', () => !dialogue(1));

  await clients[1]!.connection.reducers.interactNpc({ npcId: BigInt(cook.runtimeId) });
  await until('client 1 repeat dialogue open', () => dialogue(1)?.npcId === BigInt(cook.runtimeId));
  const repeatGreeting = (dialogue(1) as { socialGreeting: string }).socialGreeting;
  await clients[1]!.connection.reducers.closeNpcDialogue({});
  await until('client 1 repeat dialogue closed', () => !dialogue(1));

  // Client 0 (separate player) visits Nell for the first time and must NOT see client 1's memory.
  await visit(0, kitchen);
  await clients[0]!.connection.reducers.interactNpc({ npcId: BigInt(cook.runtimeId) });
  await until('client 0 dialogue open', () => dialogue(0)?.npcId === BigInt(cook.runtimeId));
  const bystanderGreeting = (dialogue(0) as { socialGreeting: string }).socialGreeting;
  assert.equal(dialogue(1), undefined, 'Client 1 must not see client 0 active_dialogue');
  await clients[0]!.connection.reducers.closeNpcDialogue({});
  await until('client 0 dialogue closed', () => !dialogue(0));

  verifyPrivateSocialGreeting(firstGreeting, repeatGreeting, bystanderGreeting);
  console.log('PASS #488 private social dialogue & memory isolation:', {
    firstGreeting,
    repeatGreeting,
    bystanderGreeting,
  });

  // --- 2. Evening inn supper service (two connected clients, scoped ownInnBoard, payment & hunger) ---
  await visit(0, { spaceId: ferry.spaceId, ...landing });
  await setShiftTime(18.25, calendarDay);
  await until('evening supper service opened on tick', () => decodeInnServiceNotice(board(1).notice) !== null, 45000);
  const opened = verifyInnBoardScoping(board(1).notice, board(0).notice, decodeInnServiceNotice);
  const seat = opened.seats.find((s) => s.phase === 'booked')!;
  assert(seat, 'Expected at least one booked supper seat');

  // Lower client 1 hunger so service/pay proves real hunger restoration alongside wallet debit.
  await admin({ vitals: { player: 1, hungerCenti: 6000 } });
  await until('hunger lowered for dining smoke', () => (survival(1)?.hungerCenti ?? 10000) <= 6500);
  await visit(1, { spaceId: opened.spaceId, tileX: seat.seatTileX, tileY: seat.seatTileY });
  await visit(0, kitchen);
  await until('both clients inside inn see dining projection', () => decodeInnServiceNotice(board(0).notice) !== null);

  const currentProjection = (i: number) => decodeInnServiceNotice(board(i).notice)!;
  const seatState = (i: number) => currentProjection(i).seats.find((s) => s.seatId === seat.seatId)!;

  await sendOrder(1, `service/seat/${seat.seatId}`);
  await until('seat occupied', () => both((i) => seatState(i).phase === 'seated'));
  assert.equal(seatState(1).isViewer, true, 'Seated diner must see isViewer=true');
  assert.equal(seatState(0).isViewer, false, 'Other diner/server must see isViewer=false');

  await sendOrder(0, `service/serve/${seat.seatId}`);
  await until('seat served', () => both((i) => seatState(i).phase === 'served'));

  await sendOrder(1, `service/eat/${seat.seatId}`);
  await until('meal eaten', () => seatState(1).eatProgress >= 1);

  const balanceBeforeMeal = wallet(1);
  const hungerBeforeMeal = survival(1)!.hungerCenti;
  const expectedMealCost = BigInt(seatState(1).priceBronze + seatState(1).drinkBronze);
  assert(expectedMealCost > 0n, 'Expected positive meal price');

  await sendOrder(1, `service/pay/${seat.seatId}`);
  await until('meal paid', () => both((i) => seatState(i).phase === 'paid'));
  assert.equal(wallet(1), balanceBeforeMeal - expectedMealCost, 'Wallet must debit exact supper total');
  assert(
    survival(1)!.hungerCenti > hungerBeforeMeal,
    `Expected hunger restoration after supper pay (${hungerBeforeMeal} -> ${survival(1)!.hungerCenti})`,
  );
  await assert.rejects(
    order(1, `service/pay/${seat.seatId}`),
    /Order changed|Finish eating before settling payment|Supper already paid/,
  );

  await sendOrder(1, `service/leave/${seat.seatId}`);
  await until('seat dirty after departure', () => both((i) => seatState(i).phase === 'dirty'));

  // Cleaning requires physical proximity to the dirty dining table.
  await assert.rejects(order(0, `service/clean/${seat.seatId}`), /Move beside the dirty table|Order changed/);
  await visit(0, { spaceId: opened.spaceId, tileX: seat.seatTileX, tileY: seat.seatTileY });
  const cleanerBalanceBefore = wallet(0);
  await sendOrder(0, `service/clean/${seat.seatId}`);
  await until('seat cleared', () => both((i) => seatState(i).phase === 'cleared'));
  assert.equal(wallet(0), cleanerBalanceBefore + 2n, 'Expected 2-bronze cleanup gratuity');
  console.log('PASS #488 evening inn supper loop:', {
    seatId: seat.seatId,
    costBronze: String(expectedMealCost),
    hungerDelta: survival(1)!.hungerCenti - hungerBeforeMeal,
  });

  // --- 3. Commercial freight shipment (ownShipment owner-only, Bramble cart haul, sloop load) ---
  // NOTE: own_shipment gates on railMember(membership !== null). In disposable/dev mode only
  // the bootstrapped owner (client 0) has a membership row while regular player client 1 has
  // membership === null; run the connected freight lifecycle as client 0 (enrolled member) and
  // verify owner-only privacy against client 1.
  await until('willow_cart initialized idle', () => {
    const cart = db(0).willowCart.id.find(0);
    return !!cart && JSON.parse(cart.motion).stage === 'idle';
  });
  await admin({ slot: { player: 0, area: 'backpack', index: 0, itemKind: 'apple', quantity: 4 } });
  await admin({ slot: { player: 0, area: 'hotbar', index: 0, itemKind: 'orchard_sloop', quantity: 1 } });
  await until('seeded freight apples and sloop', () => itemCount(0, 'apple') >= 4 && itemCount(0, 'orchard_sloop') >= 1);

  const shipFreight = (i: number, action: string, expectedLot: string) =>
    (clients[i]!.connection.reducers as unknown as {
      shipFreight(args: { action: string; expectedLot: string }): Promise<void>;
    }).shipFreight({ action, expectedLot });

  // Out-of-reach / indoors guard before visiting stable loading pad.
  await assert.rejects(shipFreight(0, 'orchard', ''), /player_not_ready|Visit the stable loading pad/);

  // Keep client 1 clear of Willowharbour cart road; place client 0 at stable loading pad (109, 445).
  await visit(1, { spaceId: TOPSIDE_SPACE_ID, tileX: 105, tileY: 445 });
  await admin({ player: 0, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 109, tileY: 445 } });
  const applesBeforeDispatch = itemCount(0, 'apple');

  await shipFreight(0, 'orchard', '');
  await until('shipment cart_in_transit', () => shipments(0).length === 1, 20000);
  const transit = verifyShipmentOwnerScoping(shipments(0), shipments(1), {
    status: 'cart_in_transit',
    itemKind: 'apple',
    quantity: 2,
    destination: 'orchard',
    atQuay: false,
  });
  assert.equal(itemCount(0, 'apple'), applesBeforeDispatch - 2, 'Expected 2 apples debited at dispatch');
  await assert.rejects(shipFreight(0, 'orchard', ''), /Shipment changed/);
  await assert.rejects(shipFreight(0, 'orchard', transit.lotId), /Finish the current shipment first/);
  // Step clear of Bramble's swept cart corridor while waiting for quay staging.
  await visit(0, { spaceId: TOPSIDE_SPACE_ID, tileX: 106, tileY: 445 });
  await until('Bramble cart moving', () => JSON.parse(db(0).willowCart.id.find(0)!.motion).stage !== 'idle');
  console.log('Bramble dispatched commercial lot', transit.lotId, 'waiting for quay arrival...');

  // Bramble travels both Willowharbour legs (~75s at 20Hz) to willowharbour:freight_quay.
  await until(
    'shipment staged_at_quay',
    () => shipments(0)[0]?.status === 'staged_at_quay' && shipments(0)[0]?.atQuay === true,
    180000,
  );
  verifyShipmentOwnerScoping(shipments(0), shipments(1), {
    lotId: transit.lotId,
    status: 'staged_at_quay',
    itemKind: 'apple',
    quantity: 2,
    destination: 'orchard',
    atQuay: true,
  });
  console.log('PASS #488 Bramble staged commercial shipment at Willowharbour quay', transit.lotId);

  // Move client 0 to Willowharbour freight pier deck (219, 401), launch Orchard Sloop in adjacent berth water, mount & load.
  await admin({ player: 0, point: { spaceId: TOPSIDE_SPACE_ID, tileX: 219, tileY: 401 } });
  await clients[0]!.connection.reducers.selectHotbar({ slot: 0 });
  const existingBoatIds = new Set(
    [...db(0).worldNpc.iter()].filter((n) => n.kind === 'orchard_sloop').map((n) => n.id),
  );
  let launched = false;
  for (const [tileX, tileY] of [
    [221, 403],
    [222, 401],
    [219, 404],
  ] as const) {
    try {
      await clients[0]!.connection.reducers.useSelected({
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
    () => [...db(0).worldNpc.iter()].some((n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id)),
    30000,
  );
  const boat = [...db(0).worldNpc.iter()].find((n) => n.kind === 'orchard_sloop' && !existingBoatIds.has(n.id))!;
  await clients[0]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until('mounted sloop', () => db(0).worldNpc.id.find(boat.id)?.rider?.toHexString() === clients[0]!.identityHex);

  await shipFreight(0, 'load', transit.lotId);
  await until('shipment aboard_ship', () => shipments(0)[0]?.status === 'aboard_ship');
  verifyShipmentOwnerScoping(shipments(0), shipments(1), {
    lotId: transit.lotId,
    status: 'aboard_ship',
    itemKind: 'apple',
    quantity: 2,
    destination: 'orchard',
    atQuay: true,
  });
  await until(
    'ship hold contains manifested apples',
    () =>
      [...db(0).ownShipHolds.iter()].some(
        (h) => h.boatId === boat.id && h.cells.some((c) => c.itemKind === 'apple' && c.quantity >= 2),
      ),
  );
  // Cannot unload at origin quay (must reach destination port).
  await assert.rejects(shipFreight(0, 'unload', transit.lotId), /port|berth|destination|quay/i);

  // Dismount sloop cleanly so client 0 is back on foot for Yarrow verification.
  await clients[0]!.connection.reducers.interactHorse({ horseId: boat.id });
  await until('dismounted sloop', () => db(0).worldNpc.id.find(boat.id)?.rider === undefined);
  console.log('PASS #488 commercial freight cart-to-ship load & hold guard verified', transit.lotId, 'boat', boat.id);
}

async function verifyAdditionalTown(restarted = false) {
  const { candidateMap, candidateRegistry, YARROW_GENERATED_SUPPRESSIONS } = await import('./second-town.js');
  const { serializeMapDocumentV3, PLAYER_HITBOX_FOOT_OFFSET } = await import('@orchard/sim');
  const { secondTownCandidate } = await import('../packages/sim/src/living/second-town.js');
  const { decode } = await import('../packages/studio/src/tools/living-world/model.js');
  const { reviewTown } = await import('../packages/studio/src/tools/living-world/publication.js');
  const definitions: { id: string; kind: string }[] = read('packages/assets/content/second-town');
  const additions = definitions.map((json) => ({ id: json.id, kind: json.kind, json: JSON.stringify(json) }));
  const candidate = candidateRegistry();
  const plan = secondTownCandidate(candidate);
  const town = plan.towns[0]!;
  const { raw } = reviewTown(candidate, decode(JSON.stringify(plan)), 0, null);
  const targetTown = town.id;
  const owner = clients[0]!.connection;
  const current = () => db(0).contentHead.packId.find('live')!;
  const archiveRaw = readFileSync(process.argv[4]!, 'utf8');
  const patched = candidateMap(archiveRaw);
  for (const id of YARROW_GENERATED_SUPPRESSIONS) {
    assert(patched.generatedSuppressions.includes(id), 'Missing Yarrow suppression ' + id);
  }
  const expectedLamps = yarrowStreetlampPlans(mapStreetlampPlans(patched));
  assert(expectedLamps.length >= 8, `Expected >=8 Yarrow #483 streetlamps, got ${expectedLamps.length}`);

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

    // Verify #483 materialized Yarrow streetlamps respond to midday (off) and night (lit).
    const baseDay = Math.floor(Number(clock() + offset()) / AUTHORITY_TICKS_PER_DAY) + 1;
    await setShiftTime(12, baseDay);
    await until(
      'Yarrow streetlamps materialized unlit at midday',
      () => {
        try {
          verifyYarrowStreetlamps([...db(0).worldPlaceable.iter()], expectedLamps, false);
          return true;
        } catch {
          return false;
        }
      },
      30000,
    );
    await setShiftTime(23, baseDay);
    await until(
      'Yarrow streetlamps lit at night',
      () => {
        try {
          verifyYarrowStreetlamps([...db(0).worldPlaceable.iter()], expectedLamps, true);
          return true;
        } catch {
          return false;
        }
      },
      30000,
    );
    console.log('PASS #483 Yarrow streetlamps materialized (8 lamps verified midday off & night lit)');

    await verifyTravel();
    await setShiftTime(23, baseDay);
    await owner.reducers.stageTown({ target: targetTown, raw });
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
      town: targetTown,
      revision: 1,
      enabled,
      running: enabled,
      generation,
    });
  };
  const change = async (action: string, expectedGeneration: number) => {
    await owner.reducers.setTownActivation({ action, target: targetTown, revision: 1, expectedGeneration });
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
    const activeDay = Math.floor(Number(clock() + offset()) / AUTHORITY_TICKS_PER_DAY);
    await change('activate', 0);
    await until(
      'both asleep',
      () => both((i) => actors(i).every((a) => a?.wanderDirection === 'sleep')),
      120000,
    );
    console.log('PASS sleeping', actors(0).map(coords));
    await setShiftTime(11.6, activeDay + 1);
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
        snapshot: await owner.procedures.readStagedTown({ target: targetTown }),
        hash: map.contentHash,
        offset: String(offset()),
        assetRevision: manifest.assetRevision,
      }),
    );
    console.log('PASS both staffed after commute', actors(0).map(coords));
    return;
  }

  const active = read('active');
  assert.equal(map.contentHash, active.hash);
  assert.equal(String(offset()), active.offset);
  assert.equal(await owner.procedures.readStagedTown({ target: targetTown }), active.snapshot);
  verifyYarrowStreetlamps([...db(0).worldPlaceable.iter()], expectedLamps, false);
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
  await until('stopped residents', () =>
    both((i) => actors(i).every((a) => a && !a.moving && !a.residentAction && !a.residentMood)),
  );
  console.log('PASS retained Yarrow schedule, staffing, pause, resume and deactivate rollback');

  // Map rollback: re-publish the pre-Yarrow archived map and verify Yarrow streetlamps are purged cleanly.
  const originalDoc = parseMapDocumentV3(archiveRaw.trim(), activeSurvivalLandmarks(candidate, TOPSIDE_SPACE_ID));
  await publishFixtureMap(clients[0]!, archiveRaw.trim(), 2, process.cwd() + '/yarrow-rollback', {
    assetRevision: active.assetRevision,
  });
  const rolledRows = readLiveRows(clients[0]!);
  const rolledMap = rolledRows.mapRow!;
  const rolledManifest = JSON.parse(rolledRows.published.shadow!.manifestJson);
  assert.equal(rolledMap.revision, 3);
  assert.equal(rolledMap.contentHash, liveMapHeadSource(originalDoc, 3).contentHash);
  assert.equal(rolledManifest.sourceRevision, 3);
  assert.equal(rolledManifest.sourceHash, rolledMap.contentHash);
  assert.equal(rolledManifest.assetRevision, active.assetRevision);
  await until(
    'Yarrow streetlamps removed on map rollback',
    () => {
      try {
        verifyYarrowStreetlampsRemoved([...db(0).worldPlaceable.iter()], expectedLamps);
        return true;
      } catch {
        return false;
      }
    },
    30000,
  );
  await state(4, false);
  await verifyDelveRoundTrip(1);
  console.log('PASS Yarrow map rollback to archived baseline, streetlamp cleanup, and Delve access');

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
    // Verify #483 Yarrow central green and east Delve trailhead neck are walkable on the live map.
    for (const spot of [
      { spaceId: 0, tileX: 468, tileY: 362 },
      { spaceId: 0, tileX: 485, tileY: 365 },
    ]) {
      await admin({ player: 1, point: spot });
    }
    console.log('PASS #483 Yarrow central green & east Delve neck walkable');
  }
}

try {
  if (phase === 'upgrade') checkMigration();
  await join(0);
  await join(1);
  if (phase === 'seed') await seed();
  else if (phase === 'yarrow-restart') await verifyAdditionalTown(true);
  else await verify(phase === 'upgrade');
  if (phase === 'restart') {
    await verifyDelveRoundTrip(1);
    await verifyVillageServicesSmoke();
    await verifyAdditionalTown(false);
  }
} finally {
  clients.forEach((_, i) => leave(i));
}
