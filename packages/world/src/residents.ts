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
  activeHearthInteriors,
  AUTHORITY_TICKS_PER_DAY as day,
  dayProgressAtClockTime,
  SURVIVAL_CHUNK_TILES,
  positionCollides,
  TILE_SIZE_FIXED as tile,
  type CollisionMap,
  type ContentRegistry,
} from '@orchard/sim';
import { tickCollisionChunkScope } from './tick-collision-scope.js';

import { harbourHomes, kitchenHours } from '../../sim/src/living/harbour.js';
import { createResident, type Resident } from '../../sim/src/living/intentions.js';
import { advance, present, route, same, site, type Point, type Site } from './resident-route.js';
import type { WorldReducerContext } from './index.js';

const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * day);
type Portal = {
  fromSpace: number;
  toSpace: number;
  fromTileX: number;
  fromTileY: number;
  toTileX: number;
  toTileY: number;
};
type Actor = Site & {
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
  bed: string;
  autonomy?: Autonomy;
};
const plans = new WeakMap<ContentRegistry, ReturnType<typeof buildRoster>>();
function buildRoster(registry: ContentRegistry) {
  const interiors = activeHearthInteriors(registry);
  return harbourHomes.flatMap(([role, kind, [x, y]]) => {
    const actor = registry.npcs.get('npc:willow_' + role);
    if (!actor || actor.retired || actor.mount || actor.spawnPolicy === 'dynamic') return [];
    const interior = interiors.find((i) => i.kind === kind);
    const bed = interior?.furniture.find((f) => f.tileX === x && f.tileY === y && f.kind.endsWith('_bed'));
    const space = [...registry.spaces.values()].find((s) => s.spaceId === interior?.spaceId && !s.retired);
    const enter = space?.portals?.find((p) => p.toSpace === space.id && p.fromSpace === 'space:island');
    const exit = space?.portals?.find((p) => p.fromSpace === space.id && p.toSpace === 'space:island');
    const [start, end]: readonly [number, number] =
      role === 'cook' ? kitchenHours : role === 'innkeeper' ? [7, 21] : [8, 18];
    const post = site(actor.home.spaceId, actor.home.tileX, actor.home.tileY);
    const home =
      interior && bed && enter && exit && (!post.spaceId || post.spaceId === interior.spaceId)
        ? {
            position: site(interior.spaceId, x, y + 1),
            id: interior.spaceId + '/' + bed.id,
            enter,
            exit,
          }
        : null;
    return [
      {
        role,
        stationRole: role,
        id: BigInt(actor.runtimeId),
        definition: actor.id,
        post,
        home,
        sites: home && interior ? activitySites(interior.furniture, home.position) : null,
        facing: actor.facing,
        start: at(start),
        end: at(end),
        pause: at(Math.floor((start + end) / 2)),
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
  if (!owner?.home || !worker?.home || owner.post.spaceId !== worker.post.spaceId) return rows;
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
};
// Prefetch dynamic rows only near current outdoor walkers and exit landings.
// The next step is always rechecked, even if a distant chunk was not loaded.
export function residentStreetRows(ctx: WorldReducerContext, registry: ContentRegistry) {
  const points = [];
  for (const p of residentRoster(registry)) {
    if (p.post.spaceId !== 0 || !p.home) continue;
    const npc = ctx.db.world_npc.id.find(p.id);
    if (npc?.spaceId === 0) points.push(npc);
    else if (npc?.spaceId === p.home.position.spaceId)
      points.push({
        chunkX: Math.floor(p.home.exit.toTileX / SURVIVAL_CHUNK_TILES),
        chunkY: Math.floor(p.home.exit.toTileY / SURVIVAL_CHUNK_TILES),
      });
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

const onShift = (p: Plan, time: number) =>
  time >= p.start && time < p.end && !(time >= p.pause && time < p.pause + 375);

function door(plan: Plan, outside: boolean, lookup: (id: number) => Portal | null) {
  if (!plan.home) return null;
  const { enter, exit, position } = plan.home;
  for (const p of [enter, exit]) {
    const row = lookup(Number(p.runtimeId));
    if (
      !row ||
      row.fromSpace !== (p === enter ? 0 : position.spaceId) ||
      row.toSpace !== (p === enter ? position.spaceId : 0) ||
      row.fromTileX !== p.fromTileX ||
      row.fromTileY !== p.fromTileY ||
      row.toTileX !== p.toTileX ||
      row.toTileY !== p.toTileY
    )
      return null;
  }
  const p = outside ? enter : exit;
  return {
    from: site(outside ? 0 : position.spaceId, p.fromTileX, p.fromTileY),
    to: site(outside ? position.spaceId : 0, p.toTileX, p.toTileY),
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
  elapsed = 1,
  hooks: ResidentHooks = {},
) {
  const stop = (activity: string) => ({
    x: npc.x,
    y: npc.y,
    spaceId: npc.spaceId,
    moving: false,
    facing: activity === 'working' ? plan.facing : npc.facing,
    wanderDirection: activity,
  });
  const home = plan.home;
  state.bed = '';
  const invalid =
    !home || !npc.health || (npc.spaceId !== plan.post.spaceId && npc.spaceId !== home.position.spaceId);
  const night = time >= at(22);
  const p = state.person;
  const a = (state.autonomy ??= createAutonomy(p.seed));
  const pause = time >= plan.pause && time < plan.pause + 375;
  const mode = night
    ? 'night'
    : pause
      ? 'pause'
      : time >= plan.start - 600 && time < plan.end
        ? 'duty'
        : 'home';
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
      Math.abs(partner.x - trip.destination.x) + Math.abs(partner.y - trip.destination.y) !== tile);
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
  for (let i = Math.max(1, elapsed) - 1; i >= 0; i--)
    settleAttendance(p, a, npc.id, tick - i, hooks, npc.spaceId === 0);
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
  if (npc.spaceId === 0 && !door(plan, true, lookup)) {
    coverage(false);
    p.current = null;
    delete a.decision;
    a.thought = 'I cannot get through the door.';
    return stop('blocked');
  }
  const decision = [mode, plan.stationRole, ...p.urgent, !!hooks.raining, !!hooks.hot].join('/');
  if (!a.trip || a.decision !== decision || p.tick >= (a.reconsider ?? 0)) {
    a.decision = decision;
    a.reconsider = p.tick + 120;
    const chosen = chooseTrip(p, a, mode, plan.post, plan.sites, npc, hooks, collision);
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
  const goal = a.trip?.destination ?? home.position;
  const serving =
    a.trip?.offer.activity === 'service' && onShift(plan, time) && present(npc, goal) && !npc.moving;
  coverage(serving);
  if (present(npc, goal)) {
    state.path = [];
    state.goal = '';
    if (!a.trip) return stop(mode === 'duty' || night ? 'blocked' : 'home');
    const { offer } = a.trip;
    if (npc.moving || (offer.activity === 'service' && !serving)) return stop('waiting');
    p.current ??= { offer, endTick: p.tick + offer.durationTicks };
    if (offer.activity === 'sleep') {
      state.bed = home.id;
      return stop('sleep');
    }
    return stop(serving ? 'working' : 'break');
  }
  const portal = npc.spaceId === goal.spaceId ? null : door(plan, npc.spaceId === 0, lookup);
  if (!portal && npc.spaceId !== goal.spaceId) return stop('blocked');
  const target = portal?.from ?? goal;
  const key = [target.spaceId, target.x, target.y].join('/');
  if (state.goal !== key) {
    state.path = [];
    state.retry = 0;
    state.goal = key;
  }
  if (tick < state.retry) return stop('blocked');
  const map = collision(npc.spaceId);
  if (!map) return stop('blocked');
  if (portal && present(npc, portal.from)) {
    const dest = collision(portal.to.spaceId);
    if (!dest || positionCollides(portal.from, map) || positionCollides(portal.to, dest))
      return stop('blocked');
    state.path = [];
    state.goal = '';
    return { ...stop('walking'), ...portal.to };
  }
  if (!state.path.length) {
    if (!canPlan()) return stop('waiting');
    state.path = route(map, npc, target);
  }
  const waypoint = state.path[0];
  const next = waypoint && advance(map, npc, waypoint);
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
  const npc = ctx.db.world_npc.id.find(npcId);
  return !!(
    p?.home &&
    npc &&
    npc.health &&
    !npc.moving &&
    npc.wanderDirection === 'working' &&
    present(npc, p.post) &&
    onShift(p, Number(calendarTick % BigInt(day))) &&
    ![...ctx.db.active_dialogue.by_npc.filter(npcId)].length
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

export function tickResidents(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  collision: (space: number, definition: string) => CollisionMap | null,
  write: (npc: NonNullable<ReturnType<WorldReducerContext['db']['world_npc']['id']['find']>>) => void,
  islandAvailable: boolean,
  hooks: ResidentHooks = {},
) {
  const owned = new Set<bigint>();
  let planned = false;
  const roster = residentRoster(registry, hooks.cover);
  if (roster.length < harbourHomes.length) {
    for (const [role] of harbourHomes)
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
      npc.rider !== undefined;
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
      old.calendarTick + BigInt(elapsed) === calendar &&
      ![0, plan.start - 600, plan.start, plan.pause, plan.pause + 375, plan.end, at(22)].includes(time) &&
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
      Math.min(20, elapsed),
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
