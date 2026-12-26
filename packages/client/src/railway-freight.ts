import type { ItemStack } from '@orchard/sim';
import { maxStackFor } from '@orchard/sim/item-containers';
import { roomFor, rotate, type Machine, type MachineCatalogue } from '@orchard/sim/automation';
import { FREIGHT_GOODS, FREIGHT_PLACES, toward, type Direction, type Stack, type Tile } from '@orchard/sim/railway';
import {
  UI_FREIGHT_SORT, UI_LOOK_ACTIONS, gameFreightPane, uiFreightCommand, uiFreightSorts, type UiFreightCommand, type LookInside, type UiFreightFacts, type UiMachineWorldPicture,
} from '@orchard/ui/game';
import type { MachineSubject } from './machine-window.js';

/** The world moves no more than this at once between a car and the workshop. */
const MOST_AT_ONCE = 32;

/** A chest or a barrel in a car. `contents` is the number of what lies in it; without one it is empty. */
export interface StowedChest extends ItemStack { readonly place: number }
/** A freight car of the player, from the railway as the world sends it. */
export interface FreightCar {
  readonly train: string;
  readonly index: number;
  readonly cargo: readonly Stack[];
  /** Each has one of the places. */
  readonly chests: readonly StowedChest[];
  readonly facing: Direction;
  /** Its tile, or null while it is on the move. */
  readonly at: Tile | null;
}
export interface FreightSurroundings {
  readonly machines: readonly Machine[];
  readonly catalogue: MachineCatalogue;
  /** Only the owner of the workshop may move goods between it and a car. */
  readonly ports: boolean;
  readonly player: Tile;
  /** How high the land lies. Left out where all of it is flat. */
  readonly level?: (tile: Tile) => number;
  readonly bag: readonly (ItemStack | null)[];
  readonly look: (animation: string) => UiMachineWorldPicture | undefined;
  /** What lies in a filled chest. */
  readonly inside: (chest: ItemStack) => LookInside | null;
}

/** Whether the player stands right beside a car that stands still. */
export const besideCar = (car: FreightCar, player: Tile) => car.at !== null && !!toward(player, car.at);

/** Whether one more chest or kind of goods fits into a car. */
export const hasFreePlace = ({ cargo, chests }: Pick<FreightCar, 'cargo' | 'chests'>) => cargo.length + chests.length < FREIGHT_PLACES;

/** What a car can take from a machine beside it or give to it, or null when they do not meet. */
function port(car: FreightCar, m: Machine, catalogue: MachineCatalogue) {
  const spec = catalogue.machines.get(m.kind), engine = spec?.engine;
  const direction = car.at && toward(m, car.at);
  if (!direction || !m.enabled || engine?.type !== 'store' || !engine.freight) return null;
  const { freight: flow } = engine;
  // A loader faces the car. A hopper turns its back to it, because it passes the goods on in front.
  if (flow === 'load' ? direction !== m.direction : engine.passesOn && direction !== rotate(m.direction, 2)) return null;
  return { id: m.id, name: spec!.definition.displayName, flow, direction, tile: { spaceId: m.spaceId, tileX: m.tileX, tileY: m.tileY } };
}
/** Whether a car has room for one more piece of a kind. */
function roomInCar({ cargo, chests }: Pick<FreightCar, 'cargo' | 'chests'>, kind: string) {
  const most = maxStackFor(kind) ?? 0;
  if (most < 2) return 0;
  return (FREIGHT_PLACES - chests.length - cargo.length) * most + cargo.reduce((sum, s) => (s.kind === kind ? sum + most - s.count : sum), 0);
}

export function freightFacts(car: FreightCar, around: FreightSurroundings): UiFreightFacts {
  const { machines, catalogue, player, bag, level } = around, { cargo, chests } = car, beside = besideCar(car, player);
  /** Goods get over a cliff in a chute or a lift, not into a car. */
  const apart = (tile: Tile) => car.at !== null && level !== undefined && level(tile) !== level(car.at);
  const look = around.look((cargo.length || chests.length ? 'loaded_' : '') + car.facing[0]);
  return {
    id: `${car.train}.${car.index}`,
    cargo: cargo.map(({ kind, count }) => ({ itemKind: kind, quantity: count })), stowed: chests, places: FREIGHT_PLACES,
    most: (kind) => maxStackFor(kind) ?? 0, name: (kind) => catalogue.itemName(kind),
    standing: car.at !== null, near: beside && !apart(player), ...(beside && apart(player) ? { across: true } : {}), bag, takes: (kind) => FREIGHT_GOODS.includes(kind),
    beside: !around.ports ? [] : machines.flatMap((m) => {
      const found = port(car, m, catalogue);
      if (!found) return [];
      if (apart(found.tile)) return [{ id: found.id, name: found.name, flow: found.flow, stack: null, across: true }];
      const from = found.flow === 'load' ? m.input : cargo;
      const room = (kind: string) => (found.flow === 'load' ? roomInCar(car, kind) : roomFor(m, kind, catalogue)?.count ?? 0);
      const goods = from.find(({ kind }) => room(kind) > 0);
      const quantity = goods && Math.min(goods.count, room(goods.kind), maxStackFor(goods.kind) ?? 1, MOST_AT_ONCE);
      return [{ id: found.id, name: found.name, flow: found.flow, stack: goods && quantity ? { itemKind: goods.kind, quantity } : null }];
    }),
    ...(look ? { look } : {}),
  };
}

/** What goes over the wire for a button or a place of the window. */
export function freightAction(car: FreightCar, command: UiFreightCommand, around: Pick<FreightSurroundings, 'machines' | 'catalogue'>, workshopRevision: number) {
  const { train, index } = car, { itemKind: kind, quantity: count } = command.stack;
  if (command.port === undefined) return { op: command.op, train, car: index, item: kind, count } as const;
  const machine = around.machines.find(({ id }) => id === command.port), found = machine && port(car, machine, around.catalogue);
  return found ? { op: 'workshop', train, car: index, flow: found.flow, port: { ...found.tile, direction: found.direction }, stack: { kind, count }, workshopRevision } as const : null;
}

export interface FreightHooks {
  readonly car: () => FreightCar | null;
  readonly around: () => FreightSurroundings | null;
  readonly revision: () => number;
  readonly send: (action: NonNullable<ReturnType<typeof freightAction>> | { readonly op: 'sort'; readonly train: string; readonly car: number }
    | { readonly op: 'unstow'; readonly train: string; readonly car: number; readonly place: number }) => void;
  /** Puts the window away: whoever carries a chest has no hand left for it. */
  readonly close: () => void;
  readonly refresh: () => void;
  readonly say: (words: string) => void;
}
export function freightSubject(hooks: FreightHooks): MachineSubject {
  /** The filled chest that is open. */
  let open: bigint | undefined;
  const read = () => {
    const car = hooks.car(), around = hooks.around();
    return car && around && { car, around, facts: freightFacts(car, around), chest: car.chests.find(({ contents }) => contents !== undefined && contents === open) };
  };
  const take = ({ car, facts }: NonNullable<ReturnType<typeof read>>, { place }: StowedChest) => {
    if (facts.near && facts.standing) hooks.send({ op: 'unstow', train: car.train, car: car.index, place });
    return facts.near && facts.standing;
  };
  return {
    read: () => {
      const now = read(), chest = now?.chest, inside = chest && now?.around.inside(chest);
      if (!now || !chest || !inside) return now && gameFreightPane(now.facts);
      const { title, note, take: words, capacity, columns, rows, cells } = inside;
      return gameFreightPane(now.facts, { key: String(chest.contents), title, look: { note, ...(words === null ? {} : { take: words }) }, capacity, columns, rows, cells, takeDisabled: !now.facts.near || !now.facts.standing });
    },
    act(action, of) {
      const now = read();
      if (action === UI_LOOK_ACTIONS.close) { open = undefined; hooks.refresh(); return; }
      if (action === UI_LOOK_ACTIONS.take) { if (now?.chest && take(now, now.chest)) hooks.close(); return; }
      // The window hands back what `freightFacts` gave it, so a chest still has its place.
      const at = action === 'take' && of ? (of as Partial<StowedChest>).place : undefined;
      const pressed = at === undefined ? undefined : now?.car.chests.find(({ place, itemKind }) => place === at && itemKind === of!.itemKind);
      if (now && pressed) {
        // A filled one is looked into. An empty one is an ordinary item and goes into the bag.
        if (pressed.contents === undefined) take(now, pressed); else { open = pressed.contents; hooks.refresh(); }
        return;
      }
      if (action === UI_FREIGHT_SORT) { if (now && uiFreightSorts(now.facts)) hooks.send({ op: 'sort', train: now.car.train, car: now.car.index }); return; }
      const command = now && uiFreightCommand(action, now.facts, of);
      if (!command) return;
      if (command.port === undefined && command.op === 'unload' && !FREIGHT_GOODS.includes(command.stack.itemKind)) {
        hooks.say('Unload that beside a bin or a hopper.');
        return;
      }
      const wire = freightAction(now.car, command, now.around, hooks.revision());
      if (wire) hooks.send(wire);
    },
  };
}

const REFUSED: Readonly<Record<string, string>> = {
  rail_rejected: 'That did not work. The car or your bag may be full.',
  workshop_transfer_rejected: 'That did not work. One of them may be full.',
  workshop_access: 'Move closer to it.',
  rail_stale: 'The railway changed. Try again.',
  rail_unavailable: 'Not while your hands are busy.',
  container_full: 'The car is full.',
  container_missing: 'It is not there any more.',
  container_at_work: 'It is at work. Take it when it is done.',
  nothing_to_stow: 'You carry nothing that fits in here.',
  inventory_full: 'Not enough inventory space.',
};
const FAR = 'That did not work. Stand within four tiles of it, with nothing in between.', NO_ROOM = 'That did not work. Stand within four tiles, and choose track with room for it.';
const REFUSED_DEED: Readonly<Record<string, string>> = {
  board: 'To get on, stand right beside a car that stands still, at the same height.',
  disembark: 'You cannot get off here. Stop where there is free ground beside the car, at the same height.',
  place: FAR, toggle: FAR, spawn: NO_ROOM, couple: NO_ROOM,
};
/** Why the world refused, in words where there are any. */
export function railRefusal(message: string, op = '') {
  const reason = /\w+$/.exec(message)?.[0] ?? '';
  return (reason === 'rail_rejected' ? REFUSED_DEED[op] : undefined) ?? REFUSED[reason] ?? message;
}
