import type { Modifier } from './modifiers.js';
import { potionsReplacedBy, type PotionNature } from './potions.js';

export interface EffectDefinition {
  readonly name: string;
  readonly maxStacks: number;
  readonly durationTicks: number;
  readonly modifiers: readonly Modifier[];
  readonly family?: string;
  readonly scaleModifiersWithStacks?: boolean;
  readonly course?: 'meal' | 'drink';
  readonly potion?: PotionNature;
}

/** What was eaten or drunk before a descent still helps in the Delve, but half as much. */
export const DELVE_COURSE_SHARE = 0.5;

/** The effects that end when this one begins: one meal and one drink at a time, and one potion of each group. */
export function effectsReplacedBy<T extends { readonly effectKind: string }>(
  effects: readonly T[], effectKind: string, definitionFor: EffectDefinitionResolver,
): readonly T[] {
  const definition = definitionFor(effectKind), course = definition?.course;
  if (definition?.potion !== undefined) return potionsReplacedBy(effects, effectKind, definition.potion, (kind) => definitionFor(kind)?.potion);
  return course === undefined ? [] : effects.filter((effect) => effect.effectKind !== effectKind
    && definitionFor(effect.effectKind)?.course === course);
}

export type EffectDefinitionResolver = (effectKind: string) => EffectDefinition | null;

export interface PlayerEffectState {
  readonly id: bigint;
  readonly effectKind: string;
  readonly stacks: number;
  readonly appliedTick: bigint;
  readonly expiresTick: bigint;
}

export function effectActiveAt(effect: PlayerEffectState, authorityTick: bigint): boolean {
  return effect.expiresTick > authorityTick;
}

/** Reapplication refreshes duration and increases stacks only while the prior
 * instance is still live. Persistent row identity is retained for DB updates. */
export function refreshEffect(
  existing: PlayerEffectState | null,
  effectKind: string,
  authorityTick: bigint,
  definition: EffectDefinition,
  id = existing?.id ?? 0n,
  appliedStacks = 1,
): PlayerEffectState {
  if (!Number.isSafeInteger(appliedStacks) || appliedStacks < 1) {
    throw new Error('effect stacks must be a positive safe integer');
  }
  const refreshing = existing !== null
    && existing.effectKind === effectKind
    && effectActiveAt(existing, authorityTick);
  return {
    id,
    effectKind,
    stacks: refreshing
      ? Math.min(definition.maxStacks, existing.stacks + appliedStacks)
      : Math.min(definition.maxStacks, appliedStacks),
    appliedTick: authorityTick,
    expiresTick: authorityTick + BigInt(definition.durationTicks),
  };
}

export function activeEffects(
  effects: readonly PlayerEffectState[],
  authorityTick: bigint,
): readonly PlayerEffectState[] {
  return effects.filter((effect) => effectActiveAt(effect, authorityTick));
}

export function modifiersForEffects(
  effects: readonly PlayerEffectState[],
  authorityTick: bigint,
  definitionFor: EffectDefinitionResolver,
  /** How much of a meal or a drink counts here: `DELVE_COURSE_SHARE` in the Delve. */
  courseShare = 1,
): readonly Modifier[] {
  return activeEffects(effects, authorityTick).flatMap((effect) => {
    const definition = definitionFor(effect.effectKind);
    // Durable rows outlive content revisions. Missing or retired definitions
    // are inert until an active revision intentionally reintroduces the slug.
    if (definition === null) return [];
    const stacks = Math.max(1, Math.min(definition.maxStacks, Math.floor(effect.stacks)));
    const share = definition.course === undefined ? 1 : courseShare;
    return definition.modifiers.map((modifier) => {
      const family = modifier.family ?? definition.family;
      return {
        ...modifier,
        id: `${modifier.id}#${effect.id.toString()}`,
        value: Math.trunc((definition.scaleModifiersWithStacks === false
          ? modifier.value
          : modifier.value * stacks) * share),
        ...(family === undefined ? {} : { family }),
      };
    });
  });
}
