/* global window, document, Image */
/**
 * Redrawn world art (2x the pixels): side by side pictures and measurements of the world pass at 1x and 2x.
 *
 *   nice -n 10 node scripts/world-detail-art.mjs --pictures            # output/world-detail-art/*.png
 *   nice -n 10 node scripts/world-detail-art.mjs --measure             # output/world-detail-art/measurements-<backend>.json
 *   ... --separate writes each case to its own picture, to compare two versions byte for byte.
 *   ... --backend=canvas|webgl  --scenes=farm,village,cave,house,dungeon  --lighting=dynamic|basic  --frames=30  --rounds=3
 *
 * Runs in Chrome without a graphics card (Canvas on the CPU, WebGL through SwiftShader) unless --hardware is given.
 * Uses the archived map and the bundled content; it never connects to a world.
 */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { chromiumLaunchOptions, resolveDefaultLiveMapPath, resolveGeneratedAssetsDir, resolvePlaywrightModule, round2, summarizeSeries } from './profile-gpu-capability.mjs';
import { bundleHarness, openHarness } from './profile-gpu-harness.mjs';

const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = (name) => process.argv.includes(`--${name}`);
const out = resolve(option('out', 'output/world-detail-art'));
const pictures = flag('pictures');
const backends = option('backend', pictures ? 'canvas' : 'canvas,webgl').split(',');
const scenes = option('scenes', pictures ? 'farm,village,cave,house' : 'farm,cave').split(',');
const lighting = option('lighting', 'dynamic'), frames = Number(option('frames', '30')), rounds = Number(option('rounds', '3'));
const [width, height] = option('viewport', pictures ? '960x720' : '1280x720').split('x').map(Number);
const at = option('at', null)?.split(',').map(Number) ?? null;
const mode = flag('hardware') ? 'hardware' : 'software';
mkdirSync(out, { recursive: true });

const { chromium } = await import(resolvePlaywrightModule());
const code = await bundleHarness();
const { pages } = JSON.parse(readFileSync(resolve(resolveGeneratedAssetsDir(), 'atlas.detail.json'), 'utf8'));
const detailNames = new Set(Object.values(pages).flatMap((page) => page[2]).map(([, , file]) => file));
/** The third case separates the price of a 2x pass from the price of the redrawn art in it. */
const CASES = pictures && !flag('separate') ? { '1x': {}, '2x': {} } : { '1x': {}, '2x, old art': { artBudget: 1 }, '2x': {} };
const median = (values) => round2([...values].sort((left, right) => left - right)[Math.floor(values.length / 2)]);
const results = [];

async function openScene(browser, backend, scene, name) {
  // A page of its own, so memory and downloads of one case never count for the next.
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  const errors = [], files = new Set();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', (response) => { const file = response.url().split('/').at(-1); if (detailNames.has(file)) files.add(file); });
  await openHarness(page, code, { width, height, assetsDir: resolveGeneratedAssetsDir(), mapPath: resolveDefaultLiveMapPath(option('map', undefined)),
    onError: (message) => errors.push(message) });
  const setup = await page.evaluate((args) => window.setupIsland(args), { islandId: scene, viewportWidth: width, viewportHeight: height,
    zoom: 2, worldScale: name.slice(0, 2), backend, lighting, at, noon: pictures && !flag('dusk'), ...CASES[name] });
  const art = await page.evaluate((args) => window.settleArt(args), { moving: !pictures, fog: false });
  const check = () => { if (errors.length > 0) throw new Error(`${scene} ${name}: ${errors.slice(0, 5).join('\n')}`); };
  check();
  return { name, page, setup, art, files, check, runs: [] };
}

async function picture(browser, backend, scene) {
  const images = [];
  for (const name of Object.keys(CASES)) {
    const { page, art, files } = await openScene(browser, backend, scene, name);
    images.push(await page.evaluate((args) => window.captureScenarioPng(args), { i: 24, moving: false, fog: false }));
    console.log(scene, backend, name, JSON.stringify(art), `${files.size} detail files`);
    if (flag('separate')) writeFileSync(resolve(out, `${scene}-${backend}-${name.replaceAll(/\W+/g, '-')}.png`), Buffer.from(images.at(-1).split(',')[1], 'base64'));
    if (images.length === 2 && !flag('separate')) {
      const joined = await page.evaluate(async ({ sources, w, h }) => {
        const canvas = document.createElement('canvas');
        canvas.width = w * 2 + 8; canvas.height = h + 28;
        const context = canvas.getContext('2d');
        context.fillStyle = '#111'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#fff'; context.font = '16px sans-serif';
        context.fillText('1x, as it is now', 8, 20); context.fillText('2x, redrawn art', w + 16, 20);
        for (const [i, source] of sources.entries()) {
          const image = new Image(); image.src = source; await image.decode(); context.drawImage(image, i * (w + 8), 28);
        }
        return canvas.toDataURL();
      }, { sources: images, w: width, h: height });
      const file = resolve(out, `${scene}-${backend}${lighting === 'dynamic' ? '' : `-${lighting}`}.png`);
      writeFileSync(file, Buffer.from(joined.split(',')[1], 'base64')); console.log('wrote', file);
    }
    await page.close();
  }
}

/** Short blocks in turn, so a busy moment of a shared computer does not land on one case only. */
async function timing(browser, backend, scene) {
  const cases = [];
  for (const name of Object.keys(CASES)) cases.push(await openScene(browser, backend, scene, name));
  for (let round = 0; round < rounds; round++) for (const { page, runs } of cases) {
    await page.bringToFront();
    const raw = await page.evaluate((args) => window.runScenario(args), { moving: true, fog: false, warmup: 5, count: frames });
    runs.push({ cost: summarizeSeries(raw.costs), interval: summarizeSeries(raw.intervals), lighting: raw.deltaTotals.retainedLightingBytes, ground: raw.deltaTotals.groundBytes });
  }
  for (const { name, page, setup, files, runs, check } of cases) {
    const art = await page.evaluate(() => window.worldArtDiagnostics()), MiB = (bytes) => round2(bytes / 1048576);
    check();
    const row = { scene, backend, case: name, pass: `${setup.activeLayoutWidth}x${setup.activeLayoutHeight}`,
      costMs: { p50: median(runs.map(({ cost }) => cost.p50)), p95: median(runs.map(({ cost }) => cost.p95)) },
      intervalMs: { p50: median(runs.map(({ interval }) => interval.p50)), p95: median(runs.map(({ interval }) => interval.p95)) },
      detailMiB: MiB(art.bytes), detailFiles: files.size, drops: art.drops, gpuTextureMiB: MiB(art.gpuTextureBytes), groundMiB: MiB(runs.at(-1).ground), lightingMiB: MiB(runs.at(-1).lighting) };
    results.push(row); console.log(JSON.stringify(row));
    await page.close();
  }
}

for (const backend of backends) {
  const browser = await chromium.launch(chromiumLaunchOptions(mode, { softwareBackend: backend === 'webgl' ? 'swiftshader' : 'cpu' }));
  try { for (const scene of scenes) await (pictures ? picture : timing)(browser, backend, scene); } finally { await browser.close(); }
}
if (!pictures) {
  writeFileSync(resolve(out, `measurements-${backends.join('-')}.json`), `${JSON.stringify({ date: new Date().toISOString(), rendering: mode, viewport: `${width}x${height}`, zoom: 2, frames, rounds, results }, null, 2)}\n`);
}
