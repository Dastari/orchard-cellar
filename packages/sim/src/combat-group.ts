import type { EnemyGroup } from './content/enemy-fight-definition.js';
import type { CombatPoint } from './combat-actions.js';
import { TILE_SIZE_FIXED as T } from './state.js';

/** Enemies that fight as a group (wiki: Systems/Enemy Abilities#Groups): who goes at somebody, who comes from the side, who
 * keeps away and who guards its place. */
export interface GroupStep { readonly target: CombatPoint; readonly activity: 'alert' | 'aim' | 'retreat' | 'orbit'; readonly moving: boolean }

/** How far aside a flanker goes, seen from its victim, and from where on it comes straight. */
const FLANK_TURN = Math.PI / 3, FLANK_STRAIGHT_TILES = 2.25;
/** The step of its part. `step` is the one it would take by itself; `side` tells the two flanks apart. */
export function groupStep(group: EnemyGroup | undefined, step: GroupStep, npc: CombatPoint & { readonly homeX: number; readonly homeY: number }, victim: CombatPoint, side: boolean): GroupStep {
  const dx = npc.x - victim.x, dy = npc.y - victim.y, away = Math.hypot(dx, dy), keep = (group?.keepTiles ?? 5) * T;
  switch (group?.role) {
    case 'flank': {
      if (away <= FLANK_STRAIGHT_TILES * T) return step;
      const turn = Math.atan2(dy, dx) + (side ? FLANK_TURN : -FLANK_TURN), reach = away * 0.6;
      return { target: { x: Math.round(victim.x + Math.cos(turn) * reach), y: Math.round(victim.y + Math.sin(turn) * reach) }, activity: 'alert', moving: true };
    }
    case 'back':
      if (away < keep * 0.7 && away > 0) return { target: { x: npc.x + dx / away * T, y: npc.y + dy / away * T }, activity: 'retreat', moving: true };
      return away <= keep ? { target: npc, activity: 'aim', moving: false } : step;
    case 'guard': {
      // It comes to the edge of its place, and no further.
      const fromHome = Math.hypot(victim.x - npc.homeX, victim.y - npc.homeY);
      if (fromHome <= keep) return step;
      const edge = { x: npc.homeX + (victim.x - npc.homeX) / fromHome * keep, y: npc.homeY + (victim.y - npc.homeY) / fromHome * keep };
      return Math.hypot(edge.x - npc.x, edge.y - npc.y) <= T * 0.3 ? { target: npc, activity: 'aim', moving: false } : { target: edge, activity: 'alert', moving: true };
    }
    default: return step;
  }
}
/** For so long somebody hurt runs, once in a fight. */
export const FLEE_TICKS = 60;
/** Where it runs: to the nearest of its friends that still stands, or home when it is the last. */
export function fleeTarget(npc: CombatPoint & { readonly homeX: number; readonly homeY: number }, friends: readonly CombatPoint[]): CombatPoint {
  const far = (at: CombatPoint): number => Math.hypot(at.x - npc.x, at.y - npc.y);
  return friends.reduce<CombatPoint | null>((best, friend) => far(friend) > T && (best === null || far(friend) < far(best)) ? friend : best, null) ?? { x: npc.homeX, y: npc.homeY };
}
