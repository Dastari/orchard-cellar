/** Who sees and hears whom. The world decides with these rules; the client only shows the outcome.
 *
 * A watcher sees ahead, cover shortens how far, noise reaches round corners, and a watcher in doubt needs time to be
 * sure. Everything here is a pure function of positions and ticks, so the same look always has the same answer. */
import { AUTHORITY_HZ } from './net-timing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';

/** Every watcher looks four times a second. Neighbours take turns, so that no tick carries all of them. */
export const LOOK_EVERY_TICKS = AUTHORITY_HZ / 4;
export const looksAtTick = (watcherId: bigint, tick: bigint): boolean =>
  (watcherId + tick) % BigInt(LOOK_EVERY_TICKS) === 0n;

/** The low walk: half the speed of whatever the way would allow (`footPermille` in travel-pace.ts). */
export const LOW_WALK_PERMILLE = 500;

export const MOST_COVER = 95;
export const COVER = {
  darkness: 50, low: 20, still: 10, bush: 40, tallGrass: 30, behindLow: 20, crowd: 15, wet: 10, darkClothes: 10,
  brightClothes: -5,
} as const;
/** Standing still for this long counts as cover. */
export const STILL_TICKS = 2 * AUTHORITY_HZ;

export interface CoverInput {
  /** Brightness of the own tile, 0 (a night without moon or lamp) to 1 (noon, under a lamp, a light in the hand). */
  readonly light: number;
  readonly low: boolean;
  readonly still: boolean;
  readonly plant?: 'bush' | 'tall_grass';
  readonly behindLow?: boolean;
  readonly crowd?: boolean;
  /** Rain or snowfall on the own head. */
  readonly wet?: boolean;
  readonly clothes?: 'dark' | 'bright';
  readonly skill?: number;
}
/** How well somebody is hidden, 0 to 95. Nobody is ever quite invisible. */
export function coverOf(input: CoverInput): number {
  const dark = 1 - Math.max(0, Math.min(1, input.light));
  let cover = COVER.darkness * dark;
  if (input.low) cover += COVER.low;
  if (input.still) cover += COVER.still;
  if (input.plant === 'bush') cover += COVER.bush;
  if (input.plant === 'tall_grass' && input.low) cover += COVER.tallGrass;
  if (input.behindLow === true) cover += COVER.behindLow;
  // Sneaking through a market makes people stare.
  if (input.crowd === true && !input.low) cover += COVER.crowd;
  if (input.wet === true) cover += COVER.wet;
  if (dark >= .5 && input.clothes === 'dark') cover += COVER.darkClothes;
  if (dark >= .5 && input.clothes === 'bright') cover += COVER.brightClothes;
  cover += Math.min(15, input.skill ?? 0);
  return Math.max(0, Math.min(MOST_COVER, Math.round(cover)));
}
/** What everybody may know of somebody's cover: one of four steps, only for the picture. */
export const shroudStep = (cover: number): 0 | 1 | 2 | 3 => cover < 30 ? 0 : cover < 50 ? 1 : cover < 75 ? 2 : 3;

export type Gait = 'still' | 'low' | 'walk' | 'run';
/** Reach in tiles on grass or earth. */
export const NOISE_TILES = {
  still: 0, low: 1, walk: 3, run: 6, gallop: 8, rustle: 2, take: 1, jump: 4, door: 4, oiled_door: 1, hook: 12, rope: 2, lock: 2, lock_slip: 4, dart: 1, cosh: 2, drag: 2, arrow: 3, spell: 6,
  crate: 8, call: 8, quiet_blow: 3, work: 10, fight: 10, shout: 14,
} as const;
export type NoiseKind = keyof typeof NOISE_TILES;
/** How long the rustle of a plant can be heard after somebody went in or out. */
export const RUSTLE_TICKS = AUTHORITY_HZ / 2;
/** The ground underfoot, by the sound a step makes on it. Unknown ground is like grass. */
export type StepGround = 'soft' | 'boards' | 'hard' | 'hushed' | 'carpet';
export const STEP_GROUND: Readonly<Record<StepGround, number>> = { soft: 1, boards: 1.3, hard: 1.6, hushed: .7, carpet: .5 };

/** How far a noise reaches, in fixed units. Rain halves it outdoors. */
export function noiseReach(kind: NoiseKind, around: { readonly ground?: StepGround; readonly rain?: boolean; readonly mailPieces?: number } = {}): number {
  const steps = kind === 'low' || kind === 'walk' || kind === 'run' || kind === 'gallop';
  let tiles: number = NOISE_TILES[kind];
  if (steps) tiles = (tiles + Math.min(2, (around.mailPieces ?? 0) / 2)) * STEP_GROUND[around.ground ?? 'soft'];
  if (around.rain === true) tiles /= 2;
  return Math.round(tiles * TILE_SIZE_FIXED);
}

export type WatcherFacing = 'up' | 'down' | 'left' | 'right';
export interface Senses {
  readonly sightTiles: number;
  /** Full width of the look, ahead of the face. */
  readonly sightDegrees: number;
  /** 1,000 hears like a person. */
  readonly hearingPermille: number;
}
const FACING: Readonly<Record<WatcherFacing, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** A light in somebody's hand is seen this much further than they are. */
export const CARRIED_LIGHT_TILES = 4;
const NEAREST_SIGHT_FIXED = TILE_SIZE_FIXED;

/** How near the edge of what this watcher can see somebody stands: 0 close by, 1 at the edge, null out of it.
 * Walls are not asked here. They are the dear question, so the caller asks them last, and only when this is not null. */
export function sightShare(
  watcher: Vec2Fixed & { readonly facing: WatcherFacing }, senses: Senses, target: Vec2Fixed, cover: number, carriesLight = false,
): number | null {
  if (senses.sightTiles <= 0) return null;
  const range = Math.max(NEAREST_SIGHT_FIXED, senses.sightTiles * TILE_SIZE_FIXED * (100 - cover) / 100)
    + (carriesLight ? CARRIED_LIGHT_TILES * TILE_SIZE_FIXED : 0);
  const dx = target.x - watcher.x, dy = target.y - watcher.y;
  const squared = dx * dx + dy * dy;
  if (squared > range * range) return null;
  const distance = Math.sqrt(squared);
  const [fx, fy] = FACING[watcher.facing];
  if (senses.sightDegrees < 360 && dx * fx + dy * fy < Math.cos(senses.sightDegrees * Math.PI / 360) * distance) return null;
  return distance / range;
}

/** Whether a noise gets as far as this watcher. `walled` is only asked when a wall could make the difference. */
export function hearsNoise(watcher: Vec2Fixed, senses: Pick<Senses, 'hearingPermille'>, noise: Vec2Fixed & { readonly reach: number }, walled: () => boolean): boolean {
  const reach = noise.reach * senses.hearingPermille / 1_000;
  if (reach <= 0) return false;
  const squared = (noise.x - watcher.x) ** 2 + (noise.y - watcher.y) ** 2;
  if (squared > reach * reach) return false;
  return squared <= (reach / 2) ** 2 || !walled();
}

/** Seconds of looking until a watcher is sure: half a second close by, two and a half at the edge. */
export const ticksToBeSure = (share: number): number =>
  Math.round((.5 + 2 * Math.max(0, Math.min(1, share))) * AUTHORITY_HZ);
/** A suspicious watcher who finds nothing goes back to what they did. */
export const DOUBT_TICKS = 12 * AUTHORITY_HZ;

/** What a watcher in doubt remembers. No row means calm. */
export interface Doubt {
  /** Whether the last look still saw somebody. */
  readonly seen: boolean;
  /** Seen: the tick at which the watcher is sure. Not seen: the tick at which they calm down. */
  readonly dueTick: bigint;
}
export type LookOutcome = { readonly mood: 'calm' } | { readonly mood: 'doubt'; readonly doubt: Doubt } | { readonly mood: 'sure' };
const CALM: LookOutcome = { mood: 'calm' };
const SURE: LookOutcome = { mood: 'sure' };

/** One look. It returns the very same doubt when nothing changed, so that the caller writes nothing. */
export function lookAgain(last: Doubt | null, share: number | null, heard: boolean, tick: bigint): LookOutcome {
  // A watcher who looks all the time becomes sure at the first look after the tick is due. Much later means nobody was
  // near and it did not look at all, or it died and came back: it has forgotten.
  const before = last !== null && last.seen && tick > last.dueTick + BigInt(2 * LOOK_EVERY_TICKS) ? null : last;
  if (share !== null) {
    const due = tick + BigInt(ticksToBeSure(share));
    if (before === null || !before.seen) return { mood: 'doubt', doubt: { seen: true, dueTick: due } };
    if (tick >= before.dueTick) return SURE;
    // Coming nearer makes them sure sooner. Stepping back never gives time back.
    return { mood: 'doubt', doubt: due < before.dueTick ? { seen: true, dueTick: due } : before };
  }
  const calmAt = tick + BigInt(DOUBT_TICKS);
  if (before === null) return heard ? { mood: 'doubt', doubt: { seen: false, dueTick: calmAt } } : CALM;
  if (before.seen) return { mood: 'doubt', doubt: { seen: false, dueTick: calmAt } };
  // A noise that goes on keeps them awake, but it is written down only every few seconds.
  if (heard && before.dueTick < tick + BigInt(DOUBT_TICKS / 2)) return { mood: 'doubt', doubt: { seen: false, dueTick: calmAt } };
  return tick >= before.dueTick ? CALM : { mood: 'doubt', doubt: before };
}

/** A calm watcher looks to one side, ahead, to the other side and ahead again. It never looks back, so its back stays its weak side. */
const TURNS = [0, 1, 0, 3] as const;
const ROUND = ['up', 'right', 'down', 'left'] as const;
/** The foot scrapes this long before the head turns, so that a turn never surprises somebody who listens. */
export const TURN_WARNING_TICKS = AUTHORITY_HZ / 2;
/** Where a calm watcher looks who keeps an eye on `ahead`: another way every six to ten seconds, each at its own pace. */
export function calmLook(watcherId: bigint, tick: bigint, ahead: WatcherFacing): { readonly facing: WatcherFacing; readonly turning: boolean } {
  const period = BigInt(6 * AUTHORITY_HZ) + watcherId % 5n * BigInt(AUTHORITY_HZ), time = tick + watcherId * 37n;
  const facing = ROUND[(ROUND.indexOf(ahead) + TURNS[Number(time / period % 4n)]!) % 4]!;
  return { facing, turning: period - time % period <= BigInt(TURN_WARNING_TICKS) };
}

/** Somebody awake sees all round and half as far again, but dark and leaves still shorten the look. */
export const alarmedSenses = (senses: Senses): Senses => ({ ...senses, sightTiles: senses.sightTiles * 1.5, sightDegrees: 360 });
/** Out of sight for this long, and an alarmed enemy gives up. */
export const GIVE_UP_TICKS = 60 * AUTHORITY_HZ;
