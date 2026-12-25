import type { FoeBlow, FoeMoment } from '@orchard/engine/foe-art';
import { runtimeHearthEnemyDefinition } from '@orchard/sim/hearth-encounters';
import type { CombatAbilityDefinitionId } from '@orchard/sim';
import type { OverworldView } from './net/overworld-connection.js';

type Snapshot = Pick<OverworldView, 'enemyAttacks' | 'outdoorEnemyProfiles' | 'clock' | 'content'>;

/** Which pictures an attack plays: those its ability names, or `special` for the second attack of an enemy without abilities. */
export function foeClip(snapshot: Snapshot, npcId: bigint, attack: { readonly pattern: string; readonly ability?: string }): string {
  if (attack.ability) return snapshot.content.registry.combatAbilities.get(attack.ability as CombatAbilityDefinitionId)?.clip ?? 'attack';
  const kind = snapshot.outdoorEnemyProfiles?.get(npcId)?.enemyKind;
  const enemy = kind === undefined ? null : runtimeHearthEnemyDefinition(snapshot.content.registry, kind);
  return enemy !== null && attack.pattern !== enemy.pattern && attack.pattern === enemy.behavior.alternateAttack?.pattern ? 'special' : 'attack';
}

/** What a drawn monster does at this moment: its attack, and how long ago it was struck. */
export function foeMomentOf(snapshot: Snapshot, npcId: bigint, hurtMs: number): FoeMoment {
  const attack = snapshot.enemyAttacks?.get(npcId);
  const blow: FoeBlow | undefined = attack === undefined ? undefined : { startedTick: attack.startedTick, tellTicks: attack.tellTicks,
    activeTicks: attack.activeTicks, recoveryTicks: attack.recoveryTicks, clip: foeClip(snapshot, npcId, attack) };
  return { blow, tick: snapshot.clock?.authorityTick ?? 0n, hurtMs };
}
