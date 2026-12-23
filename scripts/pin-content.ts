/** Writes the hash and the counts of the content pack into the two files that pin them. Run it after changing anything
 * in packages/assets/content, and after merging main into a branch that did. `--check` only compares. */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bootstrapContentDefinitions, contentDefinitionsHash } from '@orchard/sim';

const root = resolve(import.meta.dirname, '..'), check = process.argv.includes('--check');
const definitions = bootstrapContentDefinitions(), hash = contentDefinitionsHash(definitions).slice(0, 8);
const manifestPath = resolve(root, 'packages/studio/src/tools/world-tables/fixtures/bootstrap-pack-manifest.json');
const testPath = resolve(root, 'packages/sim/src/content/bootstrap-pack-loader.test.ts');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { kindCounts: Record<string, number> };
const kinds = new Set([...Object.keys(manifest.kindCounts), ...definitions.map(({ kind }) => kind)]);
const pins: readonly (readonly [string, string])[] = [
  [manifestPath, `${JSON.stringify({
    ...manifest, contentHash: hash, definitionCount: definitions.length,
    kindCounts: Object.fromEntries([...kinds].map((kind) => [kind, definitions.filter((entry) => entry.kind === kind).length])),
  }, null, 2)}\n`],
  [testPath, readFileSync(testPath, 'utf8')
    .replace(/toHaveLength\(\d+\)/u, `toHaveLength(${definitions.length})`)
    .replace(/\.size\)\.toBe\(\d+\)/u, `.size).toBe(${definitions.length})`)
    .replace(/toBe\('[0-9a-f]{8}'\)/u, `toBe('${hash}')`)],
];
const stale = pins.filter(([path, text]) => readFileSync(path, 'utf8') !== text);
if (check && stale.length > 0) {
  console.error('The content pins are out of date. Run: npm run content:pin');
  process.exitCode = 1;
} else for (const [path, text] of stale) writeFileSync(path, text);
console.log(`${definitions.length} definitions, ${hash}${stale.length === 0 ? ', pins up to date' : ''}`);
