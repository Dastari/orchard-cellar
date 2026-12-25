import type { SupportedContentDefinition } from './definitions.js';

type Definitions = ReadonlyMap<string, SupportedContentDefinition>;
type Furniture = Extract<SupportedContentDefinition, { readonly kind: 'object' }>;

/** The two letters a room keeps instead of the full name of a picture. */
export function interiorArtFingerprint(asset: string): string {
  let hash = 2166136261;
  for (const character of asset) { hash ^= character.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return ((hash >>> 4) % 1296).toString(36).padStart(2, '0');
}

const known = new WeakMap<Definitions, ReadonlyMap<string, readonly Furniture[]>>();
/** The active objects whose picture has these two letters, in the order of the definitions. Every piece of furniture of every
 * room asks for them, so one map of definitions is read through once only. The map must not change afterwards. */
export function objectsWithInteriorArt(definitions: Definitions, art: string): readonly Furniture[] {
  let index = known.get(definitions);
  if (index === undefined) {
    const made = new Map<string, Furniture[]>();
    for (const definition of definitions.values()) {
      if (definition.kind !== 'object' || definition.retired === true) continue;
      const asset = definition.components.sprite?.asset; if (asset?.startsWith('prop_cf_') !== true) continue;
      const letters = interiorArtFingerprint(asset), same = made.get(letters); if (same) same.push(definition); else made.set(letters, [definition]);
    }
    known.set(definitions, index = made);
  }
  return index.get(art) ?? [];
}
