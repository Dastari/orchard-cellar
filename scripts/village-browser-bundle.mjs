import { build } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
export async function villageBundle() {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias },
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
  return result.output.find((x) => x.type === 'chunk').code;
}
