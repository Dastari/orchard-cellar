/**
 * Measures a land in the private world of world.sh, never anywhere else.
 *   npx tsx <state>/work/scripts/large-lands/trial.ts <state directory> <publication folder> <blob folder> <step...>
 * Steps: island (publishes the map of <publication folder>/live-map-row.json for space 0) · land:<columns>x<rows> (a land of copies of its chunks) ·
 *        fill:<space>:<animals> · tick:<space>:<players>:<seconds> (players walk about; median and slowest of the timed ticks, and memory of the host)
 */
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { bootstrapContentRegistry } from '../../packages/sim/src/index.js';
import { assertSoakTarget, connectWorld, subscribeChunkInputs, type WorldConnection } from '../chunk-authority-live-rows.js';
import { publishFixtureMap } from '../chunk-fixture-publication.js';
import { assembleChunkLiveIslandRuntime } from '../../packages/world/src/content/chunk-authority-runtime.js';
import { syntheticLand } from './synthetic-land.js';

const run = promisify(execFile), [stateArg, folderArg, blobArg, ...steps] = process.argv.slice(2), state = resolve(stateArg!), folder = resolve(folderArg!), blobFolder = resolve(blobArg!);
const target = JSON.parse(readFileSync(join(state, 'target.json'), 'utf8')) as { host: string; database: string; hostPid: number };
assertSoakTarget(target);
const token = readFileSync(join(state, 'owner-token'), 'utf8').trim(), sleep = (ms: number) => new Promise((done) => setTimeout(done, ms)), say = (value: object) => console.log(JSON.stringify(value));
const owner = await connectWorld(target, token); await subscribeChunkInputs(owner);
const memoryMb = () => Math.round(Number(/VmRSS:\s+(\d+)/u.exec(readFileSync(`/proc/${target.hostPid}/status`, 'utf8'))![1]) / 1024);
const cpuSeconds = () => { const field = readFileSync(`/proc/${target.hostPid}/stat`, 'utf8').split(') ')[1]!.split(' '); return (Number(field[11]) + Number(field[12])) / 100; };
type Reducers = { trialGo(at: { spaceId: number; tileX: number; tileY: number }): Promise<void>; trialFill(of: { spaceId: number; first: number; count: number; size: number }): Promise<void> };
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
async function timings(seconds: number) {
  // The logs belong to the identity of the command line that published the module, not to the owner in the game.
  const read = async () => (await run('spacetime', ['logs', target.database, '--server', target.host, '--no-config', '-n', '20000'], { maxBuffer: 1 << 28 })).stdout.split('\n');
  const cpu = cpuSeconds(), from = Date.now(); await sleep(seconds * 1000); const until = Date.now();
  const lines = (await read()).filter((line) => { const at = Date.parse(line.slice(0, 27)); return at >= from && at <= until; }), spent = (cpuSeconds() - cpu) / ((until - from) / 1000), stages = new Map<string, number[]>();
  for (const line of lines) { const hit = /step_world\.(\w+)[^0-9]*([\d.]+)\s*(ns|µs|us|ms|s)\b/u.exec(line); if (hit) { const list = stages.get(hit[1]!) ?? []; list.push(Number(hit[2]) * ({ ns: 1e-6, 'µs': 1e-3, us: 1e-3, ms: 1, s: 1000 } as Record<string, number>)[hit[3]!]!); stages.set(hit[1]!, list); } }
  return { coreShare: Number(spent.toFixed(2)), stages: Object.fromEntries([...stages].map(([name, list]) => { list.sort((a, b) => a - b); return [name, { ticks: list.length, median: Number(list[list.length >> 1]!.toFixed(2)), slowest: Number(list.at(-1)!.toFixed(2)) }]; })) };
}

for (const step of steps) {
  const [what, a = '', b = '', c = ''] = step.split(/[:x]/u), began = Date.now();
  if (what === 'island') {
    const { documentJson } = JSON.parse(readFileSync(join(folder, 'live-map-row.json'), 'utf8')) as { documentJson: string }, atlasIndex = process.env.ATLAS_INDEX!;
    await publishFixtureMap(owner, documentJson, 0, join(state, `island-${Date.now()}`), { atlasIndex, assetRevision: 'trial' });
    await owner.connection.reducers.setChunkAuthority({ mode: 'on' });
    const made = syntheticLand(folder, 13, 13, { blobFolder }), runtime = assembleChunkLiveIslandRuntime(made.manifest, (hash) => made.blobs.get(hash), { contentHash: 'trial' });
    say({ step, seconds: (Date.now() - began) / 1000, openPlaces: keepOpen(0, 832, 832, runtime.ground.blocked), hostMb: memoryMb() });
  } else if (what === 'land') {
    const made = syntheticLand(folder, Number(a), Number(b), { spaceId: 1, blobFolder }), staged = Date.now(), blobs = [...made.blobs.values()]; let bytes = 0;
    for (let at = 0; at < blobs.length; at += 8) await Promise.all(blobs.slice(at, at + 8).map((blob) => { bytes += blob.length; return owner.connection.reducers.stageWorldChunkBlob({ bytes: blob }); }));
    const publishing = Date.now(); let refused: string | null = null;
    const expectedRevision = [...owner.connection.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)?.revision ?? 0;
    try { await owner.connection.reducers.publishLandChunks({ manifestJson: JSON.stringify(made.manifest), contentHash: bootstrapContentRegistry().contentHash, expectedRevision }); } catch (error) { refused = String(error); }
    const runtime = assembleChunkLiveIslandRuntime(made.manifest, (hash) => made.blobs.get(hash), { contentHash: 'trial' });
    say({ step, refused, mb: Math.round(bytes / 2 ** 20), stageSeconds: (publishing - staged) / 1000, publishSeconds: (Date.now() - publishing) / 1000, openPlaces: keepOpen(1, made.manifest.width, made.manifest.height, runtime.ground.blocked), hostMb: memoryMb() });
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
