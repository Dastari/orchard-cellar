/**
 * One machine as a window needs it (wiki: Roadmap/Interface and Character Camp, "Machine windows").
 *
 * `machineView` works all of it out from the workshop a client already has and the machine rows in the content, so
 * no extra table or subscription is needed. Item kinds are bare slugs (`iron_bar`), like in containers. Ticks are
 * authority ticks, 20 a second.
 */

/**
 * Why a machine works or stands still. Exactly one holds at any time.
 * - `working`: making something, or carrying or giving power.
 * - `idle`: nothing to do and nothing wrong, such as an empty belt or a shaft nobody uses.
 * - `needs_input`: waits for goods; `missing` names the kinds.
 * - `no_power`: needs turning power and none arrives.
 * - `low_power`: gets less turning power than it needs. It works on, but slower.
 * - `no_fuel`: nothing left to burn.
 * - `no_water`: a boiler or a water wheel without water.
 * - `no_charge`: a storm jar that waits for lightning, or a hand crank that nobody turns.
 * - `output_full`: what it made has nowhere to go. A belt that cannot pass on its load says this too.
 * - `off`: turned off by hand.
 * - `overloaded`: the machines behind this shaft or rope need more than it can carry. They work on, but slower.
 * - `bad_site`: the ground below it changed, or its content row is gone. It keeps everything in it.
 */
export const MACHINE_STATES = [
  'working', 'idle', 'needs_input', 'no_power', 'low_power', 'no_fuel', 'no_water', 'output_full', 'off', 'bad_site', 'no_charge', 'overloaded',
] as const;
export type MachineState = (typeof MACHINE_STATES)[number];

/** What a store, a port or a pipe holds or passes. Every store today holds items; liquids come with pipes and tanks. */
export type Medium = 'item' | 'liquid';

/** The machine at the other end of a belt or pipe. */
export interface MachineLink {
  readonly id: number;
  readonly kind: string;
  readonly name: string;
  /** It cannot give (nothing in it), or cannot take (full), right now. */
  readonly stuck: boolean;
}

export interface MachineGoods {
  readonly kind: string;
  readonly medium: Medium;
  /** Pieces in the machine now. */
  readonly stock: number;
  /** The most the machine holds of this kind. */
  readonly room: number;
  /** Pieces for one go, or made by one go. */
  readonly perUnit: number;
  /** Where belts bring it from, or take it to. Empty without a belt: then it is loaded or emptied by hand. */
  readonly links: readonly MachineLink[];
}

export interface MachineRecipeView {
  /** Process definition id, such as `process:saw_planks`. */
  readonly id: string;
  /** Time for one go at full speed. */
  readonly unitTicks: number;
  readonly outputs: readonly { readonly kind: string; readonly count: number }[];
}

export interface MachineView {
  readonly id: number;
  /** Slug of the machine row, such as `sawmill`. */
  readonly kind: string;
  readonly name: string;
  /** What sort of machine it is. Null when its content row is gone. */
  readonly type: 'process' | 'belt' | 'store' | 'shaft' | 'boiler' | 'steam_engine' | 'wheel' | 'windmill' | 'horse_walk' | 'hand_crank' | 'pump' | 'pipe' | 'jar' | null;
  /** One line about what it does. Empty when the row has none. */
  readonly description: string;
  readonly state: MachineState;
  /** With `needs_input`: the kinds that are missing. */
  readonly missing: readonly string[];
  readonly enabled: boolean;
  /** What it makes now, or would make next. Null for belts, stores, shafts and engines. */
  readonly recipe: MachineRecipeView | null;
  /** The recipe somebody chose; null when the machine goes by what is in it. */
  readonly chosen: string | null;
  /** Every recipe it can run, for "Change". */
  readonly recipes: readonly MachineRecipeView[];
  /** Turns of the crank for one go. Null for a machine that is not worked by hand. */
  readonly turns: number | null;
  /** The unit in work. Null when none is begun. `endTick` is null while it stands still. */
  readonly work: { readonly done: number; readonly endTick: number | null } | null;
  readonly inputs: readonly MachineGoods[];
  readonly outputs: readonly MachineGoods[];
  /** Every machine its belts come from and lead to, whatever they carry now. */
  readonly from: readonly MachineLink[];
  readonly to: readonly MachineLink[];
  /** Pieces it has room for, whatever they are. */
  readonly room: number;
  /** Sides with a free place for a belt. */
  readonly freeInputs: number;
  readonly freeOutputs: number;
  /** Turning power. Null for machines that neither need, give nor carry any. */
  readonly power: {
    /** What it needs at the speed its shaft turns; 0 for a source. */
    readonly need: number;
    readonly has: number;
    /** What the sources on its shaft give together, and what the other machines on it need. */
    readonly gives: number;
    readonly others: number;
    /** Every wheel and engine on this shaft; `stuck` is one that stands still for want of water or fuel. */
    readonly sources: readonly (MachineLink & { readonly gives: number })[];
    /** Every machine that uses this shaft, for "Who uses it". */
    readonly users: readonly { readonly id: number; readonly kind: string; readonly name: string; readonly need: number }[];
  } | null;
  /** Sorter: what goes straight on. Null for everything else. */
  readonly pick: readonly { readonly told: string; /** A kind to show it with. */ readonly kind: string; /** The name of the group, when it was told a whole one. */ readonly group: string | null }[] | null;
  /** What a pipe or a tank carries now. Null when it is empty, and for everything else. */
  readonly liquid: string | null;
  /** Everything in it comes and goes through pipes. */
  readonly pipes: boolean;
  /** A boiler with a pipe: the water it has got through it. */
  readonly boils?: { readonly kind: string; readonly stock: number; readonly room: number; readonly links: readonly MachineLink[] };
  /** What a storm jar still holds, or how long a crank still turns. Null for everything else. */
  readonly charge: { readonly leftTicks: number; readonly totalTicks: number } | null;
  /** Null for machines that burn nothing. */
  readonly fuel: {
    readonly burning: { readonly kind: string; readonly leftTicks: number; readonly totalTicks: number } | null;
    /** Pieces waiting to burn. */
    readonly stock: readonly { readonly kind: string; readonly count: number }[];
    readonly room: number;
    /** Kinds it burns. */
    readonly accepts: readonly string[];
    /** How long the burning piece and the waiting ones last at full work. */
    readonly lastsTicks: number;
    /** Goes that is enough for; null for a boiler. */
    readonly forUnits: number | null;
    readonly links: readonly MachineLink[];
  } | null;
  readonly production: {
    /** Pieces a minute at full speed, all products together (for a belt: pieces it can carry). */
    readonly perMinute: number;
    /** Pieces made, or carried, in the last minute. */
    readonly lastMinute: number;
    /** The same minute in ten parts of six seconds, oldest first. */
    readonly parts: readonly number[];
  };
}
