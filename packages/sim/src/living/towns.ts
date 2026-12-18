import type { ContentRegistry } from '../content/registry.js';
import { runtimeHearthFerryNetwork } from '../hearth-travel.js';
import { hearthInteriorCollision, runtimeHearthInteriorForSpace } from '../hearth-interiors.js';
import { movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET, positionCollides } from '../movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from '../state.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';

type Tile = { tileX: number; tileY: number };
type Site = Tile & { id: string; spaceId: number };
type Room = { id: string; site: string; bed: string };
type Resident = { runtimeId: string; household: string; room: string; walletBronze: number };
type Route = { id: string; from: string; to: string; enterPortal: string; exitPortal: string };
// Times are authority ticks since dawn. Intervals are half-open within one service day.
type Hours = { start: number; end: number };
type Service = Hours & { id: string; site: string; action: string };
type Shift = Hours & { resident: string; service: string; payBronze: number };
export interface Town {
  id: string;
  budgetBronze: number;
  sites: Site[];
  routes: Route[];
  rooms: Room[];
  households: string[];
  residents: Resident[];
  services: Service[];
  shifts: Shift[];
}
export interface TownPlan { version: 1; contentHash: string; towns: Town[] }

const tick = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const same = (a: Tile, b: Tile) => a.tileX === b.tileX && a.tileY === b.tileY;
const at = (p: Tile) => ({
  x: (p.tileX + .5) * TILE_SIZE_FIXED,
  y: (p.tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET,
});

// For small room previews only. Sample each pixel so a tile step cannot skip thin furniture.
export function walkInterior(map: CollisionMap, start: Tile, goal: Tile) {
  const queue = [start];
  const key = (p: Tile) => p.tileY * map.width + p.tileX;
  const parent = new Map<number, Tile | null>([[key(start), null]]);
  if (positionCollides(at(start), map)) throw new Error('Blocked route start');
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]!;
    if (same(p, goal)) {
      const path: Tile[] = [];
      for (let q: Tile | null = p; q; q = parent.get(key(q))!) path.push(q);
      return path.reverse();
    }
    for (const [dx, dy] of [[0,-1],[-1,0],[1,0],[0,1]] as const) {
      const next = { tileX: p.tileX + dx, tileY: p.tileY + dy };
      if (next.tileX < 0 || next.tileY < 0 || next.tileX >= map.width || next.tileY >= map.height
        || parent.has(key(next)) || positionCollides(at(next), map)) continue;
      let pos = at(p);
      for (let s = 0; s < TILE_SIZE_FIXED; s += FIXED_UNITS_PER_PIXEL) {
        const dest = { x: pos.x + dx * FIXED_UNITS_PER_PIXEL, y: pos.y + dy * FIXED_UNITS_PER_PIXEL };
        if (!movementPositionAllowed(pos, dest, map)) break;
        pos = dest;
      }
      if (pos.x !== at(next).x || pos.y !== at(next).y) continue;
      parent.set(key(next), p);
      queue.push(next);
    }
  }
  throw new Error('Unreachable interior destination');
}

function indexed<T extends { id: string }>(rows: readonly T[]) {
  const result = new Map<string, T>();
  for (const row of rows) {
    if (!row.id || result.has(row.id)) throw new Error('Invalid or duplicate ID ' + row.id);
    result.set(row.id, row);
  }
  return result;
}

function amount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid bronze amount');
  return n;
}
function hours(h: Hours) {
  if (!Number.isInteger(h.start) || !Number.isInteger(h.end) || h.start < 0
    || h.end > AUTHORITY_TICKS_PER_DAY || h.start >= h.end) throw new Error('Invalid hours');
}

function portalPair(registry: ContentRegistry, town: Town, route: Route) {
  const outside = town.sites.find(s => s.id === route.from);
  const inside = town.sites.find(s => s.id === route.to);
  const space = [...registry.spaces.values()].find(s => !s.retired && s.spaceId === inside?.spaceId);
  const enter = space?.portals?.find(p => p.runtimeId === route.enterPortal);
  const exit = space?.portals?.find(p => p.runtimeId === route.exitPortal);
  const exterior = enter && registry.spaces.get(enter.fromSpace);
  const inn = space && runtimeHearthInteriorForSpace(registry, space.spaceId);
  if (!outside || !inside || !space || !enter || !exit || !inn || !exterior || exterior.retired
    || exterior.spaceId !== outside.spaceId || exterior.spaceId === space.spaceId
    || enter.toSpace !== space.id || exit.fromSpace !== space.id || exit.toSpace !== exterior.id
    || enter.fromTileX !== outside.tileX || enter.fromTileY !== outside.tileY
    || !same(inside, inn.arrival) || enter.toTileX !== inn.arrival.tileX || enter.toTileY !== inn.arrival.tileY
    || exit.fromTileX !== inn.exit.tileX || exit.fromTileY !== inn.exit.tileY
    || Math.abs(exit.toTileX - outside.tileX) + Math.abs(exit.toTileY - outside.tileY) > 1) {
    throw new Error('Invalid portal pair ' + route.id);
  }
  return { inn, enter, exit };
}

export function validateTownPlan(registry: ContentRegistry, plan: TownPlan) {
  if (plan.version !== 1 || plan.contentHash !== registry.contentHash) throw new Error('Stale town plan');
  indexed(plan.towns);
  const residents = new Set<string>();
  const beds = new Set<string>();
  for (const town of plan.towns) {
    const sites = indexed(town.sites);
    const rooms = indexed(town.rooms);
    const services = indexed(town.services);
    indexed(town.households.map(id => ({ id })));
    indexed(town.routes);
    for (const site of sites.values()) {
      const space = [...registry.spaces.values()].find(s => !s.retired && s.spaceId === site.spaceId);
      if (!space || [site.tileX, site.tileY].some(n => !Number.isInteger(n) || n < 0 || n >= space.sizeTiles)) {
        throw new Error('Invalid site ' + site.id);
      }
    }
    for (const route of town.routes) portalPair(registry, town, route);
    const assigned = new Set<string>();
    for (const room of rooms.values()) {
      const site = sites.get(room.site);
      const interior = site && runtimeHearthInteriorForSpace(registry, site.spaceId);
      if (!interior?.furniture.some(f => f.id === room.bed && f.kind.endsWith('_bed'))
        || !town.routes.some(r => r.to === room.site)) throw new Error('Missing bed or access route');
      const key = interior.spaceId + '/' + room.bed;
      if (beds.has(key)) throw new Error('Duplicate bed ' + key);
      beds.add(key);
    }
    for (const person of town.residents) {
      const id = person.runtimeId;
      if (!id || residents.has(id) || ![...registry.npcs.values()].some(n => !n.mount && !n.retired && n.runtimeId === id)) {
        throw new Error('Duplicate or unknown resident ' + id);
      }
      residents.add(id);
      if (!town.households.includes(person.household) || !rooms.has(person.room)) throw new Error('Invalid home');
      if (assigned.has(person.room)) throw new Error('Duplicate bed assignment');
      assigned.add(person.room);
      amount(person.walletBronze);
    }
    for (const service of services.values()) {
      hours(service);
      if (!sites.has(service.site) || !['cook', 'serve', 'carry'].includes(service.action)) throw new Error('Invalid service');
    }
    let remaining = amount(town.budgetBronze);
    const shifts = new Map<string, Shift[]>();
    for (const shift of town.shifts) {
      hours(shift);
      const service = services.get(shift.service);
      const prior = shifts.get(shift.resident) ?? [];
      if (!service || shift.start < service.start || shift.end > service.end
        || !town.residents.some(r => r.runtimeId === shift.resident)
        || prior.some(s => s.start < shift.end && shift.start < s.end)) throw new Error('Invalid shift');
      prior.push(shift);
      shifts.set(shift.resident, prior);
      remaining -= amount(shift.payBronze);
      if (remaining < 0) throw new Error('Unfunded shifts in ' + town.id);
    }
  }
}

export function innFixture(registry: ContentRegistry): TownPlan {
  function actor(id: string) {
    const npc = registry.npcs.get('npc:' + id);
    if (!npc || npc.retired || npc.mount) throw new Error('Missing fixture actor ' + id);
    return npc;
  }
  const cook = actor('willow_cook'), keeper = actor('willow_innkeeper');
  const inn = runtimeHearthInteriorForSpace(registry, cook.home.spaceId);
  const portals = registry.spaces.get('space:willow_inn')?.portals;
  const enter = portals?.find(p => p.portalKind === 'willow_inn_enter');
  const exit = portals?.find(p => p.portalKind === 'willow_inn_exit');
  const beds = inn?.furniture.filter(f => f.kind.endsWith('_bed') && f.tileY === 6).sort((a,b) => a.tileX - b.tileX);
  if (!inn || !enter || !exit || beds?.length !== 2) throw new Error('Inn layout changed');
  const network = runtimeHearthFerryNetwork(registry);
  const harbour = network?.byId.get('willowharbour');
  if (!network || !harbour) throw new Error('Missing Willowharbour landing');
  const service = { id: 'supper', site: 'kitchen', action: 'cook', start: tick(14), end: tick(19) };
  const willow: Town = {
    id: 'willowharbour', budgetBronze: 500,
    sites: [
      { id: 'door', spaceId: 0, tileX: enter.fromTileX, tileY: enter.fromTileY },
      { id: 'inn', spaceId: inn.spaceId, ...inn.arrival }, { id: 'kitchen', ...cook.home },
      { id: 'landing', spaceId: network.spaceId, ...harbour.arrival },
      { id: 'ferry', spaceId: network.spaceId, ...harbour.threshold },
      { id: 'store', ...actor('willow_storekeeper').home },
    ],
    routes: [{ id: 'front-door', from: 'door', to: 'inn', enterPortal: enter.runtimeId, exitPortal: exit.runtimeId }],
    rooms: [{ id: 'east', bed: beds[1]!.id, site: 'inn' }, { id: 'west', bed: beds[0]!.id, site: 'inn' }],
    households: ['nell', 'mara'],
    residents: [ { runtimeId: cook.runtimeId, household: 'nell', room: 'east', walletBronze: 0 },
      { runtimeId: keeper.runtimeId, household: 'mara', room: 'west', walletBronze: 0 } ],
    services: [service],
    shifts: [{ resident: cook.runtimeId, service: 'supper', start: tick(14), end: tick(18), payBronze: 30 }],
  };
  // An unstaffed second kitchen tests local identifiers without duplicating actual occupants.
  const control: Town = { id: 'control', budgetBronze: 100, sites: [{ id: 'kitchen', spaceId: 0, tileX: 1, tileY: 1 }],
    routes: [], rooms: [], households: [], residents: [], services: [{ ...service }], shifts: [] };
  return { version: 1, contentHash: registry.contentHash, towns: [willow, control] };
}

export function overnightRoute(registry: ContentRegistry, plan: TownPlan, townId: string, runtimeId: string) {
  validateTownPlan(registry, plan);
  const town = plan.towns.find(t => t.id === townId);
  const resident = town?.residents.find(r => r.runtimeId === runtimeId);
  if (!town || !resident) throw new Error('Resident outside town');
  const room = town.rooms.find(r => r.id === resident.room)!;
  const route = town.routes.find(r => r.to === room.site)!;
  const { inn, enter, exit } = portalPair(registry, town, route);
  const bed = inn.furniture.find(f => f.id === room.bed)!;
  const map = hearthInteriorCollision(registry, inn.spaceId)!;
  const beside = { tileX: bed.tileX, tileY: bed.tileY + 1 };
  return { townId, runtimeId, room: room.id, bed: bed.id, enter, inbound: walkInterior(map, inn.arrival, beside),
    sleepTick: tick(22), wakeTick: AUTHORITY_TICKS_PER_DAY, outbound: walkInterior(map, beside, inn.exit), exit };
}
