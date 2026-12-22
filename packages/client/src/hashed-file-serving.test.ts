import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { hashedFileServing, isHashedFile } from '../hashed-file-serving.js';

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

  it('matches only exact hashed addresses', () => {
    for (const url of ['/assets/index.js', '/assets/../index-AbCdEf12.js', '/assets/index-AbCdEf12.js?x=1', '/assets/%2e%2e/a-AbCdEf12.js',
      `/generated/atlas-${HASH.toUpperCase()}.png`, `/generated/atlas-${HASH}.json`, '/generated/atlas_ui_p000_winter.png']) {
      expect([url, isHashedFile(url)]).toEqual([url, false]);
    }
  });
});
