import type { Direction } from '@orchard/sim';
import { drawArt } from '../art-density.js';
import type { Figure, FigureCache } from './figures.js';
import { FIGURE_FOOT, FIGURE_SIZE } from './compose.js';
import type { WardrobeLook } from './look.js';
import { actorPose, facesLeft } from './pose.js';

interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
function stamp(context: CanvasRenderingContext2D, image: CanvasImageSource, source: Box, x: number, y: number, scale: number, flip: boolean): void {
  const width = source.width * scale, height = source.height * scale;
  context.save(); context.imageSmoothingEnabled = false;
  if (flip) { context.translate(x + width, 0); context.scale(-1, 1); }
  drawArt(context, image, source.x, source.y, source.width, source.height, flip ? 0 : x, y, width, height);
  context.restore();
}
/** Head and shoulders in a square, for the HUD and lists. False = the sheets are not here yet. */
export function drawFigurePortrait(context: CanvasRenderingContext2D, figures: FigureCache, look: WardrobeLook, box: Box): boolean {
  const bust = { ...look, held: undefined, quiver: undefined, worn: { ...look.worn, shield: undefined } };
  const figure = figures.figure(bust, { group: 'idle_down', index: 0 }); if (figure === null) return false;
  const size = Math.max(1, Math.min(box.width, box.height));
  stamp(context, figure.image, { x: 22, y: 16, width: 20, height: 20 }, Math.round(box.x + (box.width - size) / 2), Math.round(box.y + (box.height - size) / 2), size / 20, false);
  return true;
}
/** The whole figure standing on the lower edge of a box, for the character book and the gateway. */
export function drawFigurePreview(context: CanvasRenderingContext2D, figures: FigureCache, look: WardrobeLook, facing: Direction, box: Box): boolean {
  const figure = figures.figure(look, actorPose(look, { facing, moving: false, frame: 0 }, figures.art.wardrobe)); if (figure === null) return false;
  // The actor's own cell sets the scale, as before. Hats, staffs and wide hair may reach past it on every side.
  const scale = Math.max(1, Math.floor(Math.min(box.width / 32, box.height / 40)));
  const foot = Math.round(box.y + box.height), middle = Math.round(box.x + box.width / 2);
  stamp(context, figure.image, { x: 0, y: 0, width: FIGURE_SIZE, height: 48 }, middle - 32 * scale, foot - 48 * scale, scale, facesLeft(facing));
  return true;
}
/** The head, the clothes below it, or all of a person. */
export type FigureView = 'face' | 'clothes' | 'whole';
const crops = new WeakMap<HTMLCanvasElement, { readonly revision: number; readonly top: number; readonly bottom: number; readonly side: number }>();
/** The part of a finished figure to show in a list or on a page. A plain person fills it; high hats, staffs and wide sleeves make it larger, and
 * the person stays in its middle. */
export function figureCrop({ image, revision }: Pick<Figure, 'image' | 'revision'>, part: FigureView): Box {
  let size = crops.get(image); const [foot] = FIGURE_FOOT;
  // A canvas can be used again for somebody else.
  if (size?.revision !== revision) {
    const { data } = image.getContext('2d')!.getImageData(0, 0, FIGURE_SIZE, FIGURE_SIZE); let top = FIGURE_SIZE, bottom = 0, side = 0;
    for (let y = 0; y < FIGURE_SIZE; y++) for (let x = 0; x < FIGURE_SIZE; x++) if (data[(y * FIGURE_SIZE + x) * 4 + 3]! > 0) { top = Math.min(top, y); bottom = y + 1; side = Math.max(side, Math.abs(x + .5 - foot)); }
    size = { revision, top, bottom, side: Math.ceil(side) }; crops.set(image, size);
  }
  if (part === 'clothes') return { x: foot - 8, y: 27, width: 16, height: 14 };
  if (part === 'face') { const top = Math.min(size.top, 22), tall = 40 - top; return { x: foot - tall / 2, y: top, width: tall, height: tall }; }
  const top = Math.min(size.top, 24) - 1, side = Math.max(size.side, 9); return { x: foot - side, y: top, width: side * 2, height: Math.max(size.bottom, 40) + 1 - top };
}
