import { AUTHORITY_HZ, FIXED_UNITS_PER_PIXEL, type CombatAbilityDefinitionId, type PatchGround } from '@orchard/sim';
import { runtimeHearthEnemyDefinition } from '@orchard/sim/hearth-encounters';
import { BOSS_EFFECTS, bossArtOf, bossBounds, bossPicture, drawBoss, drawBossCell, fetchBossArt, type BossArt, type BossMoment, type BossPicture } from '@orchard/engine/boss-art';
import { blowEffects, BlowStage, flightTicks } from '@orchard/engine/boss-effects';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { foeMomentOf } from './foe-moment.js';
import type { OverworldView } from './net/overworld-connection.js';

/** The great foes in the world (wiki: Systems/Bosses): what they do now, what they throw, and what they leave on the ground. */
export const isBossKind = (kind: string): boolean => bossArtOf(kind) !== undefined;
type Snapshot = Pick<OverworldView, 'enemyAttacks' | 'enemyFights' | 'enemyPatches' | 'outdoorEnemyProfiles' | 'clock' | 'content'>;
type Npc = { readonly id: bigint; readonly kind: string; readonly health: number; readonly wanderDirection: string; readonly authorityTick: bigint; readonly moving: boolean };

/** Its phases by name, the one it is in, and until when it changes into it. */
export function bossPhase(snapshot: Snapshot, npcId: bigint): { readonly index: number; readonly names: readonly string[]; readonly begins: readonly number[]; readonly enterClip?: string; readonly since: bigint; readonly cueUntil: bigint } | null {
  const kind = snapshot.outdoorEnemyProfiles?.get(npcId)?.enemyKind, fight = snapshot.enemyFights?.get(npcId);
  const phases = kind === undefined ? undefined : runtimeHearthEnemyDefinition(snapshot.content.registry, kind)?.phases;
  if (phases === undefined) return null;
  const index = Math.min(fight?.phase ?? 0, phases.length - 1), enterClip = phases[index]!.enterClip;
  return { index, names: phases.map(phase => phase.name), begins: phases.map(phase => phase.enter?.healthBelowPermille ?? 1_000), ...(enterClip === undefined ? {} : { enterClip }), since: fight?.phaseSince ?? 0n, cueUntil: fight?.cueUntil ?? 0n };
}

/** Which picture a boss shows at this moment, or null for any other creature. */
export function bossPictureOf(snapshot: Snapshot, npc: Npc, facing: string, moving: boolean, clockMs: number, hurtMs: number): { readonly art: BossArt; readonly picture: BossPicture } | null {
  const art = bossArtOf(npc.kind);
  if (art === undefined) return null;
  const tick = snapshot.clock?.authorityTick ?? npc.authorityTick, fight = snapshot.enemyFights?.get(npc.id), phase = bossPhase(snapshot, npc.id);
  const seen = foeMomentOf(snapshot, npc.id, hurtMs), attack = snapshot.enemyAttacks?.get(npc.id);
  const ability = attack?.ability ? snapshot.content.registry.combatAbilities.get(`combat_ability:${attack.ability}` as CombatAbilityDefinitionId) : undefined;
  // It lets go of what it throws before that comes down.
  const early = ability === undefined || attack!.activeTicks === 0 ? 0 : flightTicks(ability);
  const blow = seen.blow === undefined ? undefined : { ...seen.blow, clip: ability?.clip ?? seen.blow.clip, tellTicks: seen.blow.tellTicks - early, activeTicks: seen.blow.activeTicks + early };
  const defeated = npc.health === 0;
  if (!defeated && npc.wanderDirection === 'dormant' && art.clips.entrance !== undefined) return { art, picture: { clip: 'entrance', frame: 0, flip: false } };
  if (!defeated && phase !== null && tick < phase.cueUntil && phase.enterClip !== undefined) {
    const whole = Math.max(1, Number(phase.cueUntil - phase.since));
    return { art, picture: bossPicture(art, npc.wanderDirection, facing, false, clockMs, { tick, blow: { startedTick: phase.since, tellTicks: whole, activeTicks: 0, recoveryTicks: 0, clip: phase.enterClip } }) };
  }
  const moment: BossMoment = { tick, blow, hurtMs, open: tick < (fight?.openUntil ?? 0n), openedBy: ability?.clip, sinceMs: Number(tick - npc.authorityTick) * 1000 / AUTHORITY_HZ, phase: (phase?.index ?? 0) + 1 };
  return { art, picture: bossPicture(art, defeated ? 'defeated' : npc.wanderDirection, facing, moving, clockMs, moment) };
}

interface Place { readonly x: number; readonly y: number; readonly cameraX: number; readonly cameraY: number; readonly scale: number }
export function drawBossBody(context: CanvasRenderingContext2D, boss: { readonly art: BossArt; readonly picture: BossPicture }, id: bigint, at: Place): void {
  fetchBossArt(boss.art);
  drawBoss(context, boss.art, boss.picture, String(id), at.x, at.y, at.cameraX, at.cameraY, at.scale);
}
/** What a click hits: the body, without the water and dust about it. */
export function bossWorldBounds(boss: { readonly art: BossArt; readonly picture: BossPicture }, x: number, y: number): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } {
  const { left, top, width, height } = bossBounds(boss.art, boss.picture), half = Math.min(34, width / 2), middle = Math.max(-20, Math.min(20, left + width / 2));
  return { left: x + middle - half, top: y + Math.max(top, -150), right: x + middle + half, bottom: y + Math.min(8, top + height) };
}

/** How high the head of a boss stands over its foot place, in world pixels: from its standing picture, which reaches far above the body that can be hit. */
export function bossStandsHigh(kind: string): number {
  const art = bossArtOf(kind);
  return art === undefined ? 0 : -bossBounds(art, { clip: 'idle_down', frame: 0, flip: false }).top;
}

/** Other kinds of ground have only their colour. */
const GROUND_CLIP: Readonly<Partial<Record<PatchGround, string>>> = { frost: 'frost_patch', spores: 'spore_patch', water: 'water_patch', rubble: 'rubble_patch', fire: 'fire_patch' };
export interface BlowScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number; readonly spaceId: number; readonly tick: bigint;
  /** Below everything: the ground of the whole map comes first. */
  readonly groundFootY: number;
  readonly projectionAt: (x: number, y: number) => number;
  readonly visible: (x: number, y: number) => boolean;
}
const stage = new BlowStage();
/** What flies and breaks out of the ground, each by its own depth, and the pictures of ground that stays dangerous. */
export function enqueueBossBlows(snapshot: Snapshot, scene: BlowScene, items: Pick<WorldDepthItem[], 'push'>): void {
  const { context, cameraX, cameraY, scale, tick } = scene, abilities = snapshot.content.registry.combatAbilities;
  const abilityOf = (slug: string) => abilities.get(`combat_ability:${slug}` as CombatAbilityDefinitionId);
  for (const blow of stage.update(snapshot.enemyAttacks ?? [], tick, abilityOf)) {
    if (blow.spaceId !== scene.spaceId) continue;
    blowEffects(blow.ability, blow.cast, Number(tick - blow.cast.startedTick)).forEach((piece, index) => {
      if (!scene.visible(piece.x, piece.y)) return;
      const y = piece.y - scene.projectionAt(piece.x, piece.y);
      items.push({ footY: y, elevationLayer: blow.elevation, depthPhase: 'entity', tie: `blow:${blow.key}:${index}`,
        draw: () => { drawBossCell(context, BOSS_EFFECTS, piece.clip, piece.frame, piece.x, y - piece.lift, cameraX, cameraY, scale, piece.flip); } });
    });
  }
  for (const patch of snapshot.enemyPatches ?? []) {
    const thrown = abilityOf(patch.ability), ground = thrown?.patch?.ground, x = patch.x / FIXED_UNITS_PER_PIXEL, y = patch.y / FIXED_UNITS_PER_PIXEL;
    if (ground === undefined || patch.spaceId !== scene.spaceId || !scene.visible(x, y)) continue;
    if (thrown!.patch!.shelter === true) {
      // What was thrown or grew there stands from the fourth picture of its fall on; one walks behind it.
      const rests = `${thrown!.projectile}_rest`, fall = BOSS_EFFECTS.clips[`${thrown!.projectile}_land`] ?? BOSS_EFFECTS.clips[thrown!.projectile ?? ''];
      if (BOSS_EFFECTS.clips[rests] === undefined || Number(tick - patch.since) < 3 * AUTHORITY_HZ / (fall?.fps ?? 12)) continue;
      const footY = y - scene.projectionAt(x, y);
      items.push({ footY, elevationLayer: patch.elevation, depthPhase: 'entity', tie: `combat-ground:${patch.id}`,
        draw: () => { drawBossCell(context, BOSS_EFFECTS, rests, 0, x, footY, cameraX, cameraY, scale, false); } });
      continue;
    }
    const clip = GROUND_CLIP[ground];
    if (clip === undefined) continue;
    const frame = Math.floor(Number(tick) * (BOSS_EFFECTS.clips[clip]?.fps ?? 3) / AUTHORITY_HZ);
    for (const [index, [dx, dy]] of patchPlaces(patch.radius / FIXED_UNITS_PER_PIXEL).entries()) {
      items.push({ footY: scene.groundFootY, mapY: y + dy, elevationLayer: patch.elevation, depthPhase: 'surface', tie: `combat-ground:${patch.id}:${index}`,
        draw: () => { drawBossCell(context, BOSS_EFFECTS, clip, frame + index, x + dx, y + dy - scene.projectionAt(x, y), cameraX, cameraY, scale, index % 2 === 1); } });
    }
  }
}
/** Pictures of 48 by 24 pixels that fill a circle and do not reach over its edge. */
export function patchPlaces(radius: number): readonly (readonly [number, number])[] {
  if (radius <= 26) return [[0, 0]];
  const places: [number, number][] = [];
  for (let y = -radius + 12; y <= radius - 12 + 0.01; y += Math.max(12, (radius * 2 - 24) / Math.max(1, Math.round((radius * 2 - 24) / 15)))) {
    const half = Math.sqrt(Math.max(0, radius * radius - (Math.abs(y) + 8) ** 2)) - 20;
    if (half < 0) { if (Math.abs(y) < radius - 11) places.push([0, y]); continue; }
    const count = Math.max(1, Math.round(half * 2 / 34) + 1);
    for (let index = 0; index < count; index += 1) places.push([count === 1 ? 0 : -half + half * 2 * index / (count - 1), y]);
  }
  return places;
}
