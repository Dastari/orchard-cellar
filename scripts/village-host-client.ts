import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectWorld, subscribeChunkInputs } from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION } from '@orchard/sim';
const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
// Slow hosts may need more wall time to cover the same 360 measured ticks.
const sampleMs = Number(process.env['ORCHARD_HOST_SAMPLE_MS'] ?? 32000);
assert(Number.isSafeInteger(sampleMs) && sampleMs >= 32000 && sampleMs <= 120000);
const world = await connectWorld(
  {
    host: 'http://127.0.0.1:' + port,
    database: 'orchard-chunk-soak-stage-one-' + port,
  },
  JSON.parse(readFileSync('identity-0.json', 'utf8')).token,
);
const { reducers } = world.connection;
await reducers.acknowledgeInventoryProtocol({
  version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
});
await reducers.heartbeat({ active: true });
const pulse = setInterval(() => void reducers.heartbeat({ active: true }), 5000);
try {
  await subscribeChunkInputs(world);
  await sleep(3000);
  console.log('loading', Date.now());
  await publishFixtureMap(
    world,
    readFileSync(process.argv[3]!, 'utf8').trim(),
    0,
    process.cwd() + '/fixture',
  );
  await reducers.setChunkAuthority({ mode: 'on' });
  console.log('loaded', Date.now());
  await sleep(sampleMs);
} finally {
  clearInterval(pulse);
  world.connection.disconnect();
}
