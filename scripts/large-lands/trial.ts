/**
 * Measures a land in the private world of world.sh, never anywhere else.
 *   npx tsx <state>/work/scripts/large-lands/trial.ts <state directory> <publication folder> <blob folder> <step...>
 * Steps: island (publishes the map of <publication folder>/live-map-row.json for space 0) · land:<columns>x<rows> (a land of copies of its chunks) ·
 *        chunks (the land of `chunks.ts` in LAND_FOLDER) · change:<chunks>x<times> (publishes it again with some of its chunks changed) ·
 *        restart (host off and on again; needs LAND_WORLD_DISK=1) ·
 *        cross:<column> (a boat sails from the land over the line into the sea of the island and back) ·
 *        fill:<space>:<animals> · tick:<space>:<players>:<seconds> (players walk about; median and slowest of the timed ticks, and memory of the host)
 */
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { bootstrapContentRegistry } from '../../packages/sim/src/index.js';
import { decodeWorldChunk, encodeWorldChunk, type WorldChunkManifest } from '../../packages/sim/src/world-chunk.js';
import { assertSoakTarget, connectWorld, subscribeChunkInputs, type WorldConnection } from '../chunk-authority-live-rows.js';
import { publishFixtureMap } from '../chunk-fixture-publication.js';
import { assembleChunkLiveIslandRuntime } from '../../packages/world/src/content/chunk-authority-runtime.js';
import { tables as worldTables } from '../../packages/world-bindings/src/index.js';
import { syntheticLand } from './synthetic-land.js';

const run = promisify(execFile), [stateArg, folderArg, blobArg, ...steps] = process.argv.slice(2), state = resolve(stateArg!), folder = resolve(folderArg!), blobFolder = resolve(blobArg!);
const readTarget = () => JSON.parse(readFileSync(join(state, 'target.json'), 'utf8')) as { host: string; database: string; hostPid: number; pid: number };
let target = readTarget();
assertSoakTarget(target);
const token = readFileSync(join(state, 'owner-token'), 'utf8').trim(), sleep = (ms: number) => new Promise((done) => setTimeout(done, ms)), say = (value: object) => console.log(JSON.stringify(value));
let owner = await connectWorld(target, token); await subscribeChunkInputs(owner);
const memoryMb = () => Math.round(Number(/VmRSS:\s+(\d+)/u.exec(readFileSync(`/proc/${target.hostPid}/status`, 'utf8'))![1]) / 1024);
const cpuSeconds = () => { const field = readFileSync(`/proc/${target.hostPid}/stat`, 'utf8').split(') ')[1]!.split(' '); return (Number(field[11]) + Number(field[12])) / 100; };
type Reducers = { trialGo(at: { spaceId: number; tileX: number; tileY: number }): Promise<void>; trialBoat(what: { kind: string }): Promise<void>; trialFill(of: { spaceId: number; first: number; count: number; size: number }): Promise<void> };
const trial = (world: WorldConnection) => world.connection.reducers as unknown as Reducers;
/** Open ground to stand on, spread over the space. */
const open = (spaceId: number): [number, number][] => JSON.parse(readFileSync(join(state, `open-${spaceId}.json`), 'utf8')) as [number, number][];
function keepOpen(spaceId: number, width: number, height: number, blocked: ArrayLike<number>) {
  const found: [number, number][] = [];
  for (let y = 40; y < height - 40; y += 23) for (let x = 40; x < width - 40; x += 23) {
    let free = true; for (let dy = -3; dy <= 3 && free; dy++) for (let dx = -3; dx <= 3; dx++) if (blocked[(y + dy) * width + x + dx]) { free = false; break; }
    if (free) found.push([x, y]);
  }
  writeFileSync(join(state, `open-${spaceId}.json`), JSON.stringify(found)); return found.length;
}
/** Every tick of the world as a client sees it. The log names one tick in twenty, so it can never show less than a second. */
const beats: number[] = [];
async function watchClock() {
  const { connection } = await connectWorld(target, token);
  await new Promise<void>((done, fail) => { connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(new Error('no clock'))).subscribe([worldTables.worldClock]); });
  connection.db.worldClock.onUpdate(() => { beats.push(Date.now()); });
}
await watchClock();
/** Longest stretch without a tick between two times, in seconds: the clock of the world stood still. Only means something while a player is there. */
async function standstill(from: number, until: number) {
  const times = [from, ...beats.filter((at) => at >= from && at <= until), until]; let longest = 0;
  for (let n = 1; n < times.length; n++) longest = Math.max(longest, times[n]! - times[n - 1]!);
  return { ticks: times.length - 2, longestStandstillSeconds: longest / 1000 };
}
async function timings(seconds: number) {
  // The logs belong to the identity of the command line that published the module, not to the owner in the game.
  const read = async () => (await run('spacetime', ['logs', target.database, '--server', target.host, '--no-config', '-n', '20000'], { maxBuffer: 1 << 28 })).stdout.split('\n');
  const cpu = cpuSeconds(), from = Date.now(); await sleep(seconds * 1000); const until = Date.now();
  const lines = (await read()).filter((line) => { const at = Date.parse(line.slice(0, 27)); return at >= from && at <= until; }), spent = (cpuSeconds() - cpu) / ((until - from) / 1000), stages = new Map<string, number[]>();
  for (const line of lines) { const hit = /step_world\.(\w+)[^0-9]*([\d.]+)\s*(ns|µs|us|ms|s)\b/u.exec(line); if (hit) { const list = stages.get(hit[1]!) ?? []; list.push(Number(hit[2]) * ({ ns: 1e-6, 'µs': 1e-3, us: 1e-3, ms: 1, s: 1000 } as Record<string, number>)[hit[3]!]!); stages.set(hit[1]!, list); } }
  return { coreShare: Number(spent.toFixed(2)), stages: Object.fromEntries([...stages].map(([name, list]) => { list.sort((a, b) => a - b); return [name, { ticks: list.length, median: Number(list[list.length >> 1]!.toFixed(2)), slowest: Number(list.at(-1)!.toFixed(2)) }]; })) };
}

/** Quiet stretch before and after a publication, to compare the two. */
const quietMs = Number(process.env['TRIAL_QUIET_SECONDS'] ?? 3) * 1000;
let manifestNow: WorldChunkManifest, blobsNow: Map<string, Uint8Array>;
/** Hands in chunks and publishes the land with them, while the owner plays. */
async function publishLand(step: string, blobs: readonly Uint8Array[]) {
  const began = Date.now(); for (let at = 0; at < blobs.length; at += 8) await Promise.all(blobs.slice(at, at + 8).map((bytes) => owner.connection.reducers.stageWorldChunkBlob({ bytes })));
  const stageSeconds = (Date.now() - began) / 1000; await owner.connection.reducers.heartbeat({ active: true }); await sleep(quietMs);
  const publishing = Date.now(), before = await standstill(publishing - quietMs, publishing), expectedRevision = [...owner.connection.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)?.revision ?? 0; let refused: string | null = null;
  try { await owner.connection.reducers.publishLandChunks({ manifestJson: JSON.stringify(manifestNow), contentHash: bootstrapContentRegistry().contentHash, expectedRevision }); } catch (error) { refused = String(error); }
  const publishSeconds = (Date.now() - publishing) / 1000; await sleep(quietMs);
  say({ step, refused, handedIn: blobs.length, stageSeconds, publishSeconds, idleTicks: before.ticks, idleGapSeconds: before.longestStandstillSeconds, ...await standstill(publishing - 200, Date.now()), load: loadavg()[0], hostMb: memoryMb() });
}

for (const step of steps) {
  const [what, a = '', b = '', c = ''] = step.split(/[:x]/u), began = Date.now();
  if (what === 'island') {
    const { documentJson } = JSON.parse(readFileSync(join(folder, 'live-map-row.json'), 'utf8')) as { documentJson: string }, atlasIndex = process.env.ATLAS_INDEX!;
    // Trees somebody moved belong to the rows of the world the map came from; a fresh world has others.
    await publishFixtureMap(owner, JSON.stringify({ ...JSON.parse(documentJson) as object, resourcePlacements: [] }), 0, join(state, `island-${Date.now()}`), { atlasIndex, assetRevision: 'trial' });
    await owner.connection.reducers.setChunkAuthority({ mode: 'on' });
    const made = syntheticLand(folder, 13, 13, { blobFolder }), runtime = assembleChunkLiveIslandRuntime(made.manifest, (hash) => made.blobs.get(hash), { contentHash: 'trial' });
    say({ step, seconds: (Date.now() - began) / 1000, openPlaces: keepOpen(0, 832, 832, runtime.ground.blocked), hostMb: memoryMb() });
  } else if (what === 'land') {
    const made = syntheticLand(folder, Number(a), Number(b), { spaceId: 1, blobFolder }), staged = Date.now(), blobs = [...made.blobs.values()]; let bytes = 0;
    for (let at = 0; at < blobs.length; at += 8) await Promise.all(blobs.slice(at, at + 8).map((blob) => { bytes += blob.length; return owner.connection.reducers.stageWorldChunkBlob({ bytes: blob }); }));
    await owner.connection.reducers.heartbeat({ active: true }); await sleep(3000);
    const publishing = Date.now(); let refused: string | null = null;
    const expectedRevision = [...owner.connection.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)?.revision ?? 0;
    try { await owner.connection.reducers.publishLandChunks({ manifestJson: JSON.stringify(made.manifest), contentHash: bootstrapContentRegistry().contentHash, expectedRevision }); } catch (error) { refused = String(error); }
    const published = Date.now(); await sleep(4000); const stood = await standstill(publishing - 3000, Date.now());
    const runtime = assembleChunkLiveIslandRuntime(made.manifest, (hash) => made.blobs.get(hash), { contentHash: 'trial' });
    say({ step, refused, ...stood, mb: Math.round(bytes / 2 ** 20), stageSeconds: (publishing - staged) / 1000 - 3, publishSeconds: (published - publishing) / 1000, openPlaces: keepOpen(1, made.manifest.width, made.manifest.height, runtime.ground.blocked), hostMb: memoryMb() });
  } else if (what === 'chunks' || what === 'change') {
    if (what === 'chunks') {
      const from = process.env['LAND_FOLDER']!; manifestNow = JSON.parse(readFileSync(join(from, 'manifest.json'), 'utf8')) as WorldChunkManifest; blobsNow = new Map(manifestNow.chunks.map(({ contentHash }) => [contentHash, new Uint8Array(readFileSync(join(from, `${contentHash}.bin`)))]));
      const named = new Set([...blobsNow.values()].flatMap((bytes) => decodeWorldChunk(bytes).records.flatMap(({ kind, value }) => kind === 'terrain.picture' ? (value as unknown as { images: { hash: string }[] }).images.map(({ hash }) => hash) : [])));
      const painted = [...named]; for (let at = 0; at < painted.length; at += 32) await owner.connection.reducers.stageTerrainPictures({ pictures: painted.slice(at, at + 32).map((hash) => new Uint8Array(readFileSync(join(from, 'pictures', `${hash}.png`)))) });
      await publishLand(step, [...blobsNow.values()]); writeFileSync(join(state, 'open-1.json'), JSON.stringify((JSON.parse(readFileSync(join(from, 'land.json'), 'utf8')) as { knockoutPlaces: [number, number][] }).knockoutPlaces));
    } else for (let time = 0; time < Number(b || 1); time++) {
      const fresh: Uint8Array[] = [], chunks = manifestNow.chunks.map((head, index) => {
        if (index % Math.ceil(manifestNow.chunks.length / Number(a)) !== 0) return head;
        const { contentHash: old, ...rest } = decodeWorldChunk(blobsNow.get(head.contentHash)!); void old; const blocked = (rest.arrays['authority.ground.blocked'] as Uint8Array).slice(), at = 66 * (2 + time % 60) + 5 + index % 50; blocked[at] = 1 - blocked[at]!;
        const bytes = encodeWorldChunk({ ...rest, arrays: { ...rest.arrays, 'authority.ground.blocked': blocked } } as unknown as Parameters<typeof encodeWorldChunk>[0]), { contentHash } = decodeWorldChunk(bytes); fresh.push(bytes); blobsNow.set(contentHash, bytes); return { ...head, contentHash, byteLength: bytes.byteLength };
      });
      manifestNow = { ...manifestNow, chunks }; await publishLand(step, fresh);
    }
  } else if (what === 'restart') {
    const old = target.hostPid; owner.connection.disconnect(); process.kill(target.pid, 'SIGUSR1');
    for (;;) { await sleep(100); try { target = readTarget(); if (target.hostPid !== old) break; } catch { /* not up again yet */ } }
    const up = Date.now(); owner = await connectWorld(target, token);
    // The first call of a player waits for the module to be loaded and the ground to be put together. The owner's own rows are asked for afterwards.
    const connected = Date.now(); await owner.connection.reducers.heartbeat({ active: true }); await owner.connection.reducers.setInput({ direction: 'down', sequence: BigInt(Date.now()), clientTick: 1n, sprinting: false }).catch(() => undefined);
    const played = Date.now(); await subscribeChunkInputs(owner); await watchClock();
    say({ step, offAndOnSeconds: (up - began) / 1000, untilConnectedSeconds: (connected - up) / 1000, firstCallSeconds: (played - connected) / 1000, ownerRowsSeconds: (Date.now() - played) / 1000, hostMb: memoryMb() });
  } else if (what === 'cross') {
    const manifest = JSON.parse([...owner.connection.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)!.manifestJson) as { height: number }, line = manifest.height - 36;
    const { token: guest } = await (await fetch(`${target.host}/v1/identity`, { method: 'POST' })).json() as { token: string }, sailor = await connectWorld(target, guest), { reducers, db } = sailor.connection;
    const id = sailor.identity.toHexString(), at = () => { const row = [...db.playerPosition.iter()].find(({ identity }) => identity.toHexString() === id)!, boat = [...db.worldNpc.iter()].find(({ rider }) => rider?.toHexString() === id); return { space: row.spaceId, x: row.x / 256, y: row.y / 256, boat: boat === undefined ? null : { space: boat.spaceId, x: boat.x / 256, y: boat.y / 256 } }; };
    await new Promise<void>((done, fail) => sailor.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(new Error('no rows'))).subscribe(['SELECT * FROM player_position', 'SELECT * FROM world_npc']));
    for (let tries = 0; ; tries++) try { await trial(sailor).trialGo({ spaceId: 1, tileX: Number(a), tileY: line - 6 }); break; } catch (error) { if (tries > 20) throw error; await sleep(250); }
    await trial(sailor).trialBoat({ kind: 'npc:boat' }); await sleep(300);
    const seen = [at()]; let sequence = 1n;
    for (const [direction, there] of [['down', 0], ['up', 1]] as const) for (let turn = 0; turn < 60 && at().space !== there; turn++) {
      sequence += 1n; const before = at(); await reducers.setInput({ direction, sequence, clientTick: sequence * 5n, sprinting: false }); await reducers.heartbeat({ active: true }); await sleep(250);
      if (at().space !== before.space) seen.push(before, at());
    }
    seen.push(at()); say({ step, line, seen }); sailor.connection.disconnect();
  } else if (what === 'fill') {
    const spaceId = Number(a), count = Number(b), size = spaceId === 0 ? 832 : JSON.parse([...owner.connection.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)!.manifestJson).height as number;
    await trial(owner).trialFill({ spaceId, first: Date.now() % 1_000_000_000, count, size }); say({ step, seconds: (Date.now() - began) / 1000, hostMb: memoryMb() });
  } else if (what === 'tick') {
    const spaceId = Number(a), places = open(spaceId), players: WorldConnection[] = [];
    for (let n = 0; n < Number(b); n++) {
      const { token: guest } = await (await fetch(`${target.host}/v1/identity`, { method: 'POST' })).json() as { token: string }, world = await connectWorld(target, guest); players.push(world);
      const [tileX, tileY] = places[Math.floor((n + .5) * places.length / Number(b))]!;
      for (let tries = 0; ; tries++) try { await trial(world).trialGo({ spaceId, tileX, tileY }); break; } catch (error) { if (tries > 20) throw error; await sleep(250); }
      await world.connection.reducers.heartbeat({ active: true });
    }
    let sequence = 1n, walking = true; const ways = ['up', 'right', 'down', 'left'];
    const walk = (async () => { while (walking) { sequence += 1n; await Promise.all(players.map(async ({ connection }, n) => { await connection.reducers.setInput({ direction: ways[(Number(sequence / 8n) + n) % 4]!, sequence, clientTick: sequence, sprinting: false }).catch(() => undefined); if (sequence % 20n === 0n) await connection.reducers.heartbeat({ active: true }).catch(() => undefined); })); await sleep(200); } })();
    await sleep(3000); const found = await timings(Number(c)); walking = false; await walk; for (const { connection } of players) connection.disconnect(); await sleep(1500);
    say({ step, ...found, hostMb: memoryMb() });
  } else throw new Error(`unknown step ${step}`);
}
process.exit(0);
