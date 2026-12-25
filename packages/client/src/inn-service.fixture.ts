import { bootstrapContentRegistry } from '@orchard/sim';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import {
  createInnService,
  projectInnService,
  type InnPantryStockSnapshot,
  type InnServiceProjection,
} from '../../sim/src/living/inn-service.js';

const registry = bootstrapContentRegistry();
const willowInn = runtimeHearthInteriorForSpace(registry, 65520)!;

/** An evening at the inn for the tests: everything goes well, or the fish came late. */
export function sampleProjection(mode: 'active' | 'late_missed'): InnServiceProjection {
  const service = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
  const stock: InnPantryStockSnapshot =
    mode === 'active'
      ? {
          cookedFish: 3,
          rawFishAtKitchen: 0,
          rawFishAtLanding: 3,
          fireLit: false,
          pantryLunch: 2,
          stapleMeal: 4,
          orchardTea: 3,
          innBronze: 470,
        }
      : {
          cookedFish: 0,
          rawFishAtKitchen: 0,
          rawFishAtLanding: 6,
          fireLit: false,
          pantryLunch: 2,
          stapleMeal: 1,
          orchardTea: 0,
          innBronze: 500,
        };

  if (mode === 'active') {
    service.delivery = {
      status: 'on_time',
      source: 'npc_only',
      carrierActor: 'resident/npc:willow_resident_orchard',
      carrierLabel: 'A neighbour',
      receiptId: 'willowharbour/supper/0/1/6536',
      jobId: 'supper/0',
      wageBronze: 30,
      deliveredTick: 6536,
      deliveredQuantity: 3,
      cookedOnTime: 3,
      carryoverTomorrow: 0,
      shortfallUnits: 0,
      reason: null,
    };
    service.seats[0]!.phase = 'eating';
    service.seats[0]!.guestKind = 'player';
    service.seats[0]!.guestId = 'alice';
    service.seats[0]!.guestLabel = 'You';
    service.seats[0]!.dish = 'cooked_fish';
    service.seats[0]!.drink = 'orchard_tea';
    service.seats[0]!.priceBronze = 16;
    service.seats[0]!.drinkBronze = 4;
    service.seats[0]!.eatTicks = 60;

    service.seats[1]!.phase = 'served';
    service.seats[1]!.guestKind = 'npc';
    service.seats[1]!.guestId = 'neighbour';
    service.seats[1]!.guestLabel = 'A neighbour';
    service.seats[1]!.dish = 'cooked_fish';
    service.seats[1]!.priceBronze = 16;

    service.seats[2]!.phase = 'paid';
    service.seats[2]!.guestKind = 'npc';
    service.seats[2]!.guestId = 'otto';
    service.seats[2]!.guestLabel = 'Otto';
    service.seats[2]!.dish = 'cooked_fish';
    service.seats[2]!.priceBronze = 16;

    service.seats[3]!.phase = 'dirty';
    service.seats[4]!.phase = 'seated';
    service.seats[4]!.guestKind = 'npc';
    service.seats[4]!.guestId = 'pip';
    service.seats[4]!.guestLabel = 'Pip';
  } else {
    service.pantry.openingReady = 0;
    service.pantry.openingInbound = 0;
    service.delivery = {
      status: 'late',
      source: 'player',
      carrierActor: 'porter/alice',
      carrierLabel: 'a porter',
      receiptId: 'willowharbour/supper/1/1/9400',
      jobId: 'supper/1',
      wageBronze: 30,
      deliveredTick: 9400,
      deliveredQuantity: 3,
      cookedOnTime: 1,
      carryoverTomorrow: 2,
      shortfallUnits: 2,
      reason: 'arrived after hearth cutoff',
    };
    service.seats[0]!.phase = 'eating';
    service.seats[0]!.guestKind = 'npc';
    service.seats[0]!.guestId = 'neighbour';
    service.seats[0]!.guestLabel = 'A neighbour';
    service.seats[0]!.dish = 'pantry_lunch';
    service.seats[0]!.eatTicks = 30;
    service.seats[1]!.phase = 'turned_away';
    service.seats[1]!.turnedAwayReason = 'delivery_missed';
    service.seats[2]!.phase = 'dirty';
  }

  return projectInnService(service, stock, 7, 'alice');
}
