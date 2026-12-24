import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { build, type Plugin } from 'vite';

/** An independent graph keeps editor dependencies out of the shared game chunks,
 * the HTML preload list and the app shell. Never copy Studio's public directory. */
export function developerBuild(release: string): Plugin {
  return {
    name: 'orchard-developer-build',
    apply: 'build',
    async writeBundle(options) {
      if (!options.dir) throw new Error('missing_client_build_directory');
      await build({
        configFile: false,
        publicDir: false,
        envFile: false,
        base: './',
        worker: { format: 'es' },
        build: {
          outDir: resolve(options.dir, 'developer', release),
          emptyOutDir: false,
          rolldownOptions: {
            input: fileURLToPath(new URL('../../scripts/developer-mode-entry.ts', import.meta.url)),
            preserveEntrySignatures: 'strict',
            output: { entryFileNames: 'frame.js', format: 'es' },
          },
        },
      });
    },
  };
}
