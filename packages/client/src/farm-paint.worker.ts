import { farmPainter, type FarmPaintLand, type FarmPaintLayer } from './farm-paint.js';
import type { TerrainPicturePiece } from '@orchard/sim/terrain-pictures';

export type FarmPaintOrder =
  | { readonly kind: 'land'; readonly land: FarmPaintLand }
  | { readonly kind: 'paint'; readonly job: number; readonly layer: FarmPaintLayer; readonly squareX: number; readonly squareY: number };
/** `picture` is null where nothing is to paint, and after a failure: the square then keeps its tiles. */
export interface FarmPaintAnswer { readonly job: number; readonly picture: { readonly pieces: readonly TerrainPicturePiece[]; readonly image: ImageBitmap } | null; readonly error?: string }

let paint: ReturnType<typeof farmPainter> | null = null;
const answer = (message: FarmPaintAnswer, transfer: Transferable[] = []): void => { postMessage(message, { transfer }); };

onmessage = async ({ data: order }: MessageEvent<FarmPaintOrder>): Promise<void> => {
  if (order.kind === 'land') { paint = farmPainter(order.land); return; }
  const { job, layer, squareX, squareY } = order;
  try {
    const painted = paint?.(layer, squareX, squareY) ?? null;
    if (painted === null || painted.pieces.length === 0) { answer({ job, picture: null }); return; }
    // Colours exactly as painted, whatever the screen's profile.
    const image = await createImageBitmap(new ImageData(new Uint8ClampedArray(painted.data), painted.width, painted.height), { colorSpaceConversion: 'none' });
    answer({ job, picture: { pieces: painted.pieces, image } }, [image]);
  } catch (error) { answer({ job, picture: null, error: error instanceof Error ? error.message : String(error) }); }
};
