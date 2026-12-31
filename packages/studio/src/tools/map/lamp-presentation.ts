import { LIVE_ISLAND_MAP_ID, TOPSIDE_SPACE_ID, mapStreetlampPlans, runtimeLandmarkPlaceablePlans, type ContentRegistry, type MapDocumentV3, type MapObjectInstance, type StreetlampPlan } from '@orchard/sim';
import type { MapEditorLiveMarker } from './editor-controller.js';
import { mapStreetlampLiveBindings } from './live-ownership.js';

const draftPlans = new WeakMap<MapDocumentV3, ReadonlyMap<string, StreetlampPlan>>();

/** Validate each candidate independently: an unfinished prefab edit must not
 * disconnect every other lamp from its published identity. Include disabled
 * lamps only to recognize their single authoritative fallback representation. */
function lampPlans(document: MapDocumentV3): ReadonlyMap<string, StreetlampPlan> {
  const cached = draftPlans.get(document);
  if (cached !== undefined) return cached;
  const prefabs = new Map(document.prefabs.map(prefab => [prefab.id, prefab]));
  const plans = new Map<string, StreetlampPlan>();
  for (const object of document.objects) {
    const prefab = prefabs.get(object.prefabId);
    if (!prefab?.placements.some(placement => placement.assetName === 'prop_cf_hearth_streetlamp')) continue;
    try {
      const plan = mapStreetlampPlans({ ...document, prefabs: [prefab], objects: [{ ...object, enabled: true }] })[0];
      if (plan !== undefined) plans.set(object.id, plan);
    } catch { /* Unsupported draft transforms remain separate, visible records. */ }
  }
  draftPlans.set(document, plans);
  return plans;
}

type AuthoredLampMarker = MapEditorLiveMarker & Pick<MapObjectInstance, 'layer'>;
export interface MapLampPresentation {
  /** Enabled authored lamp ID → authoritative appearance at its draft position. */
  readonly replacements: ReadonlyMap<string, AuthoredLampMarker>;
  /** Live rows without an enabled authored replacement, at authority positions. */
  readonly liveMarkers: readonly MapEditorLiveMarker[];
  /** Disabled authored lamps represented by their still-live authority row. */
  readonly disabledAuthoredIds: ReadonlySet<string>;
}

let lastLampCall: {
  readonly draft: MapDocumentV3;
  readonly published: MapDocumentV3 | null;
  readonly markers: readonly MapEditorLiveMarker[];
  readonly result: MapLampPresentation;
} | null = null;

/** Bind by the verified published map, never the editable draft's coordinates.
 * No rows are deleted or changed. Only a proven materialized lamp receives a
 * presentation projection, retaining its authoritative state and identity. */
export function resolveMapLampPresentation(
  draft: MapDocumentV3,
  published: MapDocumentV3 | null,
  markers: readonly MapEditorLiveMarker[],
): MapLampPresentation {
  if (lastLampCall !== null && lastLampCall.draft === draft && lastLampCall.published === published && lastLampCall.markers === markers) {
    return lastLampCall.result;
  }
  const replacements = new Map<string, AuthoredLampMarker>();
  const disabledAuthoredIds = new Set<string>();
  if (published === null || published.id !== LIVE_ISLAND_MAP_ID || draft.id !== published.id) {
    const result = { replacements, liveMarkers: markers, disabledAuthoredIds };
    lastLampCall = { draft, published, markers, result };
    return result;
  }
  const bindings = mapStreetlampLiveBindings(published);
  const objects = new Map(draft.objects.map(object => [object.id, object]));
  const plans = lampPlans(draft);
  const liveMarkers: MapEditorLiveMarker[] = [];
  for (const marker of markers) {
    const objectId = marker.mapMaterialized === true ? bindings.get(marker.id) : undefined;
    const object = objectId === undefined ? undefined : objects.get(objectId);
    const plan = objectId === undefined ? undefined : plans.get(objectId);
    if (object === undefined || plan === undefined || replacements.has(object.id)) {
      liveMarkers.push(marker);
      continue;
    }
    if (!object.enabled) {
      disabledAuthoredIds.add(object.id);
      liveMarkers.push(marker);
      continue;
    }
    replacements.set(object.id, {
      ...marker, tileX: plan.tileX, tileY: plan.tileY,
      worldX: plan.tileX * 16 + 8, worldY: (plan.tileY + 1) * 16,
      elevation: object.elevation, layer: object.layer,
    });
  }
  const result = { replacements, liveMarkers, disabledAuthoredIds };
  lastLampCall = { draft, published, markers, result };
  return result;
}

/** Enabled authored landmarks whose materialized live `world_placeable` row is
 * already visible and drawn at the same tile (campfires, Farmer Jane's grave,
 * etc.). Skipping the static landmark sprite prevents drawing the same prop
 * twice when live artwork is active, while offline documents keep drawing it. */
export function liveCoveredLandmarkIds(
  document: Pick<MapDocumentV3, 'id' | 'landmarks'>,
  registry: ContentRegistry | null,
  markers: readonly MapEditorLiveMarker[],
  hasArtwork: (marker: MapEditorLiveMarker) => boolean,
  isLayerVisible: (layer: MapEditorLiveMarker['layer']) => boolean,
): ReadonlySet<string> {
  if (document.id !== LIVE_ISLAND_MAP_ID || registry === null || markers.length === 0) return new Set();
  const plans = new Map(runtimeLandmarkPlaceablePlans(registry)
    .filter(plan => plan.spaceId === TOPSIDE_SPACE_ID)
    .map(plan => [plan.runtimeId.toString(), plan] as const));
  if (plans.size === 0) return new Set();
  const coveredRuntimeIds = new Map<string, { readonly tileX: number; readonly tileY: number }>();
  for (const marker of markers) {
    if (marker.entityKind !== 'placeable' || marker.spaceId !== TOPSIDE_SPACE_ID) continue;
    const plan = plans.get(marker.id);
    if (plan === undefined || plan.objectDefinitionId !== marker.definitionId
      || plan.tileX !== marker.tileX || plan.tileY !== marker.tileY) continue;
    if (!isLayerVisible(marker.layer) || !hasArtwork(marker)) continue;
    coveredRuntimeIds.set(marker.id, { tileX: plan.tileX, tileY: plan.tileY });
  }
  if (coveredRuntimeIds.size === 0) return new Set();
  const covered = new Set<string>();
  for (const landmark of document.landmarks) {
    if (!landmark.enabled) continue;
    const match = coveredRuntimeIds.get(String(landmark.sourceDecorationId));
    if (match !== undefined && match.tileX === landmark.tileX && match.tileY === landmark.tileY) {
      covered.add(landmark.id);
    }
  }
  return covered;
}
