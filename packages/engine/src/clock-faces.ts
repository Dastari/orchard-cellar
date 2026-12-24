import { authorityDayProgress, clockMinutesAtDayProgress } from '@orchard/sim/time';
import type { LoadedAsset } from '@orchard/ui';

/** The group of a clock's drawing with its face at every step of twelve hours, from twelve o'clock on. */
export const CLOCK_FACES = 'time';

/** The drawing of a clock that shows this time of day, or null when the thing has no such faces. */
export function clockFace(asset: LoadedAsset, calendarTick: bigint): { readonly animation: string; readonly frame: number } | null {
  const faces = asset.metadata.variants?.[CLOCK_FACES]?.length ?? 0;
  if (faces === 0) return null;
  const minutes = clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) % (12 * 60);
  return { animation: CLOCK_FACES, frame: Math.floor(minutes * faces / (12 * 60)) };
}
