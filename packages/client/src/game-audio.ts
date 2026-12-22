import { clockMinutesAtDayProgress, TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldSound, Recording } from '@orchard/engine/audio/recorded';

type Point = { readonly x: number; readonly y: number };
type Bounds = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
type Actor = Point & { readonly id: bigint; readonly spaceId: number; readonly kind: string; readonly health: number };
interface Scene {
  readonly space: number;
  readonly biome: string;
  readonly cave: boolean;
  readonly indoor: boolean;
  readonly raining: boolean;
  readonly day: number;
  readonly mount: 'horse' | 'boat' | null;
  readonly window: string | null;
  readonly balance: bigint | undefined;
  readonly health?: number | undefined;
  readonly combat?: boolean;
  readonly chest?: bigint | undefined;
  readonly npcs: Iterable<Actor>;
  readonly machines: Iterable<{
    readonly id: bigint; readonly spaceId: number; readonly tileX: number; readonly tileY: number;
    readonly kind: string; readonly open: boolean; readonly lit: boolean; readonly carriedBy?: unknown;
    readonly processStartTick?: bigint | undefined; readonly smeltStartTick?: bigint | undefined;
  }>;
  readonly walls: readonly Bounds[];
}

/** Test the open segment. A source or listener inside its own obstacle is not hidden by it. */
export function behindWall(from: Point, to: Point, obstacles: readonly Bounds[]): boolean {
  const dx = to.x - from.x, dy = to.y - from.y;
  for (const b of obstacles) {
    if (Math.max(from.x, to.x) < b.left || Math.min(from.x, to.x) > b.right
      || Math.max(from.y, to.y) < b.top || Math.min(from.y, to.y) > b.bottom) continue;
    const x0 = dx ? (b.left - from.x) / dx : -Infinity, x1 = dx ? (b.right - from.x) / dx : Infinity;
    const y0 = dy ? (b.top - from.y) / dy : -Infinity, y1 = dy ? (b.bottom - from.y) / dy : Infinity;
    const entry = Math.max(Math.min(x0, x1), Math.min(y0, y1));
    const exit = Math.min(Math.max(x0, x1), Math.max(y0, y1));
    if (entry > 0 && exit < 1 && entry <= exit) return true;
  }
  return false;
}

export class GameAudioEvents {
  private listener: Point | null = null;
  private scene: Scene | null = null;
  private stride = 0;
  private stepAt = -Infinity;
  private nextDetail = 0;
  private nextWeather = 0;
  private nextNeighbour = 0;
  private nextActorCheck = 0;
  private doors = new Map<bigint, boolean>();
  private readonly health = new Map<bigint, number>();
  private villageDistance = Infinity;
  private hour = -1;

  constructor(private readonly emit: (event: WorldSound) => void, private readonly random = Math.random) {}

  at(event: WorldSound, point: Point, space: number): void {
    const player = this.listener;
    if (!player || !this.scene || space !== this.scene.space) return;
    const x = (point.x - player.x) / TILE_SIZE_FIXED;
    const y = (point.y - player.y) / TILE_SIZE_FIXED;
    if (Math.hypot(x, y) > 17) return;
    this.emit({ ...event, x, y, cave: this.scene.cave, occluded: behindWall(player, point, this.scene.walls) });
  }

  observe(now: number, player: Point, scene: Scene): void {
    const old = this.scene;
    const last = this.listener;
    this.scene = scene;
    this.listener = player;
    if (old && old.space === scene.space && old.health !== undefined && scene.health !== undefined && scene.health < old.health) {
      this.emit({ action: 'hurt', kind: 'player', gain: 0.57 });
    }
    if (old && old.chest !== scene.chest && old.space === scene.space) {
      this.emit({ action: scene.chest === undefined ? 'close' : 'open', kind: 'chest', gain: 0.73 });
    } else if (old && old.window !== scene.window) {
      this.emit({ action: scene.window ? 'open' : 'close', kind: scene.window ?? old.window ?? '' });
    }
    if (old?.balance !== undefined && scene.balance !== undefined && old.balance !== scene.balance) this.emit({ action: 'trade' });
    if (old?.space !== scene.space) {
      if (old) this.emit({ action: 'open', kind: 'door', gain: 0.55 });
      this.stride = 0;
      this.health.clear();
      this.doors.clear();
      this.nextDetail = now + 1500;
      this.nextNeighbour = now + 3000;
      this.villageDistance = Infinity;
    } else if (last) {
      const moved = Math.hypot(last.x - player.x, last.y - player.y) / TILE_SIZE_FIXED;
      // Ignore network snaps. Cadence follows travelled distance through changes of gait.
      if (moved > 0 && moved < 1) {
        this.stride += moved;
        const boat = scene.mount === 'boat', riding = scene.mount === 'horse';
        const swimming = /water|river|sea|ocean/.test(scene.biome) && !scene.mount;
        if (this.stride >= (boat ? 2.6 : riding ? 0.69 : swimming ? 1.3 : 0.81)
          && now - this.stepAt > (riding ? 105 : boat ? 650 : 210)) {
          const elapsed = now - this.stepAt;
          this.stepAt = now;
          this.stride = 0;
          const kind = scene.mount ?? (scene.cave ? 'stone' : scene.indoor ? 'wood' : scene.biome);
          this.emit({ action: 'step', kind, cave: scene.cave,
            gain: boat ? 0.47 : riding ? 1.14 : 0.72, pitch: riding ? (elapsed < 190 ? 1.12 : elapsed < 300 ? 1 : 0.91) : 1 });
          if (riding && this.random() < 0.15) this.emit({ action: 'step', recording: 'keys', gain: 0.31, delay: 0.065 });
          if (boat && this.random() < 0.38) this.emit({ action: 'step', recording: 'bough', gain: 0.4, pitch: 0.72 });
        }
      }
    }
    if (scene.combat && !old?.combat) this.emit({ action: 'alert', recording: 'blade', gain: 0.34 });
    if (now >= this.nextActorCheck) {
      this.nextActorCheck = now + 450;
      this.neighbours(now, scene);
    }
    const hour = Math.floor(clockMinutesAtDayProgress(scene.day) / 60);
    const nearTown = Math.max(0, 1 - this.villageDistance / 18);
    if (nearTown && hour !== this.hour && this.hour >= 0 && hour >= 7 && hour <= 20) {
      this.emit({ action: 'detail', recording: 'bell', gain: nearTown });
    }
    this.hour = hour;
    if (!scene.cave && scene.raining && now >= this.nextWeather) {
      this.nextWeather = now + 5800 + 1400 * this.random();
      this.emit({ action: 'detail', recording: 'rain', pitch: scene.indoor ? 0.73 : /water/.test(scene.biome) ? 1.13 : 1,
        occluded: scene.indoor, gain: 0.78 });
      if (this.random() < 0.095) this.emit({ action: 'detail', recording: 'thunder', gain: 0.45, delay: 1.7 });
    }
    if (now < this.nextDetail) return;
    this.nextDetail = now + 5200 + this.random() * 12800;
    const night = hour >= 20 || hour < 6;
    const choices: Recording[] = /cinder|caldera|volcan|lava/.test(scene.biome) ? ['coals', 'coals', 'steam', 'pop']
      : scene.cave ? ['drip', 'river', 'drip']
      : scene.indoor ? ['wood_cracking', 'cloth']
      : /pine|dark|forest/.test(scene.biome) ? ['bough', 'gust', 'call', 'leaves']
      : /river|freshwater|stream/.test(scene.biome) ? ['river', 'drip', 'insect']
      : /shore|ocean|sea|coast|beach|water/.test(scene.biome) || scene.mount === 'boat' ? ['shore', 'gull', 'gust']
      : night ? ['crickets', 'call', 'crickets'] : ['birds', 'gust', 'birds', 'insect'];
    const recording = choices[Math.floor(this.random() * choices.length)]!;
    this.emit({ action: 'detail', recording, x: this.random() * 10 - 5, cave: scene.cave });
    if (nearTown && !night) this.emit({ action: 'detail', recording: this.random() < 0.68 ? 'town' : 'hammer', gain: nearTown, delay: 1.1 });
  }

  private neighbours(now: number, scene: Scene): void {
    const player = this.listener!;
    const seen = new Set<bigint>();
    this.villageDistance = Infinity;
    let candidate: Actor | null = null;
    for (const actor of scene.npcs) {
      if (actor.spaceId !== scene.space) continue;
      const distance = Math.hypot(actor.x - player.x, actor.y - player.y) / TILE_SIZE_FIXED;
      if (distance >= 18) continue;
      if (/willow|fisherman|smith|merchant|innkeeper/.test(actor.kind)) this.villageDistance = Math.min(this.villageDistance, distance);
      seen.add(actor.id);
      if ((this.health.get(actor.id) ?? 0) > 0 && actor.health <= 0) this.at({ action: 'fall', kind: actor.kind }, actor, actor.spaceId);
      this.health.set(actor.id, actor.health);
      if (actor.health > 0 && (!candidate || this.random() < 0.23)) candidate = actor;
    }
    for (const id of this.health.keys()) if (!seen.has(id)) this.health.delete(id);
    const doors = new Map<bigint, boolean>();
    let machinery = now >= this.nextNeighbour;
    if (machinery) {
      this.nextNeighbour = now + 6500 + 9000 * this.random();
      if (candidate) this.at({ action: 'idle', kind: candidate.kind }, candidate, scene.space);
    }
    for (const machine of scene.machines) {
      if (machine.spaceId !== scene.space || machine.carriedBy !== undefined) continue;
      const door = /door|gate/.test(machine.kind);
      if (!door && (!machinery || !/wheel|belt|shaft|press|crane|forge|furnace|boiler|steam|mill/.test(machine.kind))) continue;
      const point = { x: (machine.tileX + 0.5) * TILE_SIZE_FIXED, y: (machine.tileY + 0.5) * TILE_SIZE_FIXED };
      if (Math.hypot(point.x - player.x, point.y - player.y) > 12 * TILE_SIZE_FIXED) continue;
      if (door) {
        doors.set(machine.id, machine.open);
        if (this.doors.has(machine.id) && this.doors.get(machine.id) !== machine.open) {
          this.at({ action: machine.open ? 'open' : 'close', kind: machine.kind }, point, scene.space);
        }
      } else if (machine.lit || machine.smeltStartTick !== undefined || machine.processStartTick !== undefined || /wheel/.test(machine.kind)) {
        this.at({ action: 'machine', kind: machine.kind }, point, scene.space);
        machinery = false;
      }
    }
    this.doors = doors;
  }
}
