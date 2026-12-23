import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import { buildContentRegistry, CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, TILE_SIZE_FIXED, type ContentRegistry } from '../packages/sim/src/index.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { connectWorld, subscribeChunkInputs, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';

/**
 * Plays quests with two characters, before and after a world is updated. Run by `quest-upgrade-run.sh`, in a copy of the
 * checkout that belongs to the module that is running, so the first part knows nothing of what came later.
 */
const port = Number(process.argv[2]), database = process.argv[3]!, phase = process.argv[4]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const target = { host: `http://127.0.0.1:${port}`, database }, people: WorldConnection[] = [], pulses: NodeJS.Timeout[] = [];
const BOOK = 'quest:marlow_important_book', ARRIVAL = 'quest:hearth_willowharbour_arrival', ROWAN = 'quest:hearth_meet_carpenter', FISH = 'quest:fisherman_first_catch', BERRIES = 'quest:farmer_bob_fast_strawberries', EXPEDITION = 'quest:hearth_prepare_expedition';
/** Made in Cellar Studio while the world runs: two ways, two endings. */
const NET = 'quest:the_empty_net';
const [OWNER, PLAYER] = [0, 1] as const;

type Rows<T> = { iter(): Iterable<T> };
interface RunRow { readonly questId: string; readonly run: number; readonly stage: string; readonly ending?: string | undefined; readonly road: readonly string[]; readonly goals: readonly { readonly goalId: string; readonly doneTick?: bigint | undefined }[] }
const db = (i: number) => people[i]!.connection.db, act = (i: number) => people[i]!.connection.reducers;
/** The rows of a character know a quest without the word before its name. */
const short = (id: string) => id.slice('quest:'.length);
const quest = (i: number, id: string) => [...db(i).ownPlayerQuests.iter()].find(row => row.questId === short(id));
const runs = (i: number) => [...(db(i) as unknown as { ownPlayerQuestRuns: Rows<RunRow> }).ownPlayerQuestRuns.iter()];
const runOf = (i: number, id: string) => runs(i).find(row => row.questId === short(id));
const bronze = (i: number) => [...db(i).ownWallet.iter()][0]!.balanceBronze;
const skill = (i: number, track: string) => [...db(i).ownPlayerSkillTracks.iter()].find(row => row.track === track)?.experience ?? 0n;
const carried = (i: number, item: string) => [...db(i).ownPlayerContainerCells.iter()].reduce((sum, row) => sum + (row.itemKind === item ? row.quantity : 0), 0);
const registry = (): ContentRegistry => buildContentRegistry([...db(OWNER).contentDefinition.iter()].map(({ id, kind, slug, json }) => ({ id, kind, slug, json }))).registry;

async function until(what: string, check: () => boolean, ms = 30_000): Promise<void> { for (const end = Date.now() + ms; !check(); await sleep(40)) if (Date.now() > end) throw new Error(`quest_upgrade_timeout: ${what}`); }

async function join(i: number): Promise<void> {
  const own = JSON.parse(readFileSync(`identity-${i}.json`, 'utf8')) as { identity: string; token: string }, world = people[i] = await connectWorld(target, own.token, 90_000);
  assert.equal(world.identityHex, own.identity);
  await act(i).acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
  pulses.push(setInterval(() => { void world.connection.reducers.heartbeat({ active: true }).catch(() => undefined); }, 5000));
  const later = phase === 'before' ? [] : [(tables as unknown as { ownPlayerQuestRuns: typeof tables.ownPlayerQuests }).ownPlayerQuestRuns];
  await withTimeout('quest_upgrade_subscription', new Promise<void>((resolve, reject) => {
    world.connection.subscriptionBuilder().onApplied(() => resolve()).onError(() => reject(new Error('quest_upgrade_subscription_failed'))).subscribe([
      tables.worldNpc, tables.playerPosition, tables.ownWallet, tables.ownPlayerSkillTracks, tables.ownPlayerContainerCells, tables.contentHead, tables.contentDefinition,
      tables.ownActiveDialogue, tables.ownAdminMutationPreviews, tables.ownPlayerQuests, tables.ownPlayerQuestBaselines, tables.ownQuestWorldItems, ...later,
    ]);
  }), 60_000);
}

let sequence = 0;
/** Looked at first, then done: the way Studio moves somebody. The clock may move in between, then it is looked at again. */
async function carry(i: number, spaceId: number, tileX: number, tileY: number): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const clientMutationId = `quests-${Date.now()}-${sequence++}`, common = { clientMutationId, reason: 'Throwaway world', identity: people[i]!.identity, spaceId, tileX, tileY };
    try {
      await act(OWNER).adminTeleportPlayer({ ...common, dryRun: true, previewFingerprint: undefined, expectedBaseVersion: '' });
      const seen = () => [...db(OWNER).ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId);
      await until('the look before a move', () => seen() !== undefined);
      await act(OWNER).adminTeleportPlayer({ ...common, dryRun: false, previewFingerprint: seen()!.fingerprint, expectedBaseVersion: seen()!.baseVersion }); return;
    } catch (error) { if (attempt >= 60 || !/admin_world_revision_conflict|admin_preview_stale|admin_version_conflict/u.test(String(error))) throw error; }
  }
}
/** Every tile from which a hand still reaches the middle one, the nearest first. */
const AROUND = [-3, -2, -1, 0, 1, 2, 3].flatMap(dx => [-3, -2, -1, 0, 1, 2, 3].map(dy => [dx, dy] as const)).filter(([dx, dy]) => Math.hypot(dx, dy) <= 3).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
async function goTo(i: number, spaceId: number, x: number, y: number): Promise<void> {
  for (const [dx, dy] of AROUND) {
    try { await carry(i, spaceId, x + dx, y + dy); return; } catch (error) { if (!String(error).includes('admin_position_blocked')) throw error; }
  }
  throw new Error(`quest_upgrade_no_room at ${spaceId}: ${x}, ${y}`);
}
/** Walks up to somebody and speaks to them. */
async function speak(i: number, npc: string): Promise<void> {
  const person = registry().npcs.get(npc as never)!, id = BigInt(person.runtimeId);
  for (let attempt = 0; ; attempt++) {
    const at = db(OWNER).worldNpc.id.find(id); if (!at) throw new Error(`quest_upgrade_nobody: ${npc}`);
    await goTo(i, at.spaceId, Math.floor(at.x / TILE_SIZE_FIXED), Math.floor(at.y / TILE_SIZE_FIXED));
    try { await act(i).interactNpc({ npcId: id }); break; } catch (error) { if (attempt >= 20 || !String(error).includes('npc_out_of_range')) throw error; }
  }
  await until(`a talk with ${npc}`, () => [...db(i).ownActiveDialogue.iter()][0]?.npcId === id);
}
/** The answers that lead from the first letter to the one that takes a quest or hands it in. */
function answers(npc: string, id: string, action: 'accept' | 'turn_in'): readonly string[] {
  const now = registry(), talk = now.dialogues.get(now.npcs.get(npc as never)!.dialogue!)!, nodes = new Map(talk.nodes.map(node => [node.id, node])), seen = new Set<string>();
  const ways: { readonly node: string; readonly said: readonly string[] }[] = [{ node: talk.initialNodeId, said: [] }];
  for (let way = ways.shift(); way; way = ways.shift()) {
    if (seen.has(way.node)) continue; seen.add(way.node);
    for (const choice of nodes.get(way.node)?.choices ?? []) {
      if (choice.quest !== undefined && choice.quest.quest !== id) continue;
      if (choice.quest?.action === action) return [...way.said, choice.id];
      if (choice.nextNodeId && choice.quest?.action === undefined && (choice.quest === undefined || choice.quest.requires === (action === 'accept' ? 'available' : 'complete'))) ways.push({ node: choice.nextNodeId, said: [...way.said, choice.id] });
    }
  }
  throw new Error(`quest_upgrade_no_answer: ${npc} ${id} ${action}`);
}
async function say(i: number, npc: string, id: string, action: 'accept' | 'turn_in'): Promise<void> {
  if (action === 'accept' && quest(i, id) !== undefined) return;
  await speak(i, npc); for (const choiceId of answers(npc, id, action)) await act(i).chooseDialogueOption({ choiceId });
  await until(`${action} ${id}`, () => { const state = quest(i, id)?.state; return action === 'accept' ? state !== undefined : state === 'turned_in'; });
}
const reward = (id: string): { readonly bronze: number; readonly experience: readonly { readonly skill: string; readonly amount: number }[] } => {
  const now = registry().quests.get(id as never) as unknown as { rewards?: { bronze: number; experience: never[] }; endings?: { outcome: string; reward: { bronze: number; experience: never[] } }[] }; return now.rewards ?? now.endings!.find(({ outcome }) => outcome === 'success')!.reward;
};
/** Hands a quest in and counts what came for it. */
async function handIn(i: number, npc: string, id: string, expected = reward(id)): Promise<void> {
  const money = bronze(i), before = expected.experience.map(({ skill: track }) => skill(i, track)); assert.equal(quest(i, id)?.state, 'complete', `${id} is not ready`);
  await say(i, npc, id, 'turn_in'); await until(`the reward of ${id}`, () => bronze(i) === money + BigInt(expected.bronze));
  expected.experience.forEach(({ skill: track, amount }, at) => assert(skill(i, track) >= before[at]! + BigInt(amount), `${id} gives no ${track}`));
  console.log(`  ${short(id)}: handed in, ${expected.bronze} bronze`);
}
async function takeBook(i: number): Promise<void> {
  if (quest(i, BOOK)?.state === 'complete') return;
  const item = () => [...db(i).ownQuestWorldItems.iter()].find(row => row.questId === short(BOOK)); await until('the book on the table', () => item() !== undefined);
  const { spaceId, table } = [...registry().spaces.values()].flatMap(space => (space.surfaces ?? []).filter(({ id }) => BigInt(id) === item()!.surfaceId).map(surface => ({ spaceId: space.spaceId, table: surface })))[0]!;
  await goTo(i, spaceId, table.tileX, table.tileY); await act(i).pickupQuestWorldItem({ itemId: item()!.id }); await until('the book in the bag', () => quest(i, BOOK)?.state === 'complete');
}
const HARBOUR = { spaceId: 0, tileX: Math.floor(53_632 / TILE_SIZE_FIXED), tileY: Math.floor(102_528 / TILE_SIZE_FIXED) };
const states = (i: number) => Object.fromEntries([...db(i).ownPlayerQuests.iter()].map(row => [row.questId, [row.state, String(row.acceptedTick), String(row.completedTick ?? ''), String(row.turnedInTick ?? ''), row.pinned]]).sort(([a], [b]) => String(a) < String(b) ? -1 : 1));
const keep = (name: string, value: unknown) => writeFileSync(`${name}.json`, JSON.stringify(value)), kept = (name: string) => JSON.parse(readFileSync(`${name}.json`, 'utf8')) as never;
const refused = (words: RegExp, doing: Promise<unknown>) => assert.rejects(doing, (error: unknown) => words.test(String(error)));

async function before(): Promise<void> {
  await subscribeChunkInputs(people[OWNER]!);
  if ([...db(OWNER).worldChunkShadow.iter()].length === 0) await publishFixtureMap(people[OWNER]!, readFileSync('island.json', 'utf8').trim(), 0, `${process.cwd()}/island`);
  await act(OWNER).setChunkAuthority({ mode: 'on' });
  // One quest of each kind: claimed, ready but not claimed, half done, only just taken.
  if (quest(PLAYER, BOOK)?.state !== 'turned_in') { await say(PLAYER, 'npc:marlow', BOOK, 'accept'); await takeBook(PLAYER); await handIn(PLAYER, 'npc:marlow', BOOK); }
  await say(OWNER, 'npc:marlow', BOOK, 'accept'); await takeBook(OWNER);
  await say(PLAYER, 'npc:fisherman_fin', ARRIVAL, 'accept'); await goTo(PLAYER, HARBOUR.spaceId, HARBOUR.tileX, HARBOUR.tileY);
  await say(PLAYER, 'npc:fisherman_fin', FISH, 'accept'); await say(PLAYER, 'npc:farmer_bob', BERRIES, 'accept');
  await say(OWNER, 'npc:fisherman_fin', ARRIVAL, 'accept'); await goTo(OWNER, HARBOUR.spaceId, HARBOUR.tileX, HARBOUR.tileY); await speak(OWNER, 'npc:willow_harbour_guide');
  await until('the harbour seen', () => quest(OWNER, ARRIVAL)?.state === 'complete'); await handIn(OWNER, 'npc:willow_harbour_guide', ARRIVAL);
  await say(OWNER, 'npc:willow_harbour_guide', ROWAN, 'accept');
  assert.equal(quest(PLAYER, ARRIVAL)?.state, 'active'); assert.equal(carried(PLAYER, 'bob_fast_strawberry_seeds'), 6); assert.equal(carried(PLAYER, 'fishing_rod'), 1);
  keep('states', [states(OWNER), states(PLAYER)]); console.log('  before:', JSON.stringify([states(OWNER), states(PLAYER)].map(all => Object.entries(all).map(([id, [state]]) => `${id} ${state}`))));
}

type Sql = readonly [{ readonly schema: { readonly elements: readonly unknown[] }; readonly rows: readonly (readonly unknown[])[] }];
/** The rows of the characters as the host had them just before and just after, with nothing in between but the update. */
function sameRows(): void {
  for (const table of ['player_quest', 'player_quest_baseline', 'quest_world_item', 'player_quest_flag', 'player_quest_reach_presence', 'player_wallet', 'player_skill_track', 'player_container_cell']) {
    const [was] = kept(`before-${table}`) as Sql, [now] = kept(`after-${table}`) as Sql, words = (rows: Sql[0]['rows']) => rows.map(row => JSON.stringify(row)).sort();
    assert.deepEqual(now.schema, was.schema, `${table} has another shape`); assert.deepEqual(words(now.rows), words(was.rows), `${table} changed`); console.log(`  ${table}: ${was.rows.length} rows, all the same`);
  }
  const [was] = kept('before-player_statistic') as Sql, [now] = kept('after-player_statistic') as Sql; assert(now.rows.length >= was.rows.length, 'counts were lost');
}

async function updated(): Promise<void> {
  // The new module still reads the content of before: a release puts the content in a moment later.
  sameRows(); assert.deepEqual([states(OWNER), states(PLAYER)], kept('states'));
  await handIn(OWNER, 'npc:marlow', BOOK); assert.equal(runOf(OWNER, BOOK)?.ending, 'turned_in');
  await speak(PLAYER, 'npc:marlow'); await refused(/dialogue_choice_unavailable|behaviour|unavailable/u, act(PLAYER).chooseDialogueOption({ choiceId: 'quest_offer' }));
  assert.equal(quest(PLAYER, BOOK)?.state, 'turned_in');
}

async function content(): Promise<void> {
  const { prepareContentHeadCandidate, parseContentHeadCapture, artifactSha256, canonicalArtifactBytes } = await import('./content-head-release.js');
  const head = db(OWNER).contentHead.packId.find('live')!, capture = parseContentHeadCapture({
    format: 'orchard.content-head-capture.v1', database, capturedAt: new Date().toISOString(),
    head: { packId: 'live', revision: String(head.revision), contentHash: head.contentHash, engineVersion: head.engineVersion, definitionCount: head.definitionCount, clientMutationId: head.clientMutationId },
    definitions: [...db(OWNER).contentDefinition.iter()].map(row => ({ id: row.id, kind: row.kind, revision: String(row.revision), hash: row.hash, json: row.json })),
  });
  const made = prepareContentHeadCandidate({ capture, captureSha256: artifactSha256(canonicalArtifactBytes(capture)), reviewer: 'trial', changeRequest: 'Throwaway world', reviewedAt: new Date().toISOString() });
  await act(OWNER).publishContentChangeSet({ packId: 'live', expectedRevision: head.revision, clientMutationId: made.clientMutationId, upserts: JSON.stringify(made.upserts), deletes: '[]', note: made.note });
  await until('the content of the release', () => db(OWNER).contentHead.packId.find('live')!.contentHash === made.resultingHead.contentHash); await until('its rows', () => db(OWNER).contentDefinition.id.find(BOOK)?.json.includes('"stages"') === true);
  console.log(`  content: ${made.upserts.length} definitions new, ${made.upserts.filter(({ kind }) => kind === 'quest').length} of them quests`);
  // Half done before the update, finished after it. The harbour was seen before; only Pip is left.
  await speak(PLAYER, 'npc:willow_harbour_guide'); await until('Pip met', () => quest(PLAYER, ARRIVAL)?.state === 'complete'); await handIn(PLAYER, 'npc:willow_harbour_guide', ARRIVAL);
  await speak(OWNER, 'npc:willow_carpenter'); await until('Rowan met', () => quest(OWNER, ROWAN)?.state === 'complete'); await handIn(OWNER, 'npc:willow_carpenter', ROWAN);
  // A quest that was only taken can be given up, and its things go back. Then it is taken anew.
  await act(PLAYER).abandonQuest({ questId: short(BERRIES) }); await until('the seeds given back', () => carried(PLAYER, 'bob_fast_strawberry_seeds') === 0 && quest(PLAYER, BERRIES) === undefined);
  await say(PLAYER, 'npc:farmer_bob', BERRIES, 'accept'); assert.equal(carried(PLAYER, 'bob_fast_strawberry_seeds'), 6);
  // One that needs another first, taken for the first time after the update.
  await say(PLAYER, 'npc:willow_smith', EXPEDITION, 'accept');
  assert.equal(quest(PLAYER, FISH)?.state, 'active'); keep('states', [states(OWNER), states(PLAYER)]); keep('runs', [runs(OWNER).length, runs(PLAYER).length]);
}

async function restarted(): Promise<void> {
  assert.deepEqual([states(OWNER), states(PLAYER)], kept('states')); assert.deepEqual([runs(OWNER).length, runs(PLAYER).length], kept('runs'));
  assert.deepEqual([BOOK, ARRIVAL].map(id => runOf(PLAYER, id)?.ending ?? quest(PLAYER, id)?.state), ['turned_in', 'turned_in']); console.log(`  after a restart: ${runs(OWNER).length} and ${runs(PLAYER).length} quests stand where they stood`);
}

async function published(): Promise<void> {
  const made = registry().quests.get(NET as never); assert(made, 'the quest of Studio is not there'); console.log(`  live: "${made.title}", revision ${db(OWNER).contentHead.packId.find('live')!.revision}`);
  // Two characters, the same quest, two ways through it: one still has the rod of Fin.
  assert.equal(carried(PLAYER, 'fishing_rod'), 1); assert.equal(carried(OWNER, 'fishing_rod'), 0);
  for (const [i, ending] of [[PLAYER, 'mended'], [OWNER, 'told']] as const) {
    if (quest(i, NET)?.state === 'turned_in') continue;
    // There is one free spot beside Fin.
    await goTo(i === OWNER ? PLAYER : OWNER, HARBOUR.spaceId, HARBOUR.tileX, HARBOUR.tileY); await say(i, 'npc:fisherman_fin', NET, 'accept'); await speak(i, 'npc:farmer_bob');
    await until('the way that fits', () => (runOf(i, NET)?.road.length ?? 0) > 0 && (quest(i, NET)?.state === 'complete' || runOf(i, NET)?.stage === 'mend'));
    if (runOf(i, NET)?.stage === 'mend') { await speak(i, 'npc:marlow'); await until('the net mended', () => quest(i, NET)?.state === 'complete'); }
    await handIn(i, 'npc:fisherman_fin', NET, (made as unknown as { endings: readonly { id: string; reward: never }[] }).endings.find(({ id }) => id === ending)!.reward); assert.equal(runOf(i, NET)?.ending, ending); console.log(`  ${i === PLAYER ? 'with a rod' : 'without a rod'}: ${runOf(i, NET)?.road.join(' > ')} > ${ending}`);
  }
}

const parts: Readonly<Record<string, () => Promise<void>>> = { before, updated, content, restarted, published };
try { console.log(phase); await Promise.all([join(OWNER), join(PLAYER)]); await parts[phase]!(); console.log(`PASS ${phase}`); }
finally { pulses.forEach(clearInterval); for (const { connection } of people) connection.disconnect(); }
process.exit(0);
