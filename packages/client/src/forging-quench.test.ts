import { describe, expect, it, vi } from 'vitest';
import { createForgingQuenchAction } from './forging-quench.js';

describe('createForgingQuenchAction (BUG-167)', () => {
  it('ignores a second click while quench is in flight and after hot work clears', async () => {
    let hotWork = true;
    let resolveQuench!: () => void;
    const sendQuench = vi.fn(() => new Promise<void>((resolve) => {
      resolveQuench = () => {
        hotWork = false;
        resolve();
      };
    }));
    const results: { readonly promise: Promise<void>; readonly message: string | null }[] = [];
    const quench = createForgingQuenchAction({
      hasHotWork: () => hotWork,
      finishedLabel: () => hotWork ? 'Bronze Dirk finished' : null,
      sendQuench,
      onResult: (promise, message) => results.push({ promise, message }),
    });

    // Rapid double-click sends only one quench call and keeps the finished toast.
    quench();
    quench();
    expect(sendQuench).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(results[0]!.message).toBe('Bronze Dirk finished');

    resolveQuench();
    await results[0]!.promise;

    // A click after the piece is gone does not send a spurious quench call.
    quench();
    expect(sendQuench).toHaveBeenCalledTimes(1);

    // Starting new hot work allows quenching again.
    hotWork = true;
    quench();
    expect(sendQuench).toHaveBeenCalledTimes(2);
    resolveQuench();
    await results[1]!.promise;
  });
});
