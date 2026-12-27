/**
 * New pictures on their way to the graphics card.
 *
 * Unpacking a sheet and handing it over takes about two milliseconds, and arriving somewhere brings twenty at once. Drawn
 * at once they would all go over in one long frame. So a sheet that has just come is offered here first, the world pass
 * takes a few in each frame, and only then does the sheet count as loaded.
 */
export type ArtHandover = (image: CanvasImageSource, done: () => void) => void;
/** A page in the background draws no frames; its art must not wait for ever. */
const LONGEST_WAIT_MS = 3_000;
let handover: ArtHandover | undefined;

/** The world pass takes pictures from now on. Returns how to stop that. */
export function takeArt(next: ArtHandover): () => void {
  handover = next;
  return () => { if (handover === next) handover = undefined; };
}
/** Calls `ready` when the picture can be drawn without a delay: at once when nobody takes pictures. */
export function handOverArt(image: CanvasImageSource, ready: () => void): void {
  if (handover === undefined) { ready(); return; }
  let waits = true;
  const done = (): void => { if (!waits) return; waits = false; clearTimeout(late); ready(); };
  const late = setTimeout(done, LONGEST_WAIT_MS);
  handover(image, done);
}
