import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { UI_FRAME_SPECS, type UiFrameStyle } from '../../skin/frame-styles.js';
import { uiFrame } from '../frame.js';
import { uiFlex } from '../layout.js';
import { BASALT } from '../look-pen.js';
import { uiHeading } from '../parts.js';
import { uiGlyphButton, uiWindow, type UiWindowElement, type UiWindowOptions } from '../window.js';
import { uiStudioLook } from './look.js';

/** A window of the desk. Every tool stands in the same material, whatever it works on, so nothing jumps from one job to
 * the next. `frame` is what it had before; the pane keeps the outer size that frame gave it. */
export function uiStudioPane(options: UiWindowOptions): UiWindowElement {
  const look = uiStudioLook(), asked: UiFrameStyle = options.frame ?? 'window';
  if (look === 'now') return uiWindow(options);
  const frame: UiFrameStyle = look === 'glass' ? 'glass' : 'workshop', to = UI_FRAME_SPECS[frame].padding, sides = to.left + to.right, ends = to.top + to.bottom;
  // The pages reckon with 50 for the frame of a large window and 32 for the board of a small one.
  const wider = asked === 'glass' ? look === 'glass' ? 0 : 16 - sides : (asked === 'notice' ? 32 : 50) - sides, taller = asked === 'glass' ? look === 'glass' ? 0 : 32 - ends : 48 - ends;
  const { width, height } = options.layout ?? {}, grown = (size: UiStyle['width'], by: number) => typeof size === 'object' && size.mode === 'fixed' ? uiFixed(Math.max(0, size.size + by)) : size;
  return uiWindow({ ...options, frame, layout: { ...options.layout, ...(width === undefined ? {} : { width: grown(width, wider) }), ...(height === undefined ? {} : { height: grown(height, taller) }) } });
}

export interface UiStudioLeaf { readonly title: string; readonly children: readonly UiElement[]; readonly onClose?: () => void }
/** Two pages of an open book: what one reads on the left, what one can do with it on the right. */
export function uiStudioBook(options: { readonly id: string; readonly width: number; readonly height: number; readonly left: UiStudioLeaf; readonly right: UiStudioLeaf }): UiElement {
  const page = Math.floor((options.width - 32 - 24) / 2), tall = options.height - 32;
  const leaf = ({ title, children, onClose }: UiStudioLeaf, side: string) => uiFlex({ direction: 'column', gap: 6, width: uiFixed(page), height: uiFixed(tall), shrink: 0, padding: { left: 4, right: 4, top: 4 } }, [
    uiFlex({ direction: 'row', width: 'grow', height: uiFixed(16), align: 'center', shrink: 0 }, [uiHeading(title, { layout: { width: 'grow' } }), ...(onClose ? [uiGlyphButton({ id: `${options.id}.${side}.close`, glyph: 'glyph.cross.primary', chrome: 'none', label: `Close ${title}`, onPress: onClose })] : [])]), ...children]).setProps({ ground: 'paper' }, false);
  return uiFrame({ id: options.id, style: 'book', padding: 16, layout: { width: uiFixed(options.width), height: uiFixed(options.height) }, children: [uiFlex({ direction: 'row', gap: 24, width: 'grow', height: 'grow' }, [leaf(options.left, 'left'), leaf(options.right, 'right')])] });
}

/** The quiet ground behind a page that is not about a place. */
export function uiStudioGround(): UiElement {
  return new UiElement({ kind: 'studio-ground', style: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } }, paint(element, { context }) { paintStudioGround(context, element.rect); } });
}
export function paintStudioGround(context: CanvasRenderingContext2D, r: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, at: { readonly x: number; readonly y: number } = { x: 0, y: 0 }): void {
  context.fillStyle = '#13121f'; context.fillRect(r.x, r.y, r.width, r.height); context.fillStyle = BASALT[2]!; const wrap = (value: number) => ((value % 16) + 16) % 16;
  for (let y = r.y + wrap(at.y); y < r.y + r.height; y += 16) for (let x = r.x + wrap(at.x); x < r.x + r.width; x += 16) context.fillRect(x, y, 1, 1);
}
