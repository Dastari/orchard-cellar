/* global window */
/**
 * Pictures of a map draft, drawn by the game's own world pass.
 *   nice node scripts/willowharbour-village/render.mjs --map=<map.json> --out=<dir> --views=<views.json> [--only=a,b] [--jobs=2]
 *     [--pictures=<directory of scripts/ground-pictures/paint.ts> [--old-sea]] [--rows=<rows.json of a world: also draw woods, wild trees, fences and crops>]
 * A view is { name, x, y, w, h (tiles), scale (picture pixels per native pixel: 2, or 1 for the same drawing at half size), day?, actors? }; an actor with `deck` stands on the deck there. Large views are
 * drawn in parts and joined, so the camera never has to zoom out.
 */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { chromiumLaunchOptions, resolveDefaultLiveMapPath, resolveGeneratedAssetsDir, resolvePlaywrightModule } from '../profile-gpu-capability.mjs';
import { bundleHarness, openHarness } from '../profile-gpu-harness.mjs';
import { readPng, writePng } from './png.mjs';

const option = (name, fallback) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const out = resolve(option('out', 'output/willowharbour-village'));
const only = option('only', null)?.split(',');
const views = JSON.parse(readFileSync(resolve(option('views', 'scripts/willowharbour-village/views.json')), 'utf8')).filter(({ name }) => !only || only.includes(name));
// Townsfolk stand where their day takes them; every view shows those inside it.
const people = option('people', 'scripts/willowharbour-village/residents.json'), folk = people === 'none' ? [] : JSON.parse(readFileSync(resolve(people), 'utf8'));
// With the rows of a world (scripts/release-map keeps them), the picture also shows the woods, the wild trees and what the game keeps of old places.
const rowsPath = option('rows', null), tables = rowsPath && JSON.parse(readFileSync(resolve(rowsPath), 'utf8')).tables;
const outside = ({ spaceId }) => spaceId === 0; // the map may put a wild tree elsewhere, so none is left out by its place
const rows = tables && { resources: tables.world_resource.filter(outside), soil: tables.world_soil.filter(outside) };
const PART = 40; // tiles; one part is 1280 px at two pixels per pixel
mkdirSync(out, { recursive: true });
const started = Date.now();
const { chromium } = await import(resolvePlaywrightModule());
const code = await bundleHarness();
const errors = [];
if (process.argv.includes('--time')) console.log('bundle', Date.now() - started, 'ms');

function half({ width, height, data }) {
  const w = width / 2, h = height / 2, to = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
    const at = (y * 2 * width + x * 2) * 4 + c;
    to[(y * w + x) * 4 + c] = (data[at] + data[at + 4] + data[at + width * 4] + data[at + width * 4 + 4]) / 4;
  }
  return { width: w, height: h, data: to };
}

async function worker(browser, queue) {
  const page = await browser.newPage({ viewport: { width: PART * 32, height: PART * 32 }, serviceWorkers: 'block' });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); else if (message.text().startsWith('Shadow levels')) console.log(message.text()); });
  await openHarness(page, code, { width: PART * 32, height: PART * 32, assetsDir: resolveGeneratedAssetsDir(option('assets', undefined)),
    mapPath: resolveDefaultLiveMapPath(option('map', undefined)), picturesDir: option('pictures', undefined), onError: (message) => errors.push(message) });
  let ready = null, last = Date.now();
  const lap = (what) => { if (process.argv.includes('--time')) console.log(what, Date.now() - last, 'ms'); last = Date.now(); };
  for (let job = queue.shift(); job; job = queue.shift()) {
    const { view, x, y, w, h, camX, camY } = job, scale = 2, day = view.day ?? 45.25, key = `${scale}:${day}`;
    if (ready !== key) {
      await page.evaluate((args) => window.setupIsland(args), { islandId: 'village', viewportWidth: PART * 16 * scale, viewportHeight: PART * 16 * scale,
        zoom: scale, worldScale: scale === 2 ? '2x' : '1x', at: [camX + PART / 2, camY + PART / 2], noon: true, day, mapLamps: true, artBudget: view.old ? 1 : undefined, pictures: option('pictures', null) !== null, sea: !process.argv.includes('--old-sea'), wind: view.wind, kept: rows !== null, rows });
      ready = key; lap('setup');
    }
    await page.evaluate((args) => window.lookAt(args), { x: camX + PART / 2, y: camY + PART / 2, 
      actors: view.old ? [] : [...folk, ...(view.actors ?? [])].filter((a) => a.x > camX - 3 && a.x < camX + PART + 3 && a.y > camY - 3 && a.y < camY + PART + 4), });
    // The new water loads last and does not count as "on its way": while a picture still shows much of the old flat sea, wait and take it again.
    let part, px;
    for (let turn = 0; turn < 8; turn++) {
      await page.evaluate((args) => window.settleArt(args), { moving: false, fog: false, quietFrames: turn ? 12 : 4 }); lap('settle');
      const png = await page.evaluate((args) => window.captureScenarioPng(args), { i: 24, moving: false, fog: false }); lap('capture');
      part = readPng(Buffer.from(png.split(',')[1], 'base64')); px = 16 * scale;
      let flat = 0; for (let o = 0; o < part.data.length; o += 64) if (part.data[o] < 8 && part.data[o + 1] > 118 && part.data[o + 1] < 138 && part.data[o + 2] > 190) flat++;
      if (view.night || view.old || flat * 64 < part.data.length * .004) break;
      if (turn === 7) console.log('old sea left in', view.name, x, y);
    }
    for (let row = 0; row < h * px; row++) {
      const from = ((row + (y - camY) * px) * part.width + (x - camX) * px) * 4, to = (((y - view.y) * px + row) * view.w * px + (x - view.x) * px) * 4;
      view.image.data.set(part.data.subarray(from, from + w * px * 4), to);
    }
    if (--view.left === 0) { writePng(resolve(out, `${view.name}.png`), view.scale === 1 ? half(view.image) : view.image); view.image = null; console.log('wrote', resolve(out, `${view.name}.png`)); }
    if (errors.length > 0) throw new Error(errors.slice(0, 5).join('\n'));
  }
  await page.close();
}

const queue = [];
for (const view of views) {
  const px = 32; view.left = 0;
  view.image = { width: view.w * px, height: view.h * px, data: new Uint8ClampedArray(view.w * px * view.h * px * 4) };
  // Large views are taken in overlapping parts: a tree at the rim of one part is whole in the next.
  const cuts = (from, size) => { if (size <= PART) return [[from, from, size]]; const list = [], inner = PART - 8, n = Math.ceil((size - 8) / inner); for (let i = 0; i < n; i++) { const cam = Math.min(from + i * inner, from + size - PART), start = i ? list.at(-1)[1] + list.at(-1)[2] : from; list.push([cam, start, i === n - 1 ? from + size - start : cam + PART - 4 - start]); } return list; };
  for (const [camY, y, h] of cuts(view.y, view.h)) for (const [camX, x, w] of cuts(view.x, view.w)) { queue.push({ view, camX, camY, x, y, w, h }); view.left++;
  }
}
const browser = await chromium.launch(chromiumLaunchOptions('software', { softwareBackend: 'cpu' }));
try { await Promise.all(Array.from({ length: Number(option('jobs', '2')) }, () => worker(browser, queue))); } finally { await browser.close(); }
