import type { CropDefinition, CropGrowthSnapshot, TimingProjection } from '@orchard/sim';
import { CROP_WATERING_TICKS } from '@orchard/sim/crops';
import { timingLabels } from '@orchard/ui';

/** What Soil Whisperer reads from a crop: exact growth and how wet the soil still is. Minutes are for whoever has a
 * watch or a clock; the skill itself feels the soil, so without them it says the share that is left. */
export function soilWhisper(timing: TimingProjection, growth: Pick<CropGrowthSnapshot, 'watered' | 'wateredUntilTick'>,
  definition: Pick<CropDefinition, 'wateringTicks'>, authorityTick: bigint, clock: boolean): string {
  const left = growth.wateredUntilTick - authorityTick;
  const water = !growth.watered ? 'Dry'
    : clock ? timingLabels({ ...timing, status: 'running', reason: null, confidence: 'exact', remainingActiveTicks: left }).time.replace(' left', ' water')
      : `soil ${Math.max(1, Math.min(100, Math.ceil(Number(left * 100n) / Number(definition.wateringTicks ?? CROP_WATERING_TICKS))))}% wet`;
  return `${Math.floor(timing.progress * 100)}% ${water}`;
}
