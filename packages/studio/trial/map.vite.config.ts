import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig } from 'vite';

/**
 * The map editor of Cellar Studio on a map from a file, without a world: nothing it does can go live.
 *   STUDIO_TRIAL_MAP=/path/to/map.json STUDIO_TRIAL_ART=/path/to/packages/assets/generated npx vite --config packages/studio/trial/map.vite.config.ts
 * then open http://127.0.0.1:5193/trial/map.html (with ?regions the first painting of the named regions is on it).
 */
const art = process.env['STUDIO_TRIAL_ART'], map = process.env['STUDIO_TRIAL_MAP'];
if (!map || !existsSync(map)) throw new Error('studio_trial_needs_a_map');
export default defineConfig({
  root: new URL('..', import.meta.url).pathname, envDir: false, publicDir: art ? '../ui/public' : 'public', cacheDir: new URL('../node_modules/.vite-map', import.meta.url).pathname,
  plugins: [{ name: 'orchard-map-trial', configureServer(server) {
    const files: Readonly<Record<string, string>> = { '/trial-map.json': map, '/trial-regions.json': new URL('../../../scripts/map-regions/regions.json', import.meta.url).pathname };
    server.middlewares.use((request, response, next) => { const file = files[(request.url ?? '').split('?')[0]!]; if (!file) { next(); return; } response.setHeader('Content-Type', 'application/json'); response.end(readFileSync(file)); });
    if (art) server.middlewares.use('/generated', (request, response, next) => { const file = join(art, normalize(`/${(request.url ?? '').split('?')[0]}`)); if (!existsSync(file)) { next(); return; } response.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'image/png'); createReadStream(file).pipe(response); });
  } }],
  server: { host: '127.0.0.1', port: Number(process.env['STUDIO_TRIAL_PORT'] ?? 5193), strictPort: true, hmr: false },
});
