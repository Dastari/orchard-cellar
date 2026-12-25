import type { ItemDefinitionId, ItemQuantity, ProcessDefinitionId } from './definitions.js';
import { ContentParseError } from './parse-contract.js';

/**
 * Machines of the workshop (wiki: Roadmap/Supply Chain, step S2). One `machine` row says everything the simulation
 * knows about a machine: the tiles it stands on, where belts and shafts meet it, what it holds, what it needs and
 * which station's processes it runs. The simulation knows only the engine types below, never a machine by name.
 *
 * Everything with a direction is written for a machine that faces east; the simulation turns it.
 * Tiles count from the first footprint tile, x to the east and y to the south.
 */
export type MachineDefinitionId = `machine:${string}`;
export type MachineSide = 'north' | 'east' | 'south' | 'west';
export const MACHINE_SIDES = ['north', 'east', 'south', 'west'] as const satisfies readonly MachineSide[];

/** What a store holds, or a port passes. A liquid is an item with the tag `material.liquid`; it only goes through pipes. */
export type MachineMedium = 'item' | 'liquid';

export interface MachineCell {
  readonly x: number;
  readonly y: number;
  readonly ground: 'floor' | 'water';
}

/** Where a belt (or later a pipe) meets the machine: the side of one of its tiles. */
export interface MachinePort {
  readonly side: MachineSide;
  readonly x: number;
  readonly y: number;
  readonly flow: 'in' | 'out';
  readonly medium: MachineMedium;
}

export interface MachineShaftPort {
  readonly side: MachineSide;
  readonly x: number;
  readonly y: number;
  readonly flow: 'in' | 'out';
}

export interface MachineStore {
  readonly role: 'input' | 'output' | 'fuel';
  readonly medium: MachineMedium;
  /** Pieces of one kind the store holds (for the output: all kinds together). */
  readonly room: number;
}

export type MachineEngine =
  | {
    /** Runs every process of one station. */
    readonly type: 'process';
    readonly stationTag: string;
    /** 1000 makes a process take exactly its `ticksPerUnit`. */
    readonly speedPermille: number;
    /** What it makes when what is in it would do for several processes and nobody chose. */
    readonly defaultProcess?: ProcessDefinitionId;
    /** Worked by hand: how much of a process one stroke does. Such a machine never runs by itself. */
    readonly strokeTicks?: number;
  }
  | {
    /** Carries one piece on each tile from its in-ports to its out-ports. Several out-ports take turns. */
    readonly type: 'belt';
    readonly travelTicks: number;
    /** Several in-ports take turns. */
    readonly takeTurns?: boolean;
    /** Sends what somebody chose to its first out-port, and everything else to the others. */
    readonly sorts?: boolean;
    /** An arm: it also takes goods out of the machine behind it, and only what the one in front has room for. */
    readonly grabs?: boolean;
    /** The piece a dragged run of belts is laid with. */
    readonly run?: 'straight' | 'corner';
  }
  | {
    /** Holds goods of every kind. */
    readonly type: 'store';
    /** Puts what it holds on its out-port. */
    readonly passesOn?: boolean;
    /** Loads or unloads a freight car that stops beside it. */
    readonly freight?: 'load' | 'unload';
  }
  | {
    /** Passes turning power on to its out-ports, this many times as fast. */
    readonly type: 'shaft';
    readonly speed: number;
    /** The most turning power that passes through it at once. Left out, it carries everything. */
    readonly carries?: number;
    /** Shows how much of the power on its line is used. */
    readonly gauge?: boolean;
  }
  | {
    /** Turned by the water tiles of its own footprint. */
    readonly type: 'wheel';
    readonly gives: number;
  }
  | {
    /** Turned by the wind: between `least` and `gives`, by the hour (`wind.ts`). */
    readonly type: 'windmill';
    readonly gives: number;
    readonly least: number;
  }
  | {
    /** A horse that walks in a round. Its fuel is its feed; it eats only while something uses the power. */
    readonly type: 'horse_walk';
    readonly gives: number;
  }
  | {
    /** Turned by hand. Every stroke keeps it going for a while. */
    readonly type: 'hand_crank';
    readonly gives: number;
    /** What one stroke does, and the most it stores up, in authority ticks of work. */
    readonly strokeTicks: number;
    readonly holdsTicks: number;
  }
  | {
    /** Lifts a liquid out of the water tiles of its own footprint: one measure after so many ticks. */
    readonly type: 'pump';
    readonly makes: ItemDefinitionId;
    readonly ticksPerUnit: number;
  }
  | {
    /** Joins the liquid ports beside it, and those beside every pipe it touches. A line of more than `longest` pipes carries nothing. */
    readonly type: 'pipe';
    readonly longest: number;
  }
  | {
    /** Burns fuel beside water and drives the steam engine in front of it. */
    readonly type: 'boiler';
    /** What it may also get through a pipe, when no water is beside it. One of it boils away with every piece of fuel. */
    readonly boils?: ItemDefinitionId;
  }
  | {
    /** Turned by the boiler behind it. */
    readonly type: 'steam_engine';
    readonly gives: number;
  }
  | {
    /** Turned by the charge a spell puts into it. The charge only goes down while a machine uses it. */
    readonly type: 'jar';
    readonly gives: number;
    /** The most it holds, in authority ticks of work. */
    readonly holdsTicks: number;
  };

/** A machine that stands in two places. A shaft passes turning power from one to the other, a belt takes goods from the first to the second. */
export interface MachineSpan {
  /**
   * - `rope`: at any angle, over everything. Several ropes between the same two shaft lines carry together.
   * - `trestle`: straight ahead over water, from bank to bank. Nothing else can be built on that water.
   * - `cliff`: from the edge of a cliff to the ground right below it. It faces the side where the ground falls.
   * - `bridge`: straight over one tile, on which a belt, a shaft or a pipe can lie. It is placed in one go and stepped over.
   */
  readonly kind: 'rope' | 'trestle' | 'cliff' | 'bridge';
  /** Cliff, for a belt: its first foot stands below and faces the rock, and it lifts its goods. That takes turning power. */
  readonly up?: boolean;
  /** The furthest it goes, in tiles: for a rope from foot to foot, for a trestle the water between its feet. For a cliff its levels. */
  readonly reach: number;
  /** Paid on top for every so many tiles, or levels of a cliff, begun. */
  readonly cost?: { readonly tiles: number; readonly items: readonly ItemQuantity[] };
}

export interface MachineContentDefinition {
  readonly id: MachineDefinitionId;
  readonly kind: 'machine';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: MachineDefinitionId;
  readonly displayName: string;
  /** One line for its window, such as "Saws logs into planks". */
  readonly description?: string;
  /** Place in the build list, lowest first. */
  readonly order: number;
  /** Not in the build list. For a machine whose materials have no source yet; one that a player holds can be placed. */
  readonly hidden?: boolean;
  /** The item it is placed from, and becomes again when it is taken down. */
  readonly item?: ItemDefinitionId;
  /** Without an item: what is paid to build it on the spot, and given back when it is taken down. */
  readonly cost?: readonly ItemQuantity[];
  /** Directions it can face. Omitted means all four. */
  readonly facings?: readonly MachineSide[];
  /** The first tile is the one that is clicked, `0, 0`, and always floor. */
  readonly footprint: readonly MachineCell[];
  readonly ports: readonly MachinePort[];
  /** Where shafts meet it. */
  readonly shaft?: {
    readonly ports: readonly MachineShaftPort[];
    /** Turning power that enters by one port goes on through the others. */
    readonly through?: boolean;
  };
  readonly stores: readonly MachineStore[];
  /** It has a second foot. For a shaft that is the first one turned round: a port on the west of the first is on the east of the second.
   * A belt takes goods in at its first foot and gives them on at its second. It holds a piece for every tile. */
  readonly span?: MachineSpan;
  readonly engine: MachineEngine;
  /** Turning power it needs to run at its full speed. A belt that lifts goods needs it only while they go on. */
  readonly power?: { readonly need: number };
  readonly fuel?: {
    readonly accepts: readonly ItemDefinitionId[];
    /** How fast a piece burns; 1000 is the burn time every fire uses (see `station-fire.ts`). */
    readonly burnPermille: number;
  };
  /** Asset with the animations idle, run, done, blocked and unpowered, and its small icon. */
  readonly look?: { readonly asset: string; readonly icon: string };
}

const ID = /^[a-z][a-z0-9_]*$/u;
function fail(path: string, message: string): never {
  throw new ContentParseError('invalid_type', path, message);
}
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) return fail(`${path}.${unknown}`, 'unknown field');
  return value as Record<string, unknown>;
}
function list<T>(value: unknown, path: string, parse: (entry: unknown, path: string) => T): readonly T[] {
  if (!Array.isArray(value)) return fail(path, 'expected array');
  return value.map((entry, index) => parse(entry, `${path}[${index}]`));
}
function text(value: unknown, path: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fail(path, 'expected non-empty string');
}
function integer(value: unknown, path: string, minimum: number, maximum = 1_000_000): number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
    ? value as number : fail(path, `expected integer from ${minimum} to ${maximum}`);
}
function choice<T extends string>(value: unknown, path: string, choices: readonly T[]): T {
  return choices.includes(value as T) ? value as T : fail(path, `expected one of ${choices.join(', ')}`);
}
function flag(value: unknown, path: string): boolean {
  return typeof value === 'boolean' ? value : fail(path, 'expected boolean');
}
function reference<T extends string>(value: unknown, path: string, kind: string): T {
  const id = text(value, path), slug = id.slice(kind.length + 1);
  return id.startsWith(`${kind}:`) && ID.test(slug) ? id as T : fail(path, `expected ${kind} id`);
}
/** Adds a field only when the source has it, so that a row keeps exactly the fields it was written with. */
function optional<K extends string, T>(source: Record<string, unknown>, key: K, path: string,
  parse: (value: unknown, path: string) => T): { readonly [P in K]?: T } {
  return source[key] === undefined ? {} : { [key]: parse(source[key], `${path}.${key}`) } as { [P in K]: T };
}
const quantity = (value: unknown, path: string): ItemQuantity => {
  const source = record(value, path, ['item', 'count']);
  return { item: reference(source.item, `${path}.item`, 'item'), count: integer(source.count, `${path}.count`, 1) };
};

function parseEngine(value: unknown, path: string): MachineEngine {
  if (value === null || typeof value !== 'object') return fail(path, 'expected object');
  const type = choice((value as { type?: unknown }).type, `${path}.type`,
    ['process', 'belt', 'store', 'shaft', 'wheel', 'windmill', 'horse_walk', 'hand_crank', 'pump', 'pipe', 'boiler', 'steam_engine', 'jar'] as const);
  const fields = (...names: string[]) => record(value, path, ['type', ...names]);
  switch (type) {
    case 'process': {
      const source = fields('stationTag', 'speedPermille', 'defaultProcess', 'strokeTicks');
      return {
        type, stationTag: text(source.stationTag, `${path}.stationTag`),
        speedPermille: integer(source.speedPermille, `${path}.speedPermille`, 1),
        ...optional(source, 'defaultProcess', path, (v, p) => reference<ProcessDefinitionId>(v, p, 'process')),
        ...optional(source, 'strokeTicks', path, (v, p) => integer(v, p, 1)),
      };
    }
    case 'belt': {
      const source = fields('travelTicks', 'takeTurns', 'sorts', 'grabs', 'run');
      return {
        type, travelTicks: integer(source.travelTicks, `${path}.travelTicks`, 2),
        ...optional(source, 'takeTurns', path, flag), ...optional(source, 'sorts', path, flag), ...optional(source, 'grabs', path, flag),
        ...optional(source, 'run', path, (v, p) => choice(v, p, ['straight', 'corner'] as const)),
      };
    }
    case 'store': {
      const source = fields('passesOn', 'freight');
      return {
        type, ...optional(source, 'passesOn', path, flag),
        ...optional(source, 'freight', path, (v, p) => choice(v, p, ['load', 'unload'] as const)),
      };
    }
    case 'shaft': {
      const source = fields('speed', 'carries', 'gauge');
      return { type, speed: integer(source.speed, `${path}.speed`, 1, 16), ...optional(source, 'carries', path, (v, p) => integer(v, p, 1)), ...optional(source, 'gauge', path, flag) };
    }
    case 'wheel': return { type, gives: integer(fields('gives').gives, `${path}.gives`, 1) };
    case 'windmill': {
      const source = fields('gives', 'least');
      return { type, gives: integer(source.gives, `${path}.gives`, 1), least: integer(source.least, `${path}.least`, 1) };
    }
    case 'horse_walk': return { type, gives: integer(fields('gives').gives, `${path}.gives`, 1) };
    case 'hand_crank': {
      const source = fields('gives', 'strokeTicks', 'holdsTicks');
      return { type, gives: integer(source.gives, `${path}.gives`, 1), strokeTicks: integer(source.strokeTicks, `${path}.strokeTicks`, 2), holdsTicks: integer(source.holdsTicks, `${path}.holdsTicks`, 2) };
    }
    case 'pump': {
      const source = fields('makes', 'ticksPerUnit');
      return { type, makes: reference<ItemDefinitionId>(source.makes, `${path}.makes`, 'item'), ticksPerUnit: integer(source.ticksPerUnit, `${path}.ticksPerUnit`, 2) };
    }
    case 'pipe': return { type, longest: integer(fields('longest').longest, `${path}.longest`, 1, 64) };
    case 'boiler': return { type, ...optional(fields('boils'), 'boils', path, (v, p) => reference<ItemDefinitionId>(v, p, 'item')) };
    case 'steam_engine': return { type, gives: integer(fields('gives').gives, `${path}.gives`, 1) };
    case 'jar': {
      const source = fields('gives', 'holdsTicks');
      return { type, gives: integer(source.gives, `${path}.gives`, 1), holdsTicks: integer(source.holdsTicks, `${path}.holdsTicks`, 2) };
    }
  }
}

function parseCell(value: unknown, path: string, extra: readonly string[]) {
  const source = record(value, path, ['x', 'y', ...extra]);
  return { source, x: integer(source.x, `${path}.x`, -8, 8), y: integer(source.y, `${path}.y`, -8, 8) };
}
function parsePort(value: unknown, path: string, extra: readonly string[]) {
  const { source, x, y } = parseCell(value, path, ['side', 'flow', ...extra]);
  return {
    source,
    port: {
      side: choice(source.side, `${path}.side`, MACHINE_SIDES), x, y,
      flow: choice(source.flow, `${path}.flow`, ['in', 'out'] as const),
    },
  };
}
const medium = (value: unknown, path: string) => choice(value, path, ['item', 'liquid'] as const);

/** Reads one row. `parseContentDefinition` checked id, kind and version before. */
export function parseMachineFields(source: Record<string, unknown>): Omit<MachineContentDefinition,
  'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'displayName', 'description', 'order',
    'hidden', 'item', 'cost', 'facings', 'footprint', 'ports', 'shaft', 'stores', 'span', 'engine', 'power', 'fuel', 'look']);
  const definition = {
    displayName: text(source.displayName, '$.displayName'),
    ...optional(source, 'description', '$', text),
    order: integer(source.order, '$.order', 0),
    ...optional(source, 'hidden', '$', flag),
    ...optional(source, 'item', '$', (v, p) => reference<ItemDefinitionId>(v, p, 'item')),
    ...optional(source, 'cost', '$', (v, p) => list(v, p, quantity)),
    ...optional(source, 'facings', '$', (v, p) => list(v, p, (entry, at) => choice(entry, at, MACHINE_SIDES))),
    footprint: list(source.footprint, '$.footprint', (entry, path): MachineCell => {
      const cell = parseCell(entry, path, ['ground']);
      return { x: cell.x, y: cell.y, ground: choice(cell.source.ground, `${path}.ground`, ['floor', 'water'] as const) };
    }),
    ports: list(source.ports, '$.ports', (entry, path): MachinePort => {
      const { source: raw, port } = parsePort(entry, path, ['medium']);
      return { ...port, medium: medium(raw.medium, `${path}.medium`) };
    }),
    ...optional(source, 'shaft', '$', (value, path) => {
      const shaft = record(value, path, ['ports', 'through']);
      return {
        ports: list(shaft.ports, `${path}.ports`, (entry, at): MachineShaftPort => parsePort(entry, at, []).port),
        ...optional(shaft, 'through', path, flag),
      };
    }),
    stores: list(source.stores, '$.stores', (entry, path): MachineStore => {
      const store = record(entry, path, ['role', 'medium', 'room']);
      return {
        role: choice(store.role, `${path}.role`, ['input', 'output', 'fuel'] as const),
        medium: medium(store.medium, `${path}.medium`), room: integer(store.room, `${path}.room`, 1, 10_000),
      };
    }),
    ...optional(source, 'span', '$', (value, path): MachineSpan => {
      const span = record(value, path, ['kind', 'up', 'reach', 'cost']);
      return {
        kind: choice(span.kind, `${path}.kind`, ['rope', 'trestle', 'cliff', 'bridge'] as const), ...optional(span, 'up', path, flag), reach: integer(span.reach, `${path}.reach`, 1, 64),
        ...optional(span, 'cost', path, (entry, at) => {
          const cost = record(entry, at, ['tiles', 'items']);
          return { tiles: integer(cost.tiles, `${at}.tiles`, 1, 64), items: list(cost.items, `${at}.items`, quantity) };
        }),
      };
    }),
    engine: parseEngine(source.engine, '$.engine'),
    ...optional(source, 'power', '$', (value, path) => (
      { need: integer(record(value, path, ['need']).need, `${path}.need`, 1) })),
    ...optional(source, 'fuel', '$', (value, path) => {
      const fuel = record(value, path, ['accepts', 'burnPermille']);
      return {
        accepts: list(fuel.accepts, `${path}.accepts`, (entry, at) => reference<ItemDefinitionId>(entry, at, 'item')),
        burnPermille: integer(fuel.burnPermille, `${path}.burnPermille`, 1),
      };
    }),
    ...optional(source, 'look', '$', (value, path) => {
      const look = record(value, path, ['asset', 'icon']);
      return { asset: text(look.asset, `${path}.asset`), icon: text(look.icon, `${path}.icon`) };
    }),
  };
  return definition;
}

/** A workshop's row lists every piece on a long belt. */
const LONG_BELT_REACH = 32;

export interface MachineIssue { readonly id: string; readonly path: string; readonly message: string }

interface MachineProcess {
  readonly id: string;
  readonly stationTag: string;
  readonly retired?: boolean;
  readonly input: ItemQuantity;
  readonly moreInputs?: readonly ItemQuantity[];
  readonly outputs: readonly ItemQuantity[];
}

const STEP: Record<MachineSide, readonly [number, number]> = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };

/** Rules that need the whole pack, or more than one field. */
export function machineDefinitionIssues(
  machines: readonly MachineContentDefinition[], processes: readonly MachineProcess[],
): readonly MachineIssue[] {
  const issues: MachineIssue[] = [];
  const live = machines.filter((machine) => machine.retired !== true);
  const active = processes.filter((process) => process.retired !== true);
  for (const machine of live) {
    const add = (path: string, message: string) => issues.push({ id: machine.id, path, message });
    const { engine, footprint, stores } = machine;
    const store = (role: MachineStore['role'], held: MachineMedium = 'item') => stores.find((entry) => entry.role === role && entry.medium === held);
    if ((machine.item === undefined) === ((machine.cost?.length ?? 0) === 0)) {
      add('item', 'a machine is placed from an item or built for a cost, exactly one of them');
    }
    if (machine.facings !== undefined && (machine.facings.length === 0 || new Set(machine.facings).size !== machine.facings.length)) {
      add('facings', 'facings must be different directions, at least one');
    }
    const cells = new Set(footprint.map(({ x, y }) => `${x},${y}`));
    const root = footprint[0];
    if (root === undefined || root.x !== 0 || root.y !== 0 || root.ground !== 'floor') add('footprint', 'the first tile must be 0, 0 on floor');
    if (cells.size !== footprint.length) add('footprint', 'a tile is listed twice');
    const checkPorts = (ports: readonly MachineShaftPort[], path: string) => ports.forEach((port, index) => {
      const [dx, dy] = STEP[port.side];
      if (!cells.has(`${port.x},${port.y}`)) add(`${path}[${index}]`, 'the port is not on a tile of the machine');
      else if (cells.has(`${port.x + dx},${port.y + dy}`)) add(`${path}[${index}]`, 'the port faces another tile of the machine');
      if (ports.some((other, at) => at < index && other.side === port.side && other.x === port.x && other.y === port.y && other.flow === port.flow
        && (other as MachinePort).medium === (port as MachinePort).medium)) {
        add(`${path}[${index}]`, 'the port is listed twice');
      }
    });
    checkPorts(machine.ports, 'ports');
    checkPorts(machine.shaft?.ports ?? [], 'shaft.ports');
    const pipes = (flow: MachinePort['flow']) => machine.ports.some((port) => port.medium === 'liquid' && port.flow === flow);
    if (engine.type !== 'pipe' && (pipes('in') !== (store('input', 'liquid') !== undefined) || engine.type !== 'store' && pipes('out') !== (store('output', 'liquid') !== undefined))) {
      add('ports', 'a store for a liquid needs a port for a pipe, and the other way round');
    }
    if (engine.type === 'belt' && (pipes('in') || pipes('out'))) add('ports', 'a belt carries no liquid');
    if (new Set(stores.map(({ role, medium: held }) => `${role}/${held}`)).size !== stores.length) add('stores', 'two stores have the same role');
    const shaftIn = machine.shaft?.ports.some((port) => port.flow === 'in') === true;
    const shaftOut = machine.shaft?.ports.some((port) => port.flow === 'out') === true;
    const lifts = engine.type === 'belt' && (machine.span?.up === true || engine.grabs === true);
    if (machine.power !== undefined && ((engine.type !== 'process' && engine.type !== 'pump' && !lifts) || !shaftIn)) add('power', 'only a machine that runs processes or lifts goods, and has a shaft port, can need turning power');
    if (machine.shaft?.through === true && machine.power === undefined) add('shaft.through', 'only a machine that uses turning power can pass it on');
    if ((machine.fuel !== undefined) !== (store('fuel') !== undefined)) add('fuel', 'fuel needs a fuel store, and a fuel store needs fuel');
    if (machine.fuel?.accepts.length === 0) add('fuel.accepts', 'names no fuel');
    if (machine.fuel !== undefined && engine.type !== 'process' && engine.type !== 'boiler' && engine.type !== 'horse_walk') add('fuel', 'only processes, boilers and horses take fuel');
    if (machine.span !== undefined) {
      if (footprint.length !== 1) add('span', 'each foot stands on one tile');
      if (engine.type === 'shaft') {
        if (machine.ports.length > 0 || stores.length > 0) add('span', 'a shaft carries turning power only, no goods');
      } else if (engine.type === 'belt') {
        if (machine.span.kind === 'rope') add('span.kind', 'a belt goes over a trestle or a cliff, not over a rope');
        if (lifts && machine.power === undefined) add('power', 'goods only go up a cliff with turning power');
        if (lifts ? shaftOut || machine.shaft?.through === true : machine.shaft !== undefined) add('shaft', 'a belt with two feet carries goods only, no turning power');
        if (machine.ports.some(({ side, flow }) => (side === 'east') !== (flow === 'out'))) add('ports', 'goods come in on the other sides and leave to the east, at the second foot');
        if (engine.run !== undefined) add('engine.run', 'a dragged run of belts is laid with single ones');
        if (machine.span.reach > LONG_BELT_REACH) add('span.reach', `a belt reaches ${LONG_BELT_REACH} tiles at most`);
      } else add('span', 'only a shaft or a belt can stand in two places');
      if (machine.span.kind === 'bridge' && (engine.type !== 'belt' || machine.span.reach !== 1 || machine.ports.some(({ side }) => side === 'north' || side === 'south'))) add('span', 'a bridge is a belt over one tile, with its goods going straight on');
      if (machine.item !== undefined && machine.span.cost !== undefined) add('span.cost', 'a machine placed from an item costs nothing for its length');
      if (machine.span.up !== undefined && (engine.type !== 'belt' || machine.span.kind !== 'cliff')) add('span.up', 'only a belt on a cliff goes one way, up or down');
      if (machine.span.kind !== 'rope' && machine.shaft?.ports.some((port) => port.side === 'east') === true) add('shaft.ports', 'it goes on to the east, where no shaft can meet it');
    }
    const water = footprint.some(({ ground }) => ground === 'water');
    switch (engine.type) {
      case 'process': {
        const runs = active.filter((process) => process.stationTag === engine.stationTag);
        const input = store('input') ?? store('input', 'liquid'), output = store('output') ?? store('output', 'liquid');
        if (runs.length === 0) add('engine.stationTag', `no process belongs to ${engine.stationTag}`);
        if (input === undefined || output === undefined) add('stores', 'a machine that runs processes needs an input and an output store');
        if (engine.defaultProcess !== undefined && !runs.some(({ id }) => id === engine.defaultProcess)) {
          add('engine.defaultProcess', `${engine.defaultProcess} is not a process of this station`);
        }
        if (engine.strokeTicks !== undefined && (machine.power !== undefined || machine.fuel !== undefined)) add('engine.strokeTicks', 'a machine worked by hand needs neither turning power nor fuel');
        if (engine.strokeTicks === undefined && machine.power === undefined && machine.fuel === undefined) add('engine', 'needs turning power, fuel or a hand to run');
        for (const process of runs) {
          if ([process.input, ...(process.moreInputs ?? [])].some(({ count }) => count > (input?.room ?? 0))) add('stores', `the input store cannot hold what ${process.id} needs`);
          if (process.outputs.reduce((sum, { count }) => sum + count, 0) > (output?.room ?? 0)) add('stores', `the output store cannot hold what ${process.id} makes`);
        }
        break;
      }
      case 'belt':
        if (!machine.ports.some(({ flow }) => flow === 'in') || !machine.ports.some(({ flow }) => flow === 'out')) add('ports', 'a belt needs a way in and a way out');
        if (store('input')?.room !== 1) add('stores', 'a belt holds one piece on a tile');
        if (engine.travelTicks % 2 !== 0) add('engine.travelTicks', 'the workshop moves every two ticks; use an even number');
        break;
      case 'store':
        if (store('input') === undefined && store('input', 'liquid') === undefined) add('stores', 'needs an input store');
        if (engine.passesOn === true && !machine.ports.some(({ flow }) => flow === 'out')) add('ports', 'needs a way out');
        break;
      case 'shaft': if (!shaftIn || !shaftOut) add('shaft', 'needs a port where power comes in and one where it goes out'); break;
      case 'wheel':
        if (!shaftOut) add('shaft', 'needs a port where power goes out');
        if (!water) add('footprint', 'needs a tile in water');
        break;
      case 'windmill': case 'hand_crank': if (!shaftOut) add('shaft', 'needs a port where power goes out'); break;
      case 'horse_walk':
        if (!shaftOut) add('shaft', 'needs a port where power goes out');
        if (machine.fuel === undefined) add('fuel', 'a horse eats');
        break;
      case 'pump':
        if (!water) add('footprint', 'needs a tile in water');
        if (machine.power === undefined) add('power', 'a pump is turned');
        if (store('output', 'liquid') === undefined) add('stores', 'needs a store for what it lifts');
        break;
      case 'pipe': if (!pipes('in') || !pipes('out')) add('ports', 'a pipe takes and gives a liquid'); break;
      case 'boiler':
        if (machine.fuel === undefined) add('fuel', 'a boiler burns fuel');
        if ((engine.boils !== undefined) !== pipes('in')) add('engine.boils', 'what a boiler boils comes through a pipe, and a pipe brings what it boils');
        break;
      case 'steam_engine': case 'jar': if (!shaftOut) add('shaft', 'needs a port where power goes out'); break;
    }
  }
  for (const run of ['straight', 'corner'] as const) {
    const pieces = live.filter(({ engine }) => engine.type === 'belt' && engine.run === run);
    if (pieces.length > 1) issues.push({ id: pieces[1]!.id, path: 'engine.run', message: `${pieces[0]!.id} is already the ${run} belt` });
  }
  return issues;
}
