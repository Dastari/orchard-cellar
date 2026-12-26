import { describe, expect, it, vi } from 'vitest';
import { animationFrameForProgress, ParticlePool } from './particles.js';

describe('pooled weather particles', () => {
  it('reuses a bounded pool and expires particles without growing it', () => {
    const pool = new ParticlePool(2);
    expect(pool.spawn({ space: 'screen', x: 0, y: 0, velocityX: 1, velocityY: 1, lifetime: 0.1 })).toBe(0);
    expect(pool.spawn({ space: 'world', x: 0, y: 0, velocityX: 1, velocityY: 1, lifetime: 1 })).toBe(1);
    expect(pool.spawn({ space: 'world', x: 0, y: 0, velocityX: 0, velocityY: 0, lifetime: 1 })).toBe(-1);
    pool.update(0.2);
    expect(pool.activeCount).toBe(1);
    expect(pool.spawn({ space: 'screen', x: 0, y: 0, velocityX: 0, velocityY: 0, lifetime: 1 })).toBe(0);
  });

  it('stops a drop exactly at its impact endpoint even when the update overshoots', () => {
    const pool = new ParticlePool(1);
    let impactY = -1;
    pool.spawnValues('screen', 0, 0, 0, 100, 0.05);
    pool.update(0.1, (_space, _x, y) => { impactY = y; });
    expect(impactY).toBe(5);
    expect(pool.activeCount).toBe(0);
  });

  it('draws particles only inside their ground-impact depth range', () => {
    const pool = new ParticlePool(2);
    pool.spawnValues('screen', 10, 2, 0, 1, 1, 'rain_streak', 10);
    pool.spawnValues('screen', 20, 4, 0, 1, 1, 'rain_streak', 30);
    const fillRect = vi.fn();
    const context = { fillStyle: '', fillRect } as unknown as CanvasRenderingContext2D;
    pool.queue(0, 1, 1, 0);
    expect(pool.draw(context, 0, 0, 1, '#fff', 1, 1, null, null, 20)).toBe(1);
    expect(fillRect).toHaveBeenCalledTimes(1);
  });

  it('uses the full authored splash range without wrapping', () => {
    expect(animationFrameForProgress(7, 0)).toBe(0);
    expect(animationFrameForProgress(7, 0.5)).toBe(3);
    expect(animationFrameForProgress(7, 0.999)).toBe(6);
    expect(animationFrameForProgress(7, 1)).toBe(6);
  });
});
