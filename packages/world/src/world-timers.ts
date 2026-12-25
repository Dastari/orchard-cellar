/** Timers that are only there to be read in the log. A timer may never stop the world.
 *
 * The host closes every timer that a failed call left open, but the console of the module still remembers its name.
 * The next step then closed a timer that was gone, failed because of it, and was tried again for ever: one failed step
 * and nobody could walk until the module was published again. So a failed call closes its own timers, and a timer that
 * cannot be closed is only not measured. */
type TimerConsole = Pick<Console, 'time' | 'timeEnd'>;

export class WorldTimers {
  private readonly open = new Set<string>();
  constructor(private readonly out: () => TimerConsole = () => console) {}

  time(label: string): void { this.open.add(label); this.out().time(label); }
  timeEnd(label: string): void {
    this.open.delete(label);
    try { this.out().timeEnd(label); } catch { /* The host closed it already. */ }
  }
  /** The action, and none of its timers left open when it fails. The failure itself goes on to the host. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- any reducer, with the types it was declared with
  closing<F extends (...args: any[]) => unknown>(action: F): F {
    return ((...args: unknown[]) => {
      try { return action(...args); } finally { for (const label of [...this.open]) this.timeEnd(label); }
    }) as F;
  }
}

export const worldTimers = new WorldTimers();
