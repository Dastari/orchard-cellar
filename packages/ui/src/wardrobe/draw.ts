import type { Direction } from '@orchard/sim';
import { artDetailReady, drawArt } from '../art-density.js';
import type { Figure, FigureCache } from './figures.js';
import { FIGURE_FOOT, FIGURE_SIZE } from './compose.js';
import { bustLook } from './hold.js';
import type { WardrobeLook } from './look.js';
import { actorPose, facesLeft } from './pose.js';

interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
function stamp(context: CanvasRenderingContext2D, image: CanvasImageSource, source: Box, x: number, y: number, scale: number, flip: boolean, coarse = false): void {
  const width = source.width * scale, height = source.height * scale;
  context.save(); context.imageSmoothingEnabled = false;
  if (flip) { context.translate(x + width, 0); context.scale(-1, 1); }
  if (coarse) context.drawImage(image, source.x, source.y, source.width, source.height, flip ? 0 : x, y, width, height);
  else drawArt(context, image, source.x, source.y, source.width, source.height, flip ? 0 : x, y, width, height);
  context.restore();
}
/** Head and shoulders in a square, for the HUD and lists. False = the sheets are not here yet. */
export function drawFigurePortrait(context: CanvasRenderingContext2D, figures: FigureCache, look: WardrobeLook, box: Box): boolean {
  const figure = figures.figure(bustLook(look), { group: 'idle_down', index: 0 }); if (figure === null) return false;
  const size = Math.max(1, Math.min(box.width, box.height));
  stamp(context, figure.image, { x: 22, y: 16, width: 20, height: 20 }, Math.round(box.x + (box.width - size) / 2), Math.round(box.y + (box.height - size) / 2), size / 20, false);
  return true;
}
const standing = (figures: FigureCache, look: WardrobeLook, facing: Direction): Figure | null => figures.figure(look, actorPose(look, { facing, moving: false, frame: 0 }, figures.art.wardrobe));
/** How far a person who stands reaches, and whether the 2x copy is here; this asks for it. Null while the 1x sheets are missing. */
export function figurePreview(figures: FigureCache, look: WardrobeLook, facing: Direction): { readonly reach: Figure['reach']; readonly fine: boolean } | null {
  const figure = standing(figures, look, facing); return figure && { reach: figure.reach, fine: artDetailReady(figure.image) };
}
/** The whole figure standing on the lower edge of a box, for the character book and the gateway. `coarse`: at 1x, also when the 2x copy is here. */
export function drawFigurePreview(context: CanvasRenderingContext2D, figures: FigureCache, look: WardrobeLook, facing: Direction, box: Box, coarse = false): boolean {
  const figure = standing(figures, look, facing); if (figure === null) return false;
  // The actor's own cell sets the scale, as before. Hats, staffs and wide hair may reach past it on every side.
  const scale = Math.max(1, Math.floor(Math.min(box.width / 32, box.height / 40)));
  const foot = Math.round(box.y + box.height), middle = Math.round(box.x + box.width / 2);
  stamp(context, figure.image, { x: 0, y: 0, width: FIGURE_SIZE, height: 48 }, middle - 32 * scale, foot - 48 * scale, scale, facesLeft(facing), coarse);
  return true;
}
/** The head, the clothes below it, or all of a person. */
export type FigureView = 'face' | 'clothes' | 'whole';
/** The part of a finished figure to show in a list or on a page. A plain person fills it; high hats, staffs and wide sleeves make it larger, and
 * the person stays in its middle. */
export function figureCrop({ reach: size }: Pick<Figure, 'reach'>, part: FigureView): Box {
  const [foot] = FIGURE_FOOT;
  if (part === 'clothes') return { x: foot - 8, y: 27, width: 16, height: 14 };
  if (part === 'face') { const top = Math.min(size.top, 22), tall = 40 - top; return { x: foot - tall / 2, y: top, width: tall, height: tall }; }
  const top = Math.min(size.top, 24) - 1, side = Math.max(size.side, 9); return { x: foot - side, y: top, width: side * 2, height: Math.max(size.bottom, 40) + 1 - top };
}
