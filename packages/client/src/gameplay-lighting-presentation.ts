import { AtlasVariantCohort, AtlasVariantLoadError, worldAtlasVariants } from '@orchard/ui';
import type { LightingQualityState } from '@orchard/engine/lighting-quality';
import type { LightingModel } from '@orchard/engine/lighting';
import { fallbackGameplayWorldBackend } from './gameplay-world-backend.js';

/** Select one complete page cohort at a frame boundary. The loader holds late
 * assets behind the same publication barrier; original UI images stay immutable. */
export class GameplayLightingPresentation {
  private started = false;
  private prepared = false;
  private generation = 0;
  private failureValue: string | null = null;
  model: LightingModel = 'unified';
  modelChanged = false;
  constructor(readonly pages: AtlasVariantCohort = worldAtlasVariants) {}
  get failure(): string | null { return this.failureValue ?? this.pages.failure; }
  get retainedBytes(): number {
    const state = this.pages.diagnostics();
    return state.decodedPageBytes + state.recoloredSurfaceBytes;
  }
  reset(): void {
    this.generation++;
    if (this.started || this.pages.active || this.pages.pending) this.pages.reset();
    this.started = false; this.prepared = false; this.failureValue = null;
  }
  prepare(
    quality: LightingQualityState,
    requestedModel: LightingModel,
    failure: string | null,
    prewarm?: () => boolean,
  ): void {
    const previous = this.model;
    if (quality.requested === 'basic') {
      if (this.started || this.pages.active || this.pages.pending || this.failure !== null) this.reset();
      this.model = requestedModel;
      quality.commit(quality.generation, false);
    } else if (requestedModel === 'classic') {
      if (this.started || this.pages.active || this.pages.pending || this.failure !== null) this.reset();
      if (quality.effective === 'basic' && prewarm !== undefined && !prewarm()) {
        quality.reason = 'preparing';
        quality.fallback(quality.generation, 'preparing');
      } else {
        this.model = requestedModel;
        quality.commit(quality.generation, true);
      }
    } else {
      const reason = failure ?? this.failure;
      if (reason !== null) {
        this.reset(); this.failureValue = reason;
        this.model = requestedModel;
        quality.fallback(quality.generation, reason);
      } else {
        if (!this.started) {
          this.started = true;
          const generation = this.generation;
          void this.pages.prepare().then((ready) => {
            if (generation !== this.generation) return;
            this.prepared = ready;
            if (!ready) this.failureValue = this.pages.failure ?? 'atlas_variant_preparation_cancelled';
          }).catch((error: unknown) => {
            if (generation === this.generation) this.failureValue = error instanceof Error ? error.message : String(error);
          });
        }
        const prewarmed = prewarm === undefined ? true : prewarm();
        if (this.prepared && prewarmed && this.pages.commit()) {
          this.model = requestedModel;
          quality.commit(quality.generation, true);
        } else {
          // Preserve an already complete Classic or Dynamic frame until the
          // new cohort and staged occlusion pre-warm are ready.
          quality.reason = 'preparing';
          if (quality.effective === 'basic') quality.fallback(quality.generation, 'preparing');
        }
      }
    }
    this.modelChanged = previous !== this.model;
  }
}

/** Dynamic light that failed comes back by itself: after some seconds, or sooner where something has changed that may
 * have been the reason (the zoom, the space, sixteen tiles of way, the hour). Each failure in a row waits twice as long,
 * so that a view that cannot be lit never goes back and forth; light that has held for a while starts afresh. */
export class LightingRecovery {
  static readonly FIRST_WAIT = 5_000;
  static readonly LONGEST_WAIT = 60_000;
  static readonly LEAST_WAIT = 2_000;
  static readonly HELD = 30_000;
  private failedAt: number | null = null;
  private shownAt: number | null = null;
  private where = '';
  private wait = LightingRecovery.FIRST_WAIT;
  /** Once a frame, before the light is prepared. True: forget the failure and prepare dynamic light again. */
  due(failure: string | null, shown: 'basic' | 'dynamic', where: string, now: number): boolean {
    if (failure === null) {
      this.failedAt = null;
      if (shown === 'basic') this.shownAt = null;
      else if (now - (this.shownAt ??= now) >= LightingRecovery.HELD) this.wait = LightingRecovery.FIRST_WAIT;
      return false;
    }
    this.shownAt = null;
    if (this.failedAt === null) { this.failedAt = now; this.where = where; return false; }
    const enough = where === this.where ? this.wait : Math.max(LightingRecovery.LEAST_WAIT, this.wait / 4);
    if (now - this.failedAt < enough) return false;
    this.failedAt = null; this.wait = Math.min(LightingRecovery.LONGEST_WAIT, this.wait * 2);
    return true;
  }
}

export function renderWithGameplayLightingFallback(alpha: number, renderFrame: (alpha: number) => void,
  lightingEffectsDisabled: () => boolean, setFailure: (reason: string) => void): void {
  let retriedBackend = false, retriedLighting = false;
  for (;;) {
    try { renderFrame(alpha); return; } catch (error: unknown) {
      if (!retriedBackend && fallbackGameplayWorldBackend(error)) {
        retriedBackend = true; continue;
      }
      const reason = error instanceof Error ? error.message : String(error);
      if (!(error instanceof AtlasVariantLoadError)
        && !/^(?:receiver_|directional_|world_receiver_|world_ground_)/.test(reason)) throw error;
      if (retriedLighting || lightingEffectsDisabled()) throw error;
      console.warn('Dynamic lighting unavailable; using Basic.', reason);
      setFailure(reason); retriedLighting = true;
      // Each policy can retry once; both discard the unfinished world surface.
    }
  }
}
