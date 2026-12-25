import { burnRate, extraBeltSteps, type WorkshopRanks } from '../industry-skills.js';
import type { MachineCatalogue } from './catalogue.js';
import { beltTiles, isLong, movedOn, moving } from './long-belt.js';
import { STEP_TICKS, WORK_PER_TICK, directions, ranksFor, type Machine, type Stack, type Works } from './model.js';
import { fullProgress, outlook, paceOf, type Unit } from './step.js';
import { emptyMachine } from './stored.js';
import { MACHINE_STATES } from './view.js';

/**
 * A workshop as somebody who does not own it gets it. The owner's row says how far every machine is, so all of it
 * changes ten times a second. Here a machine says when its work began and how fast it goes. Its line stays the same
 * until something happens to it, and only then it is sent again.
 *
 * There is nothing in it but what stands there and what is in it: no account, no character, no receipts. Skills only
 * appear as the numbers a machine works with.
 */
type LayoutLine = readonly [id: number, kind: string, tileX: number, tileY: number, direction: number, skills?: number | null, endX?: number, endY?: number, drop?: number];
interface Layout { readonly m: readonly LayoutLine[]; readonly k?: readonly WorkshopRanks[] }
type Goods = readonly (readonly [kind: string, count: number])[];
/** Work that goes on: from which step, with how much in each step, and what there was before that. */
type Going = readonly [step: number, rate: number, rest?: number];
interface State {
  /** Position in MACHINE_STATES. */
  s?: number;
  off?: 1;
  i?: Goods; o?: Goods; f?: Goods;
  b?: readonly [kind: string, left: number | Going];
  r?: string; j?: string;
  p?: number | Going;
  /** Long belt: how far each piece of `i` has come. */
  l?: readonly (number | Going)[];
  c?: number; w?: number;
  /** The last minute, without the empty beginning. */
  n?: readonly [part: number, ...counts: number[]];
  steam?: 1;
  k?: readonly string[];
  q?: string;
  until?: number;
}
const STEP_WORK = STEP_TICKS * WORK_PER_TICK;
const stepAt = (tick: number) => Math.floor(tick / STEP_TICKS);

export function shareLayout(works: Works): string {
  const k: WorkshopRanks[] = [], known = new Map<WorkshopRanks, number>();
  const m = works.machines.map((machine): LayoutLine => {
    const { id, kind, tileX, tileY, direction } = machine, ranks = ranksFor(works, machine);
    const line = [id, kind, tileX, tileY, directions.indexOf(direction)] as const, trained = Object.keys(ranks).length > 0;
    if (trained && !known.has(ranks)) known.set(ranks, k.push(ranks) - 1);
    const skills = trained ? known.get(ranks)! : null;
    return machine.end ? (machine.drop ? [...line, skills, ...machine.end, machine.drop] : [...line, skills, ...machine.end]) : skills === null ? line : [...line, skills];
  });
  return JSON.stringify({ m, ...(k.length ? { k } : {}) } satisfies Layout);
}

const goods = (stacks: readonly Stack[]): Goods => stacks.map(({ kind, count }) => [kind, count]);
/** `amount` was reached by going up `rate` every step until `step`. */
function going(amount: number, rate: number, step: number): number | Going {
  if (rate <= 0) return amount;
  const steps = Math.floor(amount / rate), rest = amount - steps * rate;
  return rest ? [step - steps, rate, rest] : [step - steps, rate];
}
function beltGoing(progress: number, step: number, ranks: WorkshopRanks, rate = STEP_WORK): Going {
  // Belt Layer takes an extra step now and then, so look for the step the load came on.
  const steps = Math.floor(progress / rate);
  let from = step - steps;
  const passed = () => step - from + extraBeltSteps(from, step, ranks);
  while (from < step && passed() > steps) from++;
  // A load that came on during an extra step has already gone a step by then.
  const rest = progress - passed() * rate;
  return rest > 0 ? [from, rate, rest] : [from, rate];
}
/** The pieces on a long belt. One that goes on says when it would have set out, so its place stays the same until it stops. */
function lineGoing(m: Machine, unit: Unit | undefined, step: number, catalogue: MachineCatalogue): readonly (number | Going)[] | undefined {
  if (!isLong(m) || !m.places.length) return undefined;
  const tile = fullProgress(m, catalogue), goes = unit ? moving(m.places, beltTiles(m) * tile, tile) : [], pace = unit ? paceOf(unit) : 0;
  return m.places.map((place, i) => (goes[i] && pace > 0 ? beltGoing(place, step, unit!.ranks, pace) : place));
}
function shareState(m: Machine, unit: Unit | undefined, step: number, catalogue: MachineCatalogue): State {
  const spec = catalogue.machines.get(m.kind), belt = spec?.engine.type === 'belt', ranks = unit?.ranks ?? {};
  // A piece on a machine that burns goes on burning only while it works.
  const burns = unit && m.burning && (spec?.engine.type === 'jar' || spec?.engine.type === 'hand_crank' || spec?.engine.type === 'horse_walk') ? unit.burn : unit && m.burning && (unit.burn > 0 || (unit.rate > 0 && unit.spec.burnPermille > 0))
    ? burnRate(STEP_TICKS * unit.spec.burnPermille, ranks) : 0;
  const progress = belt
    ? (unit && !m.places && m.input.length && m.progress < fullProgress(m, catalogue) ? unit.rate > 0 || unit.spec.power === 0 ? beltGoing(m.progress, step, ranks, unit.spec.power === 0 ? STEP_WORK : unit.rate) : m.progress : m.progress)
    : going(m.progress, unit?.rate ?? 0, step);
  const line = lineGoing(m, unit, step, catalogue);
  const counts = m.made && !belt ? m.made.counts : [], first = counts.findIndex((count) => count > 0);
  return {
    ...(m.state === 'idle' ? {} : { s: MACHINE_STATES.indexOf(m.state) }),
    ...(m.enabled ? {} : { off: 1 }),
    ...(m.input.length ? { i: goods(m.input) } : {}),
    ...(m.output.length ? { o: goods(m.output) } : {}),
    ...(m.fuel.length ? { f: goods(m.fuel) } : {}),
    // Burning down is going up to nothing left.
    ...(m.burning ? { b: [m.burning.kind, burns ? goingDown(m.burning.left, burns, step) : m.burning.left] } : {}),
    ...(m.recipe === null ? {} : { r: m.recipe }),
    ...(m.making === null ? {} : { j: m.making }),
    ...(progress === 0 ? {} : { p: progress }),
    ...(line ? { l: line } : {}),
    ...(m.cursor ? { c: m.cursor } : {}),
    ...(m.power ? { w: m.power } : {}),
    ...(first >= 0 ? { n: [m.made!.part, ...counts.slice(first)] } : {}),
    ...(m.steam ? { steam: 1 } : {}),
    ...(m.pick?.length ? { k: m.pick } : {}),
    ...(m.liquid ? { q: m.liquid } : {}),
    ...(m.boostUntil ? { until: m.boostUntil } : {}),
  };
}
/** The step at which nothing is left, and how much too much that would be. */
function goingDown(left: number, rate: number, step: number): Going {
  const steps = Math.ceil(left / rate), over = steps * rate - left;
  return over ? [step + steps, rate, over] : [step + steps, rate];
}
/** One line for every machine that is not just standing there empty. */
export function shareStates(works: Works, catalogue: MachineCatalogue): ReadonlyMap<number, string> {
  const units = new Map(outlook(works, catalogue).units.map((unit) => [unit.m.id, unit]));
  const step = stepAt(works.tick);
  return new Map(works.machines.flatMap((m) => {
    const line = JSON.stringify(shareState(m, units.get(m.id), step, catalogue));
    return line === '{}' ? [] : [[m.id, line] as const];
  }));
}

export interface SharedWorkshop {
  readonly owner: string;
  readonly spaceId: number;
  readonly revision: number;
  readonly layoutJson: string;
  readonly states: ReadonlyMap<number, string>;
}
const stacks = (list: Goods | undefined): Stack[] => (list ?? []).map(([kind, count]) => ({ kind, count }));
/** Puts the workshop together again. The answer works it out for any tick, with everything that goes on evenly. */
export function readShared(shared: SharedWorkshop, catalogue: MachineCatalogue): (tick: number) => Works {
  const layout = JSON.parse(shared.layoutJson) as Layout;
  const machines = layout.m.map(([id, kind, tileX, tileY, turned, skilled, endX, endY, drop]) => {
    const skills = skilled ?? undefined;
    const belt = catalogue.machines.get(kind)?.engine.type === 'belt', json = shared.states.get(id), state = (json === undefined ? {} : JSON.parse(json)) as State;
    // Machines with the same skills share a number; it says nothing about who built them.
    const place = emptyMachine({ id, kind, spaceId: shared.spaceId, tileX, tileY, direction: directions[turned]!, by: skills === undefined ? 0 : skills + 1,
      ...(endX === undefined || endY === undefined ? {} : { end: [endX, endY] as const }), ...(drop ? { drop } : {}) }, belt && endX !== undefined);
    const machine: Machine = {
      ...place, enabled: state.off !== 1, state: MACHINE_STATES[state.s ?? MACHINE_STATES.indexOf('idle')] ?? 'idle',
      input: stacks(state.i), output: stacks(state.o), fuel: stacks(state.f),
      recipe: state.r ?? null, making: state.j ?? null, cursor: state.c ?? 0, power: state.w ?? 0,
      made: state.n ? { part: state.n[0], counts: [...Array<number>(11 - state.n.length).fill(0), ...state.n.slice(1)] } : null,
      ...(state.steam ? { steam: 1 } : {}), ...(state.k ? { pick: [...state.k] } : {}), ...(state.q ? { liquid: state.q } : {}), ...(state.until ? { boostUntil: state.until } : {}),
    };
    return { machine, state, full: fullProgress(machine, catalogue), belt,
      ranks: skills === undefined ? {} : layout.k?.[skills] ?? {} };
  });
  const skills = Object.fromEntries((layout.k ?? []).map((ranks, i) => [i + 1, ranks]));
  const { owner, revision } = shared;
  return (tick) => {
    const step = stepAt(tick);
    const reached = (going: number | Going, belt: boolean, ranks: WorkshopRanks) => (typeof going === 'number' ? going
      : (going[2] ?? 0) + going[1] * (Math.max(0, step - going[0]) + (belt && step > going[0] ? extraBeltSteps(going[0], step, ranks) : 0)));
    return {
      owner, revision, tick, ...(layout.k ? { skills } : {}),
      machines: machines.map(({ machine, state: { p = 0, b, l }, full, belt, ranks }) => ({
        ...machine,
        progress: typeof p === 'number' ? p : Math.min(full, reached(p, belt, ranks)),
        // Nobody passes the one in front, however long ago the line was sent.
        ...(l ? { places: movedOn(l.map((place) => reached(place, true, ranks)), beltTiles(machine) * full, full, 0) } : {}),
        burning: b === undefined ? null
          : { kind: b[0], left: typeof b[1] === 'number' ? b[1] : Math.max(1, (b[1][0] - step) * b[1][1] - (b[1][2] ?? 0)) },
      })),
    };
  };
}
