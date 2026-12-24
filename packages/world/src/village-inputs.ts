import { tendProvisions } from './resident-provisions.js';
import { REAL_QUARTER_TICKS, type ContentRegistry } from '@orchard/sim';
import { gap, type EconomyAttendance } from './economy.js';
import type { InnState } from './inn-orders.js';
import { ingredients } from './resident-care.js';
import { fruitCapacity, missingFruit } from './tea-supply.js';

type Crop = 'carrot' | 'potato' | 'garlic' | 'parsley';
type Source = Crop | 'apple' | 'pear' | 'fish';
export type HarvestTimes = Partial<Record<Source, number>>;

export function careNotice(s: InnState) {
  const bins = s.economy?.merchant.bins;
  if (!bins?.some((b) => ingredients.includes(b.id))) return '';
  return (
    'Care · ' +
    ingredients
      .map((item) => {
        const bin = bins.find((b) => b.id === item);
        return item + ' ' + (!bin || bin.blocked ? 'unavailable' : bin.units || 'needed');
      })
      .join(' · ')
  );
}

// A visit starts one growing cycle per source. A later visit picks at most
// one mature lot, even after a long absence. Full stores leave it in the field.
export function workInputs(
  s: InnState,
  registry: ContentRegistry,
  tick: number,
  attendance: EconomyAttendance,
) {
  const e = s.economy!;
  if (
    attendance.reeling &&
    tick >= (e.harvest?.fish ?? 0) &&
    gap(s, 'raw_fish') &&
    registry.items.has('item:raw_fish')
  ) {
    s.fish.bins.find((b) => b.id === 'landing')!.units++;
    (e.harvest ??= {}).fish = tick + REAL_QUARTER_TICKS;
  }
  const orchard = attendance.payroll?.workers.has('resident_orchard');
  const garden = attendance.payroll?.workers.has('resident_gardener');
  if (garden || attendance.farm) tendProvisions(e, registry, tick);
  if (!orchard && !garden && !attendance.farm) return;
  function pick(source: Source, duration: number, yieldCount: number, space: number) {
    if (![duration, yieldCount].every((n) => Number.isSafeInteger(n) && n > 0) || space < yieldCount)
      return 0;
    const times = (e.harvest ??= {});
    const ready = times[source];
    if (ready !== undefined && tick < ready) return 0;
    times[source] = tick + duration;
    return ready === undefined ? 0 : yieldCount;
  }

  // Unmaterialized legacy lots are already full. Never replace them or
  // initialize missing halves of a damaged pair.
  const lot = s.teaSupply;
  if (orchard && lot)
    for (const fruit of ['apple', 'pear'] as const) {
      const tree = registry.resources.get('resource:tree_' + fruit);
      const harvest = tree?.fruitHarvest;
      if (!tree?.retired && harvest?.item === 'item:' + fruit) {
        const count = pick(fruit, harvest.cooldownTicks, harvest.quantity, fruitCapacity - lot[fruit]);
        if (count) {
          lot[fruit] += count;
          if (lot.apple && lot.pear && lot.shortage === missingFruit) delete lot.shortage;
        }
      }
    }

  // Dedicated seed beds grow to seed instead of yielding food. One plant
  // per bed is retained for propagation, including in the two herb beds.
  for (const crop of ['carrot', 'potato', 'garlic', 'parsley'] as const) {
    const herb = ingredients.includes(crop);
    if (herb ? !garden : !attendance.farm) continue;
    const def = registry.crops.get('crop:' + crop);
    if (!def || def.retired || def.harvestItem !== 'item:' + crop) continue;
    const item = herb ? crop : crop + '_seeds';
    if (item !== crop && def.seedItem !== 'item:' + item) continue;
    const bin = e.merchant.bins.find((b) => b.id === item && b.item === item);
    if (!bin || bin.blocked) continue;
    bin.units += pick(crop, Number(def.growthTicks), def.harvestQuantity - 1, bin.capacity - bin.units);
  }
}
