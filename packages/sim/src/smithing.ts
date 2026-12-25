/** Hot work at the anvil (wiki: Systems/Trades). Pump the bellows until the metal is bright, then choose the blows a
 * design needs. Bright metal takes every blow twice, red metal once, dark metal none until it is heated again. A blow
 * takes its time, so it is about the order of the work and never about a quick hand. */

export const BLOWS = ['draw', 'flatten', 'bend', 'punch'] as const;
export type Blow = typeof BLOWS[number];
/** How many of each blow a design needs, or has had. */
export type BlowCounts = Readonly<Record<Blow, number>>;
export const NO_BLOWS: BlowCounts = Object.freeze({ draw: 0, flatten: 0, bend: 0, punch: 0 });

/** Pumps of the bellows from dark to bright. */
export const BELLOWS_PUMPS = 3;
/** Metal stays bright for 8 seconds and red for 16 more. */
export const BRIGHT_TICKS = 160n, RED_TICKS = 320n;
/** One blow takes 1.2 seconds, on every screen and for every player. */
export const BLOW_TICKS = 24n;
/** A blow may reach the server this much early; the next one then waits that much longer. */
const BLOW_SLACK = 4n;
/** The hearth and the trough stand within this many tiles of the smith. */
export const HOT_WORK_REACH = 4;
/** What the hearth burns, the cheapest first, and for how many heats one piece of it lasts. */
export const HEARTH_FUEL: readonly { readonly itemKind: string; readonly heats: number }[] = [{ itemKind: 'plank', heats: 1 }, { itemKind: 'wood', heats: 2 }, { itemKind: 'coal', heats: 4 }];
/** A piece finished in this many heats is clean work. */
export const CLEAN_HEATS = 2;

export type MetalHeat = 'dark' | 'red' | 'bright';
export interface HotPiece {
  readonly recipeId: string;
  /** Pumps since the metal was last dark or red. At `BELLOWS_PUMPS` it is bright. */ readonly pumps: number;
  /** When it was last bright, or null before the first heat. */ readonly brightTick: bigint | null;
  readonly heats: number;
  readonly done: BlowCounts;
  /** When the hammer is free again. */ readonly freeTick: bigint;
}
export const newHotPiece = (recipeId: string, now: bigint): HotPiece => ({ recipeId, pumps: 0, brightTick: null, heats: 0, done: NO_BLOWS, freeTick: now });

/** The heat of a piece, and how long it stays that hot. A skilled smith keeps it bright longer. */
export function metalHeat(piece: Pick<HotPiece, 'brightTick'>, now: bigint, brightTicks: bigint = BRIGHT_TICKS): { readonly heat: MetalHeat; readonly leftTicks: bigint } {
  if (piece.brightTick === null) return { heat: 'dark', leftTicks: 0n };
  const age = now > piece.brightTick ? now - piece.brightTick : 0n;
  if (age < brightTicks) return { heat: 'bright', leftTicks: brightTicks - age };
  if (age < brightTicks + RED_TICKS) return { heat: 'red', leftTicks: brightTicks + RED_TICKS - age };
  return { heat: 'dark', leftTicks: 0n };
}
/** What one blow counts for on metal this hot. */
export const blowWorth = (heat: MetalHeat): number => heat === 'bright' ? 2 : heat === 'red' ? 1 : 0;

export const blowsLeft = (needed: BlowCounts, done: BlowCounts): BlowCounts =>
  Object.fromEntries(BLOWS.map((blow) => [blow, Math.max(0, needed[blow] - done[blow])])) as unknown as BlowCounts;
export const blowTotal = (counts: BlowCounts): number => BLOWS.reduce((sum, blow) => sum + counts[blow], 0);
export const isShaped = (needed: BlowCounts, done: BlowCounts): boolean => blowTotal(blowsLeft(needed, done)) === 0;

export type HotWorkRefusal = 'metal_is_bright' | 'metal_is_dark' | 'hammer_is_busy' | 'blow_not_needed';
export type HotWorkResult = { readonly ok: true; readonly piece: HotPiece } | { readonly ok: false; readonly code: HotWorkRefusal };

/** One pull at the bellows. Red metal needs only the last one; the heat counts, and costs its fuel, when it is bright. */
export function pumpBellows(piece: HotPiece, now: bigint, brightTicks?: bigint): HotWorkResult {
  const { heat } = metalHeat(piece, now, brightTicks);
  if (heat === 'bright') return { ok: false, code: 'metal_is_bright' };
  const pumps = Math.max(piece.pumps, heat === 'red' ? BELLOWS_PUMPS - 1 : 0) + 1;
  if (pumps < BELLOWS_PUMPS) return { ok: true, piece: { ...piece, pumps } };
  return { ok: true, piece: { ...piece, pumps: 0, brightTick: now, heats: piece.heats + 1 } };
}

/** One blow of the hammer. A blow the design no longer needs is refused, so nothing can be spoiled. */
export function strikeMetal(piece: HotPiece, needed: BlowCounts, blow: Blow, now: bigint, brightTicks?: bigint): HotWorkResult {
  const { heat } = metalHeat(piece, now, brightTicks);
  if (heat === 'dark') return { ok: false, code: 'metal_is_dark' };
  if (now + BLOW_SLACK < piece.freeTick) return { ok: false, code: 'hammer_is_busy' };
  const left = needed[blow] - piece.done[blow];
  if (left <= 0) return { ok: false, code: 'blow_not_needed' };
  return { ok: true, piece: { ...piece, done: { ...piece.done, [blow]: piece.done[blow] + Math.min(left, blowWorth(heat)) }, freeTick: (now > piece.freeTick ? now : piece.freeTick) + BLOW_TICKS } };
}

/** Clean work gives half again as much experience. Later it decides about quality as well. */
export const isCleanWork = (heats: number): boolean => heats > 0 && heats <= CLEAN_HEATS;
export const hotWorkExperience = (each: number, heats: number): number => isCleanWork(heats) ? Math.floor(each * 3 / 2) : each;
