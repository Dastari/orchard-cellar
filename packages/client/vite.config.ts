import { developerBuild } from './developer-build.js';
import { shippedContent } from './shipped-content.js';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { CHUNK_RUNTIME_ACTIVATION_ENV, CHUNK_RUNTIME_PREVIEW_BUILD_MODE, chunkRuntimeBuildAudit, clientBuildOutDir } from './src/chunk-shadow-build-gate.js';
import clientPackage from './package.json' with { type: 'json' };
import releasePackage from '../../package.json' with { type: 'json' };
import { createPwaServiceWorker } from './pwa-service-worker.js';
import { hashedFileServing } from './hashed-file-serving.js';
import { worldChunkServing } from './world-chunk-serving.js';
import { WORLD_CODE } from './src/fetch-ahead.js';

export function developmentCsp(html: string): string {
  const withViteStyles = html.replace(
    "style-src 'self';",
    "style-src 'self' 'unsafe-inline';",
  );
  const withViteWorker = withViteStyles.includes("worker-src 'self';")
    ? withViteStyles.replace("worker-src 'self';", "worker-src 'self' blob:;")
    : withViteStyles.replace("script-src ", "worker-src 'self' blob:; script-src ");
  return withViteWorker;
}

export const clientProxy = {
  '/v1': { target: 'http://127.0.0.1:3000', ws: true },
};

export const clientListenOptions = {
  port: 5173,
  strictPort: true,
  allowedHosts: ['development.tail7a58a6.ts.net', 'orchard.tail7a58a6.ts.net', 'orchard.dastari.net'],
};

/** Check emitted chunks, including dynamic imports, so shared barrel changes
 * cannot silently ship the Studio workbench in the independent game build. */
export function clientStudioBoundary(): Plugin {
  return {
    name: 'orchard-client-studio-boundary',
    apply: 'build',
    generateBundle(_options, bundle) {
      const forbidden = [...new Set(Object.values(bundle)
        .flatMap(output => output.type === 'chunk' ? output.moduleIds : [])
        .map(id => id.replaceAll('\\', '/').split('?')[0]!)
        .filter(id => {
          if (/\/packages\/studio\/src\//.test(id) || id.endsWith('/packages/client/src/developer-mode.ts')) return true;
          if (/\/packages\/ui\/src\/(?:studio-entry\.ts|studio\/spatial-art\.ts)$/.test(id)) return true;
          const kit = id.match(/\/packages\/ui\/src\/kit\/(.+)$/)?.[1];
          if (kit === undefined) return false;
          // Production imports concrete shared components, never the Studio/lab
          // barrels or their authored demo models. Check every emitted chunk.
          if (/^(?:lab\/|index\.ts$)/.test(kit) || /\.test\.ts$/.test(kit)) return true;
          if (/^(?:components\/(?:index|workbench|frame-designer|game-surface|layer-inspector|layer-row|schema-form|reference-picker)|runtime\/(?:frame-designer|recording-canvas))\.ts$/.test(kit)) return true;
          return kit !== 'tokens.ts' && !/^(?:camp|components|deed|delve|runtime|layout|skin)\//.test(kit);
        }))].sort();
      if (forbidden.length > 0) {
        this.error(`Studio modules leaked into the game build. Keep @orchard/ui/studio imports in Studio:\n${forbidden.join('\n')}`);
      }
    },
  };
}

/** Everything `main.ts` imports before it knows the account. */
export const START_MODULES = /vite\/preload-helper|\/packages\/(?:auth\/src\/|client\/src\/(?:camp-session|client-error-reporter|pwa|startup-session)\.ts$|engine\/src\/(?:gateway-handoff|loading-screen)\.ts$|sim\/src\/(?:account-characters|game-name|stored-appearance)\.ts$|ui\/src\/pwa-update\.ts$)/;

/** Every visit needs these next. The page fetches and compiles them at once, beside the sign-in check, and runs them later.
 * The camp is the first picture anybody sees, so the big files let it and its pictures go first. */
export const PRELOADED_CHUNKS = ['camp', 'simulation', 'spacetime-runtime', 'world-bindings', 'client-network', 'canvas-rendering'] as const;
export function preloadedChunks(): Plugin {
  return {
    name: 'orchard-preloaded-chunks',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler(html, { bundle }) {
      const files = Object.values(bundle ?? {}).flatMap(output => output.type === 'chunk' ? [output] : []);
      return PRELOADED_CHUNKS.map(name => {
        const chunk = files.find(file => file.name === name && !file.isDynamicEntry) ?? files.find(file => file.name === name);
        if (chunk === undefined) throw new Error(`No ${name} chunk to preload`);
        return { tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${chunk.fileName}`, ...(name !== 'camp' && { fetchpriority: 'low' }) }, injectTo: 'head' as const };
      }).filter(({ attrs }) => !html.includes(attrs.href));
    } },
  };
}

/** The files with the code of the world that the page does not fetch at once. It only names them; the camp fetches them when its
 * own pictures are there (`fetch-ahead.ts`). */
export function worldCode(): Plugin {
  return {
    name: 'orchard-world-code',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler(html, { bundle }) {
      const files = Object.values(bundle ?? {}).flatMap(output => output.type === 'chunk' ? [output] : []);
      const world = files.find(file => file.facadeModuleId?.endsWith('/src/overworld-main.ts'));
      if (world === undefined) throw new Error('No code of the world to name');
      const wanted = [world.fileName];
      for (const name of wanted) for (const next of files.find(file => file.fileName === name)?.imports ?? []) if (!wanted.includes(next)) wanted.push(next);
      const later = wanted.map(name => `/${name}`).filter(href => !html.includes(href));
      return [{ tag: 'meta', attrs: { name: WORLD_CODE, content: later.join(' ') }, injectTo: 'head' as const }];
    } },
  };
}

// The private editor trial must never inherit the normal development proxy to port 3000.
export function trialProxy(env: Record<string, string | undefined>) {
  const port = Number(env.ORCHARD_TRIAL_WORLD_PORT);
  if (!Number.isInteger(port) || port <= 3000 || port > 65535 || env.VITE_SPACETIMEDB_URI
    || env.VITE_OIDC_CLIENT_ID || env.VITE_ENABLE_LOCAL_PROFILES !== 'true'
    || !/^orchard-cellar-dev-[a-z0-9-]+$/u.test(env.VITE_SPACETIMEDB_DATABASE ?? '')) {
    throw new Error('private_developer_world_required');
  }
  return { '/v1': { target: `http://127.0.0.1:${port}`, ws: true } };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '../..', ['VITE_', 'ORCHARD_TRIAL_']);
  const trial = command === 'serve' && env.VITE_DEVELOPER_MODE === 'talk';
  const chunkMode = env.VITE_CHUNK_RUNTIME_MODE;
  // Every build except the named preview mode is a production build: `on` needs the
  // reviewed activation release (see chunk-shadow-build-gate.ts). Dev servers may run `on`.
  const chunkBuildOptions = {
    production: command === 'build' && mode !== CHUNK_RUNTIME_PREVIEW_BUILD_MODE,
    activationRelease: process.env[CHUNK_RUNTIME_ACTIVATION_ENV],
  };
  chunkRuntimeBuildAudit(chunkMode, [], chunkBuildOptions);
  const pwaBuildId = `${clientPackage.version}-${Date.now().toString(36)}`;
  return ({
  envDir: '../..',
  ...(trial ? { resolve: { alias: {
    ...(env.VITE_DEVELOPER_MAP === 'true' ? {
      '/__private-tools/map.js': fileURLToPath(new URL('../studio/src/embedded/map.ts', import.meta.url)),
    } : {}),
    '/__private-tools/talk.js': fileURLToPath(new URL('../studio/src/embedded/talk.ts', import.meta.url)),
  } } } : {}),
  define: {
    // Players see the number of the release, the one the changelog and the wiki use.
    'import.meta.env.VITE_CLIENT_VERSION': JSON.stringify(releasePackage.version),
    'import.meta.env.VITE_PWA_BUILD_ID': JSON.stringify(pwaBuildId),
    // Static world S6: the game downloads atlas packs by need, never the consolidated atlas
    // (Studio's build does not set this). VITE_ATLAS_PACK_DELIVERY=0 builds the old delivery.
    'import.meta.env.VITE_ATLAS_PACK_DELIVERY': JSON.stringify(process.env['VITE_ATLAS_PACK_DELIVERY'] === '0' ? '0' : '1'),
  },
  // The browser SDK is already distributed as ESM. Serving it directly also
  // avoids invalidating the running game when Vite rotates its optimized-dep
  // generation after bindings or workspace packages change.
  optimizeDeps: {
    exclude: ['spacetimedb'],
    include: ['base64-js', 'safe-stable-stringify'],
  },
  plugins: [
    clientStudioBoundary(),
    preloadedChunks(), worldCode(),
    developerBuild(pwaBuildId),
    shippedContent(),
    // /world/<space>/<hash>.bin from ORCHARD_WORLD_CHUNK_DIR (never dist): see ops/orchard-runtime/README.md.
    worldChunkServing(),
    hashedFileServing(),
    { name: 'orchard-chunk-runtime-audit', apply: 'build', generateBundle(_options, bundle) {
      // Modules that render code: a module reached only through a barrel whose exports are all
      // tree-shaken ships nothing (rolldown still lists it, with renderedLength 0). Static world S6.
      const audit = chunkRuntimeBuildAudit(chunkMode, Object.values(bundle).flatMap(output => output.type === 'chunk'
        ? output.moduleIds.filter(id => (output.modules[id]?.renderedLength ?? 1) > 0) : []), chunkBuildOptions);
      this.emitFile({type:'asset',fileName:'chunk-runtime-audit.json',source:JSON.stringify(audit)});
    } },
    ...(command === 'serve' ? [{
      name: 'orchard-development-csp',
      transformIndexHtml: developmentCsp,
    }] : []),
    ...(command === 'build' ? [{
      name: 'orchard-pwa-service-worker',
      generateBundle(this: { emitFile: (asset: { type: 'asset'; fileName: string; source: string }) => void }) {
        this.emitFile({ type: 'asset', fileName: 'service-worker.js', source: createPwaServiceWorker(pwaBuildId) });
      },
    }] : []),
  ],
  server: {
    ...clientListenOptions,
    ...(trial ? { host: '127.0.0.1', proxy: trialProxy(env) } : { proxy: clientProxy }),
  },
  preview: {
    ...clientListenOptions,
    proxy: clientProxy,
  },
  build: {
    // The preview mode never writes (or, under a default `vite preview`, serves) `dist`.
    outDir: clientBuildOutDir(mode),
    emptyOutDir: true,
    chunkSizeWarningLimit: 250,
    rolldownOptions: {
      input: 'index.html',
      output: {
        codeSplitting: {
          minSize: 10_000,
          groups: [
            // What the page needs to ask who is there: `main.ts` and all it imports. The rest is on its way meanwhile (PRELOADED_CHUNKS).
            // scripts/check-client-build-chunks.ts refuses a build whose first file waits for a big one.
            { name: 'start', minSize: 0, includeDependenciesRecursively: false, test: START_MODULES },
            // The first picture: the camp and all it reaches, without any of the game's content. The slots of a character come later.
            { name: 'camp', test: /packages\/ui\/src\/kit\/camp\/(?!slots\.ts$)/ },
            {
              name: 'spacetime-runtime',
              test: /node_modules\/(?:spacetimedb|safe-stable-stringify|base64-js)\//,
            },
            { name: 'webgl-world', includeDependenciesRecursively: false, test: /packages\/engine\/src\/webgl\/(?!hooks\.ts$)/ },
            { name: 'world-bindings', test: /packages\/world-bindings\/src\// },
            { name: 'simulation', test: /packages\/sim\/src\// },
            { name: 'client-network', test: /packages\/client\/src\/net\// },
            // Fetched when a player comes near a delve (delve-gate.ts) or takes a deed in the hand (farm-deed-gate.ts), never with the game. Both write with the same letters.
            { name: 'title-letters', minSize: 0, includeDependenciesRecursively: false, test: /packages\/ui\/src\/kit\/delve\/title-face\.ts$/ },
            { name: 'deed', includeDependenciesRecursively: false, test: /packages\/ui\/src\/kit\/deed\// },
            { name: 'delve', includeDependenciesRecursively: false, test: /packages\/ui\/src\/kit\/delve\// },
            {
              name: 'game-ui',
              test: /packages\/ui\/src\/(?!(?:assets|pixel-ui|sprite)\.ts$)/,
            },
            {
              name: 'canvas-rendering',
              test: /packages\/(?:engine\/src\/(?!(?:(?:display|editor-terrain|loading-screen|terrain-inspector)\.ts$|webgl\/(?!hooks\.ts$)))|ui\/src\/(?:assets|pixel-ui|sprite)\.ts$)/,
            },
          ],
        },
      },
    },
  },
  });
});
