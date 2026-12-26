import { CALM_ACTIVITIES } from './watch-marks.js';
import type { MusicContextUpdate } from '@orchard/engine/audio/audio-bus';
import type { MusicZone } from '@orchard/engine/audio/music-director';
import type { SpaceDefinition } from '@orchard/sim';

/** Grounds without music of their own yet play that of their nearest kin. */
const DELVE_MUSIC_KIN: Readonly<Record<string, string>> = { roots: 'cave', ice: 'cave', drowned: 'dungeon', caps: 'cave', sands: 'dungeon' };

/** Coarse music zone and mood tags for the space the player is in. */
export function musicSpaceContext(space: Pick<SpaceDefinition, 'generator' | 'environment' | 'audioBed' | 'rogueRoom'>): { zone: MusicZone; tags: string[] } {
  if (space.rogueRoom !== undefined) {
    const { theme, roomKind } = space.rogueRoom, kin = DELVE_MUSIC_KIN[theme];
    return { zone: 'delve', tags: [`delve:${theme}`, ...(kin === undefined ? [] : [`delve:${kin}`]), `room:${roomKind}`] };
  }
  if (space.generator === 'delve_lobby') return { zone: 'delve', tags: ['delve:lobby'] };
  if (space.audioBed === 'cave') return { zone: 'cellar', tags: [] };
  if (space.environment === 'indoor') return { zone: 'interior', tags: [] };
  if (space.generator === 'homestead') return { zone: 'homestead', tags: [] };
  return { zone: 'overworld', tags: [] };
}

export interface CombatObservation {
  readonly nowMs: number;
  /** An awake, living enemy is within engagement range of the player. */
  readonly hostileNearby: boolean;
  /** The player landed a hit on an enemy this frame. */
  readonly struckEnemy: boolean;
}

/**
 * Turns per-frame combat evidence into a steady "in combat" signal. A hit keeps the
 * signal up for a few seconds so a fight with pauses between swings stays one fight.
 * The music director adds its own exit hold on top of this.
 */
export class CombatMusicSignal {
  private lastEngagedMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly holdMs = 4_000) {}

  observe(observation: CombatObservation): boolean {
    if (observation.hostileNearby || observation.struckEnemy) this.lastEngagedMs = observation.nowMs;
    return observation.nowMs - this.lastEngagedMs <= this.holdMs;
  }

  reset(): void { this.lastEngagedMs = Number.NEGATIVE_INFINITY; }
}

export interface SailingObservation {
  readonly nowMs: number;
  /** True while in the topside overworld; indoors/delves clear sailing immediately. */
  readonly topside: boolean;
  /** Player is aboard a sailing vessel (not on foot, horse, rowing boat, or ferry). */
  readonly aboard: boolean;
  /** Vessel is on open sea water (not a harbour, harbour mouth, river, or pond). */
  readonly openWater: boolean;
  /** Anchor is up, sails are raised above neutral, and wind is blowing. */
  readonly sailsSet: boolean;
  /** Full sail is set. */
  readonly fullSail: boolean;
  /** Vessel is making headway under sail (above poling speed). */
  readonly underWay: boolean;
}

export interface SailingMusicState {
  readonly sea: boolean;
  readonly fullSail: boolean;
}

/**
 * Turns per-frame sailing evidence into steady open-sea and full-sail signals.
 * A boat lying still, in a harbour, or on a river never triggers sea music; once
 * under way on open water, short stops, tacking, or stepping off for a moment
 * hold the state so the music does not jump.
 */
export class SailingMusicSignal {
  private lastSeaMs = Number.NEGATIVE_INFINITY;
  private lastFullSailMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly holdMs = 10_000) {}

  observe(observation: SailingObservation): SailingMusicState {
    if (!observation.topside) {
      this.reset();
      return { sea: false, fullSail: false };
    }
    const rawSea = observation.aboard && observation.openWater && observation.sailsSet && observation.underWay;
    const rawFull = rawSea && observation.fullSail;
    if (rawSea) this.lastSeaMs = observation.nowMs;
    if (rawFull) this.lastFullSailMs = observation.nowMs;
    const sea = observation.nowMs - this.lastSeaMs <= this.holdMs;
    const fullSail = sea && observation.nowMs - this.lastFullSailMs <= this.holdMs;
    return { sea, fullSail };
  }

  reset(): void {
    this.lastSeaMs = Number.NEGATIVE_INFINITY;
    this.lastFullSailMs = Number.NEGATIVE_INFINITY;
  }
}

export interface HostileCandidate {
  readonly x: number;
  readonly y: number;
  readonly health: number;
  readonly spaceId: number;
  readonly wanderDirection: string;
  readonly elite?: boolean;
}

/** Count living opponents in engagement range, ignoring unopened camps, whoever has noticed nobody, and other spaces. */
export function nearbyThreat(
  enemies: Iterable<HostileCandidate>,
  player: { readonly x: number; readonly y: number },
  spaceId: number,
  radius: number,
) {
  let count = 0;
  let elite = false;
  const limit = radius * radius;
  for (const enemy of enemies) {
    if (enemy.spaceId !== spaceId || enemy.health <= 0 || enemy.wanderDirection === 'dormant' || enemy.wanderDirection === 'asleep'
      || CALM_ACTIVITIES.has(enemy.wanderDirection)) continue;
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    if (dx * dx + dy * dy > limit) continue;
    count++;
    elite ||= enemy.elite === true;
    if (count === 4) break;
  }
  return { count, elite };
}

/** Assemble the music context update for one frame. */
export function worldMusicContext(input: {
  readonly space: Pick<SpaceDefinition, 'generator' | 'environment' | 'audioBed' | 'rogueRoom'>;
  readonly biome: string | null;
  readonly raining: boolean;
  readonly inn?: boolean;
  readonly combat: boolean;
  readonly sailing?: SailingMusicState;
}): MusicContextUpdate {
  const base = musicSpaceContext(input.space);
  const atSea = base.zone === 'overworld' && input.sailing?.sea === true;
  const zone: MusicZone = atSea ? 'sea' : base.zone;
  const tags = [...base.tags];
  if (zone === 'interior' && input.inn) tags.push('room:inn');
  if (atSea && input.sailing?.fullSail) tags.push('sail:full');
  return {
    scene: 'world',
    zone,
    biome: zone === 'overworld' || zone === 'homestead' || zone === 'sea' ? input.biome : null,
    weather: input.raining ? 'rain' : 'clear',
    combat: input.combat,
    tags,
  };
}

interface EncounterFrame {
  readonly time: number;
  readonly space: number;
  readonly moving: boolean;
  readonly combat: boolean;
  readonly struck: boolean;
  readonly health: number | undefined;
  readonly winded: boolean;
  readonly defence: { readonly kind: string; readonly startedTick: bigint; readonly readyTick: bigint } | null;
  readonly nearby: ReturnType<typeof nearbyThreat>;
  readonly run: {
    readonly phase: string; readonly roomKind: string; readonly wave: number;
    readonly maximumWaves: number; readonly theme: string;
  } | null;
}

/** A restored health bar and a teleport arrive in the same network update.
 * Watch the recovery signature and the previous run, never hold player input. */
export class EncounterMusic {
  private last: EncounterFrame | undefined;
  private level = 0;
  private abandonUntil = -Infinity;
  private recoveryTick: bigint | undefined;

  abandon(now: number): void { this.abandonUntil = now + 12; }

  observe(frame: EncounterFrame) {
    const previous = this.last;
    this.last = frame;
    const { defence, run, time } = frame;
    const longRecovery = defence?.kind === 'recovery' && defence.readyTick - defence.startedTick >= 60n;
    const knockout = longRecovery && defence.startedTick !== this.recoveryTick && frame.winded;
    if (longRecovery && frame.winded) this.recoveryTick = defence.startedTick;
    const lost = previous?.run?.phase === 'combat' && !run && time > this.abandonUntil;
    const defeated = !!previous && (knockout || lost || (frame.health === 0 && (previous.health ?? 0) > 0));
    const room = run?.phase === 'combat' ? run : null;
    const active = !defeated && (run ? !!room : frame.combat);
    const boss = room?.roomKind === 'boss';
    const finale = room && room.maximumWaves > 1 && room.wave + 1 === room.maximumWaves;
    const hard = room?.roomKind === 'elite' || finale || frame.nearby.elite || frame.nearby.count >= 4;
    const previousLevel = this.level;
    // Hold the strongest ordinary arrangement through a pack thinning out.
    // Never carry a guardian out of a boss room or inherit its permissions.
    const held = previous?.space === frame.space && previousLevel < 4 ? previousLevel : 0;
    const level = !active ? 0 : boss ? 4 : hard ? 3 : Math.max(held, room || frame.nearby.count > 1 ? 2 : 1);
    this.level = level;
    const tags = level === 4 ? ['fight:guardian'] : level === 3 ? ['fight:pressure'] : [];
    const interrupt = !defeated && !!previous
      && (frame.struck || (active && !previousLevel) || frame.space !== previous.space);
    const guardian = level === 4 && finale ? room.theme : null;
    return { defeated, interrupt, moving: frame.moving, active, tags, level, guardian,
      intensity: level === 4 ? (room?.wave ? 3 : 2) : level };
  }
}
