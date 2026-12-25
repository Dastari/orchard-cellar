import type { LoadedAsset } from '@orchard/ui';
import { groupFrame } from './actor-animation.js';

/**
 * Our own drawn monsters (`foe_…` sprites) and which picture of them is shown. Their groups are `idle_`, `walk_`, `run_`,
 * `hurt_` and for each attack `<clip>_tell_`, `<clip>_act_`, `<clip>_end_`, all with `down`, `right` or `up`; `defeat` and
 * `sleep` are drawn once. An attack does not run by the clock: its pictures are spread over the ticks of the wind-up, the
 * blow and the rest after it, so what is seen is what the server counts.
 *
 * A new monster is one line in `FOE_ACTORS`: `npcKind` of its row in `enemies.json`, name of its sprite.
 */
export const FOE_ACTORS = [
  ['moor_wolf', 'foe_moor_wolf'], ['moor_tusker', 'foe_moor_tusker'], ['crag_hurler', 'foe_crag_hurler'],
  ['web_spider', 'foe_web_spider'], ['bark_walker', 'foe_bark_walker'], ['wild_stag', 'foe_wild_stag'],
  ['shore_crab', 'foe_shore_crab'], ['angry_bees', 'foe_angry_bees'], ['old_boar', 'foe_old_boar'],
  ['bog_crawler', 'foe_bog_crawler'], ['leech_swarm', 'foe_leech_swarm'], ['marsh_light', 'foe_marsh_light'],
  ['sand_scorpion', 'foe_sand_scorpion'], ['bandaged_dead', 'foe_bandaged_dead'],
  ['coil_snake', 'foe_coil_snake'], ['clay_blower', 'foe_clay_blower'], ['snap_plant', 'foe_snap_plant'],
  ['spore_folk', 'foe_spore_folk'], ['puffball', 'foe_puffball'],
  ['ice_wolf', 'foe_ice_wolf'], ['frost_shambler', 'foe_frost_shambler'], ['frost_owl', 'foe_frost_owl'],
  ['shard_crawler', 'foe_shard_crawler'], ['shade', 'foe_shade'],
] as const;

/** What the client knows of an attack: a row of `enemy_attack` and the picture its ability names. */
export interface FoeBlow {
  readonly startedTick: bigint;
  readonly tellTicks: number;
  readonly activeTicks: number;
  readonly recoveryTicks: number;
  readonly clip?: string;
}
export type FoeBlowPart = 'tell' | 'act' | 'end';
export interface FoeBlowMoment {
  readonly clip: string;
  readonly part: FoeBlowPart;
  /** How much of this part is over, from 0 up to but not including 1. */
  readonly progress: number;
  readonly ticks: number;
}
/** Where an attack is at a tick, or null before it and after it. */
export function foeBlowMoment(blow: FoeBlow, tick: bigint): FoeBlowMoment | null {
  let ticks = Number(tick - blow.startedTick);
  if (ticks < 0) return null;
  for (const [part, length] of [['tell', blow.tellTicks], ['act', blow.activeTicks], ['end', blow.recoveryTicks]] as const) {
    if (ticks < length) return { clip: blow.clip ?? 'attack', part, progress: ticks / length, ticks };
    ticks -= length;
  }
  return null;
}

/** All that a picture depends on besides the creature itself. */
export interface FoeMoment {
  readonly blow?: FoeBlow | undefined;
  readonly tick: bigint;
  /** Since the last blow it took. */
  readonly hurtMs?: number;
}
export interface FoePicture { readonly animation: string; readonly frameIndex: number }

const HUNTS = new Set(['alert', 'retreat', 'orbit']);
const RESTS = new Set(['sleep', 'dormant']);
const TICKS_PER_SECOND = 20;

/** The picture of a drawn monster, or null for the older sheets, which have no pictures of a wind-up. */
export function foePicture(
  asset: LoadedAsset, activity: string, facing: 'up' | 'down' | 'right', moving: boolean, clock: number, moment: FoeMoment,
): FoePicture | null {
  const groups = asset.metadata.animations, meta = asset.metadata.animationMeta;
  const has = (name: string): boolean => groups[name] !== undefined;
  if (!has(`attack_tell_${facing}`)) return null;
  const by = (animation: string): FoePicture => ({ animation, frameIndex: groupFrame(asset, animation, clock) });
  if (activity === 'defeated') return { animation: 'defeat', frameIndex: Math.min(groupFrame(asset, 'defeat', clock), groups.defeat!.length - 1) };
  const now = moment.blow === undefined ? null : foeBlowMoment(moment.blow, moment.tick);
  if (now !== null) {
    const named = `${now.clip}_${now.part}_${facing}`, animation = has(named) ? named : `attack_${now.part}_${facing}`;
    const count = groups[animation]!.length;
    // A long blow such as a charge has a group that goes round: legs keep their own pace however far it runs.
    return { animation, frameIndex: meta?.[animation]?.loop === true
      ? Math.floor(now.ticks * (meta[animation]?.fps ?? 8) / TICKS_PER_SECOND) % count
      : Math.min(count - 1, Math.floor(now.progress * count)) };
  }
  const hurt = `hurt_${facing}`, hurtFrame = Math.floor((moment.hurtMs ?? Infinity) * (meta?.[hurt]?.fps ?? 8) / 1000);
  if (has(hurt) && hurtFrame >= 0 && hurtFrame < groups[hurt]!.length) return { animation: hurt, frameIndex: hurtFrame };
  if (moving) return by(HUNTS.has(activity) && has(`run_${facing}`) ? `run_${facing}` : `walk_${facing}`);
  return by(RESTS.has(activity) && has('sleep') ? 'sleep' : `idle_${facing}`);
}
