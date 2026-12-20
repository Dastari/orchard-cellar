// Opt-in from repo root: node --import tsx scripts/benchmark-streaming-browser.ts /path/to/live-map.json /path/to/playwright-core [/path/to/chrome]
// Offline Chrome loader regression. Includes intercepted fetch + verification + IndexedDB,
// excludes SDK subscriptions, render work, materialization and actual network latency.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { activeSurvivalLandmarks, bootstrapContentRegistry, liveMapHeadSource, parseMapDocumentV3, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { chunkBlobPath } from '@orchard/sim/chunk-runtime';
import { materializeWorldChunksFromRows } from './materialize-world-chunks.js';

declare const streaming: typeof import('./benchmark-streaming-browser-page.js');

const [archive, playwright, executablePath = '/usr/bin/google-chrome'] = process.argv.slice(2);
assert(archive && playwright, 'Pass a local live-map.json archive and installed playwright-core directory');
const { chromium } = createRequire(import.meta.url)(resolve(playwright));
const document = parseMapDocumentV3(readFileSync(archive, 'utf8'), activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID));
const { contentHash, documentJson } = liveMapHeadSource(document, document.revision);
const { result: { manifest, blobs } } = materializeWorldChunksFromRows({
  row: { mapId: 'live-island', revision: document.revision, contentHash, documentJson }, contentRows: null,
});
const origin = 'http://127.0.0.1';
const responses = new Map(manifest.chunks.map((head, i) =>
  [origin + chunkBlobPath(manifest.spaceId, head.contentHash), Buffer.from(blobs[i]!)]));
const bundle = await build({ entryPoints: ['scripts/benchmark-streaming-browser-page.ts'], bundle: true,
  platform: 'browser', format: 'iife', globalName: 'streaming', write: false });
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  // Everything, including the page itself, is served in process. No listening socket.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- external playwright-core like the S4g runner
  await page.route('**/*', (route: any) => {
    const url = route.request().url();
    if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Chunk replay</title>' });
    const body = responses.get(url);
    return body ? route.fulfill({ body, contentType: 'application/octet-stream' }) : route.abort();
  });
  console.log(JSON.stringify({ browser: browser.version(), contentHash, chunks: responses.size }));
  await page.goto(origin);
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    const report = await page.evaluate((input: { manifest: typeof manifest; reload: boolean }) =>
      streaming.run(input.manifest, input.reload), { manifest, reload });
    console.log(JSON.stringify(report));
  }
} finally { await browser.close(); }
