import { deriveArtDetail } from './art-density.js';
import type { UiRect } from './geometry.js';

const atlasFrameImageCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();

function copyRect(image: CanvasImageSource, source: UiRect): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width));
  canvas.height = Math.max(1, Math.round(source.height));
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Copy native source pixels once before scaling, so atlas neighbours cannot
 * leak across the crop edge. The image identity owns the cache lifetime. */
export function isolatedAtlasFrameImage(image: CanvasImageSource, source: UiRect): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const imageKey = image as object;
  let imageTiles = atlasFrameImageCache.get(imageKey);
  if (imageTiles === undefined) {
    imageTiles = new Map();
    atlasFrameImageCache.set(imageKey, imageTiles);
  }
  const key = `${source.x}:${source.y}:${source.width}:${source.height}`;
  const cached = imageTiles.get(key);
  if (cached !== undefined) return cached;
  const canvas = copyRect(image, source);
  if (canvas === null) return null;
  deriveArtDetail(canvas, image, source, (page, rect) => {
    const copy = copyRect(page, rect);
    if (copy === null) throw new Error('No canvas to copy the detail art to');
    return copy;
  });
  imageTiles.set(key, canvas);
  return canvas;
}
