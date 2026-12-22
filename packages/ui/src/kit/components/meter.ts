import { clampProgress } from '../../progress-bar.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone } from '../tokens.js';
import { paintUiSkin } from './art.js';
import { UI_BAR_HEIGHT, paintUiBar, type UiBarKind } from './parts.js';
/** The liquid a tone stands for in the approved bars. */
export const UI_TONE_BARS: Readonly<Record<UiTone, UiBarKind>> = { success: 'work', danger: 'heat', warning: 'power', info: 'water', primary: 'fuel', neutral: 'off', muted: 'off' };
export interface UiMeterOptions { readonly id?: string; readonly label: string; readonly value: number | (() => number); readonly tone?: UiTone; readonly reversed?: boolean; readonly variant?: 'pill' | 'thin' | 'segmented' | 'vitals' | 'resource'; readonly layout?: UiStyle }
export function uiMeter(options: UiMeterOptions): UiElement {
  const variant = options.variant ?? 'pill', tone = options.tone ?? 'success';
  return new UiElement({ id: options.id, kind: 'meter', label: options.label, props: { value: options.value, tone, variant },
    style: { width: variant === 'vitals' ? uiFixed(48) : 'grow', height: uiFixed(variant === 'vitals' ? 24 : variant === 'thin' ? 6 : 8), shrink: 0, ...options.layout },
    paint(element, { context, art }) {
      if (!art) return; const tone = element.props['tone'] as UiTone; const r = element.rect, source = element.props['value'], value = clampProgress(typeof source === 'function' ? source() : Number(source));
      const kind = (element.props['bar'] as UiBarKind | undefined) ?? UI_TONE_BARS[tone];
      if (variant === 'vitals') {
        paintUiSkin(context, art.skin.meter, 'kit_vitals_compact.idle.0', r);
        paintUiBar(context, art, { x: r.x + 15, y: r.y + 5, width: 32, height: UI_BAR_HEIGHT }, value, kind); return;
      }
      const height = variant === 'thin' ? 4 : UI_BAR_HEIGHT, track = { ...r, y: r.y + Math.floor((r.height - height) / 2), height };
      paintUiBar(context, art, track, value, kind, { reversed: options.reversed });
      // Notches let the eye count: the bar itself stays one liquid.
      if (variant === 'segmented') { context.fillStyle = '#150b12'; for (let step = 1; step < 10; step++) context.fillRect(track.x + Math.round(track.width * step / 10), track.y + 1, .5, height - 2); }
    },
  });
}
export const uiProgressBar = uiMeter;
