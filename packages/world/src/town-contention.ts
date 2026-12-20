import { FIRST_HOMESTEAD_SPACE_ID } from '@orchard/sim';
import { fixtureAt } from './resident-autonomy.js';
import { present, site, type Site } from './resident-route.js';
import type { residentStep } from './residents.js';

type Plan = Parameters<typeof residentStep>[0];
type State = Parameters<typeof residentStep>[2];
type Actor = Parameters<typeof residentStep>[1];
type Step = ReturnType<typeof residentStep>;
const key = (p: Site) => [p.spaceId, p.x, p.y].join('/');

function fixture(plan: Plan, state: State, position: Site) {
  const trip = state.autonomy?.trip;
  if (!trip || !present(position, trip.destination) || !plan.sites || !plan.home) return;
  const activity = trip.offer.activity;
  if (activity === 'fish' || activity === 'service' || activity === 'visit') return;
  // Resolve against current content, including trips saved before queues existed.
  const point = plan.sites[activity].find((p) => present(position, p));
  if (point) return fixtureAt(point) ?? 'bed/' + plan.home.id;
}

export function townContention(
  rows: { plan: Plan; state: State; npc: Actor | null; held: boolean }[],
  tick: number,
) {
  const claims = new Map<string, bigint>();
  const doors = new Map<string, string>();
  // Only doorway landings need physical occupancy. Housemates share a
  // portal pair, and legacy saves can have multiple actors on one tile.
  const indexed = new Set<string>();
  const occupied = new Map<string, number>();
  for (const { plan } of rows) {
    if (!plan.home || indexed.has(plan.home.enter.runtimeId)) continue;
    indexed.add(plan.home.enter.runtimeId);
    const { enter, exit, position } = plan.home;
    for (const [door, from, to] of [
      [enter, 0, position.spaceId],
      [exit, position.spaceId, 0],
    ] as const) {
      doors.set(key(site(from, door.fromTileX, door.fromTileY)), 'door/' + enter.runtimeId);
      doors.set(key(site(to, door.toTileX, door.toTileY)), 'door/' + enter.runtimeId);
    }
  }
  for (const { plan, npc, held, state } of rows) {
    if (!npc) continue;
    const at = key(npc);
    if (doors.has(at)) occupied.set(at, (occupied.get(at) ?? 0) + 1);
    if (
      held ||
      state.autonomy?.queue ||
      (!state.person.current && !npc.moving && npc.wanderDirection !== 'waiting')
    )
      continue;
    const id = fixture(plan, state, npc);
    if (!id) continue;
    // Repair overlapping legacy activities before either can complete twice.
    if (claims.has(id)) {
      state.person.current = null;
      state.bed = '';
      state.autonomy!.queue = { resource: id, since: tick };
    } else claims.set(id, plan.id);
  }
  return (plan: Plan, state: State, npc: Actor, next: Step, held: boolean) => {
    const a = state.autonomy!;
    const resource = held ? undefined : fixture(plan, state, next);
    const crossing = next.spaceId !== npc.spaceId;
    const moved = !present(npc, next);
    const target = moved ? key(next) : '';
    const homesteadDoor =
      crossing &&
      !doors.has(target) &&
      npc.spaceId !== plan.home?.position.spaceId &&
      next.spaceId !== plan.home?.position.spaceId &&
      (npc.spaceId >= FIRST_HOMESTEAD_SPACE_ID || next.spaceId >= FIRST_HOMESTEAD_SPACE_ID)
        ? 'homestead/' + Math.max(npc.spaceId, next.spaceId)
        : undefined;
    const door = doors.get(target) ?? homesteadDoor;
    const blocked = (id: string) => claims.has(id) && claims.get(id) !== plan.id;
    const wait =
      resource && blocked(resource)
        ? resource
        : door && (blocked(door) || occupied.get(target))
          ? door
          : undefined;
    if (wait) {
      if (a.queue?.resource !== wait) a.queue = { resource: wait, since: tick };
      state.person.current = null;
      state.bed = '';
      // residentStep may already have consumed the last waypoint or portal.
      if (!present(npc, next) && !crossing) state.path.unshift({ x: next.x, y: next.y });
      a.thought = 'I am waiting my turn.';
      return {
        x: npc.x,
        y: npc.y,
        spaceId: npc.spaceId,
        moving: false,
        facing: npc.facing,
        wanderDirection: 'waiting',
      };
    }
    // A denied search must keep its place even when shift changes line up
    // with the roster rotation. Waiting at a destination is not a search.
    if (!held && next.wanderDirection === 'waiting' && state.goal && !moved && !state.path.length) {
      if (a.queue?.resource !== 'route') a.queue = { resource: 'route', since: tick };
    } else delete a.queue;
    if (resource) claims.set(resource, plan.id);
    if (door && crossing) claims.set(door, plan.id);
    if (moved) {
      const origin = key(npc);
      const count = occupied.get(origin);
      if (count) occupied.set(origin, count - 1);
      if (door) occupied.set(target, 1);
    }
    return next;
  };
}
