/**
 * Which group of a strip a person or an animal shows, and which picture of it.
 *
 * The painters count eight pictures a second for everybody. A group with its own speed (`animationFps` of the sprite)
 * is counted from the same clock, so a sheet that says eight, as all older ones do, plays as it always did.
 */
import type { LoadedAsset } from '@orchard/ui';
import { PLAYS_HITS } from './actor-tags.js';

const CLOCK_FPS = 8;
type Facing = 'up' | 'down' | 'side' | 'right';

const speed = (asset: LoadedAsset, animation: string): number => asset.metadata.animationMeta?.[animation]?.fps ?? CLOCK_FPS;

/** The picture of a group at a tick of the painters' clock. It counts on and on; drawing takes it round the group. */
export function groupFrame(asset: LoadedAsset, animation: string, clock: number): number {
  return Math.floor(clock * speed(asset, animation) / CLOCK_FPS);
}

/** What people send while they stand at their place in their working hours. */
const AT_WORK = 'working';

/** What people do besides standing and walking, and the group that shows it. A strip has only those that it needs: a child sits, plays, runs and lies on a bedroll. */
const AT_REST: Readonly<Record<string, string>> = { [AT_WORK]: 'work', talk: 'talk', sit: 'sit', eat: 'sit', play: 'play', sleep: 'lie' };

/** The work of somebody at their place, or how they talk, sit or run; null for whoever has no such pictures. */
export function workAnimation(asset: LoadedAsset, activity: string, moving: boolean, facing: Facing): string | null {
  const group = moving ? activity === 'running' ? 'run' : undefined : AT_REST[activity];
  const animation = group === 'lie' ? 'lie_down' : `${group}_${facing}`;
  return group !== undefined && asset.metadata.animations[animation] !== undefined ? animation : null;
}

/** The picture of a blow so long ago. It plays once: null before a blow and after the last picture. */
export function hitFrame(asset: LoadedAsset, facing: Facing, ageMs: number): { readonly animation: string; readonly frameIndex: number } | null {
  if (!(ageMs >= 0) || asset.tags?.includes(PLAYS_HITS) !== true) return null;
  const animation = [`hit_${facing}`, 'hit_side'].find((name) => asset.metadata.animations[name] !== undefined);
  if (animation === undefined) return null;
  const frameIndex = Math.floor(ageMs * speed(asset, animation) / 1000);
  return frameIndex < asset.metadata.animations[animation]!.length ? { animation, frameIndex } : null;
}

/** A four-legged animal without pictures for resting or grazing stands there and still looks its own way. */
export function quadrupedAnimation(asset: LoadedAsset, preferred: string, facing: Facing): string {
  const standing = `idle_${facing}`;
  return asset.metadata.animations[preferred] === undefined && asset.metadata.animations[standing] !== undefined ? standing : preferred;
}

const FROM_BEHIND = '_alt';
/** What only newer strips have. An animal with these pictures is startled, flees and lies down its own way. */
function livelyGroups(activity: string, moving: boolean, look: string): readonly string[] {
  if (activity === 'panic' || activity === 'alert') return moving ? (activity === 'panic' ? [`run_${look}`, 'run_side'] : []) : [`alert_${look}`, 'alert_side'];
  return activity === 'rest' || activity === 'sleep' ? [`${activity}_${look}`] : [];
}

/** A bird that has pictures for the water lies in it instead of standing on it. */
export function afloatAnimation(asset: LoadedAsset, preferred: string, activity: string, moving: boolean, inWater: boolean): string {
  if (!inWater || asset.metadata.animations.idle_swim === undefined) return preferred;
  // Despite its name the row `swim_side` shows the bird asleep on the water.
  return activity === 'sleep' ? 'swim_side' : moving ? 'paddle_swim' : 'idle_swim';
}

/**
 * The group of an animal whose strip shows more than the older ones, or null where the older rule holds.
 * `preferred` is what the older rule says. A bird on the water has the look `swim` whichever way it goes.
 */
export function livelyAnimation(asset: LoadedAsset, preferred: string, activity: string, moving: boolean, facing: Facing, away: boolean): string | null {
  const has = (group: string): boolean => asset.metadata.animations[group] !== undefined, look = preferred.endsWith('_swim') ? 'swim' : facing;
  // In the older rows for resting the animal gets up. Whoever can be startled lies there, and has its own row for every sleep.
  const newer = has('alert_side'), lively = preferred === 'swim_side' ? undefined
    : livelyGroups(activity, moving, look).find((group) => has(group) && (newer || !/^(rest|sleep)_/.test(group)));
  const group = lively ?? preferred;
  return away && has(group + FROM_BEHIND) ? group + FROM_BEHIND : lively ?? null;
}
