import { spriteCover, type ActorCover } from '@orchard/engine/player-cover';
import {enqueueHearthArchitectureFeatures} from '@orchard/engine/hearth-architecture-scene';
import {parseHearthArchitectureState} from '@orchard/sim';
import {enqueueHearthInteriorFurniture,hearthInteriorPointLights} from '@orchard/engine/hearth-interior-scene';
import { hearthFurnitureScene, hearthFurnitureShapeForPlaceable, roomPlanForSpace, turnedWheels } from '@orchard/sim';
import { roomPlanSightGround } from '@orchard/sim/sight-field';
import {drawCliffsideEntrance,enqueueHearthLobbyFurniture,hearthLobbyPointLights, delveLobbyLights} from '@orchard/engine/hearth-lobby-scene';
import { authoredSpacePortalPrompt } from './content/portal-interaction.js';
import { profilePainterProducer } from './painter-producer-profile.js';
import { drawLandmarkTransform } from './gameplay-painter-effects.js';
import { HEARTH_DELVE_APPROACH, activeHearthLobbyDefinition, AUTHORITY_HZ, hasPublishedGround, TOPSIDE_SPACE_ID, authoredMapContentPainterTie, CELLAR_ENTRY_TILE, RESIDENCE_BED_TILE, RESIDENCE_BOOKSHELF_TILE, MARLOW_TENT_BOOKSHELF_TILE, homesteadBoundaryTiles, survivalDecorationResource, survivalDecorationBlocksTraversal, runtimeLandmarkPlaceablePlans, fenceJoinMask } from '@orchard/sim';
import { drawAuthoredOverworldObject, drawOverworldPlaceable, drawOverworldPoiDecoration, natureDecorationFrame, overworldPoiDecorationDepthY, pondShimmerFrameAtTick } from '@orchard/engine/overworld-art';
import { terrainElevationAt } from '@orchard/engine/terrain-sampling';
import { worldPointVisible } from '@orchard/engine/camera';
import { TORCH_LIGHT, unifiedDecorationLightReceiver } from '@orchard/engine/lighting';
import { enqueueRoomThings, roomPlanLights } from '@orchard/engine/room-things';
import { enqueueRoomWater } from '@orchard/engine/room-water';
import { calendarTickForSnapshot } from './content/timing-clock.js';
import { isLightEmitterKind, placeablePointLight } from '@orchard/engine/light-sources';
import { litHouseLights, litLandmarkLights, windowHour, windowsLitAt } from '@orchard/engine/window-lights';
import { pieceOnDeck } from '@orchard/engine/deck-view';
import { mapObjectPointLights } from '@orchard/engine/map-object-presentation';
import { homesteadTentPresentationTargets } from './homestead-presentation.js';
import { drawFarmMiniature, drawFarmPlotTile, farmGroundTiles } from './farm-miniature.js';
import { farmPlotGround } from './farm-plot.js';
import { FARM_TENT_ASSET } from './farm-miniature-plan.js';
import { farmPiecePlace } from './farm-neighbours.js';
import { farmPlotTiles } from '@orchard/sim/farm-site';
import type { ContentRegistry } from '@orchard/sim';
import { resolveObjectLight } from '@orchard/sim/behaviour/data-graph';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { placedPosts } from '@orchard/sim/object-bounds';
import { isClockLampAsset } from '@orchard/sim/streetlamp';
import type { GameplayPainterInputs, RuntimeSurvivalDecoration } from './gameplay-painter-inputs.js';

const DECORATION_CELL_PIXELS = 256;
const DECORATION_CELL_BIAS = 0x100000;
const DECORATION_CELL_STRIDE = 0x200000;
function decorationCellKey(cellX: number, cellY: number): number {
  return (cellY + DECORATION_CELL_BIAS) * DECORATION_CELL_STRIDE + (cellX + DECORATION_CELL_BIAS);
}

interface IndexedDecoration {
  readonly order: number;
  readonly decoration: RuntimeSurvivalDecoration;
  readonly x: number;
  readonly y: number;
}
interface DecorationSpatialIndex {
  readonly all: readonly IndexedDecoration[];
  readonly cells: ReadonlyMap<number, readonly IndexedDecoration[]>;
  readonly minCellX: number;
  readonly maxCellX: number;
  readonly minCellY: number;
  readonly maxCellY: number;
}
const decorationSpatialCache = new WeakMap<readonly RuntimeSurvivalDecoration[], DecorationSpatialIndex>();
const suppressionSetCache = new WeakMap<readonly string[], ReadonlySet<string>>();
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const landmarkPlaceableCache = new WeakMap<
  ContentRegistry,
  Map<number, ReadonlyMap<bigint, ReturnType<typeof runtimeLandmarkPlaceablePlans>[number]>>
>();
const homesteadBoundaryCache = new Map<number, readonly {
  readonly tile: ReturnType<typeof homesteadBoundaryTiles>[number];
  readonly x: number;
  readonly y: number;
  readonly fenceMask: number;
}[]>();

function cachedSuppressions(suppressions: readonly string[] | undefined): ReadonlySet<string> {
  if (suppressions === undefined || suppressions.length === 0) return EMPTY_STRING_SET;
  let cached = suppressionSetCache.get(suppressions);
  if (cached === undefined) {
    cached = new Set(suppressions);
    suppressionSetCache.set(suppressions, cached);
  }
  return cached;
}

function cachedLandmarkPlaceables(
  registry: ContentRegistry,
  spaceId: number,
): ReadonlyMap<bigint, ReturnType<typeof runtimeLandmarkPlaceablePlans>[number]> {
  let bySpace = landmarkPlaceableCache.get(registry);
  if (bySpace === undefined) {
    bySpace = new Map();
    landmarkPlaceableCache.set(registry, bySpace);
  }
  let plans = bySpace.get(spaceId);
  if (plans === undefined) {
    plans = new Map(runtimeLandmarkPlaceablePlans(registry)
      .filter(plan => plan.spaceId === spaceId)
      .map(plan => [plan.runtimeId, plan]));
    bySpace.set(spaceId, plans);
  }
  return plans;
}

/** What a decoration can hide somebody with: the picture `drawOverworldPoiDecoration` draws. Fences, crops, the dock and
 * the pond lie at or below the waist. */
const LOW_DECORATION = /^(farm_fence|farm_gate|farm_crop_.*|fisher_dock|fisher_fixed_line|camp_pond)$/u;
function decorationCover(art: Inputs['art'], kind: string, x: number, y: number, variant = 0): ActorCover | undefined {
  if (LOW_DECORATION.test(kind)) return undefined;
  const nature = art.natureDecorations[kind];
  if (nature === undefined || nature.length === 0) return spriteCover(art.poiDecorations[kind], 'base', 0, x, y);
  const asset = nature[variant % nature.length];
  return spriteCover(asset, 'sway', 0, x, y) ?? spriteCover(asset, 'base', 0, x, y);
}

function cachedHomesteadBoundary(sizeTiles: number) {
  let cached = homesteadBoundaryCache.get(sizeTiles);
  if (cached === undefined) {
    const boundary = homesteadBoundaryTiles(sizeTiles);
    const boundaryKeys = new Set(boundary.map((tile) => `${tile.tileX}:${tile.tileY}`));
    cached = boundary.map((tile) => ({
      tile,
      x: tile.tileX * 16 + 8,
      y: (tile.tileY + 1) * 16,
      fenceMask: tile.kind === 'fence'
        ? fenceJoinMask(tile.tileX, tile.tileY, (tileX, tileY) => boundaryKeys.has(`${tileX}:${tileY}`))
        : 0,
    }));
    homesteadBoundaryCache.set(sizeTiles, cached);
  }
  return cached;
}

function visibleDecorations(
  decorations: readonly RuntimeSurvivalDecoration[],
  visible: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
): readonly RuntimeSurvivalDecoration[] {
  if (decorations.length < 64) return decorations;
  let index = decorationSpatialCache.get(decorations);
  if (index === undefined) {
    const all: IndexedDecoration[] = [];
    const cells = new Map<number, IndexedDecoration[]>();
    let minCellX = Number.POSITIVE_INFINITY;
    let maxCellX = Number.NEGATIVE_INFINITY;
    let minCellY = Number.POSITIVE_INFINITY;
    let maxCellY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < decorations.length; i += 1) {
      const decoration = decorations[i]!;
      const x = decoration.tileX * 16 + 8;
      const y = (decoration.tileY + 1) * 16;
      const entry: IndexedDecoration = { order: i, decoration, x, y };
      all.push(entry);
      const cellX = Math.floor(x / DECORATION_CELL_PIXELS);
      const cellY = Math.floor(y / DECORATION_CELL_PIXELS);
      if (cellX < minCellX) minCellX = cellX;
      if (cellX > maxCellX) maxCellX = cellX;
      if (cellY < minCellY) minCellY = cellY;
      if (cellY > maxCellY) maxCellY = cellY;
      const key = decorationCellKey(cellX, cellY);
      let bucket = cells.get(key);
      if (bucket === undefined) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push(entry);
    }
    index = { all, cells, minCellX, maxCellX, minCellY, maxCellY };
    decorationSpatialCache.set(decorations, index);
  }
  const startX = Math.max(index.minCellX, Math.floor(visible.left / DECORATION_CELL_PIXELS));
  const endX = Math.min(index.maxCellX, Math.floor(visible.right / DECORATION_CELL_PIXELS));
  const startY = Math.max(index.minCellY, Math.floor(visible.top / DECORATION_CELL_PIXELS));
  const endY = Math.min(index.maxCellY, Math.floor(visible.bottom / DECORATION_CELL_PIXELS));
  if (startX > endX || startY > endY) return [];
  if (startX === index.minCellX && endX === index.maxCellX
    && startY === index.minCellY && endY === index.maxCellY) return decorations;
  const matched: IndexedDecoration[] = [];
  let ordered = true;
  let lastOrder = -1;
  for (let cellY = startY; cellY <= endY; cellY += 1) {
    for (let cellX = startX; cellX <= endX; cellX += 1) {
      const bucket = index.cells.get(decorationCellKey(cellX, cellY));
      if (bucket === undefined) continue;
      if (bucket[0]!.order < lastOrder) ordered = false;
      for (let i = 0; i < bucket.length; i += 1) matched.push(bucket[i]!);
      lastOrder = bucket[bucket.length - 1]!.order;
    }
  }
  if (!ordered) matched.sort((a, b) => a.order - b.order);
  return matched.map(entry => entry.decoration);
}

type Inputs = Pick<GameplayPainterInputs,
  'collectLights' | 'snapshot' | 'skyTick' | 'terrain' | 'objectPresentations' | 'lightVisible' | 'pointLights' |
  'projectedLight' | 'debugEntitiesHidden' | 'activeSpaceDefinition' | 'homesteadSurroundingDecorations' | 'seed' |
  'topsideDecorations' | 'topsideMapRecords' | 'roomsShown' | 'visible' | 'enqueueWorldDepth' | 'context' | 'art' |
  'cameraX' | 'cameraY' | 'scale' | 'visualTickClock' | 'renderWeather' |
  'frameLightingModel' | 'drawSouthFacingReceiver' | 'renderedPlayerAnchors' | 'farmMiniature' | 'farmPlots' | 'farmPlotPicture' | 'farmNeighbours' | 'farmNeighbourArt' | 'decks' | 'upper'
> & { readonly openCell?: { readonly x: number; readonly y: number } | null };

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildEnqueueGameplayDecorations(input: Inputs): { readonly farmGround: ReadonlySet<string> } {
  const {
    collectLights, snapshot, objectPresentations, lightVisible, pointLights,
    projectedLight, debugEntitiesHidden, activeSpaceDefinition, homesteadSurroundingDecorations, seed,
    topsideDecorations, topsideMapRecords, roomsShown, visible, enqueueWorldDepth, context, art,
    terrain, cameraX, cameraY, scale, visualTickClock, renderWeather,
    frameLightingModel, drawSouthFacingReceiver, farmMiniature, farmPlots = [], farmPlotPicture, farmNeighbours, farmNeighbourArt,
  } = input;
  const calendarTick = input.skyTick ?? calendarTickForSnapshot(snapshot);
  const windowsLit = windowsLitAt(calendarTick), hour = windowHour(calendarTick);
  if(!debugEntitiesHidden&&activeSpaceDefinition.generator==='residence'&&activeSpaceDefinition.residenceArchitectureJson!==undefined){
    const state=parseHearthArchitectureState(activeSpaceDefinition.residenceArchitectureJson);
    if(state)enqueueHearthArchitectureFeatures(context,art,state.cells,cameraX,cameraY,scale,
      ()=>input.renderedPlayerAnchors.values(),enqueueWorldDepth);
  }
  if(!debugEntitiesHidden&&activeSpaceDefinition.generator==='village_interior'){
    enqueueHearthInteriorFurniture(context,art,snapshot.content.registry,activeSpaceDefinition.spaceId,cameraX,cameraY,scale,enqueueWorldDepth,calendarTick);
    if(collectLights)for(const light of hearthInteriorPointLights(activeSpaceDefinition.spaceId,snapshot.content.registry,art,snapshot.clock?.authorityTick??0n)){
      if(worldPointVisible(light.worldX,light.worldY,lightVisible))pointLights.push(projectedLight(light,light.receiverDirectionWorldY));
    }
  }
  if (!debugEntitiesHidden && activeSpaceDefinition.generator === 'room_plan') {
    const registry = snapshot.content.registry, found = roomPlanForSpace(registry, activeSpaceDefinition.spaceId), plan = roomsShown?.plan ?? found?.plan;
    if (plan !== undefined) {
      const door = input.openCell;
      const appeared = !door ? roomsShown?.appeared : (x: number, y: number) => x === door.x && y === door.y ? 0 : roomsShown?.appeared(x, y) ?? 1;
      enqueueRoomThings(registry, plan, { context, cameraX, cameraY, scale, visible, now: performance.now(), night: windowsLit, people: () => input.renderedPlayerAnchors.values(),
        ...(appeared ? { appeared } : {}), enqueue: enqueueWorldDepth });
      if (plan.waters !== undefined || plan.sluices !== undefined) enqueueRoomWater(plan, turnedWheels(registry, snapshot.placeables), { context, cameraX, cameraY, scale, visible, now: performance.now(), enqueue: enqueueWorldDepth });
      // Where one does not look through walls, no lamp shines through them.
      if (collectLights && activeSpaceDefinition.ambient !== 'clock') pointLights.push(...roomPlanLights(plan, activeSpaceDefinition.ambient, windowsLit, found?.sight === 'full' ? roomPlanSightGround(registry, found.plan, found.sizeTiles) : undefined));
    }
  }
  if (!debugEntitiesHidden && activeSpaceDefinition.generator === 'delve_lobby') {
    const tick=snapshot.clock?.authorityTick ?? 0n;
    enqueueHearthLobbyFurniture(context, art, snapshot.content.registry, cameraX, cameraY, scale, enqueueWorldDepth,Number(tick*8n/BigInt(AUTHORITY_HZ)%8n),Number(tick));
    if(collectLights) for(const light of hearthLobbyPointLights(tick,snapshot.content.registry)) {
      if(worldPointVisible(light.worldX,light.worldY,lightVisible))
        pointLights.push(projectedLight({...light,color:{r:255,g:142,b:62}}));
    }
    if(collectLights)for(const light of delveLobbyLights(tick,snapshot.content.registry))
      if(worldPointVisible(light.worldX,light.worldY,lightVisible))pointLights.push(projectedLight(light));
  }
  if (!debugEntitiesHidden && activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID) {
    const { facade, threshold } = HEARTH_DELVE_APPROACH;
    const x = facade.tileX * 16 + 8, y = (facade.tileY + 1) * 16 - 1;
    if (worldPointVisible(x, y, visible)) {
      const registry = snapshot.content.registry;
      const lobby = activeHearthLobbyDefinition(registry);
      if (lobby && snapshot.portals.find((portal) => portal.fromSpace === TOPSIDE_SPACE_ID
        && portal.toSpace === lobby.spaceId && portal.fromTileX === threshold.tileX
        && portal.fromTileY === threshold.tileY && authoredSpacePortalPrompt(registry, portal).prompt !== null)) {
        enqueueWorldDepth(x, y, {
          footY: y, elevationLayer: 1, depthPhase: 'entity', tie: 'hearth-lobby:cliff-entrance',
          // Where the hill reaches as far as the front, its cliff ends one row further south: the front stands at that foot, on the ground before the door.
          draw: () => drawCliffsideEntrance(context, x, terrainElevationAt(terrain, facade.tileX, facade.tileY) > terrainElevationAt(terrain, threshold.tileX, threshold.tileY) ? y + 16 : y, cameraX, cameraY, scale),
        }, (threshold.tileY + 1) * 16 - 1);
      }
    }
  }
  if(collectLights&&!debugEntitiesHidden&&hasPublishedGround(activeSpaceDefinition)){
    for(const light of mapObjectPointLights(topsideMapRecords,snapshot.content.registry,snapshot.clock?.authorityTick??0n,true,visible,calendarTick)){
      if(worldPointVisible(light.worldX,light.worldY,{left:visible.left-light.radiusTiles*16,right:visible.right+light.radiusTiles*16,top:visible.top-light.radiusTiles*16,bottom:visible.bottom+light.radiusTiles*16})){
        // A lamp on a deck shines from there: its own foot says so, the wall it hangs on stands before the deck or behind it.
        const{stands,terrainContactX}=light,up=stands!==undefined&&input.decks!==undefined&&pieceOnDeck(input.decks,stands.elevation,terrainContactX,stands.footY)?input.upper:undefined;
        pointLights.push(up!==undefined?up.projectedLight(light,stands!.footY,terrainContactX)
          :projectedLight(light,light.receiverDirectionWorldY,terrainContactX));
      }
    }
  }
  // Only emitting furniture needs the support graph. Keep it local to this
  // frame so moving or detaching a lamp immediately changes its light.
  let furnitureScene: ReturnType<typeof hearthFurnitureScene> | undefined;
  if (collectLights) for (const placeable of snapshot.placeables) {
    if (placeable.carriedBy !== undefined) continue;
    const coarseX = placeable.tileX * 16 + 8;
    const coarseY = (placeable.tileY + 1) * 16;
    // Attached tabletop lamps stay on their parent's footprint (within a few
    // tiles), so a 128px margin preserves every light contributor while skipping
    // distant placeables before presentation resolution.
    if (coarseX < lightVisible.left - 128 || coarseX > lightVisible.right + 128
      || coarseY < lightVisible.top - 128 || coarseY > lightVisible.bottom + 128) continue;
    const presentation = objectPresentations.resolve(snapshot.content, placeable);
    let light = presentation.authored
      ? presentation.light === null ? null
        : placeablePointLight(placeable, snapshot.clock?.authorityTick ?? 0n, presentation.light)
      : placeablePointLight(placeable, snapshot.clock?.authorityTick ?? 0n);
    const posts = presentation.sprite === null || !windowsLit ? [] : placedPosts(snapshot.content.registry, placeableObjectDefinition(snapshot.content.registry, placeable), placeable.tileX, placeable.tileY);
    for (const [index, { definition, tileX, tileY }] of posts.entries()) {
      // The lamps on the piers of a gate burn by the clock, as they do on the map.
      const lamp = definition.components.light, asset = definition.components.sprite?.asset;
      const glow = lamp === undefined || asset === undefined || !isClockLampAsset(asset) ? null
        : placeablePointLight({ id: placeable.id + BigInt(index), kind: placeable.kind, tileX, tileY }, snapshot.clock?.authorityTick ?? 0n, resolveObjectLight(lamp, { lit: true }));
      if (glow !== null && worldPointVisible(glow.worldX, glow.worldY, lightVisible)) pointLights.push(projectedLight(glow));
    }
    if (light === null) {
      for (const glow of litHouseLights(presentation.sprite?.asset?.name, coarseX, coarseY, hour, false, calendarTick)) pointLights.push(projectedLight(glow, coarseY));
      continue;
    }
    let contactY: number | undefined;
    if (hearthFurnitureShapeForPlaceable(snapshot.content.registry, placeable) !== null) {
      furnitureScene ??= hearthFurnitureScene(snapshot.content.registry, snapshot.placeables);
      const furniture = furnitureScene.get(placeable.id.toString());
      if (!furniture) continue;
      const parent = snapshot.placeables.get(BigInt(furniture.rootId));
      const parentPresentation = parent ? objectPresentations.resolve(snapshot.content, parent) : null;
      if (!parentPresentation?.stateJsonValid || !parentPresentation.sprite?.asset) continue;
      if (!presentation.stateJsonValid || !presentation.sprite?.asset) continue;
      contactY = furniture.contact.y;
      light = { ...light, worldX: furniture.anchor.x,
        worldY: light.worldY + furniture.anchor.y - (placeable.tileY + 1) * 16,
        receiverDirectionWorldY: contactY };
    }
    if (worldPointVisible(light.worldX, light.worldY, lightVisible)) {
      // The approved cave torch uses the torch palette. Increase radiance
      // within its normal reach, keeping the other rooms' flame colour.
      const placed = light.profile !== 'flame' ? light : activeSpaceDefinition.caveSeed
        ? { ...light, color: TORCH_LIGHT, intensityPerMille: 1450 }
        : { ...light, color: { r: 255, g: 142, b: 62 } };
      pointLights.push(projectedLight(placed, contactY));
    }
  }
  const markers = debugEntitiesHidden ? [] : homesteadTentPresentationTargets(activeSpaceDefinition, snapshot.homesteads)
    .filter(({ tileX, tileY }) => worldPointVisible(tileX * 16 + 8, (tileY + 1) * 16, visible))
    .map(target => ({ ...target, farm: target.interior ? null : farmMiniature(target.spaceId) }));
  const farmGround = farmPlotGround(farmPlots.map(({ plot }) => plot), farmGroundTiles(markers));
  if (!debugEntitiesHidden && (hasPublishedGround(activeSpaceDefinition)
    || activeSpaceDefinition.generator === 'homestead')) {
    const authoredMapDocument = hasPublishedGround(activeSpaceDefinition) ? topsideMapRecords : null;
    const decorations: readonly RuntimeSurvivalDecoration[] = activeSpaceDefinition.generator === 'homestead'
      ? homesteadSurroundingDecorations(seed) : topsideDecorations(snapshot, seed);
    const generatedSuppressions = hasPublishedGround(activeSpaceDefinition)
      ? cachedSuppressions(topsideMapRecords?.generatedSuppressions)
      : EMPTY_STRING_SET;
    const landmarkPlaceables = cachedLandmarkPlaceables(snapshot.content.registry, activeSpaceDefinition.spaceId);
    for (const decoration of visibleDecorations(decorations, visible)) {
    const decorationX = decoration.tileX * 16 + 8;
    const decorationY = (decoration.tileY + 1) * 16;
    if (!worldPointVisible(decorationX, decorationY, visible)) continue;
    if (generatedSuppressions.has(String(decoration.id))
      || generatedSuppressions.has(`decoration-${decoration.id}`)
      || generatedSuppressions.has(`decoration:${decoration.id}`)) continue;
    if (farmGround.size > 0 && decoration.landmark === undefined && farmGround.has(`${decoration.tileX}:${decoration.tileY}`)) continue;
    const placeablePlan = landmarkPlaceables.get(BigInt(decoration.id));
    if (placeablePlan !== undefined && placeablePlan.tileX === decoration.tileX
      && placeablePlan.tileY === decoration.tileY) continue;
    if (activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID
      && survivalDecorationResource(decoration, snapshot.content.registry) !== null) continue;
    if (collectLights && !decoration.landmark?.quarterTurns) {
      for (const glow of litLandmarkLights(decoration.kind, decorationX, decorationY, hour, decoration.landmark?.flipX, calendarTick)) {
        pointLights.push(projectedLight(glow, decorationY));
      }
    }
    enqueueWorldDepth(decorationX, decorationY, {
      footY: overworldPoiDecorationDepthY(decoration.kind, decorationY),
      tie: decoration.landmark === undefined
        ? `decoration:${decoration.id}`
        : authoredMapDocument === null
          ? `landmark:${decoration.landmark.id}`
          : authoredMapContentPainterTie(
            authoredMapDocument,
            decoration.landmark.layer,
            'landmark',
            decoration.landmark.id,
          ),
      cover: () => decorationCover(art, decoration.kind, decorationX, decorationY, decoration.variant),
      draw: () => {
        const drawRawDecoration = (): void => drawOverworldPoiDecoration(
          context,
          art,
          decoration.kind,
          decorationX,
          decorationY,
          cameraX,
          cameraY,
          scale,
          decoration.variant,
          natureDecorationFrame(
            decoration.kind,
            visualTickClock.renderTick,
            decoration.animationOffset,
            renderWeather.wind,
          ),
          true,
          frameLightingModel === 'unified' && decoration.kind === 'camp_pond'
            ? pondShimmerFrameAtTick(visualTickClock.renderTick)
            : null,
          hour,
        );
        const drawDecoration = (): void => {
          const landmark = decoration.landmark;
          if (landmark === undefined) {
            drawRawDecoration();
            return;
          }
          const screenX = Math.round((decorationX - cameraX) * scale);
          const screenY = Math.round((decorationY - cameraY) * scale);
          drawLandmarkTransform(context, landmark, screenX, screenY, drawRawDecoration);
        };
        if (frameLightingModel !== 'unified' && (survivalDecorationBlocksTraversal(
          decoration.kind, 'ground', snapshot.content.registry,
        )
          && decoration.kind !== 'camp_pond' && !isLightEmitterKind(decoration.kind))) {
          drawSouthFacingReceiver(decorationX, decorationY, drawDecoration);
        } else {
          drawDecoration();
        }
      },
    }, decorationY, unifiedDecorationLightReceiver(decoration.kind));
    }
  }
  // A farm on the land lies on the ground, each of its tiles at its own height, so that everybody walks over it.
  if (!debugEntitiesHidden) for (const target of farmPlots) {
    const { plot, spaceId } = target, tiles = farmPlotTiles(plot);
    if (!tiles.some(({ tileX, tileY }) => worldPointVisible(tileX * 16 + 8, (tileY + 1) * 16, visible))) continue;
    const picture = farmPlotPicture?.(target) ?? null;
    if (picture === null) continue;
    tiles.forEach(({ tileX, tileY }, n) => {
      if (picture.filled.has(n)) enqueueWorldDepth(tileX * 16 + 8, (tileY + 1) * 16, { footY: (tileY + 1) * 16, tie: `farm-plot:${spaceId}:${n}`, depthPhase: 'surface',
        draw: () => drawFarmPlotTile(context, picture, n, tileX * 16, tileY * 16, cameraX, cameraY, scale) });
    });
    if (collectLights) for (const { tile, x, y } of picture.lamps) {
      const { tileX, tileY } = tiles[tile]!, foot = (tileY + 1) * 16;
      pointLights.push(projectedLight({ worldX: tileX * 16 + x, worldY: tileY * 16 + y, receiverDirectionWorldY: foot, radiusTiles: .8, strengthPerMille: 620, color: { r: 255, g: 178, b: 92 } }, foot, tileX * 16 + 8));
    }
  }
  if (!debugEntitiesHidden && farmNeighbours !== undefined) {
    farmNeighbours.pieces.forEach((piece, n) => {
      const x = piece.x * 16 + 8, foot = (piece.y + 1) * 16;
      if (!worldPointVisible(x, foot, visible)) return;
      enqueueWorldDepth(x, foot, { footY: piece.asset === FARM_TENT_ASSET ? overworldPoiDecorationDepthY('homestead_tent_large', foot) : foot, tie: `farm-next:${n}`, ...(piece.role === 'flat' ? { depthPhase: 'surface' as const } : {}),
        draw: () => {
          const asset = farmNeighbourArt?.(piece.asset) ?? null;
          if (asset === null) return;
          const at = farmPiecePlace(piece, asset), { animations } = asset.metadata;
          const pose = animations[piece.animation] === undefined ? Object.keys(animations)[0] ?? 'base' : piece.animation;
          drawAuthoredOverworldObject(context, asset, pose, piece.frame, at.x, at.y, cameraX, cameraY, scale);
        } }, foot, piece.role === 'flat' ? 'flat' : undefined);
    });
    if (collectLights) for (const { tileX, tileY } of farmNeighbours.lamps) {
      const x = tileX * 16 + 8, foot = (tileY + 1) * 16;
      if (worldPointVisible(x, foot, lightVisible)) pointLights.push(projectedLight({ worldX: x, worldY: foot - 8, receiverDirectionWorldY: foot, radiusTiles: 4, strengthPerMille: 620, color: { r: 255, g: 178, b: 92 } }, foot));
    }
  }
  if (!debugEntitiesHidden) {
    for (const target of markers) {
      const { tileX, tileY, interior, farm } = target;
      const x = tileX * 16 + 8;
      const y = (tileY + 1) * 16;
      if (farm !== null) {
        enqueueWorldDepth(x, y, {
          // A picture on the ground: whoever walks over it is seen on it, from its upper edge on.
          footY: y + farm.top,
          tie: `homestead:${target.spaceId}`,
          draw: () => drawFarmMiniature(context, farm, x, y, cameraX, cameraY, scale),
        }, y, 'flat');
        if (collectLights) for (const light of farm.lights) pointLights.push(projectedLight({
          worldX: x + light.x, worldY: y + light.y, receiverDirectionWorldY: y, radiusTiles: .8, strengthPerMille: 620, color: { r: 255, g: 178, b: 92 },
        }));
        continue;
      }
      enqueueWorldDepth(x, y, {
        footY: overworldPoiDecorationDepthY(
          interior ? 'homestead_tent_large' : 'homestead_tent_marker',
          y,
        ),
        tie: `homestead:${target.spaceId}`,
        cover: () => decorationCover(art, interior ? 'homestead_tent_large' : 'homestead_tent_marker', x, y),
        draw: () => drawOverworldPoiDecoration(
          context, art, interior ? 'homestead_tent_large' : 'homestead_tent_marker',
          x, y, cameraX, cameraY, scale,
        ),
      });
    }
  }
  if (!debugEntitiesHidden && activeSpaceDefinition.generator === 'homestead') {
    const activeHome = snapshot.homesteads.get(activeSpaceDefinition.spaceId);
    for (const { tile, x, y, fenceMask } of cachedHomesteadBoundary(activeSpaceDefinition.sizeTiles)) {
      if (!worldPointVisible(x, y, visible)) continue;
      enqueueWorldDepth(x, y, {
        footY: y,
        tie: `homestead-boundary:${tile.tileY}:${tile.tileX}`,
        draw: () => drawOverworldPlaceable(
          context, art, tile.kind === 'gate' ? 'fence_gate' : 'fence',
          tile.kind === 'gate' && activeHome?.gateOpen === true,
          fenceMask, 0, x, y, cameraX, cameraY, scale,
        ),
      });
    }
  }
  if (!debugEntitiesHidden && (activeSpaceDefinition.generator === 'residence'
    || activeSpaceDefinition.generator === 'marlow_tent'
    || activeSpaceDefinition.generator === 'cellar')) {
    const decorations = activeSpaceDefinition.generator === 'residence'
      ? [
        { kind: 'residence_door', tileX: 8, tileY: 13 },
        { kind: 'residence_trapdoor', tileX: 11, tileY: 8 },
        { kind: 'residence_bed', ...RESIDENCE_BED_TILE },
        { kind: 'residence_bookshelf', ...RESIDENCE_BOOKSHELF_TILE },
      ]
      : activeSpaceDefinition.generator === 'marlow_tent'
        ? [
          { kind: 'residence_door', tileX: 8, tileY: 13 },
          { kind: 'residence_bed', ...RESIDENCE_BED_TILE },
          { kind: 'residence_bookshelf', ...MARLOW_TENT_BOOKSHELF_TILE },
        ]
        : [
        // The ladder leans on the chamber's north wall. Its foot-anchored
        // three-tile sprite is drawn from the top edge of the entry tile, so it
        // covers the two wall-face rows and the first floor row: the bottom rung
        // rests on the exit tile and the climb prompt is one tile below it.
        { kind: 'cellar_ladder', tileX: CELLAR_ENTRY_TILE.tileX, tileY: CELLAR_ENTRY_TILE.tileY },
        { kind: 'poi_rock_small', tileX: CELLAR_ENTRY_TILE.tileX - 4, tileY: CELLAR_ENTRY_TILE.tileY + 5 },
        { kind: 'poi_rock_small', tileX: CELLAR_ENTRY_TILE.tileX + 5, tileY: CELLAR_ENTRY_TILE.tileY + 17 },
      ];
    for (const decoration of decorations) {
      const x = decoration.tileX * 16 + 8;
      const y = decoration.tileY * 16;
      if (!worldPointVisible(x, y, visible)) continue;
      enqueueWorldDepth(x, y, {
        footY: y,
        tie: `instance-decoration:${decoration.kind}:${decoration.tileX}:${decoration.tileY}`,
        cover: () => decorationCover(art, decoration.kind, x, y),
        draw: () => drawOverworldPoiDecoration(
          context, art, decoration.kind, x, y, cameraX, cameraY, scale,
        ),
      });
    }
  }
  return { farmGround };
}

export const enqueueGameplayDecorations = profilePainterProducer('decorations', buildEnqueueGameplayDecorations);
