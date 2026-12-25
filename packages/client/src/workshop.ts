import type { IndustrySkillEffects, ItemStack } from '@orchard/sim';
import { planRun, workshopLimit, type BeltRun, type RunPiece } from '@orchard/sim/industrial-layout';
import {
  directions,
  feet,
  footprint,
  key,
  offset,
  preview,
  rotate,
  type Command,
  type Direction,
  type Machine,
  type MachineCatalogue,
  type SpecFacing,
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
  /** Total spendable quantity across unlocked slots, when available. */
  available?: (kind: string) => number;
  /** What the player carries, place by place, for a machine that takes anything. */
  bag?: () => readonly (ItemStack | null)[];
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
  too_far: 'The two ends stand too far apart.',
  too_close: 'Too close to the other wheel.',
  crooked: 'A trestle goes straight across.',
  no_open_water: 'A trestle needs open water from bank to bank.',
  under_bridge: 'Only belts, shafts and pipes fit under a belt bridge.',
  no_cliff: 'Point at the edge of a cliff, or at the ground right below it.',
  too_high: 'This cliff is too high for it.',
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
  too_fast: 'Slower. One turn after the other.',
  engineer_untrained: 'Learn Master Engineer first.',
  engineer_used_today: 'Not yet — your double speed is still cooling down.',
};

/** What the world says when it refuses, in words where there are any. */
export function refusal(message: string): string {
  return reasons[/ failed: (\w+)$/.exec(message)?.[1] ?? ''] ?? message;
}

/** Where goods and turning power go in and out. A belt with two feet gives its goods on at the second one. */
export function machinePorts(p: Plan, machines: MachineCatalogue): SpecFacing | undefined {
  const spec = machines.machines.get(p.kind), at = spec?.at[p.direction];
  if (!at || !p.end || spec?.engine.type !== 'belt') return at;
  const x = p.end[0] - p.tileX, y = p.end[1] - p.tileY;
  return { ...at, goodsOut: at.goodsOut.map((port) => ({ ...port, x: port.x + x, y: port.y + y })) };
}

/** Sides where goods, or else turning power, leave a machine. */
export function outputs(p: Plan, machines: MachineCatalogue): Direction[] {
  const at = machinePorts(p, machines);
  if (!at) return [];
  const { engine, throughShaft } = machines.machines.get(p.kind)!;
  if (engine.type === 'boiler') return [p.direction];
  const ports = at.goodsOut.length || throughShaft ? at.goodsOut : at.shaftOut;
  return [...new Set(ports.map(({ side }) => side))];
}

/** Whether one machine gives goods or turning power to the other. */
function connects(from: Plan, to: Plan, machines: MachineCatalogue) {
  const a = machinePorts(from, machines), b = machinePorts(to, machines);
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
  const sides = engine?.type === 'belt' ? machinePorts(p, machines)!.goodsIn.map(({ side }) => side) : [];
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

/** The machine as it stands on this tile, for a shaft that stands in two places. The ports of a belt say it themselves. */
const standingOn = (m: Machine, tile: Tile, machines: MachineCatalogue): Machine =>
  (machines.machines.get(m.kind)?.engine.type === 'belt' ? m : feet(m).find((foot) => key(foot) === key(tile)) ?? m);

/** How well a new machine fits those beside it: to be fed counts more than to feed. */
function joins(works: Works, p: Plan, tiles: readonly Tile[], machines: MachineCatalogue): number {
  const grid = machineGrid(works.machines, machines);
  const beside = new Set(tiles.flatMap((t) => directions.map((side) => {
    const tile = offset(t, side), standing = grid.get(key(tile));
    return standing?.end ? standingOn(standing, tile, machines) : standing;
  })));
  let matches = 0;
  for (const neighbour of beside) {
    if (!neighbour) continue;
    if (connects(neighbour, p, machines)) matches += 2;
    if (connects(p, neighbour, machines)) matches++;
  }
  return matches;
}

export function placement(snapshot: WorkshopSnapshot, plan: Plan, auto = true) {
  const { works, site, available } = snapshot;
  const first = preview(works, site, plan);
  let best = first,
    score = -1;
  if (auto) {
    for (const turns of [0, 1, -1, 2]) {
      const candidate = turns ? preview(works, site, plan, turns) : first;
      if (candidate.error) continue;
      const matches = joins(works, candidate.plan, candidate.tiles, site.machines);
      if (matches > score) {
        score = matches;
        best = candidate;
      }
    }
  }
  return withReason(best, available);
}
function withReason(found: ReturnType<typeof preview>, available: WorkshopSnapshot['available']) {
  const error =
    found.error ?? (available && found.cost.some((s) => available(s.kind) < s.count) ? 'materials' : null);
  return { ...found, error, reason: error ? (reasons[error] ?? error) : null };
}

const wet = (site: Site, tile: Tile) => ['water', 'shallows'].includes(site.terrain(tile));
/**
 * Something that stands in two places, from the foot already chosen to wherever the pointer is. A trestle goes
 * straight over the water in that direction and ends on the first bank, so any tile of the water or behind it will do.
 */
export function spanning(snapshot: WorkshopSnapshot, kind: string, first: Tile, to: Tile) {
  const { works, site, available } = snapshot, spec = site.machines.machines.get(kind);
  const dx = to.tileX - first.tileX, dy = to.tileY - first.tileY;
  let direction = spec?.facings[0] ?? 'east', end = to;
  if (spec?.span?.kind === 'trestle') {
    direction = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'west' : 'east') : dy < 0 ? 'north' : 'south';
    end = offset(first, direction);
    for (let water = 0; water <= spec.span.reach && wet(site, end); water++) {
      // Shallows are ground too, for whoever points at them.
      if (water > 0 && key(end) === key(to) && site.terrain(end) === 'shallows') break;
      end = offset(end, direction);
    }
    // Nothing to cross: one tile further, so that the preview says so.
    if (key(end) === key(offset(first, direction))) end = offset(end, direction);
  }
  return withReason(preview(works, site, { ...first, kind, direction, end: [end.tileX, end.tileY] }), available);
}
/** The first foot alone, turned to the water where it needs some. */
function firstFoot(snapshot: WorkshopSnapshot, kind: string, tile: Tile) {
  const { works, site, available } = snapshot, spec = site.machines.machines.get(kind), facings = spec?.facings ?? directions;
  const direction = (spec?.span?.kind === 'trestle' ? facings.find((side) => wet(site, offset(tile, side))) : undefined) ?? facings[0] ?? 'east';
  return withReason(preview(works, site, { ...tile, kind, direction }, 0, true), available);
}

/** The ways a machine on a cliff can stand here: with its head on this tile, or with its foot on it. */
function cliffPlans({ site }: WorkshopSnapshot, kind: string, tile: Tile): Plan[] {
  const up = site.machines.machines.get(kind)?.span?.up === true, falls = (edge: Tile, side: Direction) => (site.fall?.(edge, side) ?? 0) > 0;
  const plan = (edge: Tile, side: Direction): Plan => {
    const foot = offset(edge, side), [first, end] = up ? [foot, edge] : [edge, foot];
    return { ...first, kind, direction: up ? rotate(side, 2) : side, end: [end.tileX, end.tileY] };
  };
  // Seen from the front, so the side towards us comes first.
  const sides = ['south', 'east', 'west', 'north'] as const;
  return [...sides.filter((side) => falls(tile, side)).map((side) => plan(tile, side)),
    ...sides.map((side) => ({ side, edge: offset(tile, rotate(side, 2)) })).filter(({ side, edge }) => falls(edge, side)).map(({ side, edge }) => plan(edge, side))];
}
/**
 * A machine on a cliff goes from the edge straight to the ground below, so one tile of the two is enough. Where the
 * ground falls to several sides it takes `wanted`, or else the side on which it fits those beside it.
 */
export function onCliff(snapshot: WorkshopSnapshot, kind: string, tile: Tile, wanted?: Direction) {
  const { works, site, available } = snapshot, plans = cliffPlans(snapshot, kind, tile), up = site.machines.machines.get(kind)?.span?.up;
  const found = plans.filter(({ direction }) => direction === wanted), ways = (found.length > 0 ? found : plans).map((plan) => preview(works, site, plan));
  const fits = ways.filter(({ error }) => !error).map((way) => ({ way, score: joins(works, way.plan, way.tiles, site.machines) }));
  const best = fits.reduce<(typeof fits)[number] | undefined>((a, b) => (a && a.score >= b.score ? a : b), undefined)?.way ?? ways[0];
  const direction = up ? 'north' : 'south', end = offset(tile, direction);
  return withReason(best ?? { ...preview(works, site, { ...tile, kind, direction, end: [end.tileX, end.tileY] }), tiles: [tile] }, available);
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
  /** Where the first foot will stand, of a part that stands in two places. */
  private first: Tile | null = null;
  private manual = false;
  private selection: number | null = null;
  private owner: string | null = null;
  /** Where the last part went. A finger stays "on" that tile, and the mouse too, and the part is no fault there. */
  private built: string | null = null;
  constructor(
    readonly read: () => WorkshopSnapshot,
    private readonly send: WorkshopSend,
  ) {}
  get machine() {
    const { works } = this.read();
    return works.owner === this.owner ? works.machines.find((m) => m.id === this.selection) : undefined;
  }
  /** What the part has between its two feet, if it stands in two places. All but bridges and those on a cliff take two clicks. */
  get span() {
    return this.part === null ? undefined : this.read().site.machines.machines.get(this.part)?.span;
  }
  private get twoClicks() {
    const { span } = this;
    return span !== undefined && span.kind !== 'cliff' && span.kind !== 'bridge';
  }
  /** Whether the first foot is chosen and the second one is not. */
  get halfway() {
    return this.first !== null;
  }
  get dragging() {
    return this.drag !== null;
  }
  choose(part: string | null) {
    this.drag = null;
    this.first = null;
    this.part = part;
    this.selection = null;
    this.manual = false;
  }
  rotate(turns = 1) {
    // Its two ends say how it lies.
    if (this.twoClicks) return;
    if (this.part !== null && this.span?.kind === 'cliff') {
      const ways = this.target ? cliffPlans(this.read(), this.part, this.target).map(({ direction }) => direction) : [];
      const at = ways.indexOf(this.ghost?.plan.direction ?? this.direction);
      this.direction = ways[(at + turns + ways.length) % ways.length] ?? this.direction;
      this.manual = true;
      return;
    }
    this.direction = rotate(this.plan(this.read())?.plan.direction ?? this.direction, turns);
    this.manual = true;
  }
  /** Forgets the first foot. False when there is none. */
  takeBack() {
    if (!this.first) return false;
    this.drag = null;
    this.first = null;
    return true;
  }
  /** The menu closes. A first foot stays: by touch one can only walk to the other end with the menu out of the way. */
  putAway() {
    if (!this.first) return this.choose(null);
    this.drag = null;
    this.target = null;
  }
  hover(tile: Tile | null) {
    this.target = tile;
    if (!tile || key(tile) !== this.built) this.built = null;
    if (tile && this.first && this.first.spaceId !== tile.spaceId) this.takeBack();
    if (tile && this.drag && !this.drag.firstAxis) {
      const { start } = this.drag;
      const dx = Math.abs(tile.tileX - start.tileX),
        dy = Math.abs(tile.tileY - start.tileY);
      if (dx || dy) this.drag.firstAxis = dx >= dy ? 'x' : 'y';
    }
    return this.ghost;
  }
  press(tile: Tile) {
    this.built = null;
    if (this.twoClicks && !this.first) {
      this.hover(tile);
      const { ghost } = this;
      // What is missing from the bag is said at once, but the length can be measured without it.
      if (!ghost || (ghost.error && ghost.error !== 'materials')) return false;
      const { spaceId, tileX, tileY } = ghost.plan;
      this.first = { spaceId, tileX, tileY };
      this.drag = { start: this.first, revision: this.read().works.revision };
      return true;
    }
    if (this.part === null || this.part !== this.read().site.machines.belts.straight) return this.activate(tile);
    this.target = tile;
    this.drag = { start: tile, revision: this.read().works.revision };
    return true;
  }
  cancel() {
    if (this.drag) this.first = null;
    this.drag = null;
    this.target = null;
  }
  release(tile: Tile) {
    if (!this.drag) return false;
    if (this.first) {
      // One way is to pull it from end to end, the other to choose the two ends one after the other.
      this.drag = null;
      return key(tile) !== key(this.first) && this.activate(tile);
    }
    const { revision } = this.drag;
    const ghost = this.hover(tile);
    this.drag = null;
    if (!ghost || ghost.error || revision !== this.read().works.revision) return false;
    this.built = key(tile);
    this.send(ghost.run ?? { op: 'place', plan: ghost.plan }, revision);
    return true;
  }
  private plan(snapshot: WorkshopSnapshot): WorkshopPreview | null {
    if (this.part && this.span?.kind === 'cliff')
      return this.target ? onCliff(snapshot, this.part, this.target, this.manual ? this.direction : undefined) : null;
    if (this.part && this.span && this.twoClicks) {
      const { first, target } = this;
      if (first && target && key(first) !== key(target)) return spanning(snapshot, this.part, first, target);
      return first || target ? firstFoot(snapshot, this.part, (first ?? target)!) : null;
    }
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
    const plan = this.plan(this.read());
    return plan?.error === 'occupied' && this.built !== null && this.target && key(this.target) === this.built ? null : plan;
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
    if (!ghost || ghost.error || (this.span && !ghost.plan.end)) return false;
    this.first = null;
    this.built = key(tile);
    this.send({ op: 'place', plan: ghost.plan }, snapshot.works.revision);
    return true;
  }
}
