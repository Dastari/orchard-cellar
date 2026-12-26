import type { CalendarLead } from '@orchard/sim/calendar-pace';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import type { CreatureLivestock } from '@orchard/sim/content/world-definition';
import {
  animalGiftsReady, barnDoor, calendarDay, farmLivestock, homeWithRoom, INSIDE_BARN, newFarmAnimal, settleFarmAnimals, stepFarmAnimal, winterOnFarmDay, type FarmAnimalState,
} from '@orchard/sim/livestock';
import { TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from '@orchard/sim/state';
import type { NpcFacing } from '@orchard/sim/npc';

/** Animals of the farms. `animalTick` is the calendar they live by (`steadyCalendarAt`): their day is 46 real minutes long.
 * A row here is the animal; its row among the walkers of the world is only where it is seen, and is
 * made again whenever it is missing. No wildlife profile belongs to it, so nobody can hunt it. */
export interface FarmAnimalRow extends FarmAnimalState {
  readonly npcId: bigint; readonly spaceId: number; readonly homeId: bigint; readonly species: string; readonly variant: number;
}
/** Far above the wild ones and everything else that walks. */
export const FARM_ANIMAL_FIRST_NPC_ID = 4_000_000_000n;

interface Placed { readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown; readonly stateJson: string }
export interface Walker {
  readonly id: bigint; readonly x: number; readonly y: number; readonly homeX: number; readonly homeY: number; readonly facing: string; readonly moving: boolean;
  readonly wanderDirection: string; readonly nextDecisionTick: bigint;
}

export const livestockOf = (registry: ContentRegistry, species: string): CreatureLivestock | null => {
  const creature = registry.creatures.get(`creature:${species}`);
  return creature === undefined || creature.retired === true ? null : creature.livestock ?? null;
};
const farmingOf = (registry: ContentRegistry, row: Placed) => row.carriedBy !== undefined ? undefined : placeableObjectDefinition(registry, row)?.components.farming;

export interface AnimalHome { readonly id: bigint; readonly kind: 'barn' | 'coop'; readonly room: number; readonly door: Vec2Fixed }
/** The barns and coops that stand on a farm. */
export function animalHomes(registry: ContentRegistry, placed: Iterable<Placed>): readonly AnimalHome[] {
  return [...placed].flatMap((row) => {
    const stable = farmingOf(registry, row)?.stable, size = placeableObjectDefinition(registry, row)?.components.placement?.footprint;
    return stable === undefined || size === undefined ? [] : [{ id: row.id, ...stable, door: barnDoor(row, { width: size[0]!.length, height: size.length }) }];
  });
}

export const hayIn = (row: { readonly stateJson: string }): number => {
  try { const hay = (JSON.parse(row.stateJson) as { hay?: unknown }).hay; return typeof hay === 'number' && hay > 0 ? Math.floor(hay) : 0; } catch { return 0; }
};
export const withHay = <Row extends { readonly stateJson: string }>(row: Row, hay: number): Row => ({ ...row, stateJson: JSON.stringify({ hay }) });
export const feeders = <Row extends Placed>(registry: ContentRegistry, placed: Iterable<Row>): readonly Row[] =>
  [...placed].filter((row) => farmingOf(registry, row)?.feeder !== undefined).sort((one, two) => one.id < two.id ? -1 : 1);

export interface Housed { readonly animal: FarmAnimalRow; readonly door: Vec2Fixed }
/** A young animal comes to this barn, or why it cannot. `chance` picks its coat. */
export function houseAnimal(
  registry: ContentRegistry, species: string, home: AnimalHome | undefined, onFarm: readonly FarmAnimalRow[], spaceId: number, npcId: bigint, animalTick: bigint, chance: number,
): Housed | { readonly refusal: 'animal_needs_other_home' | 'animal_home_full' | 'farm_full_of_animals' } {
  const livestock = livestockOf(registry, species), rules = farmLivestock(registry);
  if (livestock === null || rules === null || home === undefined || home.kind !== livestock.home) return { refusal: 'animal_needs_other_home' };
  if (onFarm.length >= rules.mostAnimals) return { refusal: 'farm_full_of_animals' };
  if (homeWithRoom([home], onFarm) === null) return { refusal: 'animal_home_full' };
  return { door: home.door, animal: { npcId, spaceId, homeId: home.id, species, variant: livestock.variants[chance % livestock.variants.length]!, ...newFarmAnimal(rules, calendarDay(animalTick)) } };
}
export const nextFarmAnimalId = (all: Iterable<{ readonly npcId: bigint }>): bigint => {
  let last = FARM_ANIMAL_FIRST_NPC_ID; for (const { npcId } of all) if (npcId > last) last = npcId; return last + 1n;
};

/** Where the animals of a barn go when it is taken down: each to another with room, or null when one would stand in the rain. */
export function movedOut(registry: ContentRegistry, homes: readonly AnimalHome[], leaving: bigint, onFarm: readonly FarmAnimalRow[]): readonly FarmAnimalRow[] | null {
  const rows = [...onFarm]; let moved: FarmAnimalRow[] = [];
  for (let at = 0; at < rows.length; at += 1) {
    const row = rows[at]!;
    if (row.homeId !== leaving) continue;
    const home = homeWithRoom(homes.filter(({ id, kind }) => id !== leaving && kind === livestockOf(registry, row.species)?.home), rows);
    if (home === null) return null;
    rows[at] = { ...row, homeId: home.id }; moved = [...moved, rows[at]!];
  }
  return moved;
}

/** The days that went by on this farm: care, hunger, and the hay that was eaten from the racks. Only changed rows come back. */
export function settledFarm<Row extends Placed>(registry: ContentRegistry, onFarm: readonly FarmAnimalRow[], placed: Iterable<Row>, animalTick: bigint, lead: CalendarLead = 0n):
{ readonly animals: readonly FarmAnimalRow[]; readonly racks: readonly Row[] } {
  const rules = farmLivestock(registry), today = calendarDay(animalTick);
  if (rules === null || !onFarm.some(({ settledDay }) => settledDay < today)) return { animals: [], racks: [] };
  const racks = feeders(registry, placed), { animals, hayEaten } = settleFarmAnimals(rules, onFarm, racks.reduce((sum, row) => sum + hayIn(row), 0), today, winterOnFarmDay(lead));
  let left = hayEaten;
  return { animals, racks: racks.flatMap((row) => {
    const eaten = Math.min(left, hayIn(row)); left -= eaten;
    return eaten === 0 ? [] : [withHay(row, hayIn(row) - eaten)];
  }) };
}

/** Which hens lay into which nest: the oldest hens take the oldest nests. Hens without one keep their eggs back. */
export function hensOfNest(registry: ContentRegistry, onFarm: readonly FarmAnimalRow[], placed: Iterable<Placed>, nestId: bigint): readonly FarmAnimalRow[] {
  const hens = onFarm.filter(({ species }) => livestockOf(registry, species)?.gives.nest === true).sort((one, two) => one.npcId < two.npcId ? -1 : 1);
  const nests = [...placed].flatMap((row) => { const nest = farmingOf(registry, row)?.nest; return nest === undefined ? [] : [{ id: row.id, hens: nest.hens }]; }).sort((one, two) => one.id < two.id ? -1 : 1);
  let from = 0;
  for (const nest of nests) { if (nest.id === nestId) return hens.slice(from, from + nest.hens); from += nest.hens; }
  return [];
}
/** Eggs that lie in this nest now. */
export const eggsInNest = (registry: ContentRegistry, hens: readonly FarmAnimalRow[], animalTick: bigint): number =>
  hens.reduce((sum, hen) => sum + animalGiftsReady(livestockOf(registry, hen.species)!, hen, calendarDay(animalTick)), 0);

/** One animal, one tick. Null when nothing about it changed. */
export function walkFarmAnimal<Row extends Walker>(
  registry: ContentRegistry, npc: Row, step: { readonly authorityTick: bigint; readonly calendarTick: bigint; readonly collision: () => CollisionMap; readonly rack: Vec2Fixed | null },
): Row | null {
  const rules = farmLivestock(registry);
  if (rules === null) return null;
  const next = stepFarmAnimal(rules, {
    id: npc.id, position: { x: npc.x, y: npc.y }, facing: npc.facing as NpcFacing, moving: npc.moving, activity: npc.wanderDirection, nextDecisionTick: Number(npc.nextDecisionTick),
  }, { authorityTick: Number(step.authorityTick), calendarTick: step.calendarTick, get collision() { return step.collision(); }, door: { x: npc.homeX, y: npc.homeY }, rack: step.rack });
  if (next.position.x === npc.x && next.position.y === npc.y && next.facing === npc.facing && next.moving === npc.moving
    && next.activity === npc.wanderDirection && next.nextDecisionTick === Number(npc.nextDecisionTick)) return null;
  return { ...npc, x: next.position.x, y: next.position.y, facing: next.facing, moving: next.moving, wanderDirection: next.activity, nextDecisionTick: BigInt(next.nextDecisionTick) };
}
/** Where a rack is eaten from: the middle of its front. */
export const rackPoint = (row: { readonly tileX: number; readonly tileY: number }): Vec2Fixed => ({ x: (row.tileX + 1) * TILE_SIZE_FIXED, y: Math.floor((row.tileY + 1.5) * TILE_SIZE_FIXED) });
export { INSIDE_BARN };
