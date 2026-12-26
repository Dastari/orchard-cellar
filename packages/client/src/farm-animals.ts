import { ANIMAL_CARE_REACH_FIXED, type ContentRegistry } from '@orchard/sim';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { runtimeCreatureDefinition, runtimeItemDefinition } from '@orchard/sim/content/runtime';
import {
  animalGiftsReady, barnDoor, calendarDay, farmAnimalHand, farmAnimalLook, farmLivestock, homeWithRoom, INSIDE_BARN, livestockOfYoung, type FarmAnimalState,
} from '@orchard/sim/livestock';
import { aboutRealTime, DAY_MINUTES } from '@orchard/sim/calendar-pace';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import type { WorldInteraction } from './world-interactions.js';

/** The animals of a farm on the screen: which picture each has today, and what E offers beside them. */
export interface FarmAnimal extends FarmAnimalState { readonly npcId: bigint; readonly homeId: bigint; readonly species: string; readonly variant: number }
interface Yard { readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly spaceId: number; readonly carriedBy?: unknown; readonly stateJson: string }

/** The young and the shorn have sheets of their own, one for each coat the shop's animals can have. */
export function farmAnimalPicture(registry: ContentRegistry, animal: FarmAnimal, animalTick: bigint): { readonly species: string; readonly variant: number; readonly family?: string } | null {
  const livestock = runtimeCreatureDefinition(registry, animal.species)?.livestock;
  if (livestock === undefined) return null;
  const look = farmAnimalLook(livestock, animal, calendarDay(animalTick));
  return look === 'plain' ? { species: animal.species, variant: animal.variant }
    : { species: animal.species, variant: Math.max(0, livestock.variants.indexOf(animal.variant)), family: `farm_${animal.species}_${look}` };
}

export const hayInRack = (stateJson: string): number => {
  try { const hay = (JSON.parse(stateJson) as { hay?: unknown }).hay; return typeof hay === 'number' && hay > 0 ? Math.floor(hay) : 0; } catch { return 0; }
};
export const rackLook = (hay: number, capacity: number): string => hay <= 0 ? 'base' : hay * 3 <= capacity ? 'some' : hay * 3 <= capacity * 2 ? 'half' : 'full';
export const nestLook = (eggs: number): string => eggs <= 0 ? 'base' : eggs === 1 ? 'one' : eggs === 2 ? 'two' : 'many';

/** The eggs in each nest, by the same order as the world: the oldest hens lay in the oldest nests. */
export function eggsByNest(registry: ContentRegistry, animals: Iterable<FarmAnimal>, placeables: Iterable<Yard>, animalTick: bigint): ReadonlyMap<bigint, number> {
  const day = calendarDay(animalTick), byId = (one: { readonly id: bigint }, two: { readonly id: bigint }) => one.id < two.id ? -1 : 1;
  const hens = [...animals].flatMap((animal) => {
    const livestock = runtimeCreatureDefinition(registry, animal.species)?.livestock;
    return livestock?.gives.nest === true ? [{ id: animal.npcId, eggs: animalGiftsReady(livestock, animal, day) }] : [];
  }).sort(byId);
  const eggs = new Map<bigint, number>(); let from = 0;
  for (const { id, nest } of [...placeables].flatMap((row) => {
    const nest = row.carriedBy !== undefined ? undefined : placeableObjectDefinition(registry, row)?.components.farming?.nest;
    return nest === undefined ? [] : [{ id: row.id, nest }];
  }).sort(byId)) { eggs.set(id, hens.slice(from, from + nest.hens).reduce((sum, hen) => sum + hen.eggs, 0)); from += nest.hens; }
  return eggs;
}

export interface FarmYardView {
  readonly registry: ContentRegistry;
  /** The calendar the animals live by, `steadyCalendarAt`: their day is 46 real minutes. */
  readonly animalTick: bigint;
  readonly spaceId: number;
  readonly player: { readonly x: number; readonly y: number };
  readonly animals: readonly FarmAnimal[];
  readonly walkerOf: (npcId: bigint) => { readonly x: number; readonly y: number; readonly spaceId: number; readonly wanderDirection: string } | undefined;
  readonly placeables: Iterable<Yard>;
  readonly held?: { readonly itemKind: string; readonly quantity: number } | null | undefined;
}
export interface FarmYardActions {
  readonly house: (placeableId: bigint, success: string) => void;
  readonly care: (npcId: bigint, success: string) => void;
  readonly eggs: (nestId: bigint, success: string) => void;
  readonly fill: (placeableId: bigint, success: string) => void;
  readonly say: (message: string) => void;
}

/** A day of the animals, as a player counts it. True however long the day of the world is. */
const EACH_DAY = 'three quarters of an hour';
const lower = (text: string): string => text.toLowerCase();
/** What one can see of an animal without any help: hunger, neglect, a shining coat. */
export function animalMood(registry: ContentRegistry, name: string, animal: FarmAnimalState): string {
  const rules = farmLivestock(registry);
  if (animal.hungry) return `The ${name} is hungry. It needs hay in winter.`;
  if (rules === null || animal.care < rules.contentCare) return `The ${name} is shy. It would like your hand every ${EACH_DAY}.`;
  return animal.care >= rules.plentyCare ? `The ${name} is happy with you.` : `The ${name} is content.`;
}

export function farmYardInteractions(view: FarmYardView, actions: FarmYardActions): WorldInteraction<never>[] {
  const { registry, held } = view, offered: WorldInteraction<never>[] = [], day = calendarDay(view.animalTick);
  const holds = held !== null && held !== undefined && held.quantity > 0 ? held.itemKind : null;
  const nameOf = (itemKind: string) => lower(runtimeItemDefinition(registry, itemKind)?.displayName ?? itemKind);
  const offer = (stableId: string, x: number, y: number, prompt: string, activate: () => void) => {
    if (Math.hypot(x - view.player.x, y - view.player.y) > ANIMAL_CARE_REACH_FIXED) return;
    offered.push({ kind: 'farm-yard', stableId, x, y, reachFixed: ANIMAL_CARE_REACH_FIXED, prompt: `[E] ${prompt}`, activate });
  };
  for (const animal of view.animals) {
    const npc = view.walkerOf(animal.npcId), creature = runtimeCreatureDefinition(registry, animal.species), livestock = creature?.livestock;
    if (npc === undefined || npc.spaceId !== view.spaceId || npc.wanderDirection === INSIDE_BARN || creature === null || livestock === undefined) continue;
    const young = farmAnimalLook(livestock, animal, day) === 'young', name = young ? nameOf(livestock.young.slice(5)) : lower(creature.combat.name);
    const goods = nameOf(livestock.gives.item.slice(5)), tool = livestock.gives.tool, id = `yard-animal:${animal.npcId}`;
    const hand = farmAnimalHand(livestock, animal, day, (itemKind) => itemKind === holds);
    if (hand === 'gather') offer(id, npc.x, npc.y, livestock.coat === true ? `Shear the ${name}` : `Milk the ${name}`, () => actions.care(animal.npcId, `The ${name} gave ${goods}`));
    else if (hand === 'needs_tool') offer(id, npc.x, npc.y, `The ${name} is ready`, () => actions.say(`Take the ${nameOf(tool!.slice(5))} in your hand for the ${goods}.`));
    else if (hand === 'stroke') offer(id, npc.x, npc.y, `Stroke the ${name}`, () => actions.care(animal.npcId, animalMood(registry, name, { ...animal, care: Math.min(100, animal.care + 1) })));
    // One that wants nothing never takes E from the things around it.
  }
  const homes: { id: bigint; room: number; kind: string; at: { x: number; y: number } }[] = [];
  const eggs = eggsByNest(registry, view.animals, view.placeables, view.animalTick);
  for (const row of view.placeables) {
    const components = row.spaceId !== view.spaceId || row.carriedBy !== undefined ? undefined : placeableObjectDefinition(registry, row)?.components, farming = components?.farming;
    if (farming === undefined) continue;
    const x = Math.floor((row.tileX + .5) * TILE_SIZE_FIXED), y = Math.floor((row.tileY + .5) * TILE_SIZE_FIXED);
    const footprint = components?.placement?.footprint;
    if (farming.stable !== undefined && footprint !== undefined) {
      homes.push({ id: row.id, ...farming.stable, at: barnDoor(row, { width: footprint[0]!.length, height: footprint.length }) });
    }
    if (farming.feeder !== undefined) {
      const { item, capacity } = farming.feeder, hay = hayInRack(row.stateJson), at = { x: x + TILE_SIZE_FIXED / 2, y: y + TILE_SIZE_FIXED };
      if (`item:${holds}` === item) offer(`rack:${row.id}`, at.x, at.y, hay >= capacity ? 'The rack is full' : 'Fill the rack', hay >= capacity ? () => actions.say('The rack is full.')
        : () => actions.fill(row.id, `${Math.min(capacity - hay, held!.quantity)} ${nameOf(holds!)} in the rack`));
      else offer(`rack:${row.id}`, at.x, at.y, 'Look at the rack', () => actions.say(hay === 0 ? 'The rack is empty. Fill it with hay before winter.' : `${hay} of ${capacity} hay. Each animal eats one every ${EACH_DAY} in winter.`));
    }
    if (farming.nest !== undefined) {
      const laid = eggs.get(row.id) ?? 0;
      offer(`nest:${row.id}`, x, y, laid > 0 ? `Gather ${laid} egg${laid === 1 ? '' : 's'}` : 'Look at the nest', laid > 0 ? () => actions.eggs(row.id, 'Gathered the eggs')
        : () => actions.say(`No eggs yet. ${farming.nest!.hens} hens can lay here, one egg each every ${EACH_DAY}.`));
    }
  }
  const creature = holds === null ? null : livestockOfYoung(registry, holds);
  if (creature !== null) for (const home of homes) {
    const name = nameOf(holds!), right = home.kind === creature.livestock.home, room = homeWithRoom([home], view.animals) !== null;
    offer(`home:${home.id}`, home.at.x, home.at.y, right && room ? `Bring the ${name} home` : `Show the ${name} its home`, !right ? () => actions.say(`A ${name} lives in a ${creature.livestock.home}.`)
      : !room ? () => actions.say(`The ${home.kind} is full.`) : () => actions.house(home.id, `The ${name} has a home. It is grown in ${aboutRealTime(creature.livestock.growDays * DAY_MINUTES)}.`));
  }
  return offered;
}
