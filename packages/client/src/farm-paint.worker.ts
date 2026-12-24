import { farmPainter, type FarmPainter, type FarmPainting, type FarmPaintLand, type FarmPaintLayer } from './farm-paint.js';
import { FarmPictureStore } from './farm-picture-store.js';
import type { TerrainPicturePiece } from '@orchard/sim/terrain-pictures';

export type FarmPaintOrder =
  | { readonly kind: 'land'; readonly land: FarmPaintLand }
  | { readonly kind: 'paint'; readonly job: number; readonly layer: FarmPaintLayer; readonly squareX: number; readonly squareY: number };
/** `picture` is null where nothing is to paint, and after a failure: the square then keeps its tiles. */
export interface FarmPaintAnswer { readonly job: number; readonly picture: { readonly pieces: readonly TerrainPicturePiece[]; readonly image: ImageBitmap } | null; readonly error?: string }

const store = new FarmPictureStore(globalThis.caches);
const NOTHING: FarmPainting = { pieces: [], width: 0, height: 0, data: new Uint8ClampedArray() };
let painter: FarmPainter | null = null;
const answer = (message: FarmPaintAnswer, transfer: Transferable[] = []): void => { postMessage(message, { transfer }); };

/** A picture that was finished before, or a new one. */
async function pictureOf(by: FarmPainter, layer: FarmPaintLayer, squareX: number, squareY: number): Promise<FarmPainting | null> {
  const name = by.name(layer, squareX, squareY);
  if (name === null) return null;
  const kept = await store.read(name);
  if (kept !== null) return kept;
  // Walls take colours from the ground around them, which another worker may have painted already.
  if (layer === 'wall') await Promise.all(by.groundsMissing(squareX, squareY).map(async ([x, y]) => {
    const ground = by.name('ground', x, y), painting = ground && await store.read(ground);
    if (painting) by.know(x, y, painting);
  }));
  const painting = by.paint(layer, squareX, squareY);
  // That there is nothing in a square is worth keeping too: it took as long to find out.
  void store.write(name, painting ?? NOTHING);
  return painting;
}

onmessage = async ({ data: order }: MessageEvent<FarmPaintOrder>): Promise<void> => {
  if (order.kind === 'land') { painter = farmPainter(order.land); return; }
  const { job, layer, squareX, squareY } = order;
  try {
    const painted = painter && await pictureOf(painter, layer, squareX, squareY);
    if (painted === null || painted.pieces.length === 0) { answer({ job, picture: null }); return; }
    // Colours exactly as painted, whatever the screen's profile.
    const image = await createImageBitmap(new ImageData(new Uint8ClampedArray(painted.data), painted.width, painted.height), { colorSpaceConversion: 'none' });
    answer({ job, picture: { pieces: painted.pieces, image } }, [image]);
  } catch (error) { answer({ job, picture: null, error: error instanceof Error ? error.message : String(error) }); }
};
