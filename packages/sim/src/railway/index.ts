import {
  allowed,
  directions,
  exit,
  key,
  opposite,
  preview,
  step,
  toward,
  valid,
  visual,
  type Direction,
  type Fixture,
  type Network,
  type RailWorld,
  type Tile,
} from './track.js';
import { FREIGHT_PLACES, move, type Stock, type Transfer } from './freight.js';
export * from './track.js';
export { FREIGHT_GOODS, FREIGHT_PLACES, tidy, type Stack, type Stock, type Transfer } from './freight.js';

export type Vehicle = 'minecart' | 'locomotive' | 'passenger_car' | 'freight_car';
export interface Car {
  kind: Vehicle;
  at: Tile;
  facing: Direction;
  seats: (string | null)[];
  cargo: Stock;
  /** The number of the hold with the chests that stand in this car. Each of them takes one of its places for goods. */
  hold?: string;
}
export interface Stop {
  at: Tile;
  dwell: number;
  reverse: boolean;
  freight?: 'load' | 'unload';
}
export interface Train {
  id: string;
  owner: string;
  cars: Car[];
  backwards: boolean;
  departure: Direction | null;
  next: Tile | null;
  progress: number;
  speed: number;
  running: boolean;
  fuel: number;
  water: number;
  push: number;
  schedule: Stop[];
  cursor: number;
  wait: number;
  status: 'parked' | 'running' | 'braking' | 'blocked' | 'unloaded' | 'stalled' | 'waiting';
}
export interface RailwayState {
  network: Network;
  trains: Train[];
  receipts: Record<string, string>;
}
function car(kind: Vehicle, t: Tile, facing: Direction): Car {
  return {
    kind,
    at: { spaceId: t.spaceId, tileX: t.tileX, tileY: t.tileY },
    facing,
    seats: Array(kind === 'passenger_car' ? 2 : kind === 'freight_car' ? 0 : 1).fill(null),
    cargo: { slots: kind === 'freight_car' ? FREIGHT_PLACES : 0, stacks: [] },
  };
}
function ordered(t: Train) {
  return t.backwards ? [...t.cars].reverse() : t.cars;
}
function aligned(t: Train) {
  return !t.speed && !t.next;
}
function flip(t: Train) {
  t.backwards = !t.backwards;
  for (const c of t.cars) c.facing = opposite(c.facing);
  const cars = ordered(t);
  t.departure = cars.length === 1 ? cars[0]!.facing : null;
  if (cars[1]) cars[0]!.facing = toward(cars[1].at, cars[0]!.at)!;
}

// Authority owns the snapshot and calls commands serially. Positions supplied
// by adapters are authoritative. One tick is 100 ms, distance in 1/100 tiles.
export class Railway {
  constructor(
    readonly world: RailWorld,
    readonly state: RailwayState = { network: {}, trains: [], receipts: {} },
  ) {}
  private rail(p: Tile) {
    return this.state.network[key(p)];
  }
  keeper(actor: string) {
    return this.world.keeper?.(actor) ?? actor;
  }
  private owned(actor: string, id: string) {
    const owner = this.keeper(actor);
    return this.state.trains.find((t) => t.owner === owner && t.id === id);
  }
  occupied(p: Tile) {
    return this.state.trains.some(
      (t) => t.cars.some((c) => key(c.at) === key(p)) || (!!t.next && key(t.next) === key(p)),
    );
  }
  preview(actor: string, p: Tile, fixture: Fixture = 'track') {
    return preview(this.state.network, this.world, (x) => this.occupied(x), actor, p, fixture);
  }
  place(actor: string, p: Tile, fixture: Fixture = 'track') {
    const plan = this.preview(actor, p, fixture);
    if (!plan.ok) return false;
    for (const r of plan.changes) this.state.network[key(r)] = r;
    return true;
  }
  toggle(actor: string, p: Tile) {
    const r = this.rail(p);
    if (!r || !allowed(this.world, actor, p) || !this.world.loaded(p) || this.occupied(p)) return false;
    if (r.fixture === 'signal') r.red = !r.red;
    else if (r.links.length === 3) r.branch = r.branch ? 0 : 1;
    else return false;
    return true;
  }
  private available(actor: string, p: Tile) {
    return (
      valid(p) &&
      !!this.rail(p) &&
      this.world.loaded(p) &&
      this.world.travel(actor, p) &&
      this.world.clear(p) &&
      !this.occupied(p)
    );
  }
  spawn(actor: string, id: string, p: Tile, facing: Direction, kind: 'locomotive' | 'minecart') {
    if (
      !id ||
      !actor ||
      this.state.trains.some((t) => t.id === id) ||
      !this.available(actor, p) ||
      !allowed(this.world, actor, p) ||
      !this.rail(p)!.links.includes(facing) ||
      !['locomotive', 'minecart'].includes(kind)
    )
      return false;
    this.state.trains.push({
      owner: this.keeper(actor),
      id,
      cars: [car(kind, p, facing)],
      backwards: false,
      departure: facing,
      next: null,
      progress: 0,
      speed: 0,
      running: false,
      fuel: 0,
      water: 0,
      push: 0,
      schedule: [],
      cursor: 0,
      wait: 0,
      status: 'parked',
    });
    return true;
  }
  couple(actor: string, id: string, p: Tile, kind: 'passenger_car' | 'freight_car') {
    const t = this.owned(actor, id);
    if (
      !t ||
      !aligned(t) ||
      t.backwards ||
      t.cars.length >= 8 ||
      t.cars[0]!.kind !== 'locomotive' ||
      !['passenger_car', 'freight_car'].includes(kind) ||
      !this.available(actor, p) ||
      !allowed(this.world, actor, p)
    )
      return false;
    const tail = t.cars.at(-1)!;
    const facing = toward(p, tail.at);
    const forward = t.cars.length === 1 ? tail.facing : toward(tail.at, t.cars.at(-2)!.at)!;
    if (!facing || exit(this.rail(tail.at)!, opposite(facing)) !== forward) return false;
    t.cars.push(car(kind, p, facing));
    return true;
  }
  /** Nobody and nothing goes up or down a cliff to get on or off a train. */
  private level(a: Tile, b: Tile) {
    return (this.world.level?.(a) ?? 0) === (this.world.level?.(b) ?? 0);
  }
  board(actor: string, from: Tile, id: string, index: number) {
    const t = this.state.trains.find((x) => x.id === id);
    const c = t?.cars[index];
    if (
      !actor ||
      !t ||
      !c ||
      !aligned(t) ||
      !toward(from, c.at) ||
      !this.level(from, c.at) ||
      !this.world.loaded(c.at) ||
      !this.world.canBoard(actor, t.owner, c.at) ||
      !this.world.travel(actor, c.at) ||
      this.state.trains.some((x) => x.cars.some((y) => y.seats.includes(actor)))
    )
      return false;
    const seat = c.seats.indexOf(null);
    if (seat < 0) return false;
    c.seats[seat] = actor;
    return true;
  }
  disembark(actor: string) {
    for (const t of this.state.trains)
      for (const c of t.cars) {
        const seat = c.seats.indexOf(actor);
        if (seat < 0 || !aligned(t)) continue;
        const beside = directions
          .map((d) => step(c.at, d))
          .filter((p) => this.level(p, c.at) && this.world.loaded(p) && !this.occupied(p) && this.world.canStand(actor, p));
        // On a narrow ledge the only way off is along the track.
        const landing = beside.find((p) => !this.rail(p)) ?? beside[0];
        if (landing) {
          c.seats[seat] = null;
          return landing;
        }
      }
    return null;
  }
  service(actor: string, id: string, coal: Stock | null) {
    const t = this.owned(actor, id);
    if (!t || !aligned(t) || t.cars[0]!.kind !== 'locomotive') return false;
    const p = t.cars[0]!.at;
    if (!this.world.loaded(p) || !this.world.travel(actor, p)) return false;
    if (coal) {
      if (t.fuel > 448 || !move(coal, { slots: 1, stacks: [] }, { kind: 'coal', count: 1 })) return false;
      t.fuel += 64;
    } else {
      if (t.water === 256 || !this.world.waterSource(p)) return false;
      t.water = 256;
    }
    return true;
  }
  schedule(actor: string, id: string, stops: Stop[]) {
    const t = this.owned(actor, id);
    if (
      !t ||
      !aligned(t) ||
      t.cars[0]!.kind !== 'locomotive' ||
      stops.length > 64 ||
      stops.some(
        (s) =>
          !valid(s.at) ||
          s.at.spaceId !== t.cars[0]!.at.spaceId ||
          this.rail(s.at)?.fixture !== 'station' ||
          !this.world.travel(actor, s.at) ||
          !Number.isSafeInteger(s.dwell) ||
          s.dwell < 1 ||
          (s.freight !== undefined && s.freight !== 'load' && s.freight !== 'unload') ||
          typeof s.reverse !== 'boolean',
      )
    )
      return false;
    t.schedule = stops.map((s) => ({ ...s, at: { ...s.at } }));
    t.cursor = t.wait = 0;
    return true;
  }
  drive(actor: string, id: string, command: 'go' | 'brake' | 'reverse') {
    const t = this.owned(actor, id);
    if (!t) return false;
    if (command === 'reverse') {
      if (!aligned(t)) return false;
      flip(t);
    } else if (command === 'brake') t.running = false;
    else if (command === 'go') {
      t.running = true;
      if (t.cars[0]!.kind === 'minecart') t.push = 8;
    } else return false;
    return true;
  }
  /** The freight car that can be reached through this port, or null. It must stand still, and at the same height. */
  freightCar(actor: string, id: string, index: number, port: Transfer['port']): Car | null {
    const t = this.owned(actor, id),
      c = t?.cars[index];
    return t &&
      c?.kind === 'freight_car' &&
      aligned(t) &&
      key(step(port, port.direction)) === key(c.at) &&
      this.level(port, c.at) &&
      this.world.loaded(port) &&
      this.world.loaded(c.at) &&
      this.world.travel(actor, c.at)
      ? c
      : null;
  }
  // resolve must return the live, authorized stock of the exact facing port.
  transfer(
    actor: string,
    q: Transfer,
    resolve: (port: Transfer['port'], flow: Transfer['flow']) => Stock | null,
  ) {
    const { id, train, car: index, port, flow, stack } = q;
    if (!id || !valid(port) || !directions.includes(port.direction) || !['load', 'unload'].includes(flow))
      return false;
    const fingerprint = JSON.stringify([
      actor,
      train,
      index,
      key(port),
      port.direction,
      flow,
      stack.kind,
      stack.count,
    ]);
    const receipt = '$' + id;
    if (Object.hasOwn(this.state.receipts, receipt)) return this.state.receipts[receipt] === fingerprint;
    const c = this.freightCar(actor, train, index, port);
    if (!c) return false;
    const bin = resolve(port, flow);
    if (!bin || !(flow === 'load' ? move(bin, c.cargo, stack) : move(c.cargo, bin, stack))) return false;
    this.state.receipts[receipt] = fingerprint;
    return true;
  }
  tick() {
    // Stable priority even if a database returns rows in a different order.
    const arrivals: {train: string; flow: 'load'|'unload'}[] = [];
    for (const t of [...this.state.trains].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      const waiting = t.wait > 0;
      const stop = t.schedule[t.cursor];
      this.advance(t);
      // Fire once on arrival, never again during dwell, including a restored save.
      if (!waiting && t.wait > 0 && stop?.freight) arrivals.push({train:t.id,flow:stop.freight});
    }
    return arrivals;
  }
  private advance(t: Train) {
    const cars = ordered(t),
      head = cars[0]!;
    const halt = (status: Train['status']) => {
      t.status = status;
      t.speed = 0;
    };
    if (!t.running && aligned(t)) return halt('parked');
    if (t.wait) {
      t.wait--;
      return halt('waiting');
    }
    const cart = head.kind === 'minecart';
    const rail = this.rail(head.at)!;
    const out =
      t.departure ??
      (rail.links.length === 1
        ? rail.links[0] === head.facing
          ? head.facing
          : undefined
        : exit(rail, opposite(head.facing)));
    const dest = t.next ?? (out && step(head.at, out));
    if (!dest || !this.rail(dest) || !rail.links.includes(toward(head.at, dest)!)) return halt('blocked');
    if (!this.world.loaded(dest) || cars.some((c) => !this.world.loaded(c.at))) return halt('unloaded');
    if (
      (!t.next && this.occupied(dest)) ||
      this.rail(dest)!.red ||
      !this.world.clear(dest) ||
      !this.world.travel(t.owner, dest)
    )
      return halt('blocked');
    for (let i = 0; i < cars.length; i++) {
      const target = i ? cars[i - 1]!.at : dest;
      if (cars[i]!.seats.some((r) => r !== null && !this.world.travel(r, target))) return halt('blocked');
    }
    if (!t.next) {
      if (cart ? !t.push : !t.water || !t.fuel) return halt('stalled');
      if (cart) t.push--;
      else {
        t.water--;
        t.fuel--;
      }
      t.next = dest;
    }
    // A brake request slows to a crawl and settles on the reserved tile.
    t.status = t.running ? 'running' : 'braking';
    t.speed = t.running ? Math.min(cart ? 20 : 40, t.speed + 5) : Math.max(5, t.speed - 10);
    t.progress += t.speed;
    if (t.progress < 100) return;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i]!,
        target = i ? cars[i - 1]!.at : dest;
      c.facing = toward(c.at, target)!;
      c.at = target;
    }
    t.departure = null;
    t.next = null;
    t.progress = 0;
    const stop = t.schedule[t.cursor];
    if (stop && key(stop.at) === key(dest)) {
      t.cursor = (t.cursor + 1) % t.schedule.length;
      t.wait = stop.dwell;
      if (stop.reverse) flip(t);
      return halt('waiting');
    }
    if (!t.running || this.rail(dest)!.fixture === 'buffer_stop') {
      t.running = false;
      halt('parked');
    }
  }
  visuals() {
    return {
      rails: Object.values(this.state.network).map((r) => ({ ...r, links: [...r.links], visual: visual(r) })),
      cars: this.state.trains.flatMap((t) => {
        const cars = ordered(t);
        return t.cars.map((c, index) => {
          const i = cars.indexOf(c);
          const dest = i ? cars[i - 1]!.at : t.next;
          const facing = dest ? toward(c.at, dest)! : c.facing;
          const n = step(c.at, facing),
            dx = n.tileX - c.at.tileX,
            dy = n.tileY - c.at.tileY;
          const x = c.at.tileX + 0.5 + (dx * t.progress) / 100,
            y = c.at.tileY + 0.5 + (dy * t.progress) / 100;
          return {
            train: t.id,
            index,
            visual: c.kind,
            spaceId: c.at.spaceId,
            x,
            y,
            facing,
            seats: c.seats.map((rider, j) => {
              const offset = c.seats.length === 1 ? 0 : j ? 0.2 : -0.2;
              return { rider, x: x + offset * dx, y: y + offset * dy };
            }),
          };
        });
      }),
    };
  }
}
