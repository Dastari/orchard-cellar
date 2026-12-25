import { fuelBurnTicks } from '../station-fire.js';
import { ENGINEER_BOOST_SPEED, beltRate, burnRate, powerNeed, strokeWork } from '../industry-skills.js';
import type { MachineCatalogue, MachineSpec, SpecProcess } from './catalogue.js';
import { beltTiles, isLong } from './long-belt.js';
import { type Machine, type Works, MADE_PARTS, MADE_PART_TICKS, STEP_TICKS, WORK_PER_TICK, byHand, countOf, footprint, key, offset, ranksFor, roomFor, total } from './model.js';
import { type Unit, jobOf, missingFor, outlook } from './step.js';
import type { MachineGoods, MachineLink, MachineRecipeView, MachineView } from './view.js';

const MINUTE_TICKS = 1200;

/** The recipe a machine works on, waits for, or would begin with. */
function recipeOf(m: Machine, spec: MachineSpec): SpecProcess | undefined {
  const { engine, processes } = spec;
  return processes.find(({ id }) => id === (m.making ?? m.recipe)) ?? jobOf(m, spec)
    ?? processes.find(({ inputs }) => inputs.some((s) => countOf(m.input, s.kind) > 0))
    ?? processes.find(({ id }) => engine.type === 'process' && id === engine.defaultProcess)
    ?? (processes.length === 1 ? processes[0] : undefined);
}

/** The machines a belt line leads to, or comes from. Belts, splitters and mergers in between are left out. */
export function ends(from: Unit, next: (unit: Unit) => readonly Unit[]) {
  const found = new Set<Unit>(), seen = new Set([from]), queue = [...next(from)];
  for (const unit of queue) {
    if (seen.has(unit)) continue;
    seen.add(unit);
    if (unit.spec.engine.type === 'belt') queue.push(...next(unit));
    else found.add(unit);
  }
  return [...found];
}
const makes = (unit: Unit, kind: string) => unit.spec.processes.some(({ outputs }) => outputs.some((s) => s.kind === kind));
const gives = (unit: Unit) => (unit.spec.engine.type === 'process' || unit.spec.engine.type === 'pump' ? unit.m.output : unit.m.input);

/**
 * Works out what a window shows about one machine, from the workshop as the server last sent it. `now` only moves
 * the last minute on, for a workshop that sleeps. Null when the machine is gone.
 */
export function machineView(works: Works, id: number, catalogue: MachineCatalogue, now = works.tick): MachineView | null {
  const machine = works.machines.find((m) => m.id === id);
  if (!machine) return null;
  const spec = catalogue.machines.get(machine.kind);
  const ranks = ranksFor(works, machine);
  const boost = machine.boostUntil !== undefined && machine.boostUntil > now ? ENGINEER_BOOST_SPEED : 1;
  const { units, sources } = outlook(works, catalogue);
  // A machine that is turned off, or stands on bad ground, has no part in the network.
  const self = units.find((unit) => unit.m.id === id);
  const link = (stuck: (unit: Unit) => boolean) => (unit: Unit): MachineLink => (
    { id: unit.m.id, kind: unit.m.kind, name: unit.spec.definition.displayName, stuck: stuck(unit) });
  const origins = self ? ends(self, (unit) => units.filter((other) => other === unit.takes || other.outs.some(({ to }) => to === unit))) : [];
  const targets = self ? ends(self, (unit) => unit.outs.map(({ to }) => to)) : [];
  const from = (...kinds: string[]) => origins
    .filter((unit) => kinds.some((kind) => makes(unit, kind) || countOf(gives(unit), kind) > 0)
      || (unit.spec.engine.type === 'store' && !unit.m.input.length))
    .map(link((unit) => !kinds.some((kind) => countOf(gives(unit), kind) > 0)));
  const to = (kind: string) => targets.filter((unit) => roomFor(unit.m, kind, catalogue) !== null)
    .map(link((unit) => roomFor(unit.m, kind, catalogue)!.count < 1));

  // What a belt or a store sends on is what is in it. An empty one may lead anywhere.
  const load = machine.input[0]?.kind;
  const all = {
    from: origins.map(link((unit) => !gives(unit).length)),
    to: targets.map(link((unit) => load !== undefined && (roomFor(unit.m, load, catalogue)?.count ?? 0) < 1)),
  };

  const recipe = spec && recipeOf(machine, spec);
  const speed = self && self.need > 0 ? self.speed : 1;
  const permille = spec?.engine.type === 'process' ? spec.engine.speedPermille * boost : 1000;
  const unitTicks = (process: SpecProcess) => process.ticks * 1000 / permille / speed;
  const recipeView = (process: SpecProcess): MachineRecipeView => ({ id: process.id, unitTicks: unitTicks(process), outputs: process.outputs });
  const goods = (kinds: readonly { kind: string; count: number }[], held: Machine['input'], room: number, tank: number, links: (kind: string) => readonly MachineLink[]) => {
    const extra = [...new Set(held.map(({ kind }) => kind))].filter((kind) => !kinds.some((s) => s.kind === kind));
    return [...kinds, ...extra.map((kind) => ({ kind, count: 0 }))].map(({ kind, count }): MachineGoods => (
      { kind, medium: catalogue.liquid(kind) ? 'liquid' : 'item', stock: countOf(held, kind), room: catalogue.liquid(kind) ? tank : room, perUnit: count, links: links(kind) }));
  };
  const store = spec !== undefined && spec.engine.type !== 'process' && spec.engine.type !== 'pump';
  // A long belt holds a piece on each of its tiles.
  const room = ((spec?.room.input ?? 0) || (spec?.tank.input ?? 0)) * (isLong(machine) ? beltTiles(machine) : 1);

  const occupied = new Set(works.machines.flatMap((m) => footprint(m, catalogue).map(key)));
  const geometry = spec?.at[machine.direction];
  const free = (ports: NonNullable<typeof geometry>['goodsIn'], [tileX, tileY]: readonly [number, number] = [machine.tileX, machine.tileY]) => ports.filter((port) => !occupied.has(key(
    offset({ ...machine, tileX: tileX + port.x, tileY: tileY + port.y }, port.side)))).length;
  // A pipe is no belt: only what takes goods counts here.
  const inOnly = geometry?.goodsIn.filter((port) => !port.liquid && !geometry.goodsOut.some((out) => out.x === port.x && out.y === port.y && out.side === port.side)) ?? [];

  const engine = spec?.engine;
  const own = engine && 'gives' in engine ? engine.gives : 0;
  const lines = self ? sources.filter(({ unit, loads, shafts }) => unit === self || shafts.includes(self) || loads.some((load) => load.unit === self)) : [];
  // Two sources can turn the same shaft; each machine on it counts once.
  const users = new Map(lines.flatMap(({ loads }) => loads.map(({ unit, speed: turns }) => [unit, powerNeed(unit.spec.power * turns, unit.ranks)] as const)).reverse());
  const need = own ? 0 : (self && users.get(self)) ?? powerNeed(spec?.power ?? 0, ranks);
  const others = [...users].reduce((sum, [unit, wants]) => (unit !== self && unit.busy ? sum + wants : sum), 0);

  const burnPermille = burnRate(spec?.burnPermille ?? 1, ranks);
  const burnTicks = (kind: string) => fuelBurnTicks(kind) * WORK_PER_TICK / burnPermille;
  const leftTicks = machine.burning && spec ? machine.burning.left / burnPermille : 0;
  const lastsTicks = leftTicks + machine.fuel.reduce((sum, { kind, count }) => sum + count * burnTicks(kind), 0);

  const parts = Array<number>(MADE_PARTS).fill(0);
  if (machine.made) {
    const passed = Math.max(0, Math.floor(now / MADE_PART_TICKS) - machine.made.part);
    machine.made.counts.forEach((count, i) => { if (i >= passed) parts[i - passed] = count; });
  }
  return {
    id, kind: machine.kind, type: engine?.type ?? null,
    name: spec?.definition.displayName ?? machine.kind,
    description: spec?.definition.description ?? '',
    state: machine.state,
    missing: machine.state === 'needs_input' && spec ? missingFor(machine, spec) : [],
    enabled: machine.enabled,
    recipe: recipe ? recipeView(recipe) : null,
    chosen: machine.recipe,
    recipes: spec?.processes.map(recipeView) ?? [],
    turns: engine?.type === 'process' && engine.strokeTicks !== undefined && recipe
      ? Math.ceil(recipe.ticks * WORK_PER_TICK / strokeWork(engine.strokeTicks * WORK_PER_TICK, ranks)) : null,
    work: recipe && machine.progress > 0 ? {
      done: machine.progress / WORK_PER_TICK / (permille / 1000) / speed,
      endTick: self && self.rate > 0
        ? works.tick + STEP_TICKS * Math.ceil((recipe.ticks * WORK_PER_TICK - machine.progress) / self.rate) : null,
    } : null,
    inputs: store ? [] : goods(recipe?.inputs ?? [], machine.input, spec?.room.input ?? 0, spec?.tank.input ?? 0, from),
    // What a boiler boils stays in it and is told on its own (`boils`).
    outputs: store ? goods([], machine.input.filter(({ kind }) => kind !== spec.boils), room, room, to) : goods(recipe?.outputs ?? [], machine.output, spec?.room.output ?? 0, spec?.tank.output ?? 0, to),
    ...all,
    room: Math.max(0, room - total(machine.input)),
    freeInputs: free(inOnly),
    freeOutputs: free(geometry?.goodsOut.filter(({ liquid }) => !liquid) ?? [], machine.end),
    power: spec && (spec.power > 0 || own > 0 || engine?.type === 'shaft') ? {
      need, has: machine.power,
      gives: lines.reduce((sum, line) => (line.ready ? sum + line.gives / 1000 : sum), 0),
      others,
      sources: lines.map(({ unit, ready, gives: most }) => ({ ...link(() => !ready || unit.m.state === 'no_water')(unit), gives: most / 1000 })),
      users: [...users].map(([unit, wants]) => ({ id: unit.m.id, kind: unit.m.kind, name: unit.spec.definition.displayName, need: wants })),
    } : null,
    pick: engine?.type === 'belt' && engine.sorts ? (machine.pick ?? []).map((told) => {
      const kind = catalogue.sample(told);
      return { told, kind, group: told.startsWith('tag:') ? catalogue.groupOf(kind)?.name ?? told.slice(4) : null };
    }) : null,
    liquid: machine.liquid ?? (store ? machine.input.find(({ kind }) => catalogue.liquid(kind))?.kind : undefined) ?? null,
    pipes: engine?.type === 'pipe' || (store && (spec?.tank.input ?? 0) > 0 && spec?.room.input === 0),
    ...(spec?.boils === undefined ? {} : { boils: { kind: spec.boils, stock: countOf(machine.input, spec.boils), room: spec.tank.input, links: from(spec.boils) } }),
    charge: engine?.type === 'jar' || engine?.type === 'hand_crank' ? { leftTicks: (machine.burning?.left ?? 0) / WORK_PER_TICK, totalTicks: engine.holdsTicks } : null,
    fuel: spec?.burns.length ? {
      burning: machine.burning && { kind: machine.burning.kind, leftTicks, totalTicks: burnTicks(machine.burning.kind) },
      stock: machine.fuel.map(({ kind, count }) => ({ kind, count })),
      room: spec.room.fuel, accepts: spec.burns, lastsTicks,
      forUnits: recipe && !byHand(spec) ? Math.floor(lastsTicks / unitTicks(recipe)) : null,
      links: from(...spec.burns),
    } : null,
    production: {
      perMinute: engine?.type === 'belt' ? beltRate(MINUTE_TICKS, ranks) * speed / engine.travelTicks : recipe && spec && !byHand(spec) ? recipe.made * MINUTE_TICKS / unitTicks(recipe) : 0,
      lastMinute: parts.reduce((sum, count) => sum + count, 0),
      parts,
    },
  };
}
