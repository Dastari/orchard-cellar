import type { DelveFixture, DelveRoomLayout } from './delve-rooms.js';
import { DELVE_STEP } from './delve-rooms.js';
import type { ContentRegistry } from './content/registry.js';

type Balances = Pick<ContentRegistry, 'balances'>;

/** What a trap does at a moment. Both sides work it out from the tick, so what one sees is what counts. */
export type DelveTrapPhase = 'rest' | 'warn' | 'strike';
export interface DelveTrapState { readonly phase: DelveTrapPhase; /** 0 to 1 through the phase. */ readonly part: number }
export type DelveTrapKind = 'spikes' | 'darts' | 'stones';

/** Ticks of one beat: how long a trap warns, how long it can hurt, and how long the whole beat takes. */
export const DELVE_TRAP_BEATS: Readonly<Record<DelveTrapKind, { readonly warn: number; readonly strike: number; readonly beat: number }>> = {
  spikes: { warn: 14, strike: 18, beat: 80 },
  darts: { warn: 16, strike: 12, beat: 72 },
  stones: { warn: 26, strike: 5, beat: 96 },
};
/** Tiles a dart flies in one tick. */
export const DELVE_DART_SPEED = 0.7;
/** Nobody is hurt twice by traps within this many ticks. */
export const DELVE_TRAP_MERCY_TICKS = 24;

export const isDelveTrap = (fixture: Pick<DelveFixture, 'kind'>): fixture is DelveFixture & { readonly kind: DelveTrapKind } =>
  fixture.kind === 'spikes' || fixture.kind === 'darts' || fixture.kind === 'stones';

/** All beats fit into this many ticks. */
export const DELVE_BEATS_TOGETHER = 1_440;
/** The mark of a seal that begins to glow now: its traps count their beats from here, so they begin with a rest. */
export const delveSealMark = (tick: bigint): number => 1 + Number(tick % BigInt(DELVE_BEATS_TOGETHER));

/** `marks`: those of the room. A trap whose seal is dark sleeps. */
export function delveTrapState(fixture: Pick<DelveFixture, 'beat' | 'seal'> & { readonly kind: DelveTrapKind }, tick: number, marks: readonly number[] = []): DelveTrapState {
  const { warn, strike, beat } = DELVE_TRAP_BEATS[fixture.kind];
  if (fixture.seal !== undefined) {
    const lit = marks[fixture.seal] ?? 0;
    if (lit === 0) return { phase: 'rest', part: 0.5 };
    tick -= lit - 1;
  }
  const moment = ((tick + fixture.beat) % beat + beat) % beat, rest = beat - warn - strike;
  if (moment < rest) return { phase: 'rest', part: moment / rest };
  return moment < rest + warn ? { phase: 'warn', part: (moment - rest) / warn } : { phase: 'strike', part: (moment - rest - warn) / strike };
}

/** How many tiles from its slit a dart is now, or null while none flies. */
export function delveDartAt(fixture: Pick<DelveFixture, 'beat' | 'reach'> & { readonly kind: DelveTrapKind }, tick: number): number | null {
  const state = delveTrapState(fixture, tick);
  if (fixture.kind !== 'darts' || state.phase !== 'strike') return null;
  const flown = state.part * DELVE_TRAP_BEATS.darts.strike * DELVE_DART_SPEED + 0.5;
  return flown <= fixture.reach + 0.5 ? flown : null;
}

/** What hurts somebody who stands on this tile at this tick. */
export function delveTrapStrikes(layout: Pick<DelveRoomLayout, 'fixtures'>, tileX: number, tileY: number, tick: number, marks: readonly number[] = []): DelveTrapKind | null {
  for (const fixture of layout.fixtures) {
    if (!isDelveTrap(fixture)) continue;
    if (fixture.kind === 'darts') {
      const [dx, dy] = DELVE_STEP[fixture.facing], flown = delveDartAt(fixture, tick);
      if (flown === null) continue;
      const along = (tileX - fixture.tileX) * dx + (tileY - fixture.tileY) * dy, aside = (tileX - fixture.tileX) * dy - (tileY - fixture.tileY) * dx;
      if (aside === 0 && along >= 1 && Math.abs(along - flown) <= 0.6) return 'darts';
    } else if (fixture.tileX === tileX && fixture.tileY === tileY && delveTrapState(fixture, tick, marks).phase === 'strike') return fixture.kind;
  }
  return null;
}

/** Thousandths of full health a trap takes. */
export function delveTrapDamagePermille(registry: Balances, kind: DelveTrapKind): number {
  return delveNumber(registry, `delve_${kind}_permille`, { spikes: 110, darts: 80, stones: 150 }[kind]);
}
/** A number of the Delve as the balance rows say it, or the usual one. */
export function delveNumber(registry: Balances, id: string, usual: number): number {
  const row = registry.balances.get(`balance:${id}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
  return typeof value === 'number' && value >= 0 ? value : usual;
}
