import { kitchenHours } from './harbour.js';
import type { ContentRegistry } from '../content/registry.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { createResident, stepResident } from './intentions.js';
import type { Needs } from './needs.js';
import type { Town } from './towns.js';

type Position = Omit<Town['sites'][number], 'id'>;
type Assignment = {
  runtimeId: string;
  depart: number;
  /** Validated by the caller for collision and portals. Includes home and station.
   * Each edge takes one authority tick and must be reversible. */
  path: readonly Position[];
  levels?: Partial<Needs>;
};

export interface WorkplaceShift {
  town: string;
  id: string;
  station: Town['sites'][number];
  start: number;
  end: number;
  worker: Assignment | null;
}

export type ShiftCommand = { town: string; shift: string; tick: number } & (
  | { kind: 'block' | 'resume' }
  | { kind: 'needs'; events: Partial<Needs> }
);

export interface ShiftSave {
  tick: number;
  planKey: string;
  commands: readonly ShiftCommand[];
}

type Kind = 'depart' | 'waypoint' | 'arrive' | 'blocked' | 'resumed' | 'serve' | 'handover'
  | 'vacant' | 'missed' | 'interrupted' | 'leave' | 'returned';

export interface ShiftTransition {
  town: string;
  shift: string;
  station: string;
  runtimeId: string | null;
  tick: number;
  kind: Kind;
  position: Position | null;
}

export interface Coverage {
  town: string;
  station: string;
  runtimeId: string;
  start: number;
  end: number;
}

const validTick = (n: number) => Number.isSafeInteger(n) && n >= 0;
const same = (a: Position, b: Position) =>
  a.spaceId === b.spaceId && a.tileX === b.tileX && a.tileY === b.tileY;
const validPosition = (p: Position) => [p.spaceId, p.tileX, p.tileY].every(validTick);
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function validate(plan: readonly WorkplaceShift[]) {
  for (const [i, s] of plan.entries()) {
    const w = s.worker;
    if (!s.town || !s.id || !s.station.id || !validPosition(s.station)
      || !validTick(s.start) || !validTick(s.end) || s.end <= s.start
      || s.end - s.start > AUTHORITY_TICKS_PER_DAY) throw new Error('Invalid workplace shift');
    if (w && (!w.runtimeId || !validTick(w.depart) || w.depart >= s.end
      || w.path.length < 2 || !w.path.every(validPosition) || !same(w.path[w.path.length - 1]!, s.station))) {
      throw new Error('Invalid commute');
    }
    for (const other of plan.slice(0, i)) {
      if (s.town !== other.town) continue;
      if (s.id === other.id) throw new Error('Duplicate shift');
      if (s.station.id === other.station.id && (!same(s.station, other.station)
        || (s.start < other.end && other.start < s.end))) throw new Error('Station conflict');
      // Reserve the return journey too. A delayed return is checked during replay.
      const v = other.worker;
      if (w && v && w.runtimeId === v.runtimeId && w.depart < other.end + v.path.length - 1
        && v.depart < s.end + w.path.length - 1) throw new Error('Resident conflict');
    }
  }
}

/** Replay a small offline roster. Commands apply before movement at their tick.
 * A blocked edge holds the resident in place, including on the return trip.
 * Urgent needs cancel this assignment and the resident retraces the walked prefix. */
export function rehearseShifts(plan: readonly WorkplaceShift[], commands: readonly ShiftCommand[],
  until: number, saved?: ShiftSave) {
  validate(plan);
  const planKey = JSON.stringify(plan);
  if (saved && saved.planKey !== planKey) throw new Error('Stale shift plan');
  if (!validTick(until) || (saved && (!validTick(saved.tick) || saved.tick > until
    || saved.commands.some(c => c.tick > saved.tick) || commands.some(c => c.tick <= saved.tick)))) {
    throw new Error('Invalid save boundary');
  }
  const journal = [...(saved?.commands ?? []), ...commands];
  const inputs = new Map<WorkplaceShift, Map<number, ShiftCommand>>();
  for (const c of journal) {
    const s = plan.find(row => row.town === c.town && row.id === c.shift);
    if (!s?.worker || !validTick(c.tick) || c.tick < s.worker.depart || c.tick > until) {
      throw new Error('Invalid shift command');
    }
    const byTick = inputs.get(s) ?? new Map<number, ShiftCommand>();
    if (byTick.has(c.tick)) throw new Error('Conflicting shift commands');
    byTick.set(c.tick, c);
    inputs.set(s, byTick);
  }

  const transitions: ShiftTransition[] = [];
  const coverage: Coverage[] = [];
  const busy = new Map<string, number>();
  const roster = [...plan].sort((a, b) => (a.worker?.depart ?? a.start) - (b.worker?.depart ?? b.start)
    || compare(a.town, b.town) || compare(a.id, b.id));
  for (const s of roster) {
    const { town, id, station, start, end, worker } = s;
    let index = 0;
    function log(tick: number, kind: Kind) {
      transitions.push({ town, shift: id, station: station.id, tick, kind,
        runtimeId: worker?.runtimeId ?? null, position: worker?.path[index] ?? null });
    }
    if (!worker) {
      if (start <= until) log(start, 'vacant');
      continue;
    }
    const { depart, runtimeId, path } = worker;
    if (depart > until) {
      if (start <= until) log(start, 'vacant');
      continue;
    }
    const key = JSON.stringify([town, runtimeId]);
    if ((busy.get(key) ?? 0) > depart) throw new Error('Delayed return overlaps commute');
    busy.set(key, Infinity);
    let resident = { ...createResident(Number(runtimeId), worker.levels), tick: depart - 1 };
    const byTick = inputs.get(s);
    let blocked = false;
    let returning = false;
    let service: Coverage | undefined;
    if (start < depart) log(start, 'vacant');
    log(depart, 'depart');
    for (let tick = depart; tick <= until; tick++) {
      const command = byTick?.get(tick);
      if (command && command.kind !== 'needs') {
        blocked = command.kind === 'block';
        log(tick, blocked ? 'blocked' : 'resumed');
      }
      if (!returning && tick > depart && tick < end && !blocked && index < path.length - 1) {
        index++;
        log(tick, index === path.length - 1 ? 'arrive' : 'waypoint');
      }
      if (!returning) {
        const ready = tick >= start && tick < end && index === path.length - 1;
        resident = stepResident(resident, {
          day: Math.floor(tick / AUTHORITY_TICKS_PER_DAY),
          ...(command?.kind === 'needs' && { events: command.events }),
          offers: ready ? [{ id, activity: 'service', durationTicks: end - tick }] : [],
        }).resident;
        if (tick === end || resident.urgent.length) {
          if (tick < end) log(tick, 'interrupted');
          if (!service) log(tick, 'missed');
          if (service && tick < end) log(tick, 'vacant');
          if (tick <= start && start <= until) log(start, 'vacant');
          log(tick, 'leave');
          returning = true;
        } else if (ready && resident.current && !service) {
          service = { town, station: station.id, runtimeId, start: tick, end: tick + 1 };
          coverage.push(service);
          log(tick, 'serve');
        } else if (tick === start && !service) log(tick, 'vacant');
        if (!returning && service) service.end = tick + 1;
      } else if (!blocked) {
        index--;
        if (index > 0) log(tick, 'waypoint');
      }
      if (returning && index === 0) {
        if (byTick && [...byTick.keys()].some(t => t > tick)) throw new Error('Command after return');
        log(tick, 'returned');
        busy.set(key, tick);
        break;
      }
      // Nothing changes while stranded on the way home. Avoid scanning idle days.
      if (returning && blocked) {
        const next = [...(byTick?.keys() ?? [])].filter(t => t > tick).sort((a, b) => a - b)[0];
        if (next === undefined) break;
        tick = next - 1;
      }
    }
  }
  // A handover requires uninterrupted presence across the boundary.
  for (const event of transitions) {
    if (event.kind === 'serve' && coverage.some(c => c.town === event.town
      && c.station === event.station && c.end === event.tick && c.runtimeId !== event.runtimeId)) {
      event.kind = 'handover';
    }
  }
  transitions.sort((a, b) => a.tick - b.tick || compare(a.town, b.town) || compare(a.shift, b.shift));
  return { transitions, coverage, save: { tick: until, planKey, commands: journal } };
}

export function whoCanServe(result: ReturnType<typeof rehearseShifts>, town: string, station: string, tick: number) {
  if (!validTick(tick) || tick > result.save.tick) throw new Error('Outside rehearsal');
  return result.coverage.find(c => c.town === town && c.station === station && c.start <= tick && tick < c.end)
    ?.runtimeId ?? null;
}

/** Illustrative roster only. The courier walks via the landing to the receiving
 * tile. Stock transfers and wages remain the delivery ledger's responsibility. */
export function willowharbourShifts(registry: ContentRegistry,
  routes: Record<'landing' | 'courier' | 'kitchen', { position: Position; path: readonly Position[] }>) {
  const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
  function assignment(id: keyof typeof routes, role: string, hour: number, finish: number): WorkplaceShift {
    const actor = registry.npcs.get('npc:willow_' + role);
    if (!actor || actor.retired || actor.mount) throw new Error('Missing worker ' + role);
    const { position, path } = routes[id];
    return { town: 'willowharbour', id, station: { ...position, id }, start: at(hour), end: at(finish),
      worker: { runtimeId: actor.runtimeId, depart: at(hour) - path.length + 1, path } };
  }
  if (!routes.courier.path.slice(0, -1).some(p => same(p, routes.landing.position))) {
    throw new Error('Courier must visit the landing');
  }
  return [
    assignment('landing', 'resident_farmer', 13, 15),
    assignment('courier', 'resident_orchard', 14, 15),
    assignment('kitchen', 'cook', ...kitchenHours),
  ];
}
