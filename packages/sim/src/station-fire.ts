import type { ProcessContentDefinition } from './content/definitions.js';
import type { ItemStack } from './item-containers.js';

/**
 * Fuel for furnaces and campfires (wiki: Roadmap/Interface and Character Camp, "Machine windows").
 *
 * Everything here is a pure calculation over authority ticks (20 a second). The server settles a fire only when
 * somebody touches it; the client runs the same functions to draw the bars between two server answers.
 */

/** How long one piece burns, in authority ticks. The only place burn times are written down. */
export const FUEL_BURN_TICKS: Readonly<Record<string, number>> = Object.freeze({
  plank: 3_000, // 2 min 30 s
  wood: 6_000, // 5 min
  coal: 12_000, // 10 min
});

/** Burn time of one piece. Any other item a recipe accepts as fuel burns like a plank. */
export function fuelBurnTicks(itemKind: string): number {
  return Object.hasOwn(FUEL_BURN_TICKS, itemKind) ? FUEL_BURN_TICKS[itemKind]! : FUEL_BURN_TICKS.plank!;
}

/** The piece a campfire starts with: part of the wood it was built from. */
export const CAMPFIRE_RESERVE_KIND = 'wood';

/**
 * Why a station is or is not working. Exactly one holds at any time.
 * - `working`: making something; the burning piece runs down.
 * - `embers`: nothing to make; the burning piece keeps its remaining time.
 * - `needs_input`: nothing to make and nothing burning.
 * - `no_fuel`: there is something to make, but nothing left to burn. Work already done is kept.
 * - `output_full`: there is something to make, but no room for the result. The burning piece keeps its time.
 * - `unlit`: a campfire somebody put out. Work and fuel are kept until it is lit again.
 */
export type StationFireStatus = 'working' | 'embers' | 'needs_input' | 'no_fuel' | 'output_full' | 'unlit';

/** What the server stores for one fire. All durations are as of `anchorTick`. */
export interface StationFireState {
  /** The piece that burns (or lies as embers); null when nothing burns. */
  readonly burningKind: string | null;
  /** Burn time left in that piece. */
  readonly burnTicksLeft: number;
  /** The input the current unit is made from; null when no work is on. */
  readonly workKind: string | null;
  /** Work already done on the current unit. */
  readonly workTicks: number;
  /** True while time runs, both for the work and for the burning piece. */
  readonly working: boolean;
  readonly anchorTick: bigint;
}

/** One fire as a window needs it, worked out for one moment (`atTick`). Ticks are authority ticks, 20 a second. */
export interface StationFireView {
  /** Id of the station's `world_placeable` row. */
  readonly stationId: bigint;
  readonly kind: 'furnace' | 'campfire';
  /** The moment every other field describes. */
  readonly atTick: bigint;
  readonly status: StationFireStatus;
  /** The recipe for what is in the input slot, also while the work waits; null without a usable input. */
  readonly recipe: {
    /** Process definition id, such as `process:smelt_iron_ore`. */
    readonly id: string;
    readonly inputKind: string;
    /** Input pieces used for one unit. */
    readonly inputCount: number;
    readonly outputKind: string;
    /** Pieces made by one unit. */
    readonly outputCount: number;
    /** Time for one unit. */
    readonly unitTicks: number;
  } | null;
  readonly work: {
    /** Work done on the current unit, 0 to `recipe.unitTicks`. Kept while the work waits. */
    readonly doneTicks: number;
    /** When the current unit started, moved on by any pause so that `now - startTick` is the work done. Null while it waits. */
    readonly startTick: bigint | null;
    /** When the current unit is done. Null while it waits, and when the fuel runs out before. */
    readonly endTick: bigint | null;
    /** When the station stops by itself: fuel, input or room runs out. Null while it waits. */
    readonly stopTick: bigint | null;
    /** Whole units that can still be made with the input, the room and the fuel there now, counting the current one. */
    readonly unitsPossible: number;
  };
  /** The piece that burns, or lies as embers when `status` is not `working`; null when nothing burns. */
  readonly burning: {
    readonly itemKind: string;
    /** Full burn time of the piece, for the length of the bar. */
    readonly totalTicks: number;
    /** Burn time left at `atTick`. */
    readonly leftTicks: number;
    /** When the piece is burnt up if the work goes on. Null as embers: then `leftTicks` does not run down. */
    readonly endTick: bigint | null;
  } | null;
  /** Unburnt pieces waiting in the fuel slot. Only these can be taken back. */
  readonly fuel: ItemStack | null;
  /** Units the burning piece and the waiting pieces are enough for ("Enough for 8 bars"). */
  readonly fuelForUnits: number;
  readonly input: ItemStack | null;
  readonly output: ItemStack | null;
  /** Container slots to move items to and from. */
  readonly slots: { readonly input: number; readonly fuel: number; readonly output: number };
}

/** Everything the calculation needs to know about a station besides its slots. */
export interface StationFireRules {
  readonly kind: 'furnace' | 'campfire';
  /** Every active recipe of the station. */
  readonly definitions: readonly ProcessContentDefinition[];
  readonly inputSlot: number;
  readonly fuelSlot: number;
  readonly outputSlots: readonly number[];
  readonly maxStackForItem: (itemKind: string) => number | null;
  /** Most units one settlement hands out; the rest follows with the next one. */
  readonly catchUpCap?: number;
}
