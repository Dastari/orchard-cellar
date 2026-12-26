/* global window */
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
// Run from repo root with node --import tsx scripts/village-browser-run.mjs.
// PLAYWRIGHT_MODULE can point to an existing playwright-core/index.mjs.
// Set GENERATED_ASSETS to a compatible local packages/assets/generated directory.
import { villageBundle } from './village-browser-bundle.mjs';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const output = process.env.EVIDENCE_DIR || '/tmp/village-browser';
mkdirSync(output, { recursive: true });
const bundle = await villageBundle();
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
  const click = (name) => page.evaluate((words) => window.fixture.press(words), name);
  const says = (words) => page.waitForFunction((text) => window.fixture.work().words.some((word) => word.includes(text)), words);
  await click('Not for me');
  await click('Look again');
  await click('Take it');
  await says('Move closer');
  await shot('error');
  await click('Take it');
  await page.evaluate(() => window.fixture.board(null));
  assert.equal((await page.evaluate(() => window.fixture.work())).open, false);
  await page.evaluate(() => window.fixture.board(5, 'pickup'));
  await click('Collect it');
  await page.evaluate(() => window.fixture.board(6, 'complete'));
  await click('Hand it over');
  await says('Thank you. You are paid.');
  await shot('receipt');
  assert.deepEqual((await state()).orders, [
    ['accept', 3],
    ['accept', 3],
    ['dispatch', 5],
    ['receipt', 6],
  ]);
  await page.evaluate(() => window.fixture.project());
  await click('Take it');
  await says('Give it up');
  assert.equal(await page.evaluate(() => window.fixture.phase()), 'claimed');
  await shot('claimed');
  await click('Hand it over');
  assert.equal(await page.evaluate(() => window.fixture.phase()), 'settled');
  assert.deepEqual((await state()).orders.slice(4), [
    ['work/accept/wood1', 1],
    ['work/complete/wood1', 2],
  ]);
  assert.equal((await page.evaluate(() => window.fixture.work())).words.includes('Hand it over'), false);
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
