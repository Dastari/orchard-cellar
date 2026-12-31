import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { UI_FRAME_SPECS } from '../../skin/frame-styles.js';
import { BASALT } from '../look-pen.js';
import { uiWindow, type UiWindowElement, type UiWindowOptions } from '../window.js';

/** What a pane needs beside and above what stands in it. */
export const UI_STUDIO_PANE = { sides: UI_FRAME_SPECS.pane.padding.left + UI_FRAME_SPECS.pane.padding.right, ends: UI_FRAME_SPECS.pane.padding.top + UI_FRAME_SPECS.pane.padding.bottom } as const;
const WIDE = 'studioPaneWidth';
/** A window of the editor. Every tool stands in the same glass, whatever it works on, so nothing jumps from one job to the next.
 * `width` and `height` are those of the whole window; without a height it is as tall as what it shows. */
export function uiStudioPane({ width, height, layout, ...options }: Omit<UiWindowOptions, 'frame' | 'layout'> & { readonly width?: number | 'grow'; readonly height?: number | 'grow'; readonly layout?: Omit<UiStyle, 'width' | 'height'> }): UiWindowElement {
  const pane = uiWindow({ ...options, frame: 'pane', layout: { gap: 4, ...layout, ...(width === undefined ? {} : { width: width === 'grow' ? width : uiFixed(Math.max(0, width - UI_STUDIO_PANE.sides)) }), ...(height === undefined ? {} : { height: height === 'grow' ? height : uiFixed(Math.max(0, height - UI_STUDIO_PANE.ends)) }) } });
  if (typeof width === 'number') pane.setProps({ [WIDE]: width }, false); return pane;
}
/** How wide a pane is that was given a width, so that something else can stand beside it before either is laid out. */
export const uiStudioPaneWidth = (pane: UiElement): number => Number(pane.props[WIDE] ?? 0);

const DOTS = 16;
/** The quiet ground behind a page that is not about a place. */
export function uiStudioGround(): UiElement {
  return new UiElement({ kind: 'studio-ground', style: { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } }, paint(element, { context }) { paintStudioGround(context, element.rect); } });
}
export function paintStudioGround(context: CanvasRenderingContext2D, r: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, at: { readonly x: number; readonly y: number } = { x: 0, y: 0 }): void {
  context.fillStyle = '#13121f'; context.fillRect(r.x, r.y, r.width, r.height); context.fillStyle = BASALT[2]!; const wrap = (value: number) => ((value % DOTS) + DOTS) % DOTS;
  for (let y = r.y + wrap(at.y); y < r.y + r.height; y += DOTS) for (let x = r.x + wrap(at.x); x < r.x + r.width; x += DOTS) context.fillRect(x, y, 1, 1);
}
