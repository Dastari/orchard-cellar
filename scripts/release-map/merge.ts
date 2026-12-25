/** Puts the changes of several lanes, each made from the same map, onto one map. */
import { applyMapDocumentDelta, createMapDocumentDelta, mapDocumentSemanticHash, normalizeMapDocumentV3, type MapDocumentV3 } from '../../packages/sim/src/index.js';

export type Delta = ReturnType<typeof createMapDocumentDelta>;
/** Every single thing a change says: `cells 12,40`, `objects shed-2`, `title`. */
export const words = (delta: Delta): Map<string, string> => new Map([
  ...Object.entries(delta.metadata ?? {}).map(([name, value]) => [name, JSON.stringify(value)] as const),
  ...Object.entries(delta.collections ?? {}).flatMap(([name, changes]) => Object.entries(changes ?? {}).map(([key, value]) => [`${name} ${key}`, JSON.stringify(value)] as const)),
]);

/** Two lanes may say the same (a prefab both bring), never two things about one place. `parse` is the parser of the map. */
export function mergeLanes(base: MapDocumentV3, lanes: readonly { readonly name: string; readonly delta: Delta }[], parse: (json: string) => MapDocumentV3): MapDocumentV3 {
  const said = new Map<string, { readonly by: string; readonly value: string }>(); let map = base;
  for (const { name, delta } of lanes) {
    const mine = words(delta), again = new Set<string>();
    for (const [word, value] of mine) {
      const before = said.get(word);
      if (before === undefined) said.set(word, { by: name, value });
      else if (before.value === value) again.add(word);
      else throw new Error(`${before.by} and ${name} both change ${word}`);
    }
    const collections = Object.fromEntries(Object.entries(delta.collections ?? {}).map(([collection, changes]) => [collection, Object.fromEntries(Object.entries(changes ?? {}).filter(([key]) => !again.has(`${collection} ${key}`)))]));
    map = parse(applyMapDocumentDelta(map, { ...delta, collections, baseHash: mapDocumentSemanticHash(map) } as Delta));
  }
  return map;
}

const hiddenIds = (map: MapDocumentV3): ReadonlySet<string> => new Set(map.generatedSuppressions.flatMap(name => name.startsWith('resource-') ? [name.slice('resource-'.length)] : []));
/** A tree that the new map hides stays where the world has it. Without its place on the map the world would put it back to where it first grew, which may be a river by now. */
export function hiddenTreesStay(live: MapDocumentV3, next: MapDocumentV3): MapDocumentV3 {
  const hidden = hiddenIds(next), of = (map: MapDocumentV3, there: boolean) => (map.resourcePlacements ?? []).filter(({ id }) => hidden.has(id) === there);
  const resourcePlacements = [...of(next, false), ...of(live, true)]; const rest: { -readonly [K in keyof MapDocumentV3]: MapDocumentV3[K] } = { ...next }; delete rest.resourcePlacements;
  return normalizeMapDocumentV3({ ...rest, ...(resourcePlacements.length > 0 ? { resourcePlacements } : {}) });
}
