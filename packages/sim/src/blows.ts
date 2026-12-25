import { AUTHORITY_HZ } from './net-timing.js';

/**
 * Blows (wiki: Systems/Weapon Kinds): one way to strike, as data. Whoever strikes, a player, an elite or a guard, goes through
 * the same four steps: wind-up (everybody can see what comes), strike (the moment that hits), recovery, and rest.
 * Lengths are in 256ths of a tile, times in ticks of the world (20 a second), effects in percent or tenths of a tile.
 */
export const BLOW_POSES = ['slash', 'chop', 'stab', 'lance', 'sweep', 'smash', 'twin', 'guard', 'bash'] as const;
export type BlowPose = typeof BLOW_POSES[number];
/** `arc`: a slice of a circle before the feet. `line`: a straight lane. `circle`: all around. */
export type BlowShape =
  | { readonly form: 'arc'; readonly reach: number; readonly degrees: number }
  | { readonly form: 'line'; readonly reach: number; readonly width: number }
  | { readonly form: 'circle'; readonly reach: number };
export interface WeaponBlow {
  readonly pose: BlowPose;
  /** Plays the way of the pose backwards, so that a second blow comes from the other side. */
  readonly back?: boolean;
  readonly shape: BlowShape;
  readonly windup: number;
  readonly strike: number;
  readonly recovery: number;
  /** Of the damage of the weapon. */
  readonly damage: number;
  /** Of the Vigour of the weapon. */
  readonly cost: number;
  /** Tenths of a tile away from the striker; below zero it pulls. */
  readonly push?: number;
  /** Ticks in which an enemy neither walks nor strikes. Great enemies shake it off. */
  readonly stagger?: number;
  readonly slow?: { readonly percent: number; readonly ticks: number };
  /** The striker leaps this many tenths of a tile forward before the blow lands. */
  readonly leap?: number;
  /** How often it hits, `strike` ticks apart. Damage counts for each. */
  readonly strikes?: number;
  /** At most so many targets, the nearest first. Without it everything in the shape. */
  readonly targets?: number;
  /** Ticks after the wind-up in which a hit from the front is turned aside. */
  readonly parry?: number;
  /** A hit that was turned aside leaves an opening: the next blow in this time does so much of its damage. */
  readonly riposte?: { readonly damage: number; readonly ticks: number };
}
export const BLOW_MOVES = ['light', 'second', 'heavy', 'special'] as const;
export type BlowMove = typeof BLOW_MOVES[number];

interface Point { readonly x: number; readonly y: number }
/** Whether a target lies in the shape of a blow. `facing` need not have length one. The target is a point; its body counts through `body`. */
export function blowContains(origin: Point, facing: Point, target: Point, shape: BlowShape, body = 0): boolean {
  const dx = target.x - origin.x, dy = target.y - origin.y, distance = Math.hypot(dx, dy), length = Math.hypot(facing.x, facing.y);
  if (distance - body > shape.reach) return false;
  if (distance <= body || shape.form === 'circle') return true;
  if (length === 0) return false;
  const along = (dx * facing.x + dy * facing.y) / length;
  if (shape.form === 'line') return along >= -body && Math.abs(dx * facing.y - dy * facing.x) / length <= shape.width / 2 + body;
  // The body widens the slice by the angle under which it is seen.
  const spare = body > 0 ? Math.asin(Math.min(1, body / distance)) : 0;
  return Math.acos(Math.max(-1, Math.min(1, along / distance))) <= shape.degrees * Math.PI / 360 + spare + 1e-9;
}

export type BlowPhase = 'windup' | 'strike' | 'recovery' | 'over';
const striking = (blow: WeaponBlow): number => blow.strike * (blow.strikes ?? 1);
export function blowPhase(blow: WeaponBlow, elapsedTicks: number): BlowPhase {
  if (elapsedTicks < blow.windup) return 'windup';
  if (elapsedTicks < blow.windup + striking(blow)) return 'strike';
  return elapsedTicks < blowTicks(blow) ? 'recovery' : 'over';
}
export function blowTicks(blow: WeaponBlow): number { return blow.windup + striking(blow) + blow.recovery; }
/**
 * The frame of the pose, 0 to 5: 0 gathers, 1 is wound up and waits there, 2 and 3 strike, 4 follows through, 5 goes back to ready.
 * `held`: ticks in the wind-up. `struck`: ticks since the blow fell, once it has.
 */
export function blowFrame(blow: WeaponBlow, held: number, struck?: number): number {
  if (struck === undefined || struck < 0) return held < Math.min(2, blow.windup / 2) ? 0 : 1;
  const during = striking(blow);
  if (struck < during) return struck % blow.strike < blow.strike / 2 ? 2 : 3;
  return struck < during + blow.recovery * .55 ? 4 : 5;
}

/** How long one can keep a heavy blow waiting before the arm gets tired and it falls by itself. */
export const LONGEST_WINDUP_TICKS = 3 * AUTHORITY_HZ;
/** The answer to a wind-up can arrive a little early: clocks and lines differ. */
export const WINDUP_TOLERANCE_TICKS = 2;

/** What the next light press becomes: the second blow, if it comes at most `follow` ticks after the first one is over. */
export function nextLightMove(last: { readonly move: string; readonly readyTick: bigint } | null, tick: bigint, follow: number): 'light' | 'second' {
  return last !== null && last.move === 'light' && tick <= last.readyTick + BigInt(follow) ? 'second' : 'light';
}

/** Damage each second against one enemy, how far it reaches and how safe it is. For the balance table on the wiki, and its test. */
export function blowMeasure(blow: WeaponBlow, baseDamageCenti: number, costCenti: number): { readonly perSecond: number; readonly perVigour: number; readonly reachTiles: number; readonly openSeconds: number } {
  const damage = baseDamageCenti * blow.damage * (blow.strikes ?? 1) / 10_000;
  return { perSecond: damage * AUTHORITY_HZ / blowTicks(blow), perVigour: damage / (costCenti * blow.cost / 10_000),
    reachTiles: blow.shape.reach / 256, openSeconds: (blow.windup + blow.recovery) / AUTHORITY_HZ };
}
