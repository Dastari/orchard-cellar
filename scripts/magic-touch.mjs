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
          body: '<!doctype html><style>body{margin:0;background:#37474b}canvas{width:100vw;height:100vh}</style><canvas></canvas><script type=module src="/app.js"></script>',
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
      if (/^\/ui\/lucide\/[\w.-]+$/.test(path))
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
  async function open() {
    await page.goto(origin);
    await page.waitForFunction(() => window.magic !== undefined);
    if (page.viewportSize().width < 480) {
      // The phone header cycles from Explorer through Farming to Magic.
      await tap("skills.next");
      await tap("skills.next");
    } else {
      await tap("skills.track.magic");
    }
    await tap("skill:magic_wisp_mastery");
    assert.equal((await state()).selected, true);
  }
  await open();
  assert.equal((await state()).xp, 80);
  assert.equal((await state()).status, "locked");
  await capture("magic-locked");
  assert.equal((await state()).disabled, true);
  await page.evaluate(() => window.magic.practice());
  await page.waitForFunction(() => window.magic.state().xp === 100);
  assert.equal((await state()).status, "available");
  assert.equal((await state()).disabled, false);
  console.log(
    "PASS SDK fixture Wisp Light cast takes Magic from 80 to 100 XP and unlocks Learn",
  );
  await capture("magic-available");
  await tap("skills.learn");
  await page.waitForFunction(
    () =>
      window.magic.state().acknowledged === 1 &&
      window.magic.state().rank === 1,
  );
  assert.equal((await state()).touches, 3);
  assert.equal((await state()).learn, "Mastered");
  console.log(
    "PASS 844x390 trusted taps on Magic, Wisp Light and Learn and one acknowledged purchase",
  );
  await page.evaluate(() => window.magic.close());
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  assert.equal((await state()).touches, 3);
  assert.equal((await state()).xp, 100);
  assert.equal((await state()).rank, 1);
  assert.equal((await state()).spent, 1);
  assert.equal((await state()).status, "owned");
  assert.equal((await state()).learn, "Mastered");
  assert.equal((await state()).disabled, true);
  await capture("magic-reconnected");
  assert.deepEqual(errors, []);
  console.log("PASS 390x844 portrait reconnect with persisted XP and mastery");
} finally {
  await browser.close();
}
