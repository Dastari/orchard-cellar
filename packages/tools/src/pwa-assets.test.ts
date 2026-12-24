import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodePng } from './assets/png.js';

const workspace = path.resolve(import.meta.dirname, '../../..');
const clientRoot = path.join(workspace, 'packages/client');

describe('PWA install assets', () => {
  it('keeps every declared icon and Apple startup image present in public output', async () => {
    const html = await readFile(path.join(clientRoot, 'index.html'), 'utf8');
    const styles = await readFile(path.join(clientRoot, 'src/style.css'), 'utf8');
    const manifest = JSON.parse(await readFile(path.join(clientRoot, 'public/manifest.webmanifest'), 'utf8')) as {
      readonly display: string;
      readonly icons: readonly { readonly src: string; readonly sizes: string; readonly purpose: string }[];
    };
    const startupImages = [...html.matchAll(/rel="apple-touch-startup-image" href="([^"]+)"/g)]
      .map((match) => match[1]!);
    expect(startupImages).toHaveLength(38);
    expect(new Set(startupImages).size).toBe(startupImages.length);
    expect(manifest.display).toBe('fullscreen');
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('id="pwa-update-status"');
    const shellRule = styles.match(/(?:^|\n)#game-shell\s*\{([^}]*)\}/s)?.[1] ?? '';
    expect(shellRule).toContain('--game-safe-area-bottom: env(safe-area-inset-bottom, 0px)');
    expect(shellRule).not.toContain('padding:');
    expect(styles).toMatch(/@media \(display-mode: standalone\), \(display-mode: fullscreen\)[\s\S]*height: 100vh/);
    expect(styles).toContain('html.installed-web-app #game-shell');

    const publicPaths = [
      ...startupImages,
      ...manifest.icons.map((icon) => icon.src),
      ...[...html.matchAll(/<link rel="(?:apple-touch-)?icon" href="([^"]+)"/g)].map((match) => match[1]!),
    ];
    expect(publicPaths).toHaveLength(38 + 4 + 3);
    await Promise.all(publicPaths.map((publicPath) => access(path.join(clientRoot, 'public', publicPath.slice(1)))));
    for (const image of startupImages) {
      const { width, height } = decodePng(await readFile(path.join(clientRoot, 'public', image.slice(1))));
      expect(`/pwa/start/${width}x${height}.png`).toBe(image);
    }
    for (const { src, sizes } of manifest.icons) {
      const { width, height } = decodePng(await readFile(path.join(clientRoot, 'public', src.slice(1))));
      expect(`${width}x${height}`).toBe(sizes);
    }
  });

  it('gives the tab a drawing for each of its sizes, and no picture that would be squeezed', async () => {
    const html = await readFile(path.join(clientRoot, 'index.html'), 'utf8');
    const links = [...html.matchAll(/<link rel="icon" href="([^"]+)" sizes="(\d+)x\2" type="image\/png" \/>/gu)];
    expect(links.map(([, , size]) => size)).toEqual(['16', '32']);
    expect(html.match(/<link rel="icon"/gu)).toHaveLength(links.length);
    for (const [, file, size] of links) {
      const { width, height } = decodePng(await readFile(path.join(clientRoot, 'public', file!.slice(1))));
      expect([width, height]).toEqual([Number(size), Number(size)]);
    }
  });

  it('has addresses no browser has kept from the time of the old name', async () => {
    // The service worker of an older release answers these from its own copy, so new pictures need new addresses.
    const html = await readFile(path.join(clientRoot, 'index.html'), 'utf8');
    const manifest = await readFile(path.join(clientRoot, 'public/manifest.webmanifest'), 'utf8');
    const worker = await readFile(path.join(clientRoot, 'pwa-service-worker.ts'), 'utf8');
    for (const source of [html, manifest, worker]) expect(source).not.toMatch(/\/pwa\/(?:splash\/|icons\/(?:apple|favicon))/u);
    // An installed app is recognised by its id; with another one it would be a second app beside the first.
    expect(JSON.parse(manifest)).toMatchObject({ id: '/', start_url: '/', scope: '/' });
    const kept = [...worker.matchAll(/'(\/pwa\/[^']+\.png)'/gu)].map(match => match[1]!);
    expect(kept.length).toBeGreaterThan(0);
    for (const file of kept) await access(path.join(clientRoot, 'public', file.slice(1)));
  });
});
