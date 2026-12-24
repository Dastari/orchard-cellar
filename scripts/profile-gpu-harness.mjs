/* global Blob */
/** Bundles `profile-gpu-frame.js` and opens it in an isolated page: only local fixtures are ever served. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { URL } from 'node:url';
import { residentSheets } from '../packages/client/src/gameplay-resident-build.ts';
import { DEFAULT_SHARED_NODE_MODULES, resolveSharedNodeModulesDir, sharedNodeModulesPlugin } from './profile-gpu-capability.mjs';

async function importViteBuild() {
  try {
    return (await import('vite')).build;
  } catch {
    const sharedVite = resolve(DEFAULT_SHARED_NODE_MODULES, 'vite/dist/node/index.js');
    if (existsSync(sharedVite)) return (await import(sharedVite)).build;
    throw new Error(
      `Could not load vite. Set NODE_PATH=${DEFAULT_SHARED_NODE_MODULES} or install dependencies.`,
    );
  }
}

export async function bundleHarness() {
  const build = await importViteBuild();
  const alias = ['sim', 'engine', 'ui', 'assets', 'auth', 'world-bindings', 'lifecycle-authoring', 'terrain-painter']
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
  alias.unshift({
    find: /^@orchard\/engine\/(.+)$/,
    replacement: resolve('packages/engine/src/$1.ts'),
  });
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias },
    plugins: [residentSheets(), sharedNodeModulesPlugin(resolveSharedNodeModulesDir())],
    build: {
      target: 'esnext',
      write: false,
      minify: false,
      rollupOptions: {
        input: 'scripts/profile-gpu-frame.js',
        output: { codeSplitting: false },
      },
    },
  });
  return result.output.find((chunk) => chunk.isEntry).code;
}

export async function openHarness(page, harnessCode, { width, height, assetsDir, mapPath, picturesDir, onError }) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://fixture.invalid') {
      if (url.pathname === '/') {
        return route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><html style="margin:0;padding:0;background:#000"><body style="margin:0;padding:0;overflow:hidden"><canvas width="${width}" height="${height}"></canvas></body></html>`,
        });
      }
      if (/^\/generated\/[\w.-]+$/.test(url.pathname)) {
        return route.fulfill({
          path: resolve(assetsDir, url.pathname.slice(11)),
        });
      }
      if (picturesDir && /^\/pictures\/(?:pictures\.json|[a-f0-9]{64}\.png)$/.test(url.pathname)) {
        return route.fulfill({ path: resolve(picturesDir, url.pathname.slice(10)) });
      }
      if (url.pathname === '/fixtures/live-map.json' && mapPath) {
        return route.fulfill({
          contentType: 'application/json',
          path: mapPath,
        });
      }
    }
    onError(`Blocked external request: ${url.href}`);
    return route.abort();
  });

  await page.goto('https://fixture.invalid/');
  await page.evaluate(async (code) => {
    await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  }, harnessCode);
}
