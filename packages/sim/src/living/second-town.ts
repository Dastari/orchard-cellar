import type { ContentRegistry } from '../content/registry.js';
import { runtimeHearthInteriorForSpace } from '../hearth-interiors.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { validateTownPackage, type ProductionTown, type TownPackage } from './towns.js';

const tick = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);

// The candidate registry must already include the reviewed Yarrow Fold definitions.
// Resolve by content ID, never by the building style shared with Willowharbour.
export function secondTownCandidate(registry: ContentRegistry): TownPackage {
  const town: ProductionTown = {
    id: 'yarrow-fold',
    budgetBronze: 600,
    sites: [],
    routes: [],
    rooms: [],
    households: [],
    residents: [],
    services: [],
    businesses: [],
    shifts: [],
  };
  for (const [building, role, action, open, close] of [
    ['barn', 'packer', 'carry', 8, 14],
    ['general_store', 'outfitter', 'serve', 10, 17],
  ] as const) {
    const actor = registry.npcs.get(`npc:yarrow_${building}`);
    const space = registry.spaces.get(`space:yarrow_${building}`);
    const inside = space && runtimeHearthInteriorForSpace(registry, space.spaceId);
    const enter = space?.portals?.find((p) => p.toSpace === space.id);
    const exit = space?.portals?.find((p) => p.fromSpace === space.id);
    const beds = inside?.furniture.filter((f) => f.kind.endsWith('_bed'));
    if (
      !actor ||
      !space ||
      !inside ||
      !enter ||
      !exit ||
      actor.home.spaceId !== space.spaceId ||
      beds?.length !== 1
    )
      throw Error('Missing or ambiguous Yarrow Fold definitions for ' + building);
    const door = building + '-door';
    const hours = { start: tick(open), end: tick(close) };
    town.sites.push(
      { id: door, spaceId: 0, tileX: enter.fromTileX, tileY: enter.fromTileY },
      { id: building, spaceId: space.spaceId, ...inside.arrival },
      { id: role, ...actor.home },
    );
    town.routes.push({
      id: building,
      from: door,
      to: building,
      enterPortal: enter.runtimeId,
      exitPortal: exit.runtimeId,
    });
    town.rooms.push({ id: building, site: building, bed: beds[0]!.id });
    town.households.push(building);
    town.residents.push({
      runtimeId: actor.runtimeId,
      household: building,
      room: building,
      walletBronze: 20,
    });
    town.businesses.push({ id: building, budgetBronze: 300 });
    town.services.push({ id: role, site: role, action, ...hours });
    town.shifts.push({
      id: role,
      role,
      business: building,
      service: role,
      resident: actor.runtimeId,
      relief: [],
      payBronze: 30,
      ...hours,
    });
  }
  const pkg: TownPackage = {
    version: 2,
    contentHash: registry.contentHash,
    towns: [town],
  };
  validateTownPackage(registry, pkg);
  return pkg;
}
