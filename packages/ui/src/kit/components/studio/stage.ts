import type { UiPoint, UiRect } from '../../../geometry.js';
import { UiElement } from '../../runtime/element.js';
import type { UiStyle } from '../../layout/box.js';
import type { UiScale } from '../../tokens.js';
import { drawOutlinedPixelText, drawPixelText, measurePixelText } from '../../../pixel-ui.js';
import { wrapSpeechText } from '../../../speech-bubble.js';
import { paintUiBubble } from '../anchors.js';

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
/** A name that lies on the stage, by the middle of its line in spatial units. */
export interface UiStudioStageName { readonly text: string; readonly at: UiPoint; readonly chosen?: boolean }
/** What somebody says, over the head that is there in spatial units. */
export interface UiStudioStageSaid { readonly text: string; readonly at: UiPoint }
export function uiStudioStage(options: { readonly id?: string; readonly label: string; readonly coordinateScale: UiScale; readonly layout?: UiStyle; readonly hand: UiStudioStageHand;
  readonly render: (context: CanvasRenderingContext2D, bounds: UiRect, now: number) => void;
  /** Asked after every picture, so names follow the camera. They stay the same size however near one looks. */ readonly names?: () => readonly UiStudioStageName[];
  /** Asked after every picture too. */ readonly said?: () => readonly UiStudioStageSaid[] }): UiElement {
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
    paint(element, { context, now, art }) {
      const r = element.rect; context.save(); context.scale(1 / scale, 1 / scale); options.render(context, { x: r.x * scale, y: r.y * scale, width: r.width * scale, height: r.height * scale }, now); context.restore();
      const names = options.names?.() ?? [], said = options.said?.() ?? []; if (!art || names.length + said.length === 0) return;
      context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip();
      for (const { text, at: { x, y }, chosen } of names) { const font = chosen ? 'title' : 'bold'; drawOutlinedPixelText(context, art.pixel, text, Math.round(x / scale - measurePixelText(text, 1, font) / 2), Math.round(y / scale) - 4, { font, color: chosen ? '#ffd35a' : '#fff0cd', outlineColor: '#1b1120' }); }
      for (const { text, at: { x, y } } of said) {
        const lines = wrapSpeechText(text, 30), width = Math.max(30, ...lines.map(line => measurePixelText(line))) + 16, height = lines.length * 9 + 20;
        // A bubble stays on the stage while its speaker does.
        const left = Math.round(Math.max(r.x + 2, Math.min(r.x + r.width - width - 2, x / scale - width / 2))), top = Math.round(Math.max(r.y + 2, y / scale - height));
        paintUiBubble(context, art, { x: left, y: top, width, height }); lines.forEach((line, index) => drawPixelText(context, art.pixel, line, Math.round(left + (width - measurePixelText(line)) / 2), top + 7 + index * 9, { color: '#3f2d25' }));
      }
      context.restore();
    } });
}
