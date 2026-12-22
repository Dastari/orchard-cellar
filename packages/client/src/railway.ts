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
import { drawRail, drawCar, interpolate, type DrawRider } from './rail-render.js';
import './railway.css';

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
type Action =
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
export function snap(x: number, y: number, camera: Camera, spaceId: number): Tile {
  return {
    spaceId,
    tileX: Math.floor((x + Math.round(camera.x)) / 16),
    tileY: Math.floor((y + Math.round(camera.y)) / 16),
  };
}
export function railwayToolHint(tool: Tool) {
  if (tool === 'inspect') return 'Select a car or toggle a switch or signal.';
  if (fixtures.includes(tool as Fixture))
    return 'Cost per tile · ' + (tool === 'track' ? '1 iron bar' : '2 iron bars') + ' + 1 wood';
  const placement = tool.endsWith('_car') ? 'Place behind selected train' : 'Place on track';
  return 'Cost · ' + (tool === 'locomotive' ? 8 : 3) + ' iron bars · ' + placement;
}

function button(name: string, run: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.onclick = run;
  return b;
}
function field(name: string, input: HTMLInputElement | HTMLSelectElement) {
  const label = document.createElement('label');
  label.append(name, input);
  return label;
}
function select<T extends string>(name: string, values: T[], initial: T, set: (v: T) => void) {
  const input = document.createElement('select');
  input.setAttribute('aria-label', name);
  for (const value of values) input.add(new Option(label(value), value));
  input.value = initial;
  input.onchange = () => set(input.value as T);
  return field(name, input);
}
function numberInput(name: string, value: number, set: (n: number) => void) {
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '1';
  input.value = String(value);
  input.setAttribute('aria-label', name);
  input.oninput = () => set(input.valueAsNumber);
  return field(name, input);
}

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
  private item = 'wood';
  private count = 1;
  private dwell = 10;
  private reverse = false;
  private freight: 'none' | 'load' | 'unload' = 'none';
  private station = '';
  private root = document.createElement('section');
  private toggle = document.createElement('button');
  private panel = document.createElement('div');
  private message = document.createElement('output');
  private signature = '';
  private opened = false;
  get active() {
    return this.opened && !!this.snapshot;
  }
  constructor(
    host: HTMLElement,
    private send: (args: { commandJson: string }) => void | Promise<unknown>,
  ) {
    this.root.className = 'railway-ui';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Railway');
    this.toggle.type = 'button';
    this.toggle.onclick = () => {
      if (this.active) return this.closePanel();
      this.opened = true;
      this.refresh();
      this.panel.querySelector<HTMLElement>('select,button')?.focus();
    };
    this.root.onkeydown = (event) => {
      if (event.key === 'Escape') this.closePanel();
    };
    this.panel.setAttribute('role', 'group');
    this.panel.setAttribute('aria-label', 'Railway controls');
    this.message.setAttribute('aria-atomic', 'true');
    this.root.append(this.toggle, this.panel);
    host.append(this.root);
  }
  closePanel() {
    if (this.panel.contains(document.activeElement)) this.toggle.focus();
    this.opened = false;
    this.point = undefined;
    this.refresh();
  }
  clear() {
    this.snapshot = undefined;
    this.rail = undefined;
    this.view = { rails: [], cars: [] };
    this.previous.clear();
    this.root.hidden = true;
    this.opened = false;
    this.selected = '';
    this.index = 0;
    this.point = undefined;
    this.tool = 'inspect';
    this.message.textContent = '';
    this.station = '';
    this.signature = '';
    this.panel.replaceChildren();
  }
  destroy() {
    this.clear();
    this.root.remove();
  }
  riding(actor: string) {
    return this.view.cars.some((c) => c.seats.some((s) => s.rider === actor));
  }
  private position(c: Car, now: number) {
    return interpolate(this.previous.get(carKey(c)) ?? c, c, (now - this.since) / 100);
  }
  update(snapshot: RailSnapshot, now = performance.now()) {
    const old = this.snapshot;
    if (old && (old.spaceId !== snapshot.spaceId || old.actor !== snapshot.actor)) this.clear();
    this.snapshot = snapshot;
    this.root.hidden = snapshot.watching === true;
    if (this.root.hidden) this.opened = false;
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
    this.refresh();
  }
  reject(reason: string) {
    this.message.textContent = reason;
  }
  private async issue(action: Action) {
    if (!this.snapshot) return;
    const { spaceId, revision } = this.snapshot;
    const commandJson = JSON.stringify({
      ...action,
      spaceId,
      revision,
      id: crypto.randomUUID(),
    });
    this.message.textContent = '';
    try {
      await this.send({ commandJson });
    } catch (e) {
      this.reject(e instanceof Error ? e.message : 'Railway action rejected');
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
    const p = snap(x, y, camera, spaceId);
    this.point = { x, y };
    const r = state.network[key(p)];
    const plan = this.preview(p);
    const tool = this.tool;
    if (plan) {
      if (!plan.ok) this.reject('Cannot build here · ' + plan.reason);
      else void this.issue({ ...p, op: 'place', fixture: tool as Fixture });
    } else if (tool === 'inspect') {
      const car = this.view.cars.find(
        (c) => c.spaceId === spaceId && Math.floor(c.x) === p.tileX && Math.floor(c.y) === p.tileY,
      );
      if (car) {
        this.selected = car.train;
        this.index = car.index;
        this.message.textContent = '';
        this.refresh();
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
  draw(ctx: CanvasRenderingContext2D, camera: Camera, now: number, rider: DrawRider) {
    if (!this.snapshot) return;
    const { spaceId } = this.snapshot;
    const state = this.rail!;
    for (const r of this.view.rails) if (r.spaceId === spaceId) drawRail(ctx, r, camera);
    if (this.active && this.point && this.tool !== 'inspect') {
      const p = snap(this.point.x, this.point.y, camera, spaceId);
      const plan = this.preview(p);
      ctx.save();
      ctx.globalAlpha = 0.65;
      if (plan?.ok) for (const r of plan.changes) drawRail(ctx, r, camera);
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
          drawCar(
            ctx,
            { ...pos, spaceId, visual: this.tool as Vehicle, train: '', index: 0, facing, seats: [] },
            pos,
            camera,
            0,
            false,
            rider,
          );
        }
      }
      ctx.strokeStyle = valid ? '#adff86' : '#ff5656';
      ctx.lineWidth = 1;
      ctx.strokeRect(p.tileX * 16 - Math.round(camera.x) + 0.5, p.tileY * 16 - Math.round(camera.y) + 0.5, 15, 15);
      ctx.restore();
    }
    const cars = this.view.cars.filter((c) => c.spaceId === spaceId).map((c) => ({ c, p: this.position(c, now) }));
    for (const { c, p } of cars.sort((a, b) => a.p.y - b.p.y)) {
      const t = state.trains.find((t) => t.id === c.train)!;
      drawCar(
        ctx,
        c,
        p,
        camera,
        t.running || t.status === 'braking' || c.visual === 'locomotive' ? Math.floor(now * 0.006) : 0,
        !!t.cars[c.index]!.cargo.stacks.length,
        rider,
      );
    }
  }
  private refresh() {
    this.panel.hidden = !this.active;
    this.toggle.setAttribute('aria-expanded', String(this.active));
    this.toggle.textContent = this.active ? 'Close railway ×' : 'Railway';
    if (!this.active || !this.snapshot) return;
    const { actor, spaceId } = this.snapshot;
    const state = this.rail!;
    const riding = this.riding(actor);
    const t = state.trains.find((t) => t.id === this.selected);
    const car = t?.cars[this.index];
    const stations = this.view.rails.filter((r) => r.spaceId === spaceId && r.fixture === 'station');
    const coords = (p: Tile) => p.tileX + ', ' + p.tileY;
    const signature = JSON.stringify([
      this.tool,
      riding,
      this.selected,
      this.index,
      t?.status,
      t?.water,
      t?.fuel,
      t?.schedule,
      t?.cursor,
      car?.cargo,
      this.snapshot.workshop?.machines.map((m) => [m.id, m.enabled]),
      this.view.cars.find((c) => c.train === this.selected && c.index === this.index)?.x,
      this.view.cars.find((c) => c.train === this.selected && c.index === this.index)?.y,
      car?.seats,
      stations.map(coords),
    ]);
    if (signature === this.signature) return;
    this.signature = signature;
    const focused = document.activeElement;
    const restore =
      this.panel.contains(focused) && focused instanceof HTMLElement
        ? (focused.getAttribute('aria-label') ?? focused.textContent)
        : null;
    const scroll = this.panel.scrollTop;
    this.panel.replaceChildren();
    const group = (name: string) => {
      const section = document.createElement('fieldset');
      const title = document.createElement('legend');
      title.textContent = name;
      section.append(title);
      this.panel.append(section);
      return section;
    };
    let panel = group(riding ? 'Passenger' : 'Railway');
    function line(text: string) {
      const row = document.createElement('div');
      row.textContent = text;
      panel.append(row);
    }
    if (riding) panel.append(button('Disembark', () => this.issue({ op: 'disembark' })));
    else {
      panel.append(
        select('Railway tool', tools, this.tool, (v) => {
          this.tool = v;
          this.message.textContent = '';
          this.refresh();
        }),
      );
      if (this.tool === 'minecart' || this.tool === 'locomotive')
        panel.append(select('Facing', [...directions], this.facing, (v) => (this.facing = v)));
      const hint = railwayToolHint(this.tool);
      panel.querySelector('select')!.setAttribute('aria-description', hint);
      line(hint);
    }
    if (t && car) {
      panel = group('Train controls');
      const train = t.id;
      const index = this.index;
      line(label(car.kind) + ' · ' + train + ' · ' + t.status);
      if (!riding && car.seats.includes(null))
        panel.append(button('Board', () => this.issue({ op: 'board', train, car: index })));
      if (car.kind === 'freight_car')
        line(
          t.owner !== actor
            ? 'Private wagon'
            : car.cargo.stacks.map((s) => s.count + ' × ' + s.kind).join(', ') || 'Empty wagon',
        );
      if (t.owner === actor && (!riding || t.cars[0]!.seats.includes(actor))) {
        for (const op of ['go', 'brake', 'reverse'] as const)
          panel.append(
            button(op === 'go' && car.kind === 'minecart' ? 'Push' : label(op), () => this.issue({ op, train })),
          );
        if (car.kind === 'freight_car' && !riding) {
          panel = group('Freight');
          line('Stand beside wagon · carried goods');
          panel.append(
            select(
              'Cargo',
              [
                'wood',
                'plank',
                'stone',
                'coal',
                'iron_ore',
                'copper_ore',
                'iron_bar',
                'copper_bar',
                'apple',
                'must',
                'pomace',
              ],
              this.item,
              (v) => (this.item = v),
            ),
            numberInput('Count', this.count, (v) => (this.count = v)),
          );
          for (const op of ['load', 'unload'] as const)
            panel.append(
              button(label(op), () => {
                if (!Number.isSafeInteger(this.count) || this.count < 1)
                  return this.reject('Enter a positive whole quantity.');
                return this.issue({
                  op,
                  train,
                  car: index,
                  item: this.item,
                  count: this.count,
                });
              }),
            );
          const wagon = this.view.cars.find((c) => c.train === train && c.index === index);
          if (wagon && Number.isInteger(wagon.x - 0.5) && Number.isInteger(wagon.y - 0.5)) {
            const at = { spaceId, tileX: wagon.x - 0.5, tileY: wagon.y - 0.5 };
            for (const m of this.snapshot.workshop?.machines ?? []) {
              if (!m.enabled || !['loader', 'hopper', 'bin'].includes(m.kind)) continue;
              const direction = toward(m, at);
              if (
                !direction ||
                (m.kind === 'loader' && direction !== m.direction) ||
                (m.kind === 'hopper' && direction !== directions[(directions.indexOf(m.direction) + 2) % 4])
              )
                continue;
              const flow = m.kind === 'loader' ? 'load' : 'unload';
              const port = { spaceId, tileX: m.tileX, tileY: m.tileY, direction };
              panel.append(
                button((flow === 'load' ? 'Load from ' : 'Unload to ') + label(m.kind) + ' · ' + coords(m), () => {
                  if (!this.snapshot?.workshop || !Number.isSafeInteger(this.count) || this.count < 1)
                    return this.reject('Select workshop stock and a positive quantity.');
                  return this.issue({
                    op: 'workshop',
                    train,
                    car: index,
                    flow,
                    port,
                    stack: { kind: this.item, count: this.count },
                    workshopRevision: this.snapshot.workshop.revision,
                  });
                }),
              );
            }
          }
        }
        if (car.kind === 'locomotive') {
          line('Fuel ' + t.fuel + ' · Water ' + t.water);
          for (const op of ['coal', 'water'] as const)
            panel.append(button(op === 'coal' ? 'Add coal' : 'Refill water', () => this.issue({ op, train })));
          panel = group('Schedule');
          line('10 dwell ticks = 1 second');
          const schedule = (stops: Stop[]) => this.issue({ op: 'schedule', train, stops });
          t.schedule.forEach((stop, i) =>
            panel.append(
              button(
                (i === t.cursor ? '▶ ' : '') +
                  coords(stop.at) +
                  ' · ' +
                  stop.dwell +
                  (stop.freight ? ' · ' + label(stop.freight) : '') +
                  (stop.reverse ? ' ↩' : '') +
                  ' · Remove stop',
                () => schedule(t.schedule.filter((_, j) => j !== i)),
              ),
            ),
          );
          if (stations.length) {
            const choices = stations.map(coords);
            if (!choices.includes(this.station)) this.station = choices[0]!;
            const reverse = document.createElement('input');
            reverse.type = 'checkbox';
            reverse.setAttribute('aria-label', 'Reverse at stop');
            reverse.checked = this.reverse;
            reverse.onchange = () => (this.reverse = reverse.checked);
            const caption = document.createElement('label');
            caption.append(reverse, 'Reverse');
            panel.append(
              select('Station', choices, this.station, (v) => (this.station = v)),
              numberInput('Dwell ticks', this.dwell, (v) => (this.dwell = v)),
              caption,
              select(
                'Automatic freight',
                ['none', 'load', 'unload'] as const,
                this.freight,
                (v) => (this.freight = v),
              ),
              button('Add stop', () => {
                if (!Number.isSafeInteger(this.dwell) || this.dwell < 1)
                  return this.reject('Enter a positive whole dwell time.');
                const { tileX, tileY } = stations.find((r) => coords(r) === this.station)!;
                return schedule([
                  ...t.schedule,
                  {
                    at: { spaceId, tileX, tileY },
                    dwell: this.dwell,
                    reverse: this.reverse,
                    ...(this.freight === 'none' ? {} : { freight: this.freight }),
                  },
                ]);
              }),
            );
          } else line('Build a station to add stops.');
        }
      }
    }
    this.panel.append(this.message);
    this.panel.scrollTop = scroll;
    if (restore !== null) {
      const controls = this.panel.querySelectorAll<HTMLElement>('button, select, input');
      const match = [...controls].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === restore);
      (match ?? controls[0] ?? this.toggle).focus({ preventScroll: !!match });
    }
  }
}
