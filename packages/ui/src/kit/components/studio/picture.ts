import { drawArt } from '../../../art-density.js';
import type { UiRect } from '../../../geometry.js';
import { UiElement } from '../../runtime/element.js';
import type { UiStyle } from '../../layout/box.js';
import { uiFixed } from '../../layout/box.js';
import { UI_GROUNDS } from '../../skin/grounds.js';
import { paintUiSkin, uiElementGround, type UiKitArt } from '../art.js';
import { paintLookField } from '../look-buttons.js';
import { paintUiKitIcon, UI_KIT_ICON_SIZE, type UiKitIconName } from '../parts.js';
import { paintUiItemPicture } from '../inventory.js';
import type { UiSlotArt } from '../slot-art.js';
import { paintStudioGlyph, type UiStudioGlyph } from './glyphs.js';

/** The picture of a thing in the editor: a piece of its own art, or a canvas its host painted. */
export interface UiStudioImage { readonly image: CanvasImageSource; readonly frame: UiRect; /** Pixels of the image per art pixel, for a host-painted canvas. */ readonly density?: number; /** Shown the other way round, for somebody who looks left. */ readonly flip?: boolean }
/** An item of the game. The slot module finds and draws its art, as everywhere. */
export interface UiStudioItem { readonly item: string; readonly art: UiSlotArt }
export type UiStudioPicture = UiStudioImage | UiStudioItem | { readonly icon: UiKitIconName } | { readonly glyph: UiStudioGlyph };
/** Art that loads by itself answers nothing until it is there. */
export type UiStudioPictureSource = UiStudioPicture | (() => UiStudioPicture | undefined);
export type UiStudioPictureFit = 'contain' | 'cover';

/** The finest copy of the art has four pixels for one, and is only drawn sharp where one art pixel covers four pixels of the screen, or
 * eight, or twelve. Large pictures keep to those: one a little larger would be a coarser one. */
const FINE = 4, SLOT = 16;
const fineScale = (context: CanvasRenderingContext2D, scale: number): number | null => { const screen = context.getTransform?.().a || 1, whole = Math.floor(scale * screen / FINE) * FINE; return whole >= FINE * 2 ? whole / screen : null; };

export const studioPicture = (source: UiStudioPictureSource | undefined): UiStudioPicture | undefined => typeof source === 'function' ? source() : source;

export function paintStudioPicture(context: CanvasRenderingContext2D, art: UiKitArt, picture: UiStudioPicture, r: UiRect, ink: string, fit: UiStudioPictureFit = 'contain'): void {
  if ('icon' in picture) { paintUiKitIcon(context, art, picture.icon, Math.round(r.x + (r.width - UI_KIT_ICON_SIZE) / 2), Math.round(r.y + (r.height - UI_KIT_ICON_SIZE) / 2), ink); return; }
  if ('glyph' in picture) { paintStudioGlyph(context, picture.glyph, r, ink); return; }
  if ('item' in picture) { const room = Math.floor(Math.min(r.width, r.height)), size = (fineScale(context, room / SLOT) ?? room / SLOT) * SLOT; paintUiItemPicture(context, picture.art, picture.item, Math.round(r.x + (r.width - size) / 2), Math.round(r.y + (r.height - size) / 2), size); return; }
  const { image, frame, density = 1, flip = false } = picture, wide = frame.width / density, tall = frame.height / density;
  if (wide <= 0 || tall <= 0) return;
  const exact = fit === 'cover' ? Math.max(r.width / wide, r.height / tall) : Math.min(r.width / wide, r.height / tall);
  // Half steps keep the pixels of small art even; larger art may shrink to any size.
  const scale = exact >= 1 ? fit === 'cover' ? Math.ceil(exact * 2) / 2 : fineScale(context, exact) ?? Math.floor(exact * 2) / 2 : exact, width = wide * scale, height = tall * scale;
  context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip();
  const x = Math.round((r.x + (r.width - width) / 2) * 2) / 2, y = Math.round((r.y + (r.height - height) / 2) * 2) / 2;
  if (flip) { context.translate(x * 2 + width, 0); context.scale(-1, 1); }
  if (density > 1) context.drawImage(image, frame.x, frame.y, frame.width, frame.height, x, y, width, height);
  else drawArt(context, image, frame.x, frame.y, frame.width, frame.height, x, y, width, height);
  context.restore();
}

/** A picture in its own well, or bare. */
export function uiStudioPicture(options: { readonly id?: string; readonly label: string; readonly picture: UiStudioPictureSource; readonly fit?: UiStudioPictureFit; readonly well?: boolean; readonly layout?: UiStyle }): UiElement {
  return new UiElement({ id: options.id, kind: 'studio-picture', label: options.label, style: { width: uiFixed(32), height: uiFixed(32), shrink: 0, ...options.layout },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, inset = options.well ? 2 : 0, picture = studioPicture(options.picture);
      if (options.well) { if (uiElementGround(element) === UI_GROUNDS.pane) paintLookField(context, r); else paintUiSkin(context, art.skin.kit, 'card.sunk.glass', r); }
      if (picture) paintStudioPicture(context, art, picture, { x: r.x + inset, y: r.y + inset, width: r.width - inset * 2, height: r.height - inset * 2 }, (uiElementGround(element) ?? UI_GROUNDS.pane).accent, options.fit);
    } });
}
