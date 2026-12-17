import {
  HEARTH_ISLANDS,
  parseMapDocumentV3,
  serializeMapDocumentV3ForTransport,
  type MapDocumentV3,
  type MapPrefabDocumentV2,
} from "../packages/sim/src/index.js";
import type { IslandArtLookup } from "./apply-native-island-designs.js";
import {
  coast,
  contour,
  edges,
  falls,
  joins,
  reef,
  shelf,
} from "./cinderwake-flow-art.js";

import { shoreClip } from "./cinderwake-shore.js";
function clip(name: string, index: number): [string, string] | undefined {
  if (name === "prop_cf_cinder_lavafall_join" && joins[index])
    return [falls, joins[index]!];
  if (name === "tile_cf_cinder_coast_foam" && edges.has(index))
    return [coast, edges.get(index)!];
  if (name === "prop_cf_cinder_skerry_surf" && index >= 0 && index < 32)
    return [reef, contour(index)];
  // Geology frame 35 has no land neighbours. Keep open sea static.
  const water = shoreClip(index);
  if (name === "tile_cf_cinder_geology" && water !== null)
    return [shelf, contour(water)];
  return undefined;
}

/** Run after optional geology. Copy shared prefabs so foreign instances and
 * registered source selections retain their original appearance. */
export function applyCinderwakeFlow(
  doc: MapDocumentV3,
  lookup: IslandArtLookup,
): MapDocumentV3 {
  const originals = new Map(doc.prefabs.map((p) => [p.id, p]));
  const replacements = new Map<string, MapPrefabDocumentV2 | null>();
  const bounds = HEARTH_ISLANDS.cinderwake;
  const objects = doc.objects.map((o) => {
    if (
      !o.id.startsWith("summit-") ||
      o.tileX < bounds.minX ||
      o.tileX > bounds.maxX ||
      o.tileY < bounds.minY ||
      o.tileY > bounds.maxY
    )
      return o;
    const p = originals.get(o.prefabId)!;
    if (!replacements.has(p.id)) {
      let label = "",
        height = p.height;
      const placements = p.placements.map((v) => {
        if (v.visual.kind !== "variant") return v;
        const target = clip(v.assetName, v.visual.frameIndex);
        if (!target) return v;
        const [name, group] = target,
          art = lookup(name);
        if (
          art.kind !== "animation" ||
          art.frames < 2 ||
          art.blocksMovement ||
          art.collision.length ||
          art.registryRevision !== p.assetRegistryRevision
        )
          throw Error("Invalid flow registry entry " + name);
        label = name + " " + group;
        if (name === falls)
          height = Math.max(height, Math.ceil(art.height / 16));
        return {
          ...v,
          assetName: name,
          assetId: art.assetId,
          visual: { kind: "animation" as const, name: group, frameIndex: 0 },
        };
      });
      replacements.set(
        p.id,
        label
          ? {
              ...p,
              id: "summit-flow-" + replacements.size,
              title: label,
              revision: 1,
              height,
              placements,
            }
          : null,
      );
    }
    const next = replacements.get(p.id);
    return next
      ? { ...o, prefabId: next.id, prefabRevision: next.revision }
      : o;
  });
  const added = [...replacements.values()].filter(
    (p): p is MapPrefabDocumentV2 => p !== null,
  );
  if (!added.length) return doc;
  return parseMapDocumentV3(
    serializeMapDocumentV3ForTransport({
      ...doc,
      objects,
      prefabs: [...doc.prefabs, ...added],
    }),
  );
}
