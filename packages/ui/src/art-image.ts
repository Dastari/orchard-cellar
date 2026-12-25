import { assetRequestQueue } from './asset-request-queue.js';
import { loadHtmlImage } from './html-image.js';

/** How long each try may take. A slow line gets its page on the second try, which starts the download again, so it must be longer. */
const LIMITS = [15_000, 45_000] as const;
const PAUSE_MS = 1_000;
const pause = (milliseconds: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, milliseconds); });

/** Loads a picture of the art atlas, and asks once more when it does not come. Its place in the queue is free between the two tries.
 * `later`: other art goes first. */
export async function loadArtImage(url: string, description: string, later = false): Promise<HTMLImageElement> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await assetRequestQueue.run(() => loadHtmlImage(url, description, LIMITS[attempt]), later); }
    catch (error) {
      if (attempt >= LIMITS.length - 1) throw error;
      await pause(PAUSE_MS);
    }
  }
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
