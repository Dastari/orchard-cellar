import { it, expect } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { defaults, paintMagic } from './pixel-magic.js';
import type { MagicFrame } from './pixel-magic.js';
it('replays deterministically under a shared budget and retains a core at zero', () => {
  const point = { x: 24, y: 24 };
  const cast: MagicFrame = {
    id: 1,
    start: 0,
    spell: 'fire',
    origin: point,
    head: point,
    cells: [],
    release: 6,
    impact: 10,
  };
  const styles = { fire: defaults('fire'), rain: defaults('rain'), wisp: defaults('wisp') };
  function frame(tick: number, limit: number) {
    const canvas = createCanvas(48, 48);
    const count = paintMagic(
      canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
      [cast, { ...cast, id: 2 }],
      tick,
      undefined,
      styles,
      limit,
    );
    return { count, pixels: canvas.toBuffer('image/png') };
  }
  expect(frame(12, 100).count).toBe(100);
  expect(frame(12, 100)).toEqual(frame(12, 100));
  expect(frame(12, 0).count).toBe(0);
  expect(frame(12, 0).pixels).not.toEqual(frame(18, 0).pixels);
  expect(cast.head).toEqual({ x: 24, y: 24 });
});
