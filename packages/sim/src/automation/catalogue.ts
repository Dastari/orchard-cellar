import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { processInputs, type ItemQuantity } from '../content/definitions.js';
import type { MachineContentDefinition, MachineEngine, MachineSide, MachineSpan, MachineStore } from '../content/machine-definition.js';
import type { ContentRegistry } from '../content/registry.js';
import { directions, type Direction, type Stack } from './model.js';

/** A footprint tile, turned the way the machine faces. */
export interface SpecCell { readonly x: number; readonly y: number; readonly water: boolean }
/** A side of a footprint tile, turned the way the machine faces. */
export interface SpecPort { readonly x: number; readonly y: number; readonly side: Direction; readonly liquid?: true }
export interface SpecFacing {
  readonly cells: readonly SpecCell[];
  readonly goodsIn: readonly SpecPort[];
  readonly goodsOut: readonly SpecPort[];
  readonly shaftIn: readonly SpecPort[];
  readonly shaftOut: readonly SpecPort[];
}
export interface SpecProcess {
  /** `process:saw_planks` */
  readonly id: string;
  readonly inputs: readonly Stack[];
  readonly outputs: readonly Stack[];
  /** Pieces one go makes. */
  readonly made: number;
  readonly ticks: number;
}
/** One machine row, ready for the simulation. Item kinds are bare slugs. */
export interface MachineSpec {
  readonly kind: string;
  readonly definition: MachineContentDefinition;
  readonly engine: MachineEngine;
  readonly facings: readonly Direction[];
  readonly at: Readonly<Record<Direction, SpecFacing>>;
  /** Paid to place it and given back when it is taken down. */
  readonly cost: readonly Stack[];
  readonly room: Readonly<Record<MachineStore['role'], number>>;
  /** The same for what comes and goes through pipes. */
  readonly tank: Readonly<Record<MachineStore['role'], number>>;
  /** What a boiler takes from a pipe. */
  readonly boils?: string;
  /** The default process first, then by id. Empty unless the engine runs processes. */
  readonly processes: readonly SpecProcess[];
  readonly power: number;
  readonly burns: readonly string[];
  readonly burnPermille: number;
  readonly throughShaft: boolean;
  /** It has a second foot. `cost` is paid for every `tiles` begun. `up`: the first one stands below the cliff. */
  readonly span?: { readonly kind: MachineSpan['kind']; readonly up: boolean; readonly reach: number; readonly tiles: number; readonly cost: readonly Stack[] };
}

export interface MachineCatalogue {
  readonly machines: ReadonlyMap<string, MachineSpec>;
  /** What the build list offers, in its order. */
  readonly offered: readonly MachineSpec[];
  /** The pieces a dragged run of belts is laid with. */
  readonly belts: { readonly straight: string | null; readonly corner: string | null };
  /** Longest absence, in authority ticks, that a workshop makes up for. */
  readonly awayTicks: number;
  /** Whether belts and stores take this kind: any item that stacks and may be put down. */
  carries(kind: string): boolean;
  /** Whether this kind only goes through pipes. */
  liquid(kind: string): boolean;
  /** Whether a kind is what a sorter was told: the kind itself, or `tag:` and one of its tags. */
  sorted(kind: string, pick: readonly string[]): boolean;
  /** The tag of the goods a kind belongs with, such as every metal, and its name. */
  groupOf(kind: string): { readonly tag: string; readonly name: string } | null;
  /** A kind that stands for what a sorter was told, to show it. */
  sample(told: string): string;
  itemName(kind: string): string;
}
/** The groups a sorter offers, the closest first. */
const GROUPS: Readonly<Record<string, string>> = {
  'goods.packed': 'packed goods', 'material.ore': 'ore', 'material.ore_piece': 'ore pieces', 'material.gem': 'gems', 'material.gem_dust': 'gem dust', 'material.bar': 'bars',
  'material.metal': 'metal', 'material.metalwork': 'metal parts', 'material.wood': 'wood', 'material.stone': 'stone', 'material.earth': 'earth', 'material.glass': 'glass',
  'material.crystal': 'crystals', 'material.herb': 'herbs', 'material.fiber': 'fibre', 'material.textile': 'cloth and rope', 'material.animal': 'animal goods',
  'item.seed': 'seeds', 'item.crop': 'crops', 'item.food': 'food', 'item.tool': 'tools',
};

/** The tag of an item that only goes through pipes. */
export const LIQUID = 'material.liquid';
const slug = (id: string) => id.slice(id.indexOf(':') + 1);
const stacks = (entries: readonly ItemQuantity[]): readonly Stack[] =>
  entries.map(({ item, count }) => ({ kind: slug(item), count }));

function turn({ x, y }: { readonly x: number; readonly y: number }, turns: number) {
  for (let i = 0; i < turns; i++) [x, y] = [-y, x];
  return { x: x + 0, y: y + 0 };
}
function facing(definition: MachineContentDefinition, direction: Direction): SpecFacing {
  const turns = (directions.indexOf(direction) + 3) % 4; // rows are written facing east
  const side = (s: MachineSide) => directions[(directions.indexOf(s) + turns) % 4]!;
  const ports = (list: readonly { readonly x: number; readonly y: number; readonly side: MachineSide; readonly flow: string; readonly medium?: string }[], flow: string) =>
    list.filter((port) => port.flow === flow).map((port): SpecPort => ({ ...turn(port, turns), side: side(port.side), ...(port.medium === 'liquid' ? { liquid: true } : {}) }));
  const goods = definition.ports;
  return {
    cells: definition.footprint.map((cell) => ({ ...turn(cell, turns), water: cell.ground === 'water' })),
    goodsIn: ports(goods, 'in'), goodsOut: ports(goods, 'out'),
    shaftIn: ports(definition.shaft?.ports ?? [], 'in'), shaftOut: ports(definition.shaft?.ports ?? [], 'out'),
  };
}

function specFor(definition: MachineContentDefinition, registry: ContentRegistry): MachineSpec {
  const { engine, span } = definition;
  const room = (role: MachineStore['role'], medium: MachineStore['medium'] = 'item') =>
    definition.stores.find((store) => store.role === role && store.medium === medium)?.room ?? 0;
  const processes = engine.type === 'pump' ? [{ id: `process:${slug(definition.id)}`, inputs: [], outputs: [{ kind: slug(engine.makes), count: 1 }], made: 1, ticks: engine.ticksPerUnit }] : engine.type !== 'process' ? [] : [...registry.processes.values()]
    .filter((process) => process.retired !== true && process.stationTag === engine.stationTag)
    .sort((a, b) => Number(b.id === engine.defaultProcess) - Number(a.id === engine.defaultProcess) || (a.id < b.id ? -1 : 1))
    .map((process): SpecProcess => ({
      id: process.id, inputs: stacks(processInputs(process)), outputs: stacks(process.outputs),
      made: process.outputs.reduce((sum, { count }) => sum + count, 0), ticks: process.ticksPerUnit,
    }));
  return {
    kind: slug(definition.id), definition, engine,
    facings: definition.facings ?? directions,
    at: Object.fromEntries(directions.map((d) => [d, facing(definition, d)])) as Record<Direction, SpecFacing>,
    cost: definition.item === undefined ? stacks(definition.cost ?? []) : [{ kind: slug(definition.item), count: 1 }],
    room: { input: room('input'), output: room('output'), fuel: room('fuel') },
    tank: { input: room('input', 'liquid'), output: room('output', 'liquid'), fuel: 0 },
    ...(engine.type === 'boiler' && engine.boils !== undefined ? { boils: slug(engine.boils) } : {}),
    processes, power: definition.power?.need ?? 0,
    burns: definition.fuel?.accepts.map(slug) ?? [], burnPermille: definition.fuel?.burnPermille ?? 0,
    throughShaft: definition.shaft?.through === true,
    ...(span ? { span: { kind: span.kind, up: span.up === true, reach: span.reach, tiles: span.cost?.tiles ?? 1, cost: stacks(span.cost?.items ?? []) } } : {}),
  };
}

function awayHours(registry: ContentRegistry) {
  const row = registry.balances.get('balance:workshop_away_hours');
  const hours = row && 'value' in row ? row.value : undefined;
  return typeof hours === 'number' && hours > 0 ? hours : 24;
}
function compile(registry: ContentRegistry): MachineCatalogue {
  const machines = new Map([...registry.machines.values()].map((definition) => {
    const spec = specFor(definition, registry);
    return [spec.kind, spec] as const;
  }));
  const live = [...machines.values()].filter(({ definition }) => definition.retired !== true);
  const run = (piece: 'straight' | 'corner') =>
    live.find(({ engine }) => engine.type === 'belt' && engine.run === piece)?.kind ?? null;
  return {
    machines,
    offered: live.filter(({ definition }) => definition.hidden !== true)
      .sort((a, b) => a.definition.order - b.definition.order || (a.kind < b.kind ? -1 : 1)),
    awayTicks: awayHours(registry) * 72_000,
    belts: { straight: run('straight'), corner: run('corner') },
    carries(kind) {
      const item = registry.items.get(`item:${kind}`);
      return item !== undefined && item.maxStack > 1 && item.droppable !== false && item.durability === undefined && !item.tags.includes(LIQUID);
    },
    liquid: (kind) => registry.items.get(`item:${kind}`)?.tags.includes(LIQUID) === true,
    sorted: (kind, pick) => pick.some((told) => (told.startsWith('tag:') ? registry.items.get(`item:${kind}`)?.tags.includes(told.slice(4)) === true : told === kind)),
    groupOf(kind) {
      const tags = registry.items.get(`item:${kind}`)?.tags ?? [], tag = Object.keys(GROUPS).find((name) => tags.includes(name));
      return tag === undefined ? null : { tag, name: GROUPS[tag]! };
    },
    sample: (told) => (told.startsWith('tag:') ? slug([...registry.items.values()].find(({ tags }) => tags.includes(told.slice(4)))?.id ?? told) : told),
    itemName: (kind) => registry.items.get(`item:${kind}`)?.displayName ?? kind,
  };
}

const compiled = new WeakMap<ContentRegistry, MachineCatalogue>();
/**
 * The machines of the active content. Content that was published before machine rows existed has none; until rows
 * are published over it, the ones that ship with the game apply, so that a standing workshop never stops.
 */
export function machineCatalogue(registry: ContentRegistry): MachineCatalogue {
  const known = compiled.get(registry);
  if (known !== undefined) return known;
  const catalogue = registry.machines.size > 0 ? compile(registry) : bootstrapMachineCatalogue();
  compiled.set(registry, catalogue);
  return catalogue;
}
let bootstrap: MachineCatalogue | undefined;
/** The machines that ship with the game. For tests and tools; the server and the client use the active content. */
export function bootstrapMachineCatalogue(): MachineCatalogue {
  return bootstrap ??= compile(bootstrapContentRegistry());
}
