import { fighterLevel, levelBalance, levelBand, skillLevelForExperience, runtimeProgression, wornItemLevels, type LevelBand } from '@orchard/sim';
import type { OverworldView } from './net/overworld-connection.js';

/** How strong an enemy is against the player who looks at it. The same rules as the world's (`combat-level.ts`). */
export interface PlateLevel { readonly value: number; readonly band: Exclude<LevelBand, 'none'> }

let known: { readonly at: number; readonly tracks: unknown; readonly level: number } | null = null;
/** Read again twice a second: every enemy in sight asks for it in every frame. */
export function ownFighterLevel(snapshot: Pick<OverworldView, 'content' | 'skillTracks' | 'playerCells'>, now: number): number {
  if (known !== null && known.tracks === snapshot.skillTracks && now >= known.at && now < known.at + 500) return known.level;
  const { registry } = snapshot.content, progression = runtimeProgression(registry), tracks = [...snapshot.skillTracks];
  const skill = (track: string): number => skillLevelForExperience(tracks.find(row => row.track === track)?.experience ?? 0n, progression);
  const level = fighterLevel(levelBalance(registry), { combat: skill('combat'), magic: skill('magic'), itemLevels: wornItemLevels(registry, snapshot.playerCells.carried()) });
  known = { at: now, tracks: snapshot.skillTracks, level };
  return level;
}
export function plateLevel(snapshot: Pick<OverworldView, 'content' | 'skillTracks' | 'playerCells' | 'outdoorEnemyProfiles'>, npcId: bigint, now: number): PlateLevel | undefined {
  const value = snapshot.outdoorEnemyProfiles?.get(npcId)?.level ?? 0;
  if (value === 0) return undefined;
  return { value, band: levelBand(levelBalance(snapshot.content.registry), value, ownFighterLevel(snapshot, now)) as PlateLevel['band'] };
}
