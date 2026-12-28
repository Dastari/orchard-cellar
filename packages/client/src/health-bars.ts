import { paintUiSkull, paintUiStar, UI_SKULL_SIZE, UI_STAR_SIZE } from '@orchard/ui';
import { rankOf, runtimeHearthEnemyDefinition, runtimeNpcDefinition, runtimeResolveCreatureStats, VITAL_STEPS, type ContentRegistry } from '@orchard/sim';
import { isBossKind } from './boss-view.js';
import { plateLevel } from './enemy-levels.js';
import { sameEntityTarget, type SelectedEntityTarget, type TargetableWorldEntity } from './entity-targeting.js';
import type { OverworldView } from './net/overworld-connection.js';

type WorldNpc = NonNullable<ReturnType<OverworldView['npcs']['get']>>;

/** The health somebody has when nothing is wrong, for the frame of the target and for the bar over the head. Null: not known. */
export function wholeHealth(snapshot: Pick<OverworldView, 'content' | 'outdoorEnemyProfiles' | 'rogueEnemyProfiles'>, npc: WorldNpc,
  species: string | undefined, hunted: number | undefined): number | null {
  if (hunted !== undefined) return hunted;
  const outdoor = snapshot.outdoorEnemyProfiles?.get(npc.id);
  if (outdoor !== undefined) return outdoor.maximumHealth;
  const { registry } = snapshot.content, authored = runtimeNpcDefinition(registry, npc)?.health;
  if (authored !== undefined) return authored;
  const rogue = snapshot.rogueEnemyProfiles.get(npc.id);
  if (rogue !== undefined) return rogue.maxHealth;
  if (species === undefined) return Math.max(1, npc.health, 100);
  const stats = runtimeResolveCreatureStats(registry, species);
  return stats === null ? null : Math.ceil(stats.maxHealthCenti / 100);
}

const ranks = new WeakMap<ContentRegistry, Map<string, boolean>>();
/** Elites and leaders: whoever is called so in the content, and every enemy that carries the mark of an elite. */
export function isElite(snapshot: Pick<OverworldView, 'content' | 'outdoorEnemyProfiles'>, npcId: bigint): boolean {
  const profile = snapshot.outdoorEnemyProfiles?.get(npcId);
  if (profile === undefined) return false;
  if ((profile.elite ?? '') !== '') return true;
  const { registry } = snapshot.content;
  let known = ranks.get(registry);
  if (known === undefined) ranks.set(registry, known = new Map());
  let elite = known.get(profile.enemyKind);
  if (elite === undefined) {
    const enemy = runtimeHearthEnemyDefinition(registry, profile.enemyKind), rank = enemy === null ? 'common' : rankOf(enemy);
    known.set(profile.enemyKind, elite = rank === 'elite' || rank === 'boss');
  }
  return elite;
}

/** Where the feet of whoever may carry a bar stand, in world pixels, and how far a blow lifts the body off them now. */
export interface Feet { readonly x: number; readonly y: number; readonly hop: number }
export type ShownFeet = ReadonlyMap<bigint, Feet>;
/** Another player whose name may be seen, by the id of the player: the feet, and what the world says of Health and Mana. */
export interface ShownPlayer { readonly x: number; readonly y: number; readonly healthStep: number; readonly manaStep: number }
export type ShownPlayers = ReadonlyMap<string, ShownPlayer>;
export interface HealthBar {
  /** `npc:7` or `player:ab…`, as the name of the same body. */
  readonly id: string; readonly x: number;
  /** The lower edge of the bar. */
  readonly y: number;
  readonly width: number; readonly part: number;
  /** The part of the mana, for another player. */
  readonly mana?: number;
  readonly star: boolean; readonly skull: boolean;
}
export interface HealthBarScene {
  readonly snapshot: Pick<OverworldView, 'content' | 'skillTracks' | 'playerCells' | 'outdoorEnemyProfiles' | 'rogueEnemyProfiles' | 'npcs'>;
  readonly entities: readonly TargetableWorldEntity[]; readonly feet: ShownFeet; readonly now: number;
  readonly speciesOf: (npcId: bigint) => string | undefined;
  readonly huntedHealth: (npcId: bigint) => number | undefined;
  readonly players: ShownPlayers;
  /** Whoever is pointed at or selected. */
  readonly looked: readonly (SelectedEntityTarget | null)[];
}

const PERSON_HEAD = 27, NARROW = 16, WIDE = 32, LARGE_BODY = 20, OVER_HEAD = 2;
/** Bars of 2 pixels with an edge of 1. */
const BAR_HEIGHT = 4;
/** A head that bobs does not take the bar along: it sinks this many pixels a second at most. */
const SINKS = 4;

/** Who gets a bar over the head: a foe always, a villager or an animal only while hurt,
 * another player while Health or Mana is not full, and when pointed at or selected. */
export class HealthBars {
  private readonly heights = new Map<bigint, { readonly height: number; readonly at: number }>();

  /** How high the head stands over the feet, calm while the pictures of a walk go by. */
  private headOf(id: bigint, height: number, now: number): number {
    const before = this.heights.get(id), held = before === undefined || now - before.at > 1_000 ? height
      : Math.max(height, before.height - (now - before.at) * SINKS / 1_000);
    this.heights.set(id, { height: held, at: now });
    return held;
  }

  show(scene: HealthBarScene): readonly HealthBar[] {
    const { snapshot, now } = scene, bars: HealthBar[] = [];
    for (const { target, x, y, halfWidth, height } of scene.entities) {
      if (target.kind !== 'npc') continue;
      const feet = scene.feet.get(target.id), npc = feet === undefined ? undefined : snapshot.npcs.get(target.id);
      // A great foe of a Delve room has the large bar at the top of the screen.
      if (feet === undefined || npc === undefined || npc.health <= 0 || isBossKind(npc.kind)) continue;
      const hunted = scene.huntedHealth(npc.id);
      const foe = hunted !== undefined || snapshot.outdoorEnemyProfiles?.get(npc.id) !== undefined || snapshot.rogueEnemyProfiles.get(npc.id) !== undefined;
      const whole = wholeHealth(snapshot, npc, scene.speciesOf(npc.id), hunted);
      if (whole === null || (!foe && npc.health >= whole)) continue;
      const head = this.headOf(npc.id, feet.y - feet.hop - (y - height), now);
      bars.push({ id: `npc:${npc.id}`, x: Math.abs(x - feet.x) <= 4 ? feet.x : x, y: feet.y - head - OVER_HEAD, width: halfWidth > LARGE_BODY ? WIDE : NARROW,
        part: Math.min(1, npc.health / whole), star: isElite(snapshot, npc.id), skull: plateLevel(snapshot, npc.id, now)?.band === 'skull' });
    }
    for (const [id, { x, y, healthStep, manaStep }] of scene.players) {
      const whole = healthStep >= VITAL_STEPS && manaStep >= VITAL_STEPS;
      if (healthStep <= 0 || (whole && !scene.looked.some(one => one !== null && sameEntityTarget(one, { kind: 'player', id })))) continue;
      bars.push({ id: `player:${id}`, x, y: y - PERSON_HEAD - OVER_HEAD, width: NARROW, part: healthStep / VITAL_STEPS, mana: manaStep / VITAL_STEPS, star: false, skull: false });
    }
    for (const [id, { at }] of this.heights) if (now - at > 1_000) this.heights.delete(id);
    return bars;
  }
}

/** Drawn after the darkness of the night, like the brackets of the selected target. */
export function drawHealthBars(context: CanvasRenderingContext2D, bars: readonly HealthBar[], cameraX: number, cameraY: number, zoom: number): void {
  if (bars.length === 0) return;
  const edge = Math.max(1, Math.round(zoom / 2)), tall = Math.max(2, Math.round(zoom * 2)), dot = Math.max(1, Math.round(zoom / 2));
  context.save();
  for (const { x, y, width, part, mana, star, skull } of bars) {
    // Health and, a little lower, the thinner mana: the pair stands where the one bar would.
    const thin = mana === undefined ? 0 : Math.max(1, Math.round(zoom)), below = thin === 0 ? 0 : thin + edge;
    const wide = Math.round(width * zoom), left = Math.round((x - cameraX) * zoom - wide / 2), top = Math.round((y - cameraY) * zoom) - edge - tall - below;
    context.fillStyle = '#1a1016'; context.fillRect(left - edge, top - edge, wide + 2 * edge, tall + below + 2 * edge);
    if (mana !== undefined) {
      context.fillStyle = '#17264f'; context.fillRect(left, top + tall + edge, wide, thin);
      context.fillStyle = '#3f78d8'; context.fillRect(left, top + tall + edge, Math.round(wide * mana), thin);
    }
    context.fillStyle = '#4a1c22'; context.fillRect(left, top, wide, tall);
    // Whoever lives has at least a sliver left.
    const full = Math.max(edge, Math.round(wide * part));
    context.fillStyle = '#c62a37'; context.fillRect(left, top, full, tall);
    context.fillStyle = '#eb6a72'; context.fillRect(left, top, full, Math.max(1, Math.floor(tall / 3)));
    const middle = top + tall / 2, beside = 2 * edge + dot;
    if (star) paintUiStar(context, left - beside - UI_STAR_SIZE * dot, Math.round(middle - UI_STAR_SIZE * dot / 2), dot);
    if (skull) paintUiSkull(context, left + wide + beside, Math.round(middle - UI_SKULL_SIZE * dot / 2), '#f3ead8', '#1a1016', dot);
  }
  context.restore();
}

export interface OverheadName { readonly id?: string; readonly x: number; readonly y: number }
/** The names to show, and where the lower edge of each stands. In the mode with bars only whoever is pointed at or selected
 * is named; what a machine or a station says of itself is no name and always stays. */
export function shownNames<T extends OverheadName>(names: readonly T[], everybody: boolean, looked: readonly (SelectedEntityTarget | null)[],
  entities: readonly TargetableWorldEntity[], bars: readonly HealthBar[]): readonly (T & { readonly bottom: number; readonly small: boolean })[] {
  const shown: (T & { readonly bottom: number; readonly small: boolean })[] = [];
  for (const name of names) {
    const [kind, id] = name.id?.split(':') ?? [], target: SelectedEntityTarget | null = id === undefined ? null
      : kind === 'npc' ? { kind, id: BigInt(id) } : kind === 'player' ? { kind, id } : null;
    if (target === null) { shown.push({ ...name, bottom: name.y - LABEL_LIFT, small: false }); continue; }
    if (!everybody && !looked.some(one => one !== null && sameEntityTarget(one, target))) continue;
    const bar = bars.find(one => one.id === name.id);
    const body = entities.find(entity => sameEntityTarget(entity.target, target));
    const head = bar !== undefined ? bar.y - (bar.mana === undefined ? BAR_HEIGHT : BAR_HEIGHT + 2) - 2 : body === undefined ? name.y - NAME_LIFT : Math.min(name.y - NAME_LIFT, body.y - body.height - 2);
    shown.push({ ...name, bottom: head, small: true });
  }
  return shown;
}
/** Over the head of a person of the usual size, and where the line of a machine stands. */
const NAME_LIFT = 32, LABEL_LIFT = 42;
