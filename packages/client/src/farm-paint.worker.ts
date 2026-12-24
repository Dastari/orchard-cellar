import { farmPainter, type FarmPainter, type FarmPainting, type FarmPaintLand, type FarmPaintLayer, type FarmSheet } from './farm-paint.js';
import { FarmPictureStore } from './farm-picture-store.js';
import { farmTrees } from './farm-trees.js';

export type FarmPaintOrder =
  | { readonly kind: 'land'; readonly land: FarmPaintLand }
  | { readonly kind: 'paint'; readonly job: number; readonly layer: FarmPaintLayer; readonly squareX: number; readonly squareY: number };
type Made<Sheet> = Sheet extends FarmSheet ? Omit<Sheet, 'data'> & { readonly image: ImageBitmap } : Sheet;
export type FarmMadeSheet = Made<FarmSheet>;
export interface FarmMade extends Omit<FarmPainting, 'sheets'> { readonly sheets: readonly (FarmMadeSheet | { readonly roof: string })[] }
/** `picture` is null where nothing is to paint, and after a failure: the square then keeps its tiles. `roofs`: closed roofs of forests that were not sent for this land yet. */
export interface FarmPaintAnswer { readonly job: number; readonly picture: FarmMade | null; readonly roofs?: readonly (FarmMadeSheet & { readonly roof: string })[]; readonly error?: string }

const store = new FarmPictureStore(globalThis.caches);
const NOTHING: FarmPainting = { painter: '', pieces: [], sheets: [] };
let painter: FarmPainter | null = null, planted: Promise<void> | null = null;
const sent = new Set<string>();
const answer = (message: FarmPaintAnswer, transfer: Transferable[] = []): void => { postMessage(message, { transfer }); };

const plant = (by: FarmPainter): Promise<void> => planted ??= Promise.all(by.treesMissing().map(async kind => { by.plant(kind, await farmTrees(kind)); })).then(() => {});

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
  if (layer === 'wood') await plant(by);
  const painting = by.paint(layer, squareX, squareY);
  // That there is nothing in a square is worth keeping too: it took as long to find out.
  void store.write(name, painting ?? NOTHING);
  return painting;
}
/** Colours exactly as painted, whatever the screen's profile. */
const imaged = async ({ data, ...sheet }: FarmSheet): Promise<FarmMadeSheet> => ({ ...sheet, image: await createImageBitmap(new ImageData(new Uint8ClampedArray(data), sheet.width, sheet.height), { colorSpaceConversion: 'none' }) });

onmessage = async ({ data: order }: MessageEvent<FarmPaintOrder>): Promise<void> => {
  if (order.kind === 'land') { painter = farmPainter(order.land); planted = null; sent.clear(); return; }
  const { job, layer, squareX, squareY } = order, by = painter;
  try {
    const painted = by && await pictureOf(by, layer, squareX, squareY);
    if (by === null || painted === null || painted.pieces.length === 0) { answer({ job, picture: null }); return; }
    const sheets = await Promise.all(painted.sheets.map(sheet => 'roof' in sheet ? sheet : imaged(sheet))), roofs: (FarmMadeSheet & { readonly roof: string })[] = [];
    for (const sheet of painted.sheets) if ('roof' in sheet && !sent.has(sheet.roof)) {
      await plant(by);
      roofs.push({ ...await imaged(by.roof(sheet.roof)), roof: sheet.roof });
      if (by === painter) sent.add(sheet.roof);
    }
    answer({ job, picture: { ...painted, sheets }, ...(roofs.length === 0 ? {} : { roofs }) }, [...sheets.flatMap(sheet => 'image' in sheet ? [sheet.image] : []), ...roofs.map(({ image }) => image)]);
  } catch (error) { answer({ job, picture: null, error: error instanceof Error ? error.message : String(error) }); }
};
