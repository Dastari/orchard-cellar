import { staticImports } from './client-chunk-imports.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { validChunkRuntimeBuildAudit } from '../packages/client/src/chunk-shadow-build-gate.js';

const assetsDirectory = resolve('packages/client/dist/assets');
const JavaScriptFiles = readdirSync(assetsDirectory).filter((file) => file.endsWith('.js'));
// The developer frame is a separate graph. Its only entry point is the URL
// chosen after server admission, never an index preload or service worker install.
const developerDirectory = resolve(assetsDirectory, '../developer');
const releases = readdirSync(developerDirectory);
if (releases.length !== 1) throw new Error('Expected one version of the developer frame');
const framePath = '/developer/' + releases[0] + '/frame.js';
const frame = readFileSync(resolve(developerDirectory, releases[0]!, 'frame.js'), 'utf8');
if (!frame.includes('start') || !frame.includes('end_developer_mode')) throw new Error('Incomplete developer frame');
for (const file of ['index.html', 'service-worker.js']) {
  if (readFileSync(resolve(assetsDirectory, '..', file), 'utf8').includes('/developer/'))
    throw new Error('Developer Mode would load during game startup');
}
const forbiddenToolChunks = [
  'editor', 'design-studio', 'offline-editor', 'item-studio', 'ui-lab', 'character-studio', 'audio-preview',
] as const;

for (const name of forbiddenToolChunks) {
  const matches = JavaScriptFiles.filter((file) => file === `${name}.js` || file.startsWith(`${name}-`));
  if (matches.length > 0) throw new Error(`Game build contains removed Studio chunk ${name}: ${matches.join(', ')}`);
}

function chunksNamed(name: string): string[] {
  return JavaScriptFiles.filter((file) => file.startsWith(`${name}-`));
}

function oneChunkNamed(name: string): string {
  const matches = chunksNamed(name);
  if (matches.length !== 1) {
    throw new Error(`Expected one ${name} chunk, found ${matches.length}: ${matches.join(', ')}`);
  }
  return matches[0]!;
}

function dynamicImports(source: string): readonly string[] {
  return [...source.matchAll(/import\(["'`]\.\/([^"'`]+)["'`]\)/g)].map((match) => match[1]!);
}

const stableChunks = [
  'spacetime-runtime',
  'world-bindings',
  'simulation',
  'client-network',
  'game-ui',
  'canvas-rendering',
] as const;

for (const chunk of stableChunks) oneChunkNamed(chunk);

const overworldChunk = oneChunkNamed('overworld-main');
const overworldSource = readFileSync(resolve(assetsDirectory, overworldChunk), 'utf8');
if (!overworldSource.includes(framePath)) throw new Error('The game does not point to this developer frame');
const overworldStaticImports = staticImports(overworldSource);
const overworldDynamicImports = dynamicImports(overworldSource);

for (const chunk of ['simulation', 'client-network', 'game-ui', 'canvas-rendering'] as const) {
  const file = oneChunkNamed(chunk);
  if (!overworldStaticImports.includes(file)) {
    throw new Error(`The gameplay entry no longer statically imports ${chunk}`);
  }
}

for (const lazyChunk of ['terrain-inspector', 'render-benchmark-scenarios'] as const) {
  const matches = chunksNamed(lazyChunk);
  if (matches.length === 0) throw new Error(`Missing lazy ${lazyChunk} chunk`);
  if (matches.some((file) => overworldStaticImports.includes(file))) {
    throw new Error(`${lazyChunk} became a static gameplay dependency`);
  }
  if (!matches.some((file) => overworldDynamicImports.includes(file))) {
    throw new Error(`The gameplay entry no longer dynamically imports ${lazyChunk}`);
  }
}

const webglChunk = oneChunkNamed('webgl-world');
const backendEntry = oneChunkNamed('world-pass-webgl');
if (!overworldDynamicImports.includes(backendEntry)) throw new Error('Experimental backend entry must remain a dynamic gameplay import');
const visited = new Set<string>();
function visitStatic(file: string): void {
  if (visited.has(file)) return;
  visited.add(file);
  for (const imported of staticImports(readFileSync(resolve(assetsDirectory, file), 'utf8'))) visitStatic(imported);
}
visitStatic(overworldChunk);
if (visited.has(webglChunk) || visited.has(backendEntry)) throw new Error('Experimental WebGL implementation became an eager gameplay dependency');
for (const [name, what] of [['delve', 'Delve screens'], ['deed', 'farm deed']] as const) {
  const chunks = chunksNamed(name);
  if (chunks.length === 0 || !chunks.some((file) => overworldDynamicImports.includes(file))) throw new Error(`The gameplay entry no longer dynamically imports the ${what}`);
  if (chunks.some((file) => visited.has(file))) throw new Error(`The ${what} became an eager gameplay dependency`);
}
if (!staticImports(readFileSync(resolve(assetsDirectory, backendEntry), 'utf8')).includes(webglChunk)) {
  throw new Error('Experimental backend entry no longer loads its isolated implementation');
}

// The page asks who is there while the big files are still on their way: its first file must not wait for them.
const page = readFileSync(resolve(assetsDirectory, '../index.html'), 'utf8');
const entry = /<script type="module"[^>]* src="\/assets\/([^"]+)"/.exec(page)?.[1];
if (entry === undefined) throw new Error('The page has no module entry');
visited.clear();
visitStatic(entry);
const bigChunks = ['simulation', 'spacetime-runtime', 'world-bindings', 'client-network', 'canvas-rendering', 'game-ui'].map(oneChunkNamed);
const awaited = bigChunks.filter((file) => visited.has(file));
if (awaited.length > 0) throw new Error(`The first file of the page waits for ${awaited.join(', ')}: import from a small module, not from a barrel`);
const START_LIMIT = 100_000;
const startBytes = [...visited].reduce((sum, file) => sum + statSync(resolve(assetsDirectory, file)).size, 0);
if (startBytes > START_LIMIT) throw new Error(`The page loads ${startBytes} bytes of code before it asks for the account; the limit is ${START_LIMIT}`);
for (const file of bigChunks.slice(0, 5)) {
  if (!new RegExp(`<link rel="modulepreload"[^>]*href="/assets/${file.replaceAll('.', '\\.')}"`).test(page)) throw new Error(`The page does not preload ${file}`);
}

// The camp fetches the rest of the world's code while the player chooses, and the page names it.
const ahead = /<meta name="world-code" content="([^"]*)"/.exec(page)?.[1]?.split(' ') ?? [];
for (const file of [overworldChunk, ...bigChunks.slice(5)]) if (!ahead.includes(`/assets/${file}`)) throw new Error(`The page does not name ${file} for the camp to fetch`);

// The camp is the first picture anybody sees. It draws without the game's content: one import of a sim barrel would make it wait for megabytes.
visited.clear();
visitStatic(entry);
const campChunks = chunksNamed('camp').filter((file) => !file.startsWith('camp-main-'));
if (campChunks.length === 0) throw new Error('Missing the camp chunk');
campChunks.forEach(visitStatic);
const cameToo = bigChunks.filter((file) => visited.has(file));
if (cameToo.length > 0) throw new Error(`The camp's first picture waits for ${cameToo.join(', ')}: import from a small module, not from a barrel`);
const CAMP_LIMIT = 500_000;
const campBytes = [...visited].reduce((sum, file) => sum + statSync(resolve(assetsDirectory, file)).size, 0);
if (campBytes > CAMP_LIMIT) throw new Error(`The camp's first picture needs ${campBytes} bytes of code; the limit is ${CAMP_LIMIT}`);
console.log(`The page starts with ${startBytes} bytes of code, and the camp stands after ${campBytes}.`);

console.log(`Client chunk boundaries verified: ${stableChunks.join(', ')}; diagnostics and experimental WebGL remain lazy.`);

// dist is the production artifact: an unapproved `on` build (static world S4a) never passes.
const audit = JSON.parse(readFileSync(resolve('packages/client/dist/chunk-runtime-audit.json'), 'utf8')) as unknown;
if (!validChunkRuntimeBuildAudit(audit, 'production')) throw new Error('Chunk runtime build audit is not a releasable production build (unapproved on mode?)');
console.log(`Chunk runtime build audit verified: mode ${audit.mode}, activationAllowed ${audit.activationAllowed}.`);

// Static world S6: the generator-free client has no whole-map path, so a releasable build must be the
// activated `on` build; an `off` or `shadow` one would only show "world updating".
if (process.env['ORCHARD_REQUIRE_GENERATOR_FREE'] === '1') {
  if (audit.legacyModules.length !== 0) throw new Error('Chunk generator retirement gate failed; legacy runtime modules remain');
  if (audit.mode !== 'on' || audit.activationAllowed !== true) {
    throw new Error(`Generator-free client builds must be the activated on build (mode ${audit.mode}, activationAllowed ${audit.activationAllowed})`);
  }
}
