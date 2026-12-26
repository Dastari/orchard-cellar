/// <reference lib="es2022" />
import {
  FREIGHT_GOODS,
  Railway,
  key,
  valid,
  tidy,
  toward,
  allowed,
  type Transfer,
  type Car,
  type Tile,
  type Stop,
  type Fixture,
  type Direction,
  type RailwayState,
} from '@orchard/sim/railway';

export interface RailCommand {
  id: string;
  spaceId: number;
  revision: number;
  op:
    | 'workshop'
    | 'place'
    | 'toggle'
    | 'spawn'
    | 'couple'
    | 'board'
    | 'disembark'
    | 'go'
    | 'brake'
    | 'reverse'
    | 'coal'
    | 'water'
    | 'schedule'
    | 'load'
    | 'unload'
    | 'sort'
    | 'stow'
    | 'unstow';
  workshopRevision?: number;
  port?: Transfer['port'];
  flow?: Transfer['flow'];
  stack?: Transfer['stack'];
  tileX: number;
  tileY: number;
  fixture: Fixture;
  facing: Direction;
  train: string;
  car: number;
  kind: 'minecart' | 'locomotive' | 'passenger_car' | 'freight_car';
  stops: Stop[];
  item: string;
  count: number;
  /** Which of the chests in the car to take out. */
  place?: number;
}
export function parseRailCommand(raw: string): RailCommand | null {
  if (raw.length > 8192) return null;
  try {
    const q = JSON.parse(raw);
    if (q?.op === 'workshop' && (
      !Number.isSafeInteger(q.workshopRevision) || q.workshopRevision < 0 ||
      typeof q.train !== 'string' || !Number.isSafeInteger(q.car) || q.car < 0 ||
      !q.port || q.port.spaceId !== q.spaceId || !valid(q.port) ||
      !['north', 'east', 'south', 'west'].includes(q.port.direction) ||
      !['load', 'unload'].includes(q.flow) || typeof q.stack?.kind !== 'string' ||
      !Number.isSafeInteger(q.stack.count) || q.stack.count < 1 || q.stack.count > 32
    )) return null;
    return typeof q?.id === 'string' &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(q.id) &&
      Number.isSafeInteger(q.revision) &&
      q.revision >= 0 &&
      Number.isInteger(q.spaceId) &&
      q.spaceId >= 0 &&
      q.spaceId <= 65535
      ? q
      : null;
  } catch {
    return null;
  }
}
export function receiptStatus(previous: string | undefined, raw: string, revision: number, q: RailCommand) {
  return previous !== undefined
    ? previous === raw
      ? 'replay'
      : 'conflict'
    : revision === q.revision
      ? 'new'
      : 'stale';
}
export interface RailAuthority {
  actor: string;
  from: Tile;
  riding: boolean;
  reach(p: Tile): boolean;
  portClear(p: Tile): boolean;
  take(item: string, count: number): void;
  give(item: string, count: number): boolean;
  /** From the arms into the car, and from the car into the arms. */
  stow(car: Car): void;
  unstow(car: Car, place: number): void;
  land(p: Tile): void;
  /** What a player reads for a kind of goods. */
  name(item: string): string;
}
export function applyRailCommand(rail: Railway, a: RailAuthority, q: RailCommand): boolean {
  const { actor, from } = a;
  if (q.spaceId !== from.spaceId) return false;
  if (q.op === 'disembark') {
    const landing = a.riding && rail.disembark(actor);
    if (!landing) return false;
    a.land(landing);
    return true;
  }
  const p = { spaceId: q.spaceId, tileX: q.tileX, tileY: q.tileY };
  const usable = (t: Tile) => valid(t) && allowed(rail.world, actor, t) && rail.world.clear(t) && a.reach(t);
  if (['place', 'toggle', 'spawn', 'couple'].includes(q.op)) {
    if (a.riding || !usable(p)) return false;
    if (q.op === 'place') {
      if (Object.keys(rail.state.network).length >= 1024) return false;
      const plan = rail.preview(actor, p, q.fixture);
      if (!plan.ok || !plan.changes.every(usable)) return false;
      a.take('iron_bar', plan.changes[0]!.fixture === 'track' ? 1 : 2);
      a.take('wood', 1);
      for (const r of plan.changes) rail.state.network[key(r)] = r;
      return true;
    }
    if (q.op === 'toggle') return rail.toggle(actor, p);
    if (q.op === 'spawn') {
      if (
        rail.state.trains.length >= 32 ||
        (q.kind !== 'locomotive' && q.kind !== 'minecart') ||
        !rail.spawn(actor, 'r' + (q.revision + 1), p, q.facing, q.kind)
      )
        return false;
      a.take('iron_bar', q.kind === 'locomotive' ? 8 : 3);
      return true;
    }
    const tail = rail.state.trains.find((t) => t.id === q.train)?.cars.at(-1);
    if (
      !tail ||
      !usable(tail.at) ||
      (q.kind !== 'passenger_car' && q.kind !== 'freight_car') ||
      !rail.couple(actor, q.train, p, q.kind)
    )
      return false;
    a.take('iron_bar', 3);
    return true;
  }
  const t = rail.state.trains.find((t) => t.id === q.train);
  if (!t) return false;
  const car = Number.isSafeInteger(q.car) ? t.cars[q.car] : undefined;
  // Whoever gets on from the south has their feet on the edge of the car's tile. Only others are in the way.
  if (q.op === 'board')
    return (
      !a.riding && !!car && a.reach(car.at) && a.portClear(car.at) && rail.board(actor, from, t.id, q.car)
    );
  if (t.owner !== rail.keeper(actor)) return false;
  const engine = t.cars[0]!;
  const driver = engine.seats.includes(actor);
  if (a.riding && !driver) return false;
  if (q.op === 'load' || q.op === 'unload' || q.op === 'sort' || q.op === 'stow' || q.op === 'unstow') {
    // Whoever loads from the south has their feet on the edge of the car's tile. Only others are in the way.
    const open = (t: Tile) => valid(t) && allowed(rail.world, actor, t) && a.portClear(t) && a.reach(t);
    if (a.riding || !car || !open(car.at) || !a.portClear(from)) return false;
    const direction = toward(from, car.at);
    if (!direction) return false;
    if (q.op === 'sort') {
      const wagon = rail.freightCar(actor, t.id, q.car, { ...from, direction });
      return !!wagon && tidy(wagon.cargo, a.name);
    }
    if (q.op === 'stow' || q.op === 'unstow') {
      const wagon = rail.freightCar(actor, t.id, q.car, { ...from, direction });
      if (!wagon) return false;
      if (q.op === 'stow') a.stow(wagon);
      else if (Number.isSafeInteger(q.place) && q.place! >= 0) a.unstow(wagon, q.place!);
      else return false;
      return true;
    }
    if (!FREIGHT_GOODS.includes(q.item)) return false;
    const stack = { kind: q.item, count: q.count };
    const loading = q.op === 'load';
    if (
      !rail.transfer(
        actor,
        { id: q.id, train: t.id, car: q.car, port: { ...from, direction }, flow: q.op, stack },
        () => ({ slots: 1, stacks: loading ? [stack] : [] }),
      )
    )
      return false;
    // The transaction-wide receipt also covers the inventory mutation.
    rail.state.receipts = {};
    if (loading) a.take(q.item, q.count);
    else return a.give(q.item, q.count);
    return true;
  }
  if (!driver && !a.reach(engine.at)) return false;
  if (q.op === 'brake') return rail.drive(actor, t.id, 'brake');
  if (!allowed(rail.world, actor, engine.at) || !rail.world.clear(engine.at)) return false;
  switch (q.op) {
    case 'go':
    case 'reverse':
      return rail.drive(actor, t.id, q.op);
    case 'water':
      return rail.service(actor, t.id, null);
    case 'coal':
      if (!rail.service(actor, t.id, { slots: 1, stacks: [{ kind: 'coal', count: 1 }] })) return false;
      a.take('coal', 1);
      return true;
    case 'schedule':
      if (
        !Array.isArray(q.stops) ||
        q.stops.length > 64 ||
        q.stops.some((s) => !s?.at || !valid(s.at) || s.dwell > 36000)
      )
        return false;
      return rail.schedule(
        actor,
        t.id,
        q.stops.map(({ at, dwell, reverse, freight }) => ({
          ...(freight !== undefined ? { freight } : {}),
          at: { spaceId: at.spaceId, tileX: at.tileX, tileY: at.tileY },
          dwell,
          reverse,
        })),
      );
    default:
      return false;
  }
}
/** `keeper` is whose trains the viewer runs: their account, when they play one of its other characters. */
export function railSnapshot(
  state: RailwayState, viewer: string, keeper = viewer,
  /** The chests in a hold, by its number, and the number of what lies in each filled one. */
  stowed: (hold: string) => readonly { readonly place: number; readonly item: string; readonly contents?: string }[] = () => [],
) {
  const { rails, cars } = new Railway(
    {
      land: () => null,
      loaded: () => false,
      clear: () => false,
      travel: () => false,
      canBoard: () => false,
      canStand: () => false,
      waterSource: () => false,
    },
    state,
  ).visuals();
  return {
    rails,
    cars: cars.map((c) => ({
      ...c,
      seats: c.seats.map(({ rider, x, y }) => ({ x, y, occupied: rider !== null, mine: rider === viewer })),
    })),
    trains: state.trains.map(
      ({ id, owner, status, running, backwards, fuel, water, push, schedule, cursor, wait, cars }) => ({
        id,
        mine: owner === keeper,
        status,
        running,
        backwards,
        fuel,
        water,
        push,
        ...(owner === keeper ? { schedule, cursor, wait, cargo: cars.map((c) => c.cargo.stacks),
          stowed: cars.map((c) => c.hold === undefined ? [] : stowed(c.hold)) } : {}),
      }),
    ),
  };
}
