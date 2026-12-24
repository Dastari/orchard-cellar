/* global window */
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
// Run from repo root with node --import tsx scripts/village-browser-run.mjs.
// PLAYWRIGHT_MODULE can point to an existing playwright-core/index.mjs.
// Set GENERATED_ASSETS to a compatible local packages/assets/generated directory.
import { build } from 'vite';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { residentSheets } from '../packages/client/src/gameplay-resident-build.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output = process.env.EVIDENCE_DIR || '/tmp/village-browser';
mkdirSync(output, { recursive: true });
// Resolve workspace exports against this checkout even with shared dependencies.
const alias = ['sim', 'engine', 'ui', 'assets', 'auth', 'world-bindings', 'lifecycle-authoring', 'terrain-painter'].flatMap(
  (name) => {
    const dir = resolve('packages', name);
    const pkg = JSON.parse(readFileSync(dir + '/package.json', 'utf8'));
    return Object.entries(pkg.exports ?? {})
      .filter(([, v]) => typeof v === 'string')
      .map(([key, v]) => ({
        find: new RegExp('^@orchard/' + name + key.slice(1) + '$'),
        replacement: resolve(dir, v),
      }));
  },
);
const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  resolve: { alias },
  plugins: [residentSheets()],
  build: {
    target: 'esnext',
    write: false,
    minify: false,
    rollupOptions: {
      input: 'scripts/village-browser-fixture.js',
      output: { codeSplitting: false },
    },
  },
});
const bundle = result.output.find((x) => x.type === 'chunk').code;
const css = result.output.find((x) => x.fileName.endsWith('.css')).source;
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-gpu'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 820 },
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://fixture.invalid') {
      const path = decodeURIComponent(url.pathname);
      if (path === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><style>body{background:#37474b;color:white;font:18px system-ui}</style><main></main>',
        });
      if (/^\/generated\/[\w.-]+$/.test(path))
        return route.fulfill({
          path: resolve(process.env.GENERATED_ASSETS || 'packages/assets/generated', path.slice(11)),
        });
      if (/^\/ui\/lucide\/[\w.-]+$/.test(path)) return route.fulfill({ path: 'packages/ui/public' + path });
    }
    errors.push(url.pathname);
    await route.abort();
  });
  await page.goto('https://fixture.invalid/');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ type: 'module', content: bundle });
  await page.waitForFunction(() => window.fixture, null, { timeout: 30000 });
  const shot = (name) => page.screenshot({ path: output + '/' + name + '.png' });
  const state = () => page.evaluate(() => window.fixture.state());
  assert.equal((await state()).visible, 1);
  await shot('residents');
  await page.keyboard.press('Enter');
  assert.deepEqual(await state(), { visible: null, replies: [], orders: [] });
  await shot('reveal');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.deepEqual((await state()).replies, ['open']);
  await page.evaluate(() => window.fixture.board(3, 'accept'));
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Decline');
  await click('Reconsider');
  await click('Accept job');
  await page.getByText('Move closer', { exact: true }).waitFor();
  await shot('error');
  await click('Accept job');
  await page.evaluate(() => window.fixture.board(null));
  await page.locator('.inn-orders').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.inn-orders section button').count(), 0);
  await page.evaluate(() => window.fixture.board(5, 'pickup'));
  await click('Collect cargo');
  await page.evaluate(() => window.fixture.board(6, 'complete'));
  await click('Hand over work');
  await page.getByText('Thank you. Payment sent.').waitFor();
  await shot('receipt');
  assert.deepEqual((await state()).orders, [
    ['accept', 3],
    ['accept', 3],
    ['dispatch', 5],
    ['receipt', 6],
  ]);
  await page.evaluate(() => window.fixture.project());
  await click('Accept job');
  await page.getByRole('button', { name: 'Cancel job' }).waitFor();
  assert.equal(await page.evaluate(() => window.fixture.phase()), 'claimed');
  await shot('claimed');
  await click('Hand over work');
  assert.equal(await page.evaluate(() => window.fixture.phase()), 'settled');
  assert.deepEqual((await state()).orders.slice(4), [
    ['work/accept/wood1', 1],
    ['work/complete/wood1', 2],
  ]);
  await page.locator('.inn-orders').waitFor({ state: 'hidden' });
  const town = await page.evaluate(() => window.fixture.studio());
  assert.equal(town.towns.length, 1);
  assert.equal(town.towns[0].shifts[0].payBronze, 41);
  assert.equal(town.expectedRevision, null);
  await shot('studio');
  assert.deepEqual(errors, []);
  console.log(browser.version(), await state(), town.towns[0].id, output);
} finally {
  await browser.close();
}
