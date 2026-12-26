/**
 * Guards anvil Quench against duplicate clicks while the first quench call is
 * still in flight, so a double-click cannot send a second `quench_forging`
 * reducer call that fails with `hot_work_missing` and overwrites the finished
 * item toast (BUG-167).
 */
export function createForgingQuenchAction(options: {
  readonly hasHotWork: () => boolean;
  readonly finishedLabel: () => string | null;
  readonly sendQuench: () => Promise<void>;
  readonly onResult: (promise: Promise<void>, successMessage: string | null) => void;
}): () => void {
  let inFlight = false;
  return () => {
    if (inFlight || !options.hasHotWork()) return;
    inFlight = true;
    const successMessage = options.finishedLabel();
    const pending = options.sendQuench().finally(() => {
      inFlight = false;
    });
    options.onResult(pending, successMessage);
  };
}
