import { createReadStream, existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig } from 'vite';

/**
 * The quest page of Cellar Studio on the content of this checkout, without a world.
 *   STUDIO_TRIAL_ART=/path/to/packages/assets/generated npx vite --config packages/studio/trial/quests.vite.config.ts
 * then open http://127.0.0.1:5192/trial/quests.html
 */
const art = process.env['STUDIO_TRIAL_ART'];
export default defineConfig({
  root: new URL('..', import.meta.url).pathname, envDir: false, publicDir: art ? '../ui/public' : 'public', cacheDir: new URL('../node_modules/.vite-quests', import.meta.url).pathname,
  plugins: art ? [{ name: 'orchard-quest-trial-art', configureServer(server) { server.middlewares.use('/generated', (request, response, next) => { const file = join(art, normalize(`/${(request.url ?? '').split('?')[0]}`)); if (!existsSync(file)) { next(); return; } response.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'image/png'); createReadStream(file).pipe(response); }); } }] : [],
  server: { host: '127.0.0.1', port: Number(process.env['STUDIO_TRIAL_PORT'] ?? 5192), strictPort: true, hmr: false },
});
