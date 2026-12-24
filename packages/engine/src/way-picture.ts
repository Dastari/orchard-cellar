import { waySample } from '@orchard/terrain-painter';
import { markCanvasRevision } from './webgl/hooks.js';

/** A small piece of a made way on ash, wide x tall tiles of 32 px, for the picture of its brush. No tile can show it: its painter draws it. */
export function wayPicture(name: string, wide: number, tall: number): HTMLCanvasElement | null {
  const { width, height, data } = waySample(name, wide, tall), canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d'); if (context === null) return null;
  const image = context.createImageData(width, height); image.data.set(data); context.putImageData(image, 0, 0); markCanvasRevision(canvas);
  return canvas;
}
