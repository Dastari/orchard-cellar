import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { CompressedFiles, hashedFileServing, isHashedFile } from '../hashed-file-serving.js';

const HASH = 'a'.repeat(64);
const IMMUTABLE = 'public, max-age=31536000, immutable';

describe('hashed file caching', () => {
  let site: string;
  let server: PreviewServer;
  let origin: string;

  beforeAll(async () => {
    site = await mkdtemp(join(tmpdir(), 'orchard-hashed-files-'));
    await mkdir(join(site, 'dist/assets'), { recursive: true });
    await mkdir(join(site, 'dist/generated'), { recursive: true });
    await writeFile(join(site, 'dist/index.html'), '<title>spa</title>');
    await writeFile(join(site, 'dist/assets/index-AbC_12-x.js'), 'export {};');
    await writeFile(join(site, `dist/generated/atlas-${HASH}.png`), 'png');
    await writeFile(join(site, `dist/generated/pack-${HASH}.json`), '{}');
    await writeFile(join(site, 'dist/generated/atlas.packs.json'), '{}');
    server = await preview({
      configFile: false, root: site, logLevel: 'silent', plugins: [hashedFileServing()],
      preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
    });
    origin = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await server.close();
    await rm(site, { recursive: true, force: true });
  });

  const ask = (path: string, headers: Record<string, string> = {}): Promise<Response> => fetch(origin + path, { headers });

  it('lets browsers keep bundles, atlas pages and packs', async () => {
    for (const path of ['/assets/index-AbC_12-x.js', `/generated/atlas-${HASH}.png`, `/generated/pack-${HASH}.json`]) {
      const response = await ask(path);
      expect([path, response.status, response.headers.get('cache-control')]).toEqual([path, 200, IMMUTABLE]);
    }
  });

  it('keeps asking about files whose name stays the same', async () => {
    for (const path of ['/', '/index.html', '/generated/atlas.packs.json']) {
      expect((await ask(path)).headers.get('cache-control')).toBe('no-cache');
    }
  });

  it('never lets a page stand in for a missing file', async () => {
    const response = await ask('/assets/gone-AbCdEf12.js', { accept: 'text/html' });
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable');
  });

  it('sends code and picture lists in their smallest form once that is ready', async () => {
    const code = `export const words = ${JSON.stringify('apple pear plum '.repeat(400))};`, path = '/assets/words-AbCdEf12.js';
    await writeFile(join(site, 'dist', path), code);
    const seen: (string | null)[] = [];
    for (let tries = 0; tries < 100 && seen.at(-1) !== 'br'; tries += 1) {
      const response = await ask(path, { 'accept-encoding': 'gzip, br' });
      expect([response.status, response.headers.get('cache-control'), await response.text()]).toEqual([200, IMMUTABLE, code]);
      seen.push(response.headers.get('content-encoding'));
      await new Promise((done) => { setTimeout(done, 20); });
    }
    expect(seen.at(-1)).toBe('br');
    const small = await ask(path, { 'accept-encoding': 'br' });
    expect(small.headers.get('content-type')).toBe('text/javascript');
    expect(small.headers.get('vary')).toContain('Accept-Encoding');
    expect(Number(small.headers.get('content-length'))).toBeLessThan(200);
    // Whoever cannot read it, or wants a part, gets the file itself.
    const others: Record<string, string>[] = [{ 'accept-encoding': 'gzip' }, { 'accept-encoding': 'identity' }, { 'accept-encoding': 'br;q=0' }, { 'accept-encoding': 'br', range: 'bytes=0-9' }];
    for (const headers of others) {
      const response = await ask(path, headers);
      expect([headers, response.headers.get('content-encoding') === 'br', code.startsWith(await response.text())]).toEqual([headers, false, true]);
    }
    expect((await ask(`/generated/atlas-${HASH}.png`, { 'accept-encoding': 'br' })).headers.get('content-encoding')).toBeNull();
  });

  it('prepares every hashed text file of a build and leaves pictures alone', async () => {
    const files = new CompressedFiles(join(site, 'dist'));
    await writeFile(join(site, `dist/generated/pack-${'b'.repeat(64)}.json`), JSON.stringify(Array(200).fill('tree')));
    await files.prepareAll();
    expect(files.get(`/generated/pack-${'b'.repeat(64)}.json`)).not.toBeNull();
    expect(files.get(`/generated/atlas-${HASH}.png`)).toBeNull();
    // Too short to gain anything.
    expect(files.get(`/generated/pack-${HASH}.json`)).toBeNull();
    await expect(new CompressedFiles(join(site, 'nowhere')).prepareAll()).resolves.toBeUndefined();
  });

  it('matches only exact hashed addresses', () => {
    for (const url of ['/assets/index.js', '/assets/../index-AbCdEf12.js', '/assets/index-AbCdEf12.js?x=1', '/assets/%2e%2e/a-AbCdEf12.js',
      `/generated/atlas-${HASH.toUpperCase()}.png`, `/generated/atlas-${HASH}.json`, '/generated/atlas_ui_p000_winter.png']) {
      expect([url, isHashedFile(url)]).toEqual([url, false]);
    }
  });
});
