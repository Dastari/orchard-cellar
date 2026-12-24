import type { AssetFrameSource } from '@orchard/ui';
import { carriedLook, figureAnchors, footColumn, FIGURE_FOOT, FIGURE_SIZE, lookSheets, personLook, wardrobeArt, wardrobeFigures, wardrobeGpuFigures,
  type FigureAnchor, type FigureFinish, type FigurePose, type StoredAppearance, type WardrobeLook } from '@orchard/ui/wardrobe';
import { groundSpriteSource } from './ground-light-source.js';
import { restoreSpriteTransform, saveSpriteTransform } from './painter-context.js';
import { receiverFrameSource } from './receiver-frame-source.js';
import { applyStonePalette } from './stone-palette.js';
import { markCanvasRevision, webglWorldBackend } from './webgl/hooks.js';
import { withNativeArt, worldDetailScale } from './world-detail.js';

wardrobeGpuFigures.painted = wardrobeFigures.painted = markCanvasRevision;
const STONE = { key: 'stone', apply: applyStonePalette };
interface Guise { readonly finish: FigureFinish | undefined; readonly solid: number }
let guise: Guise | undefined;
/** Everything drawn inside shows its player with this finish and only so solid: the shroud of somebody who hides. */
export function withFigureGuise<T>(finish: FigureFinish | undefined, solid: number, draw: () => T): T {
  if (finish === undefined && solid >= 1) return draw();
  const before = guise; guise = { finish, solid };
  try { return draw(); } finally { guise = before; }
}

/** What a player looks like: the stored choices, and `wardrobe` when the caller knows the gear too. */
export interface FigureAppearance extends StoredAppearance { readonly wardrobe?: WardrobeLook }
const people = new WeakMap<object, WardrobeLook>();
export function appearanceLook(appearance: FigureAppearance, heldKind = 'empty', lit = true): WardrobeLook {
  if (appearance.wardrobe !== undefined) return appearance.wardrobe;
  let person = people.get(appearance); if (person === undefined) people.set(appearance, person = personLook(appearance));
  const held = carriedLook(heldKind, lit); return held === undefined ? person : { ...person, held };
}

export interface FigurePlace { readonly x: number; readonly y: number; readonly cameraX: number; readonly cameraY: number; readonly zoom: number }
export interface DrawnFigure { readonly hand: FigureAnchor; readonly tip?: FigureAnchor; /** The held thing is part of the figure. */ readonly holding: boolean }

/**
 * Draws a player with all that belongs to them: horse, boat, chair, the thing on their head. All of it uses redrawn art
 * once every sheet of the player is here at 2x, and native art until then, so that one figure never mixes pixel sizes.
 */
export function withPlayerArt<T>(context: CanvasRenderingContext2D, look: WardrobeLook, draw: () => T): T {
  if (worldDetailScale(context) <= 1) return draw();
  const { wardrobe } = wardrobeArt;
  return wardrobe !== undefined && wardrobeArt.redrawn(lookSheets(look, wardrobe)) ? draw() : withNativeArt(context, draw);
}

/**
 * Draws a character of the wardrobe with its foot at a world position. Undefined = the sheets are not here yet, and the
 * caller draws the figure of the old atlas. `drawTool` is the tool of the atlas, for a held thing that the wardrobe
 * does not know in this pose.
 */
export function drawPlayerFigure(context: CanvasRenderingContext2D, look: WardrobeLook, pose: FigurePose, flip: boolean, place: FigurePlace,
  options: { readonly stone?: boolean; readonly finish?: FigureFinish; readonly drawTool?: () => void } = {}): DrawnFigure | undefined {
  if (typeof document === 'undefined') return undefined;
  const gpu = webglWorldBackend(context), figure = (gpu ? wardrobeGpuFigures : wardrobeFigures).figure(look, pose, options.stone ? STONE : options.finish ?? guise?.finish);
  if (figure === null) return undefined;
  const dense = worldDetailScale(context) > 1 ? figure.redrawn() : null, shown = dense ?? figure;
  if (dense === null && worldDetailScale(context) > 1) return withNativeArt(context, () => drawPlayerFigure(context, look, pose, flip, place, options));
  const { x, y, cameraX, cameraY, zoom } = place, holding = figure.layers.some(layer => layer.part === 'held');
  const left = x - footColumn(flip), top = y - FIGURE_FOOT[1], behind = pose.group.endsWith('_up');
  if (!holding && behind) options.drawTool?.();
  const whole: AssetFrameSource = { image: shown.image, x: 0, y: 0, width: FIGURE_SIZE, height: FIGURE_SIZE };
  const source = groundSpriteSource(context, receiverFrameSource(context, whole), left, top);
  gpu?.associateSource(source, { revision: shown.revision });
  // World and camera are rounded apart, as for every other sprite, so figure and ground share one pixel grid.
  const screenX = Math.round(left * zoom) - Math.round(cameraX * zoom), screenY = Math.round(top * zoom) - Math.round(cameraY * zoom), side = FIGURE_SIZE * zoom;
  const alpha = context.globalAlpha; if (guise !== undefined) context.globalAlpha = alpha * guise.solid;
  if (flip) {
    const saved = saveSpriteTransform(context, true);
    context.translate(screenX + side, 0); context.scale(-1, 1);
    context.drawImage(source.image, source.x, source.y, source.width, source.height, 0, screenY, side, side);
    restoreSpriteTransform(context, saved);
  } else context.drawImage(source.image, source.x, source.y, source.width, source.height, screenX, screenY, side, side);
  if (guise !== undefined) context.globalAlpha = alpha;
  if (!holding && !behind) options.drawTool?.();
  const anchors = figureAnchors(pose, flip, wardrobeArt.wardrobe?.hands ?? {}, figure.tip), world = (point: FigureAnchor): FigureAnchor => ({ x: left + point.x, y: top + point.y });
  return { hand: world(anchors.hand), holding, ...(anchors.tip ? { tip: world(anchors.tip) } : {}) };
}
