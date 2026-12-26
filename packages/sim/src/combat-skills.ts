import {
  bowChargeFraction, BOW_MAX_CHARGE_MS, firstProjectileTargetHit, normalizedBowAim,
  type ProjectileHit, type ProjectilePoint, type ProjectileTarget,
} from './ranged.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { statelessRoll, type SkillCheckSeedPart } from './checks.js';
import { resolveModifierTarget, type Modifier } from './modifiers.js';
import { trainedSkillCapabilities } from './skill-effects.js';
import { BLOCK, enemyAttackPhaseAt, type EnemyAttackCommitment } from './combat-actions.js';
import type { CharacterCombatBalanceProfile } from './character-combat-balance.js';
import type { ContentRegistry } from './content/registry.js';
import type { SkillNodeCapability } from './content/world-definition.js';

/** Combat skills whose effect is a rule instead of a stat modifier. Steady Draw, Critical Eye,
 * Quick Recovery and the Health half of Battle Hardened are plain `effectsPerRank` rows. */
export interface CombatSkillEffects {
  readonly powerSwing: boolean;
  readonly shieldDiscipline: boolean;
  readonly guardRecovery: number;
  readonly piercingShot: boolean;
  readonly multishot: boolean;
  readonly perfectVolley: boolean;
  readonly bladeRhythm: boolean;
  /** Weapon Arts: the special blow of every weapon kind, the special shot of every bow and the push with a shield. */
  readonly weaponArts: boolean;
  readonly huntersStride: number;
  readonly softStep: number;
}

/** Skill effects follow authored capabilities, so a renamed node keeps its rule. */
export function combatSkillEffects(
  registry: ContentRegistry, ranks: Readonly<Record<string, number>>,
): CombatSkillEffects {
  const capabilities = trainedSkillCapabilities(registry, ranks);
  const rank = (key: SkillNodeCapability) => capabilities.get(key) ?? 0;
  return {
    powerSwing: rank('combat_power_swing') > 0, shieldDiscipline: rank('combat_shield_discipline') > 0,
    guardRecovery: rank('combat_guard_recovery'), piercingShot: rank('combat_piercing_shot') > 0,
    multishot: rank('combat_multishot') > 0, perfectVolley: rank('combat_perfect_volley') > 0,
    bladeRhythm: rank('combat_blade_rhythm') > 0, weaponArts: rank('combat_weapon_arts') > 0,
    huntersStride: rank('combat_hunters_stride'), softStep: rank('combat_soft_step'),
  };
}

/** Steady Draw: real time for a full draw. Range, damage and Vigour follow the draw fraction, so only time shrinks. */
export function bowDrawTimeMs(modifiers: readonly Modifier[], profile?: CharacterCombatBalanceProfile): number {
  return resolveModifierTarget('bowDrawTime', BOW_MAX_CHARGE_MS, modifiers, profile);
}
/** Turns time held into draw progress on the 0-1000 scale every bow rule uses. A missing draw time is the base one. */
export function bowDrawProgressMs(elapsedMs: number, drawTimeMs: number | undefined): number {
  const drawTime = drawTimeMs === undefined || drawTimeMs <= 0 ? BOW_MAX_CHARGE_MS : drawTimeMs;
  return Math.max(0, Math.min(BOW_MAX_CHARGE_MS, Math.floor(elapsedMs * BOW_MAX_CHARGE_MS / drawTime)));
}

/** Power Swing: a sword that has rested this long strikes harder and stops an attack that is being readied. */
export const POWER_SWING_REST_TICKS = 30;
export const POWER_SWING_DAMAGE_PERCENT = 175;
export function powerSwingReady(trained: boolean, lastSwingTick: bigint, tick: bigint): boolean {
  return trained && tick >= lastSwingTick + BigInt(POWER_SWING_REST_TICKS);
}
export function powerSwingDamageCenti(damageCenti: number, power: boolean): number {
  return power ? Math.floor(damageCenti * POWER_SWING_DAMAGE_PERCENT / 100) : damageCenti;
}
/** Only the warning phase can be interrupted: a blow already on its way lands. */
export function enemyAttackInterruptible(attack: EnemyAttackCommitment, tick: bigint): boolean {
  return enemyAttackPhaseAt(attack, tick) === 'tell';
}

/** Shield Discipline: the first moments of a fresh guard stop a frontal hit outright, and holding the guard is cheaper. */
export const PERFECT_GUARD_TICKS = 8;
/** Tapping the guard cannot keep the perfect moment alive. */
export const PERFECT_GUARD_REST_TICKS = AUTHORITY_HZ;
export const SHIELD_DISCIPLINE_DRAIN_PERCENT = 75;
export function guardRaise(
  trained: boolean, guardRaisedTick: bigint, startedTick: bigint,
): { readonly drainCentiPerTick: number; readonly perfectUntilTick: bigint } {
  if (!trained) return { drainCentiPerTick: BLOCK.drainCentiPerTick, perfectUntilTick: 0n };
  const rested = guardRaisedTick === 0n || startedTick >= guardRaisedTick + BigInt(PERFECT_GUARD_REST_TICKS);
  return {
    drainCentiPerTick: Math.floor(BLOCK.drainCentiPerTick * SHIELD_DISCIPLINE_DRAIN_PERCENT / 100),
    perfectUntilTick: rested ? startedTick + BigInt(PERFECT_GUARD_TICKS) : 0n,
  };
}

/** Battle Hardened: a broken guard leaves the player open for a shorter time. */
export function guardBreakRecoveryTicks(rank: number): number {
  return Math.max(4, BLOCK.breakRecoveryTicks - 2 * Math.max(0, Math.floor(rank)));
}

/** Blade Dancer builds one stack of this effect with each swing that hurts a creature. */
export const BLADE_RHYTHM_EFFECT = 'blade_rhythm';

/** Piercing Shot: the arrow flies on, low and straight, for about three tiles. */
export const PIERCING_FLIGHT_TICKS = 5;
export const PIERCING_SPEED_PIXELS_PER_TICK = 10;
export function piercingVelocity(velocityX: number, velocityY: number): { readonly x: number; readonly y: number } {
  const aim = normalizedBowAim(velocityX, velocityY) ?? { x: 1, y: 0 };
  const speed = PIERCING_SPEED_PIXELS_PER_TICK * FIXED_UNITS_PER_PIXEL;
  return { x: Math.round(aim.x * speed), y: Math.round(aim.y * speed) };
}
/** The low second flight hits the first creature in its way, never the one it already went through. */
export function piercingTarget(
  from: ProjectilePoint, to: ProjectilePoint, targets: readonly ProjectileTarget[], piercedId: string,
): ProjectileHit | null {
  return firstProjectileTargetHit(from, to, targets.filter((target) => target.kind === 'npc' && target.id !== piercedId));
}

/** The server counts whole ticks, so a draw the player saw finish can read one or two ticks short. */
export const FULL_DRAW_MS = 900;
export const MULTISHOT_VIGOUR_PERCENT = 150;
export const VOLLEY_SIDE_DAMAGE_PERCENT = 50;
export const PERFECT_VOLLEY_CHANCE_PERCENT = 20;
const VOLLEY_SPREAD_DEGREES = 8;

export interface BowVolleyArrow {
  readonly angleDegrees: number;
  readonly damagePercent: number;
  /** A conjured arrow is never dropped or picked up, so a volley cannot make ammunition. */
  readonly conjured: boolean;
}
export interface BowVolley {
  readonly kind: 'single' | 'multishot' | 'perfect';
  readonly arrows: readonly BowVolleyArrow[];
  readonly ammunition: number;
  readonly vigourPercent: number;
}
const SINGLE_SHOT: BowVolley = Object.freeze({
  kind: 'single', arrows: Object.freeze([{ angleDegrees: 0, damagePercent: 100, conjured: false }]),
  ammunition: 1, vigourPercent: 100,
});

/** One full draw. Multishot needs three arrows and half as much Vigour again; without them the bow looses one. */
export function resolveBowVolley(input: {
  readonly chargeMs: number;
  readonly skills: Pick<CombatSkillEffects, 'multishot' | 'perfectVolley'>;
  readonly ammunition: number;
  readonly affordsMultishot: boolean;
  readonly seedParts: readonly SkillCheckSeedPart[];
}): BowVolley {
  if (bowChargeFraction(input.chargeMs) * BOW_MAX_CHARGE_MS < FULL_DRAW_MS) return SINGLE_SHOT;
  if (input.skills.perfectVolley
    && statelessRoll([...input.seedParts, 'perfect_volley'], 100) < PERFECT_VOLLEY_CHANCE_PERCENT) {
    return { kind: 'perfect', ammunition: 1, vigourPercent: 100, arrows: [0, -1, 1, -2, 2].map((step) => ({
      angleDegrees: step * VOLLEY_SPREAD_DEGREES, damagePercent: step === 0 ? 100 : VOLLEY_SIDE_DAMAGE_PERCENT, conjured: step !== 0,
    })) };
  }
  if (input.skills.multishot && input.affordsMultishot && input.ammunition >= 3) {
    return { kind: 'multishot', ammunition: 3, vigourPercent: MULTISHOT_VIGOUR_PERCENT, arrows: [0, -1, 1].map((step) => ({
      angleDegrees: step * VOLLEY_SPREAD_DEGREES, damagePercent: step === 0 ? 100 : VOLLEY_SIDE_DAMAGE_PERCENT, conjured: false,
    })) };
  }
  return SINGLE_SHOT;
}

export function rotatedShot(velocityX: number, velocityY: number, angleDegrees: number): { readonly x: number; readonly y: number } {
  if (angleDegrees === 0) return { x: velocityX, y: velocityY };
  const angle = angleDegrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  return { x: Math.round(velocityX * cos - velocityY * sin), y: Math.round(velocityX * sin + velocityY * cos) };
}
