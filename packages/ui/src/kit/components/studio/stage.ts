import type { UiPoint, UiRect } from '../../../geometry.js';
import { UiElement } from '../../runtime/element.js';
import type { UiStyle } from '../../layout/box.js';
import type { UiScale } from '../../tokens.js';

/** The room for the thing being made. It draws spatial content and hands on what the hand does there; points and sizes
 * are in the host's own spatial units, `coordinateScale` of them per logical pixel. */
export interface UiStudioStageHand {
  /** True when the press belongs to the stage; moves then follow until it ends. */
  readonly press: (point: UiPoint, keys: { readonly button: number; readonly shift: boolean; readonly alt: boolean; readonly touch: boolean; readonly pointer: number }) => boolean;
  readonly drag: (point: UiPoint, pointer: number) => void;
  readonly release: (point: UiPoint, pointer: number) => void;
  readonly cancel: () => void;
  readonly hover?: (point: UiPoint | null) => void;
  readonly wheel?: (point: UiPoint, deltaY: number) => void;
}
export function uiStudioStage(options: { readonly id?: string; readonly label: string; readonly coordinateScale: UiScale; readonly layout?: UiStyle; readonly hand: UiStudioStageHand;
  readonly render: (context: CanvasRenderingContext2D, bounds: UiRect, now: number) => void }): UiElement {
  const scale = options.coordinateScale, at = (point: UiPoint): UiPoint => ({ x: point.x * scale, y: point.y * scale }), held = new Set<number>();
  return new UiElement({ id: options.id, kind: 'studio-stage', label: options.label, focusable: true, pointerMode: 'capture', props: { focusChrome: true },
    style: { width: 'grow', height: 'grow', ...options.layout },
    onPointer(event) {
      if (event.type === 'down') { const took = options.hand.press(at(event.point), { button: event.button, shift: event.shiftKey === true, alt: event.altKey === true, touch: event.pointerType === 'touch', pointer: event.pointerId }); if (took) { held.add(event.pointerId); event.capture(); } return took; }
      if (event.type === 'move') { if (held.has(event.pointerId)) options.hand.drag(at(event.point), event.pointerId); else options.hand.hover?.(at(event.point)); return true; }
      if (!held.delete(event.pointerId)) return false;
      event.release(); if (event.type === 'up') options.hand.release(at(event.point), event.pointerId); else options.hand.cancel(); return true;
    },
    onHover(hovered) { if (!hovered) options.hand.hover?.(null); },
    onWheel(event) { if (!options.hand.wheel) return false; options.hand.wheel(at(event.point), event.deltaY); return true; },
    paint(element, { context, now }) { const r = element.rect; context.scale(1 / scale, 1 / scale); options.render(context, { x: r.x * scale, y: r.y * scale, width: r.width * scale, height: r.height * scale }, now); } });
}
