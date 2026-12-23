import { processInputs, type ProcessContentDefinition } from './content/definitions.js';
import type { FireRates } from './industry-skills.js';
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
  /** Rates it runs at (Bellows, Thrifty Stoker), in thousandths; left out for 1000. All durations here are at these rates. */
  readonly speedPermille?: number;
  readonly fuelPermille?: number;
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
    /** What else goes into one unit, each in a place of its own (the tin of the Crucible). */
    readonly more?: readonly { readonly itemKind: string; readonly count: number; readonly slot: number; readonly held: ItemStack | null }[];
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
  /** The place whose content decides the recipe. */
  readonly inputSlot: number;
  /** The places of the other inputs, in the order the recipes name them. */
  readonly moreInputSlots?: readonly number[];
  readonly fuelSlot: number;
  readonly outputSlots: readonly number[];
  readonly maxStackForItem: (itemKind: string) => number | null;
  /** Most units one settlement hands out; the rest follows with the next one. */
  readonly catchUpCap?: number;
  /** Rates the fire goes on with from this settlement. Time already passed counts at the stored ones. Only the server
   * gives them; a window shows the stored ones. */
  readonly rates?: FireRates;
  /** Of so many finished units, how many used no input (Clean Pour). */
  readonly freeUnits?: (definition: ProcessContentDefinition, completed: number) => number;
}

export interface StationFireInput {
  readonly slots: readonly (ItemStack | null)[];
  /** Null for a station that has not been settled since fuel times exist. */
  readonly fire: StationFireState | null;
  /** The old start tick of the work, the only thing an old station knows about its progress. */
  readonly startTick: bigint | undefined;
  /** False only for a campfire that was put out. */
  readonly lit: boolean;
}

export interface SettledStationFire {
  readonly slots: readonly (ItemStack | null)[];
  /** The same object as before when nothing has to be stored. */
  readonly fire: StationFireState;
  readonly status: StationFireStatus;
  /** `now - startTick` is the work done on the current unit; undefined while the work waits. */
  readonly startTick: bigint | undefined;
  readonly completed: number;
  readonly completedInputKind: string | null;
}

const slug = (id: string): string => id.startsWith('item:') ? id.slice('item:'.length) : id;

function recipeFor(rules: StationFireRules, input: ItemStack | null): ProcessContentDefinition | undefined {
  return input === null || input.quantity <= 0 ? undefined : rules.definitions.find((definition) => (
    slug(definition.input.item) === input.itemKind
    && definition.input.count > 0 && definition.outputs.length > 0
    && definition.ticksPerUnit > 0 && definition.outputs.length <= rules.outputSlots.length
    && (definition.moreInputs?.length ?? 0) <= (rules.moreInputSlots?.length ?? 0)
  ));
}

/** What one unit uses up, place by place. */
function needsOf(rules: StationFireRules, definition: ProcessContentDefinition): readonly { slot: number; itemKind: string; count: number }[] {
  return processInputs(definition).map(({ item, count }, index) => ({
    slot: index === 0 ? rules.inputSlot : rules.moreInputSlots![index - 1]!, itemKind: slug(item), count }));
}

const ratesOf = (fire: StationFireState | null): FireRates => (
  { speedPermille: fire?.speedPermille ?? 1000, fuelPermille: fire?.fuelPermille ?? 1000 });
const unitTicksAt = (definition: ProcessContentDefinition, { speedPermille }: FireRates): number =>
  Math.max(1, Math.ceil(definition.ticksPerUnit * 1000 / speedPermille));
const burnTicksAt = (itemKind: string, { fuelPermille }: FireRates): number =>
  Math.floor(fuelBurnTicks(itemKind) * fuelPermille / 1000);

function inputUnits(rules: StationFireRules, definition: ProcessContentDefinition, slots: readonly (ItemStack | null)[]): number {
  return Math.min(...needsOf(rules, definition).map(({ slot, itemKind, count }) =>
    slots[slot]?.itemKind === itemKind ? Math.floor(slots[slot].quantity / count) : 0));
}

function outputUnits(rules: StationFireRules, definition: ProcessContentDefinition, slots: readonly (ItemStack | null)[]): number {
  return Math.min(...definition.outputs.map((output, index) => {
    const stack = slots[rules.outputSlots[index]!] ?? null, kind = slug(output.item);
    if (stack !== null && stack.itemKind !== kind) return 0;
    return Math.max(0, Math.floor(((rules.maxStackForItem(kind) ?? 0) - (stack?.quantity ?? 0)) / output.count));
  }));
}

/** Burn time of the pieces in the fuel slot, as this recipe can use them. */
function waitingFuel(definition: ProcessContentDefinition, stack: ItemStack | null, rates: FireRates): { pieces: number; perPiece: number } {
  const usable = stack !== null && stack.quantity > 0
    && definition.fuelPolicy?.acceptedItems.some((id) => slug(id) === stack.itemKind) === true;
  return usable ? { pieces: stack.quantity, perPiece: burnTicksAt(stack.itemKind, rates) } : { pieces: 0, perPiece: 0 };
}

/** The fire of a newly placed station. A campfire starts with one piece of the wood it was built from. */
export function newStationFire(kind: 'furnace' | 'campfire', atTick: bigint, withReserve = kind === 'campfire'): StationFireState {
  return {
    burningKind: withReserve ? CAMPFIRE_RESERVE_KIND : null,
    burnTicksLeft: withReserve ? fuelBurnTicks(CAMPFIRE_RESERVE_KIND) : 0,
    workKind: null, workTicks: 0, working: false, anchorTick: atTick,
  };
}

/** True until the piece a campfire was built with starts to burn. */
export function campfireReserveUntouched(fire: StationFireState | null): boolean {
  return fire === null || (fire.burningKind === CAMPFIRE_RESERVE_KIND
    && fire.burnTicksLeft >= burnTicksAt(CAMPFIRE_RESERVE_KIND, ratesOf(fire)));
}

/**
 * A station from before fuel times. A campfire gets a reserve that lasts for all the food already on it, and at least
 * one piece of wood. A furnace in the middle of a bar keeps the old rule for that bar: one piece, whatever it is, is
 * enough to finish it.
 */
function adoptOldStation(rules: StationFireRules, state: StationFireInput, now: bigint): {
  fire: StationFireState; usedPieces: number;
} {
  const input = state.slots[rules.inputSlot] ?? null, definition = recipeFor(rules, input);
  const started = state.startTick !== undefined && definition !== undefined && state.lit;
  const work = started
    ? { workKind: input!.itemKind, workTicks: 0, working: true, anchorTick: state.startTick! }
    : { workKind: null, workTicks: 0, working: false, anchorTick: now };
  if (rules.kind === 'campfire') {
    const meal = definition === undefined ? 0 : inputUnits(rules, definition, state.slots) * definition.ticksPerUnit;
    return { fire: { ...newStationFire('campfire', now), ...work,
      burnTicksLeft: Math.max(fuelBurnTicks(CAMPFIRE_RESERVE_KIND), meal) }, usedPieces: 0 };
  }
  const stack = state.slots[rules.fuelSlot] ?? null;
  const fuel = definition === undefined ? { pieces: 0, perPiece: 0 } : waitingFuel(definition, stack, ratesOf(null));
  if (!started || fuel.pieces === 0) {
    return { fire: { ...newStationFire('furnace', now), ...work, working: started && definition.fuelPolicy === undefined }, usedPieces: 0 };
  }
  return { fire: { burningKind: stack!.itemKind, burnTicksLeft: Math.max(fuel.perPiece, definition.ticksPerUnit), ...work }, usedPieces: 1 };
}

function take(stack: ItemStack | null, quantity: number): ItemStack | null {
  return stack === null || stack.quantity <= quantity ? null : { ...stack, quantity: stack.quantity - quantity };
}

function sameFire(left: StationFireState, right: StationFireState): boolean {
  return left.burningKind === right.burningKind && left.burnTicksLeft === right.burnTicksLeft
    && left.workKind === right.workKind && left.workTicks === right.workTicks && left.working === right.working;
}

/** Why the station works or waits, for contents and fuel that are up to date. */
function statusFor(
  rules: StationFireRules, lit: boolean, slots: readonly (ItemStack | null)[], burnTicksLeft: number,
): StationFireStatus {
  if (!lit) return 'unlit';
  const input = slots[rules.inputSlot] ?? null, definition = recipeFor(rules, input);
  if (definition === undefined || inputUnits(rules, definition, slots) === 0) return burnTicksLeft > 0 ? 'embers' : 'needs_input';
  if (outputUnits(rules, definition, slots) === 0) return 'output_full';
  return definition.fuelPolicy !== undefined && burnTicksLeft <= 0 ? 'no_fuel' : 'working';
}

/**
 * Brings a fire up to `now`: hands out what was made, uses up what was burnt and lights the next piece. The cost does
 * not depend on how long nobody looked. Nothing burns while nothing can be made.
 */
export function settleStationFire(rules: StationFireRules, state: StationFireInput, now: bigint): SettledStationFire {
  const settled = settleAtStoredRates(rules, state, now);
  const { rates } = rules, held = ratesOf(settled.fire);
  if (rates === undefined || (rates.speedPermille === held.speedPermille && rates.fuelPermille === held.fuelPermille)) return settled;
  const { fire } = settled;
  const ran = fire.working && now > fire.anchorTick ? Number(now - fire.anchorTick) : 0;
  const definition = recipeFor(rules, settled.slots[rules.inputSlot] ?? null);
  const unit = definition === undefined ? 0 : unitTicksAt(definition, held);
  // More to hand out first (the catch-up cap): the new rates wait for the next settlement.
  if (ran > 0 && (ran >= unit - fire.workTicks || (fire.burningKind !== null && ran >= fire.burnTicksLeft))) return settled;
  const next: StationFireState = {
    ...fire, anchorTick: now,
    workTicks: Math.floor((fire.workTicks + ran) * held.speedPermille / rates.speedPermille),
    burnTicksLeft: fire.burningKind === null ? 0 : Math.max(1, Math.round((fire.burnTicksLeft - ran) * rates.fuelPermille / held.fuelPermille)),
    speedPermille: rates.speedPermille, fuelPermille: rates.fuelPermille,
  };
  return { ...settled, fire: next, startTick: startOf(next) };
}

function settleAtStoredRates(rules: StationFireRules, state: StationFireInput, now: bigint): SettledStationFire {
  const rates = ratesOf(state.fire);
  const slots = [...state.slots];
  let before = state.fire;
  if (before === null) {
    const adopted = adoptOldStation(rules, state, now);
    before = adopted.fire;
    if (adopted.usedPieces > 0) slots[rules.fuelSlot] = take(slots[rules.fuelSlot] ?? null, adopted.usedPieces);
  }
  const input = slots[rules.inputSlot] ?? null, definition = recipeFor(rules, input);
  let { burningKind, burnTicksLeft } = before;
  const sinceAnchor = before.working && now > before.anchorTick ? Number(now - before.anchorTick) : 0;
  const sameWork = definition !== undefined && before.workKind === input!.itemKind && inputUnits(rules, definition, slots) > 0;
  if (!sameWork && sinceAnchor > 0) {
    // An input was taken away or swapped: the work is gone, but what has burnt since then stays burnt.
    burnTicksLeft = Math.max(0, burnTicksLeft - sinceAnchor);
    if (burnTicksLeft === 0) burningKind = null;
  }
  if (definition === undefined) {
    const fire: StationFireState = { ...before, burningKind, burnTicksLeft, workKind: null, workTicks: 0, working: false, anchorTick: now };
    return { slots, fire: sameFire(before, fire) ? before : fire,
      status: statusFor(rules, state.lit, slots, burnTicksLeft), startTick: undefined, completed: 0, completedInputKind: null };
  }
  const unit = unitTicksAt(definition, rates), needsFuel = definition.fuelPolicy !== undefined;
  const workBefore = sameWork ? before.workTicks : 0;
  const cap = Math.max(0, Math.trunc(rules.catchUpCap ?? Number.MAX_SAFE_INTEGER));
  const makeable = Math.min(inputUnits(rules, definition, slots), outputUnits(rules, definition, slots), cap);
  const fuel = waitingFuel(definition, slots[rules.fuelSlot] ?? null, rates);
  const elapsed = sameWork ? sinceAnchor : 0;
  const burnable = needsFuel ? burnTicksLeft + fuel.pieces * fuel.perPiece : Number.MAX_SAFE_INTEGER;
  const ran = Math.max(0, Math.min(elapsed, makeable * unit - workBefore, burnable));

  let usedPieces = 0;
  const light = (pieces: number): void => {
    usedPieces += pieces;
    burnTicksLeft += pieces * fuel.perPiece;
    burningKind = slots[rules.fuelSlot]!.itemKind;
  };
  if (needsFuel) {
    if (ran > burnTicksLeft) light(Math.ceil((ran - burnTicksLeft) / fuel.perPiece));
    burnTicksLeft -= ran;
  }
  const completed = Math.min(makeable, Math.floor((workBefore + ran) / unit));
  const workTicks = workBefore + ran - completed * unit;
  if (completed > 0) {
    const free = Math.max(0, Math.min(completed, rules.freeUnits?.(definition, completed) ?? 0));
    for (const { slot, count } of needsOf(rules, definition)) slots[slot] = take(slots[slot] ?? null, (completed - free) * count);
    definition.outputs.forEach((output, index) => {
      const slot = rules.outputSlots[index]!;
      slots[slot] = { itemKind: slug(output.item), quantity: (slots[slot]?.quantity ?? 0) + completed * output.count };
    });
  }
  const canMake = state.lit && inputUnits(rules, definition, slots) > 0
    && outputUnits(rules, definition, slots) > 0;
  // A piece only starts to burn when there is something to make.
  if (needsFuel && canMake && burnTicksLeft <= 0 && fuel.pieces > usedPieces) light(1);
  if (burnTicksLeft <= 0) { burnTicksLeft = 0; burningKind = null; }
  if (usedPieces > 0) slots[rules.fuelSlot] = take(slots[rules.fuelSlot] ?? null, usedPieces);

  const working = canMake && (!needsFuel || burnTicksLeft > 0);
  if (state.fire !== null && working && before.working && sameWork && completed === 0 && usedPieces === 0) {
    // Still on the same unit and the same piece: the stored anchor already says everything.
    return { slots, fire: before, status: 'working', startTick: startOf(before), completed: 0, completedInputKind: null };
  }
  const remaining = slots[rules.inputSlot] ?? null;
  const fire: StationFireState = {
    ...before,
    burningKind, burnTicksLeft, workKind: remaining?.itemKind ?? null, workTicks, working,
    // Work beyond the catch-up cap is not lost: the clock goes on from where this settlement stopped.
    anchorTick: working && before.working && sameWork ? before.anchorTick + BigInt(ran) : now,
  };
  const kept = !working && !before.working && sameFire(before, fire) ? before : fire;
  return { slots, fire: kept, status: statusFor(rules, state.lit, slots, burnTicksLeft), startTick: startOf(kept),
    completed, completedInputKind: completed > 0 ? input!.itemKind : null };
}

function startOf(fire: StationFireState): bigint | undefined {
  if (!fire.working) return undefined;
  const start = fire.anchorTick - BigInt(fire.workTicks);
  return start > 0n ? start : 0n;
}

/** The fire at `now`, for a window or a tooltip. Uses the same calculation as the server and changes nothing. */
export function stationFireView(
  rules: StationFireRules, stationId: bigint, state: StationFireInput, now: bigint,
): StationFireView {
  const settled = settleStationFire({ ...rules, catchUpCap: Number.MAX_SAFE_INTEGER }, state, now);
  const { slots, fire } = settled;
  const input = slots[rules.inputSlot] ?? null, fuelStack = slots[rules.fuelSlot] ?? null;
  const definition = recipeFor(rules, input);
  const ran = fire.working && now > fire.anchorTick ? Number(now - fire.anchorTick) : 0;
  const leftTicks = Math.max(0, fire.burnTicksLeft - ran);
  const rates = ratesOf(fire);
  const unit = definition === undefined ? 0 : unitTicksAt(definition, rates), needsFuel = definition?.fuelPolicy !== undefined;
  const doneTicks = definition === undefined ? 0 : Math.min(unit, fire.workTicks + ran);
  const makeable = definition === undefined ? 0
    : Math.min(inputUnits(rules, definition, slots), outputUnits(rules, definition, slots));
  // Without a recipe the station's first one says how far the fuel reaches.
  const sample = definition ?? rules.definitions[0];
  const waiting = sample === undefined ? { pieces: 0, perPiece: 0 } : waitingFuel(sample, fuelStack, rates);
  const burnable = leftTicks + waiting.pieces * waiting.perPiece;
  const fuelForUnits = sample === undefined ? 0 : Math.floor((burnable + doneTicks) / unitTicksAt(sample, rates));
  const status = settled.status;
  const working = status === 'working' && fire.working;
  const workLeft = makeable * unit - doneTicks;
  const at = (ticks: number): bigint => now + BigInt(ticks);
  const firstOutput = definition?.outputs[0];
  return {
    stationId, kind: rules.kind, atTick: now, status,
    recipe: definition === undefined || firstOutput === undefined ? null : {
      id: definition.id, inputKind: slug(definition.input.item), inputCount: definition.input.count,
      outputKind: slug(firstOutput.item), outputCount: firstOutput.count, unitTicks: unit,
      ...(definition.moreInputs === undefined ? {} : { more: needsOf(rules, definition).slice(1).map((need) => ({ ...need, held: slots[need.slot] ?? null })) }),
    },
    work: {
      doneTicks,
      startTick: working ? startOf(fire)! : null,
      endTick: working && (!needsFuel || burnable >= unit - doneTicks) ? at(unit - doneTicks) : null,
      stopTick: working ? at(needsFuel ? Math.min(workLeft, burnable) : workLeft) : null,
      unitsPossible: definition === undefined ? 0 : needsFuel ? Math.min(makeable, fuelForUnits) : makeable,
    },
    burning: fire.burningKind === null || leftTicks === 0 ? null : {
      itemKind: fire.burningKind, totalTicks: Math.max(burnTicksAt(fire.burningKind, rates), fire.burnTicksLeft), leftTicks,
      endTick: working ? at(leftTicks) : null,
    },
    fuel: fuelStack, fuelForUnits, input, output: slots[rules.outputSlots[0]!] ?? null,
    slots: { input: rules.inputSlot, fuel: rules.fuelSlot, output: rules.outputSlots[0]! },
  };
}
