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
import { createResident, stepResident, type Opportunity, type Resident } from '../../sim/src/living/intentions.js';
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
type Actor = Site & { id: bigint; health: number; moving: boolean; wanderDirection: string; facing: string };
type State = { person: Resident; goal: string; path: Point[]; retry: number; bed: string };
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
        ? { position: site(interior.spaceId, x, y + 1), id: interior.spaceId + '/' + bed.id, enter, exit }
        : null;
    return [
      {
        role,
        id: BigInt(actor.runtimeId),
        definition: actor.id,
        post,
        home,
        facing: actor.facing,
        start: at(start),
        end: at(end),
        pause: at(Math.floor((start + end) / 2)),
      },
    ];
  });
}
export function residentRoster(registry: ContentRegistry) {
  let rows = plans.get(registry);
  if (!rows) {
    rows = buildRoster(registry);
    plans.set(registry, rows);
  }
  return rows;
}
type Plan = ReturnType<typeof buildRoster>[number];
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
  return { resources, chests, combatTargets, chunkScope: new Set(scope.keys()) };
}

const relief: Opportunity[] = (['meal', 'drink', 'toilet', 'wash', 'visit', 'fish', 'rest'] as const).map(
  (activity) => ({ id: activity, activity, durationTicks: 60 }),
);
const service: Opportunity[] = [{ id: 'shift', activity: 'service', durationTicks: 120, commitment: 100 }];
const sleep: Opportunity[] = [{ id: 'bed', activity: 'sleep', durationTicks: day }];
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
  return { person: createResident(Number(id)), goal: '', path: [], retry: 0, bed: '' };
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
  const resting = home && present(npc, home.position);
  const serving = onShift(plan, time) && present(npc, plan.post);
  const offHours = time >= plan.end || time < plan.start - 600;
  const offers =
    paused || invalid || npc.moving
      ? []
      : resting && (night || state.person.urgent.includes('energy'))
        ? sleep
        : serving
          ? service
          : resting || npc.wanderDirection === 'break'
            ? relief
            : [];
  // Settle skipped stationary ticks without inventing travel or replaying downtime.
  for (let i = 1; i < elapsed; i++) {
    const previous = state.person.current?.offer;
    state.person = stepResident(state.person, {
      offers: previous ? [previous] : [],
      day: Math.floor((tick - i) / day),
    }).resident;
  }
  state.person = stepResident(state.person, { offers, day: Math.floor(tick / day) }).resident;
  if (paused || invalid || !home) return stop('idle');
  if (npc.spaceId === 0 && !door(plan, true, lookup)) return stop('blocked');
  const exhausted = state.person.urgent.includes('energy');
  const off = offHours || exhausted;
  const urgent = state.person.urgent.length > 0 && !night && !exhausted;
  const takingBreak = !off && (urgent || (time >= plan.pause && time < plan.pause + 375));
  let goal = off ? home.position : plan.post;
  if (takingBreak) {
    const map = collision(plan.post.spaceId);
    const next =
      map &&
      (
        [
          [0, 2],
          [2, 0],
          [-2, 0],
          [0, -2],
        ] as const
      )
        .map(([dx, dy]) => ({ ...plan.post, x: plan.post.x + dx * tile, y: plan.post.y + dy * tile }))
        .find((p) => !positionCollides(p, map));
    if (next) goal = next;
  }
  if (present(npc, goal)) {
    state.path = [];
    state.goal = '';
    if (off) {
      state.bed = home.id;
      return stop(night || exhausted ? 'sleep' : 'home');
    }
    return stop(
      takingBreak
        ? 'break'
        : serving && !npc.moving && state.person.current?.offer.activity === 'service'
          ? 'working'
          : 'waiting',
    );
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
    if (!dest || positionCollides(portal.from, map) || positionCollides(portal.to, dest)) return stop('blocked');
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
) {
  const p = residentRoster(registry).find((p) => p.id === npcId);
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

export function tickResidents(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  collision: (space: number, definition: string) => CollisionMap | null,
  write: (npc: NonNullable<ReturnType<WorldReducerContext['db']['world_npc']['id']['find']>>) => void,
  islandAvailable: boolean,
) {
  const owned = new Set<bigint>();
  let planned = false;
  const roster = residentRoster(registry);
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
      if (old) ctx.db.resident_routine.role.delete(plan.role);
      continue;
    }
    const paused =
      (!islandAvailable && npc.spaceId === 0) ||
      [...ctx.db.active_dialogue.by_npc.filter(plan.id)].length > 0 ||
      npc.rider !== undefined;
    const elapsed = old?.npcId === plan.id ? Number(authority - old.lastTick) : 1;
    const time = Number(calendar % BigInt(day));
    const stable =
      npc.wanderDirection === 'working'
        ? present(npc, plan.post) && onShift(plan, time)
        : npc.wanderDirection === 'break' ||
          !!(plan.home && ['sleep', 'home'].includes(npc.wanderDirection) && present(npc, plan.home.position));
    if (
      old?.npcId === plan.id &&
      plan.home &&
      npc.health &&
      !paused &&
      !npc.moving &&
      stable &&
      elapsed > 0 &&
      elapsed < 20 &&
      old.calendarTick + BigInt(elapsed) === calendar &&
      ![0, plan.start - 600, plan.start, plan.pause, plan.pause + 375, plan.end, at(22)].includes(time) &&
      (authority + plan.id) % 20n !== 0n
    )
      continue;
    const state: State = old?.npcId === plan.id ? JSON.parse(old.state) : newRoutine(plan.id);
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
