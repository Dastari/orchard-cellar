import { assetRequestQueue } from './asset-request-queue.js';
import { loadHtmlImage } from './html-image.js';

/** How long each try may take. A slow line gets its page on the second try, which starts the download again, so it must be longer. */
const LIMITS = [15_000, 45_000] as const;
const PAUSE_MS = 1_000;
const pause = (milliseconds: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, milliseconds); });

/** Asks for art, and once more when it does not come. Its place in the queue is free between the two tries. */
async function askTwice<T>(ask: (limitMs: number) => Promise<T>, later = false): Promise<T> {
  for (const limit of LIMITS.slice(0, -1)) {
    try { return await assetRequestQueue.run(() => ask(limit), later); }
    catch { await pause(PAUSE_MS); }
  }
  return await assetRequestQueue.run(() => ask(LIMITS.at(-1)!), later);
}

/** Loads a picture of the art atlas. `later`: other art goes first. */
export function loadArtImage(url: string, description: string, later = false): Promise<HTMLImageElement> {
  return askTwice(limit => loadHtmlImage(url, description, limit), later);
}

/** Loads a list of the art, or a file of it that is no picture. `read` must finish with the answer: the limit holds for its body too.
 * Without a limit one answer that never comes keeps its place in the queue, and everything the list names stays away until the page is loaded anew. */
export function loadArtFile<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  return askTwice(async limit => await read(await fetch(url, { signal: AbortSignal.timeout(limit) })));
}

const WAITS_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000] as const;
/** Goes on asking for something that failed, with longer and longer waits, until it comes. */
export async function askAgain<T>(load: () => Promise<T>, still: () => boolean, waits: readonly number[] = WAITS_MS): Promise<T | undefined> {
  for (const wait of waits) {
    await pause(wait);
    if (!still()) return undefined;
    try { return await load(); } catch { /* The next wait is longer. */ }
  }
  return undefined;
}
