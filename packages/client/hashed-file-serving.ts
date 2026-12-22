import { statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { WORLD_CHUNK_CACHE_CONTROL } from './world-chunk-serving.js';

/** Files whose name changes with their contents: Vite's bundles and pictures, atlas pages and atlas packs. The query is not
 * stripped and nothing is decoded, so only the exact address the game asks for matches. */
const HASHED_FILE = /^\/(?:assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css|png)|generated\/(?:atlas-[a-f0-9]{64}\.png|pack-[a-f0-9]{64}\.json))$/u;

export function isHashedFile(url: string): boolean { return HASHED_FILE.test(url); }

/** Lets browsers keep hashed files without asking about them again. The preview server answers a missing file with
 * `index.html`, which must never be kept under a file's address, so only files that exist get the header. */
export function hashedFileCaching(root: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = req.url ?? '';
    if ((req.method === 'GET' || req.method === 'HEAD') && isHashedFile(url)
      && statSync(join(root, url), { throwIfNoEntry: false })?.isFile()) {
      res.setHeader('Cache-Control', WORLD_CHUNK_CACHE_CONTROL);
    }
    next();
  };
}

/** Preview only: that is what serves the built game. The development server keeps its own rules. */
export function hashedFileServing(): Plugin {
  return {
    name: 'orchard-hashed-file-serving',
    configurePreviewServer(server) {
      server.middlewares.use(hashedFileCaching(resolve(server.config.root, server.config.build.outDir)));
    },
  };
}
