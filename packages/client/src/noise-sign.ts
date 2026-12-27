import { casts, LOUD_TILES, NOISE_TILES, noiseOf, noiseReach, noiseStands, ownReach, type Doing, type Heard } from '@orchard/sim';

/** How long the sign stays after a loud deed. A deed itself lasts half a second, so whoever chops or hammers on sees it all the time, and it does not blink with each blow. */
export const LOUD_SHOWN_MS = 1_000;
export interface OwnDeeds extends Omit<Heard, 'casting' | 'rustles'> {
  readonly tick: bigint;
  readonly casts: Iterable<{ readonly release: bigint }>;
  /** When one threw a hook up a wall. A shout needs no sign: its red bubble stands over the head at that time. */
  readonly threwTick?: bigint | undefined;
}
/**
 * How loud one is oneself at this moment, by the very rule the world listens with (`noises.ts` in the sim). Nothing is asked of the server: the own row,
 * the ground and the rain are known here. Leaves that rustle are left out; they are as loud as the low walk that makes them.
 */
export class OwnNoise {
  private loudest = 0;
  private until = Number.NEGATIVE_INFINITY;

  observe(own: Doing, deeds: OwnDeeds, now: number): { readonly reach: number; readonly loud: boolean } {
    const { tick, raining: rain } = deeds, fresh = (made: bigint | undefined): boolean => made !== undefined && (tick === made || noiseStands(made, tick));
    const placed = fresh(deeds.threwTick) ? noiseReach('hook', { rain }) : 0;
    const reach = Math.max(placed, ownReach(own, { ...deeds, casting: casts(deeds.casts, tick), rustles: false }, tick)), kind = noiseOf(own, deeds.running, tick);
    if (placed > 0 || NOISE_TILES[kind] >= LOUD_TILES) { this.loudest = Math.max(reach, now < this.until ? this.loudest : 0); this.until = now + LOUD_SHOWN_MS; }
    const loud = now < this.until;
    return { reach: loud ? Math.max(reach, this.loudest) : reach, loud };
  }
}
