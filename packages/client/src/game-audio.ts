import { HEARTH_INTERIOR_FLOOR_STYLES } from '@orchard/sim/content/world-definition';
import { heldVoice, spellAccent } from '@orchard/engine/audio/sound-palette';
import type { SpellView } from '@orchard/engine/spell-effects';
import { type CellPart, clockMinutesAtDayProgress, FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldSound, Recording } from '@orchard/engine/audio/recorded';
import { TownBell } from './town-bell.js';

type Point = { readonly x: number; readonly y: number };
type Bounds = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
type Actor = Point & { readonly id: bigint; readonly spaceId: number; readonly kind: string; readonly health: number };
interface Scene {
  readonly space: number;
  readonly biome: string;
  readonly ground?: string;
  readonly low?: boolean;
  /** The plant one stands in. */
  readonly plant?: 'bush' | 'tall_grass' | null;
  readonly climbing?: boolean;
  readonly airborne?: boolean;
  readonly sitting?: boolean;
  readonly looking?: boolean;
  readonly helm?: { readonly throttle: number; readonly anchor: string } | null;
  readonly cave: boolean;
  readonly indoor: boolean;
  readonly raining: boolean;
  readonly day: number;
  readonly registry?: Parameters<TownBell['hear']>[5];
  readonly season?: string;
  readonly mount: 'horse' | 'boat' | null;
  /** Who pulls the cart this player drives. A horse in front of it is heard as one that is ridden. */
  readonly cart?: 'horse' | 'person' | undefined;
  readonly window: string | null;
  readonly balance: bigint | undefined;
  readonly health?: number | undefined;
  readonly combat?: boolean;
  readonly chest?: bigint | undefined;
  readonly npcs: Iterable<Actor>;
  readonly voiceOf?: (id: bigint) => string | undefined;
  readonly hostile?: (id: bigint) => boolean;
  readonly rail?: 'stopped' | 'braking' | 'cart' | 'train';
  readonly fishing?: bigint | undefined;
  readonly cursor?: string | undefined;
  readonly equipped?: string | undefined;
  readonly itemTags?: (kind: string) => readonly string[] | undefined;
  readonly works?: readonly {
    readonly tileX: number; readonly tileY: number; readonly spaceId: number;
    readonly kind: string; readonly state: string; readonly enabled: boolean; readonly power: number;
  }[] | undefined;
  readonly machines: Iterable<{
    readonly id: bigint; readonly spaceId: number; readonly tileX: number; readonly tileY: number;
    readonly kind: string; readonly open: boolean; readonly lit: boolean; readonly carriedBy?: unknown;
    readonly processStartTick?: bigint | undefined; readonly smeltStartTick?: bigint | undefined;
  }>;
  readonly walls: readonly Bounds[];
  /** Points that belong to a room the player has not been in yet: sounds from them stay silent. */
  readonly hidden?: (xFixed: number, yFixed: number) => boolean;
}

type DeckTile = { readonly enabled: boolean; readonly tileX: number; readonly tileY: number; readonly prefabId: string };
const decks = new WeakMap<readonly DeckTile[], Map<string, string>>();

/** Index each resident map window once. Only the walkable deck overrides paving or water. */
export function bridgeSurface(objects: readonly DeckTile[] | undefined, x: number, y: number): string | undefined {
  if (!objects) return;
  let index = decks.get(objects);
  if (!index) {
    index = new Map();
    for (const tile of objects) {
      if (!tile.enabled || !tile.prefabId.startsWith('bridge-deck-')) continue;
      const wood = /^bridge-deck-(oak|palm|burnt)-/u.test(tile.prefabId);
      index.set(tile.tileX + ',' + tile.tileY, wood ? 'oak_bridge' : 'stone_bridge');
    }
    decks.set(objects, index);
  }
  return index.get(x + ',' + y);
}

export function indoorSurface(index?: number): string {
  const floor = index === undefined ? undefined : HEARTH_INTERIOR_FLOOR_STYLES[index];
  if (floor === 'soil') return 'dirt';
  if (floor === 'stone' || floor === 'checker' || floor === 'bluetile') return 'stone';
  return 'wood';
}

export function picksFlower(kind: string): boolean {
  return /^(?:resource:|crop:)?(?:wild_)?(?:flower|sunflower|moonwort|fireleaf|graveroot)$/u.test(kind);
}

/** A painted path lies above its ground. Water beneath a deck still sets the coastal ambience. */
export function footSurface(biome: string, parts?: readonly CellPart[]): string {
  if (!parts?.length) return biome;
  const path = parts.findLast(part => part.slot.startsWith('path:'))?.slot.slice(5);
  if (path === 'boards') return 'boardwalk';
  if (path) return /dirt|track|trodden|ashway/u.test(path) ? 'dirt' : 'stone';
  const paving = parts.find(part => part.slot === 'surface')?.family;
  if (paving === 'village_deck') return 'boardwalk';
  if (paving && /village_(yard|soot|trail|crag)/u.test(paving)) return 'dirt';
  if (/water|paving/u.test(biome)) return biome;
  return parts.find(part => part.slot === 'ground')?.family
    ?? (parts.some(part => part.slot === 'land' && part.family === 'snow') ? 'snow' : biome);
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
  private readonly alerted = new Set<bigint>();
  private villageDistance = Infinity;
  private readonly bell = new TownBell();
  private readonly phases = new WeakMap<SpellView, { id: number; start: number; tick: number }>();
  private nextWorks = 0;
  private nextTrain = 0;
  private machineIndex = 0;
  private nextCart = 0;

  constructor(private readonly emit: (event: WorldSound) => void, private readonly random = Math.random,
    private readonly leaveSpace?: () => void) {}

  /** Small events without a position share the same routing and voice budget. */
  interact(kind: string): void {
    if (/gate|door|chest/u.test(kind)) return; // Heard when the open state actually changes.
    const recording = /bread_oven|great_oven/u.test(kind) ? 'oven'
      : /torch|fire|lantern|furnace|brazier/u.test(kind) ? 'coals'
      : /bell/u.test(kind) ? 'bell' : /book|sign|notice|map/u.test(kind) ? 'page'
      : /switch|lever|gear/u.test(kind) ? 'click' : /anvil|smith/u.test(kind) ? 'hammer'
      : /pump|well|trough/u.test(kind) ? 'splash' : 'wood_hit';
    this.emit({ action: 'swing', recording, gain: 0.36 });
  }

  gate(open: boolean): void {
    this.emit({ action: open ? 'open' : 'close', kind: 'gate', gain: 0.8 });
  }

  inventory(accepted: boolean): void {
    this.emit({ action: 'button', recording: accepted ? 'pack' : 'refuse', gain: accepted ? 0.48 : 0.55 });
  }

  action(kind: 'rope_cast' | 'rope_pull' | 'flower' | 'craft' | 'repair' | 'pickup' | 'drop' | 'read' | 'learn' | 'reward' | 'reel' | 'quest'): void {
    const recording = { rope_cast: 'rope_cast', rope_pull: 'rope_pull', flower: 'flower', craft: 'wood_hit', repair: 'hammer', pickup: 'cloth', drop: 'wood_hit',
      read: 'page', learn: 'chime', reward: 'bell', reel: 'splash', quest: 'page' } as const;
    this.emit({ action: kind === 'read' || kind === 'quest' ? 'page' : kind === 'learn' || kind === 'reward' ? 'arrival' : 'swing',
      recording: recording[kind], gain: 0.43, pitch: kind === 'reward' ? 1.23 : kind === 'reel' ? 1.13 : 1 });
  }

  at(event: WorldSound, point: Point, space: number): void {
    const player = this.listener;
    if (!player || !this.scene || space !== this.scene.space) return;
    if (this.scene.hidden?.(point.x, point.y) === true) return;
    const x = (point.x - player.x) / TILE_SIZE_FIXED;
    const y = (point.y - player.y) / TILE_SIZE_FIXED;
    if (Math.hypot(x, y) > 17) return;
    this.emit({ ...event, x, y, cave: this.scene.cave, occluded: behindWall(player, point, this.scene.walls) });
  }

  /** The painter owns the lifecycle. Observe it once per frame, including
   * cancellations and persistent states. A late join never replays old phases. */
  spells(views: Iterable<SpellView>, space: number, ground: (x: number, y: number) => string): void {
    for (const view of views) {
      const last = this.phases.get(view);
      const previous = last && last.id === view.id && last.start === view.start ? last.tick : view.tick - 1;
      if (view.tick <= previous) continue;
      this.phases.set(view, { id: view.id, start: view.start, tick: view.tick });
      const began = (tick: number) => tick >= 0 && previous < tick && tick <= view.tick && view.tick - tick < 4;
      const { caster, aim, head } = view.places;
      const play = (cue: WorldSound, point: Point) => this.at(cue, { x: point.x * FIXED_UNITS_PER_PIXEL, y: point.y * FIXED_UNITS_PER_PIXEL }, space);
      const id = view.effect.id;
      if (began(view.cancelled)) { play(spellAccent(id, 'cancel'), caster); continue; }
      if (view.cancelled >= 0) continue;
      if (began(view.start) && view.release !== view.start) play(spellAccent(id, 'charge'), caster);
      if (began(view.release)) play(spellAccent(id, 'release'), caster);
      if (view.effect.path !== 'none' && view.release >= 0 && began(view.release + 2)
        && (view.impact < 0 || view.impact > view.tick)) play(spellAccent(id, 'flight'), head);
      if (began(view.impact)) {
        play(spellAccent(id, 'impact'), aim);
        let material = ground(aim.x, aim.y);
        for (const actor of this.scene?.npcs ?? []) {
          if (actor.spaceId === space && Math.hypot(actor.x / FIXED_UNITS_PER_PIXEL - aim.x,
            actor.y / FIXED_UNITS_PER_PIXEL - aim.y) < 14) { material = 'body'; break; }
        }
        if (material) play({ ...spellAccent(id, 'impact', material), delay: 0.036 }, aim);
      }
      if (began(view.ended)) play(spellAccent(id, 'end'), aim);
      else if (view.ended < 0 && view.impact >= 0 && view.tick > view.impact &&
        Math.floor((view.tick - view.impact) / 86) > Math.max(0, Math.floor((previous - view.impact) / 86))) {
        play(spellAccent(id, 'linger'), aim);
      }
    }
  }

  observe(now: number, player: Point, scene: Scene): void {
    const old = this.scene;
    const last = this.listener;
    if (old && old.space !== scene.space) this.leaveSpace?.();
    this.scene = scene;
    this.listener = player;
    if (old && old.space === scene.space) {
      if (scene.sitting !== old.sitting) this.emit({ action: 'swing', recording: scene.sitting ? 'seat' : 'cloth', gain: 0.29 });
      if (scene.looking !== old.looking) this.emit({ action: 'swing', recording: 'spyglass', gain: 0.29, pitch: scene.looking ? 1 : 0.89 });
      if (scene.climbing && !old.climbing) this.emit({ action: 'step', recording: 'climb', gain: 0.45 });
      if (old.mount === 'boat' && scene.mount === 'boat' && scene.helm && old.helm) {
        if (scene.helm.throttle !== old.helm.throttle) this.emit({ action: 'swing', recording: 'sailcloth', gain: 0.38 });
        if (scene.helm.anchor !== old.helm.anchor) {
          // The drop already includes chain and splash. Never play it twice on settling.
          if (scene.helm.anchor === 'falling' || (scene.helm.anchor === 'down' && old.helm.anchor !== 'falling'))
            this.emit({ action: 'swing', recording: 'anchor', gain: 0.37 });
          if (scene.helm.anchor === 'raising')
            this.emit({ action: 'swing', recording: 'keys', gain: 0.32, pitch: 0.73 });
        }
      }
      if (scene.fishing !== undefined && scene.fishing !== old.fishing) this.emit({ action: 'step', recording: 'splash' });
      if (scene.cursor !== old.cursor) this.inventory(true);
      if (scene.equipped !== old.equipped && scene.equipped && scene.equipped !== 'empty') {
        const recording = heldVoice(scene.equipped, scene.itemTags?.(scene.equipped) ?? []);
        this.emit({ action: 'swing', recording, gain: recording === 'wood_hit' ? 0.17 : 0.29 });
      }
      // In and out both rustle, and the world hears it too. Whoever goes slowly rustles less.
      if ((old.plant ?? null) !== (scene.plant ?? null) && old.space === scene.space && !scene.mount)
        this.emit({ action: 'step', recording: 'leaves', gain: scene.low ? 0.34 : 0.6, pitch: (scene.plant ?? old.plant) === 'bush' ? 0.92 : 1.12 });
      if (old.mount !== scene.mount) this.emit({ action: 'step',
        recording: (scene.mount ?? old.mount) === 'horse' ? 'keys' : old.mount === 'boat' ? 'mooring' : 'splash', gain: 0.47 });
    }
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
      this.stepAt = -Infinity;
      this.nextActorCheck = this.nextTrain = this.nextWorks = this.nextWeather = now;
      this.health.clear();
      this.alerted.clear();
      this.doors.clear();
      this.nextDetail = now + 1500;
      this.nextNeighbour = now + 3000;
      this.villageDistance = Infinity;
    } else if (last) {
      const moved = Math.hypot(last.x - player.x, last.y - player.y) / TILE_SIZE_FIXED;
      // Its wheels, for as long as they turn.
      if (scene.cart && moved > 0 && moved < 1 && now >= this.nextCart) {
        this.nextCart = now + 2300;
        this.emit({ action: 'machine', recording: 'cart', gain: 0.34, pitch: scene.cart === 'horse' ? 1 : 0.9 });
      }
      // Ignore network snaps. Cadence follows travelled distance through changes of gait.
      const ground = scene.cave ? 'stone' : scene.ground ?? (scene.indoor ? 'wood' : scene.biome);
      if (scene.rail || scene.climbing || scene.airborne || scene.mount !== old.mount) this.stride = 0;
      else if (old.airborne && scene.mount !== 'boat') {
        this.stride = 0;
        this.stepAt = now;
        this.emit({ action: 'step', kind: scene.mount ?? ground, cave: scene.cave, pitch: 0.92, gain: scene.mount ? 1.14 : 0.84 });
      } else if (moved >= 1) this.stride = 0;
      else if (moved > 0) {
        this.stride += moved;
        const boat = scene.mount === 'boat', riding = scene.mount === 'horse';
        const swimming = /water|river|sea|ocean/.test(ground) && !scene.mount;
        if (this.stride >= (boat ? 2.6 : riding ? 0.69 : swimming ? 1.3 : 0.81)
          && now - this.stepAt > (riding ? 105 : boat ? 650 : 210)) {
          const elapsed = now - this.stepAt;
          this.stepAt = now;
          this.stride = 0;
          const kind = scene.mount ?? ground;
          const soft = scene.low && !scene.mount && /^(grass|lawn|meadow|plains|lush|shade|sunny)$/u.test(ground);
          this.emit({ action: 'step', kind, cave: scene.cave, ...(soft ? { recording: 'step_low' } : {}),
            gain: boat ? 0.47 : riding ? 1.14 : scene.low && !swimming ? 0.32 : 0.72, pitch: riding ? (elapsed < 190 ? 1.12 : elapsed < 300 ? 1 : 0.91) : 1 });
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
    if (scene.rail !== old?.rail) {
      this.nextTrain = now;
      if (old?.space === scene.space && (old.rail === 'cart' || old.rail === 'train')
        && (scene.rail === 'braking' || scene.rail === 'stopped')) {
        this.emit({ action: 'machine', recording: 'brake', gain: 0.48 });
      }
    }
    if ((scene.rail === 'cart' || scene.rail === 'train') && now >= this.nextTrain) {
      this.emit({ action: 'machine', recording: 'cart', gain: 0.54 });
      if (scene.rail === 'train') this.emit({ action: 'machine', kind: 'train', gain: 0.38, delay: 0.12 });
      this.nextTrain = now + 2300;
    }
    if (scene.works?.length && now >= this.nextWorks) {
      this.nextWorks = now + 1700 + 3300 * this.random();
      for (let index = 0; index < scene.works.length; index++) {
        const machine = scene.works[this.machineIndex++ % scene.works.length]!;
        if (machine.spaceId !== scene.space || !machine.enabled || !['working', 'low_power', 'overloaded'].includes(machine.state)) continue;
        const point = { x: (machine.tileX + 0.5) * TILE_SIZE_FIXED, y: (machine.tileY + 0.5) * TILE_SIZE_FIXED };
        if (scene.hidden?.(point.x, point.y) === true) continue;
        if (Math.hypot(point.x - player.x, point.y - player.y) > 13 * TILE_SIZE_FIXED) continue;
        this.at({ action: 'machine', kind: machine.kind, pitch: 0.86, gain: 0.64 }, point, scene.space);
        break;
      }
    }
    const hour = Math.floor(clockMinutesAtDayProgress(scene.day) / 60);
    const nearTown = Math.max(0, 1 - this.villageDistance / 18);
    const stroke = this.bell.hear(now, scene.day, scene.space, player.x / TILE_SIZE_FIXED, player.y / TILE_SIZE_FIXED, scene.registry);
    if (stroke) this.emit(stroke);
    if (!scene.cave && scene.raining && now >= this.nextWeather) {
      this.nextWeather = now + (scene.indoor ? 5950 : 5800 + 1400 * this.random());
      this.emit({ action: 'detail', recording: scene.indoor ? 'roof_rain' : 'rain', pitch: !scene.indoor && /water/.test(scene.biome) ? 1.13 : 1,
        occluded: scene.indoor, gain: scene.indoor ? 0.65 : 0.78 });
      if (this.random() < 0.095) this.emit({ action: 'detail', recording: 'thunder', occluded: scene.indoor, gain: 0.45, delay: 1.7 });
    }
    if (now < this.nextDetail) return;
    this.nextDetail = now + 5200 + this.random() * 12800;
    const night = hour >= 20 || hour < 6;
    const choices: Recording[] = scene.cave ? ['drip', 'river', 'drip']
      : scene.indoor ? ['wood_cracking', 'cloth']
      : /black_?(?:sand|beach)/u.test(scene.ground ?? '') ? ['black_surf', 'gust', 'black_surf']
      : /waterfall/.test(scene.biome) ? ['river', 'splash', 'river']
      : /desert|ridge|highland/.test(scene.biome) ? ['gust', 'sand', 'gust', 'call']
      : /cinder|caldera|volcan|lava/.test(scene.biome) ? ['coals', 'coals', 'steam', 'pop']
      : /pine|dark|forest/.test(scene.biome) ? ['bough', 'gust', 'call', 'leaves']
      : /river|freshwater|stream/.test(scene.biome) ? ['river', 'drip', 'insect']
      : /shore|ocean|sea|coast|beach|water/.test(scene.biome) || scene.mount === 'boat' ? ['shore', 'gull', 'gust']
      : scene.season === 'summer' && hour >= 20 && hour < 23 && !scene.raining ? ['summer_evening', 'call', 'summer_evening']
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
      if (scene.hidden?.(actor.x, actor.y) === true) continue;
      const distance = Math.hypot(actor.x - player.x, actor.y - player.y) / TILE_SIZE_FIXED;
      if (distance >= 18) continue;
      if (/willow|fisherman|smith|merchant|innkeeper/.test(actor.kind)) this.villageDistance = Math.min(this.villageDistance, distance);
      seen.add(actor.id);
      const kind = scene.voiceOf?.(actor.id) ?? actor.kind;
      if (scene.combat && distance <= 6 && actor.health > 0 && scene.hostile?.(actor.id)) {
        if (!this.alerted.has(actor.id)) this.at({ action: 'alert', kind, gain: 0.52, pitch: 1.08 }, actor, scene.space);
        this.alerted.add(actor.id);
      } else this.alerted.delete(actor.id);
      if ((this.health.get(actor.id) ?? 0) > 0 && actor.health <= 0) this.at({ action: 'fall', kind }, actor, actor.spaceId);
      this.health.set(actor.id, actor.health);
      if (actor.health > 0 && (!candidate || this.random() < 0.23)) candidate = actor;
    }
    for (const id of this.health.keys()) if (!seen.has(id)) { this.health.delete(id); this.alerted.delete(id); }
    const doors = new Map<bigint, boolean>();
    let machinery = now >= this.nextNeighbour;
    if (machinery) {
      this.nextNeighbour = now + 6500 + 9000 * this.random();
      if (candidate) this.at({ action: 'idle', kind: scene.voiceOf?.(candidate.id) ?? candidate.kind }, candidate, scene.space);
    }
    for (const machine of scene.machines) {
      if (machine.spaceId !== scene.space || machine.carriedBy !== undefined) continue;
      const door = /door|gate/.test(machine.kind);
      if (!door && (!machinery || !/wheel|belt|shaft|press|crane|forge|furnace|bread_oven|boiler|steam|mill/.test(machine.kind))) continue;
      const point = { x: (machine.tileX + 0.5) * TILE_SIZE_FIXED, y: (machine.tileY + 0.5) * TILE_SIZE_FIXED };
      if (scene.hidden?.(point.x, point.y) === true) continue;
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
