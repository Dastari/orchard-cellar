import type { MachineCatalogue, MachineSpec, SpecFacing, SpecPort, SpecProcess } from './catalogue.js';
import {
  ENGINEER_BOOST_SPEED, STEAM_RESERVE_SHARE, STEAM_RESERVE_TICKS, burnRate, extraBeltSteps, powerNeed, strokeWork, wheelPower,
  type WorkshopRanks,
} from '../industry-skills.js';
import { fuelBurnTicks } from '../station-fire.js';
import { beltTiles, evenWay, isLong, movedOn, takeOff } from './long-belt.js';
import { nextWind, windStrength } from './wind.js';
import {
  type Direction,
  type Machine,
  type Made,
  type Site,
  type Stack,
  type Tile,
  type Works,
  MADE_PARTS,
  MADE_PART_TICKS,
  STEP_TICKS,
  WORK_PER_TICK,
  add,
  byHand,
  countOf,
  directions,
  feet,
  key,
  offset,
  putIn,
  ranksFor,
  roomFor,
  rotate,
  siteError,
  take,
  total,
} from './model.js';

const STEP_WORK = STEP_TICKS * WORK_PER_TICK;
const STEAM_FULL = STEAM_RESERVE_TICKS * WORK_PER_TICK;

/** Counts finished units by the character they are credited to. */
class Tally {
  private readonly units = new Map<string, Made>();
  add(by: number, process: string) {
    const id = `${by}/${process}`;
    this.units.set(id, { by, process, units: (this.units.get(id)?.units ?? 0) + 1 });
  }
  list(): readonly Made[] { return [...this.units.values()]; }
}

export function copyMachine(m: Machine): Machine {
  const stacks = (list: Stack[]) => list.map((s) => ({ ...s }));
  return {
    ...m, ...(m.places ? { places: [...m.places] } : {}), input: stacks(m.input), output: stacks(m.output), fuel: stacks(m.fuel),
    ...(m.pick ? { pick: [...m.pick] } : {}), burning: m.burning && { ...m.burning }, made: m.made && { part: m.made.part, counts: [...m.made.counts] },
  };
}

function satisfied(process: SpecProcess, input: readonly Stack[]) {
  return process.inputs.every((s) => countOf(input, s.kind) >= s.count);
}
/** The process a machine works on, or would begin now. Undefined when something is missing for every one it may run. */
export function jobOf(m: Machine, spec: MachineSpec): SpecProcess | undefined {
  // A pump needs nothing but its water.
  if (spec.engine.type === 'pump') return spec.processes[0];
  if (m.recipe !== null) {
    const chosen = spec.processes.find(({ id }) => id === m.recipe);
    if (chosen) return satisfied(chosen, m.input) ? chosen : undefined;
  }
  const making = m.making === null ? undefined : spec.processes.find(({ id }) => id === m.making);
  if (making && satisfied(making, m.input)) return making;
  // First come, first served: what has been in the machine longest is used first.
  for (const held of m.input) {
    const next = spec.processes.find((p) => p.inputs.some((s) => s.kind === held.kind) && satisfied(p, m.input));
    if (next) return next;
  }
  return undefined;
}
/**
 * The kinds a machine without a job waits for. With a chosen recipe, or a usual one, what that still lacks; if goods
 * of a recipe are already in it, what that one lacks; otherwise every kind it could begin with.
 */
export function missingFor(m: Machine, spec: MachineSpec): readonly string[] {
  if (spec.engine.type !== 'process' || jobOf(m, spec)) return [];
  const { defaultProcess } = spec.engine;
  const lacks = (process: SpecProcess) => process.inputs.filter((s) => countOf(m.input, s.kind) < s.count).map(({ kind }) => kind);
  const plan = spec.processes.find(({ id }) => id === m.recipe)
    ?? spec.processes.find(({ inputs }) => inputs.some((s) => countOf(m.input, s.kind) > 0))
    ?? spec.processes.find(({ id }) => id === defaultProcess);
  return plan ? lacks(plan) : [...new Set(spec.processes.flatMap(({ inputs }) => inputs.map(({ kind }) => kind)))];
}
/** Take up a job: work done on another one does not count for it. */
function begin(m: Machine, job: SpecProcess | undefined) {
  if (m.making !== null && m.making !== job?.id) m.progress = 0;
  m.making = job?.id ?? null;
  if (!job) m.progress = 0;
}
/** What goes through pipes has a store of its own. */
function fits(m: Machine, spec: MachineSpec, job: SpecProcess, catalogue: MachineCatalogue) {
  if (spec.tank.output === 0) return total(m.output) + job.made <= spec.room.output;
  const together = (goods: readonly Stack[], liquid: boolean) => total(goods.filter(({ kind }) => catalogue.liquid(kind) === liquid));
  return [true, false].every((liquid) => {
    const made = together(job.outputs, liquid);
    return made === 0 || together(m.output, liquid) + made <= (liquid ? spec.tank : spec.room).output;
  });
}

function count(m: Machine, pieces: number, tick: number) {
  const part = Math.floor(tick / MADE_PART_TICKS);
  const counts = m.made ? m.made.counts.slice() : [];
  const passed = m.made ? Math.max(0, part - m.made.part) : 0;
  for (let i = 0; i < Math.min(passed, MADE_PARTS); i++) counts.push(0);
  while (counts.length < MADE_PARTS) counts.unshift(0);
  counts[counts.length - 1]! += pieces;
  m.made = { part, counts: counts.slice(-MADE_PARTS) };
}
/** Work on a job, and turn its inputs into its outputs once it is done. Inputs stay in the machine until then. */
function work(m: Machine, job: SpecProcess, amount: number, tick: number, done: (process: string) => void) {
  m.progress += amount;
  if (m.progress < job.ticks * WORK_PER_TICK) return false;
  for (const { kind, count: need } of job.inputs) {
    for (let left = need; left > 0;) {
      const stack = m.input.find((s) => s.kind === kind)!;
      const n = Math.min(left, stack.count);
      take(m.input, stack, n);
      left -= n;
    }
  }
  for (const s of job.outputs) add(m.output, s, s.count);
  count(m, job.made, tick);
  done(job.id);
  m.progress = 0;
  m.making = null;
  return true;
}
/** One stroke of a machine that is worked by hand. `made` hears of a finished unit. */
export function stroke(m: Machine, spec: MachineSpec, tick: number, catalogue: MachineCatalogue, ranks: WorkshopRanks = {}, made: (process: string) => void = () => {}) {
  if (spec.engine.type === 'hand_crank') {
    const most = spec.engine.holdsTicks * WORK_PER_TICK, left = m.burning?.left ?? 0;
    if (left >= most) return false;
    m.burning = { kind: HAND_TURN, left: Math.min(most, left + strokeWork(spec.engine.strokeTicks * WORK_PER_TICK, ranks)) };
    m.state = 'idle';
    return true;
  }
  if (spec.engine.type !== 'process' || spec.engine.strokeTicks === undefined) return false;
  const job = jobOf(m, spec);
  begin(m, job);
  if (!job || !fits(m, spec, job, catalogue)) {
    m.state = job ? 'output_full' : 'needs_input';
    return false;
  }
  // What a strong stroke does beyond the unit goes into the next one.
  const amount = strokeWork(spec.engine.strokeTicks * WORK_PER_TICK, ranks);
  const over = m.progress + amount - job.ticks * WORK_PER_TICK;
  if (work(m, job, amount, tick, made)) m.progress = amount > spec.engine.strokeTicks * WORK_PER_TICK ? over : 0;
  m.state = 'idle';
  return true;
}
/** How much of `progress` a job, or the way over one tile of belt, takes. */
export function fullProgress(m: Machine, catalogue: MachineCatalogue) {
  const spec = catalogue.machines.get(m.kind);
  if (!spec) return 0;
  if (spec.engine.type === 'belt') return spec.engine.travelTicks * WORK_PER_TICK;
  return (spec.processes.find(({ id }) => id === m.making)?.ticks ?? 0) * WORK_PER_TICK;
}

interface Foot { readonly place: Machine; readonly at: SpecFacing }
/** Where goods can go: `port` counts the out-ports of the row, `line` is the line of pipes on the way. */
interface Way { readonly to: Unit; readonly travel: Direction; readonly port: number; readonly line?: PipeLine }
/** Pipes that touch each other. It carries one liquid at a time, and takes another one when nothing beside it holds the old one. */
interface PipeLine { readonly pipes: readonly Unit[]; readonly beside: Set<Unit>; readonly tooLong: boolean; kind: string | undefined }
/** A machine that takes part, with what it is connected to and what it does in this step. */
export interface Unit {
  readonly m: Machine;
  readonly spec: MachineSpec;
  readonly ranks: WorkshopRanks;
  /** The places it stands in: one, or both ends of a rope or a trestle. */
  readonly feet: readonly Foot[];
  outs: readonly Way[];
  /** An arm: the machine it takes goods out of. */
  takes: Unit | undefined;
  /** Work or way done with every step for as long as nothing happens. */
  rate: number;
  /** Fire burnt with every step. */
  burn: number;
  /** Steam put by, or taken from what is put by, with every step. */
  steam: number;
  job: SpecProcess | undefined;
  /** It would go on now if it had the turning power: at its job, or with the goods on a long belt. */
  busy: boolean;
  /** Turning power, in thousandths: what it needs at the speed its shaft turns, and what it still lacks. */
  need: number;
  lack: number;
  speed: number;
}
/** The most a piece carries, for everything that gets its power through it. Ropes that hang between the same two shaft
 * lines are one limit together. */
interface Limit {
  readonly units: Unit[];
  /** In thousandths: all of it, and what is left in this step. */
  most: number;
  left: number;
  /** The machines behind it, from any source. */
  readonly behind: Set<Unit>;
}
/** A machine that uses turning power, at the speed of its shaft, with every limit on the way to it. */
interface Load { readonly unit: Unit; readonly speed: number; readonly limits: readonly Limit[] }
/** A water wheel, windmill, horse, steam engine, storm jar or crank with every machine its shaft reaches. */
export interface Source {
  readonly unit: Unit;
  gives: number;
  /** A windmill: what it gives at this strength of the wind. */
  readonly wind?: (strength: number) => number;
  readonly loads: readonly Load[];
  readonly shafts: readonly Unit[];
  /** Every limit on its line, a nearer one before those behind it. */
  readonly limits: readonly Limit[];
  readonly boiler: Unit | undefined;
  readonly water: readonly string[];
  /** Whether it has the water and the fuel to turn. */
  ready: boolean;
  /** The fire is out: it turns on what the boiler has put by. */
  reserve: boolean;
}

const at = (m: Tile, port: { x: number; y: number }): Tile => ({ spaceId: m.spaceId, tileX: m.tileX + port.x, tileY: m.tileY + port.y });
function meets(place: Tile, ports: readonly SpecPort[], tile: Tile, travel: Direction) {
  const side = rotate(travel, 2);
  return ports.some((p) => p.side === side && place.tileX + p.x === tile.tileX && place.tileY + p.y === tile.tileY);
}
type Grid = ReadonlyMap<string, Unit>;
/** Every machine that takes turning power from this foot, with the foot it takes it by. */
function driven(foot: Foot, grid: Grid): { readonly unit: Unit; readonly foot: number }[] {
  return foot.at.shaftOut.flatMap((port) => {
    const tile = offset(at(foot.place, port), port.side), unit = grid.get(key(tile));
    const entry = unit?.feet.findIndex(({ place, at: facing }) => meets(place, facing.shaftIn, tile, port.side)) ?? -1;
    return unit && entry >= 0 ? [{ unit, foot: entry }] : [];
  });
}
const carries = ({ engine }: MachineSpec) => (engine.type === 'shaft' ? engine.carries : undefined);
/** The limits of a workshop, by the piece that sets them. */
function limitsOf(units: Iterable<Unit>, grid: Grid): ReadonlyMap<Unit, Limit> {
  const limits = new Map<Unit, Limit>(), all = [...new Set(units)];
  const weak = all.filter(({ spec }) => carries(spec) !== undefined);
  if (weak.length === 0) return limits;
  // Which feet hang on the same shaft line. A rope with a limit parts two lines; everything else that passes power on joins them.
  const parent = new Map<Foot, Foot>();
  const line = (foot: Foot): Foot => {
    let root = foot;
    while (parent.has(root)) root = parent.get(root)!;
    return root;
  };
  const join = (a: Foot, b: Foot) => { if (line(a) !== line(b)) parent.set(line(a), line(b)); };
  const passes = ({ spec }: Unit) => spec.engine.type === 'shaft' || spec.throughShaft;
  for (const unit of all) {
    if (!passes(unit)) continue;
    if (unit.feet[1] && carries(unit.spec) === undefined) join(unit.feet[0]!, unit.feet[1]);
    for (const foot of unit.feet) for (const next of driven(foot, grid)) if (passes(next.unit)) join(foot, next.unit.feet[next.foot]!);
  }
  const between = new Map<Foot, Map<Foot, Limit>>();
  for (const unit of weak) {
    const most = carries(unit.spec)! * 1000, own: Limit = { units: [unit], most, left: most, behind: new Set() };
    const ends = unit.feet.map(line), [a, b] = ends;
    const twin = b && (between.get(a!)?.get(b) ?? between.get(b)?.get(a!));
    if (twin) {
      twin.units.push(unit);
      twin.most += most;
    } else if (b) between.set(a!, (between.get(a!) ?? new Map<Foot, Limit>()).set(b, own));
    limits.set(unit, twin ?? own);
  }
  return limits;
}

/** The ground as far as the layout needs it. */
interface Ground {
  readonly machines: MachineCatalogue;
  ranks(m: Machine): WorkshopRanks;
  error(m: Machine): string | null;
  water(boiler: Unit): readonly string[];
}
/** Every line of pipes, by each of its pipes. */
function pipeLines(units: readonly Unit[], grid: Grid): ReadonlyMap<Unit, PipeLine> {
  const lines = new Map<Unit, PipeLine>();
  for (const first of units) {
    if (first.spec.engine.type !== 'pipe' || lines.has(first)) continue;
    const pipes = [first], seen = new Set(pipes), beside = new Set<Unit>();
    for (const pipe of pipes) for (const side of directions) {
      const next = grid.get(key(offset(pipe.m, side)));
      if (next?.spec.engine.type === 'pipe' && next.m.enabled && !seen.has(next)) { seen.add(next); pipes.push(next); }
    }
    const { longest } = first.spec.engine, line: PipeLine = { pipes, beside, tooLong: pipes.length > longest, kind: pipes.find(({ m }) => m.liquid)?.m.liquid };
    for (const pipe of pipes) lines.set(pipe, line);
  }
  return lines;
}
/** The machines a line of pipes leads into, the nearest to its first pipe first. */
function ends({ pipes, beside }: PipeLine, grid: Grid): readonly Unit[] {
  const found = new Set<Unit>();
  for (const { m } of pipes) for (const side of directions) {
    const tile = offset(m, side), next = grid.get(key(tile));
    if (next?.m.enabled && next.spec.engine.type !== 'pipe' && meets(next.m, next.spec.at[next.m.direction].goodsIn.filter(({ liquid }) => liquid), tile, side)) { found.add(next); beside.add(next); }
  }
  return [...found];
}
function compile(machines: readonly Machine[], ground: Ground) {
  const units: Unit[] = [];
  const grid = new Map<string, Unit>();
  for (const m of machines) {
    const error = ground.error(m);
    if (error === 'unloaded') continue;
    m.power = 0;
    const spec = ground.machines.machines.get(m.kind);
    if (error || !spec) {
      m.state = error === 'dry' ? 'no_water' : 'bad_site';
      continue;
    }
    const unit: Unit = { m, spec, ranks: ground.ranks(m), feet: feet(m).map((place) => ({ place, at: spec.at[place.direction] })), outs: [], takes: undefined, rate: 0, burn: 0, steam: 0, job: undefined, busy: false, need: 0, lack: 0, speed: 1 };
    if (!m.enabled) m.state = 'off';
    // A machine that is turned off still lets the shaft through it turn for the ones behind it.
    if (m.enabled || spec.throughShaft) for (const foot of unit.feet) for (const cell of foot.at.cells) grid.set(key(at(foot.place, cell)), unit);
    if (m.enabled) units.push(unit);
  }
  const lines = pipeLines(units, grid);
  for (const unit of units) {
    // Goods leave a long belt at its other end, straight on.
    if (unit.spec.engine.type === 'pipe') continue;
    const { m } = unit, far = m.end ? { ...m, tileX: m.end[0], tileY: m.end[1] } : m;
    unit.outs = unit.spec.at[m.direction].goodsOut.flatMap((port, index): Way[] => {
      const tile = offset(at(far, port), port.side);
      const to = grid.get(key(tile));
      if (!to?.m.enabled || !meets(to.m, to.spec.at[to.m.direction].goodsIn.filter(({ liquid }) => liquid === port.liquid), tile, port.side)) return [];
      const line = lines.get(to);
      if (!line) return [{ to, travel: port.side, port: index }];
      line.beside.add(unit);
      return line.tooLong ? [] : ends(line, grid).flatMap((end) => (end === unit ? [] : [{ to: end, travel: port.side, port: index, line }]));
    });
    if (unit.spec.engine.type === 'belt' && unit.spec.engine.grabs) {
      const behind = grid.get(key(offset(m, rotate(m.direction, 2))));
      // A belt brings its goods itself.
      if (behind?.m.enabled && behind.spec.engine.type !== 'belt') unit.takes = behind;
    }
  }
  const limits = limitsOf(grid.values(), grid);
  const source = (unit: Unit, gives: number, boiler?: Unit, wind?: Source['wind']): Source => {
    const seen = new Set([unit]);
    const loads: Load[] = [];
    const shafts: Unit[] = [];
    const onLine = new Set<Limit>();
    const queue: { unit: Unit; speed: number; entry: number; limits: readonly Limit[] }[] = [{ unit, speed: 1, entry: 0, limits: [] }];
    for (const node of queue) {
      const limit = limits.get(node.unit);
      for (const [i, foot] of node.unit.feet.entries()) {
        // What leaves a rope by the wheel it came in by has not gone over the rope.
        const over = limit && (i !== node.entry || node.unit.feet.length === 1) && !node.limits.includes(limit) ? [...node.limits, limit] : node.limits;
        for (const { unit: next, foot: entry } of driven(foot, grid)) {
          if (seen.has(next)) continue;
          seen.add(next);
          const { engine } = next.spec;
          if (engine.type === 'shaft') {
            shafts.push(next);
            queue.push({ unit: next, speed: engine.speed > 1 ? engine.speed : node.speed, entry, limits: over });
            continue;
          }
          if (next.spec.power > 0 && next.m.enabled) {
            loads.push({ unit: next, speed: node.speed, limits: over });
            for (const passed of over) { onLine.add(passed); passed.behind.add(next); }
          }
          if (next.spec.throughShaft) queue.push({ unit: next, speed: node.speed, entry, limits: over });
        }
      }
    }
    const { m, spec } = unit;
    return {
      unit, gives, ...(wind ? { wind } : {}), loads, shafts, limits: [...onLine], boiler,
      ready: true, reserve: false,
      water: boiler ? ground.water(boiler) : spec.at[m.direction].cells.filter(({ water }) => water).map((c) => key(at(m, c))),
    };
  };
  const wheels: Source[] = [], horses: Source[] = [], engines: Source[] = [], jars: Source[] = [], cranks: Source[] = [];
  for (const unit of units) {
    const { engine } = unit.spec;
    if (engine.type === 'wheel') wheels.push(source(unit, wheelPower(engine.gives * 1000, unit.ranks)));
    if (engine.type === 'windmill') {
      const { gives, least } = engine;
      wheels.push(source(unit, wheelPower(least * 1000, unit.ranks), undefined, (strength) => wheelPower(least * 1000 + (gives - least) * strength, unit.ranks)));
    }
    if (engine.type === 'horse_walk') horses.push(source(unit, engine.gives * 1000));
    if (engine.type === 'hand_crank') cranks.push(source(unit, engine.gives * 1000));
    if (engine.type === 'jar') jars.push(source(unit, engine.gives * 1000));
    if (engine.type === 'steam_engine') {
      const behind = grid.get(key(offset(unit.m, rotate(unit.m.direction, 2))));
      const boiler = behind?.spec.engine.type === 'boiler' && behind.m.enabled && behind.m.direction === unit.m.direction ? behind : undefined;
      engines.push(source(unit, engine.gives * 1000, boiler));
    }
  }
  return { units, sources: [...wheels, ...horses, ...engines, ...jars, ...cranks], limits: [...new Set(limits.values())], lines: [...new Set(lines.values())] };
}

/** Water tiles beside a boiler, on the same land. */
function waterBeside(boiler: Unit, site: Site) {
  const claim = site.claim(boiler.m);
  const tiles: string[] = [];
  for (const cell of boiler.spec.at[boiler.m.direction].cells) {
    for (const d of directions) {
      const tile = offset(at(boiler.m, cell), d);
      const c = site.claim(tile);
      if (claim && c?.owner === claim.owner && c.type === claim.type && c.id === claim.id && site.terrain(tile) === 'water') tiles.push(key(tile));
    }
  }
  return tiles;
}

/** The water a boiler got through a pipe. */
const piped = ({ m, spec }: Unit) => m.input.find(({ kind }) => kind === spec.boils);

/** Make sure something burns. False when there is nothing to light. */
function light(unit: Unit) {
  const { m } = unit;
  if (m.burning) return true;
  const piece = m.fuel[0];
  if (!piece) return false;
  m.burning = { kind: piece.kind, left: fuelBurnTicks(piece.kind) * WORK_PER_TICK };
  take(m.fuel, piece);
  return true;
}
/** Burn for one step. True when the piece is burnt up. */
function burn(unit: Unit) {
  const { m } = unit;
  unit.burn = burnRate(STEP_TICKS * unit.spec.burnPermille, unit.ranks);
  m.burning!.left -= unit.burn;
  if (m.burning!.left > 0) return false;
  m.burning = null;
  unit.burn = 0;
  return true;
}

/** What a storm jar holds stands where other machines keep the piece that burns. */
export const JAR_CHARGE = 'storm';
/** The same for the swing of a hand crank. */
const HAND_TURN = 'hand';
/** A storm jar or a crank gives for one step. True when it is just empty. */
function discharge(unit: Unit) {
  const { m } = unit;
  unit.burn = STEP_WORK;
  m.burning!.left -= STEP_WORK;
  if (m.burning!.left > 0) return false;
  m.burning = null;
  unit.burn = 0;
  return true;
}
/** Fills a storm jar with that many authority ticks of work. A jar that holds more stays as it is: null. */
export function chargeJar(w: Works, id: number, ticks: number, catalogue: MachineCatalogue): Works | null {
  const m = w.machines.find((machine) => machine.id === id), engine = m && catalogue.machines.get(m.kind)?.engine;
  if (!m || engine?.type !== 'jar') return null;
  const left = Math.min(ticks, engine.holdsTicks) * WORK_PER_TICK;
  if ((m.burning?.left ?? 0) >= left) return null;
  return { ...w, machines: w.machines.map((machine) => (machine === m ? { ...m, burning: { kind: JAR_CHARGE, left } } : machine)) };
}

/** Full Steam: puts a fifth of the steam by while the fire burns, and lives on it once the fire is out. True when the
 * boiler is just full, or just empty. */
function keepSteam({ m, ranks }: Unit, reserve: boolean) {
  const held = m.steam ?? 0;
  if (!reserve && (!ranks.steam || held >= STEAM_FULL)) return 0;
  return reserve ? -Math.min(held, STEP_WORK) : Math.min(STEAM_FULL - held, STEP_WORK / STEAM_RESERVE_SHARE);
}
function settleSteam(unit: Unit, reserve: boolean) {
  const { m } = unit;
  const change = keepSteam(unit, reserve);
  if (change === 0) return false;
  m.steam = (m.steam ?? 0) + change;
  if (m.steam > 0 && m.steam < STEAM_FULL) { unit.steam = change; return false; }
  if (m.steam <= 0) delete m.steam;
  return true;
}

/** Shares out turning power: wheels and windmills first, then horses, steam, storm jars and hands, and every source evenly by what the machines on it still need. */
function drive({ units, sources, limits }: { readonly units: readonly Unit[]; readonly sources: readonly Source[]; readonly limits: readonly Limit[] }, tick: number) {
  let changed = false;
  const strength = windStrength(tick);
  for (const limit of limits) limit.left = limit.most;
  const drawn = new Set<string>(); // a water tile serves one source at a time
  for (const source of sources) {
    if (source.wind) source.gives = Math.floor(source.wind(strength));
    const { unit, gives, loads, shafts, boiler, water } = source;
    const { m } = unit, jar = unit.spec.engine.type === 'jar' || unit.spec.engine.type === 'hand_crank', horse = unit.spec.engine.type === 'horse_walk';
    if (horse) {
      source.ready = m.burning !== null || m.fuel.length > 0;
      if (!source.ready) { m.state = 'no_fuel'; continue; }
    }
    if (jar && !m.burning) {
      source.ready = false;
      m.state = 'no_charge';
      continue;
    }
    if (unit.spec.engine.type === 'steam_engine') {
      source.ready = source.reserve = false;
      if (!boiler) { m.state = 'no_power'; continue; }
      if (!boiler.m.burning) {
        const state = !water.some((tile) => !drawn.has(tile)) && !piped(boiler) ? 'no_water' : !boiler.m.fuel.length ? 'no_fuel' : null;
        if (state && !boiler.m.steam) { boiler.m.state = m.state = state; continue; }
        source.reserve = state !== null;
      }
      source.ready = true;
    }
    for (const { unit: load, speed } of loads) {
      if (load.busy && load.need === 0) {
        load.need = load.lack = powerNeed(load.spec.power * speed * 1000, load.ranks);
        load.speed = speed;
      }
    }
    const wants = loads.map(({ unit: load }) => load.lack);
    // What a piece cannot carry never leaves the source. The machines behind it share what comes through.
    for (const limit of [...source.limits].reverse()) {
      const behind = loads.flatMap((load, i) => (load.limits.includes(limit) ? [i] : [])), sum = behind.reduce((all, i) => all + wants[i]!, 0);
      if (sum > limit.left) for (const i of behind) wants[i] = Math.floor(wants[i]! * limit.left / sum);
    }
    const wanted = wants.reduce((sum, want) => sum + want, 0);
    if (wanted === 0) continue;
    const given = Math.min(gives, wanted);
    for (const [i, { unit: load, limits: passed }] of loads.entries()) {
      const got = Math.floor(wants[i]! * given / wanted);
      load.lack -= got;
      for (const limit of passed) limit.left -= got;
    }
    m.state = 'working';
    m.power = given / 1000;
    for (const shaft of shafts) {
      shaft.m.state = 'working';
      shaft.m.power = Math.max(shaft.m.power, given / 1000);
    }
    if (jar) changed = discharge(unit) || changed;
    else if (horse) {
      if (!m.burning) { light(unit); changed = true; }
      changed = burn(unit) || changed;
    }
    else if (boiler && source.reserve) {
      boiler.m.state = 'working';
      changed = settleSteam(boiler, true) || changed;
    } else if (boiler) {
      changed = settleSteam(boiler, false) || changed;
      if (!boiler.m.burning) {
        const tile = water.find((free) => !drawn.has(free));
        if (tile !== undefined) drawn.add(tile);
        else take(boiler.m.input, piped(boiler)!);
        light(boiler);
        changed = true;
      }
      boiler.m.state = 'working';
      changed = burn(boiler) || changed;
    } else for (const tile of water) drawn.add(tile);
  }
  for (const { units, most, left, behind } of limits) for (const { m } of units) {
    if (m.state !== 'working') continue;
    m.power = Math.round((most - left) / units.length) / 1000;
    // Shares are rounded down, so a full piece may have a last crumb left.
    if (left * 100 <= most && [...behind].some(({ lack }) => lack > 0)) m.state = 'overloaded';
  }
  for (const { m, spec: { engine } } of units) if (engine.type === 'shaft' && engine.gauge) {
    const line = sources.filter(({ ready, shafts }) => ready && shafts.some((shaft) => shaft.m === m)), most = line.reduce((sum, { gives }) => sum + gives, 0);
    const wants = [...new Set(line.flatMap(({ loads }) => loads.map(({ unit }) => unit)))].reduce((sum, { need }) => sum + need, 0);
    m.power = line.reduce((sum, { unit }) => sum + unit.m.power, 0);
    m.cursor = wants === 0 ? 0 : wants > most ? GAUGE_OVER : Math.max(1, Math.round(wants * (GAUGE_OVER - 1) / most));
    if (wants > most) m.state = 'overloaded';
  }
  return changed;
}

/** Where the needle of a gauge stands when more is wanted than there is. Below that it goes from 0, nothing, to all of it. */
export const GAUGE_OVER = 9;

/** What every machine is about to do. */
function prepare(units: readonly Unit[], catalogue: MachineCatalogue) {
  for (const unit of units) {
    const { m, spec } = unit;
    unit.rate = unit.burn = unit.steam = unit.need = unit.lack = 0;
    unit.job = undefined;
    unit.busy = lineGoes(m, spec) || armGoes(m, spec);
    m.power = 0;
    m.state = 'idle';
    if (spec.engine.type !== 'process' && spec.engine.type !== 'pump') continue;
    const job = jobOf(m, spec);
    begin(m, job);
    if (!job) m.state = 'needs_input';
    else if (!fits(m, spec, job, catalogue)) m.state = 'output_full';
    else if (byHand(spec)) m.state = 'idle';
    else if (spec.burnPermille > 0 && !m.burning && !m.fuel.length) m.state = 'no_fuel';
    else {
      unit.job = job;
      unit.busy = true;
    }
  }
}
/** Whether the goods on a long belt go on, with nothing in their way. */
const lineGoes = (m: Machine, { engine }: MachineSpec) => engine.type === 'belt' && isLong(m) && evenWay(m.places, beltTiles(m), engine.travelTicks * WORK_PER_TICK) > 0;
/** Whether an arm is on its way with something. */
const armGoes = (m: Machine, { engine, power }: MachineSpec) => engine.type === 'belt' && power > 0 && !isLong(m) && m.input.length > 0 && m.progress < engine.travelTicks * WORK_PER_TICK;
/** How far a belt goes with every step. One that lifts its goods goes as fast as it is turned. */
export const paceOf = ({ spec, speed, need, lack }: Unit) => (spec.power === 0 ? STEP_WORK : need > 0 ? Math.floor(STEP_WORK * speed * (need - lack) / need) : 0);
const boosted = (m: Machine, tick: number) => m.boostUntil !== undefined && tick <= m.boostUntil;
function workRate({ m, spec, speed, need, lack }: Unit, tick: number) {
  if (spec.engine.type !== 'process' && spec.engine.type !== 'pump') return 0;
  return Math.floor(STEP_TICKS * (spec.engine.type === 'pump' ? 1000 : spec.engine.speedPermille) * (boosted(m, tick) ? ENGINEER_BOOST_SPEED : 1) * (spec.power > 0 ? speed * (need - lack) / need : 1));
}
function process(units: readonly Unit[], tick: number, tally: Tally) {
  let changed = false;
  for (const unit of units) {
    const { m, spec, job } = unit, got = unit.need - unit.lack;
    if (spec.power > 0) m.power = Math.round(got / 10) / 100;
    if (!job) continue;
    if (spec.power > 0 && got <= 0) { m.state = 'no_power'; continue; }
    if (spec.burnPermille > 0) {
      if (!m.burning) { light(unit); changed = true; }
      changed = burn(unit) || changed;
    }
    m.state = unit.lack > 0 ? 'low_power' : 'working';
    unit.rate = workRate(unit, tick);
    if (work(m, job, unit.rate, tick, (id) => tally.add(m.by ?? 0, id))) { changed = true; unit.rate = 0; }
  }
  return changed;
}
const stepNumber = (tick: number) => Math.floor(tick / STEP_TICKS);
/** Whether a belt takes its extra step at this tick (Belt Layer). */
const hurries = ({ spec, ranks }: Unit, tick: number) => spec.engine.type === 'belt' && ranks.belt !== undefined
  && extraBeltSteps(stepNumber(tick) - 1, stepNumber(tick), ranks) > 0;
/** Arms with nothing in them take the first thing behind them that the machine in front has room for. */
function grab(units: readonly Unit[], catalogue: MachineCatalogue) {
  let changed = false;
  for (const { m, takes, outs } of units) {
    if (!takes || m.input.length > 0) continue;
    const { engine } = takes.spec, from = engine.type === 'store' ? takes.m.input : engine.type === 'process' ? takes.m.output : [];
    const item = from.find(({ kind }) => catalogue.carries(kind) && outs.some(({ to }) => (roomFor(to.m, kind, catalogue)?.count ?? 0) > 0));
    if (!item) continue;
    putIn(m, 'input', item);
    take(from, item);
    m.progress = 0;
    changed = true;
  }
  return changed;
}
/** Whether a liquid may go along a line of pipes now. Two tanks only even out, or they would pass it back and forth. */
const flows = (line: PipeLine, kind: string, from: Unit, to: Unit) => (line.kind === undefined || line.kind === kind)
  && (from.spec.engine.type !== 'store' || to.spec.engine.type !== 'store' || total(from.m.input) > total(to.m.input) + 1);
/** A tank keeps what is in it: that is no trouble before it is full. */
const rests = ({ m, spec }: Unit) => spec.engine.type === 'store' && spec.tank.input > 0 && total(m.input) < spec.tank.input;
/** A line whose liquid is gone from every machine beside it, and that none of them is making, is free for another one.
 * True when one was just freed. */
function settleLines(lines: readonly PipeLine[]) {
  let freed = false;
  for (const line of lines) {
    const { kind, beside, pipes, tooLong } = line;
    if (kind !== undefined && ![...beside].some(({ m, job }) => countOf(m.input, kind) + countOf(m.output, kind) > 0 || job?.outputs.some((made) => made.kind === kind))) { line.kind = undefined; freed = true; }
    for (const { m } of pipes) {
      if (line.kind === undefined) delete m.liquid; else m.liquid = line.kind;
      m.state = tooLong ? 'overloaded' : line.kind === undefined ? 'idle' : 'working';
    }
  }
  return freed;
}

/** Moves the goods. The extra step is for hurrying belts only, and for what is put on them. */
function transport(units: readonly Unit[], catalogue: MachineCatalogue, tick: number, extra = false) {
  let changed = !extra && grab(units, catalogue);
  // Snapshot senders before any delivery. A new parcel cannot move twice.
  const ready: { unit: Unit; stacks: Stack[]; goods: Stack[] }[] = [];
  for (const unit of units) {
    const { m, spec: { engine } } = unit;
    if (extra && !hurries(unit, tick) && (engine.type === 'belt' || !unit.outs.some(({ to }) => hurries(to, tick)))) continue;
    const stacks = engine.type === 'belt' || (engine.type === 'store' && engine.passesOn) ? m.input
      : engine.type === 'process' || engine.type === 'pump' ? m.output : undefined;
    if (!stacks?.length) continue;
    if (engine.type === 'belt') {
      m.state = 'working';
      const full = engine.travelTicks * WORK_PER_TICK;
      if (isLong(m)) {
        const end = beltTiles(m) * full, pace = paceOf(unit), before = unit.busy;
        m.places = movedOn(m.places, end, full, pace);
        unit.busy = lineGoes(m, unit.spec);
        // It takes no more turning power, so the next step is another one for whatever turns it.
        if (before && !unit.busy && unit.spec.power > 0) changed = true;
        unit.rate = unit.busy ? pace : 0;
        if (unit.busy) m.state = pace <= 0 ? 'no_power' : unit.lack > 0 ? 'low_power' : 'working';
        if (m.places[0]! >= end) ready.push({ unit, stacks, goods: [stacks[0]!] });
        continue;
      }
      if (m.progress < full) {
        const pace = paceOf(unit);
        m.progress = Math.min(full, m.progress + pace);
        if (unit.spec.power > 0) m.state = pace <= 0 ? 'no_power' : unit.lack > 0 ? 'low_power' : 'working';
        if (m.progress < full) { unit.rate = pace; continue; }
        // An arm that has arrived takes no more turning power.
        if (unit.spec.power > 0) changed = true;
      }
    }
    ready.push({ unit, stacks, goods: [...stacks] });
  }
  // Where belts join they take turns, by the direction the goods come from.
  const turns = (unit: Unit) => unit.spec.engine.type === 'belt' && unit.spec.engine.takeTurns === true;
  const winners = new Map<Unit, { sender: Unit; priority: number }>();
  for (const { unit } of ready) {
    for (const { to, travel } of unit.outs) {
      if (!turns(to)) continue;
      const current = winners.get(to);
      const priority = (directions.indexOf(travel) + 4 - to.m.cursor) % 4;
      if (!current || priority < current.priority) winners.set(to, { sender: unit, priority });
    }
  }
  for (const { unit, stacks, goods } of ready) {
    const { m, outs, spec } = unit;
    const belt = spec.engine.type === 'belt';
    const moved = goods.some((item) => outs.some((_, i) => {
      const index = belt ? (m.cursor + i) % outs.length : i;
      const { to, travel, port, line } = outs[index]!;
      if (item.medium !== undefined || (winners.has(to) && winners.get(to)!.sender !== unit)) return false;
      if (spec.engine.type === 'belt' && spec.engine.sorts && (port === 0) !== catalogue.sorted(item.kind, m.pick ?? [])) return false;
      if (line && !flows(line, item.kind, unit, to)) return false;
      if (extra && !belt && !hurries(to, tick)) return false;
      const room = roomFor(to.m, item.kind, catalogue);
      if (!room || room.count < 1) return false;
      putIn(to.m, room.store, item);
      if (isLong(m)) takeOff(m, item);
      else take(stacks, item);
      if (turns(to)) to.m.cursor = (directions.indexOf(travel) + 1) % 4;
      if (belt) {
        if (outs.length > 1) m.cursor = (index + 1) % outs.length;
        m.progress = 0;
        count(m, 1, tick);
      }
      if (line) line.kind = item.kind;
      return true;
    }));
    if (moved) changed = true;
    // On a long belt the others may still go on behind one that waits at the end.
    if (isLong(m) && unit.busy) continue;
    if (spec.engine.type !== 'process' && spec.engine.type !== 'pump' && (moved || !extra || belt)) m.state = moved ? 'working' : rests(unit) ? 'idle' : 'output_full';
  }
  return changed;
}

/** Extra steps a belt takes in the coming `steps`. */
const extraSteps = ({ spec, ranks }: Unit, tick: number, steps: number) => (
  spec.engine.type === 'belt' ? extraBeltSteps(stepNumber(tick), stepNumber(tick) + steps, ranks) : 0);
/** What is left of the job, or of the way, that goes on evenly. */
function ahead(m: Machine, catalogue: MachineCatalogue) {
  const full = fullProgress(m, catalogue);
  return isLong(m) ? evenWay(m.places, beltTiles(m), full) : full - m.progress;
}
/** Steps in a row in which nothing is finished, delivered or lit. */
function quiet(units: readonly Unit[], catalogue: MachineCatalogue, tick: number) {
  let steps = Infinity;
  for (const unit of units) {
    const { m, rate, burn: burnt, steam } = unit;
    if (rate > 0) {
      const needed = Math.ceil(ahead(m, catalogue) / rate);
      let coming = needed;
      while (coming > 1 && coming - 1 + extraSteps(unit, tick, coming - 1) >= needed) coming--;
      steps = Math.min(steps, coming - 1);
      if (boosted(m, tick)) steps = Math.min(steps, Math.floor((m.boostUntil! - tick) / STEP_TICKS));
    }
    if (steam !== 0) steps = Math.min(steps, Math.ceil((steam < 0 ? m.steam! : STEAM_FULL - m.steam!) / Math.abs(steam)) - 1);
    if (burnt > 0) steps = Math.min(steps, Math.ceil(m.burning!.left / burnt) - 1);
  }
  return steps;
}

export interface RunResult {
  readonly works: Works;
  /** Steps worked out: fewer than asked for when the budget ran out. */
  readonly steps: number;
  /** Nothing will happen any more until somebody, or a freight car, changes something. */
  readonly asleep: boolean;
  /** Units finished in these steps. */
  readonly made: readonly Made[];
  /** Machines looked at, once for every step that was really taken. */
  readonly work: number;
}
/**
 * Runs a workshop for a number of steps of `STEP_TICKS`. Nobody needs to watch: the result is exactly that of taking
 * the steps one at a time. Between two events (goods delivered, a unit finished, a piece burnt up) everything goes on
 * evenly, so those steps are taken in one go, and once nothing moves any more the rest costs nothing.
 */
export function run(w: Works, site: Site, steps: number, budget = Infinity): RunResult {
  const machines = w.machines.map(copyMachine);
  const layout = compile(machines, {
    machines: site.machines, ranks: (m) => ranksFor(w, m), error: (m) => siteError(w.owner, m, site), water: (boiler) => waterBeside(boiler, site),
  });
  const { units } = layout, windy = layout.sources.some(({ wind }) => wind !== undefined);
  const tally = new Tally();
  let done = 0, looked = 0, tick = w.tick, asleep = false;
  while (done < steps && looked < budget) {
    prepare(units, site.machines);
    tick += STEP_TICKS;
    done++;
    looked += Math.max(1, machines.length);
    const lit = drive(layout, tick);
    const made = process(units, tick, tally);
    const moved = transport(units, site.machines, tick);
    const hurried = units.some((unit) => hurries(unit, tick)) && transport(units, site.machines, tick, true);
    const freed = settleLines(layout.lines);
    if (lit || made || moved || hurried || freed) continue;
    let ahead = quiet(units, site.machines, tick);
    asleep = ahead === Infinity;
    // The wind goes on turning until it changes.
    if (!asleep && windy) ahead = Math.min(ahead, Math.max(0, Math.ceil((nextWind(tick) - tick) / STEP_TICKS) - 1));
    const skip = Math.min(steps - done, ahead);
    if (skip > 0) {
      if (!asleep) for (const unit of units) {
        const { m, rate, burn: burnt, steam } = unit;
        if (rate > 0) {
          const amount = rate * (skip + extraSteps(unit, tick, skip));
          if (isLong(m)) {
            const full = fullProgress(m, site.machines);
            m.places = movedOn(m.places, beltTiles(m) * full, full, amount);
          } else m.progress += amount;
        }
        if (steam !== 0) m.steam! += steam * skip;
        if (burnt > 0) m.burning!.left -= burnt * skip;
      }
      done += skip;
      tick += skip * STEP_TICKS;
    }
    if (asleep) break;
  }
  return { works: { ...w, machines, tick }, steps: done, asleep, made: tally.list(), work: looked };
}

/**
 * What a workshop is about to do, for its windows: who is connected to whom, and how fast each machine would work.
 * It trusts the last step for the ground and the water, so that a client needs neither. Nothing is changed.
 */
export function outlook(w: Works, catalogue: MachineCatalogue) {
  const machines = w.machines.map(copyMachine);
  const states = new Map(machines.map((m) => [m, m.state]));
  const layout = compile(machines, {
    machines: catalogue, ranks: (m) => ranksFor(w, m),
    error: ({ state, kind }) => (state === 'bad_site' ? 'invalid'
      : state === 'no_water' && ['wheel', 'pump'].includes(catalogue.machines.get(kind)?.engine.type ?? '') ? 'dry' : null),
    water: ({ m }) => (states.get(m) === 'no_water' ? [] : ['near']),
  });
  prepare(layout.units, catalogue);
  drive(layout, w.tick + STEP_TICKS);
  settleLines(layout.lines);
  for (const unit of layout.units) if (unit.job && (unit.spec.power === 0 || unit.need > unit.lack)) unit.rate = workRate(unit, w.tick + STEP_TICKS);
  return layout;
}
