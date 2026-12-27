import type { EffectDefinition, PlayerEffectState } from './effects.js';
import type { VitalState } from './stats.js';

/** What mixtures from the Alchemy Bench do for the one who drinks them (wiki: Roadmap/Chemistry and Decisions/63-A4).
 * They are the short and strong help; dishes and wine are the long one. */

/** Health, mana or vigour at once; Health little by little; or something against the weather. One of each at a time. */
export const POTION_GROUPS = ['restore', 'mend', 'guard'] as const;
export type PotionGroup = typeof POTION_GROUPS[number];
export interface PotionRestore { readonly healthCenti?: number; readonly manaCenti?: number; readonly vigourCenti?: number }
export interface PotionNature {
  readonly group: PotionGroup;
  /** Minor, standard, greater. */ readonly strength: 0 | 1 | 2;
  readonly restores?: PotionRestore;
}
/** So long until the next potion, whichever it is. */
export const POTION_PAUSE_TICKS = 400n;

type Nature = Pick<EffectDefinition, 'potion' | 'family'>;
type NatureOf = (effectKind: string) => Nature | null;
type Effect = Pick<PlayerEffectState, 'effectKind' | 'appliedTick' | 'expiresTick'>;
type Vitals = Pick<VitalState, 'healthCenti' | 'manaCenti' | 'vigourCenti'>;
interface Most { readonly maxHealthCenti: number; readonly maxManaCenti: number; readonly maxVigourCenti: number }

/** A new potion ends the last one of its group. */
export const potionsReplacedBy = <T extends { readonly effectKind: string }>(effects: readonly T[], effectKind: string, potion: PotionNature, natureOf: (kind: string) => PotionNature | undefined): readonly T[] =>
  effects.filter((effect) => effect.effectKind !== effectKind && natureOf(effect.effectKind)?.group === potion.group);

export type PotionRefusal = 'potion_too_soon' | 'potion_weaker' | 'potion_not_needed';
/** Why somebody keeps the potion in the bag: nobody loses one for nothing. */
export function potionRefusal(effectKind: string, effects: readonly Effect[], tick: bigint, natureOf: NatureOf, vitals: Vitals, most: Most): PotionRefusal | null {
  const wanted = natureOf(effectKind), potion = wanted?.potion;
  if (potion === undefined) return null;
  const active = effects.flatMap((effect) => { const nature = effect.expiresTick > tick ? natureOf(effect.effectKind) : null; return nature?.potion === undefined ? [] : [{ effect, potion: nature.potion, family: nature.family }]; });
  if (active.some(({ effect }) => effect.appliedTick + POTION_PAUSE_TICKS > tick)) return 'potion_too_soon';
  if (potion.group !== 'restore' && active.some((one) => one.potion.group === potion.group && one.family === wanted?.family && one.potion.strength > potion.strength)) return 'potion_weaker';
  if (potion.restores === undefined) return null;
  const after = restoredVitals(vitals, potion.restores, most);
  return after.healthCenti === vitals.healthCenti && after.manaCenti === vitals.manaCenti && after.vigourCenti === vitals.vigourCenti ? 'potion_not_needed' : null;
}
/** Never above the most, and never less than there was. */
export function restoredVitals<T extends Vitals>(vitals: T, { healthCenti = 0, manaCenti = 0, vigourCenti = 0 }: PotionRestore, most: Most): T {
  const filled = (now: number, more: number, full: number) => Math.max(now, Math.min(full, now + more));
  return { ...vitals, healthCenti: filled(vitals.healthCenti, healthCenti, most.maxHealthCenti), manaCenti: filled(vitals.manaCenti, manaCenti, most.maxManaCenti), vigourCenti: filled(vitals.vigourCenti, vigourCenti, most.maxVigourCenti) };
}
