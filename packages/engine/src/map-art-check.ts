import type { StateValues } from '@orchard/sim';
import { mapObjectPrefab } from '@orchard/sim/map-object-records';
import { resolveObjectAppearance } from '@orchard/sim/object-presentation';
import { selectAtlasFrame, type AtlasMetadata } from '@orchard/ui';
import type { MapObjectRecords } from './map-object-presentation.js';

/** One kind of thing on a map that would show as the missing picture (`no such art`), or not at all (`no such drawing`). */
export interface MissingMapArt { readonly asset: string; readonly drawing: string; readonly why: 'no such art' | 'no such drawing'; readonly things: number; readonly first: string }

/** Goes over every placed thing of a map, and every look its rules can give it, and lists what the art does not have.
 * `artOf` answers with the drawings of an asset, or `undefined` when there is no such asset. */
export function missingMapArt(records: MapObjectRecords, artOf: (asset: string) => AtlasMetadata | undefined): readonly MissingMapArt[] {
  const missing = new Map<string, { asset: string; drawing: string; why: MissingMapArt['why']; things: number; first: string }>();
  for (const object of records.objects) {
    const prefab = mapObjectPrefab(records, object);
    if (prefab === null) continue;
    for (const placement of prefab.placements) {
      const shown = resolveObjectAppearance(placement, prefab.presentation, object.state as StateValues | undefined).placement;
      const looks = [shown, ...(prefab.presentation?.rules ?? []).filter(rule => rule.placementId === placement.id).map(rule => ({ ...placement, ...rule.appearance }))];
      const counted = new Set<string>();
      for (const { assetName: asset, visual } of looks) {
        const art = artOf(asset), key = `${asset}\n${visual.name}`;
        if (counted.has(key)) continue;
        counted.add(key);
        if (art !== undefined && selectAtlasFrame(art, visual.name, visual.frameIndex) !== null) continue;
        const entry = missing.get(key) ?? { asset, drawing: visual.name, why: art === undefined ? 'no such art' as const : 'no such drawing' as const, things: 0, first: object.id };
        entry.things += 1; missing.set(key, entry);
      }
    }
  }
  return [...missing.values()].sort((left, right) => right.things - left.things || left.asset.localeCompare(right.asset));
}
