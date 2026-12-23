import { UiElement } from '../runtime/element.js';
import type { UiStyle } from '../layout/box.js';

/** Height of the fade in logical pixels. */
const FADE = 9;

/** Wraps a scrolling element so that its top and bottom edge fade into the ground behind it while more lies beyond.
 * Without it a line cut in half at the edge reads as a mistake. The scrollbar keeps its full length. */
export function uiScrollFade(options: { readonly area: () => UiElement | null; readonly face: string; readonly layout?: UiStyle }, children: readonly UiElement[]): UiElement {
  return new UiElement({ kind: 'scroll-fade', pointerMode: 'passthrough', style: { display: 'flex', direction: 'column', width: 'grow', grow: 1, ...options.layout }, children,
    paintOverlay(_element, { context }) {
      const area = options.area(); if (!area || area.scroll.maxY <= 0) return;
      const r = area.rect, width = r.width - (Number(area.props['scrollbarWidth']) || 0);
      const band = (y: number, share: (step: number) => number) => {
        context.save(); context.fillStyle = options.face;
        for (let step = 0; step < FADE * 2; step++) { context.globalAlpha = share((step + .5) / (FADE * 2)); context.fillRect(r.x, y + step / 2, width, .5); }
        context.restore();
      };
      if (area.scroll.y > 0) band(r.y, step => 1 - step);
      if (area.scroll.y < area.scroll.maxY - .5) band(r.y + r.height - FADE, step => step);
    } });
}
