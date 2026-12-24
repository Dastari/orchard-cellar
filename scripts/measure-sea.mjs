/* global window */
/**
 * What the painted sea costs, against the old water, in the game's own world pass at 1920 x 1080.
 *   nice node scripts/measure-sea.mjs --map=<map.json> --pictures=<directory of paint.ts --sea> --at=<tile x,y of the middle> [--rounds=5] [--frames=60]
 * Two pages take turns, so that a busy computer slows both down alike. Times are for drawing in software; a graphics card is faster.
 */
import console from 'node:console';
import process from 'node:process';
import { chromiumLaunchOptions, resolveDefaultLiveMapPath, resolveGeneratedAssetsDir, resolvePlaywrightModule } from './profile-gpu-capability.mjs';
import { bundleHarness, openHarness } from './profile-gpu-harness.mjs';

const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const width = 1920, height = 1080, at = option('at', '217,385').split(',').map(Number), rounds = Number(option('rounds', '5')), count = Number(option('frames', '60'));
const { chromium } = await import(resolvePlaywrightModule()), code = await bundleHarness(), browser = await chromium.launch(chromiumLaunchOptions('software', { softwareBackend: 'cpu' }));
const rank = (list, part) => { const sorted = [...list].sort((a, b) => a - b); return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] * 100) / 100; };
try {
  const sides = [];
  for (const sea of [false, true]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
    await openHarness(page, code, { width, height, assetsDir: resolveGeneratedAssetsDir(option('assets', undefined)), mapPath: resolveDefaultLiveMapPath(option('map', undefined)), picturesDir: option('pictures', undefined), onError: (message) => { throw new Error(message); } });
    await page.evaluate((args) => window.setupIsland(args), { islandId: 'village', viewportWidth: width, viewportHeight: height, zoom: 2, worldScale: '2x', at, noon: true, mapLamps: true, pictures: true, sea, wind: { x: .7, y: .7, strength: .25 }, flushGround: true });
    await page.evaluate((args) => window.lookAt(args), { x: at[0], y: at[1] });
    await page.evaluate((args) => window.settleArt(args), { moving: false, fog: false, quietFrames: 6 });
    sides.push({ sea, page, ground: [], all: [], bytes: null });
  }
  for (let round = 0; round < rounds; round++) for (const side of round % 2 ? [...sides].reverse() : sides) {
    const { stageSeries, costs, deltaTotals } = await side.page.evaluate((args) => window.runScenario(args), { moving: false, fog: false, warmup: 5, count });
    side.ground.push(...stageSeries.groundAndAnimated); side.all.push(...costs); side.bytes = deltaTotals;
  }
  for (const { sea, ground, all, bytes } of sides) console.log(JSON.stringify({ sea: sea ? 'new' : 'old', groundMs: { p10: rank(ground, .1), median: rank(ground, .5), p90: rank(ground, .9) }, frameMs: { p10: rank(all, .1), median: rank(all, .5), p90: rank(all, .9) },
    megabytes: { ground: bytes.groundBytes / 2 ** 20, wash: Math.round(bytes.washBytes / 2 ** 20 * 100) / 100, crests: Math.round(bytes.crestBytes / 2 ** 20 * 100) / 100 } }));
} finally { await browser.close(); }
