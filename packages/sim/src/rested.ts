import type { ContentRegistry } from './content/registry.js';

/** Rested (wiki Systems/Rested): whoever was away for a while learns faster for some time. It only ever adds. Nothing is
 * taken from somebody who plays every day, and what was gathered never goes stale. Every number is a balance row. */
export interface RestedNumbers {
  /** Hours away until somebody is fully rested. */
  readonly hours: number;
  /** What every experience is worth more, while the rest lasts. */
  readonly extraPercent: number;
  /** The extra experience of a full rest: a share of all somebody has, and never less than this. */
  readonly fullPercent: number;
  readonly fullLeast: number;
}
const HOUR_MICROS = 3_600_000_000n;

export function restedNumbers(registry: ContentRegistry): RestedNumbers {
  const read = (slug: string, usual: number): number => {
    const row = registry.balances.get(`balance:${slug}`);
    return row !== undefined && row.retired !== true && 'value' in row && typeof row.value === 'number' ? row.value : usual;
  };
  return { hours: read('rested_hours', 12), extraPercent: read('rested_extra_percent', 50), fullPercent: read('rested_full_percent', 4), fullLeast: read('rested_full_least', 200) };
}

/** The extra experience that waits for somebody who comes back. `all` is everything they have learned, `left` what still waited. */
export function restedAfter(numbers: RestedNumbers, left: bigint, all: bigint, awayMicros: bigint): bigint {
  const share = (all * BigInt(Math.round(numbers.fullPercent * 100))) / 10_000n, full = share > BigInt(numbers.fullLeast) ? share : BigInt(numbers.fullLeast);
  const whole = BigInt(Math.round(numbers.hours * 100)) * HOUR_MICROS / 100n, away = awayMicros < 0n ? 0n : awayMicros > whole ? whole : awayMicros;
  const now = left + (whole === 0n ? full : full * away / whole);
  return now < full ? now : left > full ? left : full;
}

/** What one piece of experience brings on top, and what waits after it. The smallest piece brings one more too. */
export function spendRest(numbers: RestedNumbers, left: bigint, amount: bigint): { readonly extra: bigint; readonly left: bigint } {
  if (left <= 0n || amount <= 0n || numbers.extraPercent <= 0) return { extra: 0n, left: left < 0n ? 0n : left };
  const wished = (amount * BigInt(Math.round(numbers.extraPercent)) + 99n) / 100n, extra = wished < left ? wished : left;
  return { extra, left: left - extra };
}
