// Opt-in, from the repo root:
//   node --import tsx scripts/webgpu-receiver-compose-browser.ts /path/to/playwright-core [/path/to/chrome] [--out report.json] [--iterations 120]
// Real WebGPU dispatch of the receiver compose kernel in headless Chrome:
// startup self-test, scene parity against the Canvas merge at zoomed-out plane
// sizes, and per-update cost. Exits 1 if WebGPU is unavailable or parity fails.
// Without a hardware adapter Chrome uses SwiftShader: functional evidence only,
// never performance evidence (wiki Architecture/Performance benchmark protocol).
// Chrome's default headless GL (ANGLE/SwiftShader GL) cannot share a WebGPU
// canvas with Canvas 2D: getCurrentTexture() destroys the device. The run
// therefore uses ANGLE on SwiftShader Vulkan, then repeats the startup on the
// default flags to prove that failure latches the Canvas merge cleanly.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';

declare const receiverCompose: typeof import('../packages/engine/src/webgpu/receiver-compose-browser-page.js');

const args = process.argv.slice(2);
const flag = (name: string) => { const index = args.indexOf(name); if (index < 0) return undefined; const [value] = args.splice(index, 2).slice(1); return value; };
const out = flag('--out'), iterations = Number(flag('--iterations') ?? 120);
const [playwright, executablePath = '/usr/bin/google-chrome'] = args;
assert(playwright, 'Pass an installed playwright-core directory');
const { chromium } = createRequire(import.meta.url)(resolve(playwright));
const bundle = await build({ entryPoints: ['packages/engine/src/webgpu/receiver-compose-browser-page.ts'], bundle: true,
  platform: 'browser', format: 'iife', globalName: 'receiverCompose', write: false, target: 'es2022' });
const INTEROP_FLAGS = ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=swiftshader'];
const DEFAULT_FLAGS = ['--enable-unsafe-webgpu'];
async function inPage<T>(flags: string[], body: (page: { evaluate: (fn: unknown, arg?: unknown) => Promise<T> }) => Promise<T>) {
  const browser = await chromium.launch({ executablePath, headless: true, args: flags });
  try {
    const page = await browser.newPage();
    // Served in process from a potentially trustworthy origin (WebGPU needs a secure context). No listening socket.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- external playwright-core like the S4g runner
    await page.route('**/*', (route: any) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Receiver compose</title>' }));
    await page.goto('http://127.0.0.1/');
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    return { version: browser.version() as string, value: await body(page) };
  } finally { await browser.close(); }
}
const primary = await inPage(INTEROP_FLAGS, (page) => page.evaluate((count: number) => receiverCompose.run({ iterations: count }), iterations));
const fallback = await inPage(DEFAULT_FLAGS, (page) => page.evaluate(() => receiverCompose.startupOnly()));
const report = primary.value as Awaited<ReturnType<typeof receiverCompose.run>>;
const startup = fallback.value as Awaited<ReturnType<typeof receiverCompose.startupOnly>>;
const result = { browser: primary.version, flags: INTEROP_FLAGS, ...report,
  defaultFlagsStartup: { flags: DEFAULT_FLAGS, ...startup } };
const text = JSON.stringify(result, null, 2);
if (out) writeFileSync(out, text + '\n');
console.log(text);
// The default-flags pass must either work or fail closed with a reason; it must never throw.
process.exitCode = report.passed && (startup.usable || startup.reason !== null) ? 0 : 1;
