import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import {
  BLADE_RHYTHM_EFFECT, bowDrawProgressMs, bowDrawTimeMs, combatSkillEffects, guardRaise, piercingTarget, piercingVelocity,
  powerSwingDamageCenti, powerSwingReady, resolveBowVolley, rotatedShot,
} from './combat-skills.js';
import { modifiersForEffects, refreshEffect } from './effects.js';
import { compileEquipmentLoadout, skillEffectContextForItem } from './equipment-loadout.js';
import { runtimeEffectDefinition } from './content/runtime.js';
import { resolveModifierTarget, type StatTarget } from './modifiers.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';

const registry = bootstrapContentRegistry();
const stat = (ranks: Record<string, number>, itemKind: string, target: StatTarget, base: number) => resolveModifierTarget(
  target, base, compileEquipmentLoadout({ registry, inventory: [], selectedSlot: 0, trainedRanks: ranks,
    context: skillEffectContextForItem(registry, itemKind) }).modifiers,
);

describe('combat skills', () => {
  it('Steady Draw shortens a full draw by 10% per rank, for bows only', () => {
    const at = (rank: number, item = 'bow') => stat({ archery_basics: 1, steady_draw: rank }, item, 'bowDrawTime', 1000);
    expect([0, 1, 3].map((rank) => at(rank))).toEqual([1000, 900, 700]);
    expect(at(3, 'sword')).toBe(1000);
    expect(bowDrawTimeMs([])).toBe(1000);
    expect([350, 700, 900].map((ms) => bowDrawProgressMs(ms, 700))).toEqual([500, 1000, 1000]);
    expect(bowDrawProgressMs(500, undefined)).toBe(500);
  });
  it('Critical Eye raises the critical chance of arrows by two points per rank, not of swords', () => {
    const at = (rank: number, item: string) => stat({ archery_basics: 1, critical_eye: rank }, item, 'criticalChance', 1000);
    expect([0, 1, 3].map((rank) => at(rank, 'bow'))).toEqual([1000, 1200, 1600]);
    expect(at(3, 'sword')).toBe(1000);
  });
  it('Quick Recovery shortens the wait between sword swings, not bow shots', () => {
    const at = (rank: number, item: string) => stat({ blade_training: 1, quick_recovery: rank }, item, 'swingSpeed', 8);
    expect([0, 1, 3].map((rank) => at(rank, 'sword'))).toEqual([8, 7, 5]);
    expect(at(3, 'bow')).toBe(8);
  });
  it('Battle Hardened adds 5% Health per rank whatever is held', () => {
    for (const item of ['sword', 'axe', 'apple']) {
      expect([0, 1, 3].map((rank) => stat({ battle_conditioning: 1, battle_hardened: rank }, item, 'maxHealth', 10000)))
        .toEqual([10000, 10500, 11500]);
    }
  });
  it('still gives Battle Conditioning to swords and bows alike', () => {
    for (const item of ['sword', 'bow']) expect(stat({ battle_conditioning: 4 }, item, 'toolVigourCost', 1000)).toBe(800);
    expect(stat({ battle_conditioning: 4 }, 'axe', 'toolVigourCost', 1000)).toBe(1000);
  });
  it('Power Swing needs 1.5 seconds of rest and adds 75% damage', () => {
    expect(powerSwingReady(false, 0n, 100n)).toBe(false);
    expect([70n, 71n].map((last) => powerSwingReady(true, last, 100n))).toEqual([true, false]);
    expect([powerSwingDamageCenti(1600, false), powerSwingDamageCenti(1600, true)]).toEqual([1600, 2800]);
  });
  it('Shield Discipline cannot be kept perfect by tapping the guard', () => {
    expect(guardRaise(false, 0n, 100n)).toEqual({ drainCentiPerTick: 30, perfectUntilTick: 0n });
    expect(guardRaise(true, 0n, 100n)).toEqual({ drainCentiPerTick: 22, perfectUntilTick: 108n });
    expect(guardRaise(true, 81n, 100n).perfectUntilTick).toBe(0n);
    expect(guardRaise(true, 80n, 100n).perfectUntilTick).toBe(108n);
  });
  it('Piercing Shot flies on in the same direction and never hits the same creature twice', () => {
    const velocity = piercingVelocity(-300, 0);
    expect(velocity).toEqual({ x: -10 * FIXED_UNITS_PER_PIXEL, y: 0 });
    const box = (id: string, x: number, kind = 'npc') => ({ kind, id, left: x - 50, right: x + 50, top: -50, bottom: 50 });
    const flight = [{ x: 0, y: 0 }, { x: -1000, y: 0 }] as const;
    expect(piercingTarget(...flight, [box('1', 0), box('2', -600), box('3', -300)], '1')?.id).toBe('3');
    expect(piercingTarget(...flight, [box('1', 0), box('9', -300, 'player')], '1')).toBeNull();
  });
  it('Multishot and Perfect Volley only answer a full draw', () => {
    const volley = (skills: { multishot: boolean; perfectVolley: boolean }, extra = {}) => resolveBowVolley({
      chargeMs: 1000, skills, ammunition: 9, affordsMultishot: true, seedParts: ['seed'], ...extra });
    const multishot = { multishot: true, perfectVolley: false };
    expect(volley({ multishot: false, perfectVolley: false }).kind).toBe('single');
    expect(volley(multishot)).toMatchObject({ kind: 'multishot', ammunition: 3, vigourPercent: 150 });
    expect(volley(multishot).arrows.map(({ damagePercent }) => damagePercent)).toEqual([100, 50, 50]);
    for (const short of [{ chargeMs: 899 }, { ammunition: 2 }, { affordsMultishot: false }]) {
      expect(volley(multishot, short).kind).toBe('single');
    }
    const rolls = Array.from({ length: 1000 }, (_, index) => volley({ multishot: false, perfectVolley: true }, { seedParts: [index] }));
    const perfect = rolls.filter(({ kind }) => kind === 'perfect');
    expect(perfect.length / 1000).toBeCloseTo(0.2, 1);
    expect(perfect[0]).toMatchObject({ ammunition: 1, vigourPercent: 100 });
    expect(perfect[0]!.arrows.map(({ conjured }) => conjured)).toEqual([false, true, true, true, true]);
    expect(Math.hypot(...Object.values(rotatedShot(1000, 0, 16)))).toBeCloseTo(1000, -1);
  });
  it('Blade Dancer builds up to five stacks of 6% sword damage that fade together', () => {
    const definition = runtimeEffectDefinition(registry, BLADE_RHYTHM_EFFECT)!;
    let effect: ReturnType<typeof refreshEffect> | null = null;
    const power = [0, 1, 2, 3, 4, 5].map((swing) => {
      effect = refreshEffect(effect, BLADE_RHYTHM_EFFECT, BigInt(swing * 20), definition);
      return resolveModifierTarget('attackPower', 1000, modifiersForEffects([effect], BigInt(swing * 20), () => definition));
    });
    expect(power).toEqual([1060, 1120, 1180, 1240, 1300, 1300]);
    expect(modifiersForEffects([effect!], 180n, () => definition)).toEqual([]);
  });
  it('grants nothing at rank zero and every rule once learned', () => {
    expect(Object.values(combatSkillEffects(registry, {})).every((value) => !value)).toBe(true);
    expect(combatSkillEffects(registry, { power_swing: 1, shield_discipline: 1, battle_hardened: 3, piercing_shot: 1,
      multishot: 1, perfect_volley: 1, blade_dancer: 1, weapon_arts: 1, hunters_stride: 3, soft_step: 2 })).toEqual({ weaponArts: true, powerSwing: true, shieldDiscipline: true,
      guardRecovery: 3, piercingShot: true, multishot: true, perfectVolley: true, bladeRhythm: true, huntersStride: 3, softStep: 2 });
  });
});
