import { fileURLToPath } from 'node:url';
import { runnerImport, type Plugin } from 'vite';

/** Checks the game's own content once, here, and gives the game its `contentHash`. A browser then does not check the same
 * files again at every start. Content that is not valid does not build. */
export function shippedContent(): Plugin {
  return {
    name: 'orchard-shipped-content',
    apply: 'build',
    async config() {
      const file = fileURLToPath(new URL('../sim/src/content/bootstrap-registry.ts', import.meta.url));
      const { module } = await runnerImport<typeof import('../sim/src/content/bootstrap-registry.js')>(file, { configFile: false, logLevel: 'error' });
      return { define: { __SHIPPED_CONTENT_HASH__: JSON.stringify(module.bootstrapContentRegistry().contentHash) } };
    },
  };
}
