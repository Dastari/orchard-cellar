import { abilityPlaces, type AbilityCast, type CombatAbilityDefinitionId, type CombatAbilityFields } from '@orchard/sim';
import type { Recording, WorldSound } from '@orchard/engine/audio/recorded';
import { bossPhase, isBossKind } from './boss-view.js';
import type { OverworldView } from './net/overworld-connection.js';

/**
 * What a great foe sounds like (wiki: Systems/Bosses), made of the recordings the game has. Every blow is heard twice: when it
 * begins, in the voice of the foe, and where it comes down, in the voice of what comes down. So a player who looks elsewhere
 * is warned as well.
 */
type Voice = readonly [recording: Recording, pitch: number];
const VOICES: Readonly<Record<string, Voice>> = {
  river_giant: ['roar', 0.6], parasol_queen: ['steam', 0.72], rime_stag: ['howl', 1.25], walking_ruin: ['bell', 0.5], storm_bird: ['gull', 0.46], crystal_wyrm: ['chime', 0.42],
};
/** By the drawing of what comes down (`projectile`). */
const LANDINGS: Readonly<Record<string, Voice>> = {
  bridge_stone: ['stone', 0.72], ground_break: ['stone', 0.56], wave: ['splash', 0.66], small_cap: ['pop', 0.7], root_burst: ['wood_cracking', 0.8], spore_cloud: ['steam', 0.8], sink_mound: ['wood_cracking', 0.6],
  icicle: ['wood_cracking', 1.5], ice_spikes: ['wood_cracking', 1.3], ice_shard: ['chime', 1.4], frost_step: ['gust', 1.1],
  castle_stone: ['stone', 0.6], tower_break: ['wood_falling', 0.62], fire_arrow: ['coals', 1], bell_wave: ['bell', 0.62],
  storm_feather: ['blade', 0.9], sky_bolt: ['thunder', 1.1], wind_gust: ['gust', 0.7],
  crystal_spike: ['chime', 0.8], crystal_shard: ['chime', 1.2], crystal_shard_land: ['stone', 0.8], crystal_mound: ['stone', 0.5],
};
const SWING: Voice = ['sweep', 0.62];
export interface BlowCue { readonly at: number; readonly x: number; readonly y: number; readonly sound: WorldSound }
const sound = ([recording, pitch]: Voice, gain: number): WorldSound => ({ action: 'spell', recording, pitch, gain });

/** All that is heard of one blow, in ticks since it began and at places of the world. */
export function blowCues(kind: string, ability: CombatAbilityFields, cast: AbilityCast): readonly BlowCue[] {
  const voice = VOICES[kind];
  if (voice === undefined) return [];
  // What cannot be stopped is announced louder.
  const cues: BlowCue[] = [{ at: 0, x: cast.originX, y: cast.originY, sound: sound(voice, ability.stoppable === false ? 0.62 : 0.34) }];
  const lands = LANDINGS[ability.projectile ?? ''] ?? SWING;
  if (ability.form === 'lob' || ability.form === 'patch') abilityPlaces(ability, cast).forEach((place, index) => cues.push({ at: cast.tellTicks + index * (ability.everyTicks ?? 0), x: place.x, y: place.y, sound: sound(lands, index === 0 ? 0.6 : 0.42) }));
  else if (ability.form === 'leap') cues.push({ at: cast.tellTicks + cast.activeTicks - 1, x: cast.targetX, y: cast.targetY, sound: sound(lands, 0.7) });
  else cues.push({ at: cast.tellTicks, x: cast.originX, y: cast.originY, sound: sound(lands, 0.56) });
  return cues;
}

type Snapshot = Pick<OverworldView, 'enemyAttacks' | 'enemyFights' | 'enemyPatches' | 'outdoorEnemyProfiles' | 'clock' | 'content' | 'npcs'>;
export class BossSounds {
  private readonly blows = new Map<bigint, { readonly sequence: string; readonly startedTick: bigint; readonly cues: readonly BlowCue[]; heard: number }>();
  private readonly phases = new Map<bigint, { cue: bigint; fallen: boolean }>();
  constructor(private readonly play: (sound: WorldSound, place: { readonly x: number; readonly y: number }, spaceId: number) => void) {}

  /** Once per frame. Whoever comes late hears nothing of what is over. */
  update(snapshot: Snapshot, tick: bigint): void {
    for (const profile of snapshot.outdoorEnemyProfiles ?? []) {
      if (!isBossKind(profile.enemyKind) || VOICES[profile.enemyKind] === undefined) continue;
      const npc = snapshot.npcs.get(profile.npcId), voice = VOICES[profile.enemyKind]!;
      if (npc === undefined) { this.phases.delete(profile.npcId); this.blows.delete(profile.npcId); continue; }
      const phase = bossPhase(snapshot, profile.npcId), fallen = npc.health === 0, before = this.phases.get(profile.npcId), cue = phase?.cueUntil ?? 0n;
      if (before !== undefined && !fallen && cue > before.cue && cue > tick) this.play(sound(voice, 0.9), npc, npc.spaceId);
      if (before !== undefined && fallen && !before.fallen) { this.play(sound([voice[0], voice[1] * 0.8], 0.8), npc, npc.spaceId); this.play({ ...sound(['wood_falling', 0.6], 0.6), delay: 0.7 }, npc, npc.spaceId); }
      this.phases.set(profile.npcId, { cue, fallen });
      const row = snapshot.enemyAttacks?.get(profile.npcId);
      if (row !== undefined && row.ability !== '' && row.activeTicks > 0 && this.blows.get(profile.npcId)?.sequence !== String(row.sequence)) {
        const ability = snapshot.content.registry.combatAbilities.get(`combat_ability:${row.ability}` as CombatAbilityDefinitionId), now = Number(tick - row.startedTick);
        if (ability !== undefined) this.blows.set(profile.npcId, { sequence: String(row.sequence), startedTick: row.startedTick, cues: blowCues(profile.enemyKind, ability, row), heard: now > 4 ? now : -1 });
      }
      const blow = this.blows.get(profile.npcId);
      if (blow === undefined) continue;
      const now = Number(tick - blow.startedTick);
      if (!fallen) for (const each of blow.cues) if (each.at > blow.heard && each.at <= now) this.play(each.sound, each, npc.spaceId);
      blow.heard = Math.max(blow.heard, now);
    }
  }
}
