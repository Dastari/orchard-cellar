import {
  activitySites,
  chooseTrip,
  createAutonomy,
  failed,
  settleAttendance,
  type Autonomy,
  type ResidentHooks,
} from './resident-autonomy.js';
export type { ResidentHooks, ResidentPurchase } from './resident-autonomy.js';
import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY as day,
  besideWalkers,
  FIRST_HOMESTEAD_SPACE_ID,
  FIXED_UNITS_PER_PIXEL as pixel,
  dayProgressAtClockTime,
  runtimeLandmarkCampfirePlans,
  SURVIVAL_CHUNK_TILES,
  positionCollides,
  SIM_STEPS_PER_AUTHORITY_TICK,
  travelPace,
  TILE_SIZE_FIXED as tile,
  type CollisionMap,
  type ContentRegistry,
} from '@orchard/sim';
import { calendarStepsBetween, type CalendarLead } from '@orchard/sim/calendar-pace';
import { residentFurniture, crossing, delveWaypoint, islandDoors, rentalFerry, roomDoors } from './resident-housing.js';
import { taproom } from './inn-company.js';
import { tickCollisionChunkScope } from './tick-collision-scope.js';

import { harbourSide, villageHousing, villageHomes, rentedHomes, workHours } from '../../sim/src/living/harbour.js';
import { createResident, type Resident } from '../../sim/src/living/intentions.js';
import { advance, present, route, same, site, walk, type Point, type Site } from './resident-route.js';
import type { WorldReducerContext } from './index.js';

const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * day);
type Portal = {
  kind?: string;
  fromSpace: number;
  toSpace: number;
  fromTileX: number;
  fromTileY: number;
  toTileX: number;
  toTileY: number;
};
type Actor = Site & {
  deck?: boolean;
  id: bigint;
  health: number;
  moving: boolean;
  wanderDirection: string;
  facing: string;
};
type State = {
  person: Resident;
  goal: string;
  path: Point[];
  retry: number;
  trail?: number;
  bed: string;
  autonomy?: Autonomy;
};
const plans = new WeakMap<ContentRegistry, ReturnType<typeof buildRoster>>();
function buildRoster(registry: ContentRegistry) {
  const ferry = rentalFerry(registry);
  const seen = new Set<bigint>();
  const housing = villageHousing(registry);
  const homes = [...housing.assignments, ...housing.others];
  // A public meeting place even before the first guest arrives. Keep the
  // table approaches and both doors with the cached roster, never in a save.
  const room = housing.interiors.find(i => i.spaceId === registry.npcs.get('npc:willow_cook')?.home.spaceId && i.kind === 'inn');
  const doorsToInn = room && islandDoors(registry, room.spaceId);
  const seating = room && taproom(registry, room.spaceId);
  const inn = room && doorsToInn && seating?.places.length
    ? { ...doorsToInn, spaceId: room.spaceId, ...seating } : undefined;
  return [...villageHomes.map(([id]) => id as string), ...housing.others.map((h) => h.actor.id)].flatMap((definition) => {
    const actor = registry.npcs.get(definition);
    // A child only sleeps here: no wages, no meals to pay for, no errands. Their day is in `children.ts` of the sim.
    if (!actor || actor.retired || actor.mount || actor.child) return [];
    // Keep movement ownership across a partial content edit. Handing Fin
    // back to the legacy fishing loop mid-journey would snap him to spawn.
    const assignment = homes.find((a) => a.actor.id === definition);
    const id = BigInt(actor.runtimeId);
    if (actor.spawnPolicy === 'dynamic' || seen.has(id)) return [];
    seen.add(id);
    const role = actor.id.replace(/^npc:(willow_)?/, '');
    const rental = !actor.day?.bed && rentedHomes.some(([definition]) => definition === actor.id);
    const fire = runtimeLandmarkCampfirePlans(registry).find((f) => f.automation?.actor === actor.id);
    const { from: start, to: end, rest } = workHours(registry, actor);
    // Beside the fire: a person in front of it would hide the flames from everybody who looks at them.
    const post = fire
      ? site(fire.spaceId, fire.tileX + 1, fire.tileY)
      : site(actor.home.spaceId, actor.home.tileX, actor.home.tileY);
    const street = assignment && islandDoors(registry, assignment.interior.spaceId);
    // A room without a door to the island can be a home too, for somebody who works in the same room.
    const within = !!assignment && !street && post.spaceId === assignment.interior.spaceId;
    const doors = street ?? (within ? roomDoors(registry, post.spaceId) : null);
    // Whoever has a bed of their own data on the other side of the water takes the ferry, as the tenants do.
    const side = (point: { tileX: number; tileY: number }) => harbourSide(point.tileX, point.tileY);
    const work = post.spaceId === 0 ? actor.home : islandDoors(registry, post.spaceId)?.enter;
    const shore = work && ('fromTileX' in work ? { tileX: work.fromTileX, tileY: work.fromTileY } : work);
    const overWater = !!actor.day?.bed && !!street && !!shore && side(shore) !== side({ tileX: street.exit.toTileX, tileY: street.exit.toTileY });
    const sea: { ferry?: typeof ferry; passage?: NonNullable<typeof ferry> } =
      rental || overWater ? { ferry } : actor.day?.bed && street && ferry ? { passage: ferry } : {};
    const home =
      doors && assignment
        ? {
            position: site(assignment.interior.spaceId, assignment.bed.tileX, assignment.bed.tileY + 1),
            id: assignment.interior.spaceId + '/' + assignment.bed.id,
            ...doors,
            ...(within ? { within } : {}),
            ...sea,
            ...(post.spaceId && post.spaceId !== assignment.interior.spaceId
              ? { duty: islandDoors(registry, post.spaceId) }
              : {}),
          }
        : null;
    const furniture = assignment && residentFurniture(housing, actor.runtimeId, assignment.interior);
    const wait = actor.day?.waitsForNew, until = actor.day?.night?.until;
    const late: { readonly end: number; readonly playedTicks?: bigint } | undefined = until !== undefined ? { end: at(until) }
      : wait && { end: at(wait.until), playedTicks: BigInt(wait.playedMinutes * 60 * AUTHORITY_HZ) };
    return [
      {
        role,
        stationRole: role,
        id,
        definition: actor.id,
        post,
        home,
        ...(street && inn && { inn }),
        sites: home && furniture ? activitySites(furniture, home.position) : null,
        facing: actor.facing,
        start: at(start),
        end: at(end),
        pause: at(rest),
        ...(late && { late }),
      },
    ];
  });
}
export function residentRoster(registry: ContentRegistry, cover?: ResidentHooks['cover']) {
  let rows = plans.get(registry);
  if (!rows) {
    rows = buildRoster(registry);
    plans.set(registry, rows);
  }
  if (!cover || cover.worker === cover.forNpc) return rows;
  const owner = rows.find((p) => p.id === cover.forNpc);
  const worker = rows.find((p) => p.id === cover.worker);
  if (
    !owner?.home ||
    !worker?.home ||
    owner.post.spaceId !== worker.post.spaceId ||
    !!owner.home.ferry !== !!worker.home.ferry
  )
    return rows;
  // Keep the worker's own identity, save key and home. Only transfer the duty.
  const { post, facing, start, end, stationRole } = owner;
  return rows.map((p) =>
    p === owner
      ? { ...p, start: day + 600, end: day + 600, pause: day }
      : p === worker
        ? { ...p, post, facing, start, end, stationRole, pause: day }
        : p,
  );
}
type Plan = Omit<ReturnType<typeof buildRoster>[number], 'role' | 'stationRole'> & {
  role: string;
  stationRole: string;
  /** Goes to bed later than the village tonight. */
  bedtime?: number;
  trail?: readonly Site[];
  /** Somebody new waits to meet them: no nap and no break today. */
  expected?: true;
  /** Got up for a customer, and goes to the counter whatever they need themselves. */
  called?: true;
};
/** Somebody here who is still new and has never spoken to this person. */
export function isAwaited<Id>(
  here: readonly Id[],
  npcId: bigint,
  playedTicks: bigint,
  statistic: (who: Id, kind: string, subject: string) => bigint,
) {
  return here.some((who) => statistic(who, 'time_played', '') < playedTicks && statistic(who, 'quest_npc_talks', String(npcId)) === 0n);
}
/** The hours away from their place in the middle of the day are left out while somebody new still has to meet them. */
export function atHand(plan: Plan, time: number, awaited: ResidentHooks['awaited']): Plan {
  const played = plan.late?.playedTicks;
  return played === undefined || !onBreak(plan, time) || !awaited?.(plan.id, played) ? plan : { ...plan, pause: day, expected: true };
}
/** The same day with a longer evening: always, or while somebody new still has to meet them. The wages stay those of the shift. */
export function lateEvening(plan: Plan, time: number, awaited: ResidentHooks['awaited']): Plan {
  const { late } = plan;
  if (!late || time < plan.end || time >= late.end || (late.playedTicks !== undefined && !awaited?.(plan.id, late.playedTicks))) return plan;
  return { ...plan, end: late.end, bedtime: late.end };
}
/** Out of bed for a customer who knocked. The shift goes on until nobody needs them, and after it they lie down again. */
export function calledUp(plan: Plan, time: number, called: ResidentHooks['called']): Plan {
  if (!called?.(plan.id)) return plan;
  // Tired, and in bed while the shop is open.
  if (time >= plan.start && time < plan.end) return { ...plan, pause: day, called: true };
  return { ...plan, start: Math.min(plan.start, time), end: day, bedtime: day, pause: day, called: true };
}
// Prefetch dynamic rows only near current outdoor walkers and exit landings.
// The next step is always rechecked, even if a distant chunk was not loaded.
export function residentStreetRows(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  additional: ReturnType<typeof import('./town-authority.js').compileTownRoster> = [],
) {
  const points = [];
  const ferry = rentalFerry(registry);
  for (const p of residentRoster(registry)) {
    if (!p.home) continue;
    const npc = ctx.db.world_npc.id.find(p.id);
    if (npc?.spaceId === 0) points.push(npc);
    if (
      npc &&
      npc.spaceId !== 0 &&
      npc.spaceId !== p.home.position.spaceId &&
      npc.spaceId !== p.post.spaceId &&
      npc.spaceId >= FIRST_HOMESTEAD_SPACE_ID
    ) {
      const homesteadExit = ctx.db.space_portal.id.find(npc.spaceId * 2 + 1);
      if (homesteadExit && homesteadExit.fromSpace === npc.spaceId && homesteadExit.toSpace === 0) {
        points.push({
          chunkX: Math.floor(homesteadExit.toTileX / SURVIVAL_CHUNK_TILES),
          chunkY: Math.floor(homesteadExit.toTileY / SURVIVAL_CHUNK_TILES),
        });
      }
    }
    if (p.inn && npc?.spaceId === p.inn.spaceId) {
      points.push({
        chunkX: Math.floor(p.inn.exit.toTileX / SURVIVAL_CHUNK_TILES),
        chunkY: Math.floor(p.inn.exit.toTileY / SURVIVAL_CHUNK_TILES),
      });
    } else if (p.post.spaceId !== p.home.position.spaceId) {
      const exit =
        npc?.spaceId === p.home.position.spaceId
          ? p.home.exit
          : npc?.spaceId === p.post.spaceId
            ? p.home.duty?.exit
            : null;
      if (exit)
        points.push({
          chunkX: Math.floor(exit.toTileX / SURVIVAL_CHUNK_TILES),
          chunkY: Math.floor(exit.toTileY / SURVIVAL_CHUNK_TILES),
        });
    } else if (npc?.spaceId === p.home.position.spaceId) {
      points.push({
        chunkX: Math.floor(p.home.exit.toTileX / SURVIVAL_CHUNK_TILES),
        chunkY: Math.floor(p.home.exit.toTileY / SURVIVAL_CHUNK_TILES),
      });
    }
    const crossingFerry = p.home.ferry ?? ferry;
    if (npc?.spaceId === 0 && crossingFerry) {
      for (const { from, to } of Object.values(crossingFerry)) {
        if (present(npc, from))
          points.push({
            chunkX: Math.floor(to.x / tile / SURVIVAL_CHUNK_TILES),
            chunkY: Math.floor(to.y / tile / SURVIVAL_CHUNK_TILES),
          });
      }
    }
  }
  for (const group of additional) {
    for (const { id, home } of group.streets) {
      const npc = ctx.db.world_npc.id.find(id);
      if (npc?.spaceId === 0) {
        points.push(npc);
        if (ferry && group.freight?.porter === id) for (const { from, to } of Object.values(ferry))
          if (present(npc, from)) points.push({ chunkX: Math.floor(to.x / tile / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(to.y / tile / SURVIVAL_CHUNK_TILES) });
      } else if (npc?.spaceId === home.position.spaceId)
        points.push({
          chunkX: Math.floor(home.exit.toTileX / SURVIVAL_CHUNK_TILES),
          chunkY: Math.floor(home.exit.toTileY / SURVIVAL_CHUNK_TILES),
        });
    }
  }
  const scope = tickCollisionChunkScope([], points);
  const resources = [],
    chests = [],
    combatTargets = [];
  for (const [x, y] of scope.values()) {
    resources.push(...ctx.db.world_resource.by_chunk.filter([0, x, y]));
    chests.push(...ctx.db.world_chest.by_chunk.filter([0, x, y]));
    combatTargets.push(...ctx.db.world_combat_target.by_chunk.filter([0, x, y]));
  }
  return {
    resources,
    chests,
    combatTargets,
    chunkScope: new Set(scope.keys()),
  };
}

const BREAK_TICKS = Math.round(day / 48);
const tendsFire = (p: Plan) => p.stationRole === 'marlow' && p.start === 0;
const onBreak = (p: Plan, time: number) => time >= p.pause && time < (tendsFire(p) ? at(15) : p.pause + BREAK_TICKS);
const fishing = (p: Plan, activity: string) =>
  p.stationRole === 'fisherman_fin' &&
  ['fish_cast', 'fish_wait', 'fish_reel', 'fish_rest'].includes(activity);
const onShift = (p: Plan, time: number) => time >= p.start && time < p.end && !onBreak(p, time);

function door(
  pair: NonNullable<ReturnType<typeof islandDoors>>,
  spaceId: number,
  outside: boolean,
  lookup: (id: number) => Portal | null,
) {
  const { enter, exit } = pair;
  for (const p of [enter, exit]) {
    const row = lookup(Number(p.runtimeId));
    if (
      !row ||
      (row.kind !== undefined && row.kind !== p.portalKind) ||
      row.fromSpace !== (p === enter ? 0 : spaceId) ||
      row.toSpace !== (p === enter ? spaceId : 0) ||
      row.fromTileX !== p.fromTileX ||
      row.fromTileY !== p.fromTileY ||
      row.toTileX !== p.toTileX ||
      row.toTileY !== p.toTileY
    )
      return null;
  }
  const p = outside ? enter : exit;
  return {
    from: site(outside ? 0 : spaceId, p.fromTileX, p.fromTileY),
    to: site(outside ? spaceId : 0, p.toTileX, p.toTileY),
  };
}

function homesteadDoor(
  spaceId: number,
  outside: boolean,
  lookup: (id: number) => Portal | null,
) {
  if (spaceId < FIRST_HOMESTEAD_SPACE_ID) return null;
  const exit = lookup(spaceId * 2 + 1);
  if (!exit || exit.fromSpace !== spaceId || exit.toSpace !== 0) return null;
  if (!outside) {
    return {
      from: site(spaceId, exit.fromTileX, exit.fromTileY),
      to: site(0, exit.toTileX, exit.toTileY),
    };
  }
  const enter = lookup(spaceId * 2);
  if (!enter || enter.fromSpace !== 0 || enter.toSpace !== spaceId) return null;
  return {
    from: site(0, enter.fromTileX, enter.fromTileY),
    to: site(spaceId, enter.toTileX, enter.toTileY),
  };
}

export function newRoutine(id: bigint): State {
  return {
    person: createResident(Number(id)),
    goal: '',
    path: [],
    retry: 0,
    bed: '',
    autonomy: createAutonomy(Number(id)),
  };
}

/** Safe to derive from legacy routine JSON without starting any actions. */
export function residentCue(state: State) {
  const a = state.autonomy;
  return {
    mood: state.person.mood,
    happiness: Math.round(state.person.happiness),
    action: state.person.current?.offer.activity ?? (a?.trip ? 'walking' : 'waiting'),
    reason: a?.reason ?? '',
    line: a?.thought || 'I am deciding what to do next.',
    destination: a?.trip?.destination,
    lastMemory: a?.memories.at(-1)?.cause,
  };
}

/** Townspeople walk as fast as a player who walks. */
export const residentStride = (registry: ContentRegistry): number => besideWalkers(travelPace(registry), SIM_STEPS_PER_AUTHORITY_TICK * pixel);

export function residentStep(
  plan: Plan,
  npc: Actor,
  state: State,
  time: number,
  tick: number,
  paused: boolean,
  lookup: (id: number) => Portal | null,
  collision: (space: number) => CollisionMap | null,
  canPlan: () => boolean,
  /** Steps of the calendar since the last look. Hunger, sleep, work and memory go by them; feet and doors by `tick`. */
  elapsed = 1,
  hooks: ResidentHooks = {},
) {
  if (hooks.climate) hooks = { ...hooks, ...hooks.climate(npc) };
  const stop = (activity: string) => ({
    x: npc.x,
    y: npc.y,
    spaceId: npc.spaceId,
    moving: false,
    facing: activity === 'working' ? plan.facing : npc.facing,
    wanderDirection: activity,
  });
  const home = plan.home;
  const inn = plan.inn;
  const atInn = npc.spaceId === inn?.spaceId;
  state.bed = '';
  const inHomestead =
    npc.spaceId !== 0 &&
    npc.spaceId !== home?.position.spaceId &&
    npc.spaceId !== plan.post.spaceId &&
    homesteadDoor(npc.spaceId, false, lookup) !== null;
  const stranded =
    !paused &&
    !!home &&
    !!npc.health &&
    npc.spaceId !== home.position.spaceId &&
    (npc.spaceId === 0 ? !!home.within : npc.spaceId !== plan.post.spaceId && !atInn && !inHomestead);
  const invalid =
    !home ||
    !npc.health ||
    (!stranded &&
      npc.spaceId !== 0 &&
      npc.spaceId !== plan.post.spaceId &&
      npc.spaceId !== home.position.spaceId &&
      !atInn && !inHomestead);
  // The calendar wraps at 06:00. Leave ~2 real minutes before dawn (05:00 on the 46-minute day, matching the
  // legacy 2,250-tick commute window) so Marlow reaches the fire before 06:06 without running down real-time needs.
  const early = tendsFire(plan) && time >= at(5);
  const night = (time >= (plan.bedtime ?? at(22)) && !early) || (tendsFire(plan) && !plan.expected && time >= at(11) && time < at(13));
  const p = state.person;
  const a = (state.autonomy ??= createAutonomy(p.seed));
  const pause = onBreak(plan, time);
  const mode = night
    ? 'night'
    : pause
      ? 'pause'
      : early || (time >= plan.start - 600 && time < plan.end)
        ? 'duty'
        : 'home';
  const company = mode === 'home' && inn && hooks.meetingSpace === inn.spaceId && !p.urgent.includes('energy');
  const place = company ? hooks.meetingPlace : undefined;
  const disabled = paused || invalid || !home || !plan.sites;
  const trip = a.trip;
  const activity = trip?.offer.activity;
  const partner = activity === 'visit' ? hooks.companion?.(npc.id) : undefined;
  const separated =
    activity === 'visit' &&
    trip &&
    (!partner ||
      String(partner.id) !== trip.counterpart ||
      partner.spaceId !== trip.destination.spaceId ||
      (place ? !present(place, trip.destination) :
        Math.abs(partner.x - trip.destination.x) + Math.abs(partner.y - trip.destination.y) !== tile));
  const mapHere = trip && present(npc, trip.destination) ? collision(npc.spaceId) : null;
  // An old route can outlive a furniture edit or reassignment. Verify its anchor
  // against the current catalog before the final tick can debit any inventory.
  const stale =
    trip &&
    activity &&
    activity !== 'visit' &&
    (activity === 'service'
      ? !present(trip.destination, plan.post)
      : activity === 'fish' || !plan.sites?.[activity].some((point) => present(point, trip.destination)));
  const obstructed =
    stale || (trip && present(npc, trip.destination) && (!mapHere || positionCollides(npc, mapHere)));
  if (
    disabled ||
    separated ||
    obstructed ||
    !trip ||
    npc.moving ||
    !present(npc, trip.destination) ||
    p.current?.offer.id !== trip.offer.id ||
    (activity === 'service' && (!onShift(plan, time) || !present(npc, plan.post)))
  )
    p.current = null;
  if (trip && (separated || obstructed))
    failed(a, p, trip.offer.activity, separated ? 'My neighbour left' : 'Destination blocked');
  const behindCounter = plan.end - plan.start >= Math.round((day * 13) / 24);
  for (let i = elapsed - 1; i >= 0; i--)
    settleAttendance(
      p,
      a,
      npc.id,
      tick - i,
      hooks,
      hooks.sheltered === undefined ? npc.spaceId === 0 : !hooks.sheltered,
      behindCounter,
    );
  const coverage = (attending: boolean) => {
    const previous = a.station;
    if (
      previous &&
      (!attending || previous.role !== plan.stationRole || !present(previous.post, plan.post))
    ) {
      hooks.staffing?.({ npcId: npc.id, tick, attending: false, ...previous });
      delete a.station;
    }
    if (attending && !a.station) {
      a.station = { role: plan.stationRole, post: plan.post };
      hooks.staffing?.({ npcId: npc.id, tick, attending: true, ...a.station });
    }
    a.attending = attending;
  };
  if (disabled || !home || !plan.sites) {
    coverage(false);
    delete a.decision;
    a.thought = paused ? 'I am taking a moment.' : 'I cannot follow my routine.';
    return stop('idle');
  }
  const enterprise = hooks.enterprise;
  const enterpriseActive =
    !!enterprise &&
    !night &&
    mode !== 'duty' &&
    !early &&
    p.urgent.length === 0 &&
    time >= enterprise.departTick &&
    time < enterprise.endTick &&
    homesteadDoor(enterprise.spaceId, true, lookup) !== null;
  if (stranded) {
    // Their place or their bed was moved to another house while they were indoors.
    p.current = null;
    coverage(false);
    delete a.trip;
    delete a.decision;
    state.path = [];
    state.goal = '';
    const { exit } = home;
    return { ...stop('walking'), ...(home.within ? home.position : site(0, exit.toTileX, exit.toTileY)) };
  }
  let goal: Site;
  if (enterpriseActive) {
    delete a.trip;
    delete a.decision;
    p.current = null;
    coverage(false);
    goal = enterprise.workpoint;
    if (present(npc, goal)) {
      const mapHere = collision(npc.spaceId);
      if (!mapHere || positionCollides(npc, mapHere)) return stop('blocked');
      state.path = [];
      state.goal = '';
      delete state.trail;
      if (npc.moving) return stop('waiting');
      return {
        x: npc.x,
        y: npc.y,
        spaceId: npc.spaceId,
        moving: false,
        facing: enterprise.facing,
        wanderDirection: 'working',
      };
    }
  } else {
    const decision = [
      mode,
      plan.stationRole,
      ...p.urgent,
      !!hooks.raining,
      !!hooks.hot,
      !!hooks.cold,
      !!hooks.sheltered,
      ...(company ? [atInn ? 'inn' : 'to inn'] : []),
      ...(plan.called ? ['called'] : []),
    ].join('/');
    if ((!a.trip && !company) || a.decision !== decision ||
        (a.trip?.offer.activity !== 'visit' && p.tick >= (a.reconsider ?? 0))) {
      a.decision = decision;
      a.reconsider = p.tick + 120;
      // In worlds without inventory, avoid sending those who work far from the
      // village off their post for purchases that can never be completed.
      const sites =
        (home.ferry || home.passage) && !hooks.consume && mode === 'duty' ? { ...plan.sites, meal: [], drink: [] } : plan.sites;
      const chosen = plan.called ? { offer: { id: 'service', activity: 'service' as const, durationTicks: 120, commitment: 100 }, destination: plan.post, counterpart: '' } : chooseTrip(p, a, mode, plan.post, sites, npc, hooks, collision);
      if (
        !chosen ||
        !a.trip ||
        chosen.offer.id !== a.trip.offer.id ||
        !present(chosen.destination, a.trip.destination) ||
        chosen.counterpart !== a.trip.counterpart
      )
        p.current = null;
      if (chosen) a.trip = chosen;
      else delete a.trip;
    }
    goal = a.trip?.destination ?? home.position;
    // Only claim a place on entering the room. Guests talk across the
    // table from their own place instead of all walking to the same tile.
    if (!a.trip && company && inn) goal = place ?? inn.places[0]!;
    const serving =
      a.trip?.offer.activity === 'service' && onShift(plan, time) && present(npc, goal) && !npc.moving;
    coverage(serving);
    if (present(npc, goal)) {
      state.path = [];
      state.goal = '';
      delete state.trail;
      if (place && present(npc, place) && (!a.trip || a.trip.offer.activity === 'visit')) {
        if (a.trip && !npc.moving) p.current ??= { offer: a.trip.offer, endTick: p.tick + a.trip.offer.durationTicks };
        const other = a.trip ? partner ?? hooks.companion?.(npc.id) : hooks.companion?.(npc.id);
        const facing = !other || place.seated ? place.facing
          : Math.abs(other.x - npc.x) >= Math.abs(other.y - npc.y)
            ? other.x > npc.x ? 'right' : 'left'
            : other.y > npc.y ? 'down' : 'up';
        return { ...stop(a.trip ? 'break' : 'home'), facing };
      }
      if (!a.trip) return stop(mode === 'duty' || night ? 'blocked' : 'home');
      const { offer } = a.trip;
      if (npc.moving || (offer.activity === 'service' && !serving)) return stop('waiting');
      p.current ??= { offer, endTick: p.tick + offer.durationTicks };
      if (offer.activity === 'sleep') {
        state.bed = home.id;
        return stop('sleep');
      }
      return stop(serving ? (fishing(plan, npc.wanderDirection) ? npc.wanderDirection : 'working') : 'break');
    }
  }
  // Inside a building, local activities do not depend on the street being
  // available. Before leaving, validate both ends of the entire commute.
  const travelling = !npc.spaceId || npc.spaceId !== goal.spaceId;
  const homeDoor = travelling ? door(home, home.position.spaceId, !npc.spaceId, lookup) : null;
  const dutyDoor = travelling && home.duty ? door(home.duty, plan.post.spaceId, !npc.spaceId, lookup) : null;
  const innDoor = travelling && inn && (atInn || goal.spaceId === inn.spaceId)
    ? door(inn, inn.spaceId, !npc.spaceId, lookup) : null;
  const doorLeg =
    npc.spaceId === goal.spaceId
      ? null
      : npc.spaceId !== 0
        ? npc.spaceId === home.position.spaceId
          ? homeDoor
          : npc.spaceId === plan.post.spaceId
            ? dutyDoor
            : atInn ? innDoor : homesteadDoor(npc.spaceId, false, lookup)
        : goal.spaceId === home.position.spaceId
          ? homeDoor
          : goal.spaceId === plan.post.spaceId
            ? dutyDoor
            : goal.spaceId === inn?.spaceId ? innDoor : homesteadDoor(goal.spaceId, true, lookup);
  if (
    travelling &&
    !inHomestead &&
    (!homeDoor || home.ferry === null || (home.duty !== undefined && !dutyDoor))
  ) {
    delete a.decision;
    a.thought = 'I cannot get through the door.';
    return stop('blocked');
  }
  // Home and work can lie on one side while they are still on the other, after a move. Then the ferry takes them home, once.
  const ferryNet = home.ferry !== undefined ? home.ferry : hooks.ferry ?? home.passage;
  const ferry = ferryNet && crossing(ferryNet, npc, doorLeg?.from ?? goal);
  const portal = ferry || doorLeg;
  if (!portal && npc.spaceId !== goal.spaceId) return stop('blocked');
  const target = portal?.from ?? goal;
  const key = [target.spaceId, target.x, target.y].join('/');
  if (state.goal !== key) {
    state.path = [];
    state.retry = 0;
    state.goal = key;
    delete state.trail;
  }
  if (tick < state.retry) return stop('blocked');
  const map = collision(npc.spaceId);
  if (!map) return stop('blocked');
  // A room redesigned while they were in it can leave a resident inside a new wall. Put them on the doormat.
  if (npc.spaceId && !inHomestead && positionCollides(npc, map)) {
    const entry =
      npc.spaceId === home.position.spaceId ? home.enter : npc.spaceId === plan.post.spaceId ? home.duty?.enter : atInn ? inn?.enter : null;
    const doormat = entry && site(npc.spaceId, entry.toTileX, entry.toTileY);
    if (!doormat || positionCollides(doormat, map)) return stop('blocked');
    state.path = [];
    state.goal = '';
    return { ...stop('walking'), ...doormat };
  }
  if (portal && present(npc, portal.from)) {
    if (ferry && plan.trail && (hooks.raining || hooks.ferryBusy?.(ferry.from, ferry.to))) return stop('waiting');
    const dest = collision(portal.to.spaceId);
    if (!dest || positionCollides(portal.from, map) || positionCollides(portal.to, dest))
      return stop('blocked');
    state.path = [];
    state.goal = '';
    delete state.trail;
    return { ...stop('walking'), ...portal.to, ...(npc.deck === true ? { deck: false } : {}) };
  }
  const leg =
    plan.trail?.length && !npc.spaceId && ferryNet && (ferry === ferryNet.inbound || (!ferry && !harbourSide(Math.floor(npc.x / tile), Math.floor(npc.y / tile))))
      ? delveWaypoint(state, npc, target, !!ferry, plan.trail)
      : plan.role === 'delve_quartermaster' &&
    !npc.spaceId &&
    home.ferry &&
    (ferry === home.ferry.inbound || (!ferry && dutyDoor && doorLeg === dutyDoor))
      ? delveWaypoint(state, npc, target, !!ferry)
      : target;
  if (!state.path.length) {
    if (canPlan()) {
      const via = place?.via && same(place, leg) ? place.via : undefined;
      state.path = route(map, npc, via ?? leg);
      if (via && (state.path.length || same(npc, via))) state.path.push({ x: leg.x, y: leg.y });
    }
    else {
      // Clear an arrival tile while waiting for the shared planner. Continue
      // one tile away from the reverse threshold only on a clear aisle.
      const arrival = npc.spaceId ? home.enter : home.exit;
      const reverse = npc.spaceId ? home.exit : home.enter;
      const landing = site(npc.spaceId, arrival.toTileX, arrival.toTileY);
      const dx = arrival.toTileX - reverse.fromTileX;
      const dy = arrival.toTileY - reverse.fromTileY;
      if (
        (npc.spaceId && npc.spaceId !== home.position.spaceId) ||
        !present(npc, landing) ||
        Math.abs(dx) + Math.abs(dy) !== 1
      )
        return stop('waiting');
      const clear = { x: npc.x + dx * tile, y: npc.y + dy * tile };
      if (!advance(map, npc, clear, tile / pixel)) return stop('waiting');
      state.path = [clear];
    }
  }
  const waypoint = state.path[0];
  const next = waypoint && walk(map, npc, waypoint, hooks.stride);
  if (!next || !waypoint) {
    state.path = [];
    state.retry = tick + 60;
    if (a.trip) {
      const id = a.trip.offer.activity;
      const approach = (a.approach ??= {});
      approach[id] = (approach[id] ?? 0) + 1;
      failed(a, p, id, 'Route blocked');
    }
    return stop('blocked');
  }
  if (same(next, waypoint)) state.path.shift();
  const facing = next.x < npc.x ? 'left' : next.x > npc.x ? 'right' : next.y < npc.y ? 'up' : 'down';
  return { ...stop('walking'), ...next, facing, moving: true };
}

// Server-only. Call after tickResidents with the current calendar tick.
// A schedule or a saved intent alone never supplies labour.
export function residentAttending(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  npcId: bigint,
  calendarTick: bigint,
  cover?: ResidentHooks['cover'],
) {
  const p = residentRoster(registry, cover).find((p) => p.id === npcId);
  return !!p && atPost(ctx, p) && onShift(p, Number(calendarTick % BigInt(day)));
}
/** At work at their own place, also in the hours they only stay on for somebody new. Wages go by the shift, a fire does not. */
export function residentAtPost(ctx: WorldReducerContext, registry: ContentRegistry, npcId: bigint) {
  const p = residentRoster(registry).find((p) => p.id === npcId);
  return !!p && atPost(ctx, p);
}
function atPost(ctx: WorldReducerContext, p: Plan) {
  const npc = ctx.db.world_npc.id.find(p.id);
  return !!(
    p.home &&
    npc &&
    npc.health &&
    !npc.moving &&
    (npc.wanderDirection === 'working' || fishing(p, npc.wanderDirection)) &&
    present(npc, p.post) &&
    ![...ctx.db.active_dialogue.by_npc.filter(p.id)].length
  );
}

/** Restrict the default conversation search to members of this town. */
export function residentHooksForPlan(
  ctx: WorldReducerContext,
  hooks: ResidentHooks,
  plan: Plan,
  roster: readonly { id: bigint }[],
): ResidentHooks {
  return {
    ...hooks,
    companion:
      hooks.companion ??
      ((id) => {
        for (const other of roster) {
          if (other.id === id) continue;
          const peer = ctx.db.world_npc.id.find(other.id);
          if (
            peer &&
            peer.health &&
            !peer.moving &&
            ['break', 'home'].includes(peer.wanderDirection) &&
            (peer.spaceId === plan.post.spaceId || peer.spaceId === plan.home?.position.spaceId) &&
            ![...ctx.db.active_dialogue.by_npc.filter(peer.id)].length
          )
            return peer;
        }
      }),
  };
}

/** How far a body has gone on since it was last looked at: never more than a second's worth, as nobody lived the rest. */
export const bodySteps = (lead: CalendarLead, authority: bigint, elapsed: number): number =>
  Number(calendarStepsBetween(lead, authority - BigInt(Math.min(20, elapsed)), authority));

export function tickResidents(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  collision: (space: number, definition: string) => CollisionMap | null,
  write: (npc: NonNullable<ReturnType<WorldReducerContext['db']['world_npc']['id']['find']>>) => void,
  islandAvailable: boolean,
  hooks: ResidentHooks = {},
  lead: CalendarLead = calendar - authority,
) {
  const owned = new Set<bigint>();
  let planned = false;
  hooks = { stride: residentStride(registry), ...hooks };
  const roster = residentRoster(registry, hooks.cover);
  if (roster.length < villageHomes.length) {
    for (const role of villageHomes.map(([id]) => id.replace(/^npc:(willow_)?/, '')))
      if (!roster.some((p) => p.role === role) && ctx.db.resident_routine.role.find(role))
        ctx.db.resident_routine.role.delete(role);
  }
  for (const plan of roster) {
    owned.add(plan.id);
    const npc = ctx.db.world_npc.id.find(plan.id);
    const old = ctx.db.resident_routine.role.find(plan.role);
    if (!npc) {
      if (old && hooks.staffing) {
        const station = (JSON.parse(old.state) as State).autonomy?.station;
        if (station)
          hooks.staffing({ npcId: old.npcId, tick: Number(authority), attending: false, ...station });
      }
      if (old) ctx.db.resident_routine.role.delete(plan.role);
      continue;
    }
    const paused =
      (!islandAvailable && npc.spaceId === 0) ||
      [...ctx.db.active_dialogue.by_npc.filter(plan.id)].length > 0 ||
      npc.rider !== undefined ||
      hooks.taken?.(plan.id) === true;
    const elapsed = old?.npcId === plan.id ? Number(authority - old.lastTick) : 1;
    if (elapsed <= 0) continue;
    const time = Number(calendar % BigInt(day));
    const stable =
      npc.wanderDirection === 'working'
        ? present(npc, plan.post) && onShift(plan, time)
        : !!(
            plan.home &&
            ['sleep', 'home'].includes(npc.wanderDirection) &&
            present(npc, plan.home.position)
          );
    if (
      old?.npcId === plan.id &&
      plan.home &&
      npc.health &&
      !paused &&
      !npc.moving &&
      stable &&
      elapsed < 20 &&
      old.calendarTick + calendarStepsBetween(lead, old.lastTick, authority) === calendar &&
      ![0, plan.start - 600, plan.start, plan.pause, plan.pause + BREAK_TICKS, plan.end, at(22)].includes(time) &&
      (authority + plan.id) % 20n !== 0n
    )
      continue;
    const state: State = old?.npcId === plan.id ? JSON.parse(old.state) : newRoutine(plan.id);
    // Only our own bounded stationary skips can contribute attended time.
    if (elapsed > 20 || (elapsed > 1 && !stable)) state.person.current = null;
    const next = residentStep(
      plan,
      npc,
      state,
      time,
      Number(authority),
      paused,
      (id) => ctx.db.space_portal.id.find(id),
      (space) => collision(space, plan.definition),
      () => {
        if (planned) return false;
        planned = true;
        return true;
      },
      bodySteps(lead, authority, elapsed),
      residentHooksForPlan(ctx, hooks, plan, roster),
    );
    const row = {
      role: plan.role,
      npcId: plan.id,
      lastTick: authority,
      calendarTick: calendar,
      state: JSON.stringify(state),
    };
    if (old) ctx.db.resident_routine.role.update(row);
    else ctx.db.resident_routine.insert(row);
    if (
      !present(npc, next) ||
      next.moving !== npc.moving ||
      next.wanderDirection !== npc.wanderDirection ||
      next.facing !== npc.facing
    )
      write({ ...npc, ...next, authorityTick: authority });
  }
  return owned;
}
