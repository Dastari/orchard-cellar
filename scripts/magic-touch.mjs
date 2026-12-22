/* global window */
import process from "node:process";
import console from "node:console";

// bash scripts/magic-connected-run.sh --touch
// Set PLAYWRIGHT_MODULE to a local playwright-core/index.mjs and GENERATED_ASSETS
// to the absolute path of a compatible built atlas if outside this checkout.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { build } from "vite";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright-core"
);
const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const origin = "http://127.0.0.1:" + port;
const root = fileURLToPath(new URL("../", import.meta.url));
const generated =
  process.env.GENERATED_ASSETS || resolve(root, "packages/assets/generated");
const result = await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: "error",
  build: {
    target: "esnext",
    write: false,
    rollupOptions: {
      input: resolve(root, "scripts/magic-touch-page.js"),
      output: { codeSplitting: false },
    },
  },
});
const css = result.output.find((item) => item.fileName.endsWith(".css")).source;
const bundle = result.output.find((item) => item.type === "chunk").code;
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    serviceWorkers: "block",
  });
  // Chrome classifies Playwright's fulfilled document as outside the local network.
  // Grant this ephemeral origin access to its own loopback SDK socket.
  await page.context().grantPermissions(["local-network-access"], { origin });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.replace(/\?\S+/g, "")));
  const capture = async (name) => {
    if (process.env.EVIDENCE_DIR)
      await page.screenshot({
        path: resolve(process.env.EVIDENCE_DIR, name + ".png"),
      });
  };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (url.origin === origin) {
      if (
        path === "/v1/identity/websocket-token" &&
        route.request().method() === "POST"
      )
        return route.continue();
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://127.0.0.1:" +
              port,
          },
          body: `<!doctype html><style>body{margin:0;background:#37474b}canvas{position:absolute;inset:0;width:100vw;height:100vh;touch-action:none}${css}</style><canvas id="skills"></canvas><canvas id="field" hidden></canvas><script type=module src="/app.js"></script>`,
        });
      if (path === "/app.js")
        return route.fulfill({ contentType: "text/javascript", body: bundle });
      if (path === "/identity")
        return route.fulfill({
          contentType: "application/json",
          body: readFileSync("identity-0.json"),
        });
      if (/^\/generated\/[\w.-]+$/.test(path))
        return route.fulfill({ path: resolve(generated, path.slice(11)) });
      if (/^\/ui\/(lucide|skills)\/[\w.-]+$/.test(path))
        return route.fulfill({ path: root + "packages/ui/public" + path });
    }
    errors.push(path);
    await route.abort();
  });
  const state = () => page.evaluate(() => window.magic.state());
  const tap = async (id) => {
    // The graph reflows on the frame after switching tabs. Read its painted bounds.
    await page.evaluate(
      () =>
        new Promise((done) =>
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => done()),
          ),
        ),
    );
    const rect = await page.evaluate((id) => window.magic.rect(id), id);
    assert(rect, id);

    await page.touchscreen.tap(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
  };
  async function showBook() {
    await page.evaluate(() => window.magic.showBook());
    await page.waitForFunction(
      () => window.magic.rect("skill:magic_wisp_mastery")?.width > 0,
    );
  }
  // On a phone the chosen skill lies on a sheet over the list.
  async function closeSheet() {
    if (await page.evaluate(() => window.magic.has("skills.sheet.close")))
      await tap("skills.sheet.close");
  }
  async function closeBook() {
    await closeSheet();
    await tap("game.skills.close");
  }
  // Points are planned first; one press then learns the whole plan.
  async function learn(id, ranks) {
    await tap("skill:" + id);
    for (let rank = 0; rank < ranks; rank++) await tap("skills.add");
    await tap("skills.learn");
  }
  async function open() {
    await page.goto(origin);
    await page.waitForFunction(() => window.magic !== undefined);
    await tap("skills.track.magic");
    await tap("skill:magic_wisp_mastery");
    assert.equal((await state()).selected, true);
  }
  await open();
  assert.equal((await state()).xp, 80);
  assert.equal((await state()).status, "level");
  await capture("magic-locked");
  assert.equal((await state()).addable, false);
  assert.equal((await state()).learnable, false);
  const spell = async (name) => {
    const button = page.locator(`[data-spell="${name}"]`);
    await button.waitFor();
    const bounds = await button.boundingBox();
    assert(bounds.width >= 44 && bounds.height >= 44);
    const { touches, commands } = await state();
    let extraTouches = 0;
    const targeted = name === "rain" || name === "fire";
    await button.tap();
    if (targeted) {
      await page.waitForFunction(
        (name) =>
          window.document
            .querySelector(`[data-spell="${name}"]`)
            .getAttribute("aria-pressed") === "true",
        name,
      );
      const { x, y } = await page.evaluate(
        (name) => window.magic.marker(name),
        name,
      );
      if (name === "rain") {
        const session = await page.context().newCDPSession(page);
        const dispatch = (type, ...touchPoints) =>
          session.send("Input.dispatchTouchEvent", { type, touchPoints });
        const p = { x, y, id: 1 };
        const q = { x: x + 30, y, id: 2 };
        const before = await state();
        try {
          await dispatch("touchStart", p, q);
          await dispatch("touchMove", p, { ...q, x: x + 58 });
          await dispatch("touchEnd");
          await dispatch("touchStart", p);
          await dispatch("touchMove", { ...p, y: y + 24 });
          await dispatch("touchEnd");
          await dispatch("touchStart", p);
          await dispatch("touchCancel");
          await dispatch("touchStart", p);
          await page.waitForTimeout(350);
          await dispatch("touchEnd");
        } finally {
          await session.detach();
        }
        const observed = await state();
        extraTouches = 5;
        assert.equal(observed.touches, before.touches + extraTouches);
        assert(observed.zoomChanges > before.zoomChanges);
        assert.equal(observed.toolActions, 0);
        assert.deepEqual(observed.commands, commands);
        assert.equal(await button.getAttribute("aria-pressed"), "true");
        console.log(
          "PASS pinch, drag, cancellation and hold preserve Rain targeting without using tools",
        );
      }
      await page.touchscreen.tap(x, y);
    }
    await page.waitForFunction(
      (count) => window.magic.state().commands.length > count,
      commands.length,
    );
    const after = await state();
    assert.equal(after.touches, touches + extraTouches + (targeted ? 2 : 1));
    assert.deepEqual(after.commands, [...commands, name]);
  };
  await closeBook();
  await spell("learn");
  const originalViewport = page.viewportSize();
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const keys = await page
      .locator(".spell-bar button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const rect = button.getBoundingClientRect();
          const fits =
            rect.width >= 44 &&
            rect.height >= 44 &&
            rect.left >= 0 &&
            rect.right <= window.innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= window.innerHeight &&
            button.scrollWidth <= button.clientWidth;
          return fits && button.getAttribute("aria-keyshortcuts");
        }),
      );
    assert.deepEqual(
      keys,
      ["Shift+1", "Shift+2", "Shift+3", "Shift+4"],
      "Spell controls at " + width,
    );
    if (width === 320) await capture("magic-spells-phone");
  }
  await page.setViewportSize(originalViewport);
  await capture("magic-spells");
  await spell("wisp");
  await page.waitForFunction(() => window.magic.state().xp === 100);
  assert.equal((await state()).duration, 200);
  await capture("magic-wisp");
  await showBook();
  assert.equal((await state()).status, "open");
  assert.equal((await state()).addable, true);
  assert.equal((await state()).learnable, false);
  console.log(
    "PASS trusted primer and Wisp Light taps take Magic from 80 to 100 XP and unlock Learn",
  );
  await capture("magic-available");
  await tap("skills.add");
  assert.equal((await state()).learnable, true);
  await tap("skills.learn");
  await page.waitForFunction(
    () =>
      window.magic.state().acknowledged === 1 &&
      window.magic.state().rank === 1,
  );
  assert.equal((await state()).touches, 7);
  assert.equal((await state()).status, "full");
  console.log(
    "PASS 844x390 seven trusted taps including one acknowledged mastery purchase",
  );
  await page.evaluate(() => window.magic.close());
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  assert.equal((await state()).touches, 2);
  assert.equal((await state()).xp, 100);
  assert.equal((await state()).rank, 1);
  assert.equal((await state()).spent, 1);
  assert.equal((await state()).status, "full");
  assert.equal((await state()).addable, false);
  await capture("magic-reconnected");
  console.log("PASS 390x844 portrait reconnect with persisted XP and mastery");
  await closeBook();
  await page.waitForFunction(() => window.magic.state().ready);
  await spell("wisp");
  await page.waitForFunction(() => window.magic.state().duration === 400);
  assert.equal((await state()).xp, 100);
  await capture("magic-wisp-trained");
  console.log("PASS portrait Wisp Light lasts 400 ticks with no duplicate XP");
  await showBook();
  await learn("magic_rain_mastery", 3);
  await page.waitForFunction(() => window.magic.state().acknowledged === 3);
  await closeBook();
  await page.waitForFunction(() => window.magic.state().ready);
  await spell("rain");
  await page.waitForFunction(
    () => window.magic.state().watered === 2 && window.magic.state().xp === 110,
  );
  await capture("magic-rain");
  console.log(
    "PASS portrait Summon Rain and crop taps water two tiles for 10 XP",
  );
  await showBook();
  await learn("magic_fire_mastery", 1);
  await page.waitForFunction(() => window.magic.state().spent === 5);
  await page.evaluate(() => window.magic.close());
  await page.goto(origin);
  await page.waitForFunction(() => window.magic !== undefined);
  await closeBook();
  const initialHealth = (await state()).enemyHealth;
  await spell("fire");
  await page.waitForFunction(() => window.magic.state().xp === 120);
  assert.equal((await state()).enemyHealth, initialHealth - 16);
  await capture("magic-fire");
  console.log(
    "PASS portrait Firebolt and Ember Slime taps deal 16 damage for 10 XP",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
