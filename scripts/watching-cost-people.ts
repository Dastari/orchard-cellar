import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION } from '@orchard/sim';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { connectWorld, subscribeChunkInputs, type WorldConnection } from './chunk-authority-live-rows.js';

/** People who sneak through the town at night, for `watching-cost-run.sh`. Prints when each number of them was there. */
const port = Number(process.argv[2]), database = process.argv[3]!, groups = process.argv.slice(4).map(Number);
assert(Number.isInteger(port) && port > 3000 && port <= 65535 && groups.length > 0 && groups.every(count => Number.isInteger(count) && count > 0));
const target = { host: `http://127.0.0.1:${port}`, database }, people: WorldConnection[] = [], tokens: string[] = [], pulses: NodeJS.Timeout[] = [];
const SETTLE_MS = 3_000, WATCH_MS = 12_000;
/** The town green, its lanes and the wood and shore beside it. */
const PLACES = [[400, 382], [408, 382], [416, 382], [424, 382], [400, 392], [408, 392], [416, 392], [424, 392], [392, 400], [400, 400], [408, 400], [416, 400], [424, 400], [432, 400], [400, 410], [410, 410]] as const;
const WAYS = ['right', 'down', 'left', 'up'] as const;

/** The lever exists only in the copy of the module, so the bindings do not know it. */
async function lever(i: number, tileX: number, tileY: number): Promise<void> {
  const answer = await fetch(`${target.host}/v1/database/${database}/call/watching_trial`, {
    method: 'POST', headers: { authorization: `Bearer ${tokens[i]!}`, 'content-type': 'application/json' }, body: JSON.stringify([tileX, tileY]),
  });
  assert(answer.ok, `watching_cost_lever_${answer.status}: ${await answer.text()}`);
}
async function join(i: number): Promise<void> {
  const { token } = JSON.parse(readFileSync(`identity-${i}.json`, 'utf8')) as { token: string };
  tokens[i] = token;
  const world = people[i] = await connectWorld(target, token, 60_000), { reducers } = world.connection;
  await reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
  await reducers.heartbeat({ active: true });
  pulses.push(setInterval(() => { void reducers.heartbeat({ active: true }).catch(() => undefined); }, 5_000));
}
let sequence = 1n;
async function walk(i: number, turn: number): Promise<void> {
  await people[i]!.connection.reducers.setMovement({ direction: WAYS[(turn + i) % 4]!, sprinting: false, low: true, sequence: sequence++, clientTick: 0n });
}

try {
  await join(0);
  await subscribeChunkInputs(people[0]!);
  await publishFixtureMap(people[0]!, readFileSync('island.json', 'utf8').trim(), 0, `${process.cwd()}/fixture`);
  await people[0]!.connection.reducers.setChunkAuthority({ mode: 'on' });
  await lever(0, 0, 0);
  for (const count of [...groups].sort((a, b) => a - b)) {
    while (people.length < count) await join(people.length);
    for (let i = 0; i < count; i += 1) { const [x, y] = PLACES[i % PLACES.length]!; await lever(i, x + Math.floor(i / PLACES.length), y); }
    await Promise.all(people.map((_, i) => walk(i, 0)));
    await sleep(SETTLE_MS);
    const from = Date.now();
    for (let turn = 1; Date.now() - from < WATCH_MS; turn += 1) { await Promise.all(people.map((_, i) => walk(i, turn))); await sleep(1_000); }
    console.log(count, from, Date.now());
  }
} finally {
  for (const pulse of pulses) clearInterval(pulse);
  for (const world of people) world.connection.disconnect();
}
