import type { TimingProjection } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { drawPixelTextInRect, type PixelUi } from '../../pixel-ui.js';
import { drawUiSkinAsset, type UiSkin } from '../../skin.js';
import type { UiRect } from '../../geometry.js';
import { resolveUiTextContrast } from '../skin/contrast.js';

export interface TimingLabels { readonly status: string; readonly time: string }
const labels = new Map<string, TimingLabels>();
const reasons: Readonly<Record<string, string>> = {
  'needs-input': 'Add inputs', 'no-fuel': 'Needs fuel', 'output-full': 'Output full',
  'fire-out': 'Fire out', unsealed: 'Seal to start', 'invalid-batch': 'Check batch',
  'invalid-duration': 'Timing unavailable', 'start-pending': 'Start pending',
  dry: 'Paused: needs water', dormant: 'Dormant until Spring', daylight: 'Grows only at night', harvest: 'Ready to harvest',
  'active-growth': 'Growing', regrowing: 'Regrowing', ripening: 'Ripening',
  'fully-grown': 'Fully grown', 'growth-paused': 'Growth paused',
  'anchor-unavailable': 'Timing unavailable', 'checkpoint-unavailable': 'Timing unavailable',
  'catch-up-pending': 'Awaiting update', 'transition-pending': 'Awaiting update',
  depleted: 'Depleted', tree_immature: 'Tree still growing', fruit_out_of_season: 'Bears in another season',
};

/** Bounded shared cache: format at displayed precision, not once per frame or object. */
export function timingLabels(timing: TimingProjection): TimingLabels {
  const seconds = timing.remainingActiveTicks === null ? null
    : (timing.remainingActiveTicks + BigInt(AUTHORITY_HZ - 1)) / BigInt(AUTHORITY_HZ);
  const key = `${timing.status}:${timing.reason}:${timing.confidence}:${seconds}`;
  const cached = labels.get(key);
  if (cached) return cached;
  const status = timing.reason !== null && reasons[timing.reason] !== undefined ? reasons[timing.reason]!
    : timing.status === 'awaiting-settlement' ? 'Collect to confirm'
      : timing.status === 'ready' ? 'Ready'
        : timing.status === 'running' ? 'In progress'
          : timing.status === 'paused' ? 'Paused' : timing.status === 'blocked' ? 'Blocked' : 'Idle';
  const showTime = seconds !== null && timing.status === 'running';
  const suffix = timing.reason === 'active-growth' && timing.confidence === 'estimated' ? 'growth' : 'left';
  const time = !showTime ? timing.status === 'awaiting-settlement' ? 'Estimated' : ''
    : `${timing.confidence === 'estimated' ? '~' : ''}${seconds / 60n}:${String(seconds % 60n).padStart(2, '0')} ${suffix}`;
  const result = Object.freeze({ status, time });
  if (labels.size >= 64) labels.delete(labels.keys().next().value!);
  labels.set(key, result);
  return result;
}

/** The same for somebody without a watch or a clock: the words and the bar stay, the minutes go. */
export function withoutTimeLeft(timing: TimingProjection): TimingProjection {
  return { ...timing, remainingActiveTicks: null, ...(timing.fuel === undefined ? {} : { fuel: { ...timing.fuel, untimed: true } }) };
}

/** The burning piece as one line of text; empty for a station without fuel. */
export function timingFuelLabel(timing: TimingProjection): string {
  if (timing.fuel === undefined) return '';
  const seconds = Math.ceil(timing.fuel.leftTicks / AUTHORITY_HZ);
  if (seconds <= 0) return 'Nothing is burning';
  if (timing.fuel.untimed) return timing.fuel.burning ? 'Burning' : 'Embers';
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return timing.fuel.burning ? `Burns ${time} more` : `Embers, ${time} left`;
}

/** Kit-owned canvas bridge for authored frames and the game's existing HUD.
 * Geometry, typography, contrast and meter drawing live here, not in consumers. */
export function drawTimingPane(context: CanvasRenderingContext2D, rect: UiRect,
  timing: TimingProjection, art: { readonly skin: UiSkin; readonly fonts: PixelUi }): void {
  const text = timingLabels(timing);
  const color = resolveUiTextContrast('neutral').color;
  drawPixelTextInRect(context, art.fonts, text.status, { ...rect, height: 12 },
    { color, align: 'center', overflow: 'ellipsis' });
  drawPixelTextInRect(context, art.fonts, text.time, { ...rect, y: rect.y + 16, height: 12 },
    { color, align: 'center', overflow: 'ellipsis' });
  const track = { x: rect.x + 2, y: rect.y + 34, width: Math.max(0, rect.width - 4), height: 6 };
  drawUiSkinAsset(context, art.skin.sliderTrack, track, 'base', 2);
  const width = Math.round(Math.max(0, track.width - 2) * Math.max(0, Math.min(1, timing.progress)));
  if (width > 0) drawUiSkinAsset(context, art.skin.sliderFill,
    { x: track.x + 1, y: track.y + 1, width, height: 4 }, 'base', 2);
}

export function drawTimingTooltip(context: CanvasRenderingContext2D, rect: UiRect, title: string,
  timing: TimingProjection, art: { readonly skin: UiSkin; readonly fonts: PixelUi }, detail?: string): void {
  drawUiSkinAsset(context, art.skin.panelParchment, rect, 'base', 2);
  drawPixelTextInRect(context, art.fonts, title,
    { x: rect.x + 6, y: rect.y + 6, width: rect.width - 12, height: 12 },
    { color: resolveUiTextContrast('neutral').color, align: 'center', overflow: 'ellipsis' });
  drawTimingPane(context, { x: rect.x + 6, y: rect.y + 22, width: rect.width - 12, height: 44 }, timing, art);
  if (detail) drawPixelTextInRect(context, art.fonts, detail,
    { x: rect.x + 6, y: rect.y + 68, width: rect.width - 12, height: 12 },
    { color: resolveUiTextContrast('neutral').color, align: 'center', overflow: 'ellipsis' });
}
