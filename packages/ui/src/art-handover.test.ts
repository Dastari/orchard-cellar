import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handOverArt, takeArt } from './art-handover.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const image = {} as CanvasImageSource;

it('is ready at once when nobody takes pictures', () => {
  const ready = vi.fn(); handOverArt(image, ready); expect(ready).toHaveBeenCalledTimes(1);
});
it('waits for the one who takes it, and says so once', () => {
  const given: (() => void)[] = [], stop = takeArt((_image, done) => { given.push(done); }), ready = vi.fn();
  handOverArt(image, ready); expect(ready).not.toHaveBeenCalled();
  given[0]!(); given[0]!(); vi.advanceTimersByTime(10_000); expect(ready).toHaveBeenCalledTimes(1);
  stop(); handOverArt(image, ready); expect(given).toHaveLength(1); expect(ready).toHaveBeenCalledTimes(2);
});
it('does not wait for ever on a page that draws no frames', () => {
  const stop = takeArt(() => {}), ready = vi.fn();
  handOverArt(image, ready); vi.advanceTimersByTime(2_999); expect(ready).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1); expect(ready).toHaveBeenCalledTimes(1); stop();
});
