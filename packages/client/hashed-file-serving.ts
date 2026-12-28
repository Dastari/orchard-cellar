import { statSync, type Stats } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import type { Plugin } from 'vite';
import { acceptedEncodings, appendVary, WORLD_CHUNK_CACHE_CONTROL } from './world-chunk-serving.js';

/** Files whose name changes with their contents: Vite's bundles and pictures, atlas pages and atlas packs. The query is not
 * stripped and nothing is decoded, so only the exact address the game asks for matches. */
const HASHED_FILE = /^\/(?:assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css|png)|generated\/(?:atlas-[a-f0-9]{64}\.png|pack-[a-f0-9]{64}\.json))$/u;

export function isHashedFile(url: string): boolean { return HASHED_FILE.test(url); }

// Only releaseFile()'s query on these fixed paths. Never use the build id as a file name or cache key.
const ART_INDEXES = new Set(['/generated/atlas.packs.json', '/generated/atlas.detail.json', '/generated/atlas.packs-detail.json', '/generated/wardrobe.json']);

function fileVersion(stats: Stats): string {
  return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}`;
}

const COMPRESSED_TYPES: Readonly<Record<string, string>> = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
/** Far more than one release needs; past it the server compresses while sending, as it does for every other file. */
const COMPRESSED_BYTES = 64 * 1024 * 1024;
const compress = promisify(brotliCompress);

/** The built files in their smallest form, kept in memory. The best compression takes seconds for a large bundle, so it is
 * done once for each file, one after the other and beside the serving. Whoever asks before it is done gets the usual file. */
export class CompressedFiles {
  readonly #ready = new Map<string, Buffer>();
  readonly #asked = new Map<string, string>();
  #bytes = 0;
  #work: Promise<void> = Promise.resolve();

  constructor(private readonly root: string) {}

  /** Everything the game may ask for: the code first, then the picture lists. */
  async prepareAll(): Promise<void> {
    for (const folder of ['assets', 'generated']) {
      for (const name of await readdir(join(this.root, folder)).catch(() => [])) {
        const path = `/${folder}/${name}`;
        if (isHashedFile(path)) this.get(path);
        else if (ART_INDEXES.has(path)) {
          const stats = statSync(join(this.root, path), { throwIfNoEntry: false });
          if (stats?.isFile()) this.get(path, fileVersion(stats));
        }
      }
    }
    await this.#work;
  }

  /** If a release replaces an index under a running server, leave it to Vite until restart. */
  get(url: string, version = ''): Buffer | null {
    if (!this.#asked.has(url) && COMPRESSED_TYPES[extname(url)] !== undefined) {
      this.#asked.set(url, version);
      this.#work = this.#work.then(async () => {
        if (this.#bytes >= COMPRESSED_BYTES) return;
        const file = await readFile(join(this.root, url));
        const small = await compress(file, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: file.length } });
        if (small.length >= file.length) return;
        this.#ready.set(url, small);
        this.#bytes += small.length;
      }).catch(() => undefined);
    }
    return this.#asked.get(url) === version ? this.#ready.get(url) ?? null : null;
  }
}

/** Lets browsers keep hashed files without asking about them again. The preview server answers a missing file with
 * `index.html`, which must never be kept under a file's address, so only files that exist get the header. */
export function hashedFileCaching(root: string, compressed: CompressedFiles | null = null) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = req.url ?? '';
    const path = url.replace(/\?build=[^&?#]+$/u, '');
    const index = path !== url && ART_INDEXES.has(path);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || (!index && !isHashedFile(url))) { next(); return; }
    const stats = statSync(join(root, path), { throwIfNoEntry: false });
    if (!stats?.isFile()) { next(); return; }
    if (!index) res.setHeader('Cache-Control', WORLD_CHUNK_CACHE_CONTROL);
    const type = COMPRESSED_TYPES[extname(path)];
    if (compressed === null || type === undefined) { next(); return; }
    appendVary(res, 'Accept-Encoding');
    // Let Vite validate conditional requests against the same weak tag it sends for uncompressed files.
    if (req.headers.range !== undefined || acceptedEncodings(req.headers['accept-encoding'])[0] !== 'br'
      || (index && req.headers['if-none-match'] !== undefined)) { next(); return; }
    const small = compressed.get(path, index ? fileVersion(stats) : '');
    if (small === null) { next(); return; }
    if (index) {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('ETag', `W/"${stats.size}-${stats.mtime.getTime()}"`);
      res.setHeader('Last-Modified', stats.mtime.toUTCString());
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Encoding', 'br');
    res.setHeader('Content-Length', String(small.length));
    res.end(req.method === 'HEAD' ? undefined : small);
  };
}

/** Preview only: that is what serves the built game. The development server keeps its own rules. */
export function hashedFileServing(): Plugin {
  return {
    name: 'orchard-hashed-file-serving',
    configurePreviewServer(server) {
      const root = resolve(server.config.root, server.config.build.outDir), compressed = new CompressedFiles(root);
      server.middlewares.use(hashedFileCaching(root, compressed));
      void compressed.prepareAll();
    },
  };
}
