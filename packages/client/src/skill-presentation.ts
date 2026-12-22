import { POWER_SWING_REST_TICKS, powerSwingReady } from '@orchard/sim';

/** One bright four-point star, drawn on whole pixels so it reads on every zoom and lighting model. */
export function drawSkillGlint(
  context: CanvasRenderingContext2D, x: number, y: number, pixel: number, size: number, color: string,
): void {
  const unit = Math.max(1, Math.round(pixel)), left = Math.round(x), top = Math.round(y);
  context.save();
  context.fillStyle = color;
  context.fillRect(left - size * unit, top, (size * 2 + 1) * unit, unit);
  context.fillRect(left, top - size * unit, unit, (size * 2 + 1) * unit);
  context.fillStyle = '#ffffff';
  context.fillRect(left, top, unit, unit);
  context.restore();
}

/** Glint size of a rested sword: a flash when Power Swing becomes ready, then a small steady twinkle. Null hides it. */
export function powerSwingGlintSize(trained: boolean, lastSwingTick: bigint, tick: bigint): number | null {
  if (!powerSwingReady(trained, lastSwingTick, tick)) return null;
  const age = Number(tick - lastSwingTick) - POWER_SWING_REST_TICKS;
  return age < 3 ? 4 : age < 6 ? 3 : Math.floor(age / 8) % 2 === 0 ? 2 : 1;
}

/** Reports a perfect guard once. The value held on connecting is old news. */
export class PerfectGuardWatch {
  private seen: bigint | null = null;
  observe(perfectGuardTick: bigint | undefined): boolean {
    const tick = perfectGuardTick ?? 0n;
    const fresh = this.seen !== null && tick > this.seen;
    this.seen = tick;
    return fresh;
  }
}
