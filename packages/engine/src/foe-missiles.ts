import { abilityLines, abilityPlaces, along } from '@orchard/sim/combat-ability';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import type { AbilityCast, CombatAbilityFields } from '@orchard/sim';

interface FoeMissile {
  readonly lands: string;
  /** How far it rises on its way, and the height of the hand, in pixels. */
  readonly high: number;
  readonly from: number;
  /** How long what it leaves on the ground is seen, in ticks: a web that holds somebody stays until the attack is over. */
  readonly stays?: number;
}
/**
 * What a drawn monster throws or spits (`projectile` of its ability). Read from the row and the committed attack, so it
 * comes down where and when the server strikes. A `lob` strikes the moment the wind-up ends: it is thrown before that, and
 * the pictures of the thrower let go at the same tick (`thrownTicks`).
 */
export const FOE_MISSILES = {
  foe_thrown_stone: { lands: 'foe_stone_burst', high: 30, from: 24 },
  foe_web_shot: { lands: 'foe_web_net', high: 18, from: 10, stays: 30 },
  // Runs through the ground, so it never leaves it.
  foe_root_creep: { lands: 'foe_root_snare', high: 0, from: 0, stays: 30 },
  foe_cold_flame: { lands: 'foe_cold_burst', high: 0, from: 17 },
  foe_clay_dart: { lands: 'foe_dart_break', high: 0, from: 12 },
} as const satisfies Readonly<Record<string, FoeMissile>>;
export type FoeMissileName = keyof typeof FOE_MISSILES;
/** Every effect sprite a missile needs. */
export const FOE_EFFECTS: readonly string[] = Object.entries(FOE_MISSILES).flatMap(([name, missile]) => [name, missile.lands]);

const THROWN_TICKS = 9, TICKS_PER_SECOND = 20, CHEST = 9;
/** How long before the end of the wind-up a thrown thing leaves the hand: 0 for everything that is not thrown. */
export const thrownTicks = (ability: Pick<CombatAbilityFields, 'form' | 'projectile'>, tellTicks: number): number =>
  ability.form === 'lob' && ability.projectile !== undefined ? Math.min(THROWN_TICKS, Math.floor(tellTicks * 0.45)) : 0;

export interface FoeMissileSprite {
  readonly name: string;
  readonly animation: 'fly' | 'burst';
  /** Seconds the group has been playing. */
  readonly seconds: number;
  /** The place on the ground below it, in pixels of the map. */
  readonly x: number;
  readonly y: number;
  /** How far above the ground it is. */
  readonly high: number;
}

const BURST_TICKS = 10;
/** Everything of one attack that is in the air or has just come down. */
export function foeMissilesAt(ability: CombatAbilityFields, cast: AbilityCast, tick: bigint): readonly FoeMissileSprite[] {
  const name = ability.projectile, missile: FoeMissile | undefined = name === undefined ? undefined : FOE_MISSILES[name as FoeMissileName];
  if (name === undefined || missile === undefined) return [];
  const elapsed = Number(tick - cast.startedTick), px = (value: number) => value / FIXED_UNITS_PER_PIXEL;
  const flying = (from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, share: number, age: number, high: number): FoeMissileSprite => {
    const at = along({ from, to }, share);
    return { name, animation: 'fly', seconds: age / TICKS_PER_SECOND, x: px(at.x), y: px(at.y), high };
  };
  const burst = (at: { readonly x: number; readonly y: number }, age: number): FoeMissileSprite => ({ name: missile.lands, animation: 'burst', seconds: age / TICKS_PER_SECOND, x: px(at.x), y: px(at.y), high: 0 });
  if (ability.form === 'lob') {
    const flight = thrownTicks(ability, cast.tellTicks), origin = { x: cast.originX, y: cast.originY };
    return abilityPlaces(ability, cast).flatMap((to, index) => {
      const lands = cast.tellTicks + index * (ability.everyTicks ?? 0), age = elapsed - (lands - flight), share = age / flight;
      if (age < 0 || elapsed >= lands + (missile.stays ?? BURST_TICKS)) return [];
      if (elapsed >= lands) return [burst(to, elapsed - lands)];
      return [flying(origin, to, share, age, missile.from * (1 - share) + Math.sin(share * Math.PI) * missile.high)];
    });
  }
  if (ability.form !== 'shot' && ability.form !== 'volley') return [];
  const age = elapsed - cast.tellTicks;
  if (age < 0 || age >= cast.activeTicks + BURST_TICKS) return [];
  return abilityLines(ability, cast).map(({ from, to }) => age < cast.activeTicks ? flying(from, to, (age + 1) / cast.activeTicks, age, CHEST) : burst(to, age - cast.activeTicks));
}
