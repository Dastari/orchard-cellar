/** Live checks for a `room_plan` space while it is being drawn in Studio, in plain words. */
import {
  FIXED_UNITS_PER_PIXEL as U,
  positionCollides,
  type ContentRegistry,
  type ObjectContentDefinition,
  type SpaceContentDefinition,
  type SpacePortalContentDefinition,
} from '@orchard/sim';
import { roomPlanProblems, type RoomPlan } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';

export type RoomFaultKind = 'plan' | 'unreachable' | 'one_way_door' | 'blocked_door' | 'missing_recipe';

export interface RoomFault {
  readonly kind: RoomFaultKind;
  readonly words: string;
  /** Native pixel coordinate in the space to pan/focus to, if known. */
  readonly at?: readonly [x: number, y: number];
  /** Portal index when a portal has no matching return door. */
  readonly portalIndex?: number;
  /** Thing index when a furniture piece has no recipe or is outside. */
  readonly thingIndex?: number;
}

export interface RoomCheckResult {
  readonly faults: readonly RoomFault[];
  /** Native pixel points of unreachable open floor (sampled on a 4px grid) for red overlay marks. */
  readonly unreachable: readonly (readonly [x: number, y: number])[];
}

/** Architectural wall pieces (doors, arches, stairs, windows, rails) are part of the shell, not craftable furniture. */
const STRUCTURAL = /_(?:door|arch|stair|window|rail)(?:_|$)/u;
/** Spaces that are guild halls or public buildings, exempt from the house-furniture recipe rule. */
const PUBLIC_OR_GUILD = /(?:^|:)(?:mage_tower|willow_|frost_light_hall|grave_light_hall|delve_|marlow_tent|guild_|public_)/u;

/** Whether this space is treated as a guild or public building by default. */
export function isGuildOrPublicSpace(space: Pick<SpaceContentDefinition, 'id' | 'name' | 'ownerOnly'>): boolean {
  return PUBLIC_OR_GUILD.test(space.id) || /\b(?:guild|hall|inn|tower|shop|workshop|smithy|grange|archive|store|conservatory)\b/iu.test(space.name);
}

/** Whether a room object is craftable furniture with an active recipe in the registry. */
export function furnitureHasRecipe(registry: ContentRegistry, objectId: `object:${string}`): boolean {
  const definition = registry.objects.get(objectId);
  if (definition === undefined) return false;
  const itemId = definition.components.placement?.item;
  if (itemId === undefined) return false;
  for (const recipe of registry.recipes.values()) {
    if (recipe.retired !== true && recipe.output.item === itemId) return true;
  }
  return false;
}

/** Whether a placed room object counts as furniture subject to the house recipe rule. */
export function isCheckedFurniture(definition: ObjectContentDefinition | undefined): boolean {
  if (definition === undefined) return false;
  if (STRUCTURAL.test(definition.id)) return false;
  const tags = definition.components.identity?.tags ?? [];
  return tags.includes('furniture') || definition.components.furniture !== undefined || definition.id.includes('furniture');
}

const STEP = 2;
/** Pocket threshold in STEP×STEP samples (~80 native px², matching packages/tools/src/bounds/room.test.ts). */
const MIN_POCKET_SAMPLES = Math.ceil(80 / (STEP * STEP));

function spaceName(allSpaces: ReadonlyMap<string, SpaceContentDefinition>, id: string): string {
  if (id === 'space:island') return 'Main island';
  return allSpaces.get(id)?.name ?? id.replace(/^space:/u, '').replaceAll('_', ' ');
}

function portalCount(spaces: Iterable<SpaceContentDefinition>, fromSpace: string, toSpace: string): number {
  let count = 0;
  for (const space of spaces) {
    if (space.retired === true) continue;
    for (const portal of space.portals ?? []) {
      if (portal.fromSpace === fromSpace && portal.toSpace === toSpace) count += 1;
    }
  }
  return count;
}

/** Runs all live room checks for a `room_plan` space: geometry, reachability, doors, and furniture recipes. */
export function checkRoomPlanSpace(
  registry: ContentRegistry,
  space: SpaceContentDefinition,
  options: { readonly guildOrPublic?: boolean } = {},
): RoomCheckResult {
  const plan: RoomPlan | undefined = space.roomPlan;
  if (plan === undefined) return { faults: [], unreachable: [] };

  const faults: RoomFault[] = [];
  const unreachable: [number, number][] = [];

  // Build a view of the registry that includes this edited draft space.
  const spacesMap = new Map(registry.spaces);
  spacesMap.set(space.id, space);
  const liveRegistry: ContentRegistry = { ...registry, spaces: spacesMap };

  // 1. Geometry / structure problems from sim.
  for (const message of roomPlanProblems(plan, space.sizeTiles)) {
    faults.push({ kind: 'plan', words: `${message[0]!.toUpperCase()}${message.slice(1)}.` });
  }

  // 2. Reachability and door clearance (if basic plan collision is valid).
  const collision = roomPlanCollisionForSpace(liveRegistry, space.spaceId);
  if (collision !== null) {
    const sizePx = collision.width * 16;
    const grid = Math.floor(sizePx / STEP);
    const free = new Uint8Array(grid * grid);
    const seen = new Uint8Array(grid * grid);

    for (let gy = 4; gy < grid - 4; gy += 1) {
      const y = gy * STEP;
      for (let gx = 4; gx < grid - 4; gx += 1) {
        const x = gx * STEP;
        if (!positionCollides({ x: x * U, y: y * U }, collision)) free[gy * grid + gx] = 1;
      }
    }

    const startGx = Math.floor((plan.arrival[0] * 16 + 8) / STEP);
    const startGy = Math.floor((plan.arrival[1] * 16 + 12) / STEP);
    const startIdx = startGy * grid + startGx;
    const arrivalBlocked = startGx < 0 || startGy < 0 || startGx >= grid || startGy >= grid || free[startIdx] !== 1;

    if (arrivalBlocked) {
      faults.push({
        kind: 'blocked_door',
        words: `Something stands in the way of the arrival door at ${plan.arrival[0]}, ${plan.arrival[1]}.`,
        at: [plan.arrival[0] * 16 + 8, plan.arrival[1] * 16 + 8],
      });
    } else {
      const queue = [startIdx];
      seen[startIdx] = 1;
      while (queue.length > 0) {
        const at = queue.pop()!;
        for (const next of [at + 1, at - 1, at + grid, at - grid]) {
          if (free[next] === 1 && seen[next] === 0) { seen[next] = 1; queue.push(next); }
        }
      }

      // Find disconnected pockets of open floor larger than MIN_POCKET_SAMPLES.
      const visitedPocket = new Uint8Array(grid * grid);
      let pocketCount = 0;
      for (let idx = 0; idx < free.length; idx += 1) {
        if (free[idx] !== 1 || seen[idx] === 1 || visitedPocket[idx] === 1) continue;
        const pocket: number[] = [];
        const stack = [idx];
        visitedPocket[idx] = 1;
        while (stack.length > 0) {
          const cur = stack.pop()!;
          pocket.push(cur);
          for (const next of [cur + 1, cur - 1, cur + grid, cur - grid]) {
            if (free[next] === 1 && seen[next] === 0 && visitedPocket[next] === 0) { visitedPocket[next] = 1; stack.push(next); }
          }
        }
        if (pocket.length > MIN_POCKET_SAMPLES) {
          pocketCount += 1;
          const mid = pocket[Math.floor(pocket.length / 2)]!;
          const px = (mid % grid) * STEP;
          const py = Math.floor(mid / grid) * STEP;
          faults.push({
            kind: 'unreachable',
            words: pocketCount === 1 ? 'Some floor cannot be reached from the door.' : `Another patch of floor (${Math.floor(px / 16)}, ${Math.floor(py / 16)}) cannot be reached.`,
            at: [px, py],
          });
          for (let i = 0; i < pocket.length; i += 2) {
            const cell = pocket[i]!;
            unreachable.push([(cell % grid) * STEP, Math.floor(cell / grid) * STEP]);
          }
        }
      }

      // Check exit tile reachability.
      const exitGx = Math.floor((plan.exit[0] * 16 + 8) / STEP);
      const exitGy = Math.floor((plan.exit[1] * 16 + 8) / STEP);
      if (exitGx < 0 || exitGy < 0 || exitGx >= grid || exitGy >= grid || seen[exitGy * grid + exitGx] !== 1) {
        faults.push({
          kind: 'blocked_door',
          words: `Something stands in the way of the exit at ${plan.exit[0]}, ${plan.exit[1]}.`,
          at: [plan.exit[0] * 16 + 8, plan.exit[1] * 16 + 8],
        });
      }

      // Check every portal landing and standing area in this space.
      const isTileReachable = (tileX: number, tileY: number): boolean => {
        let openSamples = 0;
        for (let dy = 0; dy < 32; dy += STEP) {
          const gy = Math.floor((tileY * 16 + dy) / STEP);
          if (gy < 0 || gy >= grid) continue;
          for (let dx = 0; dx < 16; dx += STEP) {
            const gx = Math.floor((tileX * 16 + dx) / STEP);
            if (gx >= 0 && gx < grid && seen[gy * grid + gx] === 1) openSamples += 1;
          }
        }
        return openSamples > Math.ceil(100 / (STEP * STEP));
      };
      const isCenterReachable = (tileX: number, tileY: number): boolean => {
        const gx = Math.floor((tileX * 16 + 8) / STEP);
        const gy = Math.floor((tileY * 16 + 8) / STEP);
        return gx >= 0 && gy >= 0 && gx < grid && gy < grid && seen[gy * grid + gx] === 1;
      };

      for (const [portalIndex, portal] of (space.portals ?? []).entries()) {
        if (portal.fromSpace === space.id && !isTileReachable(portal.fromTileX, portal.fromTileY)) {
          faults.push({
            kind: 'blocked_door',
            words: `Something stands in the way of the door to ${spaceName(spacesMap, portal.toSpace)} (${portal.fromTileX}, ${portal.fromTileY}).`,
            at: [portal.fromTileX * 16 + 8, portal.fromTileY * 16 + 8],
            portalIndex,
          });
        }
        if (portal.toSpace === space.id && !isCenterReachable(portal.toTileX, portal.toTileY)) {
          faults.push({
            kind: 'blocked_door',
            words: `Something stands in the way of arriving from ${spaceName(spacesMap, portal.fromSpace)} (${portal.toTileX}, ${portal.toTileY}).`,
            at: [portal.toTileX * 16 + 8, portal.toTileY * 16 + 8],
            portalIndex,
          });
        }
      }
    }
  }

  // 3. Doors without their other side (portals must pair up in both directions).
  const allSpaces = [...spacesMap.values()];
  for (const [portalIndex, portal] of (space.portals ?? []).entries()) {
    const outCount = portalCount(allSpaces, portal.fromSpace, portal.toSpace);
    const backCount = portalCount(allSpaces, portal.toSpace, portal.fromSpace);
    if (outCount > backCount) {
      const other = portal.fromSpace === space.id ? portal.toSpace : portal.fromSpace;
      faults.push({
        kind: 'one_way_door',
        words: portal.fromSpace === space.id
          ? `Door to ${spaceName(spacesMap, other)} has no door coming back.`
          : `Door from ${spaceName(spacesMap, other)} has no way back out.`,
        at: portal.fromSpace === space.id ? [portal.fromTileX * 16 + 8, portal.fromTileY * 16 + 8] : [portal.toTileX * 16 + 8, portal.toTileY * 16 + 8],
        portalIndex,
      });
    }
  }

  // 4. Furniture without a recipe (rule: everything in a house has a recipe, except in guild and public houses).
  const exempt = options.guildOrPublic ?? isGuildOrPublicSpace(space);
  if (!exempt) {
    for (const [thingIndex, thing] of (plan.things ?? []).entries()) {
      const def = registry.objects.get(thing.object);
      if (isCheckedFurniture(def) && !furnitureHasRecipe(registry, thing.object)) {
        faults.push({
          kind: 'missing_recipe',
          words: `${def?.displayName ?? thing.object} has no recipe (houses only use furniture players can make).`,
          at: thing.at,
          thingIndex,
        });
      }
    }
  }

  return { faults, unreachable };
}

/** Builds the matching reverse portal for a one-sided portal. */
export function reversePortalFor(portal: SpacePortalContentDefinition, nextRuntimeId: string): SpacePortalContentDefinition {
  return {
    runtimeId: nextRuntimeId,
    portalKind: `${portal.portalKind}_back`,
    fromSpace: portal.toSpace,
    fromTileX: portal.toTileX,
    fromTileY: portal.toTileY,
    toSpace: portal.fromSpace,
    toTileX: portal.fromTileX,
    toTileY: portal.fromTileY,
  };
}
