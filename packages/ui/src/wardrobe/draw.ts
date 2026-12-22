import type { Direction } from '@orchard/sim';
import { drawArt } from '../art-density.js';
import type { FigureCache } from './figures.js';
import { FIGURE_SIZE } from './compose.js';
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
