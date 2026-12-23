import type { FigureLayer } from './layers.js';
import { sheetCell, WARDROBE_COLUMNS, type WardrobeDensity, type WardrobeSheet } from './catalogue.js';

/** A composed figure is a 64x64 cell; the actor stands at (32, 47), as in the tool sheets. */
export const FIGURE_SIZE = 64;
export const FIGURE_FOOT = [32, 47] as const;
/** A decoded sheet picture: one palette index per pixel. */
export interface SheetPixels { readonly width: number; readonly indices: Uint8Array; readonly palette: Uint32Array }
export interface FigureOptions {
  /** Walking while drawing a bow: the legs keep walking, the upper body sinks by `bob`. `from` is the first row of the legs when they have left the ground. */
  readonly stride?: { readonly group: string; readonly index: number; readonly bob: number; readonly from?: number };
  /** Sitting in a boat: nothing of the body below this row of the actor cell is drawn. */
  readonly waist?: number;
}
export interface SheetReader {
  readonly info: (sheet: string) => WardrobeSheet;
  readonly pixels: (sheet: string) => SheetPixels;
  /** The palette of a sheet in the colours of a tint. */
  readonly tinted: (sheet: string, tint: string) => Uint32Array;
}
/** The first row of the actor cell that belongs to the legs. */
export const STRIDE_ROW = 28;
const LEGWEAR: ReadonlySet<string> = new Set(['pants', 'legs', 'shoes', 'feet']);
const TORSO: ReadonlySet<string> = new Set(['base', 'body', 'cloak', 'cloak front', 'shirt']);
const HANDS: ReadonlySet<string> = new Set(['hands', 'gloves']);

/** Stacks the layers of one frame. Every pixel comes from one sheet unchanged, so nothing is blended. */
export function composeFigure(layers: readonly FigureLayer[], group: string, index: number, density: WardrobeDensity, read: SheetReader, options: FigureOptions = {}): Uint32Array {
  const side = FIGURE_SIZE * density, out = new Uint32Array(side * side);
  const paint = (layer: FigureLayer, pose: string, frame: number, fromRow: number, toRow: number, down: number): void => {
    const sheet = read.info(layer.sheet), cell = sheetCell(sheet, pose, frame); if (cell === undefined) return;
    const { width, indices } = read.pixels(layer.sheet), palette = read.tinted(layer.sheet, layer.tint), size = sheet.size * density;
    // Worn cells are 40 px: the 32 px cell of a standing actor lies in their middle. A lying actor uses the whole cell.
    const [left, top] = sheet.size === FIGURE_SIZE ? [0, 0] : pose.startsWith('lying') ? [12, 9] : [12, 8];
    const sourceX = cell % WARDROBE_COLUMNS * size, sourceY = Math.floor(cell / WARDROBE_COLUMNS) * size;
    for (let y = fromRow * density; y < Math.min(size, toRow * density); y += 1) {
      const target = y + (top + down) * density; if (target < 0 || target >= side) continue;
      for (let x = 0, at = (sourceY + y) * width + sourceX, to = target * side + left * density; x < size; x += 1) {
        const colour = palette[indices[at + x]!]!; if (colour !== 0) out[to + x] = colour;
      }
    }
  };
  const { stride, waist } = options;
  for (const layer of layers) {
    if (stride !== undefined) {
      if (LEGWEAR.has(layer.part)) { paint(layer, stride.group, stride.index, 0, FIGURE_SIZE, 0); continue; }
      if (layer.part === 'base') { paint(layer, stride.group, stride.index, stride.from ?? STRIDE_ROW, FIGURE_SIZE, 0); paint(layer, group, index, 0, STRIDE_ROW, stride.bob); continue; }
      paint(layer, group, index, 0, FIGURE_SIZE, stride.bob);
    } else if (waist !== undefined) {
      // Hands at rest in the lap go with the body; hands at work reach over the side of the boat.
      const cut = TORSO.has(layer.part) || group === 'mount' && HANDS.has(layer.part);
      if (!LEGWEAR.has(layer.part)) paint(layer, group, index, 0, cut ? waist : FIGURE_SIZE, 0);
    } else paint(layer, group, index, 0, FIGURE_SIZE, 0);
  }
  return out;
}

/** The highest pixel of the held thing, where a staff glows. Native pixels in the 64x64 cell. */
export function heldTip(layers: readonly FigureLayer[], group: string, index: number, read: SheetReader): readonly [number, number] | undefined {
  const layer = layers.find(entry => entry.part === 'held'); if (layer === undefined) return undefined;
  const sheet = read.info(layer.sheet), cell = sheetCell(sheet, group, index); if (cell === undefined) return undefined;
  const { width, indices, palette } = read.pixels(layer.sheet), left = cell % WARDROBE_COLUMNS * sheet.size, top = Math.floor(cell / WARDROBE_COLUMNS) * sheet.size;
  for (let y = 0; y < sheet.size; y += 1) {
    const row = Array.from({ length: sheet.size }, (_, x) => x).filter(x => palette[indices[(top + y) * width + left + x]!] !== 0);
    if (row.length > 0) return [Math.floor((row[0]! + row.at(-1)!) / 2), y];
  }
  return undefined;
}
