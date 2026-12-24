import { measurePixelText } from '../../pixel-ui.js';
import { drawArt } from '../../art-density.js';
import { selectAtlasFrame } from '../../sprite.js';
import { nineSlicePatches } from '../../nine-slice.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone } from '../tokens.js';
import { UI_TONE_FACES, UI_TONE_FILLS } from '../skin/contrast.js';
import { paintUiSkin, type UiKitArt } from './art.js';
import type { UiRect } from '../../geometry.js';
import { uiText } from './text.js';
import { uiButton } from './button.js';
export interface UiSpeechBubbleOptions {
  readonly id?: string; readonly text: string; readonly name?: string; readonly nameplate?: boolean;
  readonly tone?: UiTone; readonly tail?: 'up' | 'down' | 'left' | 'right' | 'none'; readonly maxWidth?: ReturnType<typeof uiFixed>; readonly layout?: UiStyle;
}
type UiBubbleTail = NonNullable<UiSpeechBubbleOptions['tail']>;
/** The paper of a bubble with its tail. The tail stands on the last eight pixels of its side. */
export function paintUiBubble(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, tail: UiBubbleTail = 'down', tone: UiTone = 'neutral'): void {
  const body = { x: r.x + (tail === 'left' ? 8 : 0), y: r.y + (tail === 'up' ? 8 : 0), width: Math.max(0, r.width - (tail === 'left' || tail === 'right' ? 8 : 0)), height: Math.max(0, r.height - (tail === 'up' || tail === 'down' ? 8 : 0)) };
  paintUiSkin(context, art.skin.frame, `${tone}.idle`, body); if (tail === 'none') return;
  // The tail is a corner of the same paper: rim, then face, in half-pixel rows.
  context.save();
  if (tail === 'down') context.translate(body.x + Math.floor(body.width / 2) - 5, body.y + body.height - 8);
  else if (tail === 'up') context.transform(-1, 0, 0, -1, body.x + Math.floor(body.width / 2) + 5, body.y + 8);
  else if (tail === 'right') context.transform(0, -1, 1, 0, body.x + body.width - 8, body.y + Math.floor(body.height / 2) + 5);
  else context.transform(0, 1, -1, 0, body.x + 8, body.y + Math.floor(body.height / 2) - 5);
  const rim = tone === 'neutral' ? '#6b3a2a' : tone === 'primary' ? '#a56a45' : tone === 'muted' ? '#8a5434' : UI_TONE_FILLS[tone], face = UI_TONE_FACES[tone].frame.face;
  for (let step = 0; step < 10; step++) { const half = 5 - step / 2, y = 6 + step / 2; context.fillStyle = rim; context.fillRect(5 - half, y, half * 2, .5); if (half > 1) { context.fillStyle = face; context.fillRect(5 - half + 1, y, half * 2 - 2, .5); } }
  context.restore();
}
export function uiSpeechBubble(options: UiSpeechBubbleOptions): UiElement {
  const tone = options.tone ?? 'neutral', tail = options.nameplate ? 'none' : options.tail ?? 'down';
  return new UiElement({ id: options.id, kind: 'speech-bubble', props: { tone },
    style: { display: 'flex', direction: 'column', gap: 4, width: 'fit', maxWidth: options.maxWidth ?? uiFixed(240), padding: { left: tail === 'left' ? 16 : 8, right: tail === 'right' ? 16 : 8, top: tail === 'up' ? 16 : 8, bottom: tail === 'down' ? 16 : 8 }, ...options.layout },
    children: [...(options.name ? [uiText(options.name, { role: 'label' })] : []), uiText(options.text)],
    paint(element, { context, art }) { if (art) paintUiBubble(context, art, element.rect, tail, tone); },
  });
}
export interface UiRibbonOptions { readonly id?: string; readonly label: string; readonly subtitle?: string; readonly tone?: UiTone; readonly overflow?: 'grow' | 'ellipsis' | 'clip'; readonly layout?: UiStyle }
function ribbon(options: UiRibbonOptions, banner: boolean): UiElement {
  const tone = options.tone ?? 'primary', minimum = banner ? 78 : 64, height = options.subtitle ? 34 : banner ? 21 : 20;
  return new UiElement({ id: options.id, kind: banner ? 'banner' : 'ribbon', props: { tone },
    style: { display: 'flex', direction: 'column', width: 'fit', minWidth: uiFixed(minimum), height: uiFixed(height), padding: { left: 32, right: 32, top: 4, bottom: 4 }, ...options.layout },
    measure() { return { min: { width: minimum, height }, preferred: { width: measurePixelText(options.label) + 64, height } }; },
    children: [uiText(options.label, { overflow: options.overflow === 'clip' ? 'clip' : 'ellipsis', align: 'center', layout: { width: 'grow' } }), ...(options.subtitle ? [uiText(options.subtitle, { overflow: 'ellipsis', align: 'center', layout: { width: 'grow' } })] : [])],
    paint(element, { context, art }) {
      if (!art) return; const entry = art.skin.feedback[banner ? 'banner.base.0' : 'ribbon.base.0']!, source = selectAtlasFrame(entry.asset.metadata, entry.entry.group); if (!source) return;
      const left = Math.floor(source.width / 2);
      for (const patch of nineSlicePatches(source, element.rect, [left, 6, source.width - left - 1, 8])) { const a = patch.source, b = patch.destination; drawArt(context, entry.asset.image, a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height); }
      if (tone !== 'primary') { context.fillStyle = UI_TONE_FILLS[tone]; const r = element.rect; context.fillRect(r.x + 28, r.y + 3, Math.max(0, r.width - 56), Math.max(0, r.height - 11)); }
    },
  });
}
export function uiRibbon(options: UiRibbonOptions): UiElement { return ribbon(options, false); }
export function uiBanner(options: UiRibbonOptions): UiElement { return ribbon(options, true); }
export function uiBadge(options: { readonly id?: string; readonly label: string; readonly tone?: UiTone; readonly layout?: UiStyle }): UiElement {
  const button = uiButton({ ...options, shape: 'pill', size: 'sm' }); return new UiElement({ ...button.hooks, kind: 'badge', focusable: false, pointerMode: 'passthrough', onKey: undefined, onPointer: undefined });
}
export function uiLoadingSpinner(options: { readonly id?: string; readonly layout?: UiStyle } = {}): UiElement {
  return new UiElement({ id: options.id, kind: 'loading-spinner', label: 'Loading', animated: true, style: { width: uiFixed(16), height: uiFixed(16), ...options.layout },
    paint(element, { context, art, now, reducedMotion }) { if (art) paintUiSkin(context, art.skin.cursor, `kit_loading_spinner.idle.${reducedMotion ? 0 : Math.floor(now * 12 / 1000) % 8}`, element.rect); },
  });
}
export function uiCrosshair(options: { readonly id?: string; readonly layout?: UiStyle } = {}): UiElement {
  return new UiElement({ id: options.id, kind: 'crosshair', style: { width: uiFixed(16), height: uiFixed(16), ...options.layout }, paint(element, { context, art }) { if (art) paintUiSkin(context, art.skin.cursor, 'crosshair.idle.0', element.rect); } });
}
/** The pointer arrow, following the observed pointer. The held stack is `uiHeldStack` (kit/components/inventory.ts). */
export function uiCursor(options: { readonly id?: string; readonly point?: () => { readonly x: number; readonly y: number }; readonly layout?: UiStyle } = {}): UiElement {
  let observed = { x: 0, y: 0 };
  return new UiElement({ id: options.id, kind: 'cursor', style: { position: 'fixed', zLayer: 'cursor', width: uiFixed(32), height: uiFixed(32), ...options.layout },
    onPointerObserved(event, element) { observed = event.point; element.invalidate(); },
    onPlace(element, viewport) { const point = options.point?.() ?? observed; element.setStyle({ inset: { left: uiFixed(Math.max(0, Math.min(viewport.width - 32, point.x))), top: uiFixed(Math.max(0, Math.min(viewport.height - 32, point.y))) } }); },
    paint(element, { context, art }) { if (art) paintUiSkin(context, art.skin.cursor, 'cursor.idle.0', { ...element.rect, width: 16, height: 16 }); },
  });
}
export { uiTouchControls, type UiTouchControlsOptions } from './touch-controls.js';
