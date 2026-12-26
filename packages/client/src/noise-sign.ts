import { casts, RUSTLE_TICKS, surfaceGround, type HidingPlant, LOUD_TILES, NOISE_TILES, noiseOf, noiseReach, noiseStands, ownReach, type Doing, type Heard } from '@orchard/sim';

/** How long the sign stays after a loud deed. A deed itself lasts half a second, so whoever chops or hammers on sees it all the time, and it does not blink with each blow. */
export const LOUD_SHOWN_MS = 1_000;
export interface OwnDeeds extends Omit<Heard, 'casting' | 'rustles' | 'ground'> {
  /** The same contact that was just passed to the player's audio. */
  readonly surface: string;
  readonly space: number;
  readonly plant: HidingPlant | null;
  readonly tick: bigint;
  readonly casts: Iterable<{ readonly release: bigint }>;
  /** When one threw a hook up a wall. A shout needs no sign: its red bubble stands over the head at that time. */
  readonly threwTick?: bigint | undefined;
}
/**
 * How loud one is oneself at this moment, by the very rule the world listens with (`noises.ts` in the sim). Nothing is asked of the server: the own row,
 * the ground and the rain are known here. Stepping in or out of cover can be louder than the ground itself.
 */
export class OwnNoise {
  private space: number | undefined;
  private plant: HidingPlant | null = null;
  private rustlesUntil = 0n;
  private loudest = 0;
  private until = Number.NEGATIVE_INFINITY;

  observe(own: Doing, deeds: OwnDeeds, now: number): { readonly reach: number; readonly loud: boolean } {
    const { tick, raining: rain } = deeds, fresh = (made: bigint | undefined): boolean => made !== undefined && (tick === made || noiseStands(made, tick));
    if (this.space !== deeds.space) {
      this.space = deeds.space;
      this.rustlesUntil = 0n;
      this.until = Number.NEGATIVE_INFINITY;
    } else if (this.plant !== deeds.plant) this.rustlesUntil = tick + BigInt(RUSTLE_TICKS);
    this.plant = deeds.plant;
    const placed = fresh(deeds.threwTick) ? noiseReach('hook', { rain }) : 0;
    const reach = Math.max(placed, ownReach(own, { ...deeds, ground: surfaceGround(deeds.surface), casting: casts(deeds.casts, tick), rustles: tick < this.rustlesUntil }, tick)), kind = noiseOf(own, deeds.running, tick);
    if (placed > 0 || NOISE_TILES[kind] >= LOUD_TILES) { this.loudest = Math.max(reach, now < this.until ? this.loudest : 0); this.until = now + LOUD_SHOWN_MS; }
    const loud = now < this.until;
    return { reach: loud ? Math.max(reach, this.loudest) : reach, loud };
  }
}
