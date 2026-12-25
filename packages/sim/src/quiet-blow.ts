/** The blow from behind: a quiet start is worth it, and only the start. Never against players: they are no kind of target here. */
import type { WatcherFacing } from './watching.js';
import type { Vec2Fixed } from './state.js';

export type QuietTarget = 'common' | 'strong' | 'boss' | 'animal';
export const FROM_BEHIND_PERMILLE: Readonly<Record<QuietTarget, number>> = { common: 3_000, strong: 2_000, boss: 1_500, animal: 2_000 };
/** An arrow out of hiding. Nobody falls to a trick from afar as they do to a knife, and a boss not at all. */
export const FROM_HIDING_PERMILLE = 1_500;
/** Whoever is strong staggers and stands: no trick takes the last of their health. What is left stays at one point at least. */
export const quietApplied = (target: QuietTarget, health: number, applied: number): number =>
  target === 'strong' || target === 'boss' ? Math.min(applied, Math.max(0, health - 1)) : applied;
/** What reels cannot strike for this long. */
export const REEL_TICKS = 40;

const FACING: Readonly<Record<WatcherFacing, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Whether somebody stands in the back third of the other. */
export function standsBehind(target: Vec2Fixed & { readonly facing: WatcherFacing }, other: Vec2Fixed): boolean {
  const dx = other.x - target.x, dy = other.y - target.y, distance = Math.hypot(dx, dy), [fx, fy] = FACING[target.facing];
  return distance > 0 && (dx * fx + dy * fy) / distance <= -.5 + 1e-9;
}

export interface QuietBlow {
  readonly target: QuietTarget;
  readonly by: 'melee' | 'bow';
  readonly behind: boolean;
  /** Whether the attacker walks low. */
  readonly low: boolean;
  /** How well the attacker is hidden, in the four steps everybody may see. */
  readonly shroud: number;
  /** Whether the target knows of somebody already. A boss always does. */
  readonly alarmed: boolean;
  /** Whether this is the first blow the target takes. */
  readonly first: boolean;
}
/** What the first blow is worth, in thousandths; 1,000 for every other blow. */
export function quietBlowPermille({ target, by, behind, low, shroud, alarmed, first }: QuietBlow): number {
  if (!low || !first || (alarmed && target !== 'boss')) return 1_000;
  if (by === 'bow') return shroud > 0 && target !== 'boss' ? FROM_HIDING_PERMILLE : 1_000;
  return behind ? FROM_BEHIND_PERMILLE[target] : 1_000;
}
/** A quiet blow is never a lucky hit as well: the luck, half as much again, goes out before the bonus comes in. */
export const quietDamage = (damageCenti: number, critical: boolean, permille: number): number =>
  permille === 1_000 ? damageCenti : Math.floor((critical ? Math.ceil(damageCenti * 2 / 3) : damageCenti) * permille / 1_000);
