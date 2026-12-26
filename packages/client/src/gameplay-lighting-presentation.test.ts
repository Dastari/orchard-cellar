import { describe, expect, it, vi } from 'vitest';
import { AtlasVariantCohort, AtlasVariantLoadError } from '@orchard/ui';
import { LightingQualityState } from '@orchard/engine/lighting-quality';
import { GameplayLightingPresentation, LightingRecovery, renderWithGameplayLightingFallback } from './gameplay-lighting-presentation.js';

function pendingPages() {
  const pages = new AtlasVariantCohort();
  let resolve!: (ready: boolean) => void;
  let ready = false;
  const prepare = vi.spyOn(pages, 'prepare').mockImplementation(() => new Promise((done) => { resolve = done; }));
  const commit = vi.spyOn(pages, 'commit').mockImplementation(() => ready);
  const reset = vi.spyOn(pages, 'reset');
  return { pages, prepare, commit, reset, complete: (value = true) => { ready = value; resolve(value); } };
}

describe('gameplay page transitions', () => {
  it('does not request omit pages in Basic or Classic across 600 frames', () => {
    const input = pendingPages(), presentation = new GameplayLightingPresentation(input.pages);
    const quality = new LightingQualityState('basic');
    for (let frame = 0; frame < 600; frame++) presentation.prepare(quality, 'unified', null);
    quality.request('dynamic');
    for (let frame = 0; frame < 600; frame++) presentation.prepare(quality, 'classic', null);
    expect(input.prepare).not.toHaveBeenCalled(); expect(input.commit).not.toHaveBeenCalled();
    expect(presentation.retainedBytes).toBe(0); expect(quality.effective).toBe('dynamic');
    expect(presentation.model).toBe('classic');
  });
  it('keeps the complete Classic presentation until a frame-boundary Dynamic commit', async () => {
    const input = pendingPages(), presentation = new GameplayLightingPresentation(input.pages);
    const quality = new LightingQualityState('dynamic');
    presentation.prepare(quality, 'classic', null);
    for (let frame = 0; frame < 600; frame++) presentation.prepare(quality, 'unified', null);
    expect(input.prepare).toHaveBeenCalledOnce(); expect(input.commit).not.toHaveBeenCalled();
    expect(presentation.model).toBe('classic'); expect(quality.effective).toBe('dynamic');
    expect(quality.reason).toBe('preparing');
    input.complete(); await Promise.resolve();
    expect(presentation.model).toBe('classic');
    presentation.prepare(quality, 'unified', null);
    expect(presentation.model).toBe('unified'); expect(presentation.modelChanged).toBe(true);
    expect(quality.reason).toBeNull();
    presentation.prepare(quality, 'unified', null);
    expect(presentation.modelChanged).toBe(false); expect(input.prepare).toHaveBeenCalledOnce();
  });
  it('cancels preparation on Basic and ignores a late resolved generation', async () => {
    const input = pendingPages(), presentation = new GameplayLightingPresentation(input.pages);
    const quality = new LightingQualityState('dynamic'); quality.fallback(quality.generation, 'preparing');
    presentation.prepare(quality, 'unified', null);
    quality.request('basic'); presentation.prepare(quality, 'unified', null);
    expect(input.reset).toHaveBeenCalledOnce(); expect(quality.effective).toBe('basic');
    input.complete(); await Promise.resolve();
    presentation.prepare(quality, 'unified', null);
    expect(input.commit).not.toHaveBeenCalled(); expect(presentation.retainedBytes).toBe(0);
    quality.request('dynamic'); presentation.prepare(quality, 'unified', null);
    expect(input.prepare).toHaveBeenCalledTimes(2); expect(quality.effective).toBe('basic');
  });
  it('keeps failed pages on complete Basic and permits an explicit retry', async () => {
    const input = pendingPages(), presentation = new GameplayLightingPresentation(input.pages);
    const quality = new LightingQualityState('dynamic'); quality.fallback(quality.generation, 'preparing');
    presentation.prepare(quality, 'unified', null);
    input.complete(false); await Promise.resolve(); presentation.prepare(quality, 'unified', null);
    expect(quality.effective).toBe('basic'); expect(quality.reason).toBe('atlas_variant_preparation_cancelled');
    expect(input.reset).toHaveBeenCalledOnce(); expect(presentation.retainedBytes).toBe(0);
    presentation.reset(); quality.request('dynamic'); presentation.prepare(quality, 'unified', null);
    expect(input.prepare).toHaveBeenCalledTimes(2);
  });
  it('redraws a complete Basic frame on a page error while preserving unrelated exceptions', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let disabled = false;
    const frame = vi.fn(() => { if (!disabled) throw new AtlasVariantLoadError('page failed'); });
    const fail = vi.fn(() => { disabled = true; });
    renderWithGameplayLightingFallback(0.5, frame, () => disabled, fail);
    expect(frame).toHaveBeenCalledTimes(2); expect(fail).toHaveBeenCalledWith('page failed');
    expect(() => renderWithGameplayLightingFallback(1, () => { throw new Error('unrelated'); }, () => false, fail)).toThrow('unrelated');
    warning.mockRestore();
  });
  it('stages dynamic pre-warm work across preparing frames before flipping from Basic to Dynamic (BUG-013)', async () => {
    const input = pendingPages(), presentation = new GameplayLightingPresentation(input.pages);
    const quality = new LightingQualityState('basic');
    let stage = 0;
    const prewarm = vi.fn(() => {
      if (stage < 2) { stage += 1; return false; }
      return true;
    });
    quality.request('dynamic');
    // Atlas pages finish immediately, yet presentation stays on Basic while staged pre-warm runs 1 step per frame.
    presentation.prepare(quality, 'unified', null, prewarm);
    input.complete(); await Promise.resolve();
    expect(quality.effective).toBe('basic');
    expect(quality.reason).toBe('preparing');
    expect(stage).toBe(1);

    presentation.prepare(quality, 'unified', null, prewarm);
    expect(quality.effective).toBe('basic');
    expect(quality.reason).toBe('preparing');
    expect(stage).toBe(2);

    // Next frame: pre-warm is already warm, so activation flips to Dynamic without running occlusion builds.
    presentation.prepare(quality, 'unified', null, prewarm);
    expect(quality.effective).toBe('dynamic');
    expect(quality.reason).toBeNull();
    expect(input.commit).toHaveBeenCalledOnce();
  });
});

describe('dynamic light after a failure', () => {
  const reason = 'directional_receiver_plane_budget_exceeded';
  /** Runs frames of a tenth of a second and gives the moments of the tries, in seconds; every try fails at once. */
  const tries = (seconds: number, where: (second: number) => string = () => 'square'): number[] => {
    const recovery = new LightingRecovery(), moments: number[] = [];
    for (let tenth = 0; tenth <= seconds * 10; tenth += 1) if (recovery.due(reason, 'basic', where(tenth / 10), tenth * 100)) moments.push(tenth / 10);
    return moments;
  };
  it('is tried again by itself, after twice as long each time and at least once a minute', () => {
    const moments = tries(300), waits = moments.map((moment, nth) => Math.round(moment - (moments[nth - 1] ?? 0)));
    expect(waits.slice(0, 5)).toEqual([5, 10, 20, 40, 60]); expect(new Set(waits.slice(5))).toEqual(new Set([60]));
  });
  it('is tried sooner where the zoom, the place or the hour has changed, but never more than every two seconds', () => {
    expect(tries(4, second => second < 1 ? 'zoom 2' : 'zoom 3')).toEqual([2]);
    const running = tries(60, second => `tile ${Math.floor(second)}`); expect(running.every((moment, nth) => moment - (running[nth - 1] ?? 0) >= 2)).toBe(true);
    expect(running.length).toBeGreaterThan(4); expect(running.length).toBeLessThan(12);
  });
  it('waits the short time again once the light has held for half a minute', () => {
    const recovery = new LightingRecovery(); let now = 0;
    const failsUntilTried = (): number => { const from = now; while (!recovery.due(reason, 'basic', 'square', now)) now += 100; return Math.round((now - from) / 1000); };
    expect([failsUntilTried(), failsUntilTried(), failsUntilTried()]).toEqual([5, 10, 20]);
    for (const end = now + 10_000; now < end; now += 100) expect(recovery.due(null, 'dynamic', 'square', now)).toBe(false);
    expect(failsUntilTried()).toBe(40);
    for (const end = now + 31_000; now < end; now += 100) recovery.due(null, 'dynamic', 'square', now);
    expect(failsUntilTried()).toBe(5);
  });
  it('goes from a failed frame to Basic and back to Dynamic without a frame in between that is half of each', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pages = pendingPages(), presentation = new GameplayLightingPresentation(pages.pages), quality = new LightingQualityState('dynamic'), recovery = new LightingRecovery();
    let failure: string | null = null, tooMuch = true, now = 0; const drawn: string[] = [];
    const frame = (): void => {
      renderWithGameplayLightingFallback(0, () => {
        if (recovery.due(failure ?? presentation.failure, quality.effective, 'square', now)) { failure = null; presentation.reset(); }
        presentation.prepare(quality, 'unified', failure);
        if (quality.effective === 'dynamic' && tooMuch) throw new Error(reason);
        drawn.push(quality.effective);
      }, () => quality.effective === 'basic', (why) => { failure = why; });
      now += 100;
    };
    quality.fallback(quality.generation, 'preparing'); frame(); pages.complete(); await Promise.resolve();
    frame(); expect(drawn).toEqual(['basic', 'basic']); expect(quality.reason).toBe(reason);
    tooMuch = false;
    for (let count = 0; count < 60; count += 1) { frame(); await Promise.resolve(); pages.complete(); await Promise.resolve(); }
    expect(quality.requested).toBe('dynamic'); expect(quality.effective).toBe('dynamic'); expect(quality.reason).toBeNull();
    expect(drawn.join(' ')).toMatch(/^(basic )+(dynamic ?)+$/u);
    warning.mockRestore();
  });
});
