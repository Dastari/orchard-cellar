import type { AuthoredNpcTickPlan } from './behaviour/npc.js';
import { chunkAt } from './world-rules.js';
import {
  AUTHORITY_HZ,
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
import { present } from './resident-route.js';
import { residentAttending, residentRoster, type ResidentHooks } from './residents.js';
import { tickTownResidents, townServiceWorker } from './town-authority.js';

const town = 'willowharbour';
const porter = 'npc:willow_resident_reader';
type Stop = NonNullable<EconomyAttendance['carrier']>['site'];
const routes = new WeakMap<ContentRegistry, Partial<Record<Stop, ContentRegistry>>>();
const housing = new WeakMap<ContentRegistry, Map<bigint, string>>();
function households(registry: ContentRegistry) {
  let rows = housing.get(registry);
  if (!rows) {
    rows = new Map(villageHousing(registry).assignments.map((a) => [BigInt(a.runtimeId), a.household]));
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
) {
  // Compiled rosters already own their payroll and household IDs.
  if (compiled)
    return tickTownResidents(
      ctx,
      registry,
      authority,
      calendar,
      collision,
      write,
      islandAvailable,
      compiled,
      { raining },
    );
  const tick = Number(authority);
  const table = ctx.db.inn_supply;
  const row = table.town.find(town);
  const initial: InnState = row ? JSON.parse(row.snapshot) : openInn(registry);
  let state = initial;
  const stop = nextStop(state);
  const carrier = registry.npcs.get(porter);
  const outside = carrier && ctx.db.world_npc.id.find(BigInt(carrier.runtimeId))?.spaceId === 0;
  // Keep the outdoor commute valid until the normal break takes Ellis through the inn door.
  const scheduled = stop && !(stop === 'kitchen' && outside) ? duty(registry, stop) : registry;
  const members = households(registry);
  let sample = !state.economy || tick % AUTHORITY_HZ === 0;
  const hooks: ResidentHooks = {
    raining,
    staffing: () => {
      sample = true;
    },
    consume: ({ npcId, tick: at, activity, destination }) => {
      const household = members.get(npcId);
      const npc = ctx.db.world_npc.id.find(npcId);
      const account = state.economy?.households.find((h) => h.id === household);
      if (
        !household ||
        !account ||
        (account.lastConsumption ?? -1) >= at ||
        !npc?.health ||
        npc.moving ||
        !present(npc, destination)
      )
        return { consumed: false, reason: 'No purchase confirmed' };
      const cmd = { town, tick, household, revision: state.revision };
      for (const item of ['cooked_fish', 'pantry_lunch'] as const) {
        try {
          const paid =
            activity === 'drink'
              ? purchaseHouseholdDrink(registry, state, cmd)
              : purchaseHouseholdMeal(registry, state, {
                  ...cmd,
                  item,
                  maxBronze: account.bronze,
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
      return { consumed: false, reason: 'No affordable supplies' };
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
    undefined,
    hooks,
  );
  if (sample && state.economy?.lastTick !== tick) {
    const attendance: EconomyAttendance = {};
    for (const p of residentRoster(scheduled)) {
      if (!['cook', 'resident_farmer', 'resident_reader'].includes(p.role)) continue;
      // Pay the worker who reached the counter. A freight lot stays with its assigned carrier.
      const worker = p.role === 'resident_reader'
        ? (residentAttending(ctx, scheduled, p.id, calendar) ? p.id : undefined)
        : townServiceWorker(ctx, scheduled, p.role, calendar);
      if (worker === undefined) continue;
      const household = members.get(worker);
      const npc = ctx.db.world_npc.id.find(worker);
      if (
        !household ||
        !npc ||
        npc.rider !== undefined ||
        (!islandAvailable && npc.spaceId === 0)
      )
        continue;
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
  if (state !== initial) {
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
