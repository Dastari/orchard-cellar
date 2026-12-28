import { paintFarmCave } from './farm-cave-scene.js';
import { sightCircle } from './exploration.js';
import { roomAmbient } from '@orchard/engine/room-things';
import { windowsLitAt } from '@orchard/engine/window-lights';
import { nightEyesSky } from './explorer-presentation.js';
import { dimmedLight, dimmedSky } from './scene-stage.js';
import { calendarTickForSnapshot } from './content/timing-clock.js';
import {projectPointLightToTerrain} from '@orchard/engine/light-projection';
import {activeHearthLobbyDefinition} from '@orchard/sim';
import {hearthLobbyOutsideDoor} from '@orchard/engine/hearth-lobby-scene';
import { profilePainterProducer } from './painter-producer-profile.js';
import { createGameplayPainter } from './gameplay-painter.js';
import { celestialLightingAtTick, celestialLightingAtCalendar } from '@orchard/engine/celestial-lighting';
import { AUTHORITY_TICK_MS, hasPublishedGround, nightEyesLight, roomPlanForSpace } from '@orchard/sim';
import { visibleWorldBounds, worldPointVisible } from '@orchard/engine/camera';
import { CAMPFIRE_LIGHT_RADIUS_TILES, type PointLight, type RgbColor, type UnifiedLightReceiver } from '@orchard/engine/lighting';
import { terrainLevelsOver } from '@orchard/engine/terrain-cutaway';
import { enqueueRaisedTerrainDepth } from '@orchard/engine/raised-terrain-depth';
import { enqueueMapObjects } from '@orchard/engine/map-object-presentation';
import { underPaintedFall, underPaintedLand } from '@orchard/engine/wall-pictures';
import { seaPaintedAt } from '@orchard/engine/ground-pictures';
import { enqueueWoodPictures } from '@orchard/engine/wood-pictures';
import { receiverColor } from '@orchard/engine/receiver-frame-source';
import { type WindTreeSource } from '@orchard/engine/weather-effects';
import { terrainElevationAtWorldFoot, terrainBaseDatum, terrainMaximumElevation, terrainMinimumElevation, terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation, terrainProjectedElevationAtFoot, terrainProjectedSortOffset, terrainStandingMapY, terrainVisualProjectionRowsPerLevel } from '@orchard/engine/terrain-sampling';
import { type TargetableWorldEntity } from './entity-targeting.js';
import { readReducedMotion } from '@orchard/ui';
import { townBellPicture } from './town-bell.js';
import { standsStill } from './village-saw.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { belowDeckMapY, deckFloorItems, deckShadeItems, pieceHidesWhoIsUp, pieceOnDeck, type DeckView } from '@orchard/engine/deck-view';
import type { PainterLevel } from './painter-level.js';

type Inputs = Pick<GameplayPainterInputs,
  'terrain' | 'cameraX' | 'cameraY' | 'frame' | 'scale' |
  'context' | 'seasonalDynamic' | 'localX' | 'localTerrainContactY' | 'art' |
  'groundCache' | 'viewportWidth' | 'viewportHeight' | 'debugEntitiesHidden' | 'projectedLocalY' | 'farView' |
  'snapshot' | 'topsideMapRecords' | 'celestialPass' | 'activeSpaceDefinition' | 'renderItems' | 'weatherVisualTick' |
  'lightingPreview' | 'renderWeatherTick' | 'skyTick' | 'renderWeather' | 'alpha' | 'reducedMotionPreference'
> & { decks?: DeckView | undefined; localOnDeck?: boolean; sightCrop?: ReturnType<typeof import('./exploration.js').visibleGround>; nightEyes?: number; /** The light of a scene that only this player sees, from 0 to 1. */ brightness?: number; clearStandTiles?: ReadonlySet<string> };

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildPrepareGameplayPainter(input: Inputs) {
  const {
    terrain, cameraX, cameraY, frame, scale,
    context, seasonalDynamic, localX, localTerrainContactY, art,
    groundCache, viewportWidth, viewportHeight, debugEntitiesHidden, projectedLocalY, farView,
    snapshot, topsideMapRecords, celestialPass, activeSpaceDefinition, weatherVisualTick, lightingPreview,
    renderWeatherTick, renderWeather, alpha, decks, reducedMotionPreference,
  } = input;
  let {
    renderItems,
  } = input;
  const baseDatum = terrainBaseDatum(terrain);
  const minElevation = terrainMinimumElevation(terrain);
  const maxElevation = terrainMaximumElevation(terrain);
  const visualProjectionRows = terrainVisualProjectionRowsPerLevel(terrain);
  const minProjection = (minElevation - baseDatum) * visualProjectionRows * 16;
  const maxProjection = (maxElevation - baseDatum) * visualProjectionRows * 16;
  const terrainProjectionMargin = Math.max(
    Math.abs(maxProjection),
    Math.abs(minProjection),
  );
  // Limit candidate searches only. Draw commands keep the real camera origin
  // so the same item never jumps when the sight edge begins to enter view.
  const crop = input.sightCrop;
  const left = cameraX + (crop?.left ?? 0) / scale;
  const top = cameraY + (crop?.top ?? 0) / scale;
  const width = crop?.width ?? frame.layout.width;
  const height = crop?.height ?? frame.layout.height;
  const visible = visibleWorldBounds(left, top, width, height, scale, Math.max(64, terrainProjectionMargin));
  const lightVisible = visibleWorldBounds(left, top, width, height, scale, (CAMPFIRE_LIGHT_RADIUS_TILES + 1) * 16);
  // All non-ground world art (players, trees, items, future buildings/props/NPCs)
  // must enter this queue so weather and later depth layers cannot bypass it.
  const projectionAt = (worldX: number, worldFootY: number): number => (
    terrainProjectedDepthAtFoot(terrain, worldX, worldFootY)
  );
  const projectedWorldY = (worldX: number, worldFootY: number): number => (
    worldFootY - projectionAt(worldX, worldFootY)
  );
  let drawWorldReceiver: (footX: number, footY: number, draw: () => void, face?: UnifiedLightReceiver) => void = (_x, _y, draw) => draw();
  const projectTargetable = (
    entity: TargetableWorldEntity,
    worldX: number,
    worldFootY: number,
  ): TargetableWorldEntity => ({
    ...entity,
    y: entity.y - projectionAt(worldX, worldFootY),
  });
  let drawDeckReceiver = drawWorldReceiver;
  const { worldDepthItems, movingCelestialCasters, enqueueWorldDepth, enqueueOnDeck } = createGameplayPainter({
    terrain, decks, drawDeckReceiver: (x, y, draw, face) => drawDeckReceiver(x, y, draw, face), context, scale, seasonalDynamic, projectionAt,
    projectionFromElevation: (elevation) => terrainProjectedDepthForElevation(terrain, elevation),
    // Preserve the original late-bound receiver closure, assigned below.
    drawWorldReceiver: (x, y, draw, face) => drawWorldReceiver(x, y, draw, face),
  });
  // The ground under the player's own feet.
  const ownGround = decks !== undefined && input.localOnDeck === true ? decks.terrain : terrain;
  const localCutawayElevation = terrainProjectedElevationAtFoot(
    ownGround,
    localX,
    localTerrainContactY,
  );
  const visibleCircle = crop !== undefined ? sightCircle(localX, projectedLocalY, scale) : undefined;
  const lightTerrain = (x: number, y: number, level: number, face: 'flat' | 'south', draw: () => void): void => {
    if (seasonalDynamic) celestialPass.renderer!.drawReceiver(context, x, y, level, face, draw);
    else draw();
  };
  enqueueRaisedTerrainDepth(
    worldDepthItems,
    context,
    art,
    terrain,
    groundCache,
    cameraX,
    cameraY,
    scale,
    viewportWidth,
    viewportHeight,
    debugEntitiesHidden || farView === true ? undefined : {
      worldX: localX,
      projectedFootY: projectedLocalY,
      layers: terrainLevelsOver(terrain, localX, projectedLocalY, Math.ceil(Math.max(0, localCutawayElevation - 0.001))),
      depth: {
        footY: projectedLocalY,
        mapY: (decks === undefined || ownGround !== terrain ? undefined : belowDeckMapY(decks, terrain, localX, projectedLocalY + projectionAt(localX, localTerrainContactY), false))
          ?? terrainStandingMapY(ownGround, localX, projectedLocalY + terrainProjectedDepthAtFoot(ownGround, localX, localTerrainContactY), localTerrainContactY),
        depthOffset: terrainProjectedSortOffset(localCutawayElevation),
        elevationLayer: Math.ceil(Math.max(0, localCutawayElevation - 0.001)),
        depthPhase: 'entity',
        tie: `player:${snapshot.identityHex}`,
      },
    },
    lightTerrain,
    crop ? visibleWorldBounds(left, top, width, height, scale, 0) : undefined,
    visibleCircle,
    input.clearStandTiles,
  );
  enqueueWoodPictures(worldDepthItems, terrain, { context, cameraX, cameraY, scale, visible: visibleWorldBounds(left, top, width, height, scale, 0), circle: visibleCircle,
    light: { ground: (level, draw) => lightTerrain(0, 0, level, 'flat', draw), at: (x, y, level) => { let colour: RgbColor | undefined; lightTerrain(x, y, level, 'south', () => { colour = receiverColor(context); }); return colour; } } });
  if (!debugEntitiesHidden && activeSpaceDefinition.generator === 'delve_lobby') {
    const lobby=activeHearthLobbyDefinition(snapshot.content.registry);
    const door=hearthLobbyOutsideDoor(context,art,cameraX,cameraY,scale,snapshot.content.registry);
    if(lobby!==null&&door!==null)worldDepthItems.push({...door,
      draw:()=>drawWorldReceiver((lobby.points.exit.tileX+.5)*16,
        (lobby.points.exit.tileY+.5)*16,door.draw)});
  }
  if (decks !== undefined) for (const { x, footY, item } of deckShadeItems(decks, terrain, visible, { context, cameraX, cameraY, scale })) enqueueWorldDepth(x, footY, item);
  if (!debugEntitiesHidden && hasPublishedGround(activeSpaceDefinition)) {
    renderItems += enqueueMapObjects(topsideMapRecords, {
      context,
      viewport: frame.layout,
      visibleBounds: visible,
      ...(visibleCircle && { visibleCircle }),
      projectionAt,
      projectionRange: { min: minProjection, max: Math.max(maxProjection, decks?.lift ?? 0) },
      cameraX,
      cameraY,
      scale,
      timeMs: weatherVisualTick * AUTHORITY_TICK_MS,
      calendarTick: input.skyTick ?? calendarTickForSnapshot(snapshot),
      bellPicture: readReducedMotion() || reducedMotionPreference.matches ? null : townBellPicture(performance.now(), calendarTickForSnapshot(snapshot)),
      materializedStreetlamps: true,
      standsStill: standsStill(snapshot),
      contentRegistry: snapshot.content.registry,
      visible: (worldX, worldY) => worldPointVisible(worldX, worldY, visible),
      replaced: (assetName, tileX, tileY, frame) => underPaintedFall(terrain, assetName, tileX, tileY) || underPaintedLand(terrain, assetName, tileX, tileY, frame),
      seaPainted: (tileX, tileY) => seaPaintedAt(terrain, tileX, tileY),
      ...(decks === undefined ? { enqueue: (worldX, worldFootY, item) => enqueueWorldDepth(worldX, worldFootY, item) } : {
        deckLift: (elevation, worldX, worldFootY) => pieceOnDeck(decks, elevation, worldX, worldFootY) ? terrainProjectedDepthForElevation(terrain, elevation) : undefined,
        enqueue: (worldX, worldFootY, item, piece) => {
          if (piece === undefined || !pieceOnDeck(decks, piece.elevation, worldX, worldFootY)) enqueueWorldDepth(worldX, worldFootY, item);
          else {
            const flat = item.depthPhase === 'surface', opens = input.localOnDeck !== true || pieceHidesWhoIsUp(piece, flat, worldFootY, localCutawayElevation);
            for (const { cover, ...part } of flat ? deckFloorItems(decks, terrain, item, piece, worldX, worldFootY, { context, cameraX, cameraY, scale }) : [item]) enqueueOnDeck(worldX, worldFootY, opens && cover !== undefined ? { ...part, cover } : part);
          }
        },
      }),
    });
  }
  const nameplates: Array<{ id?: string; x: number; y: number; name: string; offline?: boolean; own?: boolean; level?: import('./enemy-levels.js').PlateLevel | undefined }> = [];
  const questMarkerAnchors: Array<{ x: number; y: number; kind: 'offer' | 'complete' }> = [];
  const renderedPlayerAnchors = new Map<string, import('./gameplay-residents.js').PlayerAnchor>();
  const targetableEntities: TargetableWorldEntity[] = [];
  const shownFeet = new Map<bigint, import('./health-bars.js').Feet>(), shownPlayers = new Map<string, import('./health-bars.js').ShownPlayer>();
  const pointLights: PointLight[] = [];
  const projectedLight = (light: PointLight, terrainSampleY?: number,terrainSampleX?:number): PointLight =>
    projectPointLightToTerrain(light,terrain,projectionAt,terrainSampleY,terrainSampleX);
  // Personal sight follows the viewer even with empty hands. A lamp still
  // lights the way for everybody, in both basic and dynamic lighting.
  if (activeSpaceDefinition.caveSeed) {
    if (!debugEntitiesHidden && terrain.delveGround?.farm) {
      paintFarmCave(terrain, context, cameraX, cameraY, scale, lightVisible, enqueueWorldDepth, pointLights);
    }
    pointLights.push(projectedLight({
      worldX: localX, worldY: localTerrainContactY - 5, receiverDirectionWorldY: localTerrainContactY,
      radiusTiles: 3.4, color: { r: 126, g: 126, b: 126 }, profile: 'steady', sight: true,
    }, localTerrainContactY));
  }
  const nightEyes = input.nightEyes ?? 0, brightness = input.brightness ?? 1;
  const outdoorSky = dimmedSky(nightEyesSky(lightingPreview === null
    ? celestialLightingAtTick(input.skyTick ?? renderWeatherTick, renderWeather.cloudCover ?? renderWeather.cloudShadow, (input.skyTick ?? renderWeatherTick) === renderWeatherTick ? alpha : 0)
    : celestialLightingAtCalendar(lightingPreview), nightEyes), brightness);
  const frameAmbient = activeSpaceDefinition.environment === 'outdoor' && activeSpaceDefinition.ambient === 'clock'
    ? outdoorSky.combined
    : dimmedLight(activeSpaceDefinition.ambient === 'clock' ? { r: 255, g: 255, b: 255 } : nightEyesLight(roomAmbient(roomPlanForSpace(snapshot.content.registry, activeSpaceDefinition.spaceId)?.plan, activeSpaceDefinition.ambient, windowsLitAt(input.skyTick ?? calendarTickForSnapshot(snapshot))), nightEyes), brightness);
  const frameSky = activeSpaceDefinition.environment === 'outdoor' && activeSpaceDefinition.ambient === 'clock'
    ? outdoorSky : { ...outdoorSky, diffuse: frameAmbient, combined: frameAmbient,
      sun: { ...outdoorSky.sun, intensity: 0, illumination: { r: 0, g: 0, b: 0 } },
      moon: { ...outdoorSky.moon, intensity: 0, illumination: { r: 0, g: 0, b: 0 } } };
  let receiverLightingDepth = 0;
  const receiverOn = (ground: typeof terrain) => (
    footX: number, footY: number, draw: () => void, face: UnifiedLightReceiver = 'south',
  ): void => {
    if (!seasonalDynamic || receiverLightingDepth > 0) { draw(); return; }
    receiverLightingDepth++;
    try {
      celestialPass.renderer!.drawReceiver(context, footX, footY,
        terrainElevationAtWorldFoot(ground, footX, footY), face, draw);
    } finally { receiverLightingDepth--; }
  };
  const drawSouthFacingReceiver = receiverOn(terrain);
  drawWorldReceiver = drawSouthFacingReceiver;
  drawDeckReceiver = decks === undefined ? drawWorldReceiver : receiverOn(decks.terrain);
  const windTrees: WindTreeSource[] = [];
  // For whoever is on a deck: the same tools over the ground with the decks laid on it.
  const deckDepth = (x: number, y: number): number => terrainProjectedDepthAtFoot(decks!.terrain, x, y);
  const upper: PainterLevel | undefined = decks === undefined ? undefined : {
    projectionAt: deckDepth, projectedWorldY: (x, y) => y - deckDepth(x, y), enqueueWorldDepth: enqueueOnDeck, drawSouthFacingReceiver: drawDeckReceiver,
    projectTargetable: (entity, x, y) => ({ ...entity, y: entity.y - deckDepth(x, y) }),
    projectedLight: (light, sampleY, sampleX) => projectPointLightToTerrain(light, decks.terrain, deckDepth, sampleY, sampleX),
  };
  return { upper, /** The most that any ground is lifted, in native pixels. */ highest: Math.max(0, maxProjection, decks?.lift ?? 0), terrainProjectionMargin, visible, lightVisible, projectionAt, projectedWorldY, projectTargetable, worldDepthItems, movingCelestialCasters, enqueueWorldDepth, nameplates, questMarkerAnchors, renderedPlayerAnchors, targetableEntities, shownFeet, shownPlayers, pointLights, projectedLight, frameAmbient, frameSky, drawSouthFacingReceiver, windTrees, renderItems };
}

export const prepareGameplayPainter = profilePainterProducer('setup', buildPrepareGameplayPainter);
