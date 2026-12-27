import type { ContentRegistry } from './registry.js';
import { activeItemContentDefinition, runtimeDurabilityDefinition } from './runtime.js';

export interface RepairMaterial { readonly itemKind: string; readonly count: number }

const slug = (id: string): string => id.slice(id.indexOf(':') + 1);

/** The recipe that makes an item, once for each registry. */
const RECIPES = new WeakMap<ContentRegistry, ReadonlyMap<string, { readonly out: number; readonly inputs: readonly (readonly [string, number])[] }>>();
function recipesByOutput(registry: ContentRegistry) {
  const known = RECIPES.get(registry);
  if (known !== undefined) return known;
  const made = new Map<string, { out: number; inputs: (readonly [string, number])[] }>();
  for (const recipe of [...registry.recipes.values()].sort((a, b) => a.id < b.id ? -1 : 1)) {
    if (recipe.retired === true || made.has(slug(recipe.output.item))) continue;
    made.set(slug(recipe.output.item), { out: recipe.output.count, inputs: recipe.recipeKind === 'shaped'
      ? recipe.pattern.flat().filter(cell => cell !== null).map(cell => [slug(cell), 1] as const)
      : recipe.inputs.map(({ item, count }) => [slug(item), count] as const) });
  }
  RECIPES.set(registry, made);
  return made;
}

/** What a new one is made of, as a sum of shares: a tool that went into it counts as its own materials. */
function originalMaterials(registry: ContentRegistry, itemKind: string, trail: readonly string[] = []): ReadonlyMap<string, number> | null {
  const recipe = trail.includes(itemKind) ? undefined : recipesByOutput(registry).get(itemKind);
  if (recipe === undefined) return null;
  const sum = new Map<string, number>();
  const add = (kind: string, count: number) => sum.set(kind, (sum.get(kind) ?? 0) + count);
  for (const [kind, count] of recipe.inputs) {
    const inner = runtimeDurabilityDefinition(registry, kind) === null ? null : originalMaterials(registry, kind, [...trail, itemKind]);
    if (inner === null) add(kind, count / recipe.out);
    else for (const [part, amount] of inner) add(part, amount * count / recipe.out);
  }
  return sum;
}

/**
 * What mending an item costs: the share of its original materials that is worn away, rounded up for each material.
 * An item nobody can make costs the same share of the number of pieces its content names (`repairCost` of `repairMaterial`).
 * Empty when it is whole, null when it cannot be mended.
 */
export function repairMaterials(registry: ContentRegistry, itemKind: string, durability: number): readonly RepairMaterial[] | null {
  const definition = runtimeDurabilityDefinition(registry, itemKind);
  if (definition === null || activeItemContentDefinition(registry, itemKind) === undefined) return null;
  const missing = definition.maximum - Math.max(0, Math.min(definition.maximum, durability));
  if (missing === 0) return [];
  const original = originalMaterials(registry, itemKind) ?? new Map([[definition.repairItemKind, definition.repairItemCount]]);
  // The tiny step down keeps 3 × 1/3 from costing one more than it should.
  return [...original].map(([kind, count]) => ({ itemKind: kind, count: Math.max(1, Math.ceil(count * missing / definition.maximum - 1e-9)) }));
}
