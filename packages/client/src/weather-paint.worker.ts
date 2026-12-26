import { paintCloud, paintPuddles, paintWetGround, paintWetRoof, type HouseRoofOrder, type Painted, type Puddle } from '@orchard/engine/weather-paint';

/** Works out the pictures of the weather beside the game, so that no frame waits for them (engine: weather-paint.ts). */
export type WeatherPaintOrder = { readonly job: number } & (
  | { readonly kind: 'ground'; readonly image: ImageBitmap; readonly squareX: number; readonly squareY: number; readonly tiles: Uint8Array; readonly open: Uint8Array }
  | ({ readonly kind: 'roof'; readonly image: ImageBitmap } & HouseRoofOrder)
  | { readonly kind: 'puddles' }
  | { readonly kind: 'cloud'; readonly cloud: number });
export interface WeatherPaintAnswer { readonly job: number; readonly image: ImageBitmap | null; readonly puddles?: readonly Puddle[]; readonly landing?: readonly number[] }

let canvas: OffscreenCanvas | null = null;
/** The pixels of a picture that the game has painted. */
function pixelsOf(image: ImageBitmap): { readonly pixels: Uint8ClampedArray; readonly width: number; readonly height: number } {
  const { width, height } = image;
  canvas ??= new OffscreenCanvas(width, height);
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0); image.close();
  return { pixels: context.getImageData(0, 0, width, height).data, width, height };
}
const imaged = ({ width, height, pixels }: Painted): Promise<ImageBitmap> => createImageBitmap(new ImageData(new Uint8ClampedArray(pixels), width, height), { colorSpaceConversion: 'none', premultiplyAlpha: 'premultiply' });

async function make(order: WeatherPaintOrder): Promise<WeatherPaintAnswer> {
  const { job } = order;
  if (order.kind === 'ground') {
    const { pixels, width } = pixelsOf(order.image), made = paintWetGround({ ...order, pixels, size: width });
    return { job, image: await imaged({ width, height: width, pixels: made.pixels }), puddles: made.puddles };
  }
  if (order.kind === 'roof') { const made = paintWetRoof({ ...order, ...pixelsOf(order.image) }); return { job, image: await imaged(made), landing: made.landing }; }
  return { job, image: await imaged(order.kind === 'puddles' ? paintPuddles() : paintCloud(order.cloud)) };
}
onmessage = ({ data }: MessageEvent<WeatherPaintOrder>): void => {
  void make(data).catch((): WeatherPaintAnswer => ({ job: data.job, image: null })).then(answer => { postMessage(answer, { transfer: answer.image === null ? [] : [answer.image] }); });
};
