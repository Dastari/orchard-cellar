import type { ContentRegistry } from '../content/registry.js';
import { AUTHORITY_TICKS_PER_DAY } from '../time.js';
import { overnightRoute, validateTownPlan, type TownPlan } from './towns.js';

type Route = ReturnType<typeof overnightRoute>;
type Phase = 'outside' | 'reserved' | 'inbound' | 'resting' | 'sleeping' | 'outbound' | 'returned';
type Reason = 'unknown-resident' | 'wrong-bed' | 'bed-taken' | 'stale-generation'
  | 'missed-night' | 'busy' | 'invalid-phase' | 'blocked-route' | 'interrupted';

export type OvernightCommand = {
  tick: number;
  runtimeId: string;
  // Compare and increment on every accepted command, including pause and resume.
  generation: number;
} & ({ kind: 'check-in'; bed: string } | { kind: 'block' | 'interrupt' | 'resume' });

export interface OvernightSave {
  tick: number;
  planKey: string;
  commands: readonly OvernightCommand[];
}

interface Resident {
  runtimeId: string;
  generation: number;
  phase: Phase;
  position: { spaceId: number; tileX: number; tileY: number };
  waypoint: number;
  paused: 'blocked-route' | 'interrupted' | null;
  missed: boolean;
  sleepTick: number;
  wakeTick: number;
  sleptTicks: number;
  nextTick: number | null;
}

function holdsBed(person: Resident) {
  return !person.missed && ['reserved', 'inbound', 'resting', 'sleeping'].includes(person.phase);
}

function outside(registry: ContentRegistry, route: Route): Resident {
  return {
    runtimeId: route.runtimeId, generation: 0, phase: 'outside', waypoint: -1,
    position: { spaceId: registry.spaces.get(route.enter.fromSpace)!.spaceId,
      tileX: route.enter.fromTileX, tileY: route.enter.fromTileY },
    paused: null, missed: false, sleepTick: 0, wakeTick: 0, sleptTicks: 0, nextTick: null,
  };
}

// A portal crossing or a waypoint costs one rehearsal tick. Jump over idle time.
function advance(registry: ContentRegistry, route: Route, p: Resident, until: number) {
  while (p.nextTick !== null && p.nextTick <= until) {
    const tick: number = p.nextTick;
    p.nextTick = tick + 1;
    if (p.phase === 'sleeping') {
      p.phase = 'outbound';
      p.waypoint = 0;
    } else if (p.phase === 'resting') {
      p.phase = 'sleeping';
      p.nextTick = p.wakeTick;
    } else if (p.phase === 'outbound') {
      const tile = route.outbound[++p.waypoint];
      if (tile) p.position = { spaceId: p.position.spaceId, ...tile };
      else {
        p.position = { spaceId: registry.spaces.get(route.exit.toSpace)!.spaceId,
          tileX: route.exit.toTileX, tileY: route.exit.toTileY };
        p.phase = 'returned';
        p.nextTick = null;
      }
    } else {
      p.phase = 'inbound';
      p.position = { spaceId: registry.spaces.get(route.enter.toSpace)!.spaceId,
        ...route.inbound[++p.waypoint]! };
      if (p.waypoint === route.inbound.length - 1) {
        if (tick >= p.wakeTick) {
          p.missed = true;
          p.phase = 'outbound';
          p.waypoint = 0;
        } else {
          p.sleepTick = Math.max(tick, p.sleepTick);
          p.phase = 'resting';
          p.nextTick = p.sleepTick;
        }
      }
    }
  }
  if (p.paused && holdsBed(p) && until >= p.wakeTick) {
    p.missed = true;
    if (p.phase === 'reserved') {
      p.phase = 'outside';
      p.paused = null;
    }
  }
  if (p.phase === 'inbound' && until >= p.wakeTick) p.missed = true;
  if (p.phase === 'sleeping' || p.phase === 'outbound' || p.phase === 'returned') {
    p.sleptTicks = p.missed ? 0 : Math.min(until, p.wakeTick) - p.sleepTick;
  }
}

function validTick(tick: number) {
  if (!Number.isSafeInteger(tick) || tick < 0 || tick > Number.MAX_SAFE_INTEGER - 2 * AUTHORITY_TICKS_PER_DAY) {
    throw new Error('Invalid authority tick');
  }
}

/** Save the command journal and tick with the same plan. Replay reconstructs all
 * occupancy from validated assignments. Equal-tick commands follow journal order,
 * after scheduled transitions. No live NPC or registry state is written. */
export function rehearseOvernight(registry: ContentRegistry, plan: TownPlan,
  commands: readonly OvernightCommand[], until: number, saved?: OvernightSave) {
  validateTownPlan(registry, plan);
  validTick(until);
  const planKey = JSON.stringify(plan);
  if (saved) {
    validTick(saved.tick);
    if (saved.planKey !== planKey) throw new Error('Stale overnight plan');
    if (until < saved.tick || commands.some(c => c.tick < saved.tick)
      || saved.commands.some(c => c.tick > saved.tick)) throw new Error('Invalid save boundary');
  }
  const journal = [...(saved?.commands ?? []), ...commands];
  const actors = new Map(plan.towns.flatMap(town => town.residents.map(({ runtimeId }) => {
    const route = overnightRoute(registry, plan, town.id, runtimeId);
    return [runtimeId, { route, person: outside(registry, route) }] as const;
  })));
  const results: { tick: number; runtimeId: string; reason: Reason | null }[] = [];
  function apply(command: OvernightCommand): Reason | null {
    const actor = actors.get(command.runtimeId);
    if (!actor) return 'unknown-resident';
    const { route, person: p } = actor;
    const { tick, kind } = command;
    if (command.generation !== p.generation) return 'stale-generation';
    if (kind === 'check-in') {
      if (command.bed !== route.bed) {
        const occupied = [...actors.values()].some(other => other.route.enter.toSpace === route.enter.toSpace
          && other.route.bed === command.bed && holdsBed(other.person));
        return occupied ? 'bed-taken' : 'wrong-bed';
      }
      if (p.phase !== 'outside' && p.phase !== 'returned') return 'busy';
      const dawn = tick - tick % AUTHORITY_TICKS_PER_DAY;
      if (tick + route.inbound.length >= dawn + route.wakeTick) return 'missed-night';
      Object.assign(p, outside(registry, route), { generation: p.generation, phase: 'reserved',
        sleepTick: dawn + route.sleepTick, wakeTick: dawn + route.wakeTick, nextTick: tick + 1 });
    } else if (kind === 'resume') {
      if (!p.paused) return 'invalid-phase';
      p.paused = null;
      p.nextTick = tick + 1;
    } else {
      if (kind !== 'block' && kind !== 'interrupt') throw new Error('Invalid overnight command');
      if (p.paused || !['reserved', 'inbound', 'outbound'].includes(p.phase)) return 'invalid-phase';
      p.paused = kind === 'block' ? 'blocked-route' : 'interrupted';
      p.nextTick = null;
    }
    p.generation++;
    return p.paused;
  }

  function settle(tick: number) {
    for (const { route, person } of actors.values()) advance(registry, route, person, tick);
  }
  let lastTick = 0;
  for (const command of journal) {
    validTick(command.tick);
    if (command.tick < lastTick || command.tick > until) throw new Error('Out-of-order journal tick');
    lastTick = command.tick;
    settle(lastTick);
    results.push({ tick: lastTick, runtimeId: command.runtimeId, reason: apply(command) });
  }
  settle(until);
  const rows = [...actors.values()];
  return { tick: until, save: { tick: until, planKey, commands: structuredClone(journal) },
    results, residents: rows.map(a => a.person),
    occupancy: rows.filter(a => holdsBed(a.person)).map(({ route, person }) => ({
      space: route.enter.toSpace, bed: route.bed, runtimeId: person.runtimeId,
      generation: person.generation, sleeping: person.phase === 'sleeping',
    })) };
}
