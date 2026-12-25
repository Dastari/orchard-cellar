import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPwaServiceWorker } from '../pwa-service-worker.js';

const origin = 'https://orchard.test';
const packages = resolve(import.meta.dirname, '../..');

/** The worker of release A, still in charge of a page of release B. It has already kept A's copy of every file it was asked for by its
 * plain address, as a player's browser has after a while in the game. The network has only release B. */
function workerOfTheReleaseBefore() {
  const kept = new Map<string, Response>();
  const asked: string[] = [];
  type FetchEvent = { request: Request; respondWith(value: Promise<Response>): void; waitUntil(value: Promise<unknown>): void };
  let listener: ((event: FetchEvent) => void) | undefined;
  const self = { location: { origin }, addEventListener: (name: string, callback: (event: FetchEvent) => void) => { if (name === 'fetch') listener = callback; } };
  const caches = { open: async () => ({
    match: async (request: Request) => {
      const url = new URL(request.url);
      return kept.get(request.url)?.clone() ?? (url.search === '' ? new Response('A') : undefined);
    },
    put: async (request: Request, response: Response) => { kept.set(request.url, response.clone()); },
  }) };
  let online = true;
  const network = async (request: Request) => {
    if (!online) throw new Error('offline');
    asked.push(request.url); return new Response('B');
  };
  new Function('self', 'caches', 'fetch', createPwaServiceWorker('A'))(self, caches, network);
  const get = async (address: string): Promise<string> => {
    let response: Promise<Response> | undefined;
    const lifetimes: Promise<unknown>[] = [];
    listener!({ request: new Request(new URL(address, origin)), respondWith: value => { response = value; }, waitUntil: value => { lifetimes.push(value); } });
    const text = await (await response!).text();
    await Promise.all(lifetimes);
    return text;
  };
  return { get, asked, offline: () => { online = false; } };
}

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('page and files are of one release', () => {
  it('gets the new files while the worker of the release before is in charge', async () => {
    const worker = workerOfTheReleaseBefore();
    vi.stubEnv('VITE_PWA_BUILD_ID', 'B');
    const { releaseFile } = await import('@orchard/ui/release-file');
    const { songUrl } = await import('@orchard/engine');
    const { FAR_LANDS } = await import('@orchard/ui/game');
    const addresses = [songUrl('theme_night'), FAR_LANDS.source, releaseFile('/generated/atlas.packs.json'), releaseFile('/generated/sfx/hoe_hit.sfx.json')];
    // What players had: the plain address gives the file of the release before.
    expect(await Promise.all(addresses.map(address => worker.get(address.split('?')[0]!)))).toEqual(addresses.map(() => 'A'));
    expect(await Promise.all(addresses.map(worker.get))).toEqual(addresses.map(() => 'B'));
    expect(worker.asked).toEqual(addresses.map(address => origin + address));
    // Kept under the new address, so the game still starts and sounds without a connection.
    worker.offline();
    expect(await Promise.all(addresses.map(worker.get))).toEqual(addresses.map(() => 'B'));
    expect(worker.asked).toHaveLength(addresses.length);
  });

  it('leaves the address alone where there is no build number, as in Studio', async () => {
    vi.stubEnv('VITE_PWA_BUILD_ID', undefined);
    const { releaseFile } = await import('@orchard/ui/release-file');
    expect(releaseFile('/generated/music/theme_night.song.json')).toBe('/generated/music/theme_night.song.json');
  });
});

/** Every place that writes the address of a built file must say which release it means: through `releaseFile`, with `?rev=` from an index
 * that did, or with a hash in the name. What cannot be seen from the line itself is named here. */
const KNOWN = new Map([
  ['engine/src/audio/sample-bank.ts', /base = '\/generated\/music\/'/u], // through `releaseFile` with the name; see sample-bank.test.ts
  ['ui/src/assets.ts', /loadArtFile\(`\/generated\/\$\{filename\}`,/u], // pack-<hash>.json; the name is checked right above
  ['ui/src/atlas-page-loader.ts', /\? `\/generated\/\$\{filename\}`/u], // atlas-<hash>.png
  ['ui/src/atlas-detail.ts', /loadArtImage\(`\/generated\/\$\{file\}`/u], // FILE: a hashed name
  ['ui/src/wardrobe/index.ts', /wardrobeFile\(`\/generated\/\$\{file\}`,/u], // a hashed picture named by wardrobe.json
]);

describe('addresses of built files in the sources', () => {
  const files = ['engine', 'ui', 'client'].flatMap(name => readdirSync(join(packages, name, 'src'), { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/u.test(file) && !/\.(?:test|fixture)\.|\.d\.ts$/u.test(file)).map(file => join(packages, name, 'src', file)));

  it('all say which release they mean', () => {
    const plain: string[] = [];
    for (const file of files) {
      const name = relative(packages, file).replaceAll('\\', '/');
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (!/['"`]\/(?:generated|ui)\//u.test(line) || /^\s*(?:\/\/|\*|\/\*)/u.test(line)) return;
        if (/releaseFile\(\s*['"`]\/(?:generated|ui)\//u.test(line) || line.includes('?rev=') || KNOWN.get(name)?.test(line)) return;
        plain.push(`${name}:${index + 1} ${line.trim().slice(0, 120)}`);
      });
    }
    expect(plain).toEqual([]);
  });
});
