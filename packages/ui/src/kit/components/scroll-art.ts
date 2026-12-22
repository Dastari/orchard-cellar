import type { UiRect } from '../../geometry.js';
import { uiScrollThumb } from '../layout/scroll.js';
import type { UiElement } from '../runtime/element.js';
import { paintUiSkin, type UiKitArt } from './art.js';

/** The approved rail and its gold thumb are both 6px pills with round ends. */
export const UI_SCROLL_RAIL = 6;

/** Shared rail and proportional thumb for continuous and virtual scroll areas. */
export function paintUiScrollbar(element: UiElement, context: CanvasRenderingContext2D, art: UiKitArt | undefined): void {
  if (!art || art.missingArt) return;
  for (const axis of ['x', 'y'] as const) {
    const geometry = uiScrollThumb(element, axis); if (!geometry) continue;
    const vertical = axis === 'y', family = vertical ? 'scroll' : 'scroll_flat';
    if (!art.skin.kit[`${family}.rail`]) continue;
    const lane = uiScrollRail(geometry.track, vertical);
    const knob = vertical ? { ...lane, y: geometry.thumb.y, height: geometry.thumb.height } : { ...lane, x: geometry.thumb.x, width: geometry.thumb.width };
    paintUiSkin(context, art.skin.kit, `${family}.rail`, lane); paintUiSkin(context, art.skin.kit, `${family}.thumb`, knob);
    // Three grip notches once the thumb is long enough to carry them.
    const length = vertical ? knob.height : knob.width, centre = Math.floor(length / 2);
    if (length >= 17) for (const step of [-2, 0, 2]) {
      context.fillStyle = '#c4761a';
      if (vertical) context.fillRect(knob.x + 2, knob.y + centre + step, 2, .5); else context.fillRect(knob.x + centre + step, knob.y + 2, .5, 2);
      context.fillStyle = '#ffe79a';
      if (vertical) context.fillRect(knob.x + 2, knob.y + centre + step + .5, 2, .5); else context.fillRect(knob.x + centre + step + .5, knob.y + 2, .5, 2);
    }
  }
}

/** The 6px rail centred in the hit track; a narrower track keeps the whole rail inside its element. */
export function uiScrollRail(track: UiRect, vertical: boolean): UiRect {
  if (vertical) { const x = Math.min(track.x + Math.floor((track.width - UI_SCROLL_RAIL) / 2), track.x + track.width - UI_SCROLL_RAIL); return { x, y: track.y, width: UI_SCROLL_RAIL, height: track.height }; }
  const y = Math.min(track.y + Math.floor((track.height - UI_SCROLL_RAIL) / 2), track.y + track.height - UI_SCROLL_RAIL);
  return { x: track.x, y, width: track.width, height: UI_SCROLL_RAIL };
}
