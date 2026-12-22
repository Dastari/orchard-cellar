import type { IndustrySkillEffects } from '@orchard/sim';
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
  type MachineCatalogue,
  type Plan,
  type Site,
  type Stack,
  type Tile,
  type WorkshopOp,
  type Works,
} from '@orchard/sim/automation';

export interface WorkshopSnapshot {
  works: Works;
  site: Site;
  selected: Stack | null;
  /** Total spendable quantity across unlocked slots, when available. */
  available?: (kind: string) => number;
  /** Industry skills of the player. */
  skills?: IndustrySkillEffects;
  /** What the player may do here. Left out for the owner, who may do everything. */
  may?: (op: WorkshopOp) => boolean;
  mayLoad?: (machine: number, kind: string, store?: 'input' | 'fuel') => boolean;
}

export const reasons: Record<string, string> = {
  limit: 'Workshop limit reached.',
  stale: 'Workshop changed. Start a new run.',
  invalid: 'Invalid installation.',
  unloaded: 'Area has not loaded.',
  outside: 'Keep the entire footprint inside your plot or cellar.',
  blocked: 'Requires clear floor.',
  dry: 'Place the back of the wheel in water.',
  access: 'Move closer.',
  locked: 'Build a hand mill, deposit wood and crank four times to unlock automation.',
  occupied: 'Another machine occupies this tile.',
  materials: 'Missing construction materials.',
  rights: 'Only the people who work here may do that.',
  visitor_goods: 'You cannot put that in here.',
  rejected: 'It has no room for that.',
  somebody_there: 'Somebody stands there.',
  closes_way_out: 'That would close somebody in.',
  engineer_untrained: 'Learn Master Engineer first.',
  engineer_used_today: 'You have used your double speed for today. It is back tomorrow.',
};

/** What the world says when it refuses, in words where there are any. */
export function refusal(message: string): string {
  return reasons[/ failed: (\w+)$/.exec(message)?.[1] ?? ''] ?? message;
}

const facing = (p: Plan, machines: MachineCatalogue) => machines.machines.get(p.kind)?.at[p.direction];

/** Sides where goods, or else turning power, leave a machine. */
export function outputs(p: Plan, machines: MachineCatalogue): Direction[] {
  const at = facing(p, machines);
  if (!at) return [];
  const { engine, throughShaft } = machines.machines.get(p.kind)!;
  if (engine.type === 'boiler') return [p.direction];
  const ports = at.goodsOut.length || throughShaft ? at.goodsOut : at.shaftOut;
  return [...new Set(ports.map(({ side }) => side))];
}

/** Whether one machine gives goods or turning power to the other. */
function connects(from: Plan, to: Plan, machines: MachineCatalogue) {
  const a = facing(from, machines), b = facing(to, machines);
  if (!a || !b) return false;
  if (machines.machines.get(from.kind)!.engine.type === 'boiler')
    return machines.machines.get(to.kind)!.engine.type === 'steam_engine' && to.direction === from.direction
      && key(offset(from, from.direction)) === key(to);
  const meets = (outs: typeof a.goodsOut, ins: typeof b.goodsIn) => outs.some((out) => {
    const tile = offset({ ...from, tileX: from.tileX + out.x, tileY: from.tileY + out.y }, out.side);
    return ins.some((into) => into.side === rotate(out.side, 2) && to.tileX + into.x === tile.tileX && to.tileY + into.y === tile.tileY);
  });
  return meets(a.goodsOut, b.goodsIn) || meets(a.shaftOut, b.shaftIn);
}

/** The side a belt is fed from, and the back of anything else. */
export function incomingSide(p: Plan, grid: ReadonlyMap<string, Machine>, machines: MachineCatalogue) {
  const engine = machines.machines.get(p.kind)?.engine;
  const sides = engine?.type === 'belt' ? facing(p, machines)!.goodsIn.map(({ side }) => side) : [];
  if (sides.length < 2) return rotate(p.direction, 2);
  if (engine?.type === 'belt' && engine.takeTurns) {
    // After a delivery the cursor points one past the winning travel direction.
    const machine = grid.get(key(p));
    if (machine?.input.length) return rotate(directions[0], machine.cursor + 1);
  }
  return sides.find((side) => {
    const source = grid.get(key(offset(p, side)));
    return source && connects(source, p, machines);
  }) ?? sides[0]!;
}

/** The machine on every tile, not only on the first one of each. */
export function machineGrid(list: readonly Machine[], machines: MachineCatalogue): ReadonlyMap<string, Machine> {
  return new Map(list.flatMap((m) => footprint(m, machines).map((t) => [key(t), m] as const)));
}

export function placement(snapshot: WorkshopSnapshot, plan: Plan, auto = true) {
  const { works, site, available } = snapshot;
  const first = preview(works, site, plan);
  let best = first,
    score = -1;
  if (auto) {
    const grid = machineGrid(works.machines, site.machines);
    for (const turns of [0, 1, -1, 2]) {
      const candidate = turns ? preview(works, site, plan, turns) : first;
      if (candidate.error) continue;
      const p = candidate.plan;
      let matches = 0;
      const beside = new Set(candidate.tiles.flatMap((t) => directions.map((side) => grid.get(key(offset(t, side))))));
      for (const neighbour of beside) {
        if (!neighbour) continue;
        if (connects(neighbour, p, site.machines)) matches += 2;
        if (connects(p, neighbour, site.machines)) matches++;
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
  part: string | null = null;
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
  choose(part: string | null) {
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
    if (this.part === null || this.part !== this.read().site.machines.belts.straight) return this.activate(tile);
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
      const { straight, corner } = snapshot.site.machines.belts;
      const previews = pieces.map(({ spaceId, tileX, tileY, shape, output }) =>
        preview(snapshot.works, snapshot.site, {
          spaceId,
          tileX,
          tileY,
          kind: (shape === 'corner' ? corner : straight) ?? '',
          direction: output,
        }),
      );
      const cost: Stack[] = [];
      for (const { kind, count } of previews.flatMap((p) => p.cost)) {
        const same = cost.find((s) => s.kind === kind);
        if (same) same.count += count;
        else cost.push({ kind, count });
      }
      const error =
        revision !== snapshot.works.revision
          ? 'stale'
          : snapshot.works.machines.length + pieces.length > workshopLimit
            ? 'limit'
            : (previews.find((p) => p.error)?.error ??
              (cost.some((s) => (snapshot.available?.(s.kind) ?? Infinity) < s.count) ? 'materials' : null));
      return {
        ...previews.at(-1)!,
        run,
        pieces,
        tiles: pieces,
        cost,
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
    const { works, site } = this.read();
    const hit = key({
      ...tile,
      tileX: Math.floor(tile.tileX),
      tileY: Math.floor(tile.tileY),
    });
    this.owner = works.owner;
    this.selection = works.machines.find((m) => footprint(m, site.machines).some((t) => key(t) === hit))?.id ?? null;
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
  act(op: 'start' | 'stop' | 'crank' | 'boost' | 'remove' | 'deposit' | 'withdraw', stack?: Stack) {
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
