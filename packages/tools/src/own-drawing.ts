import palette from '../../assets/palette.json' with { type: 'json' };
import type { AssetSource } from './assets/types.js';
import type { DecodedPng } from './assets/png.js';
import { spritePalette } from './sprite-palette.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

/**
 * A picture of our own drawing: a sheet at 2x under `packages/assets/detail/`, one frame after the other, and the sprite
 * that `import:bible` makes from it. Such a sprite is no longer an import of a purchased sheet, so its pixels are checked
 * against its own sheet.
 */
export const SHADOW = '#00000064';
/** What a sprite can call its colours; the last one is kept for the shadow. */
export const COLOUR_KEYS = Object.keys(palette.colors).slice(0, -1), SHADOW_KEY = Object.keys(palette.colors).at(-1)!;

/** One picture at half size: its own pixels, and which of the others lie in the shadow. */
export function halve(pixels: Uint32Array, stride: number, left: number, wide: number, high: number): { cell: Cell; shadow: Uint8Array } {
  const solid: Cell = { width: wide, height: high, rgba: new Uint32Array(wide * high) }, shade = new Uint8Array(wide * high / 4);
  for (let y = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1) {
    const colour = pixels[y * stride + left + x]!;
    if (colour >>> 24 === 255) solid.rgba[y * wide + x] = colour;
    else if (colour >>> 24 !== 0) shade[(y >> 1) * (wide / 2) + (x >> 1)]! += 1;
  }
  return { cell: reduceCell(solid), shadow: shade };
}

export const isOwnDrawing = (asset: Pick<AssetSource, 'sourcePath'>): boolean => asset.sourcePath?.startsWith('packages/assets/detail/') === true;

/** How many pixels of every frame are not what the sheet gives; all zero for a true copy. Throws when the sheet has another size. */
export function ownDrawingFaults(asset: AssetSource, sheet: Pick<DecodedPng, 'width' | 'height' | 'rgba'>): number[] {
  const [width, height] = asset.size, frames = Object.values(asset.frames).flat(), pixels = new Uint32Array(sheet.rgba.slice().buffer);
  if (sheet.width !== frames.length * width * 2 || sheet.height !== height * 2) {
    throw new Error(`${asset.name}: the sheet is ${sheet.width}x${sheet.height}; ${frames.length} frames need ${frames.length * width * 2}x${height * 2}`);
  }
  const halves = frames.map((_, frame) => halve(pixels, sheet.width, frame * width * 2, width * 2, height * 2));
  const { named, sourcePalette } = spritePalette(halves.map(({ cell }) => cell), COLOUR_KEYS);
  return frames.map((rows, frame) => {
    const { cell, shadow } = halves[frame]!;
    let wrong = 0;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const at = y * width + x, wanted = cell.rgba[at] !== 0 ? sourcePalette[named.get(cell.rgba[at]!)!] : shadow[at]! >= 2 ? SHADOW : undefined, key = rows[y]![x]!;
      if ((key === '.' ? undefined : asset.sourcePalette?.[key]) !== wanted) wrong += 1;
    }
    return wrong;
  });
}
