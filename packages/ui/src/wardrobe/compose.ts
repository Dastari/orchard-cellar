import type { FigureLayer } from './layers.js';
import { sheetCell, WARDROBE_COLUMNS, type Wardrobe, type WardrobeDensity, type WardrobeSheet } from './catalogue.js';

/** A composed figure is a 64x64 cell; the actor stands at (32, 47), as in the tool sheets. */
export const FIGURE_SIZE = 64;
export const FIGURE_FOOT = [32, 47] as const;
/** A decoded sheet picture: one palette index per pixel. */
export interface SheetPixels { readonly width: number; readonly indices: Uint8Array; readonly palette: Uint32Array }
export interface FigureOptions {
  /** Arms at work above legs that walk, jump or ride: legs and cloak are those of `group`, the upper body sinks by `bob` and moves by `shift`. */
  readonly stride?: { readonly group: string; readonly index: number; readonly bob: number; readonly shift?: number };
  /** Sitting in a boat: nothing of the body below this row of the actor cell is drawn, and nothing of the legs. */
  readonly waist?: number;
}
export interface SheetReader {
  readonly info: (sheet: string) => WardrobeSheet;
  readonly pixels: (sheet: string) => SheetPixels;
  /** The hand that has the thing, for every frame of a pose. */
  readonly hands: Wardrobe['hands'];
  /** The palette of a sheet in the colours of a tint. */
  readonly tinted: (sheet: string, tint: string) => Uint32Array;
}
/** The first row of the actor cell that belongs to the legs. */
export const STRIDE_ROW = 28;
const LEGWEAR: ReadonlySet<string> = new Set(['pants', 'legs', 'shoes', 'feet']);
const TORSO: ReadonlySet<string> = new Set(['base', 'body', 'cloak', 'cloak front', 'shirt']);
const HANDS: ReadonlySet<string> = new Set(['hands', 'gloves']);

/** How close to the hand a pixel belongs to the fist. */
const FIST = 1.85;
interface Paint { readonly from?: number; readonly to?: number; readonly down?: number; readonly right?: number; readonly at?: readonly [number, number]; readonly disc?: readonly [number, number] }

/** Stacks the layers of one frame. Every pixel comes from one sheet unchanged, so nothing is blended. */
export function composeFigure(layers: readonly FigureLayer[], group: string, index: number, density: WardrobeDensity, read: SheetReader, options: FigureOptions = {}): Uint32Array {
  const side = FIGURE_SIZE * density, out = new Uint32Array(side * side);
  /** `disc`: only what lies that close to a point, in native pixels of the figure. */
  const paint = (layer: FigureLayer, pose: string, frame: number, { from = 0, to = FIGURE_SIZE, down = 0, right = 0, at, disc }: Paint = {}): void => {
    const sheet = read.info(layer.sheet), cell = sheetCell(sheet, pose, frame); if (cell === undefined) return;
    const { width, indices } = read.pixels(layer.sheet), palette = read.tinted(layer.sheet, layer.tint), size = sheet.size * density;
    // Worn cells are 40 px: the 32 px cell of a standing actor lies in their middle. A lying actor uses the whole cell.
    const [left, top] = at ?? (sheet.size === FIGURE_SIZE ? [0, 0] : pose.startsWith('lying') ? [12, 9] : [12, 8]);
    const sourceX = cell % WARDROBE_COLUMNS * size, sourceY = Math.floor(cell / WARDROBE_COLUMNS) * size;
    for (let y = Math.max(0, from * density); y < Math.min(size, to * density); y += 1) {
      const targetY = y + (top + down) * density; if (targetY < 0 || targetY >= side) continue;
      for (let x = 0, source = (sourceY + y) * width + sourceX, targetX = (left + right) * density; x < size; x += 1, targetX += 1) {
        const colour = palette[indices[source + x]!]!; if (colour === 0 || targetX < 0 || targetX >= side) continue;
        if (disc !== undefined && Math.hypot((targetX + .5) / density - disc[0], (targetY + .5) / density - disc[1]) > FIST) continue;
        out[targetY * side + targetX] = colour;
      }
    }
  };
  const { stride, waist } = options, down = stride?.bob ?? 0, right = stride?.shift ?? 0;
  /** The picture of a thing stands in the fist, or before the chest in both arms. The fists stay on top of it. */
  const thing = (layer: FigureLayer): void => {
    const hand = read.hands[group]?.[index % read.hands[group]!.length]; if (hand === undefined) return;
    const big = layer.sheet === 'thing_big', aside = group.endsWith('_right'), [x, y] = hand;
    paint(layer, layer.thing!, big && aside ? 1 : 0, { down, right, at: big ? [aside ? 34 : 24, Math.round(y + 4) - 16] : [Math.round(x + (aside ? 1 : 0)) - 4, Math.round(y + 1.5) - 8] });
    if (group.endsWith('_up')) return;
    for (const disc of big && !aside ? [[x, y], [FIGURE_SIZE - 1 - x, y]] as const : [[x, y]] as const) for (const over of layers) {
      if (HANDS.has(over.part)) paint(over, group, index, { down, right, disc: [disc[0] + right, disc[1] + down] });
    }
  };
  for (const layer of layers) {
    if (layer.thing !== undefined) { thing(layer); continue; }
    // Hands at rest in the lap go with the body; hands at work reach over the side of the boat.
    const to = waist !== undefined && (TORSO.has(layer.part) || group === 'mount' && HANDS.has(layer.part)) ? waist : FIGURE_SIZE;
    if (LEGWEAR.has(layer.part)) { if (waist === undefined) paint(layer, stride?.group ?? group, stride?.index ?? index); }
    else if (stride === undefined) paint(layer, group, index, { to });
    // A cloak hangs by itself, so it swings with the steps whatever the arms do.
    else if (layer.part === 'cloak') paint(layer, stride.group, stride.index, { to });
    else if (layer.part === 'base') { paint(layer, stride.group, stride.index, { from: STRIDE_ROW + stride.bob, to }); paint(layer, group, index, { to: Math.min(STRIDE_ROW, to - down), down, right }); }
    else paint(layer, group, index, { to: to === FIGURE_SIZE ? to : to - down, down, right });
  }
  return out;
}

/** The end of the held thing that is farthest from the hand, where a staff glows: the middle of its last pixels. Native pixels in the 64x64 cell. */
export function heldTip(layers: readonly FigureLayer[], group: string, index: number, read: SheetReader): readonly [number, number] | undefined {
  const layer = layers.find(entry => entry.part === 'held' && entry.thing === undefined), row = read.hands[group], hand = row?.[index % row.length]; if (layer === undefined || hand === undefined) return undefined;
  const sheet = read.info(layer.sheet), cell = sheetCell(sheet, group, index); if (cell === undefined) return undefined;
  const { width, indices, palette } = read.pixels(layer.sheet), left = cell % WARDROBE_COLUMNS * sheet.size, top = Math.floor(cell / WARDROBE_COLUMNS) * sheet.size;
  const seen: (readonly [x: number, y: number, far: number])[] = [];
  for (let y = 0; y < sheet.size; y += 1) for (let x = 0; x < sheet.size; x += 1) if (palette[indices[(top + y) * width + left + x]!] !== 0) seen.push([x, y, Math.hypot(x - hand[0], y - hand[1])]);
  const far = Math.max(...seen.map(([, , distance]) => distance)), end = seen.filter(([, , distance]) => distance > far - 2.5); if (end.length === 0) return undefined;
  return [0, 1].map(axis => Math.floor(end.reduce((sum, point) => sum + point[axis]!, 0) / end.length)) as [number, number];
}
