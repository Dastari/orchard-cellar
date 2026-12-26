import {
  MAP_GAMEPLAY_ANCHOR_LABEL_MAX_LENGTH, resolveObjectAppearance, objectPropertyValues, resourceEditableProperties, bootstrapContentRegistry, MAP_BIOME_IDS, type TerrainSurfaceFamilyId, type MapObjectInstance, type ObjectStateDefinition, type ObjectPropertyValue,
  TOPSIDE_SPACE_ID,
  mapCellKey,
  mapDocumentV3Hash,

  contentDefinitionRowsHash,
  parseContentDefinition,
  type ContentRegistry,

  type MapContentLayerId,
  type MapDocumentV3,
  type TilesetContentDefinition,
  pavingFamilyOf,
} from '@orchard/sim';
import { mapMaterialChoices, mapObjectCategory, mapPaletteColumns, MAP_OBJECT_FILTERS, type MapObjectFilter } from './material-palette.js';
import { mapPixelToolIcon, type MapPixelTool } from './pixel-tool-icons.js';
import { drawMapResizePreview, drawMapTileInspection, drawMapTileTarget, drawPaletteDragGhost, mapTileInspectionHeight } from './workspace-overlays.js';
import type { StudioPropertyRowModel } from '../../shell/studio-models.js';
import { studioLibraryDrawer } from '../../shell/workspace-controls.js';
import { terrainProjectedDepthForElevation, type TerrainArray } from '@orchard/engine';
import {
  ui as kit, uiFixed, type UiElement, type UiButtonModifiers, type UiButtonDrag, type UiTone, type UiPoint,
  CanvasTextEditor,
  loadGeneratedAsset,
  loadGeneratedAssetCatalog,
  selectAtlasFrame,
  type AtlasFrame,
  type LoadedAsset,
  type UiIconName,
  type UiRect,
} from '@orchard/ui/studio';
import type {
  StudioCanvasToolContext,

  StudioCanvasToolSurface,
} from '../../shell/canvas-tool.js';
import { requestStudioFileDownload } from '../../shell/file-download.js';
import type { AdminObjectsApi } from '../../admin/objects-api.js';
import type { StudioSelection, StudioConnectionView } from '../../shell/index.js';
import { studioRoleCan } from '../../shell/access.js';
import { buildAssetPalette, paletteAnimationFrame, type AssetPaletteItem } from '../object/asset-palette.js';

import {
  MapEditorController,
  type MapEditorLiveMarker,
} from './editor-controller.js';
import { MapEditorRenderer, mapGameplayAnchorMarkerScreenPosition } from './editor-renderer.js';
import {
  mapObjectCatalogEntriesWithContent,
  mapObjectDefinitionsFromContentRows,
  type MapContentDefinitionRow,
} from './content-object-catalog.js';
import {
  MapSpawnHereModel,
  isMapFunctionalLiveDefinitionId,
  mapLiveSpawnAvailability,
  type MapFunctionalLiveDefinitionId,
  type MapSpawnHereReceipt,
} from './live-object-tools.js';
import {
  MapRuntimeObjectActionModel,
  mapRuntimeObjectAvailability,
  type MapRuntimeObjectDraft,
  type MapRuntimeObjectReceipt,
} from './runtime-object-actions.js';
import {
  MapNpcLocationActionModel,
  mapNpcLocationAvailability,
  type MapNpcLocationMarker,
  type MapNpcLocationReceipt,
} from './npc-location-actions.js';
import {
  MapSchemaInspectorActionModel,
  mapSchemaInspectorAvailability,
  parseMapSchemaInspectorAction,
  type MapSchemaInspectorAuthority,
  type MapSchemaInspectorField,
  type MapSchemaInspectorReceipt,
} from './schema-inspector-actions.js';
import {  MapEditorModel } from './model.js';
import { MapRouteSessionStore, mapRouteSessionState, type MapOutlinerView } from './route-session-state.js';
import { studioMapId } from './routes.js';
import {
  mapCanvasInspectorRows,
} from './canvas-dock-projections.js';
import {
  createMapOutlinerTreeState,

  type MapOutlinerTreeState,
} from './outliner-tree.js';

import {
  inspectMapSelection,
  type MapGeneratedSelectionDescriptor,
  type MapSelectionInspection,
} from './selection-inspection.js';
import {
  type MapLayerSelectionState,
} from './layer-selection.js';
import { createMapDocumentExport } from './document-export.js';
import { MapAutoPublishCoordinator } from './auto-publish.js';
import { mapResizeImpactLossCount, type MapResizeEdge, type MapResizeImpact } from './resize.js';
import { verifiedStudioLiveContent } from './live-content-registry.js';
import type { LiveMapPublicationProgress } from '../../world-chunks/publication.js';
import {
  OFFLINE_TERRAIN_AUTHORING_PALETTE,
  liveTerrainAuthoringPalette,

  type ExactTerrainOverrideChoice,

  type TerrainAuthoringPalette,
  type TerrainPalettePreview,
} from './terrain-authoring-palette.js';

interface MapCanvasInspectionCache {
  readonly document: MapDocumentV3;
  readonly selection: ReturnType<MapEditorModel['selection']>;
  readonly activeLayer: MapContentLayerId;
  readonly hiddenKey: string;
  /** Stable selected-resource signature. Unrelated live-row churn must not
   * invalidate a tile or authored-object inspection. */
  readonly generatedEntityKey: string;
  readonly inspection: MapSelectionInspection | null;
}

interface MapCanvasState {
  readonly model: MapEditorModel;
  readonly interaction: MapEditorController;
  readonly renderer: MapEditorRenderer;
  readonly search: CanvasTextEditor;
  readonly layerName: CanvasTextEditor;
  readonly anchorLabel: CanvasTextEditor;
  readonly session: MapRouteSessionStore;
  readonly autoPublish: MapAutoPublishCoordinator;
  autoPublishEnabled: boolean;
  paletteOffset: number;
  contextGesture?: {x:number;y:number;moved:boolean};
  panMode?: boolean;
  moreControls?: boolean;
  contextMenu?: {x:number;y:number};
  propertyEditors?: Map<string,{source:string;editor:CanvasTextEditor}>;
  paletteDrag?: { prefabId: string; point: {x:number;y:number}; active: boolean };
  paletteSuggestionsOpen: boolean;
  paletteBounds: UiRect;
  paletteRowCount: number;
  paletteVisibleRows: number;
  layerOffset: number;
  layerBounds: UiRect;
  layerActiveId: MapContentLayerId | null;
  layerVisibleCount: number;
  /** Ephemeral drawer selection. The controller's activeLayer remains the
   * single placement/authoring target persisted by route session state. */
  layerSelection: MapLayerSelectionState | null;
  renamingLayerId: MapContentLayerId | null;
  editingAnchorId: string | null;
  anchorLabelError: string | null;
  resizeMode: boolean;
  resizeImpact: MapResizeImpact | null;
  dismissedConflictRevision: number | null;
  publishError: string | null;
  selectionOffset: number;
  selectionBounds: UiRect;
  selectionRowCount: number;
  selectionActiveKey: string | null;
  inspectionCache: MapCanvasInspectionCache | null;
  exactTerrainPaletteCache: {
    readonly document: MapDocumentV3;
    readonly tileKey: string;
    readonly query: string;
    readonly contentKey: string;
    readonly choices: readonly ExactTerrainOverrideChoice[];
  } | null;
  terrainPaletteSource: object | null;
  terrainPalette: TerrainAuthoringPalette;
  catalogLoading: boolean;
  catalogReady: boolean;
  catalogPalette: readonly AssetPaletteItem[] | null;
  objectFilter: MapObjectFilter;
  catalogAssetRevision: string;
  catalogContentSource: readonly MapContentDefinitionRow[] | undefined | null;
  catalogItems: ReadonlyMap<string, AssetPaletteItem>;
  catalogDefinitionIds: ReadonlyMap<string, string>;
  liveSpawnApi: AdminObjectsApi | null;
  liveSpawnModel: MapSpawnHereModel | null;
  liveSpawnMode: boolean;
  liveSpawnDefinitionId: MapFunctionalLiveDefinitionId | null;
  liveSpawnPrefabId: string | null;
  liveSpawnTarget: Readonly<{ readonly tileX: number; readonly tileY: number;
    readonly elevation: number }> | null;
  liveSpawnPreviewing: boolean;
  liveSpawnCommitting: boolean;
  liveSpawnRequest: number;
  runtimeObjectModel: MapRuntimeObjectActionModel | null;
  runtimeObjectMarker: MapEditorLiveMarker | null;
  runtimeObjectMoveMode: boolean;
  runtimeObjectTarget: Readonly<{ readonly tileX: number; readonly tileY: number;
    readonly elevation: number }> | null;
  runtimeObjectPreviewing: boolean;
  runtimeObjectCommitting: boolean;
  runtimeObjectRequest: number;
  npcLocationModel: MapNpcLocationActionModel | null;
  npcLocationMarker: MapNpcLocationMarker | null;
  npcLocationMoveMode: boolean;
  npcLocationTarget: Readonly<{ readonly tileX: number; readonly tileY: number;
    readonly elevation: number }> | null;
  npcLocationPreviewing: boolean;
  npcLocationCommitting: boolean;
  npcLocationRequest: number;
  readonly schemaActionEditor: CanvasTextEditor;
  schemaActionModel: MapSchemaInspectorActionModel | null;
  schemaActionField: StudioPropertyRowModel | null;
  schemaActionTargetId: string | null;
  schemaActionError: string | null;
  schemaActionPreviewing: boolean;
  schemaActionCommitting: boolean;
  schemaActionRequest: number;
  schemaLiveRowsSource: object | null;
  schemaContentSource: object | null;
  schemaContentAuthorityKey: string;
  liveObjectRegistry: ContentRegistry | null;
  disposed: boolean;
  readonly previewAssets: Map<string, LoadedAsset>;
  readonly previewLoading: Set<string>;
  readonly previewFailureAt: Map<string, number>;
  readonly previewAttempts: Map<string, number>;
  readonly previewRetryTimers: Map<string, ReturnType<typeof setTimeout>>;
  outlinerDocument: MapDocumentV3 | null;
  leftView: MapOutlinerView;
  outlinerOffset: number;
  outlinerBounds: UiRect;
  outlinerRowCount: number;
  outlinerVisibleRows: number;
  readonly worldOutlinerSearch: CanvasTextEditor;
  readonly liveOutlinerSearch: CanvasTextEditor;
  worldOutlinerState: MapOutlinerTreeState;
  liveOutlinerState: MapOutlinerTreeState;
  inspectorView: 'selection' | 'schema';
}

export type MapEditorPublishState = 'CLEAN' | 'DIRTY' | 'PUBLISHING' | 'CONFLICT';

export interface MapEditorPublishPresentation {
  readonly state: MapEditorPublishState;
  readonly disabled: boolean;
  readonly tooltip: string;
  readonly icon: UiIconName;
  readonly tone?: 'success' | 'danger';
}

/** Static world S7b-3: the publish button's label and tooltip while a topside publication runs. */
export function mapPublishProgressText(progress: LiveMapPublicationProgress | null | undefined): { readonly label: string; readonly tooltip: string } {
  switch (progress?.phase) {
    case 'predicting': return { label: 'Preparing…', tooltip: 'PUBLISHING — Preparing the island edit' };
    case 'materialising': return { label: 'Building chunks…', tooltip: 'PUBLISHING — Building the island chunks (about a minute)' };
    case 'verifying': return { label: 'Checking chunks…', tooltip: 'PUBLISHING — Checking the chunks against the server' };
    case 'uploading': return {
      label: `Uploading ${progress.done ?? 0}/${progress.total ?? 0}…`,
      tooltip: `PUBLISHING — Uploading changed chunks (${progress.done ?? 0} of ${progress.total ?? 0})`,
    };
    case 'committing': return { label: 'Going live…', tooltip: 'PUBLISHING — Publishing the map and its chunks together' };
    default: return { label: 'Publishing…', tooltip: 'PUBLISHING — Waiting for live authority' };
  }
}

export function mapEditorPublishPresentation(input: {
  readonly dirty: boolean;
  readonly publishing: boolean;
  readonly progress?: LiveMapPublicationProgress | null;
  readonly conflictRevision: number | null;
  readonly validation: 'ready' | 'pending' | 'invalid';
  readonly baseRevision: number;
  readonly connected: boolean;
  readonly synchronizing: boolean;
  readonly authorized: boolean;
  readonly publishAvailable: boolean;
}): MapEditorPublishPresentation {
  if (input.conflictRevision !== null) return {
    state: 'CONFLICT', disabled: true, icon: 'lock', tone: 'danger',
    tooltip: `CONFLICT — Live revision ${input.conflictRevision} changed; reload latest or keep this local draft`,
  };
  if (input.publishing) return {
    state: 'PUBLISHING', disabled: true, icon: 'cloudConnect',
    tooltip: mapPublishProgressText(input.progress).tooltip,
  };
  if (!input.dirty) return {
    state: 'CLEAN', disabled: true, icon: 'save',
    tooltip: 'CLEAN — No unpublished map changes',
  };
  if (input.synchronizing) return {
    state: 'DIRTY', disabled: true, icon: 'cloudPublish',
    tooltip: 'DIRTY — Wait for the live map subscription to synchronize',
  };
  if (!input.connected) return {
    state: 'DIRTY', disabled: true, icon: 'cloudPublish',
    tooltip: 'DIRTY — Connect to the live world to publish',
  };
  if (!input.authorized) return {
    state: 'DIRTY', disabled: true, icon: 'cloudPublish',
    tooltip: 'DIRTY — Map publish permission is required',
  };
  if (!input.publishAvailable) return {
    state: 'DIRTY', disabled: true, icon: 'cloudPublish',
    tooltip: 'DIRTY — Live map publishing is unavailable',
  };
  return {
    state: 'DIRTY', disabled: false, icon: 'cloudPublish', tone: 'success',
    tooltip: `DIRTY — Publish local changes against live revision ${input.baseRevision}`,
  };
}

interface TerrainPaletteSnapshot {
  readonly source: object | null;
  readonly palette: TerrainAuthoringPalette;
}

/** Region failures must not authorize mutations against stale live projections. */
function mapRegionAvailable(view: StudioConnectionView | undefined): boolean {
  return view?.connected === true && !view.synchronizing && view.error === null
    && (!('mapError' in view) || view.mapError == null);
}

function terrainPaletteSnapshot(context: StudioCanvasToolContext): TerrainPaletteSnapshot {
  const live = context.controller.liveAdapter();
  if (live === null) return { source: null, palette: OFFLINE_TERRAIN_AUTHORING_PALETTE };
  const view = live.view();
  const head = view.contentHead;
  const rows = view.contentDefinitions;
  const ready = mapRegionAvailable(view)
    && head !== undefined && head !== null && rows !== undefined
    && rows.length === head.definitionCount;
  const readinessKey = ready
    ? `${head.revision}:${head.contentHash}`
    : `unavailable:${String(head?.revision ?? view.contentRevision ?? 'none')}:${rows?.length ?? 'none'}`;
  if (!ready) return { source: rows ?? view, palette: liveTerrainAuthoringPalette([], readinessKey) };
  try {
    const sourceRows = rows.map(({ id, kind, slug, json }) => ({ id, kind, slug, json }));
    if (contentDefinitionRowsHash(sourceRows) !== head.contentHash) {
      return { source: rows, palette: liveTerrainAuthoringPalette([], `${readinessKey}:hash-mismatch`) };
    }
    const definitions = rows.flatMap((row): readonly TilesetContentDefinition[] => {
      if (row.kind !== 'tileset') return [];
      const definition = parseContentDefinition(row.kind, row.json);
      return definition.kind === 'tileset' ? [definition] : [];
    });
    return { source: rows, palette: liveTerrainAuthoringPalette(definitions, readinessKey) };
  } catch {
    return { source: rows, palette: liveTerrainAuthoringPalette([], `${readinessKey}:invalid`) };
  }
}

function syncTerrainPalette(state: MapCanvasState, context: StudioCanvasToolContext): void {
  const snapshot = terrainPaletteSnapshot(context);
  if (snapshot.source === state.terrainPaletteSource
    && snapshot.palette.contentKey === state.terrainPalette.contentKey) return;
  state.terrainPaletteSource = snapshot.source;
  state.terrainPalette = snapshot.palette;
  state.exactTerrainPaletteCache = null;
  state.interaction.setTerrainAuthoringPalette(snapshot.palette);
  if (state.renderer.setTerrainAuthoringPalette(snapshot.palette)) {
    state.renderer.prepareInspectionTerrain(state.model.document(), state.model.terrainIdentity());
  }
}

function createState(context: StudioCanvasToolContext, mapId: string): MapCanvasState {
  const model = new MapEditorModel(mapId, {
    selection: context.controller.selection,
    inspector: context.controller.inspector,
    validation: context.controller.validation,
    notifications: context.controller.notifications,
    live: () => context.controller.liveAdapter(),
  });
  const session = new MapRouteSessionStore(context.route.path, model.document().id);
  let restored = session.restore();
  if (restored !== null && (!model.document().layers.some(({ id }) => id === restored!.activeLayer)
    || !restored.hiddenLayers.every((id) => model.document().layers.some((layer) => layer.id === id))
    || !restored.userLockedLayers.every((id) => model.document().layers.some((layer) => layer.id === id))
    || (restored.soloLayer !== null
      && !model.document().layers.some((layer) => layer.id === restored!.soloLayer))
    || !model.restoreSession(
      restored.workspace, restored.hiddenLayers, [], null,
    ))) {
    restored = null;
  }
  const terrainPalette = terrainPaletteSnapshot(context);
  const interaction = new MapEditorController(model, context.invalidate, terrainPalette.palette);
  interaction.selectEditingTool(restored?.workspace === 'terrain' ? 'terrain' : 'objects');
  if (restored !== null) interaction.restoreSession(restored);
  const renderer = new MapEditorRenderer(context.invalidate, terrainPalette.palette);
  // Start the immutable terrain derivative when the route mounts. Browser
  // builds use the worker; non-browser/test hosts use the compatibility path.
  // Either way, later selection only reads the completed renderer cache.
  renderer.prepareInspectionTerrain(model.document(), model.terrainIdentity());
  const state = {} as MapCanvasState;
  Object.assign(state, {
    objectFilter: 'all',
    model,
    interaction,
    renderer,
    search: new CanvasTextEditor({ value: restored?.paletteQuery ?? '', maxLength: 80, onChange: () => {
      state.paletteOffset = 0;
      context.invalidate();
    } }),
    layerName: new CanvasTextEditor({ maxLength: 48, onChange: () => context.invalidate() }),
    anchorLabel: new CanvasTextEditor({ maxLength: 4_096, onChange: () => {
      state.anchorLabelError = null;
      context.invalidate();
    } }),
    schemaActionEditor: new CanvasTextEditor({ maxLength: 128, onChange: () => {
      state.schemaActionError = null;
      context.invalidate();
    } }),
    worldOutlinerSearch: new CanvasTextEditor({ value: restored?.authoredOutliner.query ?? '', maxLength: 80,
      onChange: () => { state.outlinerOffset = 0; context.invalidate(); } }),
    liveOutlinerSearch: new CanvasTextEditor({ maxLength: 80,
      onChange: () => { state.outlinerOffset = 0; context.invalidate(); } }),
    session,
    autoPublish: new MapAutoPublishCoordinator(context.invalidate),
    autoPublishEnabled: false,
    paletteOffset: restored?.paletteOffset ?? 0,
    paletteBounds: { x: 0, y: 0, width: 0, height: 0 },
    paletteRowCount: 0,
    paletteVisibleRows: 0,
    layerOffset: 0,
    layerBounds: { x: 0, y: 0, width: 0, height: 0 },
    layerActiveId: null,
    layerVisibleCount: 0,
    layerSelection: null,
    renamingLayerId: null,
    editingAnchorId: null,
    anchorLabelError: null,
    resizeMode: false,
    resizeImpact: null,
    dismissedConflictRevision: null,
    publishError: null,
    selectionOffset: 0,
    selectionBounds: { x: 0, y: 0, width: 0, height: 0 },
    selectionRowCount: 0,
    selectionActiveKey: null,
    inspectionCache: null,
    exactTerrainPaletteCache: null,
    terrainPaletteSource: terrainPalette.source,
    terrainPalette: terrainPalette.palette,
    catalogLoading: false,
    catalogReady: false,
    catalogPalette: null,
    catalogAssetRevision: '',
    catalogContentSource: null,
    catalogItems: new Map(),
    catalogDefinitionIds: new Map(),
    liveSpawnApi: null,
    liveSpawnModel: null,
    liveSpawnMode: false,
    liveSpawnDefinitionId: null,
    liveSpawnPrefabId: null,
    liveSpawnTarget: null,
    liveSpawnPreviewing: false,
    liveSpawnCommitting: false,
    liveSpawnRequest: 0,
    runtimeObjectModel: null,
    runtimeObjectMarker: null,
    runtimeObjectMoveMode: false,
    runtimeObjectTarget: null,
    runtimeObjectPreviewing: false,
    runtimeObjectCommitting: false,
    runtimeObjectRequest: 0,
    npcLocationModel: null,
    npcLocationMarker: null,
    npcLocationMoveMode: false,
    npcLocationTarget: null,
    npcLocationPreviewing: false,
    npcLocationCommitting: false,
    npcLocationRequest: 0,
    schemaActionModel: null,
    schemaActionField: null,
    schemaActionTargetId: null,
    schemaActionError: null,
    schemaActionPreviewing: false,
    schemaActionCommitting: false,
    schemaActionRequest: 0,
    schemaLiveRowsSource: null,
    schemaContentSource: null,
    schemaContentAuthorityKey: '',
    liveObjectRegistry: null,
    disposed: false,
    previewAssets: new Map(),
    previewLoading: new Set(),
    previewFailureAt: new Map(),
    previewAttempts: new Map(),
    previewRetryTimers: new Map(),
    outlinerDocument: null,
    leftView: restored?.outlinerView ?? 'palette',
    outlinerOffset: 0,
    outlinerBounds: { x: 0, y: 0, width: 0, height: 0 },
    outlinerRowCount: 0,
    outlinerVisibleRows: 0,
    worldOutlinerState: restored?.authoredOutliner ?? Object.freeze({
      version: 1, query: '', expandedIds: Object.freeze(['space:0']), focusedId: 'space:0', selectedId: null,
    }),
    liveOutlinerState: createMapOutlinerTreeState([]),
    inspectorView: 'selection',
  });
  return state;
}

function cancelLayerRename(state: MapCanvasState): void {
  state.renamingLayerId = null;
  state.layerName.blur();
}

function cancelAnchorLabelEdit(state: MapCanvasState): void {
  state.editingAnchorId = null;
  state.anchorLabelError = null;
  state.anchorLabel.blur();
}

function beginAnchorLabelEdit(state: MapCanvasState, anchorId: string, label: string): void {
  cancelLayerRename(state);
  state.editingAnchorId = anchorId;
  state.anchorLabelError = null;
  state.anchorLabel.setValue(label);
  state.anchorLabel.setSelection(0, label.length);
  state.anchorLabel.focus();
}

function commitAnchorLabelEdit(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.editingAnchorId === null) return;
  const selection = state.model.selection();
  if (selection.kind !== 'entity' || selection.entityKind !== 'map-anchor'
    || selection.id !== state.editingAnchorId) {
    cancelAnchorLabelEdit(state);
    return;
  }
  const draft = state.anchorLabel.snapshot().value;
  const trimmed = draft.trim();
  const error = trimmed.length === 0
    ? 'Anchor label is required'
    : trimmed.length > MAP_GAMEPLAY_ANCHOR_LABEL_MAX_LENGTH
      ? `Anchor label must be ${MAP_GAMEPLAY_ANCHOR_LABEL_MAX_LENGTH} characters or fewer`
      : null;
  if (error !== null) {
    state.anchorLabelError = error;
    context.controller.notifications.push('error', 'Anchor label was not changed', error);
    context.invalidate();
    return;
  }
  try {
    if (!state.interaction.updateSelectedAnchorLabel(draft)) {
      throw new Error('Only selected POI and label anchors can be renamed');
    }
    cancelAnchorLabelEdit(state);
  } catch (errorValue: unknown) {
    state.anchorLabelError = errorValue instanceof Error ? errorValue.message : String(errorValue);
    reportCanvasError(context, 'Anchor label was not changed', errorValue);
  }
}

function cancelMapResize(state: MapCanvasState): void {
  state.resizeImpact = null;
}

function requestMapResize(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  edge: MapResizeEdge,
  grow: boolean,
): void {
  cancelLayerRename(state);
  try {
    const impact = state.model.planResize(edge, grow);
    if (grow) state.interaction.resize(impact);
    else state.resizeImpact = impact;
  } catch (error: unknown) {
    reportCanvasError(context, 'Map was not resized', error);
  }
  context.invalidate();
}

function confirmMapResize(state: MapCanvasState, context: StudioCanvasToolContext): void {
  const impact = state.resizeImpact;
  if (impact === null) return;
  state.resizeImpact = null;
  try {
    state.interaction.resize(impact);
  } catch (error: unknown) {
    reportCanvasError(context, 'Map was not resized', error);
  }
  context.invalidate();
}

function persistSession(state: MapCanvasState): void {
  const interaction = state.interaction.snapshot();
  state.session.save(mapRouteSessionState({
    camera: interaction.camera,
    workspace: state.model.workspace(),
    terrainTool: interaction.terrainTool,
    terrainPaletteMode: interaction.terrainPaletteMode,
    selectedSurfaceFamily: interaction.selectedSurfaceFamily,
    selectedCliffFamily: interaction.selectedCliffFamily,
    activeLayer: interaction.activeLayer,
    hiddenLayers: state.model.document().layers
      .filter(({ id }) => !state.model.isLayerEyeVisible(id)).map(({ id }) => id),
    userLockedLayers: state.model.userLockedLayers(),
    soloLayer: state.model.soloLayer(),
    selectedPrefabId: interaction.selectedPrefabId,
    selectedAnchorKind: interaction.selectedAnchorKind,
    selectedBiome: interaction.selectedBiome,
    activeElevation: interaction.activeElevation,
    heightOverlayVisible: interaction.heightOverlayVisible,
    collisionOverlayVisible: interaction.collisionOverlayVisible,
    autoPublish: state.autoPublishEnabled,
    outlinerView: state.leftView,
    authoredOutliner: state.worldOutlinerState,
    transitionKind: interaction.transitionKind,
    transitionWidth: interaction.transitionWidth,
    scatterDensity: interaction.scatterDensity,
    paletteQuery: state.search.snapshot().value,
    paletteOffset: state.paletteOffset,
  }));
}

function publishMapFromCanvas(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
): Promise<void> {
  const title = state.model.document().title;
  state.publishError = null;
  const pending = state.model.publish();
  context.invalidate();
  return pending.then(() => {
    context.controller.notifications.push('success', 'Map published', title);
  }).catch((error: unknown) => {
    state.publishError = error instanceof Error ? error.message : String(error);
    reportCanvasError(context, 'Map publish failed', error);
    throw error;
  }).finally(context.invalidate);
}

function syncMapAutoPublish(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
): void {
  const liveAdapter = context.controller.liveAdapter();
  const liveView = liveAdapter?.view();
  state.autoPublish.observe({
    enabled: false,
    dirty: state.model.dirty(),
    editKey: state.model.document(),
    conflictRevision: state.model.conflictRevision(),
    validation: state.model.validationState(),
    connected: mapRegionAvailable(liveView),
    synchronizing: liveView?.synchronizing === true,
    writable: mapId === 'live-island' && context.route.access === 'write',
    authorized: studioRoleCan(liveView?.role ?? null, 'publish_map'),
    publishAvailable: mapId === 'live-island' && liveAdapter?.publishMap !== undefined,
    authorityPublishing: state.model.publishing() || liveView?.publishingMap === true,
  }, () => publishMapFromCanvas(state, context));
}

function syncContentObjectCatalog(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.catalogPalette === null) return;
  const source = context.controller.liveAdapter()?.view().contentDefinitions;
  if (source === state.catalogContentSource) return;
  state.catalogContentSource = source;
  const entries = mapObjectCatalogEntriesWithContent(
    state.catalogPalette,
    state.catalogAssetRevision,
    mapObjectDefinitionsFromContentRows(source),
  );
  state.interaction.setCatalog(entries.map(({ prefab }) => prefab));
  state.catalogItems = new Map(entries.map(({ item, prefab }) => [prefab.id, item] as const));
  state.catalogDefinitionIds = new Map(entries.flatMap(({ prefab, contentDefinitionId }) => (
    contentDefinitionId === undefined ? [] : [[prefab.id, contentDefinitionId] as const]
  )));
  if (state.liveSpawnMode && (state.liveSpawnPrefabId === null
    || state.catalogDefinitionIds.get(state.liveSpawnPrefabId) !== state.liveSpawnDefinitionId)) {
    resetLiveSpawn(state);
  }
}

function resetLiveSpawn(state: MapCanvasState, leaveMode = true): void {
  state.liveSpawnRequest += 1;
  state.liveSpawnModel?.cancel();
  state.liveSpawnPreviewing = false;
  state.liveSpawnCommitting = false;
  state.liveSpawnTarget = null;
  if (leaveMode) {
    state.liveSpawnMode = false;
    state.liveSpawnDefinitionId = null;
    state.liveSpawnPrefabId = null;
  }
}

function resetRuntimeObjectAction(state: MapCanvasState): void {
  state.runtimeObjectRequest += 1;
  state.runtimeObjectModel?.cancel();
  state.runtimeObjectMarker = null;
  state.runtimeObjectMoveMode = false;
  state.runtimeObjectTarget = null;
  state.runtimeObjectPreviewing = false;
  state.runtimeObjectCommitting = false;
}

function resetNpcLocationAction(state: MapCanvasState): void {
  state.npcLocationRequest += 1;
  state.npcLocationModel?.cancel();
  state.npcLocationMarker = null;
  state.npcLocationMoveMode = false;
  state.npcLocationTarget = null;
  state.npcLocationPreviewing = false;
  state.npcLocationCommitting = false;
}

function resetSchemaInspectorAction(state: MapCanvasState): void {
  state.schemaActionRequest += 1;
  state.schemaActionModel?.cancel();
  state.schemaActionField = null;
  state.schemaActionTargetId = null;
  state.schemaActionError = null;
  state.schemaActionPreviewing = false;
  state.schemaActionCommitting = false;
  state.schemaActionEditor.blur();
}

function syncLiveSpawnModel(state: MapCanvasState, context: StudioCanvasToolContext): void {
  const api = context.controller.liveAdapter()?.adminObjects;
  const liveApi = api?.source === 'live' ? api : null;
  if (state.liveSpawnApi === liveApi) return;
  resetLiveSpawn(state);
  resetRuntimeObjectAction(state);
  resetNpcLocationAction(state);
  resetSchemaInspectorAction(state);
  state.schemaActionModel?.dispose();
  state.liveSpawnApi = liveApi;
  state.liveSpawnModel = liveApi === null ? null : new MapSpawnHereModel(liveApi);
  state.runtimeObjectModel = liveApi === null ? null : new MapRuntimeObjectActionModel(liveApi);
  state.npcLocationModel = liveApi === null ? null : new MapNpcLocationActionModel(liveApi);
  state.schemaActionModel = liveApi === null ? null : new MapSchemaInspectorActionModel(liveApi);
}

function currentSchemaInspectorAuthority(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
): MapSchemaInspectorAuthority {
  const view = context.controller.liveAdapter()?.view();
  return Object.freeze({
    mapId,
    routeAccess: context.route.access,
    connected: mapRegionAvailable(view),
    role: view?.role ?? null,
    hasLiveApi: state.schemaActionModel !== null,
    target: state.model.schemaInspectorTarget(),
  });
}

function beginSchemaInspectorAction(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  field: StudioPropertyRowModel,
): void {
  const availability = mapSchemaInspectorAvailability(
    field as MapSchemaInspectorField,
    currentSchemaInspectorAuthority(state, context, mapId),
  );
  if (!availability.editable) return;
  resetSchemaInspectorAction(state);
  state.schemaActionField = field;
  state.schemaActionTargetId = state.model.schemaInspectorTarget()?.entityId ?? null;
  const value = field.value === null ? '' : String(field.value);
  state.schemaActionEditor.setValue(value);
  state.schemaActionEditor.setSelection(0, value.length);
  state.schemaActionEditor.focus();
  context.invalidate();
}

function schemaActionReason(field: StudioPropertyRowModel, targetId: string): string {
  return `Change ${field.label} on live entity ${targetId} from the Map Inspector`;
}

function previewSchemaInspectorAction(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
): void {
  const field = state.schemaActionField;
  const model = state.schemaActionModel;
  const authority = currentSchemaInspectorAuthority(state, context, mapId);
  const target = authority.target;
  if (field === null || model === null || target === null || state.schemaActionPreviewing
    || state.schemaActionCommitting) return;
  const request = ++state.schemaActionRequest;
  state.schemaActionError = null;
  state.schemaActionPreviewing = true;
  void model.preview(
    field as MapSchemaInspectorField,
    authority,
    state.schemaActionEditor.snapshot().value,
    schemaActionReason(field, target.entityId),
  ).then(() => {
    if (request !== state.schemaActionRequest || state.disposed) return;
    state.schemaActionPreviewing = false;
    context.invalidate();
  }).catch((error: unknown) => {
    if (request !== state.schemaActionRequest || state.disposed) return;
    state.schemaActionPreviewing = false;
    state.schemaActionError = error instanceof Error ? error.message : String(error);
    context.invalidate();
  });
}

function confirmSchemaInspectorAction(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
): void {
  const field = state.schemaActionField;
  const model = state.schemaActionModel;
  if (field === null || model === null || model.pending() === null
    || state.schemaActionPreviewing || state.schemaActionCommitting) return;
  const request = ++state.schemaActionRequest;
  state.schemaActionError = null;
  state.schemaActionCommitting = true;
  void model.commit(true, currentSchemaInspectorAuthority(state, context, mapId)).then((result) => {
    if (request !== state.schemaActionRequest || state.disposed) return;
    context.controller.notifications.push('success', `${field.label} changed`,
      result.audit === null ? 'Authority committed the change.' : `Audit ${result.audit.id}`);
    resetSchemaInspectorAction(state);
    context.invalidate();
  }).catch((error: unknown) => {
    if (request !== state.schemaActionRequest || state.disposed) return;
    state.schemaActionCommitting = false;
    state.schemaActionError = error instanceof Error ? error.message : String(error);
    context.invalidate();
  });
}

function selectedLiveSpawnDefinition(state: MapCanvasState): MapFunctionalLiveDefinitionId | null {
  const prefabId = state.interaction.snapshot().selectedPrefabId;
  const definitionId = prefabId === null ? null : state.catalogDefinitionIds.get(prefabId);
  return isMapFunctionalLiveDefinitionId(definitionId) ? definitionId : null;
}

function currentLiveSpawnAvailability(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
) {
  const view = context.controller.liveAdapter()?.view();
  return mapLiveSpawnAvailability({
    mapId,
    routeAccess: context.route.access,
    connected: mapRegionAvailable(view),
    role: view?.role ?? null,
    hasLiveApi: state.liveSpawnApi !== null,
    contentVersion: view?.contentHead === null || view?.contentHead === undefined
      ? null : String(view.contentHead.revision),
    contentFingerprint: view?.contentHead?.contentHash ?? null,
    definitionId: state.liveSpawnMode
      ? state.liveSpawnDefinitionId : selectedLiveSpawnDefinition(state),
  });
}

function liveSpawnDisplayName(state: MapCanvasState): string | null {
  if (state.liveSpawnPrefabId === null) return null;
  return state.interaction.palette().find(({ id }) => id === state.liveSpawnPrefabId)?.title
    ?? state.liveSpawnDefinitionId?.replace(/^object:/u, '').replaceAll('_', ' ')
    ?? null;
}

function requestLiveSpawnPreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  point: { readonly x: number; readonly y: number },
): boolean {
  if (!state.liveSpawnMode || state.liveSpawnCommitting) return false;
  const availability = currentLiveSpawnAvailability(state, context, mapId);
  const definitionId = state.liveSpawnDefinitionId;
  const model = state.liveSpawnModel;
  const view = context.controller.liveAdapter()?.view();
  const target = state.interaction.tileAtPoint(point);
  const displayName = liveSpawnDisplayName(state);
  if (!availability.allowed || definitionId === null || model === null
    || view?.contentHead === null || view?.contentHead === undefined
    || target === null || displayName === null) {
    if (!availability.allowed) {
      context.controller.notifications.push('error', 'Live spawn unavailable', availability.reason);
      resetLiveSpawn(state);
      context.invalidate();
      return true;
    }
    return target === null;
  }

  const request = ++state.liveSpawnRequest;
  model.cancel();
  state.liveSpawnTarget = target;
  state.liveSpawnPreviewing = true;
  state.model.selectTile(target.tileX, target.tileY);
  const reason = `Spawn ${displayName} from Map Editor`;
  void model.preview({
    definitionId,
    displayName,
    spaceId: TOPSIDE_SPACE_ID,
    tileX: target.tileX,
    tileY: target.tileY,
    reason,
    authority: availability.authority,
    contentVersion: String(view.contentHead.revision),
    contentFingerprint: view.contentHead.contentHash,
  }).catch((error: unknown) => {
    if (request !== state.liveSpawnRequest || state.disposed) return;
    reportCanvasError(context, 'Live spawn preview failed', error);
  }).finally(() => {
    if (request !== state.liveSpawnRequest || state.disposed) return;
    state.liveSpawnPreviewing = false;
    context.invalidate();
  });
  context.invalidate();
  return true;
}

function confirmLiveSpawn(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.liveSpawnCommitting) return;
  if (!mapRegionAvailable(context.controller.liveAdapter()?.view())) { resetLiveSpawn(state); context.invalidate(); return; }
  const model = state.liveSpawnModel;
  if (model === null || model.pending() === null) return;
  const request = ++state.liveSpawnRequest;
  state.liveSpawnCommitting = true;
  void model.commit().then((result) => {
    if (request !== state.liveSpawnRequest || state.disposed) return;
    context.controller.notifications.push('success', 'Functional entity spawned',
      `${result.preview.operation.replaceAll('_', ' ')} · ${result.version}`);
    resetLiveSpawn(state);
    context.invalidate();
  }).catch((error: unknown) => {
    if (request !== state.liveSpawnRequest || state.disposed) return;
    state.liveSpawnCommitting = false;
    state.liveSpawnTarget = null;
    reportCanvasError(context, 'Live spawn failed', error);
  }).finally(() => {
    if (request === state.liveSpawnRequest && !state.disposed) context.invalidate();
  });
  context.invalidate();
}

function selectedRuntimeObjectMarker(state: MapCanvasState): MapEditorLiveMarker | null {
  const selection = state.model.selection();
  if (selection.kind !== 'entity') return null;
  return state.interaction.liveMarkers().find((marker) => marker.id === selection.id
    && marker.entityKind === selection.entityKind && marker.spaceId === selection.spaceId) ?? null;
}

function currentRuntimeObjectAvailability(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  marker: MapEditorLiveMarker | null = selectedRuntimeObjectMarker(state),
) {
  const view = context.controller.liveAdapter()?.view();
  return mapRuntimeObjectAvailability({
    mapId,
    routeAccess: context.route.access,
    connected: mapRegionAvailable(view),
    role: view?.role ?? null,
    hasLiveApi: state.runtimeObjectModel !== null,
    marker,
  });
}

function runtimeObjectReason(marker: MapEditorLiveMarker, operation: MapRuntimeObjectDraft['operation']): string {
  const verb = operation === 'move_entity' ? 'Move'
    : operation === 'repair_entity' ? 'Repair' : 'Safely despawn';
  return `${verb} ${marker.label} ${marker.id} from Map Editor`;
}

function requestRuntimeObjectPreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  draft: MapRuntimeObjectDraft,
  target: Readonly<{ readonly tileX: number; readonly tileY: number; readonly elevation: number }> | null = null,
): void {
  if (state.runtimeObjectCommitting) return;
  const marker = state.runtimeObjectMarker ?? selectedRuntimeObjectMarker(state);
  const availability = currentRuntimeObjectAvailability(state, context, mapId, marker);
  const model = state.runtimeObjectModel;
  if (!availability.allowed || marker === null || model === null) {
    context.controller.notifications.push('error', 'Runtime object action unavailable',
      availability.allowed ? 'No runtime object is selected' : availability.reason);
    resetRuntimeObjectAction(state);
    context.invalidate();
    return;
  }
  const request = ++state.runtimeObjectRequest;
  model.cancel();
  state.runtimeObjectMarker = marker;
  state.runtimeObjectMoveMode = false;
  state.runtimeObjectTarget = target;
  state.runtimeObjectPreviewing = true;
  void model.preview(marker, draft, runtimeObjectReason(marker, draft.operation)).catch((error: unknown) => {
    if (request !== state.runtimeObjectRequest || state.disposed) return;
    resetRuntimeObjectAction(state);
    reportCanvasError(context, 'Runtime object preview failed', error);
  }).finally(() => {
    if (request !== state.runtimeObjectRequest || state.disposed) return;
    state.runtimeObjectPreviewing = false;
    context.invalidate();
  });
  context.invalidate();
}

function startRuntimeObjectAction(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  operation: MapRuntimeObjectDraft['operation'],
): void {
  const marker = selectedRuntimeObjectMarker(state);
  const availability = currentRuntimeObjectAvailability(state, context, mapId, marker);
  if (!availability.allowed || marker === null) return;
  resetLiveSpawn(state);
  state.resizeMode = false;
  cancelMapResize(state);
  resetRuntimeObjectAction(state);
  state.runtimeObjectMarker = marker;
  if (operation === 'move_entity') {
    state.runtimeObjectMoveMode = true;
    context.invalidate();
    return;
  }
  requestRuntimeObjectPreview(state, context, mapId, { operation });
}

function requestRuntimeObjectMovePreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  point: { readonly x: number; readonly y: number },
): boolean {
  if (!state.runtimeObjectMoveMode || state.runtimeObjectCommitting) return false;
  const target = state.interaction.tileAtPoint(point);
  if (target === null) return true;
  requestRuntimeObjectPreview(state, context, mapId, {
    operation: 'move_entity', tileX: target.tileX, tileY: target.tileY,
  }, target);
  return true;
}

function confirmRuntimeObjectAction(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.runtimeObjectCommitting) return;
  if (!mapRegionAvailable(context.controller.liveAdapter()?.view())) { resetRuntimeObjectAction(state); context.invalidate(); return; }
  const model = state.runtimeObjectModel;
  const receipt = model?.pending();
  if (model === null || receipt === null) return;
  const request = ++state.runtimeObjectRequest;
  state.runtimeObjectCommitting = true;
  void model.commit(true).then((result) => {
    if (request !== state.runtimeObjectRequest || state.disposed) return;
    context.controller.notifications.push('success', 'Runtime object changed',
      `${result.preview.operation.replaceAll('_', ' ')} · audit ${result.audit?.id ?? 'missing'}`);
    resetRuntimeObjectAction(state);
    context.invalidate();
  }).catch((error: unknown) => {
    if (request !== state.runtimeObjectRequest || state.disposed) return;
    resetRuntimeObjectAction(state);
    reportCanvasError(context, 'Runtime object commit failed', error);
  }).finally(() => {
    if (request === state.runtimeObjectRequest && !state.disposed) context.invalidate();
  });
  context.invalidate();
}

function selectedNpcLocationMarker(state: MapCanvasState): MapNpcLocationMarker | null {
  const marker = selectedRuntimeObjectMarker(state);
  return marker?.entityKind === 'npc' ? marker : null;
}

function currentNpcLocationAvailability(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  marker: MapNpcLocationMarker | null = selectedNpcLocationMarker(state),
) {
  const view = context.controller.liveAdapter()?.view();
  return mapNpcLocationAvailability({
    mapId,
    routeAccess: context.route.access,
    connected: mapRegionAvailable(view),
    role: view?.role ?? null,
    hasLiveApi: state.npcLocationModel !== null,
    marker,
  });
}

function startNpcLocationAction(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
): void {
  const marker = selectedNpcLocationMarker(state);
  const availability = currentNpcLocationAvailability(state, context, mapId, marker);
  if (!availability.allowed || marker === null) return;
  resetLiveSpawn(state);
  resetRuntimeObjectAction(state);
  state.resizeMode = false;
  cancelMapResize(state);
  resetNpcLocationAction(state);
  state.npcLocationMarker = marker;
  state.npcLocationMoveMode = true;
  context.invalidate();
}

function requestNpcLocationPreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  mapId: string,
  point: { readonly x: number; readonly y: number },
): boolean {
  if (!state.npcLocationMoveMode || state.npcLocationCommitting) return false;
  const target = state.interaction.tileAtPoint(point);
  if (target === null) return true;
  const marker = state.npcLocationMarker ?? selectedNpcLocationMarker(state);
  const availability = currentNpcLocationAvailability(state, context, mapId, marker);
  const model = state.npcLocationModel;
  if (!availability.allowed || marker === null || model === null) {
    context.controller.notifications.push('error', 'NPC home action unavailable',
      availability.allowed ? 'No authored NPC is selected' : availability.reason);
    resetNpcLocationAction(state);
    context.invalidate();
    return true;
  }
  const request = ++state.npcLocationRequest;
  model.cancel();
  state.npcLocationTarget = target;
  state.npcLocationMoveMode = false;
  state.npcLocationPreviewing = true;
  void model.preview(marker, target.tileX, target.tileY,
    `Move ${marker.label} ${marker.id} home and location from Map Editor`)
    .catch((error: unknown) => {
      if (request !== state.npcLocationRequest || state.disposed) return;
      resetNpcLocationAction(state);
      reportCanvasError(context, 'NPC home preview failed', error);
    }).finally(() => {
      if (request !== state.npcLocationRequest || state.disposed) return;
      state.npcLocationPreviewing = false;
      context.invalidate();
    });
  context.invalidate();
  return true;
}

function confirmNpcLocationAction(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.npcLocationCommitting) return;
  if (!mapRegionAvailable(context.controller.liveAdapter()?.view())) { resetNpcLocationAction(state); context.invalidate(); return; }
  const model = state.npcLocationModel;
  const receipt = model?.pending();
  if (model === null || receipt == null) return;
  const request = ++state.npcLocationRequest;
  state.npcLocationCommitting = true;
  void model.commit(true).then((result) => {
    if (request !== state.npcLocationRequest || state.disposed) return;
    context.controller.notifications.push('success', 'NPC home and location changed',
      `${receipt.displayName} · audit ${result.audit?.id ?? 'missing'}`);
    resetNpcLocationAction(state);
    context.invalidate();
  }).catch((error: unknown) => {
    if (request !== state.npcLocationRequest || state.disposed) return;
    resetNpcLocationAction(state);
    reportCanvasError(context, 'NPC home commit failed', error);
  }).finally(() => {
    if (request === state.npcLocationRequest && !state.disposed) context.invalidate();
  });
  context.invalidate();
}

function beginCatalogLoad(state: MapCanvasState, context: StudioCanvasToolContext): void {
  if (state.catalogLoading || state.catalogReady) return;
  state.catalogLoading = true;
  void loadGeneratedAssetCatalog().then((catalog) => {
    state.catalogPalette = buildAssetPalette(catalog);
    state.catalogAssetRevision = catalog.revision;
    state.catalogReady = true;
    syncContentObjectCatalog(state, context);
  }).catch((error: unknown) => {
    reportCanvasError(context, 'Map asset library failed', error);
  }).finally(() => {
    state.catalogLoading = false;
    context.invalidate();
  });
}

const PREVIEW_RETRY_BASE_MS = 1_500;
const PREVIEW_RETRY_MAX_MS = 10_000;

export const MAP_OBJECT_FILTER_SAMPLES: Readonly<Record<Exclude<MapObjectFilter, 'all'>, string>> = Object.freeze({
  plants: 'tree_cf_oak_mature',
  fences: 'prop_cf_fence_horizontal',
  buildings: 'building_cf_farmhouse',
  prefabs: 'prop_cf_chest',
  other: 'prop_cf_barrel',
});

function previewRetryDelayMs(attempts: number): number {
  return Math.min(PREVIEW_RETRY_MAX_MS, PREVIEW_RETRY_BASE_MS * (2 ** Math.max(0, attempts - 1)));
}

function previewAssetState(state: MapCanvasState, assetName: string | undefined): 'loading' | 'failed' {
  if (assetName === undefined) return 'loading';
  return state.previewFailureAt.has(assetName) && !state.previewLoading.has(assetName) ? 'failed' : 'loading';
}

function retryPreviewAsset(state: MapCanvasState, context: StudioCanvasToolContext, assetName: string | undefined): void {
  if (assetName === undefined || !state.previewFailureAt.has(assetName)) return;
  const timer = state.previewRetryTimers.get(assetName);
  if (timer !== undefined) { clearTimeout(timer); state.previewRetryTimers.delete(assetName); }
  state.previewFailureAt.delete(assetName);
  previewAsset(state, context, assetName);
}

function previewAsset(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  assetName: string,
): LoadedAsset | null {
  const loaded = state.previewAssets.get(assetName);
  if (loaded !== undefined) return loaded;
  if (state.previewLoading.has(assetName)) return null;
  const failedAt = state.previewFailureAt.get(assetName);
  if (failedAt !== undefined) {
    const attempts = state.previewAttempts.get(assetName) ?? 1;
    if (Date.now() - failedAt < previewRetryDelayMs(attempts)) return null;
    state.previewFailureAt.delete(assetName);
  }
  const existingTimer = state.previewRetryTimers.get(assetName);
  if (existingTimer !== undefined) { clearTimeout(existingTimer); state.previewRetryTimers.delete(assetName); }
  state.previewLoading.add(assetName);
  void loadGeneratedAsset(assetName, 'summer').then((asset) => {
    if (state.disposed) return;
    state.previewAssets.set(assetName, asset);
    state.previewFailureAt.delete(assetName);
    state.previewAttempts.delete(assetName);
  }).catch(() => {
    if (state.disposed) return;
    const attempts = (state.previewAttempts.get(assetName) ?? 0) + 1;
    state.previewAttempts.set(assetName, attempts);
    state.previewFailureAt.set(assetName, Date.now());
    const timer = setTimeout(() => {
      state.previewRetryTimers.delete(assetName);
      if (state.disposed || state.previewAssets.has(assetName)) return;
      context.invalidate();
    }, previewRetryDelayMs(attempts));
    state.previewRetryTimers.set(assetName, timer);
  }).finally(() => {
    state.previewLoading.delete(assetName);
    if (!state.disposed) context.invalidate();
  });
  return null;
}

function prefabPreviewAssetName(
  prefab: ReturnType<MapEditorController['palette']>[number],
  object?: MapObjectInstance,
): string | undefined {
  const base = prefab.placements[0];
  return base === undefined ? undefined : resolveObjectAppearance(base, prefab.presentation, object?.state).placement.assetName;
}

function firstPreviewFrame(asset: LoadedAsset): AtlasFrame | null {
  return Object.values(asset.metadata.states ?? {})[0]
    ?? Object.values(asset.metadata.variants ?? {})[0]?.[0]
    ?? Object.values(asset.metadata.animations)[0]?.[0]
    ?? null;
}

function prefabPreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  prefab: ReturnType<MapEditorController['palette']>[number],
  object?: MapObjectInstance,
): { readonly image: CanvasImageSource; readonly frame: AtlasFrame } | undefined {
  const base = prefab.placements[0];
  if (base === undefined) return undefined;
  const placement = resolveObjectAppearance(base,prefab.presentation,object?.state).placement;
  const asset = previewAsset(state, context, placement.assetName);
  if (asset === null) return undefined;
  const catalogFrame = prefab.presentation || placement.visual.kind === 'animation' ? undefined : state.catalogItems.get(prefab.id)?.frame;
  const frame = catalogFrame ?? (placement.visual.kind === 'state'
    ? asset.metadata.states?.[placement.visual.name]
    : placement.visual.kind === 'variant'
      ? asset.metadata.variants?.[placement.visual.name]?.[placement.visual.frameIndex]
      : paletteAnimationFrame(asset.metadata, placement.visual.name, performance.now()))
    ?? firstPreviewFrame(asset);
  return frame === null || frame === undefined ? undefined : { image: asset.image, frame };
}

function terrainChoicePreview(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  preview: TerrainPalettePreview,
): { readonly image: CanvasImageSource; readonly frame: AtlasFrame } | undefined {
  const asset = previewAsset(state, context, preview.assetId);
  if (asset === null) return undefined;
  const frame = selectAtlasFrame(asset.metadata, preview.group ?? 'base', preview.frameIndex)
    ?? Object.values(asset.metadata.states ?? {})[preview.frameIndex]
    ?? firstPreviewFrame(asset);
  return frame === null || frame === undefined ? undefined : { image: asset.image, frame };
}

function pointInside(point: { readonly x: number; readonly y: number }, bounds: UiRect): boolean {
  return point.x >= bounds.x && point.y >= bounds.y
    && point.x <= bounds.x + bounds.width && point.y <= bounds.y + bounds.height;
}

export function selectedGeneratedMapDescriptor(
  document: MapDocumentV3,
  selection: StudioSelection,
  liveMarkers: ReturnType<MapEditorController['liveMarkers']>,
  terrain?: TerrainArray,
): MapGeneratedSelectionDescriptor | null {
  if (selection.kind !== 'entity' && selection.kind !== 'player') return null;
  if (selection.kind === 'entity' && (document.objects.some(({ id }) => id === selection.id)
    || document.landmarks.some(({ id }) => id === selection.id))) return null;
  const marker = liveMarkers.find((candidate) => selection.kind === 'player'
    ? candidate.entityKind === 'player' && candidate.id === selection.identity
      && (selection.spaceId === null || candidate.spaceId === selection.spaceId)
    : candidate.entityKind === selection.entityKind && candidate.id === selection.id
      && candidate.spaceId === selection.spaceId);
  if (marker === undefined) return null;
  const terrainIndex = marker.tileY * (terrain?.width ?? 0) + marker.tileX;
  const resolvedElevation = marker.elevation
    ?? (terrain !== undefined && marker.tileX >= 0 && marker.tileY >= 0
      && marker.tileX < terrain.width && marker.tileY < terrain.height
      ? terrain.elevations[terrainIndex]
      : undefined)
    ?? document.cells[`${marker.tileX},${marker.tileY}`]?.elevation
    ?? document.baseElevation;
  const details = [
    ...(marker.ownership === undefined ? [] : [{ label: 'Owner',
      value: marker.ownership === 'world' ? 'WORLD' : 'PLAYER' }]),
    ...(marker.mapMaterialized === true ? [{ label: 'Placement', value: 'FOLLOWS AUTHORED MAP OBJECT' }] : []),
    ...(marker.open === undefined ? [] : [{ label: 'Open', value: marker.open ? 'YES' : 'NO' }]),
    ...(marker.lit === undefined ? [] : [{ label: 'Lit', value: marker.lit ? 'YES' : 'NO' }]),
    ...(marker.facing === undefined ? [] : [{ label: 'Facing', value: marker.facing.toUpperCase() }]),
    ...(marker.moving === undefined ? [] : [{ label: 'Moving', value: marker.moving ? 'YES' : 'NO' }]),
    ...(marker.activity === undefined ? [] : [{ label: 'Activity', value: marker.activity.toUpperCase() }]),
    ...(marker.health === undefined ? [] : [{ label: 'Health', value: marker.maxHealth === undefined
      ? String(marker.health) : `${marker.health} / ${marker.maxHealth}` }]),
    ...(marker.homeTileX === undefined || marker.homeTileY === undefined
      ? [] : [{ label: 'Home', value: `${marker.homeTileX}, ${marker.homeTileY}` }]),
    ...(marker.playerControlled === true ? [{ label: 'Custody', value: 'PLAYER RIDER' }] : []),
    ...(marker.systemControlled === true ? [{ label: 'Authority', value: 'GENERATED WILDLIFE' }] : []),
  ];
  return {
    entityKind: marker.entityKind,
    id: marker.id,
    spaceId: marker.spaceId,
    name: marker.label,
    tileX: marker.tileX,
    tileY: marker.tileY,
    elevation: resolvedElevation,
    layer: marker.layer,
    source: `live-world:${marker.entityKind}`,
    provenance: 'live',
    runtimeKind: marker.kind,
    movable: marker.entityKind==='resource'&&marker.layer==='canopy'&&!marker.fixedResourceSite,
    details,
    suppressionId: marker.entityKind === 'resource' ? `resource-${marker.id}` : null,
  };
}

function generatedDescriptorKey(descriptor: MapGeneratedSelectionDescriptor | null): string {
  return descriptor === null ? '' : [
    descriptor.entityKind, descriptor.id, descriptor.spaceId, descriptor.name,
    descriptor.tileX, descriptor.tileY, descriptor.elevation, descriptor.layer,
    descriptor.source, descriptor.provenance ?? '', descriptor.runtimeKind ?? '',
    descriptor.details?.map(({ label, value }) => `${label}:${value}`).join(',') ?? '',
    descriptor.suppressionId ?? '', descriptor.movable === true,
  ].join('|');
}

function selectionInspection(state: MapCanvasState): MapSelectionInspection | null {
  const document = state.model.document();
  const selection = state.model.selection();
  // Live subscriptions can invalidate the canvas many times per second. No
  // selection means there is no upper drawer to build, so do not even touch
  // the potentially large live-marker collection.
  if (selection.kind !== 'tile' && selection.kind !== 'entity' && selection.kind !== 'player') return null;
  const interaction = state.interaction.snapshot();
  const hiddenLayers = document.layers.filter(({ id }) => !state.model.isLayerRendered(id)).map(({ id }) => id);
  const hiddenKey = hiddenLayers.join('|');
  const authoredEntity = selection.kind === 'entity' && (
    selection.entityKind === 'map-object' && (
      document.objects.some(({ id }) => id === selection.id)
      || document.landmarks.some(({ id }) => id === selection.id)
    ) || selection.entityKind === 'map-anchor'
      && document.anchors.some(({ id }) => id === selection.id)
  );
  const liveSelection = selection.kind === 'player' || (selection.kind === 'entity' && !authoredEntity);
  const liveTerrain = liveSelection
    ? state.renderer.inspectionTerrain(state.model.terrainIdentity())
    : null;
  if (liveSelection && liveTerrain === null) return null;
  const generatedEntity = liveSelection
    ? selectedGeneratedMapDescriptor(document, selection, state.interaction.liveMarkers(), liveTerrain ?? undefined)
    : null;
  const generatedEntityKey = generatedDescriptorKey(generatedEntity);
  const cached = state.inspectionCache;
  if (cached?.document === document && cached.selection === selection
    && cached.activeLayer === interaction.activeLayer && cached.hiddenKey === hiddenKey
    && cached.generatedEntityKey === generatedEntityKey) return cached.inspection;

  const generatedEntities = generatedEntity === null ? [] : [generatedEntity];
  const resolvable = selection.kind === 'tile' || (selection.kind === 'entity' && (
    authoredEntity || generatedEntities.some(({ id, entityKind, spaceId }) => id === selection.id
      && entityKind === selection.entityKind && spaceId === selection.spaceId)
  )) || (selection.kind === 'player' && generatedEntities.some(({ id, entityKind, spaceId }) => (
    entityKind === 'player' && id === selection.identity
      && (selection.spaceId === null || spaceId === selection.spaceId)
  )));
  let inspection: MapSelectionInspection | null = null;
  if (resolvable) {
    const renderedTerrain = liveTerrain
      ?? state.renderer.inspectionTerrain(state.model.terrainIdentity());
    // Selection is an input hot path. The renderer produces this exact terrain
    // asynchronously for canonical, authored, and noncanonical maps alike;
    // wait for it rather than compiling 832x832 cells in the pointer frame.
    if (renderedTerrain === null) return null;
    inspection = inspectMapSelection({
      document,
      selection,
      activeLayer: interaction.activeLayer,
      hiddenLayers,
      generatedEntities,
      terrain: renderedTerrain,
    });
  }
  state.inspectionCache = { document, selection, activeLayer: interaction.activeLayer,
    hiddenKey, generatedEntityKey, inspection };
  return inspection;
}

function exportMapDraft(state: MapCanvasState, context: StudioCanvasToolContext): void {
  const prepared = createMapDocumentExport(state.model.document());
  if (!prepared.ok) {
    context.controller.notifications.push('error', 'Map export failed', prepared.error.message);
    context.invalidate();
    return;
  }
  const download = requestStudioFileDownload(prepared.payload);
  if (!download.ok) {
    context.controller.notifications.push('error', 'Map export unavailable', download.message);
    context.invalidate();
    return;
  }
  context.controller.notifications.push(
    'success',
    'Map download requested',
    `${prepared.payload.filename} · ${prepared.payload.byteLength.toLocaleString()} bytes`,
  );
  context.invalidate();
}

interface MapKitPaletteChoice { readonly prefabId?:string; readonly id:string; readonly label:string; readonly apply:()=>void; readonly preview?:()=>{readonly image:CanvasImageSource;readonly frame:AtlasFrame}|undefined; readonly previewAssetName?:string; readonly symbol?:UiIconName;readonly active?:boolean;readonly disabled?:boolean;readonly tone?:UiTone;readonly glyph?:string }
function mapKitPaletteChoices(state:MapCanvasState,context:StudioCanvasToolContext,query:string):{choices:MapKitPaletteChoice[];empty:string} {
  const interaction = state.interaction;
  if(interaction.editingTool()==='terrain'&&!interaction.automaticGeneration())return {choices:interaction.exactTileChoices(query).map(prefab=>({
    id:`map-exact-tile-${prefab.id}`,label:prefab.title,apply:()=>{interaction.selectExactTile(prefab.id);context.invalidate();},
    preview:()=>prefabPreview(state,context,prefab),previewAssetName:prefabPreviewAssetName(prefab),active:interaction.snapshot().selectedPrefabId===prefab.id,
  })),empty:'No matching tile pieces'};
  if (interaction.editingTool() !== 'objects') return {
    choices: mapMaterialChoices(state.terrainPalette,query).filter(choice=>!interaction.automaticGeneration()||!['biome-plains','biome-meadow','biome-forest','biome-valley','biome-highland','biome-ridge','biome-water','biome-freshwater','biome-beach','biome-dirt_terrace','biome-oasis_water','biome-savanna'].includes(choice.id)).map(choice=>({
      id:`map-material-${choice.id}`, label:choice.label,
      apply:()=>{interaction.selectMaterial(choice.id,choice.label,choice.patch,choice.biome);context.invalidate();},
      preview:()=>terrainChoicePreview(state,context,choice.preview),previewAssetName:choice.preview.assetId,
      active:interaction.materialId()===choice.id, symbol:'landPlot', disabled:!interaction.terrainAuthoringAvailable(),
    })), empty:'No matching terrain',
  };
  return {choices:interaction.allObjectChoices(query)
    .filter(prefab=>state.objectFilter==='all'||mapObjectCategory(prefab)===state.objectFilter)
    .map(prefab=>({id:`map-prefab-${prefab.id}`,prefabId:prefab.id,label:prefab.title,
      apply:()=>{interaction.selectObjectChoice(prefab.id);context.invalidate();},
      preview:()=>prefabPreview(state,context,prefab),previewAssetName:prefabPreviewAssetName(prefab),symbol:'box',
      active:interaction.snapshot().selectedPrefabId===prefab.id,
    })),empty:state.catalogLoading?'Loading objects':'No matching objects'};
}

/** Palette objects can be dragged straight onto the map. Points arrive in
 * logical kit units; the map interaction works in physical canvas pixels. */
function paletteObjectDrag(prefabId: string, state: MapCanvasState, context: StudioCanvasToolContext): UiButtonDrag {
  const physical = (point: UiPoint) => ({ x: point.x * 2, y: point.y * 2 });
  return {
    onMove(point, active) { state.paletteDrag = { prefabId, point: physical(point), active }; context.invalidate(); },
    onDrop(logical) {
      const point = physical(logical), r = context.workspaceBounds;
      const occluded = (context.occludedBounds ?? [context.controlsBounds, ...(context.inspectorBounds ? [context.inspectorBounds] : [])])
        .some(bounds => point.x >= bounds.x && point.y >= bounds.y && point.x < bounds.x + bounds.width && point.y < bounds.y + bounds.height);
      if (!occluded && point.x >= r.x && point.y >= r.y && point.x < r.x + r.width && point.y < r.y + r.height) {
        state.interaction.selectObjectChoice(prefabId);
        state.interaction.pointerDown(point, 0); state.interaction.pointerUp();
      }
    },
    onEnd() { state.paletteDrag = undefined; context.invalidate(); },
  };
}

function mapKitPalette(state:MapCanvasState,context:StudioCanvasToolContext):UiElement {
  const children:UiElement[]=[];
  children.push(kit.input({id:'map-object-search',label:'Search palette',placeholder:'Search palette',editor:state.search,
    onChange:()=>{state.paletteOffset=0;context.invalidate();}}));
  if(state.interaction.editingTool()==='objects') {
    const applyFilter = (filter: MapObjectFilter) => {
      state.objectFilter = filter;
      state.paletteOffset = 0;
      context.invalidate();
    };
    if (compactMapControls(context) && context.controlsBounds.width < 332) {
      children.push(kit.select({
        id: 'map-object-filter', label: 'Object category', value: state.objectFilter,
        options: MAP_OBJECT_FILTERS.map(value => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })),
        layout: { width: 'grow', minWidth: uiFixed(0), shrink: 0 },
        onChange: value => {
          const filter = MAP_OBJECT_FILTERS.find(option => option === value);
          if (filter) applyFilter(filter);
        },
      }));
    } else {
      children.push(kit.frame({id:'map-filter-frame',style:'thin',layout:{width:'grow',shrink:0,padding:4},children:[
        kit.flex({direction:'row',gap:2,height:uiFixed(24)},MAP_OBJECT_FILTERS.map(filter=>{
          const sample = filter === 'all' ? undefined : MAP_OBJECT_FILTER_SAMPLES[filter];
          const child = sample === undefined
            ? kit.icon({ cf: 'backpack' }, { layout: { width: 'grow', height: 'grow' } })
            : kit.deferredImage(() => {
              const asset = previewAsset(state, context, sample);
              const frame = asset && (selectAtlasFrame(asset.metadata, 'base', 0) ?? selectAtlasFrame(asset.metadata, 'idle', 0) ?? firstPreviewFrame(asset));
              return asset && frame ? { image: asset.image, frame } : undefined;
            }, { label: filter, fallback: 'spinner', state: () => previewAssetState(state, sample) });
          return kit.tooltip(filter[0]!.toUpperCase()+filter.slice(1),kit.button({id:`map-filter-${filter}`,label:'',ariaLabel:`Filter ${filter}`,
            tone:state.objectFilter===filter?'success':'primary',layout:{width:uiFixed(24),height:uiFixed(24),padding:2},
            children:[child],
            onPress:()=>{ retryPreviewAsset(state, context, sample); applyFilter(filter); }}),{width:uiFixed(24),height:uiFixed(24)});
        }))]}));
    }
  }
  const result=mapKitPaletteChoices(state,context,state.search.snapshot().value);
  if(result.choices.length===0)children.push(kit.text(result.empty,{id:'map-palette-empty'}));
  let columns=mapPaletteColumns(context.controlsBounds.width/2);
  const rows=()=>Array.from({length:Math.ceil(result.choices.length/columns)},(_,index)=>result.choices.slice(index*columns,(index+1)*columns));
  const list=kit.list<readonly MapKitPaletteChoice[]>({id:'map-palette-list',label:'Placement palette',items:rows(),key:row=>row[0]!.id,
    selectionChrome:false,rowHeight:uiFixed(46),rowPadding:0,layout:{width:'grow',height:'grow',minHeight:uiFixed(46)},initialScrollY:state.paletteOffset,
    onScroll:element=>{state.paletteOffset=element.scroll.y;},
    onArrange:element=>{const next=mapPaletteColumns(element.contentRect.width);if(next!==columns){columns=next;element.setProps({items:rows()},false);}},
    render:row=>kit.grid({columns,columnWidth:uiFixed(46),rowHeight:uiFixed(46),gap:0,width:'grow',height:uiFixed(46)},row.map(choice=>{
      const control=kit.button({id:choice.id,label:'',ariaLabel:choice.label,disabled:choice.disabled,size:'md',
        layout:{width:uiFixed(40),height:uiFixed(40),padding:4},onPress:()=>{state.panMode=false;retryPreviewAsset(state,context,choice.previewAssetName);choice.apply();},
        ...(choice.prefabId?{drag:paletteObjectDrag(choice.prefabId,state,context)}:{}),
        children:[kit.deferredImage(()=>choice.preview?.(),{label:choice.label,fallback:'spinner',state:()=>previewAssetState(state,choice.previewAssetName)})]});
      return kit.tooltip(choice.label,kit.stack({width:uiFixed(46),height:uiFixed(46),padding:2},[
        control,...(choice.active?[kit.selectionReticle({inset:2,outset:1})]:[])]),{width:uiFixed(46),height:uiFixed(46)});
    })),
  });
  children.push(list);
  state.paletteBounds={x:0,y:0,width:0,height:0};state.paletteRowCount=result.choices.length;state.paletteVisibleRows=4;
  return kit.flex({width:'grow',height:'grow',gap:4},children);
}

function appendLeftDrawer(state: MapCanvasState, context: StudioCanvasToolContext,
  parts: MapCanvasParts, mapId: string): void {
  const document = state.model.document();

  const resizeAvailability = state.model.resizeAvailability();
  if (state.resizeImpact !== null && (state.resizeImpact.sourceHash !== mapDocumentV3Hash(document)
    || !resizeAvailability.allowed)) cancelMapResize(state);
  if (!resizeAvailability.allowed) state.resizeMode = false;

  let interactionSnapshot = state.interaction.snapshot();
  if (interactionSnapshot.selectedAnchorKind !== null
    && !state.interaction.anchorPlacementAvailable()) {
    state.interaction.selectAnchorKind(null);
    interactionSnapshot = state.interaction.snapshot();
  }

  const liveSpawnAvailability = currentLiveSpawnAvailability(state, context, mapId);
  if (state.liveSpawnMode && !liveSpawnAvailability.allowed && !state.liveSpawnCommitting) {
    resetLiveSpawn(state);
  }
  const toolSize = context.controlsBounds.width < 460 ? 28 : 36;
  const command=(id:string,label:string,icon:MapPixelTool,onPress:()=>void,active=false)=>kit.tooltip(label,
    kit.stack({width:uiFixed(toolSize),height:uiFixed(toolSize),padding:2},[kit.button({id:`map-${id}`,label:'',ariaLabel:label,onPress,
      layout:{width:uiFixed(toolSize - 4),height:uiFixed(toolSize - 4),padding:4},children:[mapPixelToolIcon(icon)]}),
      ...(active?[kit.selectionReticle({inset:2,outset:1})]:[])]),{width:uiFixed(toolSize),height:uiFixed(toolSize)});
  const tool=state.interaction.editingTool();
  const choose=(value:NonNullable<ReturnType<MapEditorController['editingTool']>>)=>{
    state.panMode=false;resetLiveSpawn(state);state.interaction.selectEditingTool(value);state.paletteOffset=0;context.invalidate();
  };
  const selectedName=tool==='objects'
    ? state.interaction.allObjectChoices().find(prefab=>prefab.id===interactionSnapshot.selectedPrefabId)?.title??state.model.document().prefabs.find(prefab=>prefab.id===interactionSnapshot.selectedPrefabId)?.title??'Select an object'
    : (!state.interaction.automaticGeneration()?state.interaction.exactTileChoices():[]).find(p=>p.id===interactionSnapshot.selectedPrefabId)?.title??state.interaction.materialLabel();
  parts.kit.controls=studioLibraryDrawer([
    kit.flex({direction:'row',wrap:true,width:'grow',gap:2,shrink:0},[
      command('tool-objects','Select objects','select',()=>choose('objects'),tool==='objects'&&!interactionSnapshot.eyedropperActive),
      command('tool-terrain','Paint terrain','terrain',()=>choose('terrain'),tool==='terrain'&&!interactionSnapshot.eyedropperActive),
      command('tool-raise','Raise terrain','raise',()=>choose('raise'),tool==='raise'&&!interactionSnapshot.eyedropperActive),
      command('tool-lower','Lower terrain','lower',()=>choose('lower'),tool==='lower'&&!interactionSnapshot.eyedropperActive),
      command('tool-fill','Flood fill terrain','fill',()=>choose('fill'),tool==='fill'&&!interactionSnapshot.eyedropperActive),
      command('eyedropper','Sample selected object or terrain (I)','eyedropper',()=>{state.panMode=false;state.interaction.toggleEyedropper();context.invalidate();},interactionSnapshot.eyedropperActive),
    ]),
  ],mapKitPalette(state,context),[
    kit.text(selectedName,{id:'map-selected-material',maxLines:1,layout:{width:'grow',minWidth:uiFixed(0)}}),
    kit.tooltip('Automatically generate surrounding terrain and connect neighboring objects',
      kit.select({id:'map-auto-generation',label:'Placement mode',value:state.interaction.automaticGeneration()?'smart':'exact',options:[{value:'smart',label:toolSize === 28 ? 'Smart' : 'Smart placement'},{value:'exact',label:toolSize === 28 ? 'Exact' : 'Exact placement'}],layout:{width:'grow',minWidth:uiFixed(0),shrink:0},
        onChange:value=>{state.interaction.setAutomaticGeneration(value==='smart');state.paletteOffset=0;context.invalidate();}}),{width:'grow',minWidth:uiFixed(0),shrink:0}),
    mapPublishButton(state,context),
  ]);
}

/** Overlay content uses the same retained hit tree as the surrounding workbench.
 * The panel consumes background input; the rest of the map stays interactive
 * while a move/spawn operation is waiting for a destination. */
interface MapCanvasParts {
  readonly kit: { controls?: UiElement; inspector?: UiElement; annotations?: UiElement; overlays?: UiElement };
}
function reportCanvasError(context: StudioCanvasToolContext, title: string, error: unknown): void {
  context.controller.notifications.push('error', title, error instanceof Error ? error.message : String(error));
  context.invalidate();
}

function appendMapOverlayPanel(
  parts: MapCanvasParts, context: StudioCanvasToolContext,
  id: string, children: readonly UiElement[],
): void {
  const compact = compactMapControls(context);
  const top = compact ? (id === 'more' ? 32 : 4) : 40;
  parts.kit.overlays?.append(kit.frame({ id: `map-${id}-panel`, style: 'thin', blockInput: true,
    layout: { position: 'absolute', inset: { left: compact ? 0 : 8, right: compact ? 0 : 8, top: uiFixed(top) },
      height: uiFixed(Math.max(0, Math.min(280, context.workspaceBounds.height / 2 - top - 4))),
      overflow: 'scroll-y', gap: 8 }, children,
  }));
}

function mapOverlayAction(
  id: string, label: string, onPress: () => void,
  options: { readonly disabled?: boolean; readonly tone?: UiTone } = {},
): UiElement {
  const caption = id.endsWith('-cancel') ? 'Cancel'
    : id.endsWith('-confirm') ? 'Confirm'
    : id === 'schema-action-proceed' ? label.startsWith('Preview') ? 'Preview change' : 'Confirm change'
    : id === 'publish-conflict-reload' ? 'Reload live map'
    : id === 'publish-conflict-keep-local' ? 'Keep local draft'
    : id === 'publish-conflict-export' ? 'Export local draft' : label;
  return kit.tooltip(label, kit.button({ id: `map-${id}`, label: caption, onPress, ...options,
    layout: { width: 'grow', shrink: 0 } }), { width: 'grow', shrink: 0 });
}

function appendAnchorAnnotation(state: MapCanvasState, context: StudioCanvasToolContext, parts: MapCanvasParts): void {
  const selection = state.model.selection();
  if (selection.kind !== 'entity' || selection.entityKind !== 'map-anchor' || selection.spaceId !== 0
    || !state.model.isLayerVisible('anchors')) return;
  const anchor = state.model.document().anchors.find(anchor => anchor.id === selection.id);
  const terrain = state.renderer.inspectionTerrain(state.model.terrainIdentity());
  if (!anchor || !terrain) return;
  const { viewport, camera } = state.interaction.snapshot();
  const point = mapGameplayAnchorMarkerScreenPosition(anchor, terrain, viewport, camera);
  if (point.x < viewport.x || point.y < viewport.y || point.x >= viewport.x + viewport.width || point.y >= viewport.y + viewport.height) return;
  const width = Math.min(200, context.workspaceBounds.width / 2);
  parts.kit.annotations = kit.stack({ width: 'grow', height: 'grow' }, [kit.speechBubble({
    id: 'map-anchor-annotation', text: `${anchor.kind.toUpperCase()} · ${anchor.id} · RUNTIME UNBOUND`,
    tone: 'info', tail: 'down', maxWidth: uiFixed(width),
    layout: { position: 'absolute', inset: {
      left: uiFixed(Math.max(0, Math.min(context.workspaceBounds.width / 2 - width, (point.x - viewport.x) / 2 - width / 2))),
      top: uiFixed(Math.max(0, (point.y - viewport.y) / 2 - 48)),
    }, width: uiFixed(width) },
  })]);
}

function armLiveSpawn(state: MapCanvasState, context: StudioCanvasToolContext, mapId: string): void {
  if (state.liveSpawnMode) { resetLiveSpawn(state); context.invalidate(); return; }
  const definitionId = selectedLiveSpawnDefinition(state);
  if (!currentLiveSpawnAvailability(state, context, mapId).allowed || definitionId === null) return;
  state.moreControls = false; state.panMode = false; state.resizeMode = false; cancelMapResize(state); state.liveSpawnMode = true;
  state.liveSpawnDefinitionId = definitionId;
  state.liveSpawnPrefabId = state.interaction.snapshot().selectedPrefabId;
  context.invalidate();
}

function mapPublishButton(state:MapCanvasState,context:StudioCanvasToolContext):UiElement {
  const view=context.controller.liveAdapter()?.view();
  const publish=mapEditorPublishPresentation({dirty:state.model.dirty(),publishing:state.model.publishing()||view?.publishingMap===true,progress:view?.mapPublishProgress??null,
    conflictRevision:state.model.conflictRevision(),validation:state.model.validationState(),baseRevision:state.model.baseRevision(),
    connected:mapRegionAvailable(view),synchronizing:view?.synchronizing===true,authorized:context.route.access==='write'&&studioRoleCan(view?.role??null,'publish_map'),
    publishAvailable:context.controller.liveAdapter()?.publishMap!==undefined});
  return kit.tooltip(publish.tooltip,kit.button({id:'map-publish',ariaLabel:publish.tooltip,label:state.model.publishing()?mapPublishProgressText(view?.mapPublishProgress).label:state.publishError!==null?'Retry publish':state.model.dirty()?'Publish changes':'Published',
    disabled:publish.disabled,onPress:()=>state.autoPublish.requestManual(),layout:{width:'grow',minWidth:uiFixed(0),shrink:0},leading:kit.icon({cf:'save'})}),
    {width:'grow',minWidth:uiFixed(0),shrink:0});
}

function compactMapControls(context: StudioCanvasToolContext): boolean {
  return context.workspaceBounds.width < 800 || context.workspaceBounds.height < 520
    || (typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches);
}

function appendWorldOverlayControls(
  state: MapCanvasState, context: StudioCanvasToolContext, parts: MapCanvasParts,
): void {
  const snapshot = state.interaction.snapshot();
  if(snapshot.terrainAuthoringFeedback)parts.kit.overlays?.append(kit.text(snapshot.terrainAuthoringFeedback,{id:'map-tool-feedback',maxLines:3,layout:{position:'absolute',inset:{left:8,bottom:8},width:uiFixed(260)}}));
  const compact = compactMapControls(context);
  if (compact) {
    const view = snapshot.viewport;
    const zoom = (delta: number) => {
      state.interaction.wheel({ x: view.x + view.width / 2, y: view.y + view.height / 2 }, delta);
      context.invalidate();
    };
    const layout = { width: uiFixed(22), padding: 2, shrink: 0 } as const;
    // Keep a direct way back to selection when the phone library covers the map.
    // At 320px the rail and window margins leave 112 logical pixels for five targets.
    const selecting = !state.panMode && state.interaction.selectionCursorActive();
    const busy = state.resizeMode || state.liveSpawnMode || state.npcLocationMarker !== null
      || state.runtimeObjectMarker !== null || state.schemaActionField !== null;
    parts.kit.overlays?.append(kit.flex({ direction: 'row', gap: view.width < 260 ? 0 : 2, position: 'absolute',
      inset: { left: 0, top: 4 } }, [
      kit.button({ id: 'map-select', label: '', ariaLabel: 'Select objects', children: [mapPixelToolIcon('select')],
        tone: selecting && !busy ? 'success' : 'primary', disabled: busy,
        layout,
        onPress: () => {
          state.panMode = false;
          state.moreControls = false;
          if (!state.interaction.selectionCursorActive()) {
            state.interaction.selectEditingTool('objects');
            state.paletteOffset = 0;
          }
          context.invalidate();
        },
      }),
      kit.iconButton({ fantasy: 'cursor_white_hand_shadow' }, { id: 'map-pan', label: 'Pan map', layout,
        tone: state.panMode ? 'success' : 'primary', onPress: () => {
          state.panMode = !state.panMode;
          state.moreControls = false;
          context.invalidate();
        } }),
      kit.button({ id: 'map-zoom-out', label: '-', ariaLabel: 'Zoom out', layout, onPress: () => zoom(150) }),
      kit.button({ id: 'map-zoom-in', label: '+', ariaLabel: 'Zoom in', layout, onPress: () => zoom(-150) }),
      kit.iconButton({ fantasy: 'gear' }, { id: 'map-more', label: 'More map controls', layout,
        tone: state.moreControls ? 'success' : 'primary', onPress: () => {
          state.moreControls = !state.moreControls;
          context.invalidate();
        } }),
    ]));
    if (!state.moreControls) return;
  }
  const elevation = [
    kit.tooltip('Edit lower height level ([)',kit.iconButton({fantasy:'arrow_down_white_medium'},{id:'map-height-down',label:'Lower active height',disabled:snapshot.activeElevation<=-8,
      onPress:()=>{state.interaction.adjustActiveElevation(-1);context.invalidate();}})),
    kit.text(compact ? String(snapshot.activeElevation) : `Height ${snapshot.activeElevation}`,{id:'map-current-height',layout:{width:uiFixed(compact ? 20 : 64)}}),
    kit.tooltip('Edit higher height level (])',kit.iconButton({fantasy:'arrow_up_white_medium'},{id:'map-height-up',label:'Raise active height',disabled:snapshot.activeElevation>=8,
      onPress:()=>{state.interaction.adjustActiveElevation(1);context.invalidate();}})),
  ];
  const actions = [
    kit.tooltip('Frame map (F)',kit.iconButton({fantasy:'book_green'},{id:'map-frame-map',label:'Frame map',onPress:()=>{state.interaction.frameMap();context.invalidate();}})),
    kit.tooltip('Export map',kit.iconButton({fantasy:'save'},{id:'map-export',label:'Export map',onPress:()=>exportMapDraft(state,context)})),
    kit.tooltip('Resize map',kit.iconButton({fantasy:'wrench'},{id:'map-resize-mode',label:state.model.resizeAvailability().reason??'Resize map',disabled:!state.model.resizeAvailability().allowed,onPress:()=>{state.moreControls=false;state.resizeMode=!state.resizeMode;cancelMapResize(state);context.invalidate();}})),
    kit.tooltip('Place functional live entity',kit.iconButton({fantasy:'gift'},{id:'map-live-spawn-mode',label:state.liveSpawnMode?'Cancel functional live entity spawn (Escape)':'Spawn selected object as a functional live entity',tone:state.liveSpawnMode?'success':'primary',disabled:!currentLiveSpawnAvailability(state,context,studioMapId(context.route.path)).allowed,onPress:()=>armLiveSpawn(state,context,studioMapId(context.route.path))})),
    ...(state.interaction.canReturnToView() ? [
      kit.tooltip('Return to working view (Shift+F)',kit.iconButton({fantasy:'arrow_left_green_large'},{id:'map-return-view',label:'Return to working view',tone:'success',onPress:()=>{state.interaction.returnToView();context.invalidate();}})),
    ] : []),
  ];
  const history = [
    kit.tooltip('Undo',kit.iconButton({fantasy:'arrow_left_white_medium'},{id:'map-undo',label:'Undo',disabled:!state.model.canUndo(),onPress:()=>{state.interaction.undo();context.invalidate();}})),
    kit.tooltip('Redo',kit.iconButton({fantasy:'arrow_right_white_medium'},{id:'map-redo',label:'Redo',disabled:!state.model.canRedo(),onPress:()=>{state.interaction.redo();context.invalidate();}})),
  ];
  if (compact) {
    appendMapOverlayPanel(parts, context, 'more', [
      kit.flex({ direction: 'row', wrap: true, width: 'grow', gap: 4, shrink: 0 }, [
        ...history, ...actions, kit.flex({ direction: 'row', gap: 4, align: 'center', shrink: 0 }, elevation),
      ]),
    ]);
  } else {
    const controls = [...elevation, ...history, ...actions];
    parts.kit.overlays?.append(kit.flex({ direction:'row',wrap:true,gap:4,position:'absolute',inset:{left:8,right:8,top:8} },controls));
  }
}

function appendResizeOverlay(
  state: MapCanvasState, context: StudioCanvasToolContext, parts: MapCanvasParts,
): void {
  const document = state.model.document(), availability = state.model.resizeAvailability();
  if (!availability.allowed || (!state.resizeMode && state.resizeImpact === null)) return;
  if (state.resizeImpact === null) {
    appendMapOverlayPanel(parts, context, 'resize-edges', [kit.text('Resize map', { role: 'header' }),
      ...(['west', 'east', 'north', 'south'] as const).map(edge => {
        const dimension = edge === 'west' || edge === 'east' ? document.width : document.height;
        return kit.flex({ direction: context.workspaceBounds.width < 400 ? 'column' : 'row', gap: 4, width: 'grow', shrink: 0 }, [
          mapOverlayAction(`resize-${edge}-shrink`, `Crop ${edge}`, () => requestMapResize(state, context, edge, false),
            { tone: 'danger', disabled: dimension <= 1 }),
          mapOverlayAction(`resize-${edge}-grow`, `Grow ${edge}`, () => requestMapResize(state, context, edge, true)),
        ]);
      }), mapOverlayAction('resize-cancel', 'Cancel map resize (Escape)', () => { state.resizeMode = false; cancelMapResize(state); context.invalidate(); }),
    ]);
    return;
  }
  const impact = state.resizeImpact;
  const objectLoss = impact.removedObjectIds.length + impact.removedLandmarkIds.length;
  const transitionLoss = impact.removedTransitionCount + impact.removedStairRunCount;
  const otherLoss = mapResizeImpactLossCount(impact) - objectLoss - transitionLoss;
  appendMapOverlayPanel(parts, context, 'resize-preview', [
    kit.text(`CROP ${impact.edge.toUpperCase()} · ${impact.command.width}×${impact.command.height} · ${impact.croppedTileCount} TILES`,
      { id: 'map-resize-preview-dimensions', layout: { width: 'grow' } }),
    kit.text(`OBJECT ${objectLoss} · TRANSITION ${transitionLoss} · OTHER ${otherLoss}`,
      { id: 'map-resize-preview-loss', layout: { width: 'grow' } }),
    mapOverlayAction('resize-cancel', 'Cancel map crop (Escape)', () => { cancelMapResize(state); context.invalidate(); }),
    mapOverlayAction('resize-confirm', `Confirm destructive ${impact.edge} edge crop (Enter)`,
      () => confirmMapResize(state, context), { tone: 'danger' }),
  ]);
}

function appendLiveSpawnOverlay(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  parts: MapCanvasParts,
): void {
const children:UiElement[]=[];
if (!state.liveSpawnMode || state.liveSpawnTarget === null) return;
const receipt: MapSpawnHereReceipt | null = state.liveSpawnModel?.pending() ?? null;
children.push(kit.text(state.liveSpawnCommitting ? 'SPAWNING LIVE ENTITY' : 'LIVE ENTITY PREVIEW',{id:'map-'+'live-spawn-ribbon',layout:{width:'grow'}}));
const displayName = receipt?.displayName ?? liveSpawnDisplayName(state) ?? 'Functional entity';
children.push(kit.text(`${displayName.toUpperCase()} · TILE ${state.liveSpawnTarget.tileX},${state.liveSpawnTarget.tileY} · SPACE ${TOPSIDE_SPACE_ID}`,{id:'map-'+'live-spawn-target',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'AUTHORITY CHECK · VALIDATING'
    : `AUTHORITY ${receipt.authority.toUpperCase()} · REASON ${receipt.reason}`,{id:'map-'+'live-spawn-authority',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'CONTENT HEAD · VALIDATING'
    : `CONTENT R${receipt.contentVersion} · ${receipt.contentFingerprint}`,{id:'map-'+'live-spawn-content',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'BASE + RECEIPT · VALIDATING'
    : `BASE ${receipt.baseVersion} · RECEIPT ${receipt.previewFingerprint}`,{id:'map-'+'live-spawn-receipt',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'NO WORLD CHANGE UNTIL CONFIRMED'
    : `${receipt.preview.preview.changes.length} EXACT CHANGE(S) · ${receipt.preview.warnings.length} WARNING(S)`,{id:'map-'+'live-spawn-impact',layout:{width:'grow'}}));
children.push(mapOverlayAction('live-spawn-cancel','Cancel functional live entity spawn (Escape)',() => { resetLiveSpawn(state); context.invalidate(); },{disabled: state.liveSpawnCommitting}));
children.push(mapOverlayAction('live-spawn-confirm',receipt === null
    ? 'Wait for the exact live mutation preview before confirming'
    : `Confirm live spawn of ${receipt.displayName} at ${receipt.tileX},${receipt.tileY}`,() => confirmLiveSpawn(state, context),{tone: 'danger',disabled: receipt === null || state.liveSpawnPreviewing || state.liveSpawnCommitting}));
appendMapOverlayPanel(parts,context,'appendLiveSpawnOverlay',children);
}

function appendRuntimeObjectOverlay(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  parts: MapCanvasParts,
): void {
const children:UiElement[]=[];
const marker = state.runtimeObjectMarker;
if (marker === null) return;
const receipt: MapRuntimeObjectReceipt | null = state.runtimeObjectModel?.pending() ?? null;
const operation = receipt?.operation ?? (state.runtimeObjectMoveMode ? 'move_entity' : null);
const title = operation === 'move_entity' ? 'MOVE LIVE OBJECT'
    : operation === 'repair_entity' ? 'REPAIR LIVE OBJECT'
      : operation === 'despawn_entity' ? 'DESPAWN LIVE OBJECT' : 'LIVE OBJECT PREVIEW';
children.push(kit.text(state.runtimeObjectCommitting ? 'COMMITTING LIVE OBJECT' : title,{id:'map-'+'runtime-object-ribbon',layout:{width:'grow'}}));
const destination = receipt?.to ?? state.runtimeObjectTarget;
children.push(kit.text(destination === null
    ? `${marker.label.toUpperCase()} ${marker.id} · CLICK A DESTINATION TILE`
    : `${marker.label.toUpperCase()} ${marker.id} · ${marker.tileX},${marker.tileY} → ${destination.tileX},${destination.tileY}`,{id:'map-'+'runtime-object-target',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'AUTHORITY SNAPSHOT · VALIDATING'
    : receipt.playerOwned
      ? 'PLAYER-OWNED CUSTODY · OWNER NOTICE + AUDIT REQUIRED'
      : 'SYSTEM CUSTODY · AUDIT REQUIRED',{id:'map-'+'runtime-object-custody',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? state.runtimeObjectMoveMode ? 'NO WORLD CHANGE · CHOOSE A TILE' : 'BASE + RECEIPT · VALIDATING'
    : `BASE ${receipt.baseVersion} · RECEIPT ${receipt.previewFingerprint}`,{id:'map-'+'runtime-object-receipt',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'NO WORLD CHANGE UNTIL PREVIEWED AND CONFIRMED'
    : `${receipt.preview.preview.changes.length} EXACT CHANGE(S) · ${receipt.preview.warnings.length} WARNING(S)`,{id:'map-'+'runtime-object-impact',layout:{width:'grow'}}));
children.push(mapOverlayAction('runtime-object-cancel','Cancel runtime object action (Escape)',() => {
    resetRuntimeObjectAction(state); context.invalidate();
  },{disabled: state.runtimeObjectCommitting}));
children.push(mapOverlayAction('runtime-object-confirm',receipt === null
    ? state.runtimeObjectMoveMode ? 'Choose a destination tile before confirming'
      : 'Wait for the exact authority preview before confirming'
    : `Confirm ${receipt.operation.replaceAll('_', ' ')} with exact receipt and audit`,() => confirmRuntimeObjectAction(state, context),{tone: receipt?.operation === 'despawn_entity' ? 'danger' : 'success',disabled: receipt === null || state.runtimeObjectPreviewing || state.runtimeObjectCommitting}));
appendMapOverlayPanel(parts,context,'appendRuntimeObjectOverlay',children);
}

function appendNpcLocationOverlay(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  parts: MapCanvasParts,
): void {
const children:UiElement[]=[];
const marker = state.npcLocationMarker;
if (marker === null) return;
const receipt: MapNpcLocationReceipt | null = state.npcLocationModel?.pending() ?? null;
children.push(kit.text(state.npcLocationCommitting ? 'COMMITTING NPC HOME + LOCATION' : 'NPC HOME + LOCATION',{id:'map-'+'npc-location-ribbon',layout:{width:'grow'}}));
const destination = receipt?.to ?? state.npcLocationTarget;
const homeX = marker.homeTileX ?? marker.tileX;
const homeY = marker.homeTileY ?? marker.tileY;
children.push(kit.text(destination === null
    ? `${marker.label.toUpperCase()} ${marker.id} · CLICK A DESTINATION TILE`
    : `${marker.label.toUpperCase()} ${marker.id} · LIVE ${marker.tileX},${marker.tileY} · HOME ${homeX},${homeY} → ${destination.tileX},${destination.tileY}`,{id:'map-'+'npc-location-target',layout:{width:'grow'}}));
children.push(kit.text('AUTHORITY RELOCATES LIVE POSITION + HOME ATOMICALLY',{id:'map-'+'npc-location-authority',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? state.npcLocationMoveMode ? 'NO WORLD CHANGE · CHOOSE A TILE' : 'BASE + RECEIPT · VALIDATING'
    : `BASE ${receipt.baseVersion} · RECEIPT ${receipt.previewFingerprint}`,{id:'map-'+'npc-location-receipt',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'NO WORLD CHANGE UNTIL PREVIEWED AND CONFIRMED'
    : `${receipt.preview.preview.changes.length} EXACT CHANGE(S) · INVERSE AUDIT REQUIRED`,{id:'map-'+'npc-location-impact',layout:{width:'grow'}}));
children.push(mapOverlayAction('npc-location-cancel','Cancel NPC home/location change (Escape)',() => {
    resetNpcLocationAction(state); context.invalidate();
  },{disabled: state.npcLocationCommitting}));
children.push(mapOverlayAction('npc-location-confirm',receipt === null
    ? state.npcLocationMoveMode ? 'Choose a destination tile before confirming'
      : 'Wait for the exact authority preview before confirming'
    : `Confirm ${receipt.displayName} home and location with exact receipt and inverse audit`,() => confirmNpcLocationAction(state, context),{tone: 'success',disabled: receipt === null || state.npcLocationPreviewing || state.npcLocationCommitting}));
appendMapOverlayPanel(parts,context,'appendNpcLocationOverlay',children);
}

function appendSchemaInspectorOverlay(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  parts: MapCanvasParts,
  mapId: string,
): void {
const children:UiElement[]=[];
const field = state.schemaActionField;
if (field === null) return;
const receipt: MapSchemaInspectorReceipt | null = state.schemaActionModel?.pending() ?? null;
children.push(kit.text(state.schemaActionCommitting ? `COMMITTING ${field.label.toUpperCase()}`
      : `SCHEMA ACTION · ${field.label.toUpperCase()}`,{id:'map-'+'schema-action-ribbon',layout:{width:'grow'}}));
children.push(kit.text(`WHY  ${field.why}`,{id:'map-'+'schema-action-why',layout:{width:'grow'}}));
children.push(kit.input({id:'map-schema-action-editor',label:field.label,editor:state.schemaActionEditor,error:state.schemaActionError??undefined,onChange:()=>context.invalidate()}));
children.push(kit.text(receipt === null
    ? state.schemaActionPreviewing ? 'ASKING AUTHORITY FOR AN EXACT PREVIEW'
      : 'NO WORLD CHANGE · PREVIEW REQUIRED'
    : `BASE ${receipt.baseVersion} · RECEIPT ${receipt.previewFingerprint}`,{id:'map-'+'schema-action-receipt',layout:{width:'grow'}}));
children.push(kit.text(receipt === null
    ? 'TYPE → PREVIEW → EXPLICITLY CONFIRM'
    : `${receipt.stateKey}: ${String(receipt.before).toUpperCase()} → ${String(receipt.after).toUpperCase()} · AUDIT + INVERSE REQUIRED`,{id:'map-'+'schema-action-impact',layout:{width:'grow'}}));
children.push(mapOverlayAction('schema-action-cancel','Cancel schema field action (Escape)',() => {
    resetSchemaInspectorAction(state); context.invalidate();
  },{disabled: state.schemaActionCommitting}));
children.push(mapOverlayAction('schema-action-proceed',receipt === null
    ? 'Preview this typed change against exact live authority'
    : `Confirm ${receipt.fieldLabel} with the exact receipt and inverse audit`,() => {
    if (receipt === null) previewSchemaInspectorAction(state, context, mapId);
    else confirmSchemaInspectorAction(state, context, mapId);
  },{tone: receipt === null ? undefined : 'success',disabled: state.schemaActionPreviewing || state.schemaActionCommitting}));
appendMapOverlayPanel(parts,context,'appendSchemaInspectorOverlay',children);
}

function appendPublishConflictOverlay(
  state: MapCanvasState,
  context: StudioCanvasToolContext,
  parts: MapCanvasParts,
  revision: number,
): void {
const children:UiElement[]=[];
children.push(kit.text(`MAP CONFLICT · LIVE R${revision}`,{id:'map-'+'publish-conflict-ribbon',layout:{width:'grow'}}));
children.push(mapOverlayAction('publish-conflict-reload',`Reload verified live revision ${revision}; discard this local draft and its undo history`,() => {
    try {
      state.model.reloadLatest();
      state.dismissedConflictRevision = null;
      context.controller.notifications.push('success', 'Latest map loaded', `Live revision ${revision}`);
      context.invalidate();
    } catch (error: unknown) {
      reportCanvasError(context, 'Latest map reload failed', error);
    }
  },{tone: 'danger'}));
children.push(mapOverlayAction('publish-conflict-keep-local',`Keep the local draft for live revision ${revision}; publishing remains blocked`,() => {
    state.dismissedConflictRevision = revision;
    context.controller.notifications.push(
      'info', 'Local map draft kept', `Conflict with live revision ${revision}; publish remains blocked`,
    );
    context.invalidate();
  },{}));
children.push(mapOverlayAction('publish-conflict-export','Download this conflicting local draft as validated JSON without changing the live map',() => { exportMapDraft(state, context); },{}));
appendMapOverlayPanel(parts,context,'publish-conflict',children);
}

function tileTargetProjection(state: MapCanvasState, elevation: number): number {
  const terrain = state.renderer.inspectionTerrain(state.model.terrainIdentity());
  return terrain === null ? 0 : terrainProjectedDepthForElevation(terrain, elevation);
}

function drawMapTargets(drawing: CanvasRenderingContext2D, state: MapCanvasState): void {
  const interaction = state.interaction.snapshot();
  const live = state.liveSpawnTarget;
  if (state.liveSpawnMode && live !== null) drawMapTileTarget(drawing, interaction, live, tileTargetProjection(state, live.elevation),
    state.liveSpawnModel?.pending() === null ? 'waiting' : 'ready');
  const runtime = state.runtimeObjectTarget;
  if (state.runtimeObjectMarker !== null && runtime !== null)
    drawMapTileTarget(drawing, interaction, runtime, tileTargetProjection(state, runtime.elevation), 'ready');
  const npc = state.npcLocationTarget;
  if (state.npcLocationMarker !== null && npc !== null)
    drawMapTileTarget(drawing, interaction, npc, tileTargetProjection(state, npc.elevation), 'npc');
}

function appendRightDrawer(state: MapCanvasState, context: StudioCanvasToolContext,
  parts: MapCanvasParts): void {
  if (!context.inspectorBounds) return;
  const inspectorWidth = context.inspectorBounds.width;
  const inspection = selectionInspection(state), mapId = studioMapId(context.route.path);
  const children: UiElement[] = [];
  const button = (id: string, label: string, onPress: (event: UiButtonModifiers) => void,
    options: { disabled?: boolean; tone?: UiTone; help?: string; icon?: UiIconName } = {}): UiElement => {
    const base = kit.button({ id: `map-${id}`, label, onPress, disabled: options.disabled, tone: options.tone ?? 'primary',
      ...(options.icon ? { leading: kit.icon({fantasy:'check_white_medium'}) } : {}), layout:{width:'grow',shrink:0} });
    return options.help ? kit.tooltip(options.help,base,{width:'grow',height:uiFixed(24),shrink:0}) : base;
  };
  const action = (id:string,label:string,onPress:()=>void,options:Parameters<typeof button>[3]={}) => children.push(button(id,label,onPress,options));
  if (state.interaction.snapshot().activeLayer === 'anchors') {
    for (const kind of ['poi','label'] as const) action(`anchor-tool-${kind}`,kind==='poi'?'Point of interest':'Map label',()=>{state.interaction.selectAnchorKind(kind);context.invalidate();},{disabled:!state.interaction.anchorPlacementAvailable()});
  }
  // Scrolling now belongs to the retained drawer, not the map's wheel router.
  state.selectionBounds = {x:0,y:0,width:0,height:0}; state.layerBounds = {x:0,y:0,width:0,height:0};
  state.selectionRowCount = 0;
  children.push(kit.checkbox({ id: 'map-group-selection-mode', label: 'Multi', value: state.model.groupSelectionMode(),
    onChange: value => { state.model.setGroupSelectionMode(value === true); context.invalidate(); } }));
  const groupCount = state.model.selectedObjectIds().length;
  if (groupCount > 1) {
    children.push(kit.text(`${groupCount} authored props selected`, { id: 'map-group-count' }));
    children.push(kit.text('Shift-click to toggle props. Turn Multi off to drag. Arrows move. Ctrl/Cmd+D duplicates.', { maxLines: 4 }));
    for (const [id, label, x, y] of [['left', 'Move left', -1, 0], ['right', 'Move right', 1, 0], ['up', 'Move up', 0, -1], ['down', 'Move down', 0, 1]] as const) {
      action(`group-${id}`, label, () => { state.interaction.nudgeSelected(x, y); context.invalidate(); }, { disabled: state.model.publishing() });
    }
    action('group-duplicate', 'Duplicate group', () => { state.interaction.cloneSelected(); context.invalidate(); }, { disabled: state.model.publishing() });
    action('group-delete', 'Delete group', () => { state.interaction.deleteSelected(); context.invalidate(); }, { tone: 'danger', disabled: state.model.publishing() });
    action('group-clear', 'Clear selection', () => { state.model.clearSelection(); context.invalidate(); });
  }
  if (inspection && groupCount <= 1) {
    const selected=state.model.document().objects.find(value=>value.id===inspection.entity?.id);
    const prefab=selected&&state.model.document().prefabs.find(value=>value.id===selected.prefabId);
    const terrainCell=state.model.document().cells[mapCellKey(inspection.tileX,inspection.tileY)];
    const terrainPreviewId=pavingFamilyOf(terrainCell?.parts)?.id??terrainCell?.surfaceFamily??`biome-${inspection.terrain.biome}`;
    const terrainPreview=mapMaterialChoices(state.terrainPalette,'').find(value=>value.id===terrainPreviewId)?.preview;
    const landmark=state.model.document().landmarks.find(value=>value.id===inspection.entity?.id);
    const selection=state.model.selection();
    const marker=selection.kind==='entity'?state.interaction.liveMarkers().find(value=>value.id===selection.id&&value.entityKind===selection.entityKind&&value.spaceId===selection.spaceId):undefined;
    const preview=marker?state.renderer.liveMarkerPreview(marker):landmark?state.renderer.landmarkPreview(landmark.kind):prefab?prefabPreview(state,context,prefab,selected):inspection.target==='tile'&&terrainPreview
      ?terrainChoicePreview(state,context,terrainPreview):undefined;
    if(inspection.target==='tile') {
      const composition=inspection.visualComposition;
      children.push(kit.viewport({id:'map-tile-composition',label:'Tile composition',
        layout:{width:'grow',height:uiFixed(mapTileInspectionHeight(composition,context.inspectorBounds!.width/2-16)),shrink:0},
        render:(drawing,bounds)=>drawMapTileInspection(drawing,state.renderer,composition,bounds)}));
    }
    if(preview&&inspection.target!=='tile')children.push(kit.image(preview.image,preview.frame,{id:'map-selection-preview',label:inspection.entity?.name??'Selected terrain',fit:'contain',quarterTurns:selected?.quarterTurns,flipX:selected?.flipX,
      layout:{width:'grow',height:uiFixed(48),shrink:0}}));
    const editableAnchor = inspection.entity?.kind==='authored_anchor'&&!inspection.entity.readOnly;
    if(state.editingAnchorId!==null&&(!editableAnchor||inspection.entity?.id!==state.editingAnchorId))cancelAnchorLabelEdit(state);
    const field=(label:string,control:UiElement)=>children.push(kit.flex({width:'grow',gap:2,shrink:0},[kit.text(label,{maxLines:1}),control]));
    const title=inspection.entity?.name??'Terrain tile';
    children.push(kit.text(title,{maxLines:2}));
    const numberField=(key:string,label:string,value:number,min:number,max:number,apply?:(value:number)=>void)=>{
      const id=`${inspection.entity?.id??`${inspection.tileX},${inspection.tileY}`}:${key}`;
      const editors=state.propertyEditors??=new Map();let entry=editors.get(id);
      if(!entry){entry={source:String(value),editor:new CanvasTextEditor({value:String(value),maxLength:16})};editors.set(id,entry);}
      if(entry.source!==String(value)){if(entry.editor.snapshot().value===entry.source)entry.editor.setValue(String(value));entry.source=String(value);}
      const editor=entry.editor;
      const commit = (text: string, offset = 0) => {
        const parsed = Number(text);
        if (!/^-?\d+$/u.test(text) || !Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
          context.controller.notifications.push('warning', `Invalid ${label}`, `Enter a whole number from ${min} to ${max}.`);
          return;
        }
        const next = parsed + offset;
        if (next < min || next > max) return;
        apply?.(next);
        // Let the next render sync the model's value. A move onto an occupied tile may be rejected.
        if (offset) editor.setValue(String(value));
        context.invalidate();
      };
      const input = kit.input({ id: `map-property-${key}`, label, editor, readOnly: !apply, onSubmit: text => commit(text) });
      if (!apply || !compactMapControls(context)) { field(label, input); return; }
      const steps = ([-1, 1] as const).map(delta => kit.button({
        id: `map-property-${key}-${delta < 0 ? 'decrease' : 'increase'}`, label: delta < 0 ? '-' : '+',
        ariaLabel: `${delta < 0 ? 'Decrease' : 'Increase'} ${label}`,
        layout: { width: 'grow', minWidth: uiFixed(22), padding: 2 },
        onPress: () => commit(editor.snapshot().value, delta),
      }));
      // Narrow drawers need the full line for the signed numeric value.
      field(label, kit.flex({ direction: inspectorWidth < 248 ? 'column' : 'row', width: 'grow', gap: 2 }, [
        input, kit.flex({ direction: 'row', width: uiFixed(46), gap: 2, shrink: 0 }, steps),
      ]));
    };
    const propertyField=(key:string,label:string,schema:ObjectStateDefinition,value:ObjectPropertyValue,apply:(value:ObjectPropertyValue)=>void)=>{
      if(schema.type==='bool')field(label,kit.checkbox({id:`map-property-${key}`,label:value===true?'Yes':'No',value:value===true,onChange:next=>{apply(next===true);context.invalidate();}}));
      else if(schema.type==='enum'||key==='growthStage')field(label,kit.select({id:`map-property-${key}`,label,value:String(value),options:schema.type==='enum'?schema.values.map(v=>({value:v,label:v.replace(/^(?:state|variant|animation):/u,'').replaceAll('_',' ')})):[{value:'1',label:'Sapling'},{value:'2',label:'Young'},{value:'3',label:'Mature'}],onChange:next=>{apply(schema.type==='counter'?Number(next):next);context.invalidate();}}));
      else numberField(key,label,Number(value),schema.min??-2147483648,schema.max??2147483647,next=>apply(next));
    };
    if(selected){
      const set=(patch:Partial<MapObjectInstance>)=>state.model.placeObject({...selected,...patch});
      numberField('x','Tile X',selected.tileX,0,state.model.document().width-1,x=>set({tileX:x}));
      numberField('y','Tile Y',selected.tileY,0,state.model.document().height-1,y=>set({tileY:y}));
      numberField('height','Height',selected.elevation,-32,32,elevation=>set({elevation}));
      field('Scale',kit.select({id:'map-property-scale',label:'Scale',value:String(selected.scale??1),options:[{value:'1',label:'Original size'},{value:'2',label:'Double size'}],onChange:v=>{set({scale:Number(v) as 1|2});context.invalidate();}}));
      field('Rotation',kit.select({id:'map-property-rotation',label:'Rotation',value:String(selected.quarterTurns),options:[0,1,2,3].map(v=>({value:String(v),label:`${v*90} degrees`})),onChange:v=>{set({quarterTurns:Number(v) as 0|1|2|3});context.invalidate();}}));
      field('Mirror',kit.checkbox({id:'map-property-flip',label:'Flip horizontally',value:selected.flipX,onChange:value=>{set({flipX:value===true});context.invalidate();}}));
      field('Layer',kit.select({id:'map-property-layer',label:'Layer',value:selected.layer,options:state.model.document().layers.filter(l=>['objects','ground','gameplay','canopy'].includes(l.id)).map(l=>({value:l.id,label:l.label})),onChange:value=>{set({layer:value as MapObjectInstance['layer']});context.invalidate();}}));
      if(prefab?.presentation){const values=objectPropertyValues(prefab.presentation,selected.state);for(const [key,schema] of Object.entries(prefab.presentation.properties))propertyField(key,key==='growthStage'?'Growth stage':key.replaceAll('_',' ').replace(/^./u,c=>c.toUpperCase()),schema,values[key]!,value=>set({state:{...selected.state,[key]:value}}));}
    } else if(landmark){
      const set=(patch:Partial<typeof landmark>)=>state.model.placeLandmark({...landmark,...patch});
      numberField('x','Tile X',landmark.tileX,0,state.model.document().width-1,tileX=>set({tileX}));
      numberField('y','Tile Y',landmark.tileY,0,state.model.document().height-1,tileY=>set({tileY}));
      numberField('height','Height',landmark.elevation,-32,32,elevation=>set({elevation}));
      field('Rotation',kit.select({id:'map-property-rotation',label:'Rotation',value:String(landmark.quarterTurns),options:[0,1,2,3].map(v=>({value:String(v),label:`${v*90} degrees`})),onChange:v=>{set({quarterTurns:Number(v) as 0|1|2|3});context.invalidate();}}));
      field('Mirror',kit.checkbox({id:'map-property-flip',label:'Flip horizontally',value:landmark.flipX,onChange:value=>{set({flipX:value===true});context.invalidate();}}));
    } else if(marker){
      const movable=marker.entityKind==='resource'&&marker.layer==='canopy'&&!marker.fixedResourceSite;
      const move=(x:number,y:number)=>state.model.moveResource(marker.id,marker.tileX,marker.tileY,x,y);
      numberField('x','Tile X',marker.tileX,0,state.model.document().width-1,movable?x=>move(x,marker.tileY):undefined);
      numberField('y','Tile Y',marker.tileY,0,state.model.document().height-1,movable?y=>move(marker.tileX,y):undefined);
      field('Layer',kit.text(inspection.layer.label));
      if(marker.entityKind==='resource'){
        const resources=state.liveObjectRegistry?.resources??bootstrapContentRegistry().resources;
        const definition=marker.definitionId?resources.get(marker.definitionId):[...resources.values()].find(d=>d.runtimeKind===marker.kind);
        if(definition){const values={health:marker.health??definition.health.initial,depleted:marker.depleted??false,growthStage:marker.growthStage??3};
          for(const [key,schema] of Object.entries(resourceEditableProperties(definition)))propertyField(key,key==='growthStage'?'Growth stage':key[0]!.toUpperCase()+key.slice(1),schema,values[key as keyof typeof values],value=>{
            const patch:Record<string,ObjectPropertyValue>={[key]:value};
            if(key==='depleted')patch.health=value===true?0:definition.health.followsGrowthStage?values.growthStage:definition.health.initial;
            if(key==='health')patch.depleted=value===0;
            if(key==='growthStage'&&!values.depleted&&definition.health.followsGrowthStage)patch.health=Number(value);
            state.model.editResourceState(marker.id,values,patch);
          });
        }
      }
    } else if(inspection.target==='tile'){
      numberField('height','Height',inspection.terrain.cell.elevation,-32,32,state.interaction.terrainAuthoringAvailable()?elevation=>state.model.editTerrain({kind:'paint',points:[{tileX:inspection.tileX,tileY:inspection.tileY}],patch:{elevation}}):undefined);
      field('Biome',kit.select({id:'map-property-biome',label:'Biome',disabled:!state.interaction.terrainAuthoringAvailable(),value:inspection.terrain.biome,options:MAP_BIOME_IDS.map(value=>({value,label:value.replaceAll('_',' ')})),onChange:value=>{state.model.paintBiome([{tileX:inspection.tileX,tileY:inspection.tileY}],value as typeof MAP_BIOME_IDS[number]);context.invalidate();}}));
      field('Surface',kit.text(inspection.terrain.cell.surface.replaceAll('_',' ')));
    }
    const entity=inspection.entity;
    if(entity?.kind==='authored_object'||entity?.kind==='authored_landmark'){
      action('selection-hide','Visibility',()=>{state.interaction.toggleSelectedVisibility();context.invalidate();},{icon:'visibility',tone:entity.enabled?'success':'primary'});
      action('selection-clone','Clone',()=>{state.interaction.cloneSelected();context.invalidate();});
      action('selection-delete','Delete',()=>{state.interaction.deleteSelected();context.invalidate();},{tone:'danger'});
    }else if(editableAnchor){
      if(state.editingAnchorId===entity!.id){
        children.push(kit.input({id:'map-selection-edit-anchor-label',label:'Anchor label',editor:state.anchorLabel,error:state.anchorLabelError??undefined,onSubmit:()=>commitAnchorLabelEdit(state,context)}));
        if(state.anchorLabelError) children.push(kit.text(state.anchorLabelError,{id:'map-selection-anchor-label-error'}));
        action('selection-confirm-anchor-label','Confirm',()=>commitAnchorLabelEdit(state,context),{tone:'success'});
        action('selection-cancel-anchor-label','Cancel',()=>{cancelAnchorLabelEdit(state);context.invalidate();});
      }else{
        action('selection-edit-anchor-label','Edit label',()=>{beginAnchorLabelEdit(state,entity!.id,entity!.name);context.invalidate();});
        action('selection-delete-anchor','Delete',()=>{state.interaction.deleteSelected();context.invalidate();},{tone:'danger'});
      }
    }else{
      const runtime=selectedRuntimeObjectMarker(state),npc=selectedNpcLocationMarker(state);
      if(entity?.kind==='live_object'&&runtime&&(runtime.entityKind==='placeable'||runtime.entityKind==='chest')){
        const availability=currentRuntimeObjectAvailability(state,context,mapId,runtime);
        for(const [name,label,operation] of [['move','Move','move_entity'],['repair','Repair','repair_entity'],['despawn','Despawn','despawn_entity']] as const)
          action(`selection-runtime-${name}`,label,()=>startRuntimeObjectAction(state,context,mapId,operation),{disabled:!availability.allowed,help:availability.allowed?undefined:availability.reason,tone:name==='despawn'?'danger':'primary'});
      }else if(entity?.kind==='live_object'&&npc){
        const availability=currentNpcLocationAvailability(state,context,mapId,npc);
        action('selection-npc-location','Move NPC',()=>startNpcLocationAction(state,context,mapId),{disabled:!availability.allowed,help:availability.allowed?undefined:availability.reason});
      }else if(inspection.target==='tile'&&state.model.workspace()==='terrain'){
        const override=state.model.document().cells[mapCellKey(inspection.tileX,inspection.tileY)];
        field('Grass family',kit.select({id:'map-property-family',label:'Grass family',disabled:!state.interaction.terrainAuthoringAvailable(),value:override?.surfaceFamily??'',options:[{value:'',label:'Use map default'},...mapMaterialChoices(state.terrainPalette).filter(v=>v.id.startsWith('grass_')).map(v=>({value:v.id,label:v.label}))],onChange:value=>{state.model.editTerrain({kind:'paint',points:[{tileX:inspection.tileX,tileY:inspection.tileY}],patch:{surfaceFamily:(value||null) as TerrainSurfaceFamilyId|null}});context.invalidate();}}));
        if(override?.terrainOverride)action('selection-terrain-clear','Clear exact override',()=>{state.interaction.clearSelectedExactTerrainOverride();context.invalidate();},{tone:'danger'});
        // Cell part stack: an exact part can always go back to the smart frame.
        for(const part of state.interaction.selectedCellExactParts())action(`selection-part-revert-${part.slot.replace(/[^a-z0-9_-]+/gu,'-')}`,
          `Revert ${part.slot.replace(':',' ').replaceAll('_',' ')} to smart`,()=>{state.interaction.revertSelectedCellPartExact(part.slot);context.invalidate();},
          {disabled:!state.interaction.terrainAuthoringAvailable()});
      }
    }
    for(const row of mapCanvasInspectorRows(context.controller.inspector.groups())){
      const property=row.property;
      if(property&&parseMapSchemaInspectorAction(property.action)){
        const availability=mapSchemaInspectorAvailability(property as MapSchemaInspectorField,currentSchemaInspectorAuthority(state,context,mapId));
        const control=kit.button({id:`map-selection-${row.id}`,label:String(property.value??'Unavailable'),disabled:!availability.editable,onPress:()=>beginSchemaInspectorAction(state,context,mapId,property)});
        field(property.label,kit.tooltip(availability.editable?'Preview a change to this live property':availability.reason,control,{width:'grow'}));
      }
    }
    if(inspection.suppression.supported){const suppressed=inspection.suppression.suppressed;
      action('selection-suppression',suppressed?'Restore generated':'Suppress generated',()=>{if(inspection.suppression.id!==null){state.model.suppressGenerated(inspection.suppression.id,!suppressed);context.invalidate();}},{tone:suppressed?'success':'danger'});
    }

  } else if(state.editingAnchorId!==null)cancelAnchorLabelEdit(state);
  const panels:UiElement[]=[];
  const scrollKey=JSON.stringify(state.model.selection());
  if(state.selectionActiveKey!==scrollKey){state.selectionActiveKey=scrollKey;state.selectionOffset=0;state.propertyEditors?.clear();}
  const selectionScroll=kit.scrollArea({id:'map-selection-scroll',width:'grow',height:'grow',initialScrollY:state.selectionOffset,onScroll:element=>{state.selectionOffset=element.scroll.y;}},[kit.flex({width:'grow',gap:6},children)]);
  if(children.length)panels.push(kit.frame({id:'map-selection-panel',style:'thin',header:{title:'Selection'},
    layout:{width:'grow',height:'grow',minHeight:uiFixed(100)},children:[selectionScroll]}));
  const layers=[...state.model.document().layers].sort((a,b)=>b.order-a.order);
  const activeId=state.interaction.snapshot().activeLayer;
  const layerRows=layers.map(layer=>kit.layerRow({id:`map-layer-${layer.id}`,label:layer.label,selected:activeId===layer.id,
    visible:state.model.isLayerEyeVisible(layer.id),visibilityId:`map-layer-visible-${layer.id}`,selectId:`map-layer-select-${layer.id}`,
    onToggleVisible:()=>{state.interaction.toggleLayerVisibility(layer.id);context.invalidate();},
    onSelect:()=>{
      state.interaction.selectEditingTool(layer.id==='terrain'||layer.id==='generated_base'?'terrain':'objects');
      state.interaction.selectLayer(layer.id);state.paletteOffset=0;context.invalidate();
    }}));
  panels.push(kit.frame({id:'map-layers-panel',style:'thin',header:{title:'Layers'},layout:{width:'grow',height:uiFixed(layers.length*16+52),shrink:0},
    children:[kit.scrollArea({width:'grow',height:'grow'},[kit.flex({width:'grow'},layerRows)])]}));
  parts.kit.inspector=kit.flex({width:'grow',height:'grow',gap:8},panels);
}

export function buildMapCanvasTool(context: StudioCanvasToolContext): StudioCanvasToolSurface {
  const mapId = studioMapId(context.route.path);
  const stateKey = `map-canvas:${mapId}`;
  const state = context.controller.toolState(stateKey, () => createState(context, mapId));
  syncTerrainPalette(state, context);
  syncLiveSpawnModel(state, context);
  beginCatalogLoad(state, context);
  syncContentObjectCatalog(state, context);
  // Terrain Lab and Procedural World are isolated drafts. Feeding production
  // subscription rows into them rebuilt every live entity marker after each
  // unrelated server update and overlaid entities from the wrong document.

  const liveView = mapId === 'live-island' ? context.controller.liveAdapter()?.view() : undefined;
  const liveRows = mapRegionAvailable(liveView) ? liveView?.rows ?? null : null;
  if (liveView !== undefined && !mapRegionAvailable(liveView)) {
    if (!state.liveSpawnCommitting) resetLiveSpawn(state);
    if (!state.runtimeObjectCommitting) resetRuntimeObjectAction(state);
    if (!state.npcLocationCommitting) resetNpcLocationAction(state);
    if (!state.schemaActionCommitting) resetSchemaInspectorAction(state);
  }
  const contentSource = liveView?.contentDefinitions ?? null;
  const contentAuthorityKey = liveView === undefined ? 'unavailable'
    : `${liveView.connected}:${liveView.synchronizing}:${liveView.error ?? ''}:${'mapError' in liveView ? String(liveView.mapError ?? '') : ''}:${String(liveView.contentHead?.revision ?? '')}:${liveView.contentHead?.contentHash ?? ''}:${contentSource?.length ?? -1}`;
  if (state.schemaLiveRowsSource !== liveRows || state.schemaContentSource !== contentSource
    || state.schemaContentAuthorityKey !== contentAuthorityKey) {
    if (state.schemaContentSource !== contentSource
      || state.schemaContentAuthorityKey !== contentAuthorityKey) {
      const verified = verifiedStudioLiveContent(liveView);
      state.liveObjectRegistry = verified?.registry ?? null;
      state.renderer.setLiveContent(verified?.key ?? contentAuthorityKey, verified?.registry ?? null);
    }
    state.schemaLiveRowsSource = liveRows;
    state.schemaContentSource = contentSource;
    state.schemaContentAuthorityKey = contentAuthorityKey;
    state.interaction.setLiveRows(liveRows, state.liveObjectRegistry);
    state.model.refreshKernels();
  }
  if (state.schemaActionField !== null && !state.schemaActionCommitting) {
    const target = state.model.schemaInspectorTarget();
    const action = parseMapSchemaInspectorAction(state.schemaActionField.action);
    if (target === null || target.entityId !== state.schemaActionTargetId || action === null
      || target.state[action.stateKey] !== state.schemaActionField.value) {
      resetSchemaInspectorAction(state);
    }
  }
  if (state.runtimeObjectMarker !== null && !state.runtimeObjectCommitting) {
    const currentMarker = selectedRuntimeObjectMarker(state);
    if (currentMarker === null
      || currentMarker.id !== state.runtimeObjectMarker.id
      || currentMarker.entityKind !== state.runtimeObjectMarker.entityKind
      || currentMarker.spaceId !== state.runtimeObjectMarker.spaceId
      || currentMarker.tileX !== state.runtimeObjectMarker.tileX
      || currentMarker.tileY !== state.runtimeObjectMarker.tileY) {
      resetRuntimeObjectAction(state);
    }
  }
  if (state.npcLocationMarker !== null && !state.npcLocationCommitting) {
    const currentMarker = selectedNpcLocationMarker(state);
    if (currentMarker === null
      || currentMarker.id !== state.npcLocationMarker.id
      || currentMarker.spaceId !== state.npcLocationMarker.spaceId
      || currentMarker.playerControlled !== state.npcLocationMarker.playerControlled
      || currentMarker.systemControlled !== state.npcLocationMarker.systemControlled) {
      resetNpcLocationAction(state);
    }
  }
  state.model.reconcileLiveHead();
  if (state.outlinerDocument !== state.model.document()) {
    context.controller.setWorldDraft(
      `map:${mapId}:${mapDocumentV3Hash(state.model.document())}`,
      state.model.worldOutliner(),
    );
    state.outlinerDocument = state.model.document();
  }
  const conflictRevision = state.model.conflictRevision();
  if (conflictRevision === null) state.dismissedConflictRevision = null;
  syncMapAutoPublish(state, context, mapId);
  state.interaction.setViewport(context.workspaceBounds);
  if (mapId === 'live-island') {
    const document = state.model.document();
    const { camera, viewport } = state.interaction.snapshot();
    context.controller.liveAdapter()?.setMapViewport?.({
      spaceId: TOPSIDE_SPACE_ID,
      mapWidthTiles: document.width,
      mapHeightTiles: document.height,
      cameraX: camera.x,
      cameraY: camera.y,
      zoom: camera.zoom,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
    });
  }
  const parts: MapCanvasParts = { kit: {} };
  parts.kit.overlays = kit.stack({ width: 'grow', height: 'grow' });
  state.interaction.setLiveObjectDragHandler({
    canDrag: (marker) => marker.ownership === 'world'
      && marker.mapMaterialized !== true
      && !state.runtimeObjectCommitting
      && currentRuntimeObjectAvailability(state, context, mapId, marker).allowed,
    onDrop: (marker, target) => {
      if (!currentRuntimeObjectAvailability(state, context, mapId, marker).allowed) return;
      resetLiveSpawn(state);
      state.resizeMode = false;
      cancelMapResize(state);
      resetRuntimeObjectAction(state);
      state.runtimeObjectMarker = marker;
      requestRuntimeObjectPreview(state, context, mapId, {
        operation: 'move_entity', tileX: target.tileX, tileY: target.tileY,
      }, target);
    },
  });
  appendLeftDrawer(state, context, parts, mapId);
  appendRightDrawer(state, context, parts);
  appendWorldOverlayControls(state, context, parts);
  appendAnchorAnnotation(state, context, parts);
  const showConflict = conflictRevision !== null
    && state.dismissedConflictRevision !== conflictRevision
    && !state.liveSpawnCommitting
    && !state.runtimeObjectCommitting
    && !state.npcLocationCommitting
    && !state.schemaActionCommitting;
  if (showConflict) {
    if (state.resizeMode || state.resizeImpact !== null) cancelMapResize(state);
    if (state.liveSpawnMode || state.liveSpawnPreviewing || state.liveSpawnTarget !== null) {
      resetLiveSpawn(state);
    }
    if (state.runtimeObjectMarker !== null || state.runtimeObjectPreviewing) {
      resetRuntimeObjectAction(state);
    }
    if (state.npcLocationMarker !== null || state.npcLocationPreviewing) {
      resetNpcLocationAction(state);
    }
    if (state.schemaActionField !== null || state.schemaActionPreviewing) {
      resetSchemaInspectorAction(state);
    }
    appendPublishConflictOverlay(state, context, parts, conflictRevision);
  } else {
    appendResizeOverlay(state, context, parts);
    appendLiveSpawnOverlay(state, context, parts);
    appendRuntimeObjectOverlay(state, context, parts);
    appendNpcLocationOverlay(state, context, parts);
    appendSchemaInspectorOverlay(state, context, parts, mapId);
    if (state.publishError !== null) {
      appendMapOverlayPanel(parts, context, 'publish-error', [
        kit.text('Publish failed — your draft is retained', { id: 'map-publish-error-title', maxLines: 2 }),
        kit.text(state.publishError, { id: 'map-publish-error-message', maxLines: 4 }),
        mapOverlayAction('publish-error-retry', 'Retry publish', () => state.autoPublish.requestManual(), {
          disabled: state.model.publishing() || !state.model.dirty(),
        }),
        mapOverlayAction('publish-error-dismiss', 'Dismiss', () => { state.publishError = null; context.invalidate(); }),
      ]);
    }
  }
  if(state.contextMenu){const point=state.contextMenu;const inspection=selectionInspection(state);
    const runtime=selectedRuntimeObjectMarker(state);
    const liveDelete=runtime&&(runtime.entityKind==='placeable'||runtime.entityKind==='chest')&&currentRuntimeObjectAvailability(state,context,mapId,runtime).allowed;
    const canDelete=inspection?.suppression.supported||inspection?.entity?.kind.startsWith('authored_')||liveDelete;
    const menu=kit.menu({id:'map-object-context-menu',anchor:()=>({x:point.x/2,y:point.y/2,width:0,height:0}),width:uiFixed(120),open:true,
      onClose:()=>{state.contextMenu=undefined;context.invalidate();},items:[{id:'delete',label:'Delete',disabled:!canDelete,tone:'danger',onSelect:()=>{
        if(liveDelete){startRuntimeObjectAction(state,context,mapId,'despawn_entity');state.contextMenu=undefined;context.invalidate();return;}
        if(!state.interaction.deleteSelected()&&inspection?.suppression.id)state.model.suppressGenerated(inspection.suppression.id,true);
        state.model.clearSelection();state.contextMenu=undefined;context.invalidate();}}]});parts.kit.overlays?.append(menu);}
  persistSession(state);

  const surface: StudioCanvasToolSurface = { kit: parts.kit, draw: (drawing, shellArt) => {
    state.renderer.draw(
      drawing,
      state.model,
      state.interaction,
      context.controller.gridVisible(),
      shellArt,
    );
    if(state.paletteDrag?.active) {
      const prefab=state.interaction.allObjectChoices().find(value=>value.id===state.paletteDrag!.prefabId);
      const preview=prefab&&prefabPreview(state,context,prefab);
      if(preview)drawPaletteDragGhost(drawing,preview,state.paletteDrag.point);
    }
    drawMapResizePreview(drawing, state.resizeImpact, state.interaction.snapshot());
    drawMapTargets(drawing, state);
  }, input: {
    spaceDragPan: true,
    pointerDown: (input) => {
      state.contextMenu=undefined;
      if (state.panMode && compactMapControls(context) && input.button === 0 && state.resizeImpact === null) {
        return state.interaction.pointerDown(input.point, input.button, true);
      }
      if(input.button===2)state.contextGesture={...input.point,moved:false};
      if (state.editingAnchorId !== null) {
        cancelAnchorLabelEdit(state);
        context.invalidate();
        return true;
      }
      if (state.schemaActionField !== null && !(input.button === 1
        || (input.button === 0 && (input.altKey || input.spaceHeld === true)))) return true;
      if (state.resizeImpact !== null) return true;
      if ((state.npcLocationMoveMode || state.npcLocationPreviewing
        || (state.npcLocationModel?.pending() ?? null) !== null)
        && !(input.button === 1
          || (input.button === 0 && (input.altKey || input.spaceHeld === true)))) {
        return state.npcLocationMoveMode && input.button === 0
          ? requestNpcLocationPreview(state, context, mapId, input.point)
          : true;
      }
      if ((state.runtimeObjectMoveMode || state.runtimeObjectPreviewing
        || (state.runtimeObjectModel?.pending() ?? null) !== null)
        && !(input.button === 1
          || (input.button === 0 && (input.altKey || input.spaceHeld === true)))) {
        return state.runtimeObjectMoveMode && input.button === 0
          ? requestRuntimeObjectMovePreview(state, context, mapId, input.point)
          : true;
      }
      if (state.liveSpawnMode && !(input.button === 1
        || (input.button === 0 && (input.altKey || input.spaceHeld === true)))) {
        return input.button === 0
          ? requestLiveSpawnPreview(state, context, mapId, input.point)
          : true;
      }
      const wasSampling = state.interaction.snapshot().eyedropperActive;
      const consumed = state.interaction.pointerDown(
        input.point,
        input.button,
        input.altKey || input.spaceHeld === true,
        input.shiftKey,
      );
      if (wasSampling && !state.interaction.snapshot().eyedropperActive) {
        state.search.setValue('');
        state.paletteOffset = 0;
      }
      return consumed;
    },
    pointerMove: (input) => {if(state.contextGesture&&Math.hypot(input.point.x-state.contextGesture.x,input.point.y-state.contextGesture.y)>4)state.contextGesture.moved=true;return state.resizeImpact !== null || state.interaction.pointerMove(input.point);},
    pointerUp: () => {const gesture=state.contextGesture;state.contextGesture=undefined;const handled=state.resizeImpact!==null||state.interaction.pointerUp();
      if(gesture&&!gesture.moved&&state.interaction.selectAtPoint(gesture)){state.contextMenu={x:gesture.x,y:gesture.y};context.invalidate();}return handled;},
    pointerCancel: () => {state.contextGesture=undefined;return state.resizeImpact !== null || state.interaction.pointerCancel();},
    wheel: (input) => {
      if (state.selectionRowCount > 0 && pointInside(input.point, state.selectionBounds)) {
        const visibleRows = Math.max(1, Math.floor((state.selectionBounds.height + 2) / 32));
        const direction = input.deltaY < 0 ? -1 : 1;
        const step = Math.max(1, Math.ceil(Math.abs(input.deltaY) / 30));
        state.selectionOffset = Math.max(0, Math.min(Math.max(0, state.selectionRowCount - visibleRows),
          state.selectionOffset + direction * step));
        return true;
      }
      if (pointInside(input.point, state.layerBounds)) {
        const documentLayerCount = state.model.document().layers.length;
        const visibleRows = Math.max(1, Math.floor((state.layerBounds.height + 2) / 42));
        const direction = input.deltaY < 0 ? -1 : 1;
        const step = Math.max(1, Math.ceil(Math.abs(input.deltaY) / 40));
        state.layerOffset = Math.max(0, Math.min(Math.max(0, documentLayerCount - visibleRows),
          state.layerOffset + direction * step));
        return true;
      }
      if (state.leftView !== 'palette' && pointInside(input.point, state.outlinerBounds)) {
        const direction = input.deltaY < 0 ? -1 : 1;
        const step = Math.max(1, Math.ceil(Math.abs(input.deltaY) / 40));
        state.outlinerOffset = Math.max(0, Math.min(
          Math.max(0, state.outlinerRowCount - state.outlinerVisibleRows),
          state.outlinerOffset + direction * step,
        ));
        return true;
      }
      if (pointInside(input.point, state.paletteBounds)) {
        const direction = input.deltaY < 0 ? -1 : 1;
        const step = Math.max(1, Math.ceil(Math.abs(input.deltaY) / 40));
        state.paletteOffset = Math.max(0, Math.min(
          Math.max(0, state.paletteRowCount - state.paletteVisibleRows),
          state.paletteOffset + direction * step,
        ));
        return true;
      }
      if (state.resizeImpact !== null && pointInside(input.point, context.workspaceBounds)) return true;
      return state.interaction.wheel(input.point, input.deltaY);
    },
    keyDown: (input) => {
      if (state.schemaActionField !== null) {
        if (input.key === 'Escape') {
          if (!state.schemaActionCommitting) resetSchemaInspectorAction(state);
          context.invalidate();
        } else if (input.key === 'Enter') {
          if ((state.schemaActionModel?.pending() ?? null) === null) {
            previewSchemaInspectorAction(state, context, mapId);
          } else {
            confirmSchemaInspectorAction(state, context, mapId);
          }
        }
        // The mounted CanvasTextEditor owns ordinary input and this guard
        // prevents map/outliner shortcuts from firing under its focus.
        return true;
      }
      if (state.editingAnchorId !== null) {
        if (input.key === 'Escape') {
          cancelAnchorLabelEdit(state);
          context.invalidate();
        } else if (input.key === 'Enter') commitAnchorLabelEdit(state, context);
        // Text editing owns all keys while mounted. Characters and navigation
        // are normally consumed by CanvasTextEditor before this hook; this
        // guard prevents unhandled shortcuts from mutating the map beneath it.
        return true;
      }
      if (state.liveSpawnMode) {
        if (input.key === 'Escape') {
          if (!state.liveSpawnCommitting) resetLiveSpawn(state);
          context.invalidate();
          return true;
        }
        if (input.key === 'Enter' && (state.liveSpawnModel?.pending() ?? null) !== null) {
          confirmLiveSpawn(state, context);
          return true;
        }
      }
      if (state.runtimeObjectMarker !== null) {
        if (input.key === 'Escape') {
          if (!state.runtimeObjectCommitting) resetRuntimeObjectAction(state);
          context.invalidate();
          return true;
        }
        if (input.key === 'Enter' && (state.runtimeObjectModel?.pending() ?? null) !== null) {
          confirmRuntimeObjectAction(state, context);
          return true;
        }
        if (state.runtimeObjectMoveMode || state.runtimeObjectPreviewing
          || (state.runtimeObjectModel?.pending() ?? null) !== null) return true;
      }
      if (state.npcLocationMarker !== null) {
        if (input.key === 'Escape') {
          if (!state.npcLocationCommitting) resetNpcLocationAction(state);
          context.invalidate();
          return true;
        }
        if (input.key === 'Enter' && (state.npcLocationModel?.pending() ?? null) !== null) {
          confirmNpcLocationAction(state, context);
          return true;
        }
        if (state.npcLocationMoveMode || state.npcLocationPreviewing
          || (state.npcLocationModel?.pending() ?? null) !== null) return true;
      }
      if (state.resizeImpact !== null) {
        if (input.key === 'Escape') {
          cancelMapResize(state);
          context.invalidate();
        } else if (input.key === 'Enter') confirmMapResize(state, context);
        return true;
      }
      if (state.resizeMode && input.key === 'Escape') {
        state.resizeMode = false;
        context.invalidate();
        return true;
      }
      if (state.renamingLayerId !== null && input.key === 'Escape') {
        cancelLayerRename(state);
        return true;
      }
      return state.interaction.keyDown(
        input.key,
        input.ctrlKey || input.metaKey,
        input.shiftKey,
        input.altKey,
      );
    },
  } };
  return Object.freeze({
    ...surface,
    lifecycle: Object.freeze({
      key: stateKey,
      dispose: () => {
        if (!context.controller.releaseToolState(stateKey, state)) return;
        state.disposed = true;
        for (const timer of state.previewRetryTimers.values()) clearTimeout(timer);
        state.previewRetryTimers.clear();
        resetLiveSpawn(state);
        resetRuntimeObjectAction(state);
        resetNpcLocationAction(state);
        resetSchemaInspectorAction(state);
        state.schemaActionModel?.dispose();
        state.autoPublish.dispose();
        persistSession(state);
        state.interaction.dispose();
        state.search.blur();
        state.worldOutlinerSearch.blur();
        state.liveOutlinerSearch.blur();
        state.schemaActionEditor.blur();
        state.layerName.blur();
        cancelAnchorLabelEdit(state);
        state.renderer.dispose();
        state.model.dispose();
      },
    }),
  });
}
