/* global window, Blob */
/**
 * Run from a clean baseline or candidate checkout with shared node_modules.
 * export GENERATED_ASSETS=/path/to/packages/assets/generated PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs
 * node scripts/profile-orchard.mjs 72534bdc 50095deb /tmp/orchard-profile
 * Use an empty output path that does not exist yet. FRAMES defaults to 120 per case.
 * Set ROUNDS=4 to alternate timed blocks between two isolated Chrome sessions.
 * Each block replays the same FRAMES from frame zero. Only one runs at a time.
 * Each bundle overlays modified package modules only. Both revisions must use
 * the same entry points, dependencies, fixture scripts and atlas.
 * GAMEPLAY=1 uses the client painter and its default south receiver for map objects.
 * ANIMATED=1 advances the daytime sky and authored caster masks with the client
 * celestial pass. Combine with GAMEPLAY=1 for the client painter. JSON and
 * console totals exclude initial setup, rewinds, camera changes and captures.
 * The default fixture uses flat receivers for ground stamps. Both measure
 * Canvas rendering only, without the client HUD, network or streaming.
 * Each JSON records rAF intervals, synchronous frame costs (ms) and [items, lights].
 * Separate .cpuprofile files can be opened in Chrome DevTools. PNGs are captured
 * outside the timing loop because readback may force synchronous rasterization.
 */
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
import { build } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const [base, candidate, dir] = process.argv.slice(2);
const animated = process.env.ANIMATED === '1';
const gameplay = process.env.GAMEPLAY === '1';
const count = Number(process.env.FRAMES || 120);
const rounds = Number(process.env.ROUNDS || 1);
assert(Number.isSafeInteger(rounds) && rounds > 0);
assert(dir && Number.isInteger(count) && count >= 10);
mkdirSync(dir);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 10000000 }).trim();
const checkout = git('rev-parse', 'HEAD');
assert.equal(git('diff', checkout, '--name-only', '--', 'packages'), '', 'Dirty packages');
const revisions = [base, candidate].map((ref) => git('rev-parse', '--verify', ref + '^{commit}'));
assert(revisions.includes(checkout), 'Check out baseline or candidate first');
const alias = ['sim', 'engine', 'ui', 'assets', 'auth', 'world-bindings', 'lifecycle-authoring']
  .flatMap((name) => {
    const root = resolve('packages', name);
    return Object.entries(JSON.parse(readFileSync(root + '/package.json', 'utf8')).exports ?? {})
      .filter(([, v]) => typeof v === 'string')
      .map(([key, v]) => ({
        find: '@orchard/' + name + key.slice(1),
        replacement: resolve(root, v),
      }));
  })
  .sort((a, b) => b.find.length - a.find.length);
alias.unshift({ find: /^@orchard\/engine\/(.+)$/, replacement: resolve('packages/engine/src/$1.ts') });
async function bundle(ref) {
  const changed = new Set(git('diff', '--name-only', checkout, ref, '--', 'packages').split('\n'));
  const loaded = new Set();
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias },
    plugins: [
      {
        name: 'git-source',
        enforce: 'pre',
        load(id) {
          const path = relative(process.cwd(), id);
          if (changed.has(path)) {
            loaded.add(path);
            return git('show', ref + ':' + path);
          }
        },
      },
    ],
    build: {
      target: 'esnext',
      write: false,
      minify: false,
      rollupOptions: {
        input: 'scripts/profile-orchard-frame.js',
        output: { codeSplitting: false },
      },
    },
  });
  for (const path of changed) {
    if (
      /^packages\/(engine|sim)\/src\/(map-object-records|map-object-presentation|celestial-lighting|ground-light-source|lighting|world-lighting-renderer|receiver-lighting|receiver-raw-field|receiver-frame-source)\.ts$/.test(
        path,
      )
    )
      assert(loaded.has(path), 'Missing overlay ' + path);
  }
  return result.output.find((x) => x.isEntry).code;
}
const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.5, 0.95, 1].map((q) => +sorted[Math.ceil(values.length * q) - 1].toFixed(2));
};
const references = new Map();
async function* profile(ref) {
  const code = await bundle(ref);
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-networking'],
  });
  try {
    const gpu = (await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo')).gpu;
    console.log(ref, browser.version(), gpu.auxAttributes.glRenderer, gpu.featureStatus['2d_canvas']);
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
      serviceWorkers: 'block',
    });
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e);
      errors.push(e.message);
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://fixture.invalid') {
        if (url.pathname === '/')
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><canvas width="640" height="384"></canvas>',
          });
        if (/^\/generated\/[\w.-]+$/.test(url.pathname))
          return route.fulfill({
            path: resolve(
              process.env.GENERATED_ASSETS || 'packages/assets/generated',
              url.pathname.slice(11),
            ),
          });
      }
      errors.push(url.href);
      return route.abort();
    });
    await page.goto('https://fixture.invalid/');
    await page.evaluate(async (code) => {
      await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    }, code);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    for (const town of [false, true]) {
      const scene = await page.evaluate((args) => window.setup(...args), [town, gameplay, animated]);
      console.log(scene);
      for (const moving of [false, true]) {
        const key = scene.scene + '-' + (moving ? 'moving' : 'rest');
        const prefix = resolve(dir, ref.slice(0, 8) + '-' + key);
        const run = (count) => page.evaluate((args) => window.runFrames(args), { moving, count });
        await run(20);
        let authoredInvalidations = 0;
        const data = { work: [], intervals: [], costs: [] };
        for (let round = 0; round < rounds; round++) {
          // Pause outside the timed loop so the other revision can replay
          // this exact camera path under similar host load.
          yield;
          const block = await run(count);
          if (animated) authoredInvalidations += block.authoredInvalidations;
          for (const key of Object.keys(data)) data[key].push(...block[key]);
        }
        yield;
        assert.equal(data.work.length, count * rounds);
        assert(data.work.every(([items, lights]) => items > 0 && lights > 0));
        writeFileSync(
          prefix + '.json',
          JSON.stringify({
            ref,
            chrome: browser.version(),
            gpu,
            gameplay,
            ...(animated && { animated, authoredInvalidations }),
            framesPerRound: count,
            rounds,
            scene,
            moving,
            ...data,
          }),
        );
        if (references.has(key)) assert.deepEqual(data.work, references.get(key));
        else references.set(key, data.work);
        await cdp.send('Profiler.start');
        await run(Math.max(30, Math.ceil(count / 2)));
        const { profile } = await cdp.send('Profiler.stop');
        writeFileSync(prefix + '.cpuprofile', JSON.stringify(profile));
        const top = profile.nodes
          .sort((a, b) => b.hitCount - a.hitCount)
          .slice(0, 8)
          .map((n) => [n.callFrame.functionName, n.hitCount]);
        console.log(
          key,
          data.work[0],
          {
            ...(animated && { authoredInvalidations }),
            intervalMsP50P95Max: summary(data.intervals),
            renderMsP50P95Max: summary(data.costs),
            over25ms: data.intervals.filter((t) => t > 25).length,
          },
          top,
        );
      }
      // Sample all eight frames of Willowharbour's 8 fps animation.
      for (const i of animated ? [0, 8, 16, 24, 32, 40, 48, 56] : [0, 23, 80]) {
        const key = scene.scene + '-' + i;
        const png = await page.evaluate((i) => window.capture(i), { i, moving: i !== 0 });
        writeFileSync(
          resolve(dir, ref.slice(0, 8) + '-' + key + '.png'),
          Buffer.from(png.split(',')[1], 'base64'),
        );
        if (i > 0) assert(png !== references.get(scene.scene + '-0'), 'Frozen scene');
        if (references.has(key)) assert(references.get(key) === png, 'Pixel mismatch ' + key);
        else references.set(key, png);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

// Default to one Chrome process at a time. Repeated comparisons keep both
// sessions warm and advance in lockstep, including setup and capture barriers.
const profiles = revisions.map(profile);
try {
  for (const group of rounds === 1 ? profiles.map((p) => [p]) : [profiles]) {
    for (;;) {
      const states = [];
      for (const session of group) states.push((await session.next()).done);
      assert(states.every((done) => done === states[0]), 'Fixture sequences diverged');
      if (states[0]) break;
    }
  }
} finally {
  for (const session of profiles) await session.return();
}
