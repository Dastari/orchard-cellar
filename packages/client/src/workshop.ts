import { planRun, workshopLimit, type BeltRun, type RunPiece } from '@orchard/sim/industrial-layout';
import {
  directions,
  footprint,
  key,
  offset,
  preview,
  rotate,
  type Command,
  type Direction,
  type Machine,
  type Part,
  type Plan,
  type Site,
  type Stack,
  type Tile,
  type Works,
} from '@orchard/sim/automation';

export interface WorkshopSnapshot {
  works: Works;
  site: Site;
  selected: Stack | null;
  /** Total spendable quantity across unlocked slots, when available. */
  available?: (kind: string) => number;
}

export const reasons: Record<string, string> = {
  limit: 'Workshop limit reached.',
  stale: 'Workshop changed. Start a new run.',
  invalid: 'Invalid installation.',
  unloaded: 'Area has not loaded.',
  outside: 'Keep the entire footprint inside your plot or cellar.',
  blocked: 'Requires clear floor.',
  dry: 'Place the back of the wheel in water.',
  access: 'Move closer on your own land.',
  locked: 'Build a hand mill, deposit wood and crank four times to unlock automation.',
  occupied: 'Another machine occupies this tile.',
  materials: 'Missing construction materials.',
};

export function outputs(p: Plan): Direction[] {
  const d = p.direction;
  switch (p.kind) {
    case 'bin':
    case 'loader':
      return [];
    case 'splitter':
      return [rotate(d, -1), rotate(d)];
    case 'gearbox':
      return [d, rotate(d, -1), rotate(d)];
    default:
      return [d];
  }
}

// d is the direction of travel into the receiving tile.
function connects(from: Plan, to: Plan, d: Direction) {
  if (!outputs(from).includes(d)) return false;
  if (from.kind === 'boiler') return to.kind === 'steam_engine' && to.direction === d;
  if (['shaft', 'gearbox', 'waterwheel', 'steam_engine'].includes(from.kind))
    return (
      ['mill', 'press'].includes(to.kind) || (['shaft', 'gearbox'].includes(to.kind) && to.direction === d)
    );
  switch (to.kind) {
    case 'belt_corner':
      return [rotate(d), rotate(d, -1)].includes(to.direction);
    case 'merger':
      return to.direction !== rotate(d, 2);
    case 'belt_straight':
    case 'splitter':
      return to.direction === d;
    case 'shaft':
    case 'gearbox':
    case 'steam_engine':
    case 'waterwheel':
      return false;
    default:
      return true;
  }
}

export function incomingSide(p: Plan, grid: ReadonlyMap<string, Machine>) {
  const back = rotate(p.direction, 2);
  if (p.kind !== 'belt_corner' && p.kind !== 'merger') return back;
  const sides = [rotate(p.direction), rotate(p.direction, -1)];
  if (p.kind === 'merger') {
    // After transfer the merger cursor points one past the winning travel direction.
    const machine = grid.get(key(p));
    if (machine?.input.length) return rotate(directions[0], machine.cursor + 1);
    sides.unshift(back);
  }
  return (
    sides.find((side) => {
      const source = grid.get(key(offset(p, side)));
      return source && connects(source, p, rotate(side, 2));
    }) ?? sides[0]!
  );
}

export function placement(snapshot: WorkshopSnapshot, plan: Plan, auto = true) {
  const { works, site, available } = snapshot;
  const first = preview(works, site, plan);
  let best = first,
    score = -1;
  if (auto) {
    const grid = new Map(works.machines.map((m) => [key(m), m]));
    for (const turns of [0, 1, -1, 2]) {
      const candidate = turns ? preview(works, site, plan, turns) : first;
      if (candidate.error) continue;
      const p = candidate.plan;
      let matches = 0;
      for (const side of directions) {
        const neighbour = grid.get(key(offset(p, side)));
        if (!neighbour) continue;
        if (connects(neighbour, p, rotate(side, 2))) matches += 2;
        if (connects(p, neighbour, side)) matches++;
      }
      if (matches > score) {
        score = matches;
        best = candidate;
      }
    }
  }
  const error =
    best.error ?? (available && best.cost.some((s) => available(s.kind) < s.count) ? 'materials' : null);
  return { ...best, error, reason: error ? (reasons[error] ?? error) : null };
}

export type WorkshopPreview = ReturnType<typeof placement> & {
  run?: BeltRun;
  pieces?: RunPiece[];
};
export type WorkshopSend = (command: Command | BeltRun, revision: number) => void;

/** UI state only. Read the current authority snapshot again on every action. */
export class Workshop {
  part: Part | null = null;
  direction: Direction = 'east';
  target: Tile | null = null;
  private drag: {
    start: Tile;
    revision: number;
    firstAxis?: 'x' | 'y';
  } | null = null;
  private manual = false;
  private selection: number | null = null;
  private owner: string | null = null;
  constructor(
    readonly read: () => WorkshopSnapshot,
    private readonly send: WorkshopSend,
  ) {}
  get machine() {
    const { works } = this.read();
    return works.owner === this.owner ? works.machines.find((m) => m.id === this.selection) : undefined;
  }
  choose(part: Part | null) {
    this.drag = null;
    this.part = part;
    this.selection = null;
    this.manual = false;
  }
  rotate(turns = 1) {
    this.direction = rotate(this.ghost?.plan.direction ?? this.direction, turns);
    this.manual = true;
  }
  hover(tile: Tile | null) {
    this.target = tile;
    if (tile && this.drag && !this.drag.firstAxis) {
      const { start } = this.drag;
      const dx = Math.abs(tile.tileX - start.tileX),
        dy = Math.abs(tile.tileY - start.tileY);
      if (dx || dy) this.drag.firstAxis = dx >= dy ? 'x' : 'y';
    }
    return this.ghost;
  }
  press(tile: Tile) {
    if (this.part !== 'belt_straight') return this.activate(tile);
    this.target = tile;
    this.drag = { start: tile, revision: this.read().works.revision };
    return true;
  }
  cancel() {
    this.drag = null;
    this.target = null;
  }
  release(tile: Tile) {
    if (!this.drag) return false;
    const { revision } = this.drag;
    const ghost = this.hover(tile);
    this.drag = null;
    if (!ghost || ghost.error || revision !== this.read().works.revision) return false;
    this.send(ghost.run ?? { op: 'place', plan: ghost.plan }, revision);
    return true;
  }
  private plan(snapshot: WorkshopSnapshot): WorkshopPreview | null {
    if (this.drag && this.target && key(this.drag.start) !== key(this.target)) {
      const { start, firstAxis, revision } = this.drag;
      const run: BeltRun = {
        op: 'belts',
        start,
        end: this.target,
        firstAxis: firstAxis ?? 'x',
      };
      const route = planRun(run, () => null);
      if (!route.ok) return null;
      const { pieces } = route;
      const previews = pieces.map(({ spaceId, tileX, tileY, shape, output }) =>
        preview(snapshot.works, snapshot.site, {
          spaceId,
          tileX,
          tileY,
          kind: shape === 'corner' ? 'belt_corner' : 'belt_straight',
          direction: output,
        }),
      );
      const count = previews.reduce((n, p) => n + p.cost[0]!.count, 0);
      const error =
        revision !== snapshot.works.revision
          ? 'stale'
          : snapshot.works.machines.length + pieces.length > workshopLimit
            ? 'limit'
            : (previews.find((p) => p.error)?.error ??
              (snapshot.available && snapshot.available('wood') < count ? 'materials' : null));
      return {
        ...previews.at(-1)!,
        run,
        pieces,
        tiles: pieces,
        cost: [{ kind: 'wood', count }],
        error,
        reason: error ? (reasons[error] ?? error) : null,
      };
    }
    return this.part && this.target
      ? placement(snapshot, { ...this.target, kind: this.part, direction: this.direction }, !this.manual)
      : null;
  }
  get ghost() {
    return this.plan(this.read());
  }
  select(tile: Tile) {
    this.choose(null);
    const { works } = this.read();
    const hit = key({
      ...tile,
      tileX: Math.floor(tile.tileX),
      tileY: Math.floor(tile.tileY),
    });
    this.owner = works.owner;
    this.selection = works.machines.find((m) => footprint(m).some((t) => key(t) === hit))?.id ?? null;
    return this.machine;
  }
  activate(tile: Tile) {
    if (!this.part) return !!this.select(tile);
    this.target = tile;
    const snapshot = this.read(),
      ghost = this.plan(snapshot);
    if (!ghost || ghost.error) return false;
    this.send({ op: 'place', plan: ghost.plan }, snapshot.works.revision);
    return true;
  }
  act(op: 'start' | 'stop' | 'crank' | 'remove' | 'deposit' | 'withdraw', stack?: Stack) {
    const { works, selected } = this.read();
    const m = this.machine;
    if (!m) return false;
    if (op === 'deposit' || op === 'withdraw') {
      const item = op === 'deposit' ? selected : stack;
      if (!item || item.count < 1) return false;
      this.send({ op, id: m.id, stack: { kind: item.kind, count: 1 } }, works.revision);
    } else this.send({ op, id: m.id }, works.revision);
    return true;
  }
}
