import { restedNumbers, type ContentRegistry } from '@orchard/sim';

/** Says that somebody is rested when they come back, and when the rest is used up. */
export class RestNews {
  private session: string | null = null;
  private left = 0n;
  read(session: string, registry: ContentRegistry, left: bigint): string | null {
    const came = this.session !== session, before = this.left;
    this.session = session; this.left = left;
    const { extraPercent } = restedNumbers(registry), lasts = extraPercent <= 0 ? 0n : left * 100n / BigInt(Math.round(extraPercent));
    // A short break is worth a little too, but not a word.
    if (came) return lasts >= 100n ? `You are well rested: ${extraPercent}% more experience for the next ${lasts} points` : null;
    return before > 0n && left === 0n ? 'You are no longer rested' : null;
  }
}
