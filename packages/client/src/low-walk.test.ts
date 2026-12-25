import { describe, expect, it } from 'vitest';
import { LOW_WALK_TAP_MS, LowWalkInput } from './low-walk.js';

describe('the low walk', () => {
  it('switches with a tap', () => {
    const input = new LowWalkInput();
    input.press(0); expect(input.low).toBe(true);
    input.release(LOW_WALK_TAP_MS - 1); expect(input.low).toBe(true);
    input.press(5_000); input.release(5_100); expect(input.low).toBe(false);
  });
  it('lasts as long as a long press', () => {
    const input = new LowWalkInput();
    input.press(0); input.press(100); expect(input.low).toBe(true);
    input.release(LOW_WALK_TAP_MS); expect(input.low).toBe(false);
    input.toggle(); input.press(1_000); input.release(2_000); expect(input.low).toBe(false);
  });
  it('ends when somebody runs, and a late release changes nothing', () => {
    const input = new LowWalkInput();
    input.press(0); input.standUp(); expect(input.low).toBe(false);
    input.release(50); expect(input.low).toBe(false);
  });
  it('goes on under a window, though the key is let go of there', () => {
    const input = new LowWalkInput();
    input.press(0); input.keep(); input.release(9_000); expect(input.low).toBe(true);
    input.press(10_000); input.release(10_050); expect(input.low).toBe(false);
  });
});
