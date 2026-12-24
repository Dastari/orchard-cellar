import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, type TimingProjection } from '@orchard/sim';
import { timingFuelLabel, timingLabels, drawTimingPane, withoutTimeLeft } from './timing.js';
import * as pixel from '../../pixel-ui.js';
import * as skin from '../../skin.js';
import * as storage from '../../storage-frame.js';
import { drawContentFrame, layoutContentFrame } from '../../content-frame.js';

const timing: TimingProjection = { status: 'running', reason: null, stage: null, progress: 0.5,
  remainingActiveTicks: 1_180n, nextTransitionTick: 2_000n, confidence: 'exact' };
describe('kit timing presentation', () => {
  it('says how long the fire still burns', () => {
    const base = { status: 'running', reason: null, stage: null, progress: 0, remainingActiveTicks: 1n, nextTransitionTick: null, confidence: 'exact' } as const;
    expect(timingFuelLabel(base)).toBe('');
    expect(timingFuelLabel({ ...base, fuel: { leftTicks: 2_600, burning: true } })).toBe('Burns 2:10 more');
    expect(timingFuelLabel({ ...base, fuel: { leftTicks: 2_600, burning: false } })).toBe('Embers, 2:10 left');
    expect(timingFuelLabel({ ...base, fuel: { leftTicks: 0, burning: false } })).toBe('Nothing is burning');
  });

  it('leaves the words and the bar to somebody without a watch or a clock, and takes the minutes away', () => {
    const blind = withoutTimeLeft({ ...timing, fuel: { leftTicks: 2_600, burning: true } });
    expect(timingLabels(blind)).toEqual({ status: 'In progress', time: '' });
    expect(blind.progress).toBe(timing.progress);
    expect(timingFuelLabel(blind)).toBe('Burning');
    expect(timingFuelLabel(withoutTimeLeft({ ...timing, fuel: { leftTicks: 2_600, burning: false } }))).toBe('Embers');
    expect(timingFuelLabel(withoutTimeLeft({ ...timing, fuel: { leftTicks: 0, burning: false } }))).toBe('Nothing is burning');
    expect(timingLabels(withoutTimeLeft({ ...timing, status: 'ready', reason: 'harvest' })).status).toBe('Ready to harvest');
    expect(timingLabels(withoutTimeLeft({ ...timing, reason: 'active-growth', confidence: 'estimated' }))).toEqual({ status: 'Growing', time: '' });
  });

  it('formats only when displayed precision changes and labels estimates', () => {
    expect(timingLabels(timing)).toEqual({ status: 'In progress', time: '0:59 left' });
    expect(timingLabels({ ...timing, remainingActiveTicks: 1_179n })).toBe(timingLabels(timing));
    expect(timingLabels({ ...timing, confidence: 'estimated' }).time).toBe('~0:59 left');
    expect(timingLabels({ ...timing, status: 'awaiting-settlement' })).toEqual({ status: 'Collect to confirm', time: 'Estimated' });
    expect(timingLabels({ ...timing, status: 'paused', reason: 'dry' }).time).toBe('');
  });

  it.each(['furnace', 'cooking', 'press', 'fermentation', 'barrel'])('renders %s status, countdown and meter from its authored binding', kind => {
    const registry = bootstrapContentRegistry();
    const frame = registry.frames.get(`frame:${kind}`)!;
    const pane = frame.panes.find(pane => 'timing' in pane.bind);
    expect(pane).toBeDefined();
    const layout = layoutContentFrame({ width: 480, height: 270 }, frame,
      { entity: 'placeable', backpack: 'backpack', hotbar: 'hotbar' }, registry);
    const text = vi.spyOn(pixel, 'drawPixelTextInRect').mockReturnValue({} as ReturnType<typeof pixel.drawPixelTextInRect>);
    const asset = vi.spyOn(skin, 'drawUiSkinAsset').mockImplementation(() => {});
    vi.spyOn(storage, 'drawStorageFrameChrome').mockImplementation(() => {});
    try {
      const art = { skin: {} as skin.UiSkin, fonts: {} as pixel.PixelUi };
      drawContentFrame({} as CanvasRenderingContext2D, layout, { timing },
        { ...art, drawSlot: () => {}, drawButtons: false, drawResizeHandles: false });
      expect(text.mock.calls.some(call => call[2] === 'In progress')).toBe(true);
      expect(text.mock.calls.some(call => call[2] === '0:59 left')).toBe(true);
      expect(asset.mock.calls.some(call => call[2].height === 4 && call[2].width > 0)).toBe(true);
      expect(() => drawTimingPane({} as CanvasRenderingContext2D, { x: 0, y: 0, width: 116, height: 44 }, { ...timing, progress: 0 }, art)).not.toThrow();
    } finally { vi.restoreAllMocks(); }
  });
});
