// Run with node --import tsx scripts/benchmark-client-streaming.ts on both revisions.
// Offline controller replay. Query counts are SDK requests, not measured wire bytes.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setImmediate as settle } from 'node:timers/promises';
import { runtimeChunkFixture } from '@orchard/sim/chunk-runtime-fixture';
import type { DbConnection } from '@orchard/world-bindings';
import { ChunkRuntimeController } from '../packages/client/src/chunk-runtime-controller.js';

const { manifest, blobs } = runtimeChunkFixture(
  Array.from({ length: 169 }, (_, i) => [i % 13, Math.floor(i / 13)] as const), { authority: true });
const origin = new Map(manifest.chunks.map((head, i) => [head.contentHash, blobs[i]!]));
const row = { manifestJson: JSON.stringify(manifest), revision: 1, contentHash: 'fixture' };
const heads = manifest.chunks.map(head => ({ ...head, spaceId: 0n, revision: 1 }));
const events = { onInsert() {}, onUpdate() {}, onDelete() {} };

async function replay() {
  const disk = new Map<string, Uint8Array>();
  let manifests = 0, regions = 0, scans = 0, hits = 0, fetches = 0, writes = 0;
  let x = 2;
  function connect() {
    const connection = {
      db: {
        worldChunkShadow: { ...events, spaceId: { find: () => row } },
        worldChunkHead: { ...events, iter() {
          scans++;
          return heads.filter(h => Math.abs(h.cx - x) <= 2 && Math.abs(h.cy - 6) <= 2);
        } },
      },
      subscriptionBuilder() {
        let applied: () => void;
        return {
          onApplied(fn: () => void) { applied = fn; return this; },
          onError() { return this; },
          subscribe(queries: string[]) {
            for (const sql of queries) {
              if (sql.includes('world_chunk_shadow')) manifests++;
              if (sql.includes('world_chunk_head')) regions++;
            }
            queueMicrotask(applied);
            return { unsubscribe() {} };
          },
        };
      },
    } as unknown as DbConnection;
    const controller = new ChunkRuntimeController({
      buildMode: 'on', authority: () => 'on',
      cache: {
        async get(hash) { if (disk.has(hash)) hits++; return disk.get(hash); },
        async put(hash, bytes) { writes++; disk.set(hash, bytes); },
        async delete(hash) { disk.delete(hash); },
      },
      async fetchBlob(path) {
        if (path.includes('atlas.packs')) return new Uint8Array();
        fetches++;
        return origin.get(path.split('/').pop()!.slice(0, -4))!;
      },
    });
    return { controller, async move(center: number) {
      x = center;
      const start = performance.now();
      controller.update(connection, 0n, [(x - 1) * 64, 320, (x + 2) * 64 - 1, 511], row);
      await settle();
      const elapsed = performance.now() - start;
      const store = controller.store!;
      assert.equal(controller.authorityGate(), null);
      assert.equal(store.residentCount, 25);
      assert.ok(store.pinnedReady && store.residentBytes <= store.maxBytes);
      for (let cy = 4; cy <= 8; cy++) for (let cx = x - 2; cx <= x + 2; cx++) {
        assert.equal(store.peekChunk(cx, cy)?.contentHash, manifest.chunks[cy * 13 + cx]!.contentHash);
      }
      return elapsed;
    } };
  }
  const first = connect();
  const cold = await first.move(2);
  const before = scans;
  let stationary = 0;
  for (let i = 0; i < 500; i++) stationary += await first.move(2);
  const stationaryScans = scans - before;
  const crossings: number[] = [];
  for (const center of [3,4,5,6,7,8,9,10,9,8,7,6,5,4,3,2]) crossings.push(await first.move(center));
  assert.equal(fetches, 65); // 25 cold, then eight new five-chunk strips
  assert.equal(hits, 40); // entire return trip is warm
  first.controller.dispose();
  const second = connect();
  const reconnect = await second.move(2);
  assert.equal(hits, 65);
  assert.equal(fetches, 65);
  assert.equal(writes, 65);
  assert.equal(regions, 18);
  second.controller.dispose();
  return { cold, stationary, stationaryScans, crossings, reconnect, manifests, regions, hits, fetches, writes };
}

await replay();
const runs = [];
for (let i = 0; i < 5; i++) runs.push(await replay());
const percentile = (values: number[], p = 0.5) => Number(values.sort((a,b) => a-b)[Math.ceil(values.length*p)-1]!.toFixed(3));
const { stationaryScans, manifests, regions, hits, fetches, writes } = runs[0]!;
console.log({ stationaryScans, manifests, regions, hits, fetches, writes,
  coldMedianMs: percentile(runs.map(r => r.cold)),
  stationary500MedianMs: percentile(runs.map(r => r.stationary)),
  crossingP95Ms: percentile(runs.flatMap(r => r.crossings), 0.95),
  outboundMedianMs: percentile(runs.flatMap(r => r.crossings.slice(0, 8))),
  returnMedianMs: percentile(runs.flatMap(r => r.crossings.slice(8))),
  reconnectMedianMs: percentile(runs.map(r => r.reconnect)) });
