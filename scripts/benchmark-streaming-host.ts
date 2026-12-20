import { tables } from '@orchard/world-bindings';
import { buildTopsideDynamicQueries, buildTopsideStaticQueries, topsideDynamicWindowBounds, topsideStaticWindowBounds } from '../packages/client/src/net/topside-fog-subscriptions.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectWorld, subscribeChunkInputs } from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, SURVIVAL_CHUNK_TILES, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { worldChunkHash } from '@orchard/sim/world-chunk';
import { ChunkRuntimeController } from '../packages/client/src/chunk-runtime-controller.js';

// Run only via benchmark-streaming-host.sh in the temporary host directory.
assert(process.cwd().startsWith('/tmp/orchard-streaming-host.'));
const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const target = { host: 'http://127.0.0.1:' + port, database: 'orchard-chunk-soak-stage-one-' + port };
const token = JSON.parse(readFileSync('identity-0.json', 'utf8')).token;
// Count binary message payloads before SDK decompression, excluding HTTP and WS framing.
function counters() {
  return { rx: 0, tx: 0, received: 0, sent: 0, inserts: 0, deletes: 0, publications: 0, scans: 0, misses: 0, hits: 0 };
}
let counts = counters();
globalThis.WebSocket = class extends WebSocket {
  constructor(...args: ConstructorParameters<typeof WebSocket>) {
    super(...args);
    this.addEventListener('message', event => {
      assert(event.data instanceof ArrayBuffer);
      counts.rx += event.data.byteLength;
      counts.received++;
    });
  }
  override send(data: Parameters<WebSocket['send']>[0]) {
    assert(ArrayBuffer.isView(data) || data instanceof ArrayBuffer);
    counts.tx += data.byteLength;
    counts.sent++;
    super.send(data);
  }
};

const world = await connectWorld(target, token);
const atlas = new Uint8Array();
let contentHash: string;
try {
  await world.connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
  // Run the actual SDK query builder against the disposable world. Unit tests of
  // query text alone cannot catch unsupported view predicates or SQL plans.
  if (process.argv[3] === '--fog-only') {
    const dynamic = buildTopsideDynamicQueries(topsideDynamicWindowBounds(109, 445));
    const stationary = buildTopsideStaticQueries(topsideStaticWindowBounds(109, 445));
    // Same world, position and two row types. Measure initial delivery separately
    // from handshake, background traffic during play and unsubscribe messages.
    const cx = Math.floor(109 / SURVIVAL_CHUNK_TILES);
    const cy = Math.floor(445 / SURVIVAL_CHUNK_TILES);
    // Original 1920x1080 1x viewport covered 11 x 9 chunks.
    const previous = [
      tables.worldNpc.where(r => r.spaceId.eq(TOPSIDE_SPACE_ID))
        .where(r => r.chunkX.gte(cx - 5)).where(r => r.chunkX.lte(cx + 5))
        .where(r => r.chunkY.gte(cy - 4)).where(r => r.chunkY.lte(cy + 4)),
      tables.worldResource.where(r => r.spaceId.eq(TOPSIDE_SPACE_ID))
        .where(r => r.chunkX.gte(cx - 5)).where(r => r.chunkX.lte(cx + 5))
        .where(r => r.chunkY.gte(cy - 4)).where(r => r.chunkY.lte(cy + 4)),
    ];
    for (const [label, queries] of Object.entries({
      previous, fog: [dynamic.core[2]!, stationary.core[0]!],
    })) {
      const before = counts.rx;
      await new Promise<void>((resolve, reject) => {
        const handle = world.connection.subscriptionBuilder()
          .onApplied(() => {
            const npcs = [...world.connection.db.worldNpc.iter()].length;
            const resources = [...world.connection.db.worldResource.iter()].length;
            console.log('Initial regional payload', label, { bytes: counts.rx - before, npcs, resources });
            handle.unsubscribeThen(() => resolve());
          })
          .onError(ctx => reject(new Error(label + ' ' + String(ctx.event))))
          .subscribe(queries);
      });
    }
    for (const [group, queries] of Object.entries({
      actors: dynamic.core, fishing: dynamic.auxiliary,
      structures: stationary.core, portals: stationary.auxiliary, workshop: [tables.ownEnterprise],
    })) {
      await new Promise<void>((resolve, reject) => {
        world.connection.subscriptionBuilder()
          .onApplied(() => resolve())
          .onError(ctx => reject(new Error(group + ' ' + String(ctx.event))))
          .subscribe(queries);
      });
      console.log('Subscription accepted', group, queries.length);
    }
    assert.equal([...world.connection.db.ownEnterprise.iter()].length, 0);
    world.connection.disconnect();
    process.exit(0);
  }
  await subscribeChunkInputs(world);
  await publishFixtureMap(world, readFileSync(process.argv[3]!, 'utf8').trim(), 0, process.cwd() + '/fixture',
    { assetRevision: worldChunkHash(atlas) });
  await world.connection.reducers.setChunkAuthority({ mode: 'on' });
  contentHash = world.connection.db.worldChunkShadow.spaceId.find(0n)!.contentHash;
} finally {
  world.connection.disconnect();
}

const cache = new Map<string, Uint8Array>();
async function replay(reconnect: boolean) {
  counts = counters();
  const { connection } = await connectWorld(target, token);
  const heads = connection.db.worldChunkHead;
  heads.onInsert(() => counts.inserts++);
  heads.onDelete(() => counts.deletes++);
  connection.db.worldChunkShadow.onInsert(() => counts.publications++);
  // Keep verification reads outside the controller scan count.
  const rows = heads.iter.bind(heads);
  heads.iter = () => { counts.scans++; return rows(); };
  const controller = new ChunkRuntimeController({
    buildMode: 'on', authority: () => 'on',
    cache: {
      async get(hash) { if (cache.has(hash)) counts.hits++; return cache.get(hash); },
      async put(hash, bytes) { cache.set(hash, bytes); },
      async delete(hash) { cache.delete(hash); },
    },
    async fetchBlob(path) {
      if (path.includes('atlas.packs')) return atlas;
      counts.misses++;
      throw new Error('chunk_fetch_404'); // Force the real database blob procedure.
    },
  });
  async function phase(name: string, centers: number[]) {
    // Payloads include SDK connection setup for cold/reconnect. Timings start
    // after connection and end when both SDK rows and terrain match the window.
    const times = [];
    for (const x of centers) {
      const start = performance.now();
      controller.update(connection, 0n, [(x - 1) * 64, 320, (x + 2) * 64 - 1, 511], { contentHash });
      for (;;) {
        const store = controller.store;
        const region = [...rows()];
        if (store?.pinnedReady && region.length === 25 && region.every(h =>
          Math.abs(h.cx - x) <= 2 && Math.abs(h.cy - 6) <= 2 &&
          store.peekChunk(h.cx, h.cy)?.contentHash === h.contentHash)) {
          assert.equal(controller.authorityGate(), null);
          assert.equal(store.residentCount, 25);
          assert(store.residentBytes <= store.maxBytes);
          break;
        }
        assert(performance.now() - start < 15000, JSON.stringify(controller.status));
        await sleep(1);
      }
      times.push(performance.now() - start);
    }
    console.log(JSON.stringify({ name, ...counts, ms: times.map(t => +t.toFixed(2)) }));
    assert(counts.rx && counts.tx);
    if (centers.length > 1) assert.equal(counts.scans, 0);
    assert.equal(counts.publications, Number(name === 'cold' || name === 'reconnect'));
    assert.equal(counts.misses, name === 'cold' ? 25 : name === 'outbound' ? 40 : 0);
    assert.equal(counts.hits, name === 'return' ? 40 : reconnect ? 25 : 0);
    counts = counters();
  }
  try {
    await phase(reconnect ? 'reconnect' : 'cold', [2]);
    if (!reconnect) {
      await phase('outbound', [3,4,5,6,7,8,9,10]);
      await phase('return', [9,8,7,6,5,4,3,2]);
    }
  } finally {
    controller.dispose();
    connection.disconnect();
  }
}
await replay(false);
await replay(true);
