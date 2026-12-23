import { defineConfig } from 'vite';
import { developmentCsp, studioProxy } from '../vite.config.js';

/**
 * Cellar Studio against a throwaway world on this machine (scripts/travel-world.sh), never the live one.
 *   STUDIO_TRIAL_WORLD=http://127.0.0.1:3491 STUDIO_TRIAL_CLIENT=http://127.0.0.1:4491 npx vite --config packages/studio/trial/vite.config.ts
 */
const world = process.env['STUDIO_TRIAL_WORLD'] ?? 'http://127.0.0.1:3491';
const client = process.env['STUDIO_TRIAL_CLIENT'] ?? 'http://127.0.0.1:4491';
for (const target of [world, client]) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/u.test(target) || /:(?:3000|5173|5174)$/u.test(target)) throw new Error('studio_trial_needs_a_throwaway_world');
}

export default defineConfig({
  root: new URL('..', import.meta.url).pathname,
  envDir: false,
  publicDir: 'public',
  define: {
    'import.meta.env.VITE_ENABLE_LOCAL_PROFILES': JSON.stringify('true'),
    'import.meta.env.VITE_SPACETIMEDB_DATABASE': JSON.stringify(process.env['STUDIO_TRIAL_DATABASE'] ?? 'orchard-chunk-soak-travel'),
  },
  plugins: [{ name: 'orchard-studio-trial-csp', transformIndexHtml: developmentCsp }],
  cacheDir: new URL('../node_modules/.vite-trial', import.meta.url).pathname,
  server: {
    host: '127.0.0.1', port: Number(process.env['STUDIO_TRIAL_PORT'] ?? 5191), strictPort: true, hmr: false,
    proxy: {
      '/v1': { target: world, ws: true },
      '/game/atlas.packs.json': { ...studioProxy['/game/atlas.packs.json'], target: client },
      '/game/world/': { ...studioProxy['/game/world/'], target: client },
    },
  },
});
