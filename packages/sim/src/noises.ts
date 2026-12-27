/** What makes a noise, how far it is heard and by whom. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`.
 *
 * A noise is a place, a reach and a moment. Enemies, animals and the town ask the same rule, and so does the sign that
 * tells players how loud they are. */
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { hearsNoise, LOOK_EVERY_TICKS, noiseReach, type Gait, type NoiseKind, type StepGround } from './watching.js';
import { parseBlowAction } from './weapon-kinds.js';

/** A noise that is not a step or a blow: a door, a shout, a hook on a wall. */
export interface PlacedNoise extends Vec2Fixed {
  readonly spaceId: number;
  /** In fixed units, as on a dry day. */
  readonly reach: number;
}
/** It stands for a quarter of a second, so that everybody who takes turns with looking hears it exactly once. */
export const NOISE_TICKS = BigInt(LOOK_EVERY_TICKS);
/** Whether a noise made after the tick `madeTick` is heard in this one. */
export const noiseStands = (madeTick: bigint, tick: bigint): boolean => tick > madeTick && tick <= madeTick + NOISE_TICKS;

export interface NoiseAround<T> {
  /** Whether rain falls where the noise is made. It halves it. */
  readonly raining: boolean;
  /** 1,000 hears like a person awake, 500 like somebody asleep. */
  readonly hearing: (listener: T) => number;
  /** Whether a wall stands between them. Asked only where it could make the difference. */
  readonly walled: (listener: T) => boolean;
}
export function hearsPlaced<T extends Vec2Fixed & { readonly spaceId: number }>(noise: PlacedNoise, listener: T, around: NoiseAround<T>): boolean {
  return listener.spaceId === noise.spaceId
    && hearsNoise(listener, { hearingPermille: around.hearing(listener) }, { x: noise.x, y: noise.y, reach: around.raining ? noise.reach / 2 : noise.reach }, () => around.walled(listener));
}
/** Those of the listeners who hear a noise at this place with this reach. What they do then is up to them. */
export const whoHears = <T extends Vec2Fixed & { readonly spaceId: number }>(noise: PlacedNoise, listeners: Iterable<T>, around: NoiseAround<T>): T[] =>
  [...listeners].filter(listener => hearsPlaced(noise, listener, around));

const HARD_GROUND: ReadonlySet<string> = new Set(['paving', 'highland', 'ridge', 'coastal_cliff', 'dirt_ridge']);
const HUSHED_GROUND: ReadonlySet<string> = new Set(['beach', 'desert', 'desert_shore', 'oasis', 'volcanic_ash', 'black_beach']);
/** The sound of a step by the biome underfoot. Null is a room, and rooms have boards. */
export const biomeGround = (biome: string | null | undefined): StepGround => biome === null ? 'boards' : HARD_GROUND.has(biome ?? '') ? 'hard' : HUSHED_GROUND.has(biome ?? '') ? 'hushed' : 'soft';

/** How long a blow or a jump can be heard. The last action stays on the row of a player long after it is over. */
export const DEED_TICKS = 10n;
export interface Doing { readonly moving: boolean; readonly low: boolean; readonly actionKind: string; readonly actionStartedTick: bigint }
/** What hands and feet are doing, as the loudest noise of the moment. */
export function noiseOf(player: Doing, running: boolean, tick: bigint): NoiseKind {
  // A hammer on the anvil and a saw go on for as long as the work does. Needle, spoon and knife are quiet.
  if (player.actionKind === 'work_hammer' || player.actionKind === 'work_saw') return 'work';
  const gait: Gait = !player.moving ? 'still' : player.low ? 'low' : running ? 'run' : 'walk';
  if (player.actionKind === 'quiet_drag' && player.moving) return 'drag';
  if (tick >= player.actionStartedTick + DEED_TICKS) return gait;
  if (player.actionKind === 'quiet_pipe' || player.actionKind === 'quiet_cloth' || player.actionKind === 'quiet_line') return gait === 'still' ? 'dart' : gait;
  if (player.actionKind === 'quiet_cosh') return 'cosh';
  if (player.actionKind === 'swing_axe' || player.actionKind === 'swing_pickaxe') return 'work';
  if (player.actionKind === 'swing_sword') return 'fight';
  const blow = parseBlowAction(player.actionKind);
  // Struck from the low walk it is the quiet blow: who falls to it is heard by those close by only, and who does not cries out.
  if (blow !== null && blow.struck) return player.low ? 'quiet_blow' : 'fight';
  if (player.actionKind === 'ranged_weapon') return gait === 'run' ? gait : 'arrow';
  // Whoever runs on after a jump is as loud as anybody who runs.
  if (player.actionKind === 'jump') return gait === 'run' ? gait : 'jump';
  return gait;
}
/** Whether somebody speaks a spell: as long as it gathers, and half a second after it goes off. What burns on after that is no voice of theirs. */
export function casts(rows: Iterable<{ readonly release: bigint }>, tick: bigint): boolean {
  for (const { release } of rows) if (release === 0n || tick < release + DEED_TICKS) return true;
  return false;
}
/** Everything one player does at this moment that can be heard. */
export interface Heard {
  readonly running: boolean; readonly ridesHorse: boolean; readonly casting: boolean; readonly picksLock: boolean; readonly rustles: boolean;
  readonly ground: StepGround; readonly raining: boolean;
}
/** How far one is heard, in fixed units: what is loudest counts. */
export function ownReach(player: Doing, { running, ridesHorse, casting, picksLock, rustles, ground, raining: rain }: Heard, tick: bigint): number {
  return Math.max(noiseReach(player.moving && ridesHorse ? 'gallop' : noiseOf(player, running, tick), { ground, rain }),
    casting ? noiseReach('spell', { rain }) : 0, picksLock ? noiseReach('lock', { rain }) : 0, rustles ? noiseReach('rustle', { rain }) : 0);
}
/** As many waves as the sign shows: none, up to 2 tiles, up to 6, further. */
export type NoiseWaves = 0 | 1 | 2 | 3;
export const noiseWaves = (reach: number): NoiseWaves => reach <= 0 ? 0 : reach <= 2 * TILE_SIZE_FIXED ? 1 : reach <= 6 * TILE_SIZE_FIXED ? 2 : 3;
/** From here on a deed is loud: heads turn for it, and the sign comes up by itself. */
export const LOUD_TILES = 8;
