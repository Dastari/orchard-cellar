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

/** The work of somebody at their place, or how they talk; null for whoever has no such pictures. */
export function workAnimation(asset: LoadedAsset, activity: string, moving: boolean, facing: Facing): string | null {
  const animation = `${activity === AT_WORK ? 'work' : 'talk'}_${facing}`;
  return (activity === AT_WORK || activity === 'talk') && !moving && asset.metadata.animations[animation] !== undefined ? animation : null;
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
