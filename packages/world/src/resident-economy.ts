import { canBuyStaple, buyStaple } from './resident-provisions.js';
import { residentCare } from './resident-care.js';
import { sampleResidentShifts } from './resident-payroll.js';
import type { AuthoredNpcTickPlan } from './behaviour/npc.js';
import { chunkAt } from './world-rules.js';
import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY,
  TILE_SIZE_FIXED,
  type NpcContentDefinition,
  runtimeHearthFerryNetwork,
  type ContentRegistry,
} from '@orchard/sim';
import { villageHousing } from '../../sim/src/living/harbour.js';
import type { WorldReducerContext } from './index.js';
import {
  advanceEconomy,
  innAttendance,
  openInn,
  purchaseHouseholdDrink,
  purchaseHouseholdMeal,
  type EconomyAttendance,
  type InnState,
} from './inn-orders.js';
import { canBuyProvision } from './economy.js';
import { atResidentStorage } from './resident-housing.js';
import { fixtureAt } from './resident-autonomy.js';
import { present } from './resident-route.js';
import { calendarStepsBetween, type CalendarLead } from '@orchard/sim/calendar-pace';
import { residentAttending, residentRoster, type ResidentHooks } from './residents.js';
import { tickTownResidents, townServiceWorker } from './town-authority.js';

const town = 'willowharbour';
const porter = 'npc:willow_resident_reader';
type Stop = NonNullable<EconomyAttendance['carrier']>['site'];
const routes = new WeakMap<ContentRegistry, Partial<Record<Stop, ContentRegistry>>>();
const housing = new WeakMap<ContentRegistry, ReturnType<typeof villageHousing>>();
function households(registry: ContentRegistry) {
  let rows = housing.get(registry);
  if (!rows) {
    rows = villageHousing(registry);
    housing.set(registry, rows);
  }
  return rows;
}

// Keep the ordinary scheduler as sole movement authority. Change only Ellis's
// service destination, never the live registry, collision map or spawn point.
function duty(registry: ContentRegistry, stop: Stop) {
  const variants = routes.get(registry) ?? {};
  if (variants[stop]) return variants[stop];
  const actor = registry.npcs.get(porter);
  const ferry = runtimeHearthFerryNetwork(registry);
  const dock = ferry?.byId.get(town)?.arrival;
  const target =
    stop === 'landing'
      ? dock && ferry && { ...dock, spaceId: ferry.spaceId }
      : registry.npcs.get(stop === 'farm' ? 'npc:willow_resident_farmer' : 'npc:willow_cook')?.home;
  if (!actor || !target) return registry;
  const npcs = new Map(registry.npcs);
  npcs.set(porter, {
    ...actor,
    home: { ...target, tileX: target.tileX + (stop === 'landing' ? 0 : 1) },
  });
  variants[stop] = { ...registry, npcs };
  routes.set(registry, variants);
  return variants[stop];
}

function nextStop(s: InnState): Stop | undefined {
  const jobs = [s.fish.jobs[0], s.farm.ledger.jobs[0]];
  const own = jobs.find((j) => j?.worker === 'resident/' + porter);
  const job = own ?? jobs.find((j) => j?.phase === 'offered');
  if (!job) return;
  if (job.phase === 'carrying') return 'kitchen';
  return job === jobs[0] ? 'landing' : 'farm';
}

type Scheduler = Parameters<typeof tickTownResidents>;
export function tickResidentEconomy(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  collision: Scheduler[4],
  write: Scheduler[5],
  islandAvailable: boolean,
  raining: boolean,
  compiled?: Scheduler[7],
  climate?: ResidentHooks['climate'],
  enterpriseTarget?: ResidentHooks['enterpriseTarget'],
  awaited?: ResidentHooks['awaited'],
  lead: CalendarLead = calendar - authority,
  called?: ResidentHooks['called'],
  ferryBusy?: ResidentHooks['ferryBusy'],
) {
  const tick = Number(authority);
  const table = ctx.db.inn_supply;
  const row = table.town.find(town);
  const initial: InnState = row ? JSON.parse(row.snapshot) : openInn(registry);
  const initialRevision = initial.revision;
  // A local meal changes the saved pantry, but nothing on the work board.
  const meals = initial.trade?.meals, drinks = initial.trade?.drinks;
  let state = initial;
  if (state.trade && state.trade.active !== !!compiled?.some(c => c.freight?.town === state.trade!.town)) {
    state.trade.active = !state.trade.active;
    state.revision++;
  }
  const stop = nextStop(state);
  const carrier = registry.npcs.get(porter);
  const outside = carrier && ctx.db.world_npc.id.find(BigInt(carrier.runtimeId))?.spaceId === 0;
  // Keep the outdoor commute valid until the normal break takes Ellis through the inn door.
  const scheduled = stop && !(stop === 'kitchen' && outside) ? duty(registry, stop) : registry;
  const homes = households(registry);
  const member = (id: bigint) => homes.assignments.find((a) => a.runtimeId === String(id));
  // Whoever is not of the village eats at their own table: no purse of the village pays for it.
  const boards = (id: bigint) => homes.others.some((a) => a.runtimeId === String(id));
  let sample = !state.economy || tick % AUTHORITY_HZ === 0;
  const hooks: ResidentHooks = {
    raining,
    taken: (id) => ctx.db.area_pursuit.npcId.find(id) !== null || ctx.db.town_heard.npcId.find(id)?.stage === 'woken',
    ...(climate && { climate }),
    ...(enterpriseTarget && { enterpriseTarget }),
    ...(awaited && { awaited }),
    ...(called && { called }),
    ...(ferryBusy && { ferryBusy }),
    ...(stop && carrier ? { delivering: BigInt(carrier.runtimeId) } : {}),
    ...residentCare(
      registry,
      () => state,
      (next) => {
        state = next;
      },
      (id) => member(id)?.household,
      (id) => ctx.db.world_npc.id.find(id),
    ),
    staffing: () => {
      sample = true;
    },
    canBuy: (id, activity, urgent) => {
      const household = member(id)?.household;
      return boards(id) || (
        !!household &&
        (canBuyStaple(state.economy, household, activity, urgent) ||
          canBuyProvision(state, registry, household, activity))
      );
    },
    consume: ({ npcId, tick: at, activity, urgent, destination }) => {
      if (boards(npcId)) return { consumed: true, receipt: 'own table' };
      const assignment = member(npcId);
      const household = assignment?.household;
      const npc = ctx.db.world_npc.id.find(npcId);
      const account = state.economy?.households.find((h) => h.id === household);
      if (
        !household ||
        (account?.lastConsumption ?? -1) >= at ||
        !npc?.health ||
        npc.moving ||
        !present(npc, destination)
      )
        return { consumed: false, reason: 'No purchase confirmed' };
      // Re-resolve the saved destination against current content before any debit.
      const plan = residentRoster(scheduled).find((p) => p.id === npcId);
      const point = plan?.sites?.[activity].find((p) => present(p, destination));
      if (!point) return { consumed: false, reason: 'Dining place unavailable' };
      const storage = assignment.storage;
      if (
        fixtureAt(point) === [npc.spaceId, storage.tileX, storage.tileY].join('/') &&
        !atResidentStorage(homes, npc, storage.id)
      )
        return { consumed: false, reason: 'Private storage unavailable' };
      const hasStaple = canBuyStaple(state.economy, household, activity, urgent);
      // Keep a basic staple reserve whenever the garden/cistern is stocked so
      // discretionary inn purchases never empty a household's wallet into
      // neighbour sponsorship. Above the reserve, buy inn kitchen/tea fare
      // when available or market-priced table fare (2 bronze) so surplus wages
      // recycle back into the inn till instead of hoarding in pockets.
      // Keep two meals, three drinks and a pre-shift purchase in reach.
      // The same floor applies whether the surplus buys tea or a market meal.
      const stapleReserve = hasStaple ? 6 : 0;
      const marketFareMinBronze = stapleReserve + 2;
      if (account && account.bronze > stapleReserve) {
        const cmd = { town, tick, household, revision: state.revision };
        const canDrink =
          activity === 'drink' && canBuyProvision(state, registry, household, 'drink', stapleReserve);
        const items = activity === 'drink' ? (canDrink ? (['cooked_fish'] as const) : ([] as const)) : (['cooked_fish', 'pantry_lunch'] as const);
        for (const item of items) {
          try {
            const paid =
              activity === 'drink'
                ? purchaseHouseholdDrink(registry, state, cmd)
                : purchaseHouseholdMeal(registry, state, {
                    ...cmd,
                    item,
                    maxBronze: account.bronze - stapleReserve,
                  });
            state = paid.state;
            state.economy!.households.find((h) => h.id === household)!.lastConsumption = at;
            return {
              consumed: true,
              receipt: JSON.stringify({
                ...paid.receipt,
                tick,
                revision: state.revision,
              }),
            };
          } catch (error) {
            if (
              !(error instanceof Error) ||
              !['Meal unavailable', 'Drink unavailable', 'blocked bin'].includes(error.message)
            )
              throw error;
            if (activity === 'drink') break;
          }
        }
      }
      const staplePrice = account && account.bronze >= marketFareMinBronze ? 2 : 1;
      return (
        buyStaple(state, household, activity, tick, staplePrice, urgent) ?? {
          consumed: false,
          reason: 'No affordable supplies',
        }
      );
    },
  };
  const owned = tickTownResidents(
    ctx,
    scheduled,
    authority,
    calendar,
    collision,
    write,
    islandAvailable,
    compiled,
    hooks,
    'additional',
    lead,
    () => state,
  );
  if (sample && state.economy?.lastTick !== tick) {
    // Days as the villagers lived them. A clock that somebody turned gives nobody a second day's work.
    const attendance: EconomyAttendance = { day: Math.floor(Number(calendarStepsBetween(lead, 0n, authority)) / AUTHORITY_TICKS_PER_DAY) };
    const payroll = sampleResidentShifts(ctx, scheduled, calendar, islandAvailable);
    if (payroll.workers.size) attendance.payroll = payroll;
    const fin = payroll.workers.get('fisherman_fin');
    if (fin !== undefined && ctx.db.world_npc.id.find(fin)?.wanderDirection === 'fish_reel')
      attendance.reeling = true;
    for (const p of residentRoster(scheduled)) {
      if (!['cook', 'resident_farmer', 'resident_reader'].includes(p.role)) continue;
      // Pay the worker who reached the counter. A freight lot stays with its assigned carrier.
      const worker =
        p.role === 'resident_reader'
          ? residentAttending(ctx, scheduled, p.id, calendar)
            ? p.id
            : undefined
          : townServiceWorker(ctx, scheduled, p.role, calendar);
      if (worker === undefined) continue;
      const household = member(worker)?.household;
      const npc = ctx.db.world_npc.id.find(worker);
      if (!household || !npc || npc.rider !== undefined || (!islandAvailable && npc.spaceId === 0)) continue;
      if (state.economy?.provisions?.sold) {
        payroll.workers.set(p.role, worker);
        attendance.payroll = payroll;
      }
      const at = innAttendance(registry, npc);
      if (p.role === 'cook' && at('kitchen')) attendance.kitchen = household;
      if (p.role === 'resident_farmer' && at('farm'))
        attendance.farm = {
          household,
          learned: state.farm.policy.knowledge.farm?.includes('pantry_lunch') ?? false,
        };
      if (p.role === 'resident_reader' && stop && at(stop)) attendance.carrier = { household, site: stop };
    }
    state = advanceEconomy(registry, state, {
      town,
      tick,
      revision: state.revision,
      ...attendance,
    });
  }
  if (state !== initial || state.revision !== initialRevision || state.trade?.meals !== meals || state.trade?.drinks !== drinks) {
    const next = { town, snapshot: JSON.stringify(state) };
    if (row) table.town.update(next);
    else table.insert(next);
  }
  return owned;
}

// Legacy fishing cycles pin the actor to spawn. A resident already arrived
// through the scheduler and keeps the scheduler's exact foot position.
export function fishingActivity(
  definition: NpcContentDefinition,
  resident: boolean,
  plan: AuthoredNpcTickPlan,
) {
  const activity = { wanderDirection: plan.activity, nextDecisionTick: plan.nextDecisionTick };
  if (resident) return activity;
  const x = (definition.home.tileX + 0.5) * TILE_SIZE_FIXED;
  const y = (definition.home.tileY + 0.5) * TILE_SIZE_FIXED;
  return {
    ...activity,
    x,
    y,
    chunkX: chunkAt(x),
    chunkY: chunkAt(y),
    facing: definition.facing,
    moving: false,
  };
}
