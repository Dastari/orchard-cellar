import { type ContentRegistry } from '../content/registry.js';
import { runtimeHearthInteriorForSpace } from '../hearth-interiors.js';
import { runtimeHearthFerryNetwork } from '../hearth-travel.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { validateTownPackage, type ProductionTown, type TownPackage } from './towns.js';
import plans from '../../../assets/content/second-town.json' with { type: 'json' };

const at = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);

/** Build a normal Studio package, bound to the actual content revision being staged. */
export function ferryTownPackage(registry: ContentRegistry, plan = plans[0]!): TownPackage {
  const { id, business, budgetBronze, workers } = plan;
  const landing = runtimeHearthFerryNetwork(registry)?.byId.get(plan.landing);
  if (!landing || landing.dangerous) throw Error('Missing freight landing');
  const town: ProductionTown = {
    id, budgetBronze, businesses: [{ id: business, budgetBronze }],
    sites: [{ id: 'loading', spaceId: 0, tileX: plan.loading[0]!, tileY: plan.loading[1]! }, { id: 'landing', spaceId: 0, ...landing.arrival }],
    routes: [], rooms: [], households: [], residents: [], services: [], shifts: [],
  };
  for (const [i, [x, y]] of plan.waypoints.entries())
    town.sites.push({ id: 'way-' + i, spaceId: 0, tileX: x!, tileY: y! });
  for (const worker of workers) {
    const actor = registry.npcs.get(worker.actor);
    const space = [...registry.spaces.values()].find(s => s.spaceId === actor?.home.spaceId);
    const room = space && runtimeHearthInteriorForSpace(registry, space.spaceId);
    const bed = room?.furniture.find(f => f.kind.endsWith('_bed') && f.tileX === worker.bed[0] && f.tileY === worker.bed[1]);
    const enter = space?.portals?.find(p => p.toSpace === space.id);
    const exit = space?.portals?.find(p => p.fromSpace === space.id);
    if (!actor || !space || !room || !bed || !enter || !exit) throw Error('Missing home for ' + worker.actor);
    const home = space.id.slice(6), door = home + '-door';
    if (!town.households.includes(home)) {
      town.households.push(home);
      town.sites.push({ id: door, spaceId: 0, tileX: enter.fromTileX, tileY: enter.fromTileY },
        { id: home, spaceId: space.spaceId, ...room.arrival });
      town.routes.push({ id: home, from: door, to: home, enterPortal: enter.runtimeId, exitPortal: exit.runtimeId });
    }
    const { role, post } = worker;
    const hours = { start: at(worker.start), end: at(worker.end) };
    const point = post ? { spaceId: 0, tileX: post[0]!, tileY: post[1]! } : actor.home;
    town.sites.push({ id: role, ...point });
    town.rooms.push({ id: role, site: home, bed: bed.id });
    town.residents.push({ runtimeId: actor.runtimeId, household: home, room: role, walletBronze: worker.wallet });
    const action = role === 'cook' ? 'cook' : role === 'outfitter' ? 'serve' : 'carry';
    town.services.push({ id: role, site: role, action, ...hours });
    town.shifts.push({ id: role, role, business, service: role, resident: actor.runtimeId, relief: [], payBronze: worker.pay, ...hours });
  }
  const pkg: TownPackage = { version: 2, contentHash: registry.contentHash, towns: [town] };
  validateTownPackage(registry, pkg);
  return pkg;
}
