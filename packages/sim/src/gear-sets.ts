import type { GearSetContentDefinition } from './content/gear-set-definition.js';
import type { Modifier } from './modifiers.js';

/** The sets with at least one worn piece, and how many different pieces of each are worn. */
export function wornGearSets(sets: Iterable<GearSetContentDefinition>, worn: ReadonlySet<string>): readonly { readonly set: GearSetContentDefinition; readonly count: number }[] {
  return [...sets].filter(set => set.retired !== true).map(set => ({ set, count: set.pieces.filter(piece => worn.has(piece)).length })).filter(({ count }) => count > 0);
}
/** What the worn pieces do together. Every step that is reached counts. The result still passes the limits for all equipment. */
export function gearSetModifiers(sets: Iterable<GearSetContentDefinition>, worn: ReadonlySet<string>): readonly Modifier[] {
  return wornGearSets(sets, worn).flatMap(({ set, count }) => set.bonuses.filter(bonus => bonus.worn <= count)
    .flatMap(bonus => bonus.modifiers.map(modifier => ({ ...modifier, id: `${set.id}.${bonus.worn}.${modifier.id}`, source: 'equipment' as const }))));
}
/** Resistance against cold, heat and poison is in basis points of what a hit or a state would do. 7500 is the most that clothes can give. */
export const RESISTANCES = ['coldResist', 'heatResist', 'poisonResist'] as const;
export type Resistance = typeof RESISTANCES[number];
export const MAX_RESIST_BP = 7_500;
export function afterResistance(amount: number, resistBp: number): number {
  return Math.ceil(amount * (10_000 - Math.max(0, Math.min(MAX_RESIST_BP, resistBp))) / 10_000);
}
