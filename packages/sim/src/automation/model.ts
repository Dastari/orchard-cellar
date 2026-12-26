import type { MachineCatalogue, MachineSpec } from './catalogue.js';
import { machineBounds } from './obstacles.js';
import type { MachineSpan } from '../content/machine-definition.js';
import type { WorkshopRanks } from '../industry-skills.js';
import { AUTHORITY_TICK_MS } from '../net-timing.js';
import { beltTiles, isLong, layDown, lineRoom, takeOff } from './long-belt.js';
import type { MachineState, Medium } from './view.js';

export const directions = ['north', 'east', 'south', 'west'] as const;
export type Direction = (typeof directions)[number];
export interface Tile {
  spaceId: number;
  tileX: number;
  tileY: number;
}
export interface StockPort extends Tile {
  direction: Direction;
}
/**
 * Goods in a machine. `medium` and `filled` are there so that stored workshops need no other form once pipes, tanks
 * and barrels come: a liquid counts in units of its own, and a filled barrel is one piece that says what is in it.
 */
export interface Stack {
  kind: string;
  count: number;
  /** Left out for items. */
  medium?: Exclude<Medium, 'item'>;
  /** What is in a barrel, and how much. Barrels that hold something else are not one stack. */
  filled?: { kind: string; count: number };
}
export interface Plan extends StockPort {
  /** Slug of the machine row. */
  kind: string;
  /** Tile of the second foot, for a machine that stands in two places. */
  end?: readonly [tileX: number, tileY: number];
  /** Levels between its two feet, for a machine on a cliff. Measured where it is placed, never taken from a command. */
  drop?: number;
}
/** Work and burn times are kept in thousandths of an authority tick, so that shared turning power adds up. */
export const WORK_PER_TICK = 1000;
/** The workshop moves every second authority tick, ten times a second. */
export const STEP_TICKS = 2;
/** The last minute is kept in ten parts of six seconds. */
export const MADE_PART_TICKS = 120;
export const MADE_PARTS = 10;

export interface Machine extends Plan {
  id: number;
  enabled: boolean;
  input: Stack[];
  output: Stack[];
  /** Pieces waiting to burn. */
  fuel: Stack[];
  /** The piece that burns; in a storm jar, the charge it holds. */
  burning: { kind: string; left: number } | null;
  /** The process somebody chose; null when it goes by what is in it. */
  recipe: string | null;
  /** Work done on the unit under way (for a belt: how far its load has come). */
  progress: number;
  /** Belt with two feet: how far each piece in `input` has come (see `long-belt.ts`). Left out for every other machine. */
  places?: number[];
  /** The process that work belongs to. */
  making: string | null;
  /** Whose turn it is at a splitter or merger. */
  cursor: number;
  /** Turning power it gets, or gives. */
  power: number;
  /** As of the last step. `missingFor` tells what `needs_input` waits for. */
  state: MachineState;
  /** Pieces made or carried: `counts` ends with the six seconds numbered `part`. */
  made: { part: number; counts: number[] } | null;
  /** Number of the character of the account who built it, left out for the first one. That character's skills count for
   * it, and what it makes counts for that character. */
  by?: number;
  /** Boiler: steam put by for when the fire is out (Full Steam), in thousandths of an authority tick. */
  steam?: number;
  /** Sorter: the kinds, or `tag:` and a tag, that go straight on. */
  pick?: string[];
  /** Pipe: the liquid of its line. */
  liquid?: string;
  /** Double speed up to and including this authority tick (Master Engineer). */
  boostUntil?: number;
}
/** Units of a process that were finished, by the character they count for. */
export interface Made {
  readonly by: number;
  readonly process: string;
  readonly units: number;
}
const UNSKILLED: WorkshopRanks = Object.freeze({});
/** The skills that count for a machine. */
export function ranksFor(w: Pick<Works, 'skills'>, m: Pick<Machine, 'by'>): WorkshopRanks {
  return w.skills?.[m.by ?? 0] ?? UNSKILLED;
}
export interface Works {
  owner: string;
  /** Goes up with every change by hand, never by the clock, so that a window's command is not refused because time passed. */
  revision: number;
  /** Authority tick up to which the workshop has been worked out. */
  tick: number;
  machines: Machine[];
  /** Skills of the characters who built here, by their number, as of `tick`. They are kept in the workshop so that
   * time made up later, and the windows, go by the same numbers. Left out when nobody has any. */
  skills?: Readonly<Record<number, WorkshopRanks>>;
}
export function createWorks(owner: string, tick = 0): Works {
  return { owner, revision: 0, tick, machines: [] };
}
/** What a tile is for a machine. `shallows` are water that people wade through and build on: floor and water in one. */
export type Ground = 'floor' | 'water' | 'shallows' | 'blocked';
/** Authority supplies current claims, excavated floor, external blockers and reach.
 * Exclude this installation's own footprints from terrain collision. */
export interface Site {
  loaded(spaceId: number): boolean;
  claim(tile: Tile): { type: 'plot' | 'mine'; owner: string; id: string } | null;
  terrain(tile: Tile): Ground;
  /** How many levels the ground falls from this tile to the next one on that side. Left out where all land is flat. */
  fall?(tile: Tile, side: Direction): number;
  reachable(tile: Tile): boolean;
  actor: string;
  /** Number of the character who acts. */
  character?: number;
  /** Whether that character still has the double speed of today (Master Engineer). */
  boostReady?: boolean;
  automated: boolean;
  /** The machines of the active content. */
  machines: MachineCatalogue;
}
export function rotate(d: Direction, turns = 1) {
  return directions[(((directions.indexOf(d) + turns) % 4) + 4) % 4]!;
}
export function offset(t: Tile, d: Direction): Tile {
  return {
    spaceId: t.spaceId,
    tileX: t.tileX + Number(d === 'east') - Number(d === 'west'),
    tileY: t.tileY + Number(d === 'south') - Number(d === 'north'),
  };
}
export function key(t: Tile) {
  return t.spaceId + '/' + t.tileX + '/' + t.tileY;
}
type Placed = Pick<Plan, 'tileX' | 'tileY' | 'direction' | 'end'>;
/** Where a machine stands, each place as if it were a machine of its own. The second foot is the first one turned round. */
export function feet<T extends Placed>(p: T): readonly T[] {
  if (!p.end) return [p];
  return [p, { ...p, tileX: p.end[0], tileY: p.end[1], direction: rotate(p.direction, 2) }];
}
/** The water below a trestle, from bank to bank. Nothing lies between the feet of any other machine. */
function crossed(p: Plan, spec: MachineSpec | undefined): Tile[] {
  if (spec?.span?.kind !== 'trestle' || !p.end) return [];
  const tiles: Tile[] = [], far = spec.span.reach + 1;
  for (let t = offset(p, p.direction); (t.tileX !== p.end[0] || t.tileY !== p.end[1]) && tiles.length < far; t = offset(t, p.direction)) tiles.push(t);
  return tiles;
}
/** Every tile the machine takes from others. One whose row is gone keeps the tiles its feet were placed on. */
export function footprint(p: Plan, catalogue: MachineCatalogue): Tile[] {
  const { spaceId } = p, spec = catalogue.machines.get(p.kind);
  return [
    ...feet(p).flatMap(({ tileX, tileY, direction }) => (spec?.at[direction]?.cells ?? [{ x: 0, y: 0 }])
      .map(({ x, y }) => ({ spaceId, tileX: tileX + x, tileY: tileY + y }))),
    ...crossed(p, spec),
  ];
}
/** Tiles from one foot to the other, for a trestle the water between them, and on a cliff its levels. */
function spanLength({ tileX, tileY, end, drop }: Plan, kind: MachineSpan['kind']) {
  if (!end) return 0;
  if (kind === 'cliff') return drop ?? 0;
  const away = Math.hypot(end[0] - tileX, end[1] - tileY);
  return kind === 'rope' ? away : away - 1;
}
function spanError(p: Plan, { span }: MachineSpec) {
  if (!span) return p.end ? 'invalid' : null;
  if (!p.end?.every(Number.isSafeInteger)) return 'invalid';
  const dx = p.end[0] - p.tileX, dy = p.end[1] - p.tileY, ahead = offset(p, p.direction);
  if (span.kind === 'cliff') {
    // The rock takes no tiles: the edge and the ground below it lie side by side.
    if (p.end[0] !== ahead.tileX || p.end[1] !== ahead.tileY) return 'crooked';
    if (!Number.isSafeInteger(p.drop) || p.drop! < 1) return 'no_cliff';
    return p.drop! > span.reach ? 'too_high' : null;
  }
  // Two wheels side by side would lie over each other.
  if (span.kind === 'rope' && Math.max(Math.abs(dx), Math.abs(dy)) < 2) return 'too_close';
  if (span.kind === 'bridge') return dx === (ahead.tileX - p.tileX) * 2 && dy === (ahead.tileY - p.tileY) * 2 ? null : 'crooked';
  if (span.kind === 'trestle') {
    if (Math.sign(dx) !== ahead.tileX - p.tileX || Math.sign(dy) !== ahead.tileY - p.tileY) return 'crooked';
    if (Math.abs(dx) + Math.abs(dy) < 2) return 'too_close';
  }
  return spanLength(p, span.kind) > span.reach ? 'too_far' : null;
}
/** The height of the cliff between the feet, seen from the one that stands on its edge. */
function dropOf(p: Plan, spec: MachineSpec | undefined, site: Site) {
  if (spec?.span?.kind !== 'cliff' || !p.end) return undefined;
  const [first, second] = feet(p), edge = spec.span.up ? second! : first!;
  return Math.max(0, site.fall?.({ spaceId: edge.spaceId, tileX: edge.tileX, tileY: edge.tileY }, edge.direction) ?? 0);
}
/** The tile a bridge leaves free for something that lies on the ground. */
const underBridge = (p: Plan, catalogue: MachineCatalogue): Tile | null =>
  (p.end && catalogue.machines.get(p.kind)?.span?.kind === 'bridge' ? { spaceId: p.spaceId, tileX: (p.tileX + p.end[0]) / 2, tileY: (p.tileY + p.end[1]) / 2 } : null);
/** What one steps over lies low enough for a bridge: belts, shafts, pipes, splitters and mergers. */
const liesLow = (p: Plan, catalogue: MachineCatalogue) => {
  const spec = catalogue.machines.get(p.kind);
  return spec !== undefined && ['belt', 'shaft', 'pipe'].includes(spec.engine.type) && !spec.span && machineBounds(p, catalogue) === null;
};
/** A bridge goes over what lies low, and never over another bridge. */
function bridgeError(w: Works, p: Plan, tiles: readonly Tile[], site: Site) {
  const { machines } = site, under = underBridge(p, machines);
  if (under) {
    const low = key(under);
    if (site.terrain(under) === 'blocked') return 'under_bridge';
    if (w.machines.some((m) => {
      const other = underBridge(m, machines);
      return other && key(other) === low || !liesLow(m, machines) && footprint(m, machines).some((tile) => key(tile) === low);
    })) return 'under_bridge';
  }
  if (liesLow(p, machines)) return null;
  const taken = new Set(tiles.map(key));
  return w.machines.some((m) => { const free = underBridge(m, machines); return free !== null && taken.has(key(free)); }) ? 'under_bridge' : null;
}
/** What only matters while it is built: open water below a trestle, and no two rope wheels over each other. */
function crossingError(w: Works, p: Plan, site: Site) {
  const spec = site.machines.machines.get(p.kind), claim = site.claim(p);
  for (const tile of crossed(p, spec)) {
    const c = site.claim(tile);
    if (!claim || c?.owner !== claim.owner || c.type !== claim.type || c.id !== claim.id) return 'outside';
    if (!['water', 'shallows'].includes(site.terrain(tile))) return 'no_open_water';
  }
  if (spec?.span?.kind !== 'rope') return null;
  const wheels = w.machines.filter((m) => m.spaceId === p.spaceId && site.machines.machines.get(m.kind)?.span?.kind === 'rope').flatMap(feet);
  return feet(p).some((a) => wheels.some((b) => Math.max(Math.abs(a.tileX - b.tileX), Math.abs(a.tileY - b.tileY)) < 2)) ? 'too_close' : null;
}
/** Whether somebody can get at it. One foot is enough: the other may be across a river. */
export const withinReach = (site: Pick<Site, 'reachable'>, p: Plan) => feet(p).some((foot) => site.reachable(foot));
/** `foot`: only the first foot of something that stands in two places, as long as the second one is not chosen yet. */
export function siteError(owner: string, p: Plan, site: Site, foot = false) {
  const spec = site.machines.machines.get(p.kind);
  if (
    !spec ||
    !spec.facings.includes(p.direction) ||
    ![p.spaceId, p.tileX, p.tileY].every(Number.isSafeInteger) ||
    p.spaceId < 0 ||
    p.spaceId > 65535
  )
    return 'invalid';
  if (!site.loaded(p.spaceId)) return 'unloaded';
  const wrong = foot ? null : spanError(p, spec);
  if (wrong) return wrong;
  const root = site.claim(p);
  for (const foot of feet(p)) for (const { x, y, water } of spec.at[foot.direction].cells) {
    const t = { spaceId: p.spaceId, tileX: foot.tileX + x, tileY: foot.tileY + y };
    const c = site.claim(t);
    if (
      !root ||
      !c ||
      c.owner !== owner ||
      c.type !== root.type ||
      !['plot', 'mine'].includes(c.type) ||
      c.id !== root.id
    )
      return 'outside';
    if (!['shallows', water ? 'water' : 'floor'].includes(site.terrain(t))) return water ? 'dry' : 'blocked';
  }
  return null;
}
/** The direction nearest to the wanted one that the machine can face. */
export function facingFor(spec: MachineSpec | undefined, direction: Direction, turns = 0): Direction {
  if (!spec || !directions.includes(direction)) return direction;
  const step = turns < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    const d = rotate(direction, turns + i * step);
    if (spec.facings.includes(d)) return d;
  }
  return direction;
}
/** Where a bridge comes down: its direction says it. */
const bridgeEnd = (p: Plan) => { const { tileX, tileY } = offset(offset(p, p.direction), p.direction); return [tileX, tileY] as const; };
/** With `foot`, `p` is the first foot of something that stands in two places. It may be out of reach if the second one is not. */
export function preview(w: Works, site: Site, p: Plan, turns = 0, foot = false) {
  const spec = site.machines.machines.get(p.kind);
  const placed: Plan = {
    kind: p.kind,
    spaceId: p.spaceId,
    tileX: Math.floor(p.tileX),
    tileY: Math.floor(p.tileY),
    direction: turns ? facingFor(spec, p.direction, turns) : p.direction,
    ...(p.end ? { end: [Math.floor(p.end[0]), Math.floor(p.end[1])] as const } : {}),
  };
  if (spec?.span?.kind === 'bridge') placed.end = bridgeEnd(placed);
  const drop = dropOf(placed, spec, site), plan = drop === undefined ? placed : { ...placed, drop };
  const tiles = footprint(plan, site.machines);
  const occupied = new Set(w.machines.flatMap((m) => footprint(m, site.machines).map(key)));
  const { definition } = spec ?? {};
  // A retired machine, or one without a source for its materials, is only ever placed by somebody who holds one.
  const closed = definition !== undefined && definition.item === undefined && (definition.retired === true || definition.hidden === true);
  const error =
    siteError(w.owner, plan, site, foot) ??
    (closed
      ? 'invalid'
      : site.actor !== w.owner || !foot && !withinReach(site, plan)
      ? 'access'
      : !byHand(spec) && !site.automated
        ? 'locked'
        : tiles.some((t) => occupied.has(key(t)))
          ? 'occupied'
          : crossingError(w, plan, site) ?? bridgeError(w, plan, tiles, site));
  return { plan, tiles, error, cost: priceOf(plan, site.machines), outlet: offset(plan, plan.direction) };
}
export function cost(kind: string, catalogue: MachineCatalogue): Stack[] {
  return (catalogue.machines.get(kind)?.cost ?? []).map((s) => ({ ...s }));
}
/** What this machine costs, with what is paid for its length. */
export function priceOf(p: Plan, catalogue: MachineCatalogue): Stack[] {
  const price = cost(p.kind, catalogue), span = catalogue.machines.get(p.kind)?.span;
  if (!span) return price;
  const parts = Math.ceil(spanLength(p, span.kind) / span.tiles);
  if (parts > 0) for (const { kind, count } of span.cost) add(price, kind, count * parts);
  return price;
}
/** Worked by hand, stroke by stroke. */
export function byHand(spec: MachineSpec | undefined) {
  return spec?.engine.type === 'process' && spec.engine.strokeTicks !== undefined;
}
/** How long one stroke takes, in milliseconds: as long as the work it does. */
export const strokeTime = (spec: MachineSpec | undefined) =>
  spec?.engine.type === 'process' || spec?.engine.type === 'hand_crank' ? (spec.engine.strokeTicks ?? 0) * AUTHORITY_TICK_MS : 0;
/** Strokes the world takes at once from somebody whose hands were free: they may have waited on the way here. */
export const STROKES_AT_ONCE = 5;
/**
 * When the hands are free again after a stroke now, or null while they still turn the last one. `free` is the last
 * answer, and `early` how much sooner a stroke may come. The game's own window turns one stroke after the other.
 */
export const nextStroke = (free: number, now: number, takes: number, early = 0): number | null =>
  (free > now + early ? null : Math.max(free, now) + takes);
/** Whether a worker can tend it: it makes something, or it is a boiler. */
export function staffable(spec: MachineSpec | undefined): spec is MachineSpec {
  return spec?.engine.type === 'process' || spec?.engine.type === 'boiler';
}
export function total(items: readonly Stack[]) {
  return items.reduce((n, s) => n + s.count, 0);
}
export function countOf(items: readonly Stack[], kind: string) {
  return items.reduce((n, s) => (s.kind === kind ? n + s.count : n), 0);
}
function sameGoods(a: Stack, b: Stack) {
  return a.kind === b.kind && a.medium === b.medium && a.filled?.kind === b.filled?.kind && a.filled?.count === b.filled?.count;
}
export function add(items: Stack[], goods: string | Stack, count = 1) {
  const stack = typeof goods === 'string' ? { kind: goods, count } : { ...goods, count };
  const existing = items.find((s) => sameGoods(s, stack));
  if (existing) existing.count += count;
  else items.push(stack);
}
export function take(items: Stack[], s: Stack, count = 1) {
  s.count -= count;
  if (!s.count) items.splice(items.indexOf(s), 1);
}
type Store = 'input' | 'output' | 'fuel';
/** Puts goods into a machine that has room for them. */
export function putIn(m: Machine, store: Store, goods: Stack, count = 1) {
  if (store === 'input' && isLong(m)) for (let i = 0; i < count; i++) layDown(m, goods);
  else add(m[store], goods, count);
}
/** Takes goods out of a machine, from a long belt the foremost first. False when it does not hold as many. */
export function takeOut(m: Machine, store: Store, held: (s: Stack) => boolean, count: number): boolean {
  if (store === 'input' && isLong(m)) {
    const pieces = m.input.filter(held).slice(0, count);
    if (pieces.length < count) return false;
    for (const piece of pieces) takeOff(m, piece);
    return true;
  }
  const stack = m[store].find(held);
  if (!stack || stack.count < count) return false;
  take(m[store], stack, count);
  return true;
}

/** Which store a machine would put these goods in, and how many of them it has room for now. */
export function roomFor(m: Machine, kind: string, catalogue: MachineCatalogue, only?: 'input' | 'fuel'): { store: 'input' | 'fuel'; count: number } | null {
  const spec = catalogue.machines.get(m.kind);
  if (!spec) return null;
  if (only !== 'fuel') {
    const count = inputRoom(m, spec, kind, catalogue);
    if (count !== null && (count > 0 || only === 'input' || !spec.burns.includes(kind))) return { store: 'input', count };
  }
  if (only !== 'input' && spec.burns.includes(kind)) return { store: 'fuel', count: Math.max(0, spec.room.fuel - total(m.fuel)) };
  return null;
}
/** Null when the machine has no use for the kind at all. */
function inputRoom(m: Machine, spec: MachineSpec, kind: string, catalogue: MachineCatalogue): number | null {
  if (catalogue.liquid(kind)) {
    // A tank holds one liquid at a time.
    if (spec.engine.type === 'store') return spec.tank.input === 0 ? null : m.input.some((s) => s.kind !== kind) ? 0 : Math.max(0, spec.tank.input - total(m.input));
    return spec.tank.input > 0 && (spec.boils === kind || spec.processes.some(({ inputs }) => inputs.some((s) => s.kind === kind))) ? Math.max(0, spec.tank.input - countOf(m.input, kind)) : null;
  }
  if (spec.engine.type === 'store' || spec.engine.type === 'belt') {
    if (spec.room.input === 0) return null;
    if (spec.engine.type === 'belt' && isLong(m)) return catalogue.carries(kind) ? lineRoom(m.places, beltTiles(m), spec.engine.travelTicks * WORK_PER_TICK) : null;
    return catalogue.carries(kind) ? Math.max(0, spec.room.input - total(m.input)) : null;
  }
  const uses = (inputs: readonly Stack[]) => inputs.some((s) => s.kind === kind);
  const chosen = m.recipe === null ? undefined : spec.processes.find(({ id }) => id === m.recipe);
  if (chosen) return uses(chosen.inputs) ? Math.max(0, spec.room.input - countOf(m.input, kind)) : null;
  const possible = spec.processes.filter(({ inputs }) => uses(inputs));
  if (!possible.length) return null;
  // What is in the machine must always be good for one process. Two halves of different ones would never run.
  const single = spec.processes.every(({ inputs }) => inputs.length === 1);
  if (single) return Math.max(0, spec.room.input - total(m.input));
  const fits = possible.some(({ inputs }) => m.input.every((held) => inputs.some((s) => s.kind === held.kind)));
  return fits ? Math.max(0, spec.room.input - countOf(m.input, kind)) : 0;
}
export function accepts(m: Machine, s: Stack, catalogue: MachineCatalogue, only?: 'input' | 'fuel') {
  if (s.medium !== undefined) return false;
  const room = roomFor(m, s.kind, catalogue, only);
  return room !== null && room.count >= s.count;
}
