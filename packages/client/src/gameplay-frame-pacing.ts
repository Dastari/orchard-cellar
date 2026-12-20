import { FixedMetricSeries, type RenderMetrics } from '@orchard/engine/metrics';

/** F3 samples submitted gameplay frames, including presentation caps. rAF by
 * itself also counts skipped callbacks. Neither measures physical scanout. */
export class GameplayFramePacing {
  private stop?: () => void;
  private previous = Number.NaN;
  private intervals = new FixedMetricSeries(240);
  private refreshAt = 0;
  private cached: readonly string[] = [];

  constructor(private readonly metrics: RenderMetrics) {}

  get enabled(): boolean { return this.stop !== undefined; }

  set enabled(value: boolean) {
    if (value === this.enabled) return;
    this.stop?.();
    this.reset();
    this.stop = value ? this.metrics.observeFrames(({ timestamp }) => {
      if (!Number.isFinite(timestamp)) return;
      if (timestamp > this.previous) this.intervals.record(timestamp - this.previous);
      this.previous = timestamp;
    }) : undefined;
  }

  reset(): void {
    this.previous = Number.NaN;
    this.intervals = new FixedMetricSeries(240);
    this.refreshAt = 0;
    this.cached = [];
  }

  /** Avoid sorting stage distributions and inspecting network state per draw. */
  lines(now: number, details: () => readonly string[]): readonly string[] {
    if (!this.enabled) return [];
    if (now < this.refreshAt) return this.cached;
    const pace = this.intervals.snapshot();
    this.cached = [
      pace.count === 0 ? 'SAMPLING FPS' :
        `FPS ${(1000 / pace.mean).toFixed(1)}  P95 ${pace.p95.toFixed(1)}MS  OVER 50MS ${this.intervals.countAbove(50)}/${pace.count}`,
      ...details(),
    ];
    this.refreshAt = now + 250;
    return this.cached;
  }
}
