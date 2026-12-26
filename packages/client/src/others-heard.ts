import { soundFor, type WorldSound } from '@orchard/engine/audio/recorded';
import { AUTHORITY_TICK_MS, FIXED_UNITS_PER_PIXEL, goodPoint, hearsNoise, lockForce, noiseReach, PRY_ACTION, reachesGood, TILE_SIZE_FIXED, townLawOf, wildChest, type Gait, type NoiseKind, type StepGround } from '@orchard/sim';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { parseBlowAction, weaponKindOf } from '@orchard/sim/weapon-kinds';
import { blowSounds, blowView } from './blow-trails.js';
import { RUN_PIXELS_PER_SECOND } from './foot-puffs.js';
import { behindWall } from './game-audio.js';

type Point = { readonly x: number; readonly y: number };
type Bounds = Parameters<typeof behindWall>[2];
/** Somebody else, as the world tells of them. */
export interface OtherPlayer extends Point {
  readonly id: string;
  readonly spaceId: number;
  readonly moving: boolean;
  readonly low: boolean;
  readonly deck: boolean;
  readonly authorityTick: bigint;
  readonly actionKind: string;
  readonly actionStartedTick: bigint;
  readonly equippedKind: string;
}
export interface HeardFrom {
  readonly space: number;
  readonly listener: Point;
  readonly tick: bigint;
  readonly registry: ContentRegistry;
  readonly raining: boolean;
  readonly walls: Bounds;
  readonly groundAt: (tileX: number, tileY: number, deck: boolean) => string;
  /** What carries them. In a boat nobody takes a step. */
  readonly mountOf: (id: string) => 'horse' | 'boat' | null;
  /** In the air or on a wall: no foot touches the ground. */
  readonly aloft: (id: string) => boolean;
}

/** People hear like anybody else who is awake. */
export const EARS = { sightTiles: 0, sightDegrees: 0, hearingPermille: 1_000 };
/** A noise is at its faintest where its reach ends, not silent: the sound itself runs out a little further. */
export const FADES = 1.6;
/** Nothing older than this is heard any more, so that whoever arrives does not hear the last blow of everybody there. */
export const FRESH_TICKS = 6n;
/** Tiles between two footfalls, as for the own feet. */
const STRIDE = .81, HOOF_STRIDE = .69, SWIM_STRIDE = 1.3;
const RUN_TILES_PER_TICK = RUN_PIXELS_PER_SECOND * FIXED_UNITS_PER_PIXEL / TILE_SIZE_FIXED * AUTHORITY_TICK_MS / 1_000;
/** Farther than this between two rows is no step: a door, a road stone. */
const SNAP = 1.5;

/** How loud a step is on the ground that the footstep sounds name. */
export function groundLoudness(ground: string): StepGround {
  if (/board|deck|wood|plank|oak_bridge/u.test(ground)) return 'boards';
  if (/stone|slab|paving|setts|brick|cobble|ridge|cliff|rock|highland/u.test(ground)) return 'hard';
  if (/moss|snow|frost|sand|beach|desert|shore|dune|ash/u.test(ground)) return 'hushed';
  return 'soft';
}

interface Track { x: number; y: number; tick: bigint; stride: number; /** The last thing they did, with its tick. */ deed: string; round: number }

/**
 * The steps and the swings of the other players, as far as the rule of noise lets them be heard (`watching.ts` in the sim):
 * a low walk hardly, a run six tiles, a fight ten; rain and a wall halve it. Worked out here from what the world shows
 * anyway, so it asks nothing of the server.
 */
export class OthersHeard {
  private readonly tracks = new Map<string, Track>();
  private round = 0;

  constructor(private readonly emit: (sound: WorldSound, point: Point, space: number) => void) {}

  observe(others: Iterable<OtherPlayer>, from: HeardFrom): void {
    this.round += 1;
    for (const other of others) {
      if (other.spaceId !== from.space) continue;
      const track = this.tracks.get(other.id), deed = `${other.actionKind}@${other.actionStartedTick}`;
      if (track === undefined) {
        this.tracks.set(other.id, { x: other.x, y: other.y, tick: other.authorityTick, stride: 0, deed, round: this.round });
        continue;
      }
      track.round = this.round;
      if (track.deed !== deed) { track.deed = deed; this.swing(other, from); }
      this.step(other, track, from);
    }
    for (const [id, track] of this.tracks) if (track.round !== this.round) this.tracks.delete(id);
  }

  /** A blow begins as a wind-up, which makes no noise yet. */
  private swing(other: OtherPlayer, from: HeardFrom): void {
    if (from.tick > other.actionStartedTick + FRESH_TICKS) return;
    if (other.actionKind === PRY_ACTION) {
      // The sound comes from the lock, as it does for a watcher. The cracks stay private.
      const lock = townLawOf(from.registry)?.locked.find(row => wildChest(row)
        && from.registry.spaces.get(row.space)?.spaceId === other.spaceId && reachesGood(other, row));
      if (lock === undefined) return;
      // The visible item can be an off-hand light or shield. The action identifies the bar.
      const force = lockForce(from.registry, 'pry_bar', lock.lock);
      if (force === null) return;
      const at = goodPoint(lock), tiles = force.noiseTiles * (from.raining ? .5 : 1);
      if (hearsNoise(from.listener, EARS, { ...at, reach: tiles * TILE_SIZE_FIXED }, () => behindWall(from.listener, at, from.walls))) {
        this.emit({ action: 'strike', recording: 'pry_bar', reach: tiles * FADES }, at, from.space);
      }
      return;
    }
    const blow = parseBlowAction(other.actionKind);
    if (blow === null || !blow.struck) return;
    const shown = blowView(from.registry, other.actionKind, other.equippedKind, 0)?.blow;
    if (shown === undefined) return;
    const kind = weaponKindOf(from.registry, other.equippedKind)?.id ?? '';
    // A flurry is heard hit by hit.
    for (let hit = 0; hit < (shown.strikes ?? 1); hit += 1) {
      const later = hit * shown.strike * AUTHORITY_TICK_MS / 1_000;
      for (const sound of blowSounds(shown, kind)) this.noise(other, from, other.low ? 'quiet_blow' : 'fight', 'soft', { ...sound, ...(later === 0 ? {} : { delay: (sound.delay ?? 0) + later }) });
    }
  }

  private step(other: OtherPlayer, track: Track, from: HeardFrom): void {
    const moved = Math.hypot(other.x - track.x, other.y - track.y) / TILE_SIZE_FIXED, ticks = Number(other.authorityTick - track.tick);
    track.x = other.x; track.y = other.y; track.tick = other.authorityTick;
    if (moved === 0) { if (!other.moving) track.stride = 0; return; }
    const mount = from.mountOf(other.id);
    if (moved > SNAP || mount === 'boat' || from.aloft(other.id)) { track.stride = 0; return; }
    track.stride += moved;
    if (track.stride < (mount === null ? STRIDE : HOOF_STRIDE)) return;
    const ground = from.groundAt(Math.floor(other.x / TILE_SIZE_FIXED), Math.floor(other.y / TILE_SIZE_FIXED), other.deck);
    if (mount === null && track.stride < SWIM_STRIDE && /water|river|sea|ocean/u.test(ground)) return;
    track.stride = 0;
    const gait: Gait | 'gallop' = mount === 'horse' ? 'gallop' : other.low ? 'low' : ticks > 0 && moved / ticks >= RUN_TILES_PER_TICK ? 'run' : 'walk';
    this.noise(other, from, gait, groundLoudness(ground), { action: 'step', kind: mount ?? ground, gain: mount === null ? .72 : 1.14 });
  }

  private noise(other: OtherPlayer, from: HeardFrom, kind: NoiseKind, ground: StepGround, sound: WorldSound): void {
    const reach = noiseReach(kind, { ground, rain: from.raining });
    let wall: boolean | undefined;
    const walled = () => wall ??= behindWall(from.listener, other, from.walls);
    if (!hearsNoise(from.listener, EARS, { x: other.x, y: other.y, reach }, walled)) return;
    if (sound.action === 'step' && kind !== 'gallop') {
      const surface = soundFor(sound);
      if (surface !== 'splash' && walled()) sound = { ...sound, recording: 'step_wall' };
      else if (ground === 'soft' && (surface === 'step_grass' || surface === 'leaves')) sound = { ...sound, recording: 'step_rug' };
    }
    this.emit({ ...sound, reach: reach / TILE_SIZE_FIXED * FADES }, other, from.space);
  }
}
