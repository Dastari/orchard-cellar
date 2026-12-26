import type { FoeBlow, FoeMoment } from '@orchard/engine/foe-art';
import { foeMissilesAt, thrownTicks, type FoeMissileSprite } from '@orchard/engine/foe-missiles';
import { runtimeHearthEnemyDefinition } from '@orchard/sim/hearth-encounters';
import type { OverworldView } from './net/overworld-connection.js';

type Snapshot = Pick<OverworldView, 'enemyAttacks' | 'outdoorEnemyProfiles' | 'clock' | 'content'>;

type Attack = { readonly pattern: string; readonly ability?: string };
/** The server writes the short name of an ability, without its kind. */
const abilityOf = (snapshot: Snapshot, attack: Attack) => attack.ability ? snapshot.content.registry.combatAbilities.get(`combat_ability:${attack.ability}`) : undefined;

/** Which pictures an attack plays: those its ability names, or `special` for the second attack of an enemy without abilities. */
export function foeClip(snapshot: Snapshot, npcId: bigint, attack: Attack): string {
  if (attack.ability) return abilityOf(snapshot, attack)?.clip ?? 'attack';
  const kind = snapshot.outdoorEnemyProfiles?.get(npcId)?.enemyKind;
  const enemy = kind === undefined ? null : runtimeHearthEnemyDefinition(snapshot.content.registry, kind);
  return enemy !== null && attack.pattern !== enemy.pattern && attack.pattern === enemy.behavior.alternateAttack?.pattern ? 'special' : 'attack';
}

/** What a drawn monster does at this moment: its attack, and how long ago it was struck. */
export function foeMomentOf(snapshot: Snapshot, npcId: bigint, hurtMs: number): FoeMoment {
  const attack = snapshot.enemyAttacks?.get(npcId), ability = attack === undefined ? undefined : abilityOf(snapshot, attack);
  // Something thrown must leave the hand before it can strike: those ticks of the wind-up already belong to the throw.
  const thrown = attack === undefined || ability === undefined ? 0 : thrownTicks(ability, attack.tellTicks);
  const blow: FoeBlow | undefined = attack === undefined ? undefined : { startedTick: attack.startedTick, tellTicks: attack.tellTicks - thrown,
    activeTicks: attack.activeTicks + thrown, recoveryTicks: attack.recoveryTicks, clip: foeClip(snapshot, npcId, attack) };
  return { blow, tick: snapshot.clock?.authorityTick ?? 0n, hurtMs };
}

/** Everything monsters have in the air or have just thrown down. */
export function foeMissilesOf(snapshot: Snapshot, spaceId: number): readonly { readonly key: string; readonly elevation: number; readonly missile: FoeMissileSprite }[] {
  return [...snapshot.enemyAttacks ?? []].flatMap(attack => {
    const ability = attack.spaceId === spaceId ? abilityOf(snapshot, attack) : undefined;
    return ability === undefined ? [] : foeMissilesAt(ability, attack, snapshot.clock?.authorityTick ?? 0n)
      .map((missile, index) => ({ key: `${attack.npcId}:${index}`, elevation: attack.elevation, missile }));
  });
}
