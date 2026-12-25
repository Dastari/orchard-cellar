import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

/** Which file holds which pixels, from one atlas build to the next. */
export interface PageMemory {
  /** The folder the pages are taken from. */
  readonly pages: URL;
  /** The compressed picture of these pixels when an earlier build made it and it is still whole. */
  recall(digest: string): Promise<{ readonly filename: string; readonly png: Buffer } | null>;
  remember(digest: string, filename: string): void;
  save(): Promise<void>;
}

/** A page is taken over only when the same compressor wrote it, so a build that reuses pages and a build from nothing
 * give the same file names. */
function compressor(): string {
  return createHash('sha256').update(readFileSync(new URL('./png.ts', import.meta.url)))
    .update(process.versions.zlib).digest('hex');
}

/** `pages` is the folder of the earlier build, `index` the list this class keeps of it. */
export function pageMemory(pages: URL, index: URL): PageMemory {
  const writer = compressor();
  const known = (async (): Promise<Readonly<Record<string, string>>> => {
    try {
      const saved = JSON.parse(await readFile(index, 'utf8')) as { writer?: string; pages?: Record<string, string> };
      return saved.writer === writer ? saved.pages ?? {} : {};
    } catch {
      return {}; // The first build, or a list that was cut off: everything is compressed again.
    }
  })();
  const used = new Map<string, string>();
  return {
    pages,
    async recall(digest) {
      const filename = (await known)[digest];
      if (filename === undefined || !/^atlas-[0-9a-f]{64}\.png$/.test(filename)) return null;
      const png = await readFile(new URL(filename, pages)).catch(() => null);
      if (png === null || filename !== `atlas-${createHash('sha256').update(png).digest('hex')}.png`) return null;
      return { filename, png };
    },
    remember(digest, filename) { used.set(digest, filename); },
    async save() {
      await writeFile(index, JSON.stringify({ writer, pages: Object.fromEntries([...used].sort()) }));
    },
  };
}
