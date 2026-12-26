import type { ContentRegistry } from './content/registry.js';
import type { EffectDefinition } from './effects.js';
import { VINTNER } from './balance.js';
import { farmStars, goodsStars, labelStars, readLabel, writeLabel } from './stars.js';

export interface Bottle { readonly itemKind: string; readonly label?: string | undefined }

export function wineAge(registry: ContentRegistry, { itemKind }: Bottle): number {
  const tags = registry.items.get(`item:${itemKind}`)?.tags;
  return tags?.includes('drink.wine') ? goodsStars(registry, itemKind, undefined) : 0;
}

/** The three ages of each fruit share a ladder of effects. Its first rung names the young wine. */
export function youngWine(registry: ContentRegistry, bottle: Bottle): string | undefined {
  if (!wineAge(registry, bottle)) return undefined;
  return farmStars(registry)?.effects.find(row => row.item === `item:${bottle.itemKind}`)?.stars[0]?.slice('effect:'.length);
}

/** Two lead wines give the taste. An optional third rounds out the fruit, without adding another effect.
 * Use the finished (Select) bottle so it cannot go through the cask or the blending table again. */
export function blendWines(registry: ContentRegistry, wines: readonly Bottle[], maker: string, year: number): Bottle | null {
  const [first, second, third] = wines;
  if (!first || !second || wines.length > 3 || new Set(wines.map(wine => wine.itemKind)).size !== wines.length) return null;
  if (wines.some(wine => wineAge(registry, wine) !== 1 || !labelStars(wine.label) || readLabel(wine.label).blend)) return null;
  const itemKind = `select_${first.itemKind}`;
  if (wineAge(registry, { itemKind }) !== 3 || !registry.items.has(`item:${itemKind}`)) return null;
  const mean = Math.floor(wines.reduce((sum, wine) => sum + labelStars(wine.label), 0) / wines.length);
  const stars = Math.min(mean, third ? VINTNER.tripleFruitLimit : VINTNER.pairFruitLimit);
  const label = writeLabel({ stars, maker, year, blend: wines.slice(1).map(wine => wine.itemKind) });
  return { itemKind, label };
}

/** Resolve the two already-authored effects as one drink. This also gives a blend the usual replacement
 * and Delve rules. Never add the same benefit twice, even if the catalogue changes. */
export function blendEffect(registry: ContentRegistry, id: string): EffectDefinition | null {
  const [prefix, first, second, extra] = id.split('/');
  if (prefix !== 'blend' || !first || !second || extra !== undefined) return null;
  const left = registry.compiled.effects[first], right = registry.compiled.effects[second];
  if (left?.course !== 'drink' || right?.course !== 'drink') return null;
  const modifiers = [...left.modifiers, ...right.modifiers];
  if (new Set(modifiers.map(mod => mod.target)).size !== modifiers.length) return null;
  return {
    name: `${left.name} & ${right.name}`, maxStacks: 1, course: 'drink',
    durationTicks: Math.min(left.durationTicks, right.durationTicks),
    modifiers: modifiers.map(mod => ({ ...mod, value: Math.trunc(mod.value * VINTNER.effectPercent / 100) })),
  };
}
