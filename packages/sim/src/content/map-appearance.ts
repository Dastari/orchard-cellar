import { NATURAL_OBJECT_ASSET_ALIASES } from './natural-object.js';
import { resolveObjectDefinitionAppearance, type ResolvedObjectAppearance } from './object-archetype.js';
import type { ObjectContentDefinition } from './object-definition.js';
import type { ContentRegistry } from './registry.js';
import type { StateValues } from './stateful-components.js';

/** Bind native map art to authored object semantics. Revisions own this cache;
 * animation choice is part of identity, so an unlit frame never borrows a lit
 * frame's emitter. Ambiguous matches remain unbound. */
export interface BoundMapAppearance { readonly definition: ObjectContentDefinition; readonly appearance: ResolvedObjectAppearance; readonly state: StateValues }
const mapAppearanceBindings = new WeakMap<ContentRegistry, ReadonlyMap<string, BoundMapAppearance>>();
export function boundMapAppearance(
  registry: ContentRegistry, assetName: string, visualName: string, state?: StateValues,
): BoundMapAppearance | null {
  let bindings = mapAppearanceBindings.get(registry);
  if (bindings === undefined) {
    const candidates = new Map<string, BoundMapAppearance>();
    const ambiguous = new Set<string>();
    for (const definition of registry.objects.values()) {
      if (definition.retired === true) continue;
      const states = [definition.components.states?.lit?.type === 'bool' ? { lit: true } : {},
        ...(definition.components.overrides ?? []).map(o => o.when)];
      for (const [index, state] of states.entries()) {
        const appearance = resolveObjectDefinitionAppearance(definition, state);
        if (appearance.sprite === null) continue;
        const visual = index === 0 ? definition.components.sprite?.animationByState?.default ?? 'base' : appearance.sprite.animation;
        const assets = [appearance.sprite.asset, NATURAL_OBJECT_ASSET_ALIASES[appearance.sprite.asset]].filter((name): name is string => name !== undefined);
        for (const asset of assets) {
          const key = `${asset}/${visual}`;
          const previous = candidates.get(key);
          if (previous !== undefined && previous.definition.id !== definition.id
            && JSON.stringify(previous.appearance) !== JSON.stringify(appearance)) ambiguous.add(key);
          else if (previous === undefined) candidates.set(key, { definition, appearance, state });
        }
      }
    }
    for (const key of ambiguous) candidates.delete(key);
    bindings = candidates;
    mapAppearanceBindings.set(registry, bindings);
  }
  const binding = bindings.get(`${assetName}/${visualName}`) ?? null;
  if (binding === null || state === undefined) return binding;
  const declared = Object.fromEntries(Object.entries(state).filter(([key]) => binding.definition.components.states?.[key] !== undefined));
  return { ...binding, appearance: resolveObjectDefinitionAppearance(binding.definition, { ...binding.state, ...declared }) };
}
