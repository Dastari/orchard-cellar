import type { CombatAbilityDefinitionId } from '@orchard/sim';
import { drawEliteCrest, drawEliteRing, eliteMarkOf, type EliteMark, type EliteView } from '@orchard/engine/elite-mark';
import type { OverworldView } from './net/overworld-connection.js';

type Snapshot = Pick<OverworldView, 'outdoorEnemyProfiles' | 'enemyFights' | 'clock' | 'content'>;
export interface EliteLook { readonly mark: EliteMark; readonly shieldStones: number }

/** How an elite is marked (wiki: Systems/Bosses), or null for an ordinary enemy. A shield shows how much of it is left, in thirds. */
export function eliteLookOf(snapshot: Snapshot, npcId: bigint): EliteLook | null {
  const profile = snapshot.outdoorEnemyProfiles?.get(npcId), slug = profile?.elite ?? '', mark = slug === '' ? undefined : eliteMarkOf(slug);
  if (profile === undefined || mark === undefined) return null;
  const fight = snapshot.enemyFights?.get(npcId), whole = snapshot.content.registry.combatAbilities.get(`combat_ability:${slug}` as CombatAbilityDefinitionId)?.self?.shieldPermille;
  const held = fight === undefined || whole === undefined || fight.shieldUntil <= (snapshot.clock?.authorityTick ?? 0n) ? 0 : fight.shieldCenti / (profile.maximumHealth * whole / 10);
  return { mark, shieldStones: Math.min(3, Math.ceil(held * 3)) };
}
/** Its ring under it and its crest over it. */
export function drawElite(context: CanvasRenderingContext2D, { mark, shieldStones }: EliteLook, body: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  seconds: number, view: EliteView, drawEnemy: () => void): void {
  drawEliteRing(context, mark, body.x, body.y, body.width, seconds, view);
  drawEnemy();
  drawEliteCrest(context, mark, body.x, body.y, body.height, seconds, view, { shieldStones });
}
