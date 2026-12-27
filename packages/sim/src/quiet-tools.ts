/**
 * Small tools for quiet work: a blowpipe, a cosh, a cloth, and dragging somebody who sleeps. World and client ask here who can be
 * reached and what the numbers are. Never players, never ordinary people of a town.
 */
import type { ContentRegistry } from './content/registry.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { standsBehind } from './quiet-blow.js';
import type { WatcherFacing } from './watching.js';

export interface QuietBalance {
  /** So long somebody sleeps, unless they are woken. */ readonly sleepTicks: number;
  /** So long the same guard cannot be put to sleep again. */ readonly guardRestTicks: number;
  /** How far a dart flies. */ readonly dartTiles: number;
  /** What a plain dart hurts, in hundredths of Health. */ readonly dartCenti: number;
  /** What a poisoned dart hurts each second, before Intelligence. */ readonly venomCenti: number;
  /** How much slower whoever drags somebody walks, in percent. */ readonly dragSlow: number;
}
const ROWS: Readonly<Record<keyof QuietBalance, readonly [row: string, usual: number, times: number]>> = {
  sleepTicks: ['quiet_sleep_seconds', 60, AUTHORITY_HZ], guardRestTicks: ['quiet_guard_rest_minutes', 30, 60 * AUTHORITY_HZ], dartTiles: ['quiet_dart_tiles', 7, 1],
  dartCenti: ['quiet_dart_damage', 300, 1], venomCenti: ['quiet_venom_damage', 150, 1], dragSlow: ['quiet_drag_slow', 67, 1],
};
export function quietBalance(registry: Pick<ContentRegistry, 'balances'>): QuietBalance {
  return Object.fromEntries(Object.entries(ROWS).map(([field, [name, usual, times]]) => {
    const row = registry.balances.get(`balance:${name}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return [field, (typeof value === 'number' && value >= 0 ? value : usual) * times];
  })) as unknown as QuietBalance;
}
/** A venom works for so long, and so long somebody awake is slowed by a dart that should have put them to sleep. */
export const DART_TICKS = 4 * AUTHORITY_HZ;

export type QuietTool = 'pipe' | 'cosh' | 'cloth' | 'line';
/**
 * Two of the moves have to be learned, and nobody teaches them yet: the bowstring as a `line`, and the `waxed` dart. This is the one
 * switch for both; it will ask what somebody has learned. As long as it says no, nothing is offered and the world refuses.
 */
export const knowsLearnedMoves = (): boolean => false;
export const isLearnedMove = (tool: QuietTool, dart: Dart | null): boolean => tool === 'line' || tool === 'pipe' && dart === 'waxed';
/** After a learned move, so long until the next one. The fall comes so long after the dart. */
export const LEARNED_REST_TICKS = 90 * AUTHORITY_HZ, FALL_TICKS = 3 * AUTHORITY_HZ;
/** The tool a thing in the hand is, by the name of the item. */
export const QUIET_TOOLS: Readonly<Record<string, QuietTool>> = { blowpipe: 'pipe', cosh: 'cosh', sleeping_cloth: 'cloth', bowstring: 'line' };
/** So long it takes, standing still. */
export const QUIET_TICKS: Readonly<Record<QuietTool, number>> = { pipe: AUTHORITY_HZ, cosh: 0, cloth: AUTHORITY_HZ, line: 2 * AUTHORITY_HZ };
/** A waxed dart wants a longer look along the pipe. */
export const quietTicks = (tool: QuietTool, dart: Dart | null): number => QUIET_TICKS[tool] + (dart === 'waxed' ? AUTHORITY_HZ : 0);
export type Dart = 'plain' | 'sleep' | 'poison' | 'waxed' | 'numbing';
export const DARTS: Readonly<Record<string, Dart>> = { dart_plain: 'plain', dart_sleep: 'sleep', dart_poison: 'poison', dart_numbing: 'numbing', dart_waxed: 'waxed' };

/** Bones and spirits: daylight hurts them, and they neither breathe nor bleed. */
export const isUndead = (kind: string): boolean => /^(?:rogue_)?skeleton|skull|ghost|wraith/u.test(kind);

/** An arm's length. */
export const ARM_TILES = 1.4;
/** Whoever drags holds the sleeper so far away, and loses them beyond the second. */
export const DRAG_TILES = .8, DRAG_LOST_TILES = 1.8;

export interface ToolTarget {
  /** `person`: an enemy of human shape; `beast`: any other that breathes; `lifeless`: bone, stone and fire. */
  readonly nature: 'person' | 'beast' | 'lifeless' | 'guard';
  readonly might: 'common' | 'strong' | 'boss';
  /** Knows of nobody. */ readonly calm: boolean;
  readonly asleep: boolean;
  /** A guard who was put to sleep a while ago. */ readonly wary: boolean;
}
/** What comes of it. Null: there is no use trying, so nothing is offered and nothing is used up. */
export type QuietOutcome = 'falls' | 'sleeps' | 'shakes_off' | 'slowed' | 'poisoned' | 'hurt' | null;
export function quietOutcome(tool: QuietTool, dart: Dart | null, target: ToolTarget): QuietOutcome {
  const { nature, might, calm, asleep, wary } = target;
  if (isLearnedMove(tool, dart)) {
    // Only common people out of town who know of nobody. Never a guard, never the great.
    if (nature !== 'person' || might === 'boss') return null;
    if (calm && might === 'common') return 'falls';
    return tool === 'pipe' ? 'poisoned' : calm ? 'shakes_off' : null;
  }
  if (tool === 'pipe' && dart !== 'sleep') {
    if (dart === null || nature === 'guard') return null;
    if (dart === 'numbing') return nature === 'lifeless' ? null : 'slowed';
    return dart === 'plain' ? 'hurt' : nature === 'lifeless' ? null : 'poisoned';
  }
  // Only people lie down.
  if (asleep || might === 'boss' || nature !== 'person' && nature !== 'guard') return null;
  if (nature === 'guard') return calm && !wary ? 'sleeps' : null;
  if (tool === 'pipe') return calm && might === 'common' ? 'sleeps' : 'slowed';
  return !calm ? null : might === 'common' ? 'sleeps' : 'shakes_off';
}

const apart = (a: Vec2Fixed, b: Vec2Fixed): number => Math.hypot(a.x - b.x, a.y - b.y) / TILE_SIZE_FIXED;
/** A dart comes from any side. The cosh and the cloth need the back of somebody and the low walk. */
export function quietReach(tool: QuietTool, actor: Vec2Fixed & { readonly low: boolean }, target: Vec2Fixed & { readonly facing: WatcherFacing }, dartTiles: number, dart: Dart | null = null): boolean {
  return tool === 'pipe' ? apart(actor, target) <= dartTiles && (dart !== 'waxed' || actor.low) : actor.low && apart(actor, target) <= ARM_TILES && standsBehind(target, actor);
}
export const dragReach = (actor: Vec2Fixed, sleeper: Vec2Fixed): boolean => apart(actor, sleeper) <= ARM_TILES;
/** Where the sleeper lies after a step of whoever drags them: they trail behind. Null: they stay where they are. */
export function trails(actor: Vec2Fixed, sleeper: Vec2Fixed): Vec2Fixed | null {
  const far = apart(actor, sleeper);
  if (far <= DRAG_TILES) return null;
  const share = DRAG_TILES / far;
  return { x: Math.round(actor.x + (sleeper.x - actor.x) * share), y: Math.round(actor.y + (sleeper.y - actor.y) * share) };
}
/** A clear head brews and aims better: three in a hundred more for each point of Intelligence above the first ten. */
export const venomCenti = (balance: QuietBalance, intelligence: number): number => Math.round(balance.venomCenti * (1 + .03 * Math.max(0, intelligence - 10)));
