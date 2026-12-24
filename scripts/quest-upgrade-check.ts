import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathOf } from 'node:path';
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
  // What the module of before does not have yet.
  const known = tables as unknown as Readonly<Record<string, typeof tables.ownPlayerQuests | undefined>>, later = ['ownPlayerQuestRuns', 'ownQuestTalk'].flatMap(name => known[name] ?? []);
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
interface TalkRow { readonly nodeId: string; readonly menu: readonly { readonly id: string; readonly label: string }[]; readonly page?: { readonly body: string; readonly answers: readonly { readonly id: string; readonly label: string; readonly lacks?: string | undefined; readonly final: boolean }[] } | undefined }
const talkOf = (i: number): TalkRow | undefined => [...(db(i) as unknown as { ownQuestTalk: Rows<TalkRow> }).ownQuestTalk.iter()][0];
/** Picks the talk of a quest in the menu of a person, and gives back the letter they say first. */
async function open(i: number, npc: string, id: string): Promise<NonNullable<TalkRow['page']>> {
  await speak(i, npc); const entry = () => talkOf(i)?.menu.find(one => one.id.startsWith(`quest/${short(id)}/`)); await until(`${npc} has something to say of ${id}`, () => entry() !== undefined);
  await act(i).chooseDialogueOption({ choiceId: entry()!.id }); await until('the first letter', () => talkOf(i)?.page !== undefined); return talkOf(i)!.page!;
}
/** The answer of this letter that takes the quest, or goes a way. */
const answerThat = (i: number, id: string, does: string): string => {
  const [, , talkId, pageId] = talkOf(i)!.nodeId.split('/'), made = registry().quests.get(id as never) as unknown as OwnTalk, talk = [...made.offer ? [made.offer] : [], ...made.stages.flatMap(({ talks = [] }) => talks)].find(one => one.id === talkId)!, stage = made.stages.find(({ talks = [] }) => talks.includes(talk));
  const answer = talk.pages.find(one => one.id === pageId)!.answers!.find(({ pulls }) => pulls !== undefined && (pulls.kind === does || pulls.kind === 'choice' && stage?.lines.some(({ to, trigger }) => to === does && trigger.choice === pulls.choice))); assert(answer, `nobody can say: ${does}`); return answer.id;
};
interface OwnTalk { readonly offer?: Talk; readonly stages: readonly { readonly talks?: readonly Talk[]; readonly lines: readonly { readonly to: string; readonly trigger: { readonly choice?: string } }[] }[] }
interface Talk { readonly id: string; readonly pages: readonly { readonly id: string; readonly body: string; readonly answers?: readonly { readonly id: string; readonly pulls?: { readonly kind: string; readonly choice?: string } }[] }[] }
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
const states = (i: number): Readonly<Record<string, readonly unknown[]>> => Object.fromEntries([...db(i).ownPlayerQuests.iter()].map(row => [row.questId, [row.state, String(row.acceptedTick), String(row.completedTick ?? ''), String(row.turnedInTick ?? ''), row.pinned]]).sort(([a], [b]) => String(a) < String(b) ? -1 : 1));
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
  if (existsSync('before-player_quest_run.json')) {
    // A row of before gets the columns that are new, each with nothing in it.
    const [was] = kept('before-player_quest_run') as Sql, [now] = kept('after-player_quest_run') as Sql, more = now.schema.elements.length - was.schema.elements.length, words = (rows: Sql[0]['rows']) => rows.map(row => JSON.stringify(row.slice(0, was.schema.elements.length))).sort();
    assert(more >= 0); assert(was.rows.length > 0, 'no quest was under way'); assert.deepEqual(words(now.rows), words(was.rows), 'player_quest_run changed'); assert(now.rows.every(row => row.slice(was.schema.elements.length).every(value => JSON.stringify(value) === '[]'))); console.log(`  player_quest_run: ${was.rows.length} rows, all the same, ${more} new columns`);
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
  // When the content of before is already that of the release, there is nothing to put in.
  const made = prepareContentHeadCandidate({ capture, captureSha256: artifactSha256(canonicalArtifactBytes(capture)), reviewer: 'trial', changeRequest: 'Throwaway world', reviewedAt: new Date().toISOString() });
  const { questWordsFrom, withQuestWords } = await import('./quest-letters.js');
  if (made.upserts.length > 0) await act(OWNER).publishContentChangeSet({ packId: 'live', expectedRevision: head.revision, clientMutationId: made.clientMutationId, upserts: JSON.stringify(withQuestWords(made.upserts, await questWordsFrom(process.env['QUEST_LETTERS_DIR']))), deletes: '[]', note: made.note });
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

/** A quest whose letters nobody can read ahead. Its words are made up. */
const SAMPLE = 'quest:sample_letters';
async function letters(): Promise<void> {
  const page = (id: string, body: string, answers: object[] = []) => ({ id, body, answers }), later = 'A sample that comes later.';
  const sample = (body: string) => ({
    id: SAMPLE, kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Everybody sees this.', giver: 'npc:marlow', start: 'a',
    offer: { id: 'ask', npc: 'npc:marlow', label: 'A sample to ask about', pages: [page('one', body, [{ id: 'yes', label: 'Sample yes', to: 'two', pulls: { kind: 'accept' } }]), page('two', later)] },
    stages: [{ id: 'a', goals: [{ id: 'g', kind: 'talk', label: 'Talk to Marlow', npcs: ['npc:marlow'], count: 1 }], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' } }] }], endings: [{ id: 'end', outcome: 'success' }],
  });
  const head = () => db(OWNER).contentHead.packId.find('live')!, sent = (i: number) => db(i).contentDefinition.id.find(SAMPLE)?.json ?? '';
  const publish = async (json: string): Promise<bigint> => {
    const expectedRevision = head().revision; await act(OWNER).publishContentChangeSet({ packId: 'live', expectedRevision, clientMutationId: `sample-${expectedRevision}`, upserts: JSON.stringify([{ id: SAMPLE, kind: 'quest', json }]), deletes: '[]', note: 'A sample' });
    await until('the sample', () => head().revision === expectedRevision + 1n); await until('it at the player', () => db(PLAYER).contentHead.packId.find('live')!.revision === expectedRevision + 1n && sent(PLAYER) === sent(OWNER)); return expectedRevision + 1n;
  };
  const sql = async (i: number, table: string): Promise<Response> => fetch(`${target.host}/v1/database/${database}/sql`, { method: 'POST', body: `SELECT * FROM ${table}`, headers: { Authorization: `Bearer ${(JSON.parse(readFileSync(`identity-${i}.json`, 'utf8')) as { token: string }).token}` } });
  const words = (i: number, seals: string[]) => people[i]!.connection.procedures.readQuestLetters({ seals }), first = 'A sample nobody may read ahead.';
  await publish(JSON.stringify(sample(first)));
  const seal = /✉([0-9a-f]{16})/u.exec(sent(PLAYER))?.[1]; assert(seal, 'the words were sent to everybody'); assert.match(sent(PLAYER), /Everybody sees this/u);
  // What the player holds, all of it, before they have asked: not one of the words.
  const holds = () => JSON.stringify(Object.values(db(PLAYER) as unknown as Record<string, Partial<Rows<object>>>).flatMap(table => typeof table?.iter === 'function' ? [...table.iter()] : []), (_, value: unknown) => typeof value === 'bigint' ? String(value) : value);
  assert.doesNotMatch(holds(), /nobody may read|comes later|sample to ask/u);
  await assert.rejects(words(PLAYER, [seal]), /studio_scope_required/u); assert.equal((await sql(PLAYER, 'quest_letters')).ok, false); assert.equal((await sql(PLAYER, 'content_revision')).ok, false);
  for (const table of ['content_definition', 'content_revision', 'world_admin_audit']) { const answer = await sql(OWNER, table); assert(answer.ok); assert.doesNotMatch(await answer.text(), /nobody may read ahead/u, table); }
  const [kept] = await words(OWNER, [seal]); assert.deepEqual([kept?.quest, [...kept?.words ?? []].sort()], [SAMPLE, [first, later, 'A sample to ask about', 'Sample yes'].sort()]);
  const said = async (): Promise<string> => (await open(PLAYER, 'npc:marlow', SAMPLE)).body;
  assert.equal(await said(), first); assert.doesNotMatch(holds(), /comes later/u, 'the next letter was sent too early');
  // What was written on the world is copied whole into a private folder, and until that is pushed a release would stop.
  const { copyQuests } = await import('./quest-letters-world.js'), { questsNotKept } = await import('./quest-letters.js'), place = mkdtempSync(pathOf(tmpdir(), 'orchard-quest-copy-')), folder = pathOf(place, 'clone');
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', place, '-c', 'user.name=Sample', '-c', 'user.email=sample@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' }), live = () => [...db(OWNER).contentDefinition.iter()];
    git('init', '-q', '--bare', '-b', 'main', 'far'); git('clone', '-q', 'far', 'clone'); git('-C', folder, 'commit', '-q', '--allow-empty', '-m', 'Empty'); git('-C', folder, 'push', '-q', '-u', 'origin', 'HEAD:main');
    await assert.rejects(copyQuests([...db(PLAYER).contentDefinition.iter()], seals => words(PLAYER, seals), folder), /studio_scope_required/u);
    assert.deepEqual(await copyQuests(live(), seals => words(OWNER, seals), folder), { written: [SAMPLE], same: [], ahead: [] }); assert(readFileSync(pathOf(folder, `${short(SAMPLE)}.json`), 'utf8').includes(first));
    assert.deepEqual(await questsNotKept(live(), folder), [SAMPLE]); git('-C', folder, 'add', '-A'); git('-C', folder, 'commit', '-qm', 'Quests'); git('-C', folder, 'push', '-q'); assert.deepEqual(await questsNotKept(live(), folder), []);
  } finally { rmSync(place, { recursive: true }); }
  // Somebody changes one text and sends the marks of the others back, then takes that back.
  const mixed = sent(OWNER).replace(JSON.stringify(`✉${seal}.${kept!.words.indexOf(first)}`), JSON.stringify('Another sample.')); assert.notEqual(mixed, sent(OWNER));
  const changed = await publish(mixed); assert(!sent(PLAYER).includes(seal)); assert.equal(await said(), 'Another sample.');
  await act(OWNER).restoreContentRevision({ revision: changed, expectedRevision: head().revision, clientMutationId: `sample-back-${changed}`, note: 'Back' }); await until('the first words again', () => sent(PLAYER).includes(seal)); assert.equal(await said(), first);
  await refused(/quest_words_unknown/u, publish(sent(OWNER).replaceAll(seal, '0123456789abcdef')));
  await act(PLAYER).chooseDialogueOption({ choiceId: answerThat(PLAYER, SAMPLE, 'accept') }); await until('the second letter', () => talkOf(PLAYER)?.page?.body === later); assert.equal(quest(PLAYER, SAMPLE)?.state === undefined, false);
  console.log('  letters: only marks are sent, one letter at a time is read, an older revision brings its words back, the whole quest is copied');
}

async function published(): Promise<void> {
  const made = registry().quests.get(NET as never); assert(made, 'the quest of Studio is not there'); console.log(`  live: "${made.title}", revision ${db(OWNER).contentHead.packId.find('live')!.revision}`);
  // Two characters, the same quest, two ways through it: one still has the rod of Fin.
  assert.equal(carried(PLAYER, 'fishing_rod'), 1); assert.equal(carried(OWNER, 'fishing_rod'), 0);
  for (const [i, ending] of [[PLAYER, 'mended'], [OWNER, 'told']] as const) {
    if (quest(i, NET)?.state === 'turned_in') continue;
    // There is one free spot beside Fin.
    const aside = () => goTo(i === OWNER ? PLAYER : OWNER, HARBOUR.spaceId, HARBOUR.tileX, HARBOUR.tileY); await aside();
    if (quest(i, NET) === undefined) { await open(i, 'npc:fisherman_fin', NET); await act(i).chooseDialogueOption({ choiceId: answerThat(i, NET, 'accept') }); await until('the quest taken', () => quest(i, NET) !== undefined); }
    if (runOf(i, NET)?.stage === 'first') await speak(i, 'npc:farmer_bob');
    await until('the way that fits', () => (runOf(i, NET)?.road.length ?? 0) > 0);
    if (runOf(i, NET)?.stage === 'mend') await speak(i, 'npc:marlow');
    await until('the last stage', () => runOf(i, NET)?.stage === 'back'); await aside();
    // The letters of the stage are not in the menu of anybody else, and nothing of a later letter is sent.
    const said = await open(i, 'npc:fisherman_fin', NET), whole = said.answers.find(({ id }) => id === answerThat(i, NET, 'mended'))!, told = said.answers.find(({ id }) => id === answerThat(i, NET, 'told'))!; assert.equal(told.final, true);
    if (i === OWNER) { assert.match(whole.lacks ?? '', /rod/u); await refused(/dialogue_choice_unavailable/u, act(i).chooseDialogueOption({ choiceId: whole.id })); assert.equal(runOf(i, NET)?.stage, 'back'); } else assert.equal(whole.lacks, undefined);
    const gift = said.answers.find(({ label }) => /strawberry/u.test(label))!, berries = carried(i, 'strawberry'); await act(i).chooseDialogueOption({ choiceId: gift.id }); await until('the gift', () => carried(i, 'strawberry') === berries + 1);
    const again = await open(i, 'npc:fisherman_fin', NET); assert.equal(again.answers.some(({ id }) => id === gift.id), false, 'the gift is given twice'); await refused(/dialogue_choice_unavailable/u, act(i).chooseDialogueOption({ choiceId: gift.id }));
    const pays = (made as unknown as { endings: readonly { id: string; reward: { bronze: number } }[] }).endings.find(({ id }) => id === ending)!.reward.bronze, money = bronze(i);
    await act(i).chooseDialogueOption({ choiceId: answerThat(i, NET, ending) }); await until('the end', () => quest(i, NET)?.state === 'turned_in' && bronze(i) === money + BigInt(pays)); assert.equal(runOf(i, NET)?.ending, ending); await until('the last letter', () => talkOf(i)?.page !== undefined && talkOf(i)!.page!.answers.length === 0);
    console.log(`  ${i === PLAYER ? 'with a rod' : 'without a rod'}: ${runOf(i, NET)?.road.join(' > ')} > ${ending}, ${pays} bronze, then: "${talkOf(i)!.page!.body}"`);
  }
}

const parts: Readonly<Record<string, () => Promise<void>>> = { before, updated, content, restarted, letters, published };
try { console.log(phase); await Promise.all([join(OWNER), join(PLAYER)]); await parts[phase]!(); console.log(`PASS ${phase}`); }
finally { pulses.forEach(clearInterval); for (const { connection } of people) connection.disconnect(); }
process.exit(0);
