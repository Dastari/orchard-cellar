import {
  Railway,
  preview,
  toward,
  type Train,
  type Stack,
  type Network,
  key,
  directions,
  type RailWorld,
  type RailwayState,
  type Tile,
  type Fixture,
  type Direction,
  type Vehicle,
  type Stop,
} from '@orchard/sim/railway';
import type { LandHeights } from '@orchard/sim/automation';
import { drawRail, drawCar, drawRailGround, interpolate, railDepthItems, type DrawRider, type RailPart } from './rail-render.js';
import { seenTile } from './workshop-cliff.js';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import type { GameDockModel, GameDockPart, GameDockTile } from '@orchard/ui/game';
import mapping from '../../assets/props/rail_mapping.json';
import { railRefusal, type FreightCar } from './railway-freight.js';
import { buildTile } from './workshop-panel.js';

export interface RailSnapshot {
  state: RailwayState | RailProjection;
  revision: number;
  spaceId: number;
  actor: string;
  terrain: RailWorld;
  workshop?: import('@orchard/sim/automation').Works | undefined;
  /** Somebody who sees the trains but has no part in them. */
  watching?: boolean;
}
type Camera = { x: number; y: number };
type Tool = 'inspect' | Fixture | Vehicle;
export type RailAction =
  | {
      op: 'workshop';
      train: string;
      car: number;
      flow: 'load' | 'unload';
      port: Tile & { direction: Direction };
      stack: Stack;
      workshopRevision: number;
    }
  | ({ op: 'place'; fixture: Fixture } & Tile)
  | ({ op: 'toggle' } & Tile)
  | ({ op: 'spawn'; kind: 'minecart' | 'locomotive'; facing: Direction } & Tile)
  | ({
      op: 'couple';
      kind: 'passenger_car' | 'freight_car';
      train: string;
    } & Tile)
  | { op: 'board'; train: string; car: number }
  | { op: 'disembark' }
  | { op: 'go' | 'brake' | 'reverse' | 'coal' | 'water'; train: string }
  | { op: 'schedule'; train: string; stops: Stop[] }
  | { op: 'sort' | 'stow'; train: string; car: number }
  | { op: 'unstow'; train: string; car: number; place: number }
  | {
      op: 'load' | 'unload';
      train: string;
      car: number;
      item: string;
      count: number;
    };
const tools: Tool[] = [
  'inspect',
  'track',
  'station',
  'signal',
  'buffer_stop',
  'minecart',
  'locomotive',
  'passenger_car',
  'freight_car',
];
const fixtures: Fixture[] = ['track', 'station', 'signal', 'buffer_stop'];
const label = (s: string) => s[0]!.toUpperCase() + s.slice(1).replaceAll('_', ' ');
type Visuals = ReturnType<Railway['visuals']>;
type Car = Visuals['cars'][number];

export interface RailProjection {
  rails: Visuals['rails'];
  cars: (Omit<Car, 'seats'> & { seats: { mine: boolean; occupied: boolean; x?: number; y?: number }[] })[];
  trains: (Pick<Train, 'id' | 'status' | 'running' | 'fuel' | 'water'> & {
    mine: boolean;
    cargo?: Stack[][];
    /** The chests in each car, and the number of what lies in a filled one. */
    stowed?: { place: number; item: string; contents?: string }[][];
    schedule?: Stop[];
    cursor?: number;
  })[];
}

// A subscribed view intentionally omits identities and other owners' freight.
export function railPresentation({ state, terrain, actor }: RailSnapshot) {
  if ('network' in state) {
    const railway = new Railway(terrain, state);
    return {
      view: railway.visuals(),
      network: state.network,
      trains: state.trains,
      occupied: (p: Tile) => railway.occupied(p),
    };
  }
  const network: Network = Object.fromEntries(state.rails.map((r) => [key(r), r]));
  const cars = state.cars.map((c) => ({
    ...c,
    seats: c.seats.map((s) => ({ x: c.x, y: c.y, rider: s.mine ? actor : s.occupied ? '' : null })),
  }));
  const trains = state.trains.map((t) => ({
    ...t,
    owner: t.mine ? actor : null,
    schedule: t.schedule ?? [],
    cars: cars
      .filter((c) => c.train === t.id)
      .sort((a, b) => a.index - b.index)
      .map((c) => ({
        kind: c.visual,
        seats: c.seats.map((s) => s.rider),
        cargo: { stacks: t.cargo?.[c.index] ?? [] },
      })),
  }));
  const occupied = (p: Tile) =>
    cars.some(
      (c) => c.spaceId === p.spaceId && Math.abs(c.x - p.tileX - 0.5) < 1 && Math.abs(c.y - p.tileY - 0.5) < 1,
    );
  return { view: { rails: state.rails, cars }, network, trains, occupied };
}
const carKey = (c: Car) => c.train + ':' + c.index;
/** `heights`: null or left out where all land is flat. */
export function snap(x: number, y: number, camera: Camera, spaceId: number, heights?: LandHeights | null): Tile {
  return seenTile({
    spaceId,
    tileX: Math.floor((x + Math.round(camera.x)) / 16),
    tileY: Math.floor((y + Math.round(camera.y)) / 16),
  }, heights);
}
/** What one of these costs, as the world takes it. */
export function railwayToolCost(tool: Tool): Stack[] {
  if (tool === 'inspect') return [];
  if (fixtures.includes(tool as Fixture))
    return [{ kind: 'iron_bar', count: tool === 'track' ? 1 : 2 }, { kind: 'wood', count: 1 }];
  return [{ kind: 'iron_bar', count: tool === 'locomotive' ? 8 : 3 }];
}
export function railwayToolHint(tool: Tool) {
  if (tool === 'inspect') return 'Select a car, or press a switch or signal to turn it.';
  if (fixtures.includes(tool as Fixture)) return 'Choose a tile for it.';
  return tool.endsWith('_car') ? 'Place it behind the selected train.' : 'Place it on track.';
}

const icons = new Map<string, LoadedAsset | null>();
/** The picture of a tool, once it is loaded. */
function toolPicture(tool: Exclude<Tool, 'inspect'>, loaded: () => void): GameDockTile['picture'] {
  const name = mapping[tool === 'track' ? 'rail_straight' : tool].icon;
  if (!icons.has(name)) {
    icons.set(name, null);
    void loadGeneratedAsset(name).then((asset) => { icons.set(name, asset); loaded(); }).catch(() => {});
  }
  const asset = icons.get(name), frame = asset && selectAtlasFrame(asset.metadata, 'base', 0);
  if (!asset || !frame) return undefined;
  return (context, { x, y }) => context.drawImage(asset.image, frame.x, frame.y, frame.width, frame.height, x, y, frame.width, frame.height);
}
/** One step through a list, round its ends. */
const step = <T>(list: readonly T[], now: T, by: number): T => list[(list.indexOf(now) + by + list.length) % list.length]!;
/** What it says where the land rises or falls beside a track. */
const NO_CLIFF = 'A track cannot cross the edge of a hill.', NOT_JOINED = 'It does not join the track at the other height.';
/** Lines on the map, from the top of a tile, or from the middle of a car: over the ground of the next row, and rails under trains. */
const RAIL_LINE = 16.1, PLAN_LINE = 16.2, CAR_LINE = 24.3;
/** The world counts ten of them in a second. */
const DWELL_TICKS = 10, LONGEST_DWELL = 60 * DWELL_TICKS;

export class RailwayClient {
  private snapshot?: RailSnapshot;
  private rail?: ReturnType<typeof railPresentation>;
  private view: Visuals = { rails: [], cars: [] };
  private previous = new Map<string, Camera>();
  private since = 0;
  private tool: Tool = 'inspect';
  private facing: Direction = 'east';
  private point?: Camera;
  private selected = '';
  private index = 0;
  private dwell = 10;
  private reverse = false;
  private freight: 'none' | 'load' | 'unload' = 'none';
  private station = '';
  private message = '';
  private opened = false;
  /** How high the land here lies. Null where all of it is flat. */
  heights: LandHeights | null = null;
  get active() {
    return this.opened && !!this.snapshot;
  }
  constructor(
    private send: (args: { commandJson: string }) => void | Promise<unknown>,
    /** Opens the window of a freight car. */
    private openCargo: (train: string, index: number) => void = () => {},
    /** Something its menu shows is different now. */
    private changed: () => void = () => {},
  ) {}
  /** Whether there is a railway here for this player, whose menu can open. */
  get offered() {
    return !!this.snapshot && this.snapshot.watching !== true;
  }
  openPanel() {
    this.opened = this.offered;
    this.changed();
  }
  closePanel() {
    if (!this.opened) return;
    this.opened = false;
    this.point = undefined;
    this.changed();
  }
  clear() {
    this.snapshot = undefined;
    this.rail = undefined;
    this.view = { rails: [], cars: [] };
    this.previous.clear();
    this.opened = false;
    this.selected = '';
    this.index = 0;
    this.point = undefined;
    this.tool = 'inspect';
    this.message = '';
    this.station = '';
    this.changed();
  }
  riding(actor: string) {
    return this.view.cars.some((c) => c.seats.some((s) => s.rider === actor));
  }
  rideSound(actor: string) {
    const car = this.view.cars.find(c => c.seats.some(s => s.rider === actor));
    if (!car) return undefined;
    const status = this.rail?.trains.find(t => t.id === car.train)?.status;
    if (status === 'braking') return 'braking' as const;
    if (status !== 'running') return 'stopped' as const;
    return car.visual === 'minecart' ? 'cart' as const : 'train' as const;
  }
  /** The player's own freight cars here. */
  freightCars(): FreightCar[] {
    const { snapshot } = this;
    if (!snapshot) return [];
    return this.view.cars.flatMap((c) => {
      const train = c.visual === 'freight_car' && c.spaceId === snapshot.spaceId
        ? this.rail!.trains.find((t) => t.id === c.train && t.owner === snapshot.actor) : undefined;
      if (!train) return [];
      const tileX = c.x - 0.5, tileY = c.y - 0.5, stowed = 'stowed' in train ? train.stowed?.[c.index] : undefined;
      const stands = train.status !== 'running' && train.status !== 'braking' && Number.isInteger(tileX) && Number.isInteger(tileY);
      return [{ train: c.train, index: c.index, facing: c.facing, cargo: train.cars[c.index]?.cargo.stacks ?? [],
        chests: (stowed ?? []).map(({ place, item, contents }) => ({ place, itemKind: item, quantity: 1, ...(contents === undefined ? {} : { contents: BigInt(contents) }) })), at: stands ? { spaceId: c.spaceId, tileX, tileY } : null }];
    });
  }
  freightCar(train: string, index: number) {
    return this.freightCars().find((car) => car.train === train && car.index === index) ?? null;
  }
  private position(c: Car, now: number) {
    return interpolate(this.previous.get(carKey(c)) ?? c, c, (now - this.since) / 100);
  }
  update(snapshot: RailSnapshot, now = performance.now()) {
    const old = this.snapshot;
    if (old && (old.spaceId !== snapshot.spaceId || old.actor !== snapshot.actor)) this.clear();
    this.snapshot = snapshot;
    if (snapshot.watching) this.opened = false;
    this.rail = railPresentation(snapshot);
    const next = this.rail.view;
    if (!this.view.cars.length || old?.revision !== snapshot.revision || old.state !== snapshot.state) {
      this.previous = new Map(this.view.cars.map((c) => [carKey(c), this.position(c, now)]));
      this.since = now;
    }
    this.view = next;
    const seat = next.cars.find((c) => c.seats.some((s) => s.rider === snapshot.actor));
    if (seat) {
      this.selected = seat.train;
      this.index = seat.index;
      this.tool = 'inspect';
    }
    this.changed();
  }
  reject(reason: string) {
    this.message = reason;
    this.changed();
  }
  /** The answer is what went wrong, in words, or null. */
  async issue(action: RailAction): Promise<string | null> {
    if (!this.snapshot) return null;
    const { spaceId, revision } = this.snapshot;
    const commandJson = JSON.stringify({
      ...action,
      spaceId,
      revision,
      id: crypto.randomUUID(),
    });
    if (this.message) this.reject('');
    try {
      await this.send({ commandJson });
      return null;
    } catch (e) {
      const words = e instanceof Error ? railRefusal(e.message, action.op) : 'Railway action rejected';
      this.reject(words);
      return words;
    }
  }
  hover(x: number, y: number, camera: Camera) {
    this.point = Number.isFinite(x + camera.x + y + camera.y) ? { x, y } : undefined;
  }
  private preview(p: Tile) {
    if (this.snapshot && fixtures.includes(this.tool as Fixture))
      return preview(
        this.rail!.network,
        this.snapshot.terrain,
        this.rail!.occupied,
        this.snapshot.actor,
        p,
        this.tool as Fixture,
      );
  }
  click(x: number, y: number, camera: Camera) {
    if (!this.active || !this.snapshot) return false;
    const { spaceId } = this.snapshot;
    const state = this.rail!;
    const p = snap(x, y, camera, spaceId, this.heights);
    this.point = { x, y };
    const r = state.network[key(p)];
    const plan = this.preview(p);
    const tool = this.tool;
    if (plan) {
      if (!plan.ok) this.reject(plan.reason === 'cliff' ? NO_CLIFF : 'Cannot build here · ' + plan.reason);
      else {
        void this.issue({ ...p, op: 'place', fixture: tool as Fixture });
        if (plan.apart) this.reject(NOT_JOINED);
      }
    } else if (tool === 'inspect') {
      const car = this.view.cars.find(
        (c) => c.spaceId === spaceId && Math.floor(c.x) === p.tileX && Math.floor(c.y) === p.tileY,
      );
      if (car) {
        this.selected = car.train;
        this.index = car.index;
        this.reject('');
        if (this.freightCar(car.train, car.index)) this.openCargo(car.train, car.index);
      } else if (r && (r.links.length === 3 || r.fixture === 'signal')) void this.issue({ ...p, op: 'toggle' });
      else this.reject('Select a train, signal or switch.');
    } else if (!r || this.rail!.occupied(p)) this.reject('Choose an empty track tile.');
    else if (tool === 'minecart' || tool === 'locomotive') {
      if (!r.links.includes(this.facing)) this.reject('Face along a connected rail.');
      else void this.issue({ ...p, op: 'spawn', kind: tool, facing: this.facing });
    } else if (tool === 'passenger_car' || tool === 'freight_car') {
      if (!this.selected) this.reject('Inspect a locomotive first.');
      else
        void this.issue({
          ...p,
          op: 'couple',
          kind: tool,
          train: this.selected,
        });
    }
    return true;
  }
  /** Everything of the railway here, from below: rails, what is about to be built, trains. */
  private parts(camera: Camera, now: number, rider: DrawRider): RailPart[] {
    if (!this.snapshot) return [];
    const { spaceId } = this.snapshot;
    const state = this.rail!;
    const on = (at: { tileX: number; tileY: number }, line: number, draw: RailPart['draw']): RailPart =>
      ({ on: at, line: at.tileY * 16 + line, level: this.heights?.level(at) ?? 0, draw });
    const parts = this.view.rails.filter((r) => r.spaceId === spaceId).map((r) => on(r, RAIL_LINE, (ctx, from) => drawRail(ctx, r, from)));
    if (this.active && this.point && this.tool !== 'inspect') {
      const p = snap(this.point.x, this.point.y, camera, spaceId, this.heights);
      const plan = this.preview(p);
      const faint = (draw: RailPart['draw']): RailPart['draw'] => (ctx, from) => {
        ctx.save();
        ctx.globalAlpha = 0.65;
        draw(ctx, from);
        ctx.restore();
      };
      if (plan?.ok) for (const r of plan.changes) parts.push(on(r, PLAN_LINE, faint((ctx, from) => drawRail(ctx, r, from))));
      let valid = plan?.ok ?? false;
      if (!plan) {
        const engine = this.tool === 'minecart' || this.tool === 'locomotive';
        const tail = this.view.cars.filter((c) => c.train === this.selected).at(-1);
        const facing = engine
          ? this.facing
          : tail && toward(p, { spaceId, tileX: Math.floor(tail.x), tileY: Math.floor(tail.y) });
        valid = !!facing && !!state.network[key(p)]?.links.includes(facing) && !state.occupied(p);
        if (valid && facing) {
          const pos = { x: p.tileX + 0.5, y: p.tileY + 0.5 };
          const car: Car = { ...pos, spaceId, visual: this.tool as Vehicle, train: '', index: 0, facing, seats: [] };
          parts.push(on(p, PLAN_LINE, faint((ctx, from) => drawCar(ctx, car, pos, from, 0, false, rider))));
        }
      }
      parts.push(on(p, PLAN_LINE, faint((ctx, from) => {
        ctx.strokeStyle = valid ? '#adff86' : '#ff5656';
        ctx.lineWidth = 1;
        ctx.strokeRect(p.tileX * 16 - Math.round(from.x) + 0.5, p.tileY * 16 - Math.round(from.y) + 0.5, 15, 15);
      })));
    }
    const cars = this.view.cars.filter((c) => c.spaceId === spaceId).map((c) => ({ c, p: this.position(c, now) }));
    for (const { c, p } of cars.sort((a, b) => a.p.y - b.p.y)) {
      const t = state.trains.find((t) => t.id === c.train)!;
      const phase = t.running || t.status === 'braking' || c.visual === 'locomotive' ? Math.floor(now * 0.006) : 0;
      const tileY = Math.floor(p.y);
      parts.push(on({ tileX: Math.floor(p.x), tileY }, (p.y - tileY) * 16 + CAR_LINE,
        (ctx, from) => drawCar(ctx, c, p, from, phase, !!t.cars[c.index]!.cargo.stacks.length, rider)));
    }
    return parts;
  }
  /** What lies on level ground, under everybody. The context is scaled already. */
  draw(ctx: CanvasRenderingContext2D, camera: Camera, now: number, rider: DrawRider) {
    drawRailGround(ctx, this.parts(camera, now, rider), camera);
  }
  /** What lies on a hill, for the world's painter. */
  depthItems(camera: Camera & { scale: number }, now: number, rider: DrawRider) {
    return this.heights ? railDepthItems(this.parts(camera, now, rider), camera) : [];
  }
  private stations() {
    return this.view.rails.filter((r) => r.spaceId === this.snapshot?.spaceId && r.fixture === 'station');
  }
  /** The train whose car was selected last, with that car. */
  private chosen() {
    const train = this.rail?.trains.find((t) => t.id === this.selected), car = train?.cars[this.index];
    return train && car ? { train, car } : null;
  }
  /** The menu of the railway: what is selected, and what can be built. */
  menu(available?: (kind: string) => number): GameDockModel {
    const { actor = '' } = this.snapshot ?? {}, riding = this.riding(actor), { tool } = this;
    const loose = tool === 'minecart' || tool === 'locomotive';
    return {
      title: 'Railway',
      head: [
        ...(riding ? [{ kind: 'buttons' as const, buttons: [{ id: 'disembark', label: 'Get off', icon: 'down' as const }] }] : [
          { kind: 'buttons' as const, buttons: [{ id: 'tool:inspect', label: 'Inspect', icon: 'search' as const, selected: tool === 'inspect' }] },
          ...(loose ? [{ kind: 'choice' as const, id: 'facing', name: 'It faces', value: label(this.facing) }] : []),
          { kind: 'text' as const, text: railwayToolHint(tool), tone: 'muted' as const },
        ]),
        ...(this.message ? [{ kind: 'text' as const, text: this.message, tone: 'warn' as const }] : []),
      ],
      body: [
        ...this.trainParts(actor, riding),
        ...(riding ? [] : [
          { kind: 'heading' as const, text: 'Build' },
          { kind: 'tiles' as const, tiles: tools.flatMap((each) => each === 'inspect' ? [] : [buildTile('tool:' + each, label(each),
            railwayToolCost(each), available, each === tool, toolPicture(each, this.changed))]) },
        ]),
      ],
    };
  }
  private trainParts(actor: string, riding: boolean): GameDockPart[] {
    const chosen = this.chosen();
    if (!chosen) return [];
    const { train: t, car } = chosen, mine = t.owner === actor;
    const parts: GameDockPart[] = [{ kind: 'heading', text: label(car.kind), right: label(t.status) }];
    const buttons = (...list: Extract<GameDockPart, { kind: 'buttons' }>['buttons']) => { if (list.length) parts.push({ kind: 'buttons', buttons: list }); };
    const text = (words: string) => parts.push({ kind: 'text', text: words, tone: 'muted' });
    if (car.kind === 'freight_car')
      text(!mine ? 'Somebody else’s freight.' : car.cargo.stacks.map((s) => s.count + ' × ' + label(s.kind)).join(', ') || 'It is empty.');
    if (car.kind === 'locomotive' && mine) text('Fuel ' + t.fuel + ' · Water ' + t.water);
    const drives = mine && (!riding || t.cars[0]!.seats.includes(actor));
    buttons(
      ...(!riding && car.seats.includes(null) ? [{ id: 'board', label: 'Get on', icon: 'up' as const }] : []),
      ...(drives && !riding && car.kind === 'freight_car' ? [{ id: 'cargo', label: 'Open cargo', icon: 'box' as const }] : []),
    );
    if (!drives) return parts;
    buttons({ id: 'go', label: car.kind === 'minecart' ? 'Push' : 'Go', tone: 'success' }, { id: 'brake', label: 'Brake', tone: 'danger' }, { id: 'reverse', label: 'Reverse' });
    if (car.kind !== 'locomotive') return parts;
    buttons({ id: 'coal', label: 'Add coal', icon: 'flame' }, { id: 'water', label: 'Add water', icon: 'drop' });
    parts.push({ kind: 'heading', text: 'Timetable' });
    const stations = this.stations();
    if (!stations.length) { text('Build a station to add stops.'); return parts; }
    t.schedule.forEach((stop, i) => {
      const at = stations.findIndex((r) => key(r) === key(stop.at));
      buttons({ id: 'stop:' + i, icon: 'cross', selected: i === t.cursor, label: [
        at < 0 ? place(stop.at) : 'Station ' + (at + 1), stop.dwell / DWELL_TICKS + ' s',
        stop.freight ? label(stop.freight) : '', stop.reverse ? 'Back' : '',
      ].filter(Boolean).join(' · ') });
    });
    const station = this.nextStation();
    parts.push(
      { kind: 'choice', id: 'station', name: 'Stop at', value: `Station ${stations.indexOf(station!) + 1} (${place(station!)})` },
      { kind: 'choice', id: 'dwell', name: 'Wait', value: this.dwell / DWELL_TICKS + ' s' },
      { kind: 'choice', id: 'freight', name: 'Freight', value: label(this.freight) },
      { kind: 'check', id: 'back', label: 'Turn back there', value: this.reverse },
    );
    buttons({ id: 'add', label: 'Add stop', icon: 'plus' });
    return parts;
  }
  private nextStation() {
    const stations = this.stations();
    return stations.find((r) => key(r) === this.station) ?? stations[0];
  }
  /** What a button of the menu does. */
  act(id: string) {
    if (!this.snapshot || !this.rail) return;
    const chosen = this.chosen(), train = chosen?.train.id ?? '', by = id.endsWith('-') ? -1 : 1;
    const schedule = (stops: Stop[]) => void this.issue({ op: 'schedule', train, stops });
    const [name, at] = id.split(':');
    if (name === 'tool') { this.tool = at as Tool; this.message = ''; }
    else if (id === 'disembark') void this.issue({ op: 'disembark' });
    else if (id === 'facing-' || id === 'facing+') this.facing = step(directions, this.facing, by);
    else if (id === 'dwell-' || id === 'dwell+') this.dwell = Math.max(DWELL_TICKS, Math.min(LONGEST_DWELL, this.dwell + by * DWELL_TICKS));
    else if (id === 'freight-' || id === 'freight+') this.freight = step(['none', 'load', 'unload'] as const, this.freight, by);
    else if (id === 'back') this.reverse = !this.reverse;
    else if (id === 'station-' || id === 'station+') {
      const stations = this.stations(), now = this.nextStation();
      if (now) this.station = key(step(stations, now, by));
    } else if (!chosen) return;
    else if (id === 'board') void this.issue({ op: 'board', train, car: this.index });
    else if (id === 'cargo') this.openCargo(train, this.index);
    else if (id === 'go' || id === 'brake' || id === 'reverse' || id === 'coal' || id === 'water') void this.issue({ op: id, train });
    else if (name === 'stop') schedule(chosen.train.schedule.filter((_, i) => i !== Number(at)));
    else if (id === 'add') {
      const station = this.nextStation();
      if (station) schedule([...chosen.train.schedule, {
        at: { spaceId: station.spaceId, tileX: station.tileX, tileY: station.tileY }, dwell: this.dwell, reverse: this.reverse,
        ...(this.freight === 'none' ? {} : { freight: this.freight }),
      }]);
    }
    this.changed();
  }
}
const place = (p: Tile) => p.tileX + ', ' + p.tileY;
