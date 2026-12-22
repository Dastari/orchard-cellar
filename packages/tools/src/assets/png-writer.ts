import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { encodePngAsync } from './png.js';
import { contentAddressedFilename } from './semantic-packs.js';

/** Bands waiting for the thread pool. Each can hold several MiB, so the painter waits when this many are queued. */
const QUEUE_LIMIT = 8;

/** Writes content-addressed atlas pages. Compression is most of an atlas build: it runs on the thread pool, and equal
 * pixels (a page that no season recolours, a page of both atlas modes) are compressed once. */
export class PngWriter {
  private readonly files = new Map<string, Promise<string>>();
  private readonly queued = new Set<Promise<void>>();

  constructor(private readonly root: URL) {}

  /** The file name of these pixels. The pixels are copied before this returns. */
  write(width: number, height: number, rgba: Uint8Array): Promise<string> {
    const digest = createHash('sha256').update(`${width}:${height}:`).update(rgba).digest('hex');
    let file = this.files.get(digest);
    if (file === undefined) {
      file = encodePngAsync(width, height, rgba).then(async (png) => {
        const filename = contentAddressedFilename('atlas', png);
        await writeFile(new URL(filename, this.root), png);
        return filename;
      });
      this.files.set(digest, file);
    }
    return file;
  }

  /** Writes later and reports the name; resolves as soon as the queue has room. */
  async queue(width: number, height: number, rgba: Uint8Array, named: (filename: string) => void): Promise<void> {
    const job: Promise<void> = this.write(width, height, rgba).then(named).finally(() => this.queued.delete(job));
    this.queued.add(job);
    if (this.queued.size >= QUEUE_LIMIT) await Promise.race(this.queued);
  }

  async settle(): Promise<void> {
    await Promise.all(this.queued);
  }
}
