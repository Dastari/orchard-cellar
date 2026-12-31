import { standingRules } from '@orchard/sim/local-standing';
import { editorShortcut } from './developer-gate.js';
import type { Game as DeveloperGame } from './developer-mode.js';
import { openCoverRoundPlayer } from '@orchard/engine/player-cover';
import { bowAimFromCursor } from './bow-aim.js';
import { compassMarks, HomeMemory, questGoalPlace, type CompassPlace } from './compass-marks.js';
import { NIGHT_EYES_PERCENT } from '@orchard/sim/explorer-skills';
import { ForestOpening, ForestPaths, forestAllows, forestColor, forestLayers, forestMarker, mappedWood } from './forest-path.js';
import { FieldChart, mapInstruments } from './exploration-map.js';
import { recipeAtGrid } from '@orchard/sim/recipe-ways';
import { isSpyglass, SPYGLASS } from '@orchard/sim/spyglass';
import { Spyglass, spyglassKey } from './spyglass-glass.js';
import { drawRaisedSpyglass, drawSpyglassHealth, SpyglassRing } from './spyglass-ring.js';
import './sea-chart.css';
import { openSeaChart } from './sea-chart.js';
import { SeaChartNews } from './sea-chart-news.js';
import { seaKnown, type SeaKnown } from '@orchard/sim/sea-chart';
import { RegionWalk } from './region-walk.js';
import { rememberLast, rememberRows } from './remember-last.js';
import { ownFighterLevel } from './enemy-levels.js';
import { ownStatuses, statusEffects } from './combat-statuses.js';
import { QUIET_FAILURES, QuietTools } from './quiet-tools.js';
import { joinArrivals, zoneIsDangerous, ZoneWalk } from './zone-walk.js';
import { TOWER_SHELF, worldChunkMapRegions, type MapRegion, VITAL_STEPS } from '@orchard/sim';
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';
import { RoomSight, type RoomsShown } from './room-sight.js';
import { LineOfSight, ShutDoors, type InSight } from './line-of-sight.js';
import { hasPreviewCamera, sightTileBounds } from './exploration-policy.js';
import { UNSEEN_LAND, type Exploration, type Sight, SightProjection, terrainSight, visibleGround, within } from './exploration.js';
import { ExplorationJournal } from './exploration-storage.js';
import { industryHud } from './industry.js';
import { workshopWorldItems } from './workshop-render.js';
import { innServiceDepthItems, loadInnServiceArt } from './inn-service.js';
import { WorkDesk } from './inn-orders.js';
import { nearWillowCart, drawFreight, freightCollision, freightView, willowCartInteractions } from './willow-freight.js';
import { drawResidentPortrait, drawWorldResident, npcLook, residentActivity, residentWords, SpokenRemarks, type PlayerAnchor } from './gameplay-residents.js';
import { seenAt } from './resident-seats.js';
import { dressedAppearance, gearLook, ownDyes, type WardrobeRole } from './gameplay-wardrobe.js';
import { Greetings, personRemark } from './gameplay-people-remarks.js';
import { warmWardrobe } from '@orchard/ui/wardrobe';
import { HoldingMemory } from './gameplay-holding.js';
import { barKeyStep, BarWheel, nextItemSlot, SlotWheel } from './bar-input.js';
import { aimSpell, blinkPoint, castStance, chargingSpell, magicItemPrompt, magicItemRequest, slotRests, SpellCaster, spellBarEntries, spellTargetPrompt } from './spell-bar.js';
import { spellBook, trainedSpellNumbers, type Spell } from '@orchard/sim/spell-book';
import { developerDesk, type SpellBarEntry } from '@orchard/ui';
import { frozenPaths, spellJumpImpactDelayMs, SpellStage } from './spell-stage.js';
import { createForgingQuenchAction } from './forging-quench.js';
import { clientErrorReporter } from './client-error-reporter.js';
import { accountHexOf, campUrl, rememberedHero, rememberPlaying, worldTookOver, type CampArrival } from './camp-session.js';
import { GameFeedback, GameHelm, type GameFeedbackModel, type GameSkillNoticeScope, GameOnlinePlayers, GameVillageBoard, GameFishBook, GameCompany, type OnlinePlayerManagementRequest, GameSceneSkip, GameUiRuntime, UiTextBridge, gameHudFramesTop, loadUiKitArt, setUiFailureReporter, type UiRoundMapMark, GameWorkBoard, type GameHudMenu, GameFieldMap, GameMarketStall, GameMail } from '@orchard/ui/game';
import { RetainedUiPointers, retainedUiClientRect } from './retained-ui-input.js';
import { runtimeProgression, skillLevelForExperience } from '@orchard/sim';
import { cellFlagsWhere } from '@orchard/sim/cell-flags';
import { iceCollision } from '@orchard/sim/spell-ice';
import { movementPlanes, runtimeActorCollision, runtimeTraversalPolicy, traversalSolidGeometry } from '@orchard/sim';


import { readReducedFlashes, readReducedMotion, readShipSteering, readUnhurriedAnswers, timeIsShown, timingLabels, withoutTimeLeft } from '@orchard/ui';
import { drawSceneWords, SceneScreenPainter, sceneScreenPoint } from '@orchard/engine/scene-screen';
import { HUD_SHORTCUTS, touchControlLayout, TOUCH_ACTION_KEY_CODES } from '@orchard/ui';
import type { OverworldUiItemArt, UiRect } from '@orchard/ui';
import { lazyArtStandInReads, warmLazyArt } from '@orchard/engine/lazy-art';
import { GrowthTimingHoverIndex, projectResourceTiming } from './content/growth-timing.js';
import { chaptersInGrimoires, climbTile, grimoireCatalogue, grimoireSpellPagesEnabled, projectTiming, rainForWeatherMode, ropeFoot } from '@orchard/sim';
import { TimingHoverIndex } from './content/timing-hover.js';
import { nearestStation, stationLine, tilesAway } from './content/station-labels.js';
import { cachedProcessorRuntime, projectProcessorTiming, projectStationFire, type ProcessorTimingContext } from './content/processor-timing.js';
import { besideLoan, placeableReach, placeableWorkedAt, runtimeObjectFootprintTiles } from '@orchard/sim';
import { WorldInteractionRegistry } from './world-interactions.js';
import { goesAboard, shipLoading, shownHold } from './ship-loading.js';
import { buildGuidance, buildModePrompt, withWallHint, worldActionPrompt } from './world-action-prompt.js';
import { orchardHarvestPrompt, orchardHasFruit } from './orchard-presentation.js';
import { FruitPicks } from './fruit-picking.js';
import { eggsByNest, farmAnimalPicture, farmYardInteractions } from './farm-animals.js';
import { UnionReminder } from './union-reminder.js';
import { FarmKnocks, farmGateOffer, farmVisitInteractions, FARM_WAY_WORDS, knocksAt } from './farm-visits.js';
import { farmWay, nextFarmWay, type FarmWay } from '@orchard/sim/farm-visits';
import { farmhandInteractions, INSIDE_HUT } from './farmhands.js';
import { plantCareInHand, plantCarePrompt, PLANT_CARE_DONE, treePlantingPrompt, type PlantCare } from './plant-care-prompt.js';
import { isVine, vineOnSlope } from '@orchard/sim/vines';
import { beePace, farmFlowers } from '@orchard/sim/livestock';
import { soilWhisper } from './content/soil-whisper.js';
import { glancingSwingNodes, miningToolNeeded, miningWorkAdvanced, MINING_GLANCE_TICKS } from './mining-feedback.js';
import { ALCHEMY_FAILURES, ammunitionFailures, ANVIL_FAILURES, BENCH_FAILURES, failureToastText, RECIPE_PLACE_FAILURES, SILENT_FAILURES, TRY_FAILURES, type FailureWording } from './failure-wording.js';
import { childAsleep, ITEM_PICKUP_REACH_FIXED, keeperAsleep, NIGHT_PRICE_GRACE_SECONDS, nightDearerPermille, ROGUE_DOOR_REACH_FIXED } from '@orchard/sim';
import { comesToDoor, counterCalls, knockAt, NIGHT_FAILURES, nightDoorNote, type NightView } from './night-shops.js';
import { SignInAgain } from './sign-in-card.js';
import { WorldGate } from './world-gate.js';
import { digGroundAt, type DigGround } from '@orchard/sim';
import { farmingSkillEffects, trainedSkillCapabilities, farmingCropDefinition } from '@orchard/sim';
import { activeHearthEncounterDefinitions } from '@orchard/sim/hearth-encounters';
import { dangerPlaceAt, hearthDangerNotice, policyWithCamps } from '@orchard/sim';
import { runtimeQuestDefinition, type QuestDefinition } from '@orchard/sim';
import { questRunFromRow, questSignOver } from '@orchard/sim/quest-engine';
import { runtimeWorldPolicyBalance } from '@orchard/sim';
import {
  activeSpaceGroundWalkableTiles,
  activeSurvivalLandmarks,
  survivalLandmarkPathTiles,
  repairMaterials,
  runtimeDurabilityDefinition,
  runtimeItemAvatarAction,
  survivalLandmarkRoleReservedAt,
} from '@orchard/sim';
import { authoredResourceVisual, drawFoeMissile } from '@orchard/engine/overworld-art';
import { CombatRegionPolicy, hearthGatheringContentReady, runtimeHearthSupplyCache,
  hearthSupplyCacheInstalled, hearthSupplyCacheApproachClear } from '@orchard/sim';
import { hearthResourceTargetAllowed } from './hearth-resource-targeting.js';
import {HearthConstructionRequest} from './hearth-construction-request.js';
import { lightCasterPainterOrder } from './light-caster-painter-order.js';
import { FightVoices, ownLineFirst, personEnemy, personEnemyLook } from './gameplay-people-fight.js';
import { plantAt } from '@orchard/sim/hiding-places';
import { markedWatchers, ownSign, WatchCalls, WatchMarks } from './watch-marks.js';
import { LOW_WALK_KEY, LowWalkInput } from './low-walk.js';
import { TravelClient, type TravelView } from './travel.js';
import { ClimbingRopes, type ClimbStrength } from './climbing-rope.js';
import { drawWreckTrail, LockBreaking, type BreakingView } from './lock-breaking.js';
import { TOWN_ALARM } from '@orchard/sim';
import { townAlarm } from './town-bell.js';
import { enqueueShelf } from './tower-shelf.js';
import { TOWN_FAILURES, TownLawClient, type TownView } from './town-law.js';
import { PrivateAreas, type AreaView } from './private-areas.js';
import { KitWindowHost, lockKeys } from './town-window.js';
import { GameLockWindow, type GameLockModel } from '@orchard/ui/game';
import { clockMinutesAtDayProgress, paidPrice } from '@orchard/sim';
import { climbingBalance, climbStepCostCenti, throwSteps } from '@orchard/sim/climbing-strength';
import { SOLES } from './travel-stage.js';
import { worldPointVisible } from '@orchard/engine/camera';
import { lodestoneNetwork, lodestoneObstacles } from '@orchard/sim/travel';
import {hearthConstructionToolEdits,hearthConstructionToolFootprint,planHearthArchitectureEdits,EMPTY_HEARTH_ARCHITECTURE_JSON} from '@orchard/sim';
import {facedHearthSeat,isSeat,seatHasRoom} from './hearth-seating.js';
import {hearthInteriorForSpace,hearthInteriorFurnitureObstacles,roomPlanCollisionForSpace,roomPlanForSpace} from '@orchard/sim';
import { PLAYER_HITBOX_FOOT_OFFSET } from '@orchard/sim/movement';
import { FORECAST_TAG, TIME_TAG, roomHasInstrument } from '@orchard/sim/room-clock';
import { hearthFurnitureShapeForPlaceable, hearthFurniturePlacementFromRow, hearthFurnitureCells, hearthFurniturePresentationAnchor,
  hearthFurnitureDefinition,
  hearthFurnitureRevision,
  composeHearthArchitecture,hearthDoorwayWallAttachmentFailure,parseHearthArchitectureState,residencePlayableTile,hearthFurnitureObstacle,
  residenceReservedTiles, RESIDENCE_EXIT_TILE } from '@orchard/sim';
import { furnishingPreview, furnitureAtTile, furniturePickupFailure } from './hearth-furnishing.js';
import { furniturePlacementPlace, furniturePlacementPrompt, furniturePlacementRefusal } from './furniture-placement-guidance.js';
import { FurnitureMoveController } from './furniture-move-controller.js';
import { drawAuthoredOverworldObject, drawOverworldItem } from '@orchard/engine/overworld-art';
import {activeHearthLobbyDefinition,cellarLadderApproachClear,cellarLadderPortal,
  hearthLobbyPortalApproachClear,
  runtimeHearthLobbyDefinition,runtimeSpaceDefinition} from '@orchard/sim';
import {bindAuthoredNpcArt} from '@orchard/engine/authored-npc-art';
import {hearthFerryApproachClear,hearthFerryStandPoint,runtimeHearthFerryNetwork,type HearthFerryDock} from '@orchard/sim';
import { OutdoorRewardsModel } from './outdoor-rewards-model.js';
import {outdoorEnemyPresentation,outdoorWardenDisplayName} from './outdoor-enemy-presentation.js';
import { DefenseHoldInput } from './defense-input.js';
import { targetKind, targetPerson } from './target-kind.js';
import { DelveGate, delveClearRoom, type DelveGateModel } from './delve-gate.js';
import { DELVE_DARK } from '@orchard/engine/delve-ground';
import { delveFixtureTile, delveRoomNow, type DelveFixture } from '@orchard/sim';
import { REMOTE_INTERPOLATION_DELAY_TICKS } from '@orchard/sim/net-timing';
import { KeyedStore } from './net/keyed-store.js';
import { DelveRoomStage, delveFixturePrompt, delveFixturesNear, type DelveRoomScene } from './delve-room.js';
import { delveLobbyRoom } from './delve-lobby.js';
import { DelveSounds } from './delve-sounds.js';
import { delveGroundItems, delveGuardian, delvePlace, delvePlanterItems, shadeAboveRoom, type DelveGroundScene } from './delve-ground.js';
import { roomMap } from './room-map.js';
import { drawSkillGlint, PerfectGuardWatch, powerSwingGlintSize } from './skill-presentation.js';
import { drawFriendHeart, farmLifeInteractions } from './farm-life.js';
import { roomWords } from './room-words.js';
import { COAST_HAZARD_COLOR, coastHazards } from './sailing-presentation.js';
import { DiscoveryWatch, drawEntranceMarker, drawWhisperArrow, minimapEntrancePoint, StandingStill, whisperArrowAlpha } from './explorer-presentation.js';
import { WarningCover } from './warning-cover.js';
import { drawAbilityWarning, drawEnemyPatch, warningOverDark } from '@orchard/engine/ability-telegraph';
import { BossSounds } from './boss-sounds.js';
import { bossStandsHigh, enqueueBossBlows, isBossKind } from './boss-view.js';
import { BossHud, bossPlateOf } from './boss-hud.js';
import { drawBossFace } from '@orchard/engine/boss-art';
import { BossLean, bossLeanTo } from './boss-camera.js';
import { foeMissilesOf } from './foe-moment.js';
import { drawEnemyAttackTelegraph, drawOutdoorSummonMark, drawWardenCrest } from '@orchard/engine/combat-telegraph';
import { type EnemyAttackPattern } from '@orchard/sim';
import { prepareGameplayPainter } from './gameplay-painter-setup.js';
import { enqueueGameplayDecorations } from './gameplay-painter-decorations.js';
import { enqueueGameplayResources, resourceListSelector } from './gameplay-painter-resources.js';
import { enqueueGameplayProjectiles } from './gameplay-painter-projectiles.js';
import { enqueueGameplayPlaceables } from './gameplay-painter-placeables.js';
import { enqueueGameplayNpcs } from './gameplay-painter-npcs.js';
import { escortScreen, SAY_NOTHING, SceneStage } from './scene-stage.js';
import { OwnPictures } from './own-pictures.js';
import { OwnFollowers } from './own-followers.js';
import { drawOwnGlints, drawOwnThing, enqueueOwnShown, ownArtReady, ownFigure, ownShownInteractions } from './gameplay-own-shown.js';
import { spellPageInteractions, WorldSpellPages } from './gameplay-spell-pages.js';
import { FootPuffs, type FootPuffScene, type Walker } from './foot-puffs.js';
import { shroudStepOf } from '@orchard/engine/shroud';
import { enqueueGameplayPlayers } from './gameplay-painter-players.js';
import type { PendingBowProjectile, RuntimeSurvivalDecoration, RenderWorldResource } from './gameplay-painter-inputs.js';
import { gameplayProtocolLighting } from './gameplay-protocol-lighting.js';
import { createGameplayProtocolWorkload } from './gameplay-protocol-workload.js';
import { protocolPondTies } from './render-protocol-ponds.js';
import { gameplayDiagnostics } from './gameplay-diagnostic-snapshot.js';

import { GameplayCelestialPass } from './gameplay-celestial-pass.js';
import { GameplayLightingPresentation, LightingRecovery, renderWithGameplayLightingFallback } from './gameplay-lighting-presentation.js';
import { debugKey } from './debug-keys.js';
import { sortGameplayWorldDepthItems } from './gameplay-painter.js';
import { createGameplayRenderer } from './gameplay-renderer.js';
import { selectedLightEquipRequest } from './selected-item-use.js';
import { setWorldAssetPresentation } from '@orchard/engine/world-asset-presentation';
import { setGroundLightSource } from '@orchard/engine/ground-light-source';

import { withWorldReceiverLight } from '@orchard/engine/receiver-frame-source';
import {
  runtimeObjectCarry,
  runtimeObjectDamageable,
  runtimeObjectDefinition,
  runtimeResourceDefinition,
  runtimeResourceObstacle,
  runtimeResourcePickupPresentation,
  runtimeResourceToolAllowed,
  runtimeSpaceSurfaceDefinition,
  boundaryObstacles, hiveObstacles, homesteadTentObstacles, interiorFixtureObstacles, spaceSurfaceObstacles, standingObjectObstacles,
  runtimeSkillCapabilities,
} from '@orchard/sim';

import { BasicObjectLight } from '@orchard/engine/basic-object-light';
import { LightingQualityState, readLightingQuality, LIGHTING_QUALITY_KEY, type LightingQuality } from '@orchard/engine/lighting-quality';
import { resetSpriteLightMasks } from '@orchard/engine/light-occlusion';
import { ClosingEntityWindows, entityWindowKey, escapeClosesSurface } from './escape-precedence.js';
import { GamepadPaging } from './gamepad-paging.js';
import { benchWorkTerms } from '@orchard/sim/bench-work';
import { HOT_WORK_REACH, metalHeat } from '@orchard/sim/smithing';
import { TradeBenchFactsMemo } from './content/trade-bench-facts.js';
import { KnownRecipesMemo } from './content/known-recipes.js';
import { ammunitionInReach, carriedItemCounts, clientBackpackSlotCapacity, equippedBackpackCapacity, pouchesInReach, reachableCarriedRows } from './backpack-capacity.js';
import { levelBalance, stepWithStatus, zoneAt, type TimingProjection, LANTERN_WATCH_TILES, boatSpeedPermille, industrySkillEffects, movePlayerMounted, sailingSkillEffects, windVectorForMode, caveWhispererTarget, discoveryExperience, explorerSkillEffects, keenSensesEntrances, spaceEntrances, runtimeActivityExperience, cargoAddress, AUTHORITY_TICK_MS, AUTHORITY_HZ, MAIN_HAND_SELECTED_SLOT, selectedSlotCell, compileEquipmentLoadout, itemContainerContentResolver, ACTIVE_EQUIPMENT_SLOT_INDEXES, activeEquipmentSlotAccepts, HUNGER_MAX_CENTI, BASE_BACKPACK_CAPACITY, CHEST_STORAGE_CAPACITY, CROP_WATERING_TICKS, BOW_MAX_CHARGE_MS, BOW_MAX_PROJECTILE_FLIGHT_TICKS, BOW_MAX_TARGET_RANGE_PIXELS, BOW_MIN_TARGET_RANGE_PIXELS, CHEST_INTERACTION_REACH_FIXED, CAMPFIRE_INTERACTION_REACH_FIXED, FIXED_UNITS_PER_PIXEL, INPUT_REFRESH_STEPS, SIM_STEPS_PER_AUTHORITY_TICK, SIM_TICKS_PER_SECOND, SURVIVAL_WORLD_SEED, SURVIVAL_WORLD_VERSION, TILE_SIZE_FIXED, TICKS_PER_DAY, SKILL_TRACKS, TOPSIDE_SPACE_ID, authorityDayProgress, authorityTickAtDayProgress, calendarAtTick, canAdministerWorld, craftingStationWithinReach, runtimeCropDefinition, runtimeCropDefinitionForSeed, cropPlantingRefusal, resourceIsOpen, runtimeResourcePerception, runtimeNpcMount, runtimeNpcDefinition, runtimeObjectIrrigatesTile, runtimeObjectProtectsCropSeasons, cropGrowthAt, affordableBowCharge, bowChargedRangePixels, bowChargeTracerFraction, bowChargeVigourCostCenti, bowDrawProgressMs, bowDrawTimeMs, combatSkillEffects, bowProjectileArcPresentation, bowProjectileOrigin, bowProjectileRangePixels, firstProjectileBlock, bowProjectileTargetOrigin, bowShotForTarget, directionFromAim, directionUnitVector, encodedBowTargetAim, isWindDirectionMode, isWeatherMode, lunarIlluminationAtAuthorityTick, lunarPhaseAtAuthorityTick, homesteadPathTiles, homesteadPortalName, HOMESTEAD_GATE_TILE, HOMESTEAD_TENT_TILE, cellarOreKindAt, runtimeLandmarkCampfirePlans, hearthLobbyFurnitureObstacles, homesteadTentFootprint, homesteadMarkerPlacementTiles, homesteadBoundaryTiles, homesteadPlotBounds, homesteadPlayableTile, runtimeHomesteadBuildDefinition, homesteadBuildDefinitions, homesteadBuildFootprintTiles, instanceSpaceRowFor, isBreakableRockKind, isChoppableTreeKind, isMineableOreKind, miningHitsUntilYield, miningNodeRichnessLabel, mixedNodeStoneChancePercent, miningWorkPerHit, MINING_YIELD_WORK, fishingCastTicks, projectileTraversalCollision, forwardSwingTargetInReach, survivalResourceInitialHealth, survivalResourceObstacle, treeGrowthStageName, isMountWithinReach, runtimeEffectDefinition, runtimeItemContainerSize, runtimeItemDefinition, runtimeItemSalePremium, runtimeObjectContainerSize, runtimeRangedWeaponDefinition, runtimeToolDefinition, runtimeWeaponBaseDamageCenti, runtimeVigourDefinition, runtimeHomesteadUpgradeRank, coinPurseFromBronze, itemActionRejection, isPlayerAppearanceSelection, runtimePlayerAppearanceCatalog, isSkillTrack, runtimePlaceableDefinition, placeableObjectDefinition, questObjectiveProgress, richSoilGrowthTicks, estateVintageTier, runtimeCreatureDefinition, runtimeCreatureIsHuntable, nextWeatherMode, nextWindDirectionMode, weatherVisualState, collisionTileIsBlocked, collisionTileIsBlockedAtPlane, AUTHORITY_TICKS_PER_DAY, shiftAuthorityDay, simTickOfDayAtAuthorityTick, launchBerth, tileTargetInReach, vesselCollision, movePlayerAtSpeedPermille, modifiersForEffects, guildBedAt, guildAttributeModifiers, type GuildMembershipState, DELVE_COURSE_SHARE, nearestTileTarget, normalizedBowAim, playerHitboxBounds, tileTargetIsBlocked, tileTargetWithinFixedReach, tileToolInteractionOrigin, playerInteractionOrigin, resourceToolReachFixed, resourceToolForwardOffsetFixed, toolUsesForwardSwing, resolveStatsWithProfile, runtimeCharacterCombatBalance, resolveSprintAbility, runtimeSprintAbilityDefinition, resolveModifierTarget, sprintVigourCostForSteps, type CollisionMap, type CollisionObstacle, type CraftingStation, type Direction, type MerchantCartLine, type PlayerState, type PlayerAppearanceSelection, type SpaceDefinition, type WeatherMode, type WindDirectionMode, type HomesteadUpgradeMechanic, type MiningNodeClass, type ProcessAdapter, rogueUpgradeDefinition, rogueUpgradeModifiers, SURVIVAL_BIOMES, SURVIVAL_WORLD_SIZE, type GeneratedSurvivalDecoration, settledAppearance, fairWindPercent, type Vec2Fixed, hasPublishedGround, TREASURE_MAP, fishingHour, type FishingHour, FULL_DRAW_MS, rotatedShot, HUNTERS_STRIDE_PERCENT, footPermille, horsePermille, mountedPermille, pacedShip, pathfinderPermille, travelPace, strawRefusal, winterCover } from '@orchard/sim';
import {
  clientSpaceDefinition,
  spacePresentationKey,
} from './content/space-authority.js';
import { objectHasAuthoredTag, objectSecondaryTarget, objectUseMetadata,
  objectUseWithinRadialReach } from './content/object-interaction.js';
import { authoredSpacePortalPrompt } from './content/portal-interaction.js';
import { readPlayerOverhead, writePlayerOverhead } from './player-ui-preferences.js';
import { drawHealthBars, HealthBars, shownNames, wholeHealth, type HealthBar } from './health-bars.js';
import { forecastForSnapshot } from './content/snapshot-forecast.js';
import { calendarTickForSnapshot, cropCalendarOffsetForSnapshot, snapshotTimingClocks } from './content/timing-clock.js';
import { DayLengthLook } from './day-length-look.js';
import { calendarAt, dayMinutesOf, steadyCalendarAt } from '@orchard/sim/calendar-pace';
import { questGoalWords } from './quest-hours.js';
import { activeObjectFrameId, activeObjectFrameState, processJobFrameState, processJobMatchesFrame } from './content/frame-presentation.js';
import { DyeVats, isDyeVats } from './dye-vats.js';
import { WorkbenchCraftingWindow } from './content/workbench-crafting-window.js';
import {
  DEFAULT_WORLD_ZOOM,
  canvasHostViewport,
  canvasSafeAreaInsets,
  easeWorldZoom,
  insetCanvasViewport,
  stepWorldZoom,
  type CanvasViewportInsets,
} from '@orchard/engine/display';
import { changeInterfaceSize, createAutoInterfaceScale, interfaceSizeModel, readInterfaceSize, steppedInterfaceSize, type InterfaceView } from '@orchard/ui/interface-size';
import { createGameplayLoop } from './gameplay-loop.js';
import { WorldUpdateOverlay } from './world-update-overlay.js';
import { WORLD_GAP_GRACE_MS, worldGapPresentation, type ConnectionRecoveryAction, type ConnectionRecoveryState, type WorldGapPresentation } from './world-gap.js';
import { installConnectionLifecycle } from './connection-lifecycle.js';
import { ResourcePerceptionCache, identifiedOreAtWorldPoint } from './resource-perception.js';
import { WorldSource, type WorldSourceCollision } from './world-source.js';
import { topsideDecorationLightCasters, topsideDecorationsFor, topsideMapRecords as topsideMapRecordsFrom, type TopsideMapRecords } from './topside-map-records.js';
import { SpawnReadinessGate, groundSpaceOf, type SpawnReadiness } from './spawn-readiness.js';
import { SeaLine } from './sea-line.js';
import type { ChunkTerrainWindow, TileBounds } from '@orchard/engine/chunk-terrain-window';
import { terrainIndexAt, terrainTileBounds } from '@orchard/engine/terrain-index';
import { WorldTouchInput, type WorldTouchPoint } from './world-touch-input.js';
import { readTouchControlPreferences, writeTouchControlPreferences } from './touch-control-preferences.js';
import { dismissLoadingScreen, openedCamp, setLoadingScreenStage, setLoadingTraveller, worldLoadingStage } from '@orchard/engine/loading-screen';
import { saveGatewayHandoff } from '@orchard/engine/gateway-handoff';
import { isStandaloneWebApp, pwaClient } from './pwa.js';
import {
  fullscreenControlAvailable,
  toggleFullscreenWithEscapeLock,
  type FullscreenControl,
} from './fullscreen.js';
import { titleMusic } from './title-music.js';
import { fillNames, isProtectedPlace, checkSpaceLandAction, isLoan, isCampPiece, runtimeLandRules } from '@orchard/sim';
import { impactGround, spellAccent } from '@orchard/engine/audio/sound-palette';
import { deckSurface, floorOf } from '@orchard/sim';
import { bridgeSurface, footSurface, GameAudioEvents, picksFlower } from './game-audio.js';
import { CombatMusicSignal, EncounterMusic, nearbyThreat, SailingMusicSignal, worldMusicContext } from './music-context.js';
import { beginOidcLogin, localProfilesEnabled, oidcConfigured, onOidcSessionEnded, readOidcSession } from '@orchard/auth';
import type { ChatMessage, PlayerPosition, QuestWorldItem, RogueRoomExit, SpacePortal, WorldChest, WorldCombatTarget, WorldCrop, WorldItem, WorldNpc, WorldPlaceable, WorldProjectile, WorldResource } from '@orchard/world-bindings/types';
import {
  OverworldConnection,
  viewRadiusForViewport,
  type NetworkDirection,
  type OverworldView,
} from './net/overworld-connection.js';
import { AvatarAnimationController, LocalActionPresentation, FrameVisualTickClock, PresentationCorrection, ProjectileSnapshotBuffer, RemoteSnapshotBuffer, RenderTickClock, VisualTickClock, npcSnapshot, presentationAuthorityTick, type SampledProjectile, type SampledRemote } from './net/netcode.js';
import { climbsStill, playerJumpPose } from '@orchard/engine/player-jump';
import { DEFAULT_PLAYER_APPEARANCE, drawOverworldAvatar, drawOverworldPlaceable, drawPlayerHeadPortrait, drawPlayerPaperDoll, drawNpcPortrait, drawUiAsset, loadOverworldArt, type WorldVisualBounds } from '@orchard/engine/overworld-art';
import { cameraAxisOffset, cameraAxisOffsetWithStartPadding } from '@orchard/engine/camera';
import { gameplayAnchorOffset, snapGameplayCamera } from './gameplay-camera.js';
import { clientLiveRowObstacles, createClientCollisionMap } from '@orchard/engine/collision';
import { composeChunkCollisionMaps } from './chunk-collision-composition.js';
import { drawAnimatedTerrain } from '@orchard/engine/animated-terrain';
import { drawFarmSoil, drawInteractionTileReticle, drawInsetGround, farmSoilKey } from '@orchard/engine/farmland';

import { GroundChunkCache } from '@orchard/engine/ground-cache';
import { SeaWaves } from '@orchard/engine/sea-waves';
import { StreamWater } from '@orchard/engine/stream-water';
import { collisionCellIndex } from '@orchard/sim/movement';
import { ShipWater } from '@orchard/engine/ship-water';
import type { ShipPose } from '@orchard/engine/ship-art';
import {
  createLightOcclusionMap,
  createSpriteLightOccluder,
  type LightOcclusionMap,
  type LightTrunkOccluder,
} from '@orchard/engine/light-occlusion';
import { shineLightFields } from '@orchard/engine/light-field';
import { lightingModelFromStoredValue, TileLightmap, type LightingModel } from '@orchard/engine/lighting';
import { isLightEmitterKind } from '@orchard/engine/light-sources';
import { renderMetrics, renderDiagnostics, renderMetricsSnapshot } from './gameplay-render-diagnostics.js';
import { Landing, RainFall, type LandingSpot } from '@orchard/engine/rain-fall';

import { TERRAIN_ARRAY_MAP_OBJECT_SAMPLER } from '@orchard/engine/terrain-array-map-object-sampler';
import { clearMapObjectShadowCaches as clearLiveMapShadowCaches } from '@orchard/engine/map-object-presentation';
import { spaceTerrain, terrainWithCellarExcavations } from '@orchard/engine/space-terrain';
import { homesteadExteriorBiomeAt, homesteadTerrainGenerators, homesteadTreeKindAt } from './homestead-terrain-source.js';
import { mapObjectLightFrameKey, mapObjectLightOccluders } from '@orchard/engine/map-object-presentation';
import { clearedStandScreenTiles } from '@orchard/engine/raised-terrain-depth';
import type { RenderBenchmarkScenarioId } from '@orchard/engine/render-benchmark-scenarios';
import { WeatherEffects, windDirectionLabel } from '@orchard/engine/weather-effects';
import { setWetSkins, WetSkins } from '@orchard/engine/wet-skins';
import { ringHasRoom, splashesAt, WetLand, wetTileAt, type WetPlace } from '@orchard/engine/wet-land';
import { WetTile } from '@orchard/engine/weather-paint';
import { rainLookAt, ShownRain } from '@orchard/sim/rain-look';
import { WorkerWeatherPainter } from './weather-painter.js';
import { drawPixelPanel, drawPixelText, measurePixelText } from '@orchard/ui';
import {
  MAX_WORLD_ZOOM,
  drawSortedWorldDepthQueue,
  worldPassLayout,
} from '@orchard/engine/renderer';
import { cellarExposedWallAt, terrainBiomeAt, cellarWallSourceAtProjectedTile, terrainContactWorldYForPlayer, terrainElevationAt, terrainElevationAtWorldFoot, terrainLyingMapY, terrainMapYOfDrawn, terrainColorAt, terrainBaseDatum, terrainPlaneCollisionCellAt, terrainProjectionStyle, terrainProjectedElevationAtFoot, terrainProjectedDepthAtFoot, terrainProjectedWorldYAtFoot, terrainVisualProjectionRowsPerLevel, type TerrainArray } from '@orchard/engine/terrain-sampling';
import { deckLyingMapY, deckView } from '@orchard/engine/deck-view';
import { deckTileKey } from '@orchard/sim/map-decks';
import { arrivesUp, belowDecks, biomeWalked, footTile, sameLevel, standsUp, type Standing } from '@orchard/sim/deck';
import { levelOf } from './painter-level.js';
import { interpolateFixedPosition, rebaseInterpolationPosition } from './overworld-prediction.js';
import { LocalProjectileTracker } from './local-projectile-flight.js';
import {
  type InteractionCandidate,
} from './interaction-targeting.js';
import { worldPlayerParticipatesInCollision } from './player-presence.js';
import { farmActionPrompt } from './farm-action-prompt.js';
import { questNextPerson } from './quest-next-person.js';
import {
  fishingCastLifecycleRequest,
  fishingReelLifecycleRequest,
  FishingReelGate,
} from './fishing-lifecycle.js';
import { jumpInputSkillAvailable, tileToolInputOutOfReach } from './action-input-preflight.js';
import {
  selectedCellarToolAction,
  selectedContextualWorldToolAction,
  selectedFarmToolAction,
  type SelectedFarmToolMode,
  selectedFishingToolAction,
  selectedChangeAction,
  selectedItemLifecycleAction,
  selectedItemLifecyclePrompt,
  selectedItemSpeaksOfItsTarget,
  selectedItemUseAction,
  selectedItemUsePrompt,
  swingKeyIntent, swingKeyOpensGate,
  selectedWoodcuttingUseWithAction,
} from './selected-item-use.js';
import { worldDetailScale } from '@orchard/engine/world-detail';
import { drawChatAndDeed, FarmDeedGate } from './farm-deed-gate.js';
import { DoorAhead } from './door-ahead.js';
import { enqueueMarketSlates, MARKET_FAILURES, marketInteractions, marketModel, MarketNews, marketSlates, stallHere } from './market-stalls.js';
import { MAIL_FAILURES, besideMailboxAt, Mailboxes, mailboxId, mailInteractions, mailModel, MailNews, mailWaits } from './mail.js';
import { BOARD_FAILURES, besideBoardAt, boardGifts, boardInteractions, boardModel, boardsHere, coinWords, villageTitle } from './village-board.js';
import { RestNews } from './rested.js';
import { TREASURE_FAILURES, TreasureNews, treasureOnlyLooks, treasureSays } from './treasure-map.js';
import { ANGLERS_NOTEBOOK, fishBookRows, FishNews } from './fish-book.js';
import type { Identity } from 'spacetimedb';
import { COMPANY_FAILURES, companyGroups, CompanyNews, type CompanyFacts } from './company.js';
import { homesteadOfRoster, homesteadOfSpace, homesteadRoleOn } from './homestead-members.js';
import { drawFarmStairPreview, FARM_STAIR_ENTRIES, farmStairCounts, farmStairIcon, farmStairOfEntry, farmStairOver, farmStairPreview, farmStairsOf } from './farm-stairs-build.js';
import { FARM_PICTURE_WAIT_MS, FarmArrival, farmPaintHands, FarmPictures, farmPaintWorker } from './farm-pictures.js';
import { hasGrowersNotebook, withGrowersNote } from './growers-note.js';
import { cropStars, farmStars, prunedNow, treeStars, type StarForecast } from '@orchard/sim/stars';
import { farmKindAt, farmLevelAt } from '@orchard/sim/farm-land';
import { drawFarmBuildGrid, FarmSpaceKeeper, type FarmSpace } from './farm-land-space.js';
import { CampPreview, campPackAction, needsCampHint } from './island-camp.js';
import { hungerHint, needsHungerHint } from './hunger-hint.js';
import { SITE_REACH_FIXED } from '@orchard/sim/tile-targeting';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { PITCH_WORDS, type PitchRefusal } from '@orchard/sim';
import { farmPlotRound, drawFarmPlot, FarmDeedPreview, farmDeedWorld, type FarmDeedAim } from './farm-deed-preview.js';
import { BRONZE_PER_GOLD } from '@orchard/sim/commerce';
import { FARM_LAND_OPEN } from '@orchard/sim/farm-land-plots';
import { farmPlotsOf, farmShift, farmUseRefusal, openFarmPlots } from '@orchard/sim/farm-site';
import { FARM_STAIRS } from '@orchard/sim/farm-stairs';
import { FARM_SPACE_SIZE_TILES, isFarmLand } from '@orchard/sim/spaces';
import { FarmMiniatures } from './farm-miniature.js';
import { FarmNeighbourArt, farmNeighbours, NO_FARM_NEIGHBOURS, type FarmNeighbours } from './farm-neighbours.js';
import { clearFarmPlots, farmLandDoor, farmPlotTargets, farmUnder, openFarmPlotCover, type FarmPlotTarget } from './farm-plot.js';
import { homesteadPreviewBlocked, homesteadTentPresentationTargets } from './homestead-presentation.js';

import {
  isInterfaceVisibilityToggle,
  DEFAULT_OVERHEAD,
  isNameplateToggle,
  nextOverheadMode,
  type OverheadMode,
  onlinePlayerIdleMinutes,
  nextHomesteadMemberRole,
  OverworldUi,
  type OverworldUiTargetVitals,
} from '@orchard/ui';
import { HeldLightHint } from './held-light-hint.js';
import { KNOCKED_OUT_WORDS, KnockedOut } from './knocked-out.js';
import { entityTargetAtWorldPoint, sameEntityTarget, targetKey, type SelectedEntityTarget, type TargetableWorldEntity } from './entity-targeting.js';
import { ChatOverlay, type ChatOverlayModel } from '@orchard/ui';
import { parseChatSubmission, sentenceCase, skillTrackName } from '@orchard/ui';
import {
  edgeSpeechAnchor,
  speechBubbleHeadOffset,
  speechBubbleIsRecent,
  type EdgeSpeechAnchor,
} from '@orchard/ui';
import { CharacterNamePrompt, FarmVisitorCard, NoticeCard } from '@orchard/ui';
import { NpcInteractionUi } from '@orchard/ui';
import { TradeUi } from '@orchard/ui';
import { BACKPACK_EQUIPMENT_INDEX, OFF_HAND_EQUIPMENT_INDEX } from '@orchard/ui';
import { nextLightMove, type BlowMove } from '@orchard/sim/blows';
import { blowAction, shieldGuard, specialVolley, weaponBlows, weaponDraw, weaponKindOf, type SeenMove } from '@orchard/sim/weapon-kinds';
import { BlowInput, type BlowBook, WEAPON_ART_KEY } from './blow-input.js';
import { blowSounds, ownHitStop } from './blow-trails.js';
import { OwnNoise } from './noise-sign.js';
import { LureThrows, type LureScene } from './lure-throw.js';
import { OthersHeard, type OtherPlayer } from './others-heard.js';
import { agoWords, QuestTracker, type QuestLogReward, type QuestTrackerEntry } from '@orchard/ui';
import { HomesteadBuildPalette, type HomesteadBuildPaletteModel } from '@orchard/ui';
import type { QuestLogEntry } from '@orchard/ui';
import {
  SkillPointNoticeTracker,
  type SkillPointNotice,
} from '@orchard/ui';
import { TouchControls, type TouchControlAction } from '@orchard/ui';
import {
  facedGatherableResource,
  facedResource,
  facedInteractionTile,
  interactionTileAtProjectedWorldPoint,
  nearbyWorldItem,
  hotbarItemLabel,
  hotbarSlotForCode,
  formatDayTime,
  worldPlacementTileIsBlocked,
} from './survival-ui.js';
import { LiveObjectPresentationCache } from './content/object-presentation.js';
import {
  contentArtRevisionKey,
  createClientContentArtSynchronizer,
} from './content/content-art-sync.js';
import { AuthoredActionArt } from './content/action-art.js';
import { collisionBootstrapReady } from './world-startup-readiness.js';
import { WorldStaticProjectionCache } from './world-static-projection.js';
import { ANCHOR_REFUSALS, SeaNews, ShipHelm, SteeringChoice, glideSeconds, helmHint, helmLine, helmModel, helmRow } from './ship-helm.js';
import { SlantHold } from './slant-hold.js';
import { facingHeading, headingFacing, headingOf, keptOpen, sailingShip, type Ship } from '@orchard/sim/sailing';
import { crewPlaces, crewShip } from '@orchard/sim/sea-passage';
import { BEFORE_CREW, PASSAGE_FAILURES, PassageClock, aboardAt, aloftDepth, crewAboard, balloonSights, ferryLight, ferryPose, passageCrafts, offerRank, passageOffer, type PassageRider } from './passages.js';
import { SeaHaul, drawGullShade, drawSeaSight, seaScene, type SeaScene } from './sea-sights.js';
import { SERPENT, SerpentCalls, SerpentView, ramLine } from './sea-serpent-view.js';
import { SeaVoices } from './sea-sounds.js';
import type { SeaLifeView } from '@orchard/engine/sea-life';
import { SHIP_PARTS, fittedShip, netOut, shipPartOf, sternLight } from '@orchard/sim/ship-parts';
import { foulWeather, sailingWeather, seaOf } from '@orchard/sim/sea-streams';
import { dockTiles, type Shore } from '@orchard/sim/landing';
import { streetlampState } from '@orchard/sim/streetlamp';
import { CART_FAILURES, cartCollision, CartDriver, cartHoldNumber, cartInteractions, CartViews, enqueueCarts } from './horse-carts.js';
import { BOAT_FAILURES, PART_FAILURES, BoatLandings, boatStep, launchRefusal, shipToClimb, type BoatStep } from './boat-landing.js';
import { ShipViews, drawShip, shipArtOf, shipHullOf, type Boat } from './ship-view.js';
import { groundPicturesWanted, seaPicturesWanted, startGroundPictures, startSeaPictures, type PlayerTile } from './terrain-picture-loader.js';

const canvasElement = document.querySelector<HTMLCanvasElement>('#game');
if (canvasElement === null) throw new Error('Missing overworld canvas');
const canvas: HTMLCanvasElement = canvasElement;
const renderer = createGameplayRenderer(canvas);
const inventoryFilterInputElement = document.querySelector<HTMLInputElement>('#inventory-filter');
if (inventoryFilterInputElement === null) throw new Error('Missing inventory filter input');
setLoadingScreenStage({
  title: 'Packing your wagon', detail: 'Loading art, land and windows', progress: 38,
});
// The pictures of the windows and the way to the world do not wait for each other.
const interfacePictures = Promise.all([loadOverworldArt(), loadUiKitArt()]);
const accountSlot = new URLSearchParams(location.search).get('slot') ?? readOidcSession()?.subject ?? 'Farmer';
/** The answer to `worldClientReady` while the interface of one frame is laid out and drawn, or while one move of the mouse is handled: every window asks for it, several times over. */
let frameReady: boolean | undefined;
// Skills and gear are asked for many times in a frame and change once in minutes.
const ranksOfNodes = rememberRows<OverworldView['skillNodes'] extends Iterable<infer Row> ? Row : never, Readonly<Record<string, number>>>(
  rows => Object.fromEntries([...rows].map(({ nodeId, rank }) => [nodeId, rank])));
const farmingEffects = rememberLast(farmingSkillEffects), combatEffects = rememberLast(combatSkillEffects), explorerEffects = rememberLast(explorerSkillEffects);
const sailingEffects = rememberLast(sailingSkillEffects), industryEffects = rememberLast(industrySkillEffects), skillCapabilitiesOf = rememberLast(runtimeSkillCapabilities);
const NO_SKILL_PRIORITY: readonly string[] = [];
const loadoutOf = rememberLast((registry: OverworldView['content']['registry'], inventory: ReturnType<OverworldView['playerCells']['carried']>, selectedSlot: number,
  skillPriority: readonly string[], trainedRanks: Readonly<Record<string, number>>, bowDrawn: boolean) => (
  compileEquipmentLoadout({ registry, inventory, selectedSlot, skillPriority, trainedRanks, bowDrawn })));
const ranksKey = rememberLast((ranks: Readonly<Record<string, number>>) => Object.entries(ranks).sort(([a], [b]) => a.localeCompare(b)).map(([id, rank]) => `${id}=${rank}`).join(':'));
const perceptionOf = rememberLast(runtimeResourcePerception), NO_RANKS: Readonly<Record<string, number>> = {};
let networkDirty = true;
const network = new OverworldConnection(accountSlot, () => { networkDirty = true; });
network.onSentToCamp = () => returnToCamp('elsewhere');
// Without its pictures the game does not open, and nobody may stand in the world behind an error.
const [art, kitArt] = await interfacePictures.catch((error: unknown) => { network.dispose(); throw error; });
// Contained UI failures (a screen that throws in production, BUG-066) reach the audited, rate-limited error telemetry.
setUiFailureReporter((_scope, error) => { clientErrorReporter.capture('error', error); });
const retainedUi = new GameUiRuntime();
setLoadingScreenStage({
  title: 'Sailing to your island', detail: 'Connecting to the shared world', progress: 58,
});
const groundCache = new GroundChunkCache();
const seaWaves = new SeaWaves();
const streamWater = new StreamWater();
const shipWater = new ShipWater();
const lightmap = new TileLightmap();
const atlasPresentation = new GameplayLightingPresentation();
const celestialPass = new GameplayCelestialPass();
let lightingFailure: string | null = null;
const lightingRecovery = new LightingRecovery();
let lightingPreview: { clockHours: number; continuousDay: number; lunarProgress: number; lunarIllumination: number; cloudCover?: number; cameraX?: number; cameraY?: number } | null = null;
function releaseDynamicLighting(): void {
  lightmap.reset(); celestialPass.resetRenderer();
  lightOcclusion = undefined; baseLightOcclusion = undefined; lightOcclusionKey = ''; lightTerrainPrewarmedKey = ''; authoredLightFrameKey = ''; celestialPass.clearStatic();
  worldStaticProjection.releaseLighting(); resetSpriteLightMasks(); clearLiveMapShadowCaches();
}
const rain = new RainFall(art), shownRain = new ShownRain(), weatherPainter = new WorkerWeatherPainter(), wetLand = new WetLand(weatherPainter), wetSkins = new WetSkins(weatherPainter, rain);
/** How much daylight there is, 0 to 1, from the frame before: the wet darkens nothing at night. */
let rainDaylight = 0;
let cachedClearStand: {
  readonly terrain: TerrainArray;
  readonly version: number;
  readonly occupied: readonly { readonly tileX: number; readonly tileY: number }[];
  readonly cleared: ReadonlySet<string> | undefined;
} | null = null;
function clearStandTilesFor(
  terrain: TerrainArray,
  occupied: readonly { readonly tileX: number; readonly tileY: number }[],
): ReadonlySet<string> | undefined {
  if (occupied.length === 0) return undefined;
  if (cachedClearStand?.terrain === terrain && cachedClearStand.version === terrain.version && cachedClearStand.occupied === occupied) {
    return cachedClearStand.cleared;
  }
  const set = clearedStandScreenTiles(terrain, occupied);
  const cleared = set.size === 0 ? undefined : set;
  cachedClearStand = { terrain, version: terrain.version, occupied, cleared };
  return cleared;
}
const weatherEffects = new WeatherEffects(art, weatherPainter.cloudPicture);
const stopLongTaskObserver = import.meta.env.DEV ? renderMetrics.observeLongTasks() : null;
if (import.meta.hot !== undefined && stopLongTaskObserver !== null) {
  import.meta.hot.dispose(stopLongTaskObserver);
}
let latestLightCount = 0;
const worldUpdateOverlay = new WorldUpdateOverlay();
const signInAgain = oidcConfigured && new URLSearchParams(location.search).get('slot') === null ? new SignInAgain({
  canvas, changed: () => openedCamp()?.stage.refresh(), leave: () => { void beginOidcLogin('login'); },
  go: () => network.signedIn(), other: () => { rememberPlaying(false); location.assign('/'); },
}) : undefined;
signInAgain?.know(readOidcSession());
if (signInAgain !== undefined) onOidcSessionEnded(() => { rememberPlaying(false); location.assign('/'); });
const worldGate = new WorldGate({ canvas, renderer, act: activateConnectionRecovery, hero: rememberedHero, version: import.meta.env.VITE_CLIENT_VERSION, signIn: () => signInAgain });
let hasRenderedWorldFrame = false;
/** When the current not-ready gap began, and what stands before the world meanwhile (BUG-040). */
let worldGapStartedAt: number | null = null;
/** What the last frame showed (debug seam for connection-gap acceptance, BUG-062). */
let lastFramePresentation: 'playing' | WorldGapPresentation['kind'] | 'update-prompt' = 'initial-loading';
const audio = titleMusic.claim();
const worldSounds = new GameAudioEvents(event => audio.emit(event), Math.random, () => audio.leaveSpace());
const ownNoise = new OwnNoise();
let ownHeard = { reach: 0, loud: false };
const othersHeard = new OthersHeard((sound, place, space) => worldSounds.at(sound, place, space));
const bossSounds = new BossSounds((sound, place, space) => worldSounds.at(sound, place, space));
void audio.unlock().catch(() => undefined);

const keys = new Set<string>();
const lowWalk = new LowWalkInput();
const touchControls = new TouchControls(kitArt, dispatchTouchControlAction);
touchControls.onSail = direction => { if (!spyglass.looking) shipHelm.tap(direction); };
touchControls.onPadTap = () => lowWalk.toggle();
let touchControlPreferences = readTouchControlPreferences(localStorage);
touchControls.setPreferences(touchControlPreferences);
const worldTouchInput = new WorldTouchInput({
  canAct: () => worldTouchActionAvailable(),
  getZoom: () => worldZoom,
  zoomTo: (zoom) => {
    worldZoom = Math.max(renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16), Math.min(MAX_WORLD_ZOOM, zoom));
    worldZoomTarget = worldZoom;
  },
  aim: (point) => {
    worldPointer = { x: point.x, y: point.y };
    refreshHoveredInteractionTile();
  },
  tap: (point) => {
    dispatchWorldTouchAction(point, false);
    if (bowChargePointerId === point.pointerId) releaseBowShot();
  },
  hold: (point) => dispatchWorldTouchAction(point, true),
  releaseHold: (cancelled) => {
    if (cancelled) cancelBowChargePresentation();
    else if (bowChargeStartedAtMs !== null) releaseBowShot();
  },
});
let connectionInputCleared = false;
const spyglass = new Spyglass(network), spyglassRing = new SpyglassRing();
startSeaPictures(seaPicturesWanted(import.meta.env.VITE_SEA_PICTURES, localStorage));
const picturesWanted = groundPicturesWanted(import.meta.env.VITE_GROUND_PICTURES, localStorage);
/** The land of a farm is painted here, by workers that start with the first farm. */
const farmPictures = new FarmPictures(farmPaintWorker, farmPaintHands(navigator.hardwareConcurrency)), farmArrival = new FarmArrival();
/** Where the player stands on the map with painted ground; set once there is a player and a place. The ground there is loaded first. */
let playerTile: () => PlayerTile | null = () => null;
startGroundPictures(picturesWanted, hash => network.readTerrainPicture(hash), farmPictures, () => playerTile());
function returnToCamp(arrival: CampArrival): void {
  rememberPlaying(false);
  saveGatewayHandoff(canvas);
  location.assign(campUrl(arrival));
}
const developerGame: DeveloperGame = {
    canvas, art: kitArt, worldZoom: () => latestRenderedZoom, connection: network.editorConnection, contentArrival: network.contentRowsArrival, view: () => network.view(),
    ready: () => worldClientReady() && !characterNamePrompt.isActive && !chatOverlay.isOpen
      && !overworldUi.openWindow && (!npcInteractionUi.active || latestSnapshot.ownScene?.tries === true) && !tradeUi.active && !delve.blocking,
    dialogueAt: event => {
      const [x, y] = pointerCanvasPosition(event);
      const target = entityTargetAtWorldPoint(latestCameraX + x / latestRenderedZoom,
        latestCameraY + y / latestRenderedZoom, latestTargetableEntities);
      return target?.kind === 'npc' ? latestSnapshot.merchants.get(target.id)?.dialogueId : undefined;
    },
    suspend: () => { clearConnectionInput(); releaseDefenseHold(); }, tryContent: draft => network.tryContent(draft),
    notice: (words, kind = 'failure') => setToast(words, kind),
};
const developerMode = import.meta.env.DEV && import.meta.env.VITE_DEVELOPER_MODE === 'talk'
  && localProfilesEnabled && location.hostname === '127.0.0.1'
  ? (await import('./developer-mode.js')).installDeveloperMode(developerGame)
  : import.meta.env.PROD ? editorShortcut(developerGame) : null;
if (developerMode && 'open' in developerMode && 'ready' in developerMode) Object.assign(developerDesk, { ready: developerMode.ready, open: developerMode.open });
if (import.meta.hot) import.meta.hot.dispose(() => developerMode?.dispose());
setLoadingTraveller({ hero: rememberedHero(), account: readOidcSession()?.displayName, back: () => returnToCamp('change') });
const industry = industryHud(network, () => {
  // A held key or thumb stick must not keep the owner walking during payroll.
  retainedPointers.cancel();
  releaseDefenseHold();
  keys.clear();
  touchControls.reset();
  worldTouchInput.reset();
  cancelBowChargePresentation();
  clearPointerPresentation();
  network.setMovementIntent('idle', false);
}, () => {
  // On a desktop the menus of the workshop and the railway stand on the player's frame.
  const scale = currentUiScale(), height = innerHeight / scale;
  return (height - gameHudFramesTop(innerWidth / scale, height, overworldUi.twoBars) + 4) * scale;
}, () => { showPredictedInventoryResult(network.sortMenuContainer('backpack'), 'Storage sorted'); }, () => timeKnown);
const instrumentInRoom = (snapshot: OverworldView, tag: typeof TIME_TAG | typeof FORECAST_TAG): boolean => predicted !== null
  && roomHasInstrument(snapshot.content.registry, activeSpaceDefinition, {
    tileX: Math.floor(predicted.position.x / TILE_SIZE_FIXED),
    tileY: Math.floor((predicted.position.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED),
  }, snapshot.placeables, tag);
/** Time, date and the time left on crops and machines are for the wearer of a watch, or whoever is in a room with a
 * clock (UI-D6). Read once in every frame. Clocks stand in houses only, so on open ground it is the watch alone. */
let clockInRoom = false, timeKnown = false;
function readClocks(snapshot: OverworldView): void {
  clockInRoom = instrumentInRoom(snapshot, TIME_TAG);
  timeKnown = timeIsShown({ inventory: snapshot.playerCells.carried(), contentRegistry: snapshot.content.registry, clockInRoom });
}
const timeTold = (timing: TimingProjection): TimingProjection => timeKnown ? timing : withoutTimeLeft(timing);
/** The buttons that a homestead adds to the row of shortcuts. The thumb controls make room for them. */
const workDesk = new WorkDesk(network);
let supperArt: Awaited<ReturnType<typeof loadInnServiceArt>> | undefined, supperArtLoading = false;
function loadSupperArt(): void {
  if (supperArtLoading) return;
  supperArtLoading = true;
  void loadInnServiceArt().then((loaded) => { supperArt = loaded; });
}
let workOpen = false, workSpeaker: string | undefined;
let homesteadMenus: { workshop?: GameHudMenu | undefined; railway?: GameHudMenu | undefined; work?: GameHudMenu | undefined } = industry.menus, addedShortcuts = 0;
function controlPreferences(): typeof touchControlPreferences {
  return addedShortcuts ? { ...touchControlPreferences, shortcuts: HUD_SHORTCUTS + addedShortcuts } : touchControlPreferences;
}
function readHomesteadMenus() {
  homesteadMenus = { ...industry.menus, work: workDesk.offered ? { name: 'Work', open: workOpen } : undefined };
  const added = Object.values(homesteadMenus).filter((menu) => menu !== undefined).length;
  if (added === addedShortcuts) return;
  addedShortcuts = added;
  touchControls.setPreferences(controlPreferences());
}
function canDonateApples() {
  return !touchControlsBlocked() && nearWillowCart(activeSpaceDefinition.spaceId, predicted?.position, worldCollision)
    && freightView(network.willowCart)?.idle === true;
}
function donateToBramble() {
  showResult(network.donateWillowApples(), '2 apples donated - step clear of cart');
}
/** Sends a cast at the pointer, or at the caster for a spell without a target. */
function castSpellAtPointer(spell: Spell): void {
  if (touchControlsBlocked() || industry.targeting || !predicted || !latestSnapshot.clock) return;
  const x = latestCameraX + (worldPointer?.x ?? 0) / latestRenderedZoom;
  const y = latestCameraY + (worldPointer?.y ?? 0) / latestRenderedZoom;
  const target = entityTargetAtWorldPoint(x, y, latestTargetableEntities) ?? selectedEntityTarget;
  const row = liveSpellBook().spells.get(spell);
  if (!row) return;
  if (row.target.kind === 'chosen') return travel.choose(row.spellKind, travelView(latestSnapshot, renderTickClock.renderTick), subject => sendMagic(spell, { x: 0, y: 0, target: 0n, subject }));
  const depth = terrainProjectedDepthAtFoot(ownGround(renderTerrainFor(latestSnapshot)),
    predicted.position.x / FIXED_UNITS_PER_PIXEL, terrainContactWorldYForPlayer(predicted.position.y / FIXED_UNITS_PER_PIXEL));
  const tileX = Math.floor(x / 16), tileY = Math.floor((y + depth) / 16);
  const aim = aimSpell(row, {
    spaceId: activeSpaceDefinition.spaceId,
    point: worldPointer ? { x: Math.round(x * FIXED_UNITS_PER_PIXEL), y: Math.round((y + depth) * FIXED_UNITS_PER_PIXEL) } : null,
    npc: (target?.kind === 'npc' ? latestSnapshot.npcs.get(target.id) : undefined) ?? null,
    player: target?.kind === 'player' ? target.id : null,
    object: row.target.objects === undefined ? null : latestSnapshot.placeables.find(placed => placed.carriedBy === undefined
      && placed.spaceId === activeSpaceDefinition.spaceId && placed.tileX === tileX && placed.tileY === tileY
      && row.target.objects!.includes(placed.kind))?.id ?? null,
  });
  if (typeof aim === 'string') return setToast(aim, 'failure');
  sendMagic(spell, row.spellKind === 'blink' ? { ...aim, ...blinkPoint(predicted.position, aim,
    trainedSpellNumbers(latestSnapshot.content.registry, trainedSkillRanks(latestSnapshot), row).range * FIXED_UNITS_PER_PIXEL) } : aim);
}
function liveSpellBook() { return spellBook(latestSnapshot.content.registry); }
function sendMagic(spell: string, at = { x: 0, y: 0, target: 0n, subject: '' }, done?: () => void): void {
  if (!latestSnapshot.clock) return;
  network.castSpellAt({ spell, observed: latestSnapshot.clock.authorityTick, ...at }).then(done, error => {
    audio.emit(spellAccent(spell, /mana/iu.test(String(error)) ? 'mana' : 'cancel'));
    setFailureToast(error);
  });
}
function ownSpellEntries(snapshot: OverworldView): SpellBarEntry[] {
  const debug = snapshot.survival?.debugBackpackSlots ?? 0, pockets = explorerSkills(snapshot).deepPockets;
  const registry = snapshot.content.registry, carried = snapshot.playerCells.carried();
  const grimoireOn = grimoireSpellPagesEnabled(registry), ownGrimoire = grimoireOn ? network.ownGrimoire() : undefined;
  const grimoire = !grimoireOn || ownGrimoire === undefined ? undefined : (() => {
    const catalogue = grimoireCatalogue(registry);
    const cellsOf = (contents: bigint) => snapshot.filledCells?.get(contents) ?? [];
    const carriedBooks = carried.filter((cell) => cell.container === 'hotbar' || cell.container === 'backpack' || cell.container === 'equipment');
    const carriedChapters = chaptersInGrimoires(registry, carriedBooks, cellsOf);
    const trailsBySpell = new Map([...catalogue.bySpell].map(([spell, entry]) => [
      spell, { trailSlug: entry.trailSlug, chapterItemKind: entry.trail.chapter.slice('item:'.length) },
    ]));
    const stowedChapters = new Map(ownGrimoire.chapterBooks.map(({ chapterKind, bookItemKind }) => [
      chapterKind,
      { bookName: registry.items.get(`item:${bookItemKind}`)?.displayName ?? 'grimoire' },
    ]));
    return { enabled: true, trailsBySpell, boundTrails: new Set(ownGrimoire.boundChapters), carriedChapters, stowedChapters };
  })();
  return spellBarEntries(network.ownSpells(), {
    tick: snapshot.clock?.authorityTick ?? 0n, manaCenti: snapshot.stats?.manaCenti ?? 0,
    trained: trainedSkillCapabilities(registry, trainedSkillRanks(snapshot)), carried,
    pouchGoods: pouchesInReach(registry, carried, snapshot.filledCells, debug, pockets).flatMap(({ goods }) => goods),
    offHand: snapshot.playerCells.get({ container: 'equipment', index: OFF_HAND_EQUIPMENT_INDEX }),
    opened: network.ownSpellCasts(), delve: snapshot.rogueRun !== null, itemName: kind => liveItemLabel(snapshot, kind),
    ...(grimoire === undefined ? {} : { grimoire }),
  }, spellBook(registry));
}
const spellCaster = new SpellCaster({
  cast: castSpellAtPointer, cancel: () => sendMagic('cancel'),
  tell: message => {
    audio.emit(spellAccent('spell', /mana/iu.test(message) ? 'mana' : 'cancel'));
    setToast(message, 'failure');
  },
  entries: () => ownSpellEntries(latestSnapshot),
  charging: () => chargingSpell(network.magicCasts(), latestSnapshot.identityHex),
});
/** One press on a hotbar slot, by key, click or tap: a spell is cast or armed, an item is selected. */
function pressHotbarSlot(slot: number): void {
  const spell = overworldUi.barSpell(slot);
  if (spell === null) selectSlotOptimistically(slot);
  else pressSpell(spell);
}
function pressSpell(spell: Spell): void {
  if (touchControlsBlocked() || industry.targeting) return;
  spellCaster.press(spell);
  if (spellCaster.armed) audio.emit(spellAccent(spell, 'aim'));
}
/** The same on a place of a spell bar. An empty one does nothing: the item in hand stays there. */
function pressSpellSlot(slot: number): void {
  const spell = overworldUi.spellHand.at(slot);
  if (spell !== null) pressSpell(spell);
}
/** F with a primer or a scroll selected reads it. */
function readMagicItem(itemKind: string): boolean {
  const request = magicItemRequest(itemKind, liveSpellBook());
  if (request === null) return false;
  worldSounds.action('read');
  sendMagic(request, undefined, () => {
    if (request === 'learn') {
      worldSounds.action('learn');
      setToast('Spells learned. Find them on your hotbar', 'success', 180);
    }
  });
  return true;
}
/** Topside terrain source: the legacy whole map, or the chunk window in chunk mode `on` (S4c). */
const worldSource = new WorldSource({ store: () => network.chunkTerrainStore, pin: (bounds) => network.setChunkPin(bounds),
  space: () => hasPublishedGround(activeSpaceDefinition) && !arrivesOnTheIsland() ? activeSpaceDefinition : { spaceId: TOPSIDE_SPACE_ID, sizeTiles: SURVIVAL_WORLD_SIZE },
  authorityGate: () => network.chunkAuthorityGate(), failedChunks: () => network.chunkFailedKeys,
  // Static world S4f: a window prepared ahead of the view does its lighting and
  // traversal work over earlier frames; the frame that serves it hits these caches.
  prewarm: [
    ({ window }) => { prepareChunkWindowLight(window); },
    ({ collision }, registry) => {
      if (collision !== undefined) composeChunkCollisionMaps({ registry, collision, liveBase: [], furniture: [], dynamic: [],
        tick: latestSnapshot.clock?.authorityTick ?? 0n, projectile: (ground, water) => worldStaticProjection.projectile(ground, water) });
    },
    // Static world S4e: the elevated decoration casters of the window's records.
    ({ records }, registry) => { if (records !== undefined) topsideDecorationLightCasters(records.decorations, records, registry, activeSpaceDefinition.spaceId); },
  ] });
/** Static world S4f: in chunk mode `on`, movement waits for the terrain around the player. */
const spawnReadiness = new SpawnReadinessGate();
const seaLine = new SeaLine((spaceId, tileX, tileY) => network.prefetchSea(spaceId, tileX, tileY));
const furnitureMoves = new FurnitureMoveController((...args) => network.moveHearthFurniture(...args));
const objectPresentations = new LiveObjectPresentationCache(() => { networkDirty = true; });
const farmMiniatures = new FarmMiniatures();
const farmDeedPreview = new FarmDeedPreview();
/** What the deed in the hand shows in this frame. */
let farmDeedAim: FarmDeedAim | null = null;
/** The ground under farms that show their picture, as the painter found it last. */
let farmGround: ReadonlySet<string> = new Set();
const authoredActionArt = new AuthoredActionArt(() => { networkDirty = true; });
const GENERAL_CHAT_CHANNEL_ID = 1n;
const chatOverlay = new ChatOverlay(
  kitArt,
  (body) => submitChatInput(body),
  (open) => {
    if (!open) return;
    keys.clear();
    network.setDirection('idle');
  },
);

let campHintSeen = false;
let hungerHintSeen = false;
async function submitChatInput(body: string): Promise<void> {
  const line = body.trim().toLowerCase();
  if (line === '/camp help') {
    setToast(fillNames('Find a bench, oven, anvil and furnace outside. Borrow other tools inside during opening hours. The press is in the barn and the cask in {first:npc:marlow}’s tent.', latestSnapshot.content.registry.definitions), 'info', 480);
    return;
  }
  const onlineProfiles = [...latestSnapshot.profiles].filter((profile) => profile.online);
  const command = parseChatSubmission(
    body,
    canAdministerWorld(latestSnapshot.membership?.role),
    onlineProfiles.map((profile) => profile.displayName),
  );
  if (command.kind === 'error') throw new Error(command.message);
  if (command.kind === 'chat') return await network.sendChatMessage(GENERAL_CHAT_CHANNEL_ID, command.body);
  if (command.kind === 'whisper') {
    const recipient = onlineProfiles.find((profile) => (
      profile.displayName.toLocaleLowerCase('en-US') === command.playerName.toLocaleLowerCase('en-US')
    ));
    if (recipient === undefined) throw new Error('Player not found or offline');
    return await network.sendWhisper(recipient.identity, command.body);
  }
  if (command.kind === 'reply') {
    const recipient = latestIncomingWhisper(latestSnapshot);
    if (recipient === null) throw new Error('No incoming whisper to reply to');
    return await network.sendWhisper(recipient.sender, command.body);
  }
  if (command.kind === 'party') {
    const line = [...latestSnapshot.chatChannels].find(({ kind }) => kind === 'party');
    if (line === undefined) throw new Error('You are not in a party');
    return await network.sendChatMessage(line.id, command.body);
  }
  if (command.kind === 'speech') return await network.sendWorldSpeech(command.speechKind, command.body);
  if (command.kind === 'test-scene') return await network.playTestScene();
  throw new Error('Unknown command');
}
const characterNamePrompt = new CharacterNamePrompt(
  kitArt,
  (name) => network.setCharacterName(name),
  (active) => {
    if (!active) return;
    chatOverlay.dismiss();
    keys.clear();
    network.setDirection('idle');
  },
  {
    portrait: (context, rect) => drawPlayerPaperDoll(context, art, dressedPlayer(latestSnapshot.identityHex ?? '', ownAppearanceSelection(latestSnapshot) ?? DEFAULT_PLAYER_APPEARANCE, 'doll'), 'down', rect),
  },
);
let latestSnapshot = network.view();
void warmWardrobe();
function dressedPlayer(playerId: string, appearance: Parameters<typeof dressedAppearance>[2] = latestSnapshot.appearances.get(playerId) ?? DEFAULT_PLAYER_APPEARANCE, role: WardrobeRole = 'doll') {
  return dressedAppearance(latestSnapshot, playerId, appearance, 'empty', true, role);
}
const journal = new ExplorationJournal();
const explorationWorld = JSON.stringify([
  import.meta.env['VITE_SPACETIMEDB_URI'] ?? location.origin,
  import.meta.env['VITE_SPACETIMEDB_DATABASE'] ?? 'orchard-cellar-world',
]);
const sightProjection = new SightProjection();
const forestPaths = new ForestPaths(), forestOpening = new ForestOpening();
window.addEventListener('pagehide', () => journal.flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) journal.flush(); });
let explored: Exploration | undefined;
const regionWalk = new RegionWalk();
const zoneWalk = new ZoneWalk();
/** The names of the land, as the served map carries them; the same list until another map arrives. */
let namedLand: { readonly manifest: WorldChunkManifest; readonly regions: readonly MapRegion[] } | undefined;
function landRegions(): readonly MapRegion[] {
  const manifest = worldSource.servedWindow?.manifest;
  if (manifest !== undefined && namedLand?.manifest !== manifest) namedLand = { manifest, regions: worldChunkMapRegions(manifest) };
  return namedLand?.regions ?? [];
}
/** What the round map gets from the bag (UI-D6). Both work from there; nobody has to hold them. */
function carriedInstruments(snapshot: OverworldView): ReturnType<typeof mapInstruments> {
  return mapInstruments(reachableCarriedRows(snapshot.content.registry,
    snapshot.playerCells.carried(), snapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(snapshot).deepPockets));
}
let chart: { readonly sheet: FieldChart; readonly scope: string } | undefined;
/** The open Sea Chart: a window of its own beside the Field Map. */
let seaSheet: ({ readonly memory: NonNullable<typeof explored>; readonly scope: string } & ReturnType<typeof openSeaChart>) | undefined;
/** The values of the round map's memory that are water: a field map keeps a biome as its number and one. */
const CHART_WATERS: ReadonlySet<number> = new Set(SURVIVAL_BIOMES.flatMap((biome, index) => ['water', 'freshwater', 'waterfall', 'oasis_water'].includes(biome) ? [index + 1] : []));
let seaRead: { readonly marks: OverworldView['ownSeaKnown']; readonly sea: ReturnType<typeof seaHere>; readonly known: SeaKnown } | undefined;
function knownSea(snapshot: OverworldView): SeaKnown {
  const marks = snapshot.ownSeaKnown, sea = seaHere(snapshot);
  if (seaRead?.marks !== marks || seaRead.sea !== sea) seaRead = { marks, sea, known: seaKnown(sea ?? { streams: [] }, marks.filter(({ spaceId }) => spaceId === TOPSIDE_SPACE_ID)) };
  return seaRead.known;
}
const hasSeaChart = (snapshot: OverworldView): boolean => [...reachableCarriedRows(snapshot.content.registry, snapshot.playerCells.carried(), snapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(snapshot).deepPockets)]
  .some(({ itemKind, quantity }) => itemKind === 'sea_chart' && quantity > 0);

/** Opens the Sea Chart for whoever holds it, and with the map key aboard or without a Field Map. */
function readSeaChart(): void {
  if (chart || seaSheet || touchControlsBlocked() || !worldClientReady() || !predicted) return;
  if (!explored || activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID) { setToast('Read your chart outdoors', 'info', 120); return; }
  const memory = explored;
  dropInput();
  seaSheet = { memory, scope: onlinePlayersScope(), ...openSeaChart({
    fonts: art.ui, title: liveItemDefinition(latestSnapshot, 'sea_chart')?.displayName ?? 'Sea Chart', memory, waters: CHART_WATERS, regions: landRegions, known: () => knownSea(latestSnapshot),
    place: () => ({ x: (predicted?.position.x ?? 0) / TILE_SIZE_FIXED, y: (predicted?.position.y ?? 0) / TILE_SIZE_FIXED }),
    marked: () => skillCapabilitiesOf(latestSnapshot.content.registry, trainedSkillRanks(latestSnapshot)).minimapPlayerTracking,
  }, () => { seaSheet = undefined; canvas.focus(); }) };
}
/** Nothing that was pressed or held goes on under an open map. */
function dropInput(): void {
  keys.clear(); releaseDefenseHold(); touchControls.reset(); worldTouchInput.reset(); void cancelBowChargePresentation(); clearPointerPresentation();
}

function readChart() {
  if (chart || seaSheet || touchControlsBlocked() || !worldClientReady() || !predicted) return;
  const { fieldMap } = carriedInstruments(latestSnapshot);
  if ((!fieldMap || sailing(latestSnapshot)) && hasSeaChart(latestSnapshot)) { readSeaChart(); return; }
  if (!fieldMap) {
    setToast('Craft a Field Map at a Workbench', 'info', 150);
    return;
  }
  if (!explored || !hasPublishedGround(activeSpaceDefinition)) {
    setToast('Read your chart outdoors', 'info', 120);
    return;
  }
  dropInput();
  chart = { sheet: new FieldChart(explored, landRegions), scope: onlinePlayersScope() };
  showChart(predicted.position.x / TILE_SIZE_FIXED, predicted.position.y / TILE_SIZE_FIXED);
}
function showChart(x: number, y: number): void {
  const [width, height] = touchControlViewport();
  chartWindow.update(chart?.sheet.model(x, y) ?? null, { width, height, touch: touchControls.available }); retainedUi.reconcile();
}
function closeChart(): void { if (chart) { chart = undefined; showChart(0, 0); } }
function raiseSpyglass(): void {
  keys.clear(); touchControls.reset(); worldTouchInput.reset(); releaseDefenseHold(); void cancelBowChargePresentation();
  showResult(spyglass.raise(predicted?.facing ?? 'down'), null);
}
function lowerSpyglass(): void { keys.clear(); showResult(spyglass.lower(), null); }
let sight: Sight | undefined;
/** Places where rooms stay dark until the player has been in them. */
const roomSight = new RoomSight();
let roomsShown: RoomsShown | undefined;
const lineOfSight = new LineOfSight(), shutDoors = new ShutDoors();
/** What the eye reaches, in a place that hides the rest. */
let eyes: InSight | undefined;
/** The same round the player's own feet, also while they look far away: the minimap stays where they stand. */
let nearSight: Sight | undefined;
function inSight(x: number, y: number) {
  return !sight || within(sight, x / 16, y / 16);
}
// Bind commands to the hull shown in the frame, even if the next snapshot changes mounts before delivery.
let shownCargoId: bigint | undefined, shownCargoBoat: bigint | undefined;
const cargoShown = shownHold();
function inventoryAddress(container: string): string {
  if (container === 'pouch') {
    // An open pouch is named by the slot it lies in.
    const place = overworldUi.openPouchPlace;
    return place === null ? container : `pouch:${place.container}:${place.index}`;
  }
  return container === 'cargo' && shownCargoId !== undefined ? cargoAddress(shownCargoId) : container;
}
function inventoryTarget(target: { readonly container: string; readonly index: number }) {
  return { ...target, container: inventoryAddress(target.container) };
}
const contentArtSynchronizer = createClientContentArtSynchronizer(
  art,
  latestSnapshot.content.registry,
  () => { networkDirty = true; },
);
let requestedContentArtRevision: string | null = null;
function synchronizeContentArt(): void {
  const revision = contentArtRevisionKey(latestSnapshot.content);
  if (revision === null || revision === requestedContentArtRevision) return;
  requestedContentArtRevision = revision;
  void contentArtSynchronizer.synchronize(latestSnapshot.content)
    .catch((error: unknown) => console.warn('Authored content artwork could not be loaded', error));
}
synchronizeContentArt();
let npcArtContentHash = "";
const fishingReelGate = new FishingReelGate();

// The chat only grows while somebody plays, and it is asked for in every frame: it is put together again when something was said.
const chatKey = (snapshot: OverworldView): readonly unknown[] => [snapshot.identityHex, snapshot.motd,
  ...[snapshot.chatMessages, snapshot.sessionChatNotices, snapshot.operationalChatNotices, snapshot.chatChannels, snapshot.profiles].flatMap(rows => [rows, rows.revision ?? NaN])];
function perChat<Answer>(work: (snapshot: OverworldView) => Answer): (snapshot: OverworldView) => Answer {
  let last: { readonly key: readonly unknown[]; readonly answer: Answer } | undefined;
  return snapshot => {
    const key = chatKey(snapshot);
    if (last === undefined || key.some((part, index) => part !== last!.key[index])) last = { key, answer: work(snapshot) };
    return last.answer;
  };
}
const chatSaid = perChat((snapshot): ChatOverlayModel['messages'] => {
  const channelNames = new Map([...snapshot.chatChannels].map((channel) => [channel.id, channel.displayName]));
  return [
    ...(snapshot.motd === null ? [] : [{
      id: -2n,
      channelName: 'MOTD',
      senderDisplayName: 'World',
      kind: 'motd',
      body: snapshot.motd,
      itemLinksJson: '[]',
    }]),
    ...[...snapshot.sessionChatNotices].map((notice) => ({
      id: chatTimelineId(notice.issuedAt.microsSinceUnixEpoch, notice.id, 1n),
      channelName: notice.kind === 'last' ? 'Last' : notice.kind === 'baltop' ? 'Balance' : 'World',
      senderDisplayName: 'World',
      kind: 'system',
      body: notice.body,
      itemLinksJson: '[]',
    })),
    ...[...snapshot.operationalChatNotices].map((notice) => ({
      id: chatTimelineId(notice.issuedAtMicros, notice.id, 1n),
      channelName: notice.kind === 'last' ? 'Last' : 'Balance',
      senderDisplayName: 'World',
      kind: 'system',
      body: notice.body,
      itemLinksJson: '[]',
    })),
    ...[...snapshot.chatMessages].map((message) => ({
      id: chatTimelineId(message.sentAt.microsSinceUnixEpoch, message.id, 0n),
      channelName: channelNames.get(message.channelId) ?? (message.kind === 'whisper' ? 'Whisper' : 'Channel'),
      senderDisplayName: message.kind === 'whisper'
        && message.sender.toHexString() === snapshot.identityHex
        && message.recipient !== undefined
        ? profileName(snapshot.profiles, message.recipient.toHexString())
        : message.senderDisplayName,
      kind: message.kind === 'whisper' && message.sender.toHexString() === snapshot.identityHex
        ? 'whisper_outgoing'
        : message.kind,
      body: message.body,
      itemLinksJson: message.itemLinksJson,
    })),
  ];
});
const latestIncomingWhisper = perChat((snapshot): ChatMessage | null => {
  if (snapshot.identityHex === null) return null;
  let latest: ChatMessage | null = null;
  for (const message of snapshot.chatMessages) {
    if (message.kind !== 'whisper'
      || message.recipient?.toHexString() !== snapshot.identityHex
      || message.sender.toHexString() === snapshot.identityHex) continue;
    if (latest === null || message.id > latest.id) latest = message;
  }
  return latest;
});

function chatTimelineId(issuedAtMicros: bigint, rowId: bigint, lane: 0n | 1n): bigint {
  return (issuedAtMicros << 65n) + (rowId << 1n) + lane;
}

let predicted: PlayerState | null = null;
let previousPredicted: PlayerState | null = null;
let lastDirection: NetworkDirection = 'idle';
let lastSprinting = false;
let lastLow = false;
let toast = 'Connecting to shared island';
let toastTicks = 180;
let outdoorRewardNoticeIdentity: string | null = null;
let outdoorRewardNoticeCount = 0;
let toastKind: 'info' | 'success' | 'failure' = 'info';
const SKILL_POINT_NOTICE_TICKS = 360;
const skillPointNoticeTracker = new SkillPointNoticeTracker();
const queuedSkillPointNotices: SkillPointNotice[] = [];
let skillPointNoticeIdentity: string | null = null;
let skillPointNotice: SkillPointNotice | null = null;
let skillPointNoticeTicks = 0;

function setToast(message: string, kind: 'info' | 'success' | 'failure' = 'info', ticks = 120): void {
  toast = message;
  toastKind = kind;
  toastTicks = ticks;
}

function dismissSkillPointNotice(): void {
  skillPointNotice = null;
  skillPointNoticeTicks = 0;
}

function updateSkillPointNotice(snapshot: OverworldView): void {
  if (snapshot.identityHex !== skillPointNoticeIdentity) {
    skillPointNoticeIdentity = snapshot.identityHex;
    skillPointNoticeTracker.reset();
    queuedSkillPointNotices.length = 0;
    dismissSkillPointNotice();
  }
  if (snapshot.identityHex !== null) {
    for (const notice of skillPointNoticeTracker.observe(snapshot.skillTracks, runtimeProgression(snapshot.content.registry))) {
      worldSounds.action('learn');
      if (skillPointNotice?.track === notice.track) {
        skillPointNotice = { track: notice.track, points: skillPointNotice.points + notice.points };
        skillPointNoticeTicks = SKILL_POINT_NOTICE_TICKS;
        continue;
      }
      const queuedIndex = queuedSkillPointNotices.findIndex((entry) => entry.track === notice.track);
      if (queuedIndex >= 0) {
        const queued = queuedSkillPointNotices[queuedIndex]!;
        queuedSkillPointNotices[queuedIndex] = {
          track: queued.track,
          points: queued.points + notice.points,
        };
      } else queuedSkillPointNotices.push(notice);
    }
  }
  if (skillPointNotice !== null && skillPointNoticeTicks > 0) skillPointNoticeTicks -= 1;
  if (skillPointNotice !== null && skillPointNoticeTicks <= 0) skillPointNotice = null;
  if (skillPointNotice === null) {
    skillPointNotice = queuedSkillPointNotices.shift() ?? null;
    if (skillPointNotice !== null) skillPointNoticeTicks = SKILL_POINT_NOTICE_TICKS;
  }
}

function setFailureToast(error: unknown, ticks = 120, overrides: FailureWording = []): void {
  const raw = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (SILENT_FAILURES.some((code) => raw.includes(code))) return;
  setToast(failureToastText(error, [...overrides, ...ammunitionFailures(selectedAmmunitionLabel())]), 'failure', ticks);
}

/** What the ranged weapon in hand shoots, by name. */
function selectedAmmunitionLabel(): string {
  return liveItemLabel(latestSnapshot, runtimeRangedWeaponDefinition(
    latestSnapshot.content.registry, selectedItem(latestSnapshot),
  )?.ammunitionItemKind ?? 'arrow');
}

let effectPhase = 0;
let worldZoom = DEFAULT_WORLD_ZOOM;
let worldZoomTarget = DEFAULT_WORLD_ZOOM;
/** A diagnostic may hold the interface at one scale; the saved size stays as it is. */
let heldUiScale: number | null = null;
let safeAreaInsets: CanvasViewportInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let wheelZoomLockedUntil = 0;
let collisionKey = '';
/** The machines the applied collision has in it. */
let appliedMachines = '';
/** The ground below the machines, when there are any. */
let workshopGround: CollisionMap | undefined;
/** The chunk collision serial the current collision maps were built from (0: legacy). */
let appliedChunkCollisionSerial = 0;
let resourceTargetPolicy = new CombatRegionPolicy([]);
let resourceCollisionObstacles: ReadonlyMap<bigint, CollisionObstacle> = new Map();
const worldStaticProjection = new WorldStaticProjectionCache();
let cellarTerrainCacheKey = '';
let cellarTerrainCache: TerrainArray | null = null;
let observedResourceRevision = -1;
/** Before the first collision refresh nothing is walkable (static world S6: no whole-island terrain). */
const INITIAL_COLLISION: CollisionMap = { width: 1, height: 1, blocked: new Uint8Array([1]) };
let worldCollision: CollisionMap = INITIAL_COLLISION;
let furnitureCollision: CollisionMap = worldCollision;
let furniturePreviewCache: { collision: CollisionMap; key: string; value: ReturnType<typeof furnishingPreview> } | null = null;
let furnishingStatus: string | undefined;
let constructionStatus: HomesteadBuildPaletteModel['constructionStatus'];
const constructionRequests=new HearthConstructionRequest();
let boatCollision: CollisionMap = INITIAL_COLLISION;
const warningCover = new WarningCover();
let projectileCollision: CollisionMap = projectileTraversalCollision(worldCollision, boatCollision);
let lightOcclusion: LightOcclusionMap | undefined;
let baseLightOcclusion: LightOcclusionMap | undefined;
let lightOcclusionKey = '';
let lightTerrainPrewarmedKey = '';
let authoredLightFrameKey = '';
const initialSpaceDefinition = clientSpaceDefinition(latestSnapshot.content.registry, TOPSIDE_SPACE_ID);
if (initialSpaceDefinition === undefined) throw new Error('topside_space_definition_missing');
let activeSpaceDefinition: SpaceDefinition = initialSpaceDefinition;
playerTile = () => predicted === null || activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID ? null : { tileX: predicted.position.x / TILE_SIZE_FIXED, tileY: predicted.position.y / TILE_SIZE_FIXED };
let observedSpacePresentationKey = spacePresentationKey(activeSpaceDefinition);
let observedSpaceId = TOPSIDE_SPACE_ID;
let portalTransitionStartedAtMs = -1;
const doorAhead = new DoorAhead();
let lastNetworkStatus = '';
let debugCollision = false;
let debugEntitiesHidden = false;
type TerrainInspectorModule = typeof import('@orchard/engine/terrain-inspector');
let terrainInspector: TerrainInspectorModule | null = null;
let terrainInspectorPromise: Promise<TerrainInspectorModule> | null = null;

function loadTerrainInspector(): Promise<TerrainInspectorModule> {
  terrainInspectorPromise ??= import('@orchard/engine/terrain-inspector').then((module) => {
    terrainInspector = module;
    return module;
  });
  return terrainInspectorPromise;
}
const lightingQuality = new LightingQualityState(readLightingQuality(localStorage));
if (lightingQuality.requested === 'dynamic') lightingQuality.fallback(lightingQuality.generation, 'preparing');
let lightingEffectsDisabled = lightingQuality.effective === 'basic';
/** BUG-061: Basic lighting draws each light source as a hard-edged, two-band pool (owner approved 2026-09-28). */
const basicObjectLight = new BasicObjectLight();
function setLightingQuality(quality: LightingQuality): void {
  lightingFailure = null;
  if (atlasPresentation.failure !== null) atlasPresentation.reset();
  lightingQuality.request(quality);
  localStorage.setItem(LIGHTING_QUALITY_KEY, quality);
  setToast(`Lighting ${quality === 'basic' ? 'basic' : lightingModel === 'classic' ? 'classic' : 'dynamic'}`);
}
const LIGHTING_MODEL_KEY = 'orchard.video.lighting-model';
const storedLightingModel = localStorage.getItem(LIGHTING_MODEL_KEY);
let lightingModel: LightingModel = lightingModelFromStoredValue(storedLightingModel);

function setLightingModel(model: LightingModel): void {
  if (lightingModel !== model) {
    releaseDynamicLighting(); atlasPresentation.reset(); lightingFailure = null;
  }
  lightingModel = model;
  localStorage.setItem(LIGHTING_MODEL_KEY, model);
  setToast(`Lighting ${model === 'unified' ? 'dynamic' : 'classic'}`);
}

const CELLAR_ORE_PREVIEW_KEY = 'orchard.developer.cellar-ore-preview';
let cellarOrePreview = localStorage.getItem(CELLAR_ORE_PREVIEW_KEY) === 'true';
const dayLook = new DayLengthLook();
let debugTerrainPoint: { readonly worldX: number; readonly worldY: number } | null = null;
let debugTerrainLayerKey = '';
let debugTerrainLayerVisibility: boolean[] = [];
let debugTerrainSelectedLayerIndex: number | null = null;
let debugTerrainThumbnailRects: ReturnType<
  TerrainInspectorModule['terrainInspectionThumbnailRects']
> = [];

function resetTerrainInspectorLayers(): void {
  debugTerrainLayerKey = '';
  debugTerrainLayerVisibility = [];
  debugTerrainSelectedLayerIndex = null;
  debugTerrainThumbnailRects = [];
}

function terrainInspectorPointerDown(x: number, y: number): boolean {
  if (!debugCollision || terrainInspector === null || debugTerrainPoint === null) return false;
  const hit = terrainInspector.terrainInspectionThumbnailHitAt(
    debugTerrainThumbnailRects,
    x,
    y,
  );
  if (hit === null) return false;
  if (hit.target === 'visibility') {
    debugTerrainLayerVisibility[hit.index] = debugTerrainLayerVisibility[hit.index] === false;
  } else {
    debugTerrainSelectedLayerIndex = hit.index;
  }
  return true;
}

function setCollisionDebug(enabled: boolean): void {
  debugCollision = enabled;
  if (enabled) void loadTerrainInspector();
  else {
    debugTerrainPoint = null;
    resetTerrainInspectorLayers();
  }
}
let interfaceHidden = false;
let overhead: OverheadMode = DEFAULT_OVERHEAD;
const healthBars = new HealthBars();
let overheadIdentity: string | null = null;
let onlinePlayersVisible = false;
let rosterOpenedByHeldTab = false;
let homesteadBuildMode = false;
/** BUG-060: chest and station windows the player just closed, until the server confirms. */
const closingEntityWindows = new ClosingEntityWindows();
const unknownActionKinds = new Set<string>();
const remoteBuffers = new Map<string, RemoteSnapshotBuffer>();
const remoteDisplay = new Map<string, SampledRemote>();
const previousRemoteDisplay = new Map<string, SampledRemote>();
const npcBuffers = new Map<bigint, RemoteSnapshotBuffer>();
const npcDisplay = new Map<bigint, SampledRemote>();
const previousNpcDisplay = new Map<bigint, SampledRemote>();
const projectileBuffers = new Map<bigint, ProjectileSnapshotBuffer>();
const projectileDisplay = new Map<bigint, SampledProjectile>();
const projectileFlightTicks = new Map<bigint, number>();
const projectileHitProgress = new Map<bigint, number>();
interface FloatingCombatText {
  readonly targetKind: 'combat_target' | 'npc';
  readonly targetId: bigint;
  readonly amountCenti: number;
  readonly critical: boolean;
  readonly x: number;
  readonly y: number;
  readonly startedAtMs: number;
}
const floatingCombatTexts: FloatingCombatText[] = [];
const perfectGuardWatch = new PerfectGuardWatch();
let perfectGuardUntilMs = 0;
const standingStill = new StandingStill();
const discoveryWatch = new DiscoveryWatch();
const npcHitFeedback = new Map<bigint, number>();
const reducedMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const spellStage = new SpellStage();
spellStage.sound = name => { void audio.playSfx(name).catch(() => undefined); };
/** Lodestones and journeys by magic. */
const travel = new TravelClient({ network, root: document.body,
  tell: (message, good) => setToast(message, good ? 'success' : 'failure', 160), fail: setFailureToast,
  suspend: () => { keys.clear(); releaseDefenseHold(); touchControls.reset(); worldTouchInput.reset(); void cancelBowChargePresentation(); clearPointerPresentation(); },
  resume: () => canvas.focus(),
  figure: (id, context, solesX, solesY, scale) => {
    const player = latestSnapshot.players.get(id), facing = (id === latestSnapshot.identityHex ? predicted?.facing : undefined) ?? (player?.facing as Direction | undefined) ?? 'down';
    const kind = player?.equippedKind ?? 'empty', look = dressedAppearance(latestSnapshot, id, latestSnapshot.appearances.get(id) ?? DEFAULT_PLAYER_APPEARANCE, kind, true);
    return art !== null && drawOverworldAvatar(context, art, solesX, solesY + SOLES, facing, false, 0, 0, 0, scale, null, null, look, kind) !== undefined;
  } });
const dyeVats = new DyeVats({ root: document.body,
  view: () => { const { content: { registry }, playerCells, identityHex, appearances } = latestSnapshot; return { registry, visibleGear: appearances.get(identityHex ?? '')?.visibleGear,
    worn: playerCells.container('equipment').flatMap(({ index, itemKind, quantity }) => quantity > 0 ? [{ index, itemKind }] : []),
    held: kind => playerCells.carried().reduce((sum, cell) => cell.itemKind === kind ? sum + cell.quantity : sum, 0) }; },
  dye: (slot, part, dye) => showResult(network.dyeClothes(slot, part, dye), dye === '-' ? 'The dye is washed out' : 'Dyed'),
  drawFigure: (context, gear, facing, rect) => { if (art !== null) drawPlayerPaperDoll(context, art, { ...DEFAULT_PLAYER_APPEARANCE, ...ownAppearanceSelection(latestSnapshot), wardrobe: gearLook(latestSnapshot.appearances.get(latestSnapshot.identityHex ?? '') ?? DEFAULT_PLAYER_APPEARANCE, gear) }, (['down', 'right', 'up', 'left'] as const)[facing] ?? 'down', rect); },
  closed: () => { overworldUi.openWindow = null; canvas.focus(); } });
const climbingRopes = new ClimbingRopes({ rows: () => network.climbingRopes(),
  hang: () => showPickup(network.hangClimbingRope(), 'The rope hangs. Push against the wall to climb', 'rope_cast'),
  climb: id => showResult(network.climbClimbingRope(id), null),
  take: id => showPickup(network.takeClimbingRope(id), 'Rope taken back', 'rope_pull') });
/** Where the rain cannot reach the ground, and where no puddle may lie. */
let wetPlaceKnown: { readonly terrain: TerrainArray; readonly collision: CollisionMap; readonly place: WetPlace } | null = null;
function wetPlaceNow(terrain: TerrainArray): WetPlace {
  if (wetPlaceKnown?.terrain === terrain && wetPlaceKnown.collision === worldCollision) return wetPlaceKnown.place;
  const collision = worldCollision, decks = deckView(terrain, collision.decks), stairs = new Set((collision.terrainTransitions ?? []).flatMap(way => [`${way.lowerTileX},${way.lowerTileY}`, `${way.upperTileX},${way.upperTileY}`]));
  const place: WetPlace = {
    covered: (x, y) => { const deck = decks?.layer.tiles.get(deckTileKey(x, y))?.deck; return deck !== undefined && !decks!.low.has(deck); },
    closed: (x, y) => collisionTileIsBlocked(collision, x, y) || stairs.has(`${x},${y}`) || decks?.layer.tiles.has(deckTileKey(x, y)) === true,
  };
  wetPlaceKnown = { terrain, collision, place };
  return place;
}
const NO_LANDING: LandingSpot = { kind: Landing.None, lift: 0 };
/** Where a drop comes down that falls on this place of the map: on a deck, a bridge, the ground or water. */
function rainLandsAt(terrain: TerrainArray, place: WetPlace, liftAt: (x: number, y: number) => number, deckLiftAt: ((x: number, y: number) => number) | undefined, x: number, y: number): LandingSpot {
  const tileX = Math.floor(x / 16), tileY = Math.floor(y / 16);
  if (deckLiftAt !== undefined && worldCollision.decks?.tiles.has(deckTileKey(tileX, tileY)) === true) return { kind: Landing.Ground, lift: deckLiftAt(x, y) };
  if (place.covered(tileX, tileY) || !splashesAt(terrain, tileX, tileY)) return NO_LANDING;
  const lift = liftAt(x, y);
  if (wetTileAt(terrain, tileX, tileY) !== WetTile.Water || bridgeSurface(topsideMapRecords(latestSnapshot)?.objects, tileX, tileY) !== undefined) return { kind: Landing.Ground, lift };
  return ringHasRoom(terrain, x, y) ? { kind: Landing.Water, lift } : NO_LANDING;
}
const lureThrows = new LureThrows({ rows: () => network.nearLures(), lureOf: kind => latestSnapshot.content.registry.items.get(`item:${kind}`)?.lure, nameOf: kind => liveItemLabel(latestSnapshot, kind),
  canThrow: () => localMount(latestSnapshot) === null && !handsOccupied(latestSnapshot)
    && (activeSpaceDefinition.generator === 'room_plan' || permittedOnLand(latestSnapshot, 'use')),
  throwAt: aim => { facePredictedTowardTile({ tileX: Math.floor(aim.x / TILE_SIZE_FIXED), tileY: Math.floor(aim.y / TILE_SIZE_FIXED) }); showResult(network.throwLure(aim), null, startLocalPresentation('drop', 0)); }, sound: (sound, place, space) => worldSounds.at(sound, place, space) });
const lockBreaking = new LockBreaking({ crack: () => network.ownLockCrack(), town: () => network.ownTownLaw(), tell: (words, tone) => { setToast(words, tone, 160); }, sound: (sound, place, space) => worldSounds.at(sound, place, space),
  strike: (lock, action) => { facePredictedTowardTile({ tileX: Math.floor(lock.x * FIXED_UNITS_PER_PIXEL / TILE_SIZE_FIXED), tileY: Math.floor((lock.y - 1) * FIXED_UNITS_PER_PIXEL / TILE_SIZE_FIXED) }); showResult(network.strikeLock(lock.id), null, startLocalPresentation(action, 0), TOWN_FAILURES); } });
function breakingView(snapshot: OverworldView): BreakingView {
  return { registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, tick: Number(snapshot.clock?.authorityTick ?? 0n), micros: BigInt(Date.now()) * 1_000n, inHand: selectedItem(snapshot),
    position: localMount(snapshot) !== null ? null : predicted?.position ?? null, strength: () => resolvedPlayerVitals(snapshot)?.attributes.str ?? 0 };
}
/** The place on the ground under the pointer, or without one a few tiles ahead. */
function lureAim(pointer = worldPointer): { readonly x: number; readonly y: number } | null {
  if (predicted === null) return null;
  const { x, y } = predicted.position;
  if (pointer === null) { const [dx, dy] = directionUnitVector(predicted.facing); return { x: Math.round(x + dx * 5 * TILE_SIZE_FIXED), y: Math.round(y + dy * 5 * TILE_SIZE_FIXED) }; }
  const depth = terrainProjectedDepthAtFoot(ownGround(renderTerrainFor(latestSnapshot)), x / FIXED_UNITS_PER_PIXEL, terrainContactWorldYForPlayer(y / FIXED_UNITS_PER_PIXEL));
  return { x: Math.round((latestCameraX + pointer.x / latestRenderedZoom) * FIXED_UNITS_PER_PIXEL), y: Math.round((latestCameraY + pointer.y / latestRenderedZoom + depth) * FIXED_UNITS_PER_PIXEL) };
}
/** Where the player stands, with the level. */
const ownStanding = (): Standing | null => predicted === null ? null : { ...predicted.position, deck: predicted.deck === true, ...(worldCollision.decks !== undefined && rowsABoat(latestSnapshot, latestSnapshot.identityHex) && { afloat: true }) };
const ownClimber = () => predicted === null ? null : { position: ownStanding()!, facing: predicted.facing };
const townResult = (promise: Promise<void>): void => showResult(promise, null, undefined, TOWN_FAILURES);
const townLaw = new TownLawClient({ signed: () => network.ownPrivateAreas()?.stage === 'called', calls: { standing: () => network.ownLocalStanding(), own: () => network.ownTownLaw(), ask: good => townResult(network.askForTownGood(good)), take: good => townResult(network.takeTownGood(good)), letGo: () => townResult(network.letGoOfTownGood()),
  lock: () => network.ownTownLock(), begin: lock => townResult(network.beginTownLock(lock)), pin: heldMs => townResult(network.setTownPin(heldMs)), ease: () => townResult(network.easeTownLock()),
  food: (good, eat) => showResult(network.takeTableFood(good, eat), null, undefined, TOWN_FAILURES),
  putBack: good => showResult(network.putTownGoodBack(good), 'Back in its place', undefined, TOWN_FAILURES), settle: way => townResult(network.settleWithTownGuard(way)),
  sell: good => showResult(network.sellTownGood(good), 'Sold', undefined, TOWN_FAILURES), clear: good => showResult(network.clearTownGood(good), 'Now it is honestly yours', undefined, TOWN_FAILURES) },
  tell: (words, tone) => setToast(words, tone, 200), sound: name => { void audio.playSfx(({ taken: 'cloth', seen: 'refuse', set: 'latch', slip: 'metal_hit', broken: 'clash', open: 'door' } as const)[name]).catch(() => undefined); },
  suspend: () => { keys.clear(); lowWalk.keep(); releaseDefenseHold(); touchControls.reset(); worldTouchInput.reset(); clearPointerPresentation(); },
  lockWindow: new KitWindowHost<GameLockModel, { readonly held: (ms: number) => void; readonly ease: () => void }, GameLockWindow>(document.body, (model, act, kit, onClose) => new GameLockWindow({ model, ...(kit === undefined ? {} : { art: kit }), onHeld: act.held, onEase: act.ease, onClose }), () => canvas.focus(), lockKeys) });
const privateAreas = new PrivateAreas({ own: () => network.ownPrivateAreas(), eye: seen => art?.itemIcons[seen ? 'watch_eye_0' : 'watch_eye_3'], person: id => latestSnapshot.npcs.get(id)?.displayName });
/** The level the player is on, and the land as they meet it: whoever is in a boat goes below every deck. */
function ownFloor(): Pick<AreaView, 'up' | 'ground'> {
  const own = ownStanding(); return own?.afloat === true ? { up: false, ground: belowDecks(worldCollision) } : { up: own !== null && standsUp(own, own.deck, worldCollision), ground: worldCollision };
}
function areaView(snapshot: OverworldView): AreaView {
  const { registry, spaceId, hour, tick } = townView(snapshot);
  return { registry, spaceId, hour, tick, regions: landRegions, position: predicted?.position ?? null, ...ownFloor() };
}
function nightView(snapshot: OverworldView): NightView {
  const { registry, spaceId, hour } = townView(snapshot), own = network.ownPrivateAreas();
  return { registry, spaceId, hour, tick: snapshot.clock?.authorityTick ?? 0n, lead: cropCalendarOffsetForSnapshot(snapshot), position: predicted?.position ?? null, own: network.ownNightShop(),
    welcome: { everywhere: own?.everywhere ?? true, newcomer: own?.newcomer ?? false, areas: new Set(own?.welcome), blocked: new Set(own?.blocked) }, npc: id => snapshot.npcs.get(id) };
}
/** Why one should not go in at this door, and at a door that opens again how long that takes. Nothing while somebody is getting up for them. */
function closedDoorNote(snapshot: OverworldView, portal: Parameters<typeof nightDoorNote>[1]): ReturnType<typeof privateAreas.door> {
  const night = nightView(snapshot), note = privateAreas.door(areaView(snapshot), portal); if (note === null || comesToDoor(night, portal) !== null) return null;
  const words = note.kind === 'asked' ? nightDoorNote(night, portal) : null; return words === null ? note : { ...note, words };
}
const callShopkeeper = (npcId: bigint, bell: boolean): void => { void audio.playSfx(bell ? 'bell' : 'wood_hit', .6).catch(() => undefined); showResult(network.callForShopkeeper(npcId), bell ? 'You ring the bell' : 'You knock', undefined, NIGHT_FAILURES); };
/** What a keeper who was called out of bed asks more. The world counts the same way. */
function nightDearer(snapshot: OverworldView, npcId: bigint): number {
  const { hour } = townView(snapshot), tick = snapshot.clock?.authorityTick ?? 0n, before = tick - BigInt(NIGHT_PRICE_GRACE_SECONDS * AUTHORITY_HZ);
  return nightDearerPermille(snapshot.content.registry, npcId, hour, Math.floor(clockMinutesAtDayProgress(authorityDayProgress(calendarAt(cropCalendarOffsetForSnapshot(snapshot), before > 0n ? before : 0n))) / 60));
}
function townView(snapshot: OverworldView): TownView {
  return { readsMark: snapshot.content.registry.spaces.get(TOWER_SHELF.space)?.spaceId === activeSpaceDefinition.spaceId && Array.from(network.ownSpells()).some(spell => spell.learned), registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, tick: Number(snapshot.clock?.authorityTick ?? 0n), hour: Math.floor(clockMinutesAtDayProgress(authorityDayProgress(snapshotTimingClocks(snapshot).calendarTick)) / 60),
    micros: BigInt(Date.now()) * 1_000n, purse: snapshot.wallet?.balanceBronze ?? 0n, itemName: kind => liveItemLabel(snapshot, kind),
    carries: kind => itemsWithMe(snapshot).get(kind) ?? 0, inHand: (snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex))?.equippedKind ?? 'empty' };
}
travel.stage.sound = (name, x, y) => {
  const at = predicted?.position; if (at === undefined) return;
  if (roomsShown?.spaceId === activeSpaceDefinition.spaceId && roomsShown.hides(x, y)) return;
  // Full beside it, fainter with every step, silent from twenty tiles on.
  const gain = 1 - Math.hypot(x - at.x / FIXED_UNITS_PER_PIXEL, y - at.y / FIXED_UNITS_PER_PIXEL) / 340; if (gain > .05) void audio.playSfx(name, gain * gain).catch(() => undefined);
};
/** Scenes that only this player sees. */
const sceneScreenPainter = new SceneScreenPainter();
const knockedOut = new KnockedOut();
const sceneSkip = new GameSceneSkip(kitArt, () => {
  network.skipScene().catch((error: unknown) => {
    if (!String(error).includes('scene_not_playing') && !String(error).includes('scene_cannot_skip')) setFailureToast(error);
  });
});
const sceneStage = new SceneStage({
  shift: (what, row) => travel.stage.shift({ ...what, draw: (context, x, y, scale) => { drawWorldResident(context, ownFigure(row), x, y + SOLES, row.facing as Direction, false, 0, 0, 0, scale); } }),
  sound: name => { void audio.playSfx(name).catch(() => undefined); },
  unhurried: readUnhurriedAnswers, silence: step => { network.answerScene(step, '').catch(() => undefined); }, takeTime: step => { network.takeTimeInScene(step).catch(() => undefined); }, look: () => { network.lookAtScene().catch(() => undefined); },
  ready: looks => art !== null && ownArtReady(looks, latestSnapshot.content, art, objectPresentations),
});
/** The window of a question stays on first Escape and points at Say nothing; a second Escape opens the system menu so leaving always works. */
function closeSceneQuestion(): boolean {
  if (latestSnapshot.activeDialogue !== null || sceneStage.question() === null) return false;
  if (sceneStage.questionClosed) { overworldUi.openWindow = 'system'; return true; }
  sceneStage.close(); npcInteractionUi.pointAt(SAY_NOTHING); return true;
}
/** An answer, or to say nothing. That the time was up a moment before is no fault. */
function answerSceneQuestion(answer: string): boolean {
  const question = latestSnapshot.activeDialogue === null ? sceneStage.question() : null;
  if (question === null) return false;
  network.answerScene(question.step, answer === SAY_NOTHING ? '' : answer).catch((error: unknown) => { if (!String(error).includes('scene_question_over')) setFailureToast(error); });
  return true;
}
/** The light a traveller goes through. Deep, not white: at night a pale screen would blind. */
function drawTravelVeil(context: CanvasRenderingContext2D, width: number, height: number, amount: number): void {
  context.save(); context.globalAlpha = amount * .92; context.fillStyle = '#17545e'; context.fillRect(0, 0, width, height); context.restore();
}
/** The dark one goes through on the way into a house, a cave or a farm. */
function drawEntryFade(context: CanvasRenderingContext2D, width: number, height: number, amount: number): void {
  context.save(); context.globalAlpha = amount; context.fillStyle = '#0b1020'; context.fillRect(0, 0, width, height); context.restore();
}
/** After so long in the dark a word is due. */
const FARM_ENTRY_FADE_MS = FARM_PICTURE_WAIT_MS + 1_500;
function travelView(snapshot: OverworldView, tick: number): TravelView {
  const { registry } = snapshot.content;
  return { registry, spaceId: activeSpaceDefinition.spaceId, own: snapshot.identityHex, tick,
    carried: () => [...reachableCarriedRows(registry, snapshot.playerCells.carried(), snapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(snapshot).deepPockets),
      ...(snapshot.inventoryCursor === null ? [] : [snapshot.inventoryCursor])],
    content: () => itemContainerContentResolver(registry), itemName: kind => liveItemLabel(snapshot, kind) };
}
/** The hammer lands this long after the press, as in the picture of the anvil. */
const HAMMER_LANDS_MS = 360;
function playForgeSound(name: string, afterMs: number): void {
  const play = (): void => { void audio.unlock().then(async () => await audio.playSfx(name)).catch(() => undefined); };
  if (afterMs > 0) window.setTimeout(play, afterMs); else play();
}
const NPC_HIT_FLASH_MS = 140;
const NPC_HIT_HOP_MS = 240;
/** Hit pictures play longer than the hop, so a blow is remembered longer. */
const NPC_HIT_REMEMBERED_MS = 1_000;
const localProjectiles = new LocalProjectileTracker();
let nextPendingBowProjectileToken = 1;
const renderTickClock = new RenderTickClock();
const visualTickClock = new VisualTickClock();
const weatherTickClock = new FrameVisualTickClock();
const presentationCorrection = new PresentationCorrection();
const steeringChoice = new SteeringChoice();
const slantHold = new SlantHold();
const boatLandings = new BoatLandings();
/** Horse carts: the ones behind this player, the ones of others, and the one whose load is open. */
const cartDriver = new CartDriver(), cartViews = new CartViews();
let openedCart: bigint | null = null, saidStuck = 0;
const cartsNow = () => network.horseCarts(activeSpaceDefinition.spaceId);
const cartLand = (map: CollisionMap) => cartCollision(cartsNow(), map, activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID, latestSnapshot.clock?.authorityTick ?? 0n);
/** The chain that this player, or their horse, pulls. */
function ownTeam(snapshot: OverworldView, rows = cartsNow()) {
  const mount = localMount(snapshot);
  if (mount !== null) { const lead = rows.find(row => row.place === 0 && row.horseId === mount.id); return lead === undefined ? null : network.horseTeam(lead.id); }
  for (const row of rows) if (row.place === 0 && row.pulledBy === 'person') { const team = network.horseTeam(row.id); if (team?.person?.toHexString() === snapshot.identityHex) return team; }
  return null;
}
const shipHelm = new ShipHelm((boatId, sequence, order) => { void network.steerShip(boatId, sequence, order).catch(() => undefined); });
/** The ship this player steers under sail, or null: on land, in a rowing boat, or with the new steering switched off. */
function helmedShip(snapshot: OverworldView): WorldNpc | null {
  const mount = localMount(snapshot), ship = mount !== null && sailingShip(mount.kind) !== null ? mount : null;
  return steeringChoice.use(ship?.id ?? null, readShipSteering()) ? ship : null;
}
const shipViews = new ShipViews();
const gameHelm = new GameHelm(kitArt);
let helmExplained = false;
const seaNews = new SeaNews(), seaChartNews = new SeaChartNews();
const tilePlace = (x: number, y: number): Vec2Fixed => ({ x: Math.round(x * TILE_SIZE_FIXED), y: Math.round(y * TILE_SIZE_FIXED) });
const seaHere = (snapshot: OverworldView) => seaOf(snapshot.content.registry, activeSpaceDefinition.spaceId);
const helmWeather = (snapshot: OverworldView) => sailingWeather(seaHere(snapshot), worldWeatherMode(), worldWindDirection(), calendarTickForSnapshot(snapshot), sailingSkills(snapshot), worldDayMinutes());
/** Shows the helm of the ship this player steers, and gives the thumbs its controls. */
function presentHelm(snapshot: OverworldView, width: number, height: number): void {
  const { state, ship } = shipHelm;
  // With the eye at a spyglass nobody has a hand for the helm.
  const model = state === null || ship === null || spyglass.looking ? null : helmModel(state, ship, helmWeather(snapshot), carriedInstruments(snapshot).compass, shipHelm.anchorRefused);
  touchControls.setHelm(model);
  gameHelm.update(touchControlsBlocked() ? null : model, { width, height, touch: touchControls.available, preferences: controlPreferences(), hud: overworldUi.hudPlaces,
    others: questTracker.isActive && overworldUi.questTrackerVisible ? [questTracker.currentBounds] : [] });
}
const passageClock = new PassageClock();
const ownPassage = (snapshot: OverworldView): PassageRider | null => { for (const rider of network.passageRiders()) if (rider.identity.toHexString() === snapshot.identityHex) return rider; return null; };
/** Where a ship with a crew is on this screen, and which way it points. A ship somebody steers is drawn with its helmsman, any other for itself. `alpha`: how far between two steps. */
function shipUnderCrew(snapshot: OverworldView, boatId: bigint, own: Vec2Fixed | null, alpha: number): { readonly boat: WorldNpc; readonly at: Vec2Fixed; readonly heading: number } | null {
  const boat = snapshot.npcs.get(boatId), pilot = boat?.rider?.toHexString();
  if (boat === undefined || boat.spaceId !== activeSpaceDefinition.spaceId) return null;
  const mine = pilot !== undefined && pilot === snapshot.identityHex, now = pilot === undefined ? npcDisplay.get(boatId) : remoteDisplay.get(pilot), before = pilot === undefined ? previousNpcDisplay.get(boatId) : previousRemoteDisplay.get(pilot);
  return { boat, at: mine && own !== null ? own : now === undefined ? boat : interpolateFixedPosition(before ?? now, now, alpha), heading: (mine ? shipHelm.state?.heading : undefined) ?? network.shipHelmOf(boatId)?.heading ?? facingHeading(boat.facing as Direction) };
}
/** Where a rider of a ferry, a balloon or a friend's ship stands on this screen. */
function rideAt(snapshot: OverworldView, rider: PassageRider, tick: number, own: Vec2Fixed | null, alpha: number): ReturnType<typeof aboardAt> {
  const crewed = crewShip(rider.passage);
  if (crewed === null) return aboardAt(snapshot.content.registry, rider, activeSpaceDefinition.spaceId, tick);
  const under = shipUnderCrew(snapshot, crewed, own, alpha);
  return under === null ? null : crewAboard(under.boat.kind, under.at, under.heading, rider.place);
}
const seaHaul = new SeaHaul(), seaVoices = new SeaVoices(), serpentView = new SerpentView(), serpentCalls = new SerpentCalls(), NO_SEA: SeaScene = { low: [], high: [], standing: [], lights: [] };
/** The animals, buoys, lights and drifting goods of the sea in sight. */
function seaSceneNow(snapshot: OverworldView, view: SeaLifeView, seconds: number, calendarTick: bigint, water: CollisionMap): SeaScene {
  const sea = seaHere(snapshot);
  if (sea === null) return NO_SEA;
  const { season, hour } = calendarAtTick(Number(calendarTick) * SIM_STEPS_PER_AUTHORITY_TICK), open = (x: number, y: number) => { const at = collisionCellIndex(water, Math.floor(x), Math.floor(y)); return at >= 0 && water.blocked[at] === 0; };
  const nets = [...snapshot.npcs].filter(({ id, kind }) => netOut(kind, network.shipHelmOf(id) as Parameters<typeof netOut>[1])).map(({ x, y }) => ({ x: x / TILE_SIZE_FIXED, y: y / TILE_SIZE_FIXED }));
  return seaScene(view, { sea, spaceId: activeSpaceDefinition.spaceId, seconds, season, hour, foul: foulWeather(worldWeatherMode(), calendarTick, worldDayMinutes()), calm: reducedMotionPreference.matches,
    deep: (x, y) => open(x, y) && open(x - 3, y) && open(x + 3, y) && open(x, y - 3) && open(x, y + 3), drifting: network.seaDrift(), nets });
}
/** How full a ship looks. The world says so, except for one that was loaded before it began to. */
const shipLoad = (snapshot: OverworldView, boatId: bigint): ShipPose['load'] =>
  Math.min(3, network.shipOutfitOf(boatId)?.load ?? (snapshot.shipHolds?.get(boatId)?.cells.length ? 1 : 0)) as ShipPose['load'];
/** A part for a ship is used at its helm. */
function fitPart(snapshot: OverworldView, itemKind: string): void {
  const ship = localMount(snapshot), part = shipPartOf(itemKind)!, name = liveItemDefinition(snapshot, itemKind)?.displayName ?? sentenceCase(itemKind);
  if (ship === null || sailingShip(ship.kind) === null) { setToast('Board your ship first, then fit it from the helm', 'failure'); return; }
  showResult(network.fitShipPart(itemKind), `${name} fitted. The ship ${SHIP_PARTS[part]!.words}`, undefined, PART_FAILURES);
}
function useAnchor(): void {
  const down = shipHelm.state?.anchor === 'up', refusal = shipHelm.anchor();
  if (refusal !== null) setToast(ANCHOR_REFUSALS[refusal], 'failure');
  else setToast(down ? 'Anchor away' : 'Hauling up the anchor');
}
/** Whoever is a few steps further all of a sudden (Blink) is there at once; the view follows in a third of a second. */
const cameraGlide = new PresentationCorrection(.32);
const avatarAnimations = new Map<string, AvatarAnimationController>(), holding = new HoldingMemory();
const resourceHealth = new Map<bigint, number>();
const resourceYieldProgress = new Map<bigint, number>();
const treeShakeRemaining = new Map<bigint, number>();
const fruitPicks = new FruitPicks();
const boatShakeRemaining = new Map<bigint, number>();
const boatHealth = new Map<bigint, { health: number; x: number; y: number; spaceId: number }>();
// Veins a swing glanced off (wrong pickaxe): sparks, no shake.
const resourceGlanceRemaining = new Map<bigint, number>();
const localActionPresentation = new LocalActionPresentation();
let localActionIdentity: string | null = null;
let latestPositionAuthorityTick = 0n;
let lightPreviewKind: 'lantern' | 'torch' | null = null;
let worldPointer: { readonly x: number; readonly y: number } | null = null;
let bowChargeStartedAtMs: number | null = null;
/** Steady Draw, frozen when the draw starts, as the server does. */
let bowDrawTime = BOW_MAX_CHARGE_MS;
let bowChargeStartingVigourCenti: number | null = null;
let bowChargeAuthorityPromise: Promise<void> | null = null;
let bowChargePointerId: number | null = null;
const timingHoverIndex = new TimingHoverIndex();
let pointedStationId: bigint | null = null;
const growthTimingHoverIndex = new GrowthTimingHoverIndex();
let hoveredInteractionTile: { readonly tileX: number; readonly tileY: number } | null = null;
let animatedOpenChestId: bigint | null = null;
/** Opens the crafting grid for a workbench's placeable session and closes the session with it (BUG-059). */
const workbenchCrafting = new WorkbenchCraftingWindow();
const tradeBench = new WorkbenchCraftingWindow('bench');
const tradeBenchFacts = new TradeBenchFactsMemo();
const knownRecipes = new KnownRecipesMemo((words) => setToast(words, 'success', 240));
let chestAnimationStartedAtMs = 0;
let closingChestId: bigint | null = null;
let latestCameraX = 0;
let latestCameraY = 0;
let latestRenderedZoom = worldZoom;
let selectedEntityTarget: SelectedEntityTarget | null = null;
/** What a resident near the player said last, and when. */
const spokenRemarks = new SpokenRemarks();
const greetings = new Greetings();
let latestTargetableEntities: readonly TargetableWorldEntity[] = [];
const heldLightHint = new HeldLightHint();
const resourcePerceptionCache = new ResourcePerceptionCache();
let minimapTerrainCache: {
  readonly terrain: TerrainArray;
  readonly key: string;
  readonly canvas: HTMLCanvasElement;
} | null = null;
/** Item art by kind for the UI (static world S6: a view of the lazy icons, so each loads when a
 * slot first draws it, and live content changes show through). */
const itemArt = new Proxy({} as OverworldUiItemArt, {
  get: (_target, key) => key === 'missing' ? art.missingItem : key === 'avatar' ? art.avatar
    : typeof key === 'string' ? art.itemIcons[farmStairIcon(key) ?? key] : undefined,
  has: (_target, key) => key === 'missing' || key === 'avatar' || (typeof key === 'string' ? farmStairIcon(key) ?? key : key) in art.itemIcons,
});

/** First-arrival art settle (see settleWorldArt). */
const WORLD_ART_SETTLE_TIMEOUT_MS = 8_000;
const WORLD_WHOLE_MS = 300;
let worldArtSettled = false;
let worldArtWaitStartedAt: number | null = null;
let worldWholeSince: number | null = null;
let warmedLocalArtKey = '';
let toolArtWarmed = false;
/**
 * Static world S6: art loads by need. Start the local player's outfit and carried items as soon
 * as they are known (they load behind the loading screen), and once the player is in the world,
 * the tool and held-light sheets they may use next, in idle time.
 */
function warmLocalArt(snapshot: OverworldView): void {
  const appearance = ownAppearanceSelection(snapshot) ?? DEFAULT_PLAYER_APPEARANCE;
  const key = `${appearance.hairKind}:${appearance.shirtKind}:${appearance.pantsKind}:${appearance.shoesKind}:${snapshot.playerCells.revision}`;
  if (key !== warmedLocalArtKey) {
    warmedLocalArtKey = key;
    warmLazyArt([art.playerRig.hair[appearance.hairKind], art.playerRig.shirts[appearance.shirtKind],
      art.playerRig.pants[appearance.pantsKind], art.playerRig.shoes[appearance.shoesKind]]);
    for (const cell of snapshot.playerCells.carried()) if (cell.itemKind !== '') void art.itemIcons[cell.itemKind];
  }
  if (!toolArtWarmed && hasRenderedWorldFrame) {
    toolArtWarmed = true;
    const warmTools = () => warmLazyArt([art.actionAssets, art.heldLights]);
    if (typeof requestIdleCallback === 'function') requestIdleCallback(warmTools, { timeout: 5_000 }); else setTimeout(warmTools, 1_000);
  }
}

function ownAppearanceSelection(snapshot: OverworldView): PlayerAppearanceSelection | null {
  const catalog = runtimePlayerAppearanceCatalog(snapshot.content.registry);
  if (catalog === null) return null;
  const row = snapshot.identityHex === null ? undefined : snapshot.appearances.get(snapshot.identityHex);
  const appearance = row && settledAppearance(row);
  return appearance && isPlayerAppearanceSelection(catalog, appearance) ? appearance : null;
}

interface WebkitFullscreenDocument extends Document {
  readonly webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void | Promise<void>;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => void | Promise<void>;
}

interface KeyboardLockNavigator extends Navigator {
  readonly keyboard?: {
    lock(keyCodes?: string[]): Promise<void>;
    unlock(): void;
  };
}

const standaloneWebApp = isStandaloneWebApp();

function documentIsFullscreen(): boolean {
  const fullscreenDocument = document as WebkitFullscreenDocument;
  return document.fullscreenElement !== null || fullscreenDocument.webkitFullscreenElement != null;
}

function browserFullscreenControl(): FullscreenControl {
  const fullscreenDocument = document as WebkitFullscreenDocument;
  const root = document.documentElement as WebkitFullscreenElement;
  const keyboard = (navigator as KeyboardLockNavigator).keyboard;
  const request = document.fullscreenEnabled !== false && root.requestFullscreen !== undefined
    ? () => root.requestFullscreen()
    : root.webkitRequestFullscreen === undefined ? undefined : () => root.webkitRequestFullscreen!();
  const exit = document.exitFullscreen !== undefined
    ? () => document.exitFullscreen()
    : fullscreenDocument.webkitExitFullscreen === undefined
      ? undefined : () => fullscreenDocument.webkitExitFullscreen!();
  return {
    active: documentIsFullscreen(),
    standalone: standaloneWebApp,
    request,
    exit,
    lockEscape: keyboard?.lock === undefined ? undefined : () => keyboard.lock(['Escape']),
    unlock: keyboard?.unlock === undefined ? undefined : () => keyboard.unlock(),
  };
}

const webFullscreenAvailable = fullscreenControlAvailable(browserFullscreenControl());

function toggleFullscreen(): void {
  try {
    const toggle = toggleFullscreenWithEscapeLock(browserFullscreenControl());
    void toggle.then((result) => {
      if (result === 'unavailable') {
        setToast('Full screen is not available on this device', 'failure', 120);
      }
    }).catch(setFailureToast);
  } catch (error) {
    setFailureToast(error);
  }
}

const unlockKeyboardAfterFullscreen = (): void => {
  if (!documentIsFullscreen()) (navigator as KeyboardLockNavigator).keyboard?.unlock();
};
document.addEventListener('fullscreenchange', unlockKeyboardAfterFullscreen);
document.addEventListener('webkitfullscreenchange', unlockKeyboardAfterFullscreen);

const outdoorRewardsModel = new OutdoorRewardsModel();
function toggleHomesteadBuildMode(): void {
  if (homesteadBuildMode) {
    homesteadBuildMode = false;
    setToast('Build mode closed', 'info', 90);
  } else if (!canUseHomesteadBuildMode(latestSnapshot)) {
    setToast('Build mode requires builder access to an estate or home', 'failure', 120);
  } else if (localMount(latestSnapshot) !== null) {
    setToast('Dismount before building', 'failure', 120);
  } else {
    homesteadBuildMode = true;
    homesteadBuildPalette.showCatalogue();
    retainedUi.focus('build-palette');
    const hints = buildGuidance(touchControls.available);
    setToast(activeSpaceDefinition.generator === 'residence' ? hints.furnish : hints.enter, 'info', 150);
  }
}

const overworldUi = new OverworldUi(art.uiSkin, art.ui, itemArt, {
  toggleBuild: () => toggleHomesteadBuildMode(),
  toggleMenu: (menu) => (menu === 'work' ? openWorkBoard() : menu === 'workshop' ? industry.toggleWorkshop() : industry.toggleRailway()),
  selectHotbar: (slot) => pressHotbarSlot(slot), pressSpellSlot,
  placeSpell: (spell, slot) => network.setSpellSlot(spell, slot).catch((error: unknown) => { setFailureToast(error); throw error; }),
  setFollowedSpellTrail: (trailSlug) => showResult(network.setFollowedSpellTrail(trailSlug), trailSlug ? 'Following spell trail' : 'Stopped following trail'),
  clearTarget: id => { if (selectedEntityTarget && targetKey(selectedEntityTarget) === id) selectedEntityTarget = null; },
  setTimeFraction: (fraction) => sendOwnerWorldUpdate(
    network.setWorldTime(authorityTickAtDayProgress(worldCalendarTick(), fraction)),
  ),
  shiftDay: (days) => sendOwnerWorldUpdate(
    network.setWorldTime(shiftAuthorityDay(worldCalendarTick(), days)),
  ),
  cycleWeather: () => sendOwnerWorldUpdate(
    network.setWorldWeather(nextWeatherMode(worldWeatherMode())),
  ),
  cycleWindDirection: () => sendOwnerWorldUpdate(
    network.setWorldWindDirection(nextWindDirectionMode(worldWindDirection())),
  ),
  toggleLightingEffects: () => {
    setLightingQuality(lightingQuality.requested === 'basic' ? 'dynamic' : 'basic');
  },
  setLightingModel,
  setLightingQuality,
  toggleCellarOrePreview: () => {
    cellarOrePreview = !cellarOrePreview;
    localStorage.setItem(CELLAR_ORE_PREVIEW_KEY, String(cellarOrePreview));
    setToast(`Cellar ore veins ${cellarOrePreview ? 'shown' : 'hidden'}`);
  },
  lookAtDay: look => look !== null && 'everybody' in look
    ? showResult(network.setWorldDayMinutes(look.everybody).then(() => dayLook.end()), `A day lasts ${look.everybody} minutes now, for everybody`)
    : setToast(dayLook.show(snapshotTimingClocks(latestSnapshot), look)),
  setQuestPinned: (questId, pinned) => showResult(
    network.setQuestPinned(questId, pinned).then(() => worldSounds.action('quest')), pinned ? 'Quest tracked' : 'Quest untracked',
  ),
  travelHearthFerry:(from,to)=>network.travelHearthFerry(from,to),
  claimOutdoorReward: (id) => network.claimOutdoorReward(id),
  abandonQuest: (questId) => showResult(network.abandonQuest(questId), 'Quest dropped'),
  setAppearance: (appearance) => showPredictedInventoryResult(network.setAppearance(appearance), 'Appearance updated'),
  prioritizeEquipmentSkill:(nodeId)=>showResult(network.prioritizeEquipmentSkill(nodeId),'Equipment skill priority updated'),
  purchaseSkillNode: (nodeId) => showReportedResult(network.purchaseSkillNode(nodeId), 'Skill rank learned'),
  resetSkillTree: (track) => showResult(network.resetSkillTree(track), `${skillTrackName(track)} tree reset`),
  dismissSkillPointNotice,
  setAudioVolume: (bus, value) => audio.setVolume(bus, value),
  setAudioBackground: (bus, enabled) => audio.setBackgroundPlayback(bus, enabled),
  setOverhead: (mode) => {
    setOverhead(mode);
    setToast(OVERHEAD_TOASTS[mode], 'info', 90);
  },
  setTouchControlPreferences: (preferences) => {
    touchControlPreferences = { swapped: preferences.swapped, bottomOffset: preferences.bottomOffset };
    touchControls.setPreferences(controlPreferences());
    writeTouchControlPreferences(localStorage, preferences);
  },
  changeCharacter: () => returnToCamp('change'),
  signOut: () => { rememberPlaying(false); location.assign('/?logout=1'); },
  quitToTitle: () => { rememberPlaying(false); saveGatewayHandoff(canvas); location.assign('/?menu=1'); },
  exitDelve: () => delve.open('leave'),
  toggleFullscreen,
  checkForClientUpdate: () => { void pwaClient.checkForUpdate(); },
  applyClientUpdate: () => pwaClient.applyUpdate(),
  openFieldMap: readChart,
  toggleOnlinePlayers: () => setOnlinePlayersVisible(!onlinePlayersVisible),
  // Goods that change places are seen to do so; only a refusal needs words.
  moveInventoryItem: (request) => showResult(network.moveInventoryItem({ ...request, fromContainer: inventoryAddress(request.fromContainer), toContainer: inventoryAddress(request.toContainer) }), null),
  quickMoveInventoryItem: (fromContainer, fromIndex, toContainers) => showResult(
    network.quickMoveInventoryItem(inventoryAddress(fromContainer), fromIndex, toContainers.map(inventoryAddress)), null,
  ),
  quickMoveAllInventoryItems: (itemKind, fromContainers, toContainers) => showPredictedInventoryResult(
    network.quickMoveAllInventoryItems(itemKind, fromContainers.map(inventoryAddress), toContainers.map(inventoryAddress)), null,
  ),
  distributeInventoryItem: (fromContainer, fromIndex, targets, quantity) => showResult(
    network.distributeInventoryItem(inventoryAddress(fromContainer), fromIndex, targets.map(inventoryTarget), quantity), null,
  ),
  inventoryCursorClick: (container, index, button) => showPredictedInventoryResult(
    network.inventoryCursorClick(inventoryAddress(container), index, button).catch((error: unknown) => {
      worldSounds.inventory(false);
      throw error;
    }), null,
  ),
  takeStowedContainer: (place) => { if (shownCargoBoat !== undefined) showResult(network.takeStowedContainer(shownCargoBoat, place), 'Taken off the ship'); },
  sortInventoryContainer: (container) => showPredictedInventoryResult(
    network.sortMenuContainer(inventoryAddress(container)), 'Storage sorted',
  ),
  inventoryCursorQuickCraft: (targets, mode) => showPredictedInventoryResult(
    network.inventoryCursorQuickCraft(targets.map(inventoryTarget), mode), null,
  ),
  inventoryCursorPickupAll: (containerOrder) => showPredictedInventoryResult(
    network.inventoryCursorPickupAll(containerOrder.map(inventoryAddress)), null,
  ),
  inventoryCursorSwapHotbar: (container, index, hotbarIndex) => showResult(
    network.inventoryCursorSwapHotbar(inventoryAddress(container), index, hotbarIndex), null,
  ),
  dropInventoryCursor: (button) => showPredictedInventoryResult(network.dropInventoryCursor(button), 'Item dropped'),
  throwMenuItem: (container, index, wholeStack) => showResult(
    network.throwMenuItem(inventoryAddress(container), index, wholeStack), 'Item dropped',
  ),
  returnInventoryCursor: () => { void network.returnInventoryCursor().catch(() => undefined); },
  craftInventoryRecipe: (recipeId, craftAll) => showResult(network.craftInventoryRecipe(recipeId, craftAll).then(() => worldSounds.action('craft')), craftAll ? 'Stack crafted' : 'Item crafted'),
  tryGoods: () => showResult(network.tryGoods().then(() => {
    // The world says nothing about a try that failed. What came of one lies in the hand, and learning it has its own words.
    if (network.view().inventoryCursor === null) setToast('Nothing comes of it', 'info'); else worldSounds.action('craft');
  }), null, undefined, TRY_FAILURES),
  makeAtStation: (recipeId, pieces) => showResult(network.makeAtStation(recipeId, pieces).then(() => { if (recipeAtGrid(latestSnapshot.content.registry.compiled.recipes[recipeId]?.station)) worldSounds.action('craft'); }), null, undefined, BENCH_FAILURES),
  benchWork: {
    start: (recipeId, pieces) => { const bench = latestSnapshot.activePlaceable; if (bench !== null) showResult(network.startWork(bench.id, recipeId, pieces), null, undefined, BENCH_FAILURES); },
    stop: () => showResult(network.stopWork(), null, undefined, BENCH_FAILURES),
    lay: () => { const bench = latestSnapshot.activePlaceable; if (bench !== null) showResult(network.layHide(bench.id), null, undefined, BENCH_FAILURES); },
    take: (place) => { const bench = latestSnapshot.activePlaceable; if (bench !== null) showResult(network.takeHide(bench.id, place), null, undefined, BENCH_FAILURES); },
  },
  alchemy: {
    study: (itemKind) => showResult(network.studyAlchemy(itemKind), null, undefined, ALCHEMY_FAILURES),
    begin: (batch) => showResult(network.beginAlchemy(batch), null, undefined, ALCHEMY_FAILURES),
    // A press that came a moment too early is nobody's mistake: the next one does it.
    hand: (act, at) => showResult(network.handAlchemy(act, at).catch((error: unknown) => { if (!String(error).includes('hands_are_busy')) throw error; }), null, undefined, ALCHEMY_FAILURES),
    fill: () => showResult(network.fillAlchemyVials(), null, undefined, ALCHEMY_FAILURES),
    take: () => showResult(network.takeAlchemy(), null, undefined, ALCHEMY_FAILURES),
    putAway: () => showResult(network.putAwayAlchemy(), null, undefined, ALCHEMY_FAILURES),
  },
  forging: {
    start: (recipeId) => showResult(network.startForging(recipeId), null, undefined, BENCH_FAILURES),
    pump: () => { playForgeSound('tool_swing', 0); showResult(network.pumpForge(), null, undefined, BENCH_FAILURES); },
    strike: (blow) => { playForgeSound('tool_clink', HAMMER_LANDS_MS); showResult(network.strikeForging(blow), null, undefined, BENCH_FAILURES); },
    quench: createForgingQuenchAction({
      hasHotWork: () => network.hotWork !== null,
      finishedLabel: () => {
        const recipe = latestSnapshot.content.registry.compiled.recipes[network.hotWork?.recipeId ?? ''];
        const name = recipe && latestSnapshot.content.registry.items.get(`item:${recipe.output.itemKind}`)?.displayName;
        return name ? `${name} finished` : null;
      },
      sendQuench: () => network.quenchForging(),
      onResult: (pending, successMessage) => showResult(pending, successMessage, undefined, BENCH_FAILURES),
    }),
    putDown: () => showResult(network.putDownForging(), null, undefined, BENCH_FAILURES),
  },
  bookbinding: {
    mendPage: (placeableId, trailSlug, pageNumber) => showResult(network.startPageMend(placeableId, trailSlug, pageNumber), 'Mending started', undefined, BENCH_FAILURES),
    bindChapter: (placeableId, trailSlug) => showResult(network.startChapterBind(placeableId, trailSlug), 'Binding started', undefined, BENCH_FAILURES),
    collect: (placeableId) => showResult(network.collectBookbindingJob(placeableId), 'Collected from bench', undefined, BENCH_FAILURES),
    cancel: (placeableId) => showResult(network.cancelBookbindingJob(placeableId), 'Stopped; everything returned', undefined, BENCH_FAILURES),
  },
  ghostFillCraftingRecipe: (recipeId) => showPredictedInventoryResult(
    network.fillCraftingRecipe(recipeId), 'Recipe pattern loaded', RECIPE_PLACE_FAILURES,
  ),
  closeCrafting: () => { void network.closeCrafting().catch(() => undefined); },
  closeChest: () => { closingEntityWindows.closedShown(performance.now()); void network.closeChest().catch(() => undefined); },
  closePlaceable: () => { closingEntityWindows.closedShown(performance.now()); void (latestSnapshot.hearthStashOpen?network.closeHearthStash():network.closePlaceable()).catch(() => undefined); },
  frameAction: (actionId) => showResult(network.frameAction(actionId), null),
}, (context, playerId, rect) => {
  drawPlayerHeadPortrait(context, art, dressedPlayer(playerId, undefined, 'portrait'), rect);
}, (context, target, rect) => {
  if (target.portrait.kind === 'player') {
    drawPlayerHeadPortrait(context, art, dressedPlayer(target.portrait.playerId, undefined, 'portrait'), rect);
    return;
  }
  if (target.portrait.kind === 'combat_target') {
    const scale = Math.min(rect.width, rect.height) / 32;
    drawUiAsset(
      context,
      art.archeryTarget,
      rect.x + (rect.width - 32 * scale) / 2,
      rect.y + (rect.height - 32 * scale) / 2,
      scale,
    );
    return;
  }
  const npc = latestSnapshot.npcs.find(row => target.targetId === `npc:${row.id}`);
  if (npc && drawResidentPortrait(context, npcLook(runtimeNpcDefinition(latestSnapshot.content.registry, npc), residentActivity(npc))
    ?? personEnemyLook(latestSnapshot.content.registry, latestSnapshot.outdoorEnemyProfiles?.get(npc.id)?.enemyKind), rect)) return;
  // A great foe shows the face of its plate.
  if (npc && isBossKind(npc.kind) && drawBossFace(context, npc.kind, rect)) return;
  drawNpcPortrait(context, art, target.portrait, rect);
}, (context, appearance, facing, rect) => {
  // The page shows the choice being made, in the clothes the player wears.
  drawPlayerPaperDoll(context, art, dressedPlayer(latestSnapshot.identityHex ?? '', appearance, 'doll'), facing, rect);
}, (context, rect, pixelsPerTile, trackingEnabled) => {
  const snapshot = latestSnapshot;
  const identityHex = snapshot.identityHex;
  const local = identityHex === null ? undefined : snapshot.players.get(identityHex);
  const centerWorldX = (local?.x ?? 0) / FIXED_UNITS_PER_PIXEL;
  const centerWorldY = (local?.y ?? 0) / FIXED_UNITS_PER_PIXEL;
  const centerTileX = Math.floor(centerWorldX / 16);
  const centerTileY = Math.floor(centerWorldY / 16);
  const seed = snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED;
  const version = snapshot.worldSeed?.version ?? SURVIVAL_WORLD_VERSION;
  // Topside: the chunk window (the authored map, S4c; nothing while none serves, S6). Other spaces
  // draw their own terrain.
  const minimap = hasPublishedGround(activeSpaceDefinition)
    ? worldSource.minimapTerrain(emptyTopsideWindow, snapshot.content.registry)
    : { terrain: spaceTerrainForSnapshot(snapshot), key: homesteadIslandKey() };
  const terrain = minimap.terrain;
  const columns = Math.ceil(rect.width / pixelsPerTile) + 2;
  const rows = Math.ceil(rect.height / pixelsPerTile) + 2;
  const firstTileX = Math.floor(centerTileX - columns / 2);
  const firstTileY = Math.floor(centerTileY - rows / 2);
  const coastPilot = sailing(snapshot) && sailingSkills(snapshot).pilot, fieldMap = carriedInstruments(snapshot).fieldMap;
  const room = roomMap(activeSpaceDefinition, terrain, roomPlanForSpace(snapshot.content.registry, activeSpaceDefinition.spaceId)?.plan.unmapped === true);
  const cacheKey = [
    activeSpaceDefinition.spaceId, room?.name,
    seed,
    version,
    centerTileX,
    centerTileY,
    identityHex, explored?.revision, roomsShown?.key, eyes?.key,
    columns, rows, coastPilot, fieldMap, !!nearSight?.forest?.open.size,
    ...(minimap.key === '' ? [] : [minimap.key]),
  ].join(':');
  // A room changes under one's feet: a wall is built, a cellar is dug.
  if (minimapTerrainCache?.key !== cacheKey || (room !== null && minimapTerrainCache.terrain !== terrain)) {
    const cacheCanvas = document.createElement('canvas');
    // One dot to a tile; the map draws it as large as its zoom asks for.
    cacheCanvas.width = columns;
    cacheCanvas.height = rows;
    const cacheContext = cacheCanvas.getContext('2d');
    if (cacheContext !== null) {
      const hazard = coastPilot ? coastHazards(boatCollision, centerTileX, centerTileY,
        (x, y) => ['water', 'freshwater'].includes(terrainBiomeAt(terrain, x, y))) : null;
      const chartSight = nearSight && { ...nearSight, forest: undefined };
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const x = firstTileX + column, y = firstTileY + row;
          // Sight ends where the glass does: the tile just past it fills the rim.
          cacheContext.fillStyle = nearSight?.forest?.open.size ? forestColor : mappedWood(terrain, x, y) && chartSight && within(chartSight, x + .5, y + .5) ? forestColor
            : roomsShown?.mapped(x, y) === false || eyes?.mapped(x, y) === false ? (room !== null ? room.color(-1, -1) : UNSEEN_LAND) : room !== null ? room.color(x, y) : hazard?.(x, y) === true ? COAST_HAZARD_COLOR : explored && nearSight && !within(nearSight, x + 0.5 + Math.sign(centerTileX - x), y + 0.5 + Math.sign(centerTileY - y))
            ? fieldMap ? explored.color(x, y) : UNSEEN_LAND : terrainColorAt(terrain, x, y);
          cacheContext.fillRect(column, row, 1, 1);
        }
      }
    }
    minimapTerrainCache = { key: cacheKey, terrain, canvas: cacheCanvas };
  }
  // The player's own tile lies under the middle of the glass.
  context.imageSmoothingEnabled = false;
  context.drawImage(minimapTerrainCache.canvas, rect.x + rect.width / 2 - (centerTileX - firstTileX + 0.5) * pixelsPerTile,
    rect.y + rect.height / 2 - (centerTileY - firstTileY + 0.5) * pixelsPerTile, columns * pixelsPerTile, rows * pixelsPerTile);
  const marker = (worldX: number, worldY: number, color: string, size: number): void => {
    if (!inSight(worldX, worldY) || !forestMarker(nearSight?.forest, worldX / 16, worldY / 16)) return;
    const x = rect.x + rect.width / 2 + (worldX / 16 - centerTileX - 0.5) * pixelsPerTile;
    const y = rect.y + rect.height / 2 + (worldY / 16 - centerTileY - 0.5) * pixelsPerTile;
    if (x < rect.x || y < rect.y || x >= rect.x + rect.width || y >= rect.y + rect.height) return;
    context.fillStyle = '#2b1914';
    context.fillRect(Math.round(x - size / 2 - 1), Math.round(y - size / 2 - 1), size + 2, size + 2);
    context.fillStyle = color;
    context.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
  };
  const perception = resourcePerceptionForSnapshot(snapshot);
  for (const ore of perception.minimapOre) {
    marker(ore.tileX * 16 + 8, ore.tileY * 16 + 8,
      ore.identified ? (CELLAR_ORE_PREVIEW_COLORS[ore.oreKind] ?? '#969696aa').slice(0, 7) : '#969696', 2);
  }
  for (const pool of perception.fishingPools) {
    marker(pool.tileX * 16 + 8, pool.tileY * 16 + 8, '#64b7e8', 3);
  }
  if (trackingEnabled) {
    for (const npc of snapshot.npcs) {
      if (npc.spaceId !== activeSpaceDefinition.spaceId) continue;
      marker(npc.x / FIXED_UNITS_PER_PIXEL, npc.y / FIXED_UNITS_PER_PIXEL, '#f1b34b', 3);
    }
    for (const player of snapshot.players) {
      const id = player.identity.toHexString();
      if (player.spaceId !== activeSpaceDefinition.spaceId || id === identityHex
        || snapshot.profiles.get(id)?.online !== true) continue;
      marker(player.x / FIXED_UNITS_PER_PIXEL, terrainContactWorldYForPlayer(player.y / FIXED_UNITS_PER_PIXEL), '#64b7e8', 3);
    }
  }
  const entrances = keenSensesEntrances(
    spaceEntrances(snapshot.content.registry, activeSpaceDefinition.spaceId, snapshot.portals)
      .filter(entrance => forestMarker(nearSight?.forest, entrance.tileX, entrance.tileY) && !(eyes?.still ?? roomsShown)?.hides(entrance.tileX * 16 + 8, entrance.tileY * 16 + 8)),
    explorerSkills(snapshot).keenSenses, centerTileX, centerTileY);
  for (const entrance of entrances) drawEntranceMarker(context, minimapEntrancePoint(rect, pixelsPerTile,
    entrance.tileX - centerTileX, entrance.tileY - centerTileY), entrance.leads);
});
const homesteadBuildPalette = new HomesteadBuildPalette(kitArt, itemArt, drainBuildPaletteActions,
  () => { if (homesteadBuildMode) toggleHomesteadBuildMode(); });
function drainBuildPaletteActions(): void {
  if (homesteadBuildPalette.takeConstructionApply()) applyConstructionProposal();
  if (homesteadBuildPalette.takeConstructionCancel()) constructionProposal = null;
  const expansion = homesteadBuildPalette.takeExpansionRequest();
  if (expansion !== null) showResult(network.purchaseResidenceExpansion(expansion.rank).catch(error => {
    homesteadBuildPalette.expansionFailed(expansion.scope, expansion.rank, expansion.token); throw error;
  }), 'Room expansion purchased');
  const upgrade = homesteadBuildPalette.takePurchaseRequest();
  furnitureMoves.cancel();
  if (homesteadBuildPalette.takeUndoMoveRequest()) showResult(furnitureMoves.undo(), 'Furniture move undone');
  if (upgrade !== null) showResult(network.purchaseHomesteadUpgrade(upgrade),
    `${sentenceCase(upgrade)} upgraded`);
}
let homesteadPaletteRegistry: OverworldView['content']['registry'] | null = null;
let homesteadPaletteEntries: HomesteadBuildPaletteModel['entries'] = [];
let furnishingPaletteEntries: HomesteadBuildPaletteModel['entries'] = [];
let homesteadPaletteUpgrades: HomesteadBuildPaletteModel['upgrades'] = [];

function homesteadUpgradeRank(
  snapshot: Pick<OverworldView, 'homesteadUpgrades' | 'activeFarmUpgrades' | 'content'>,
  mechanic: HomesteadUpgradeMechanic,
): number {
  return runtimeHomesteadUpgradeRank(
    snapshot.content.registry, [...(snapshot.activeFarmUpgrades ?? snapshot.homesteadUpgrades)], mechanic,
  );
}

let estateSkillCache: {
  registry: OverworldView['content']['registry'];
  rows: readonly { readonly nodeId: string; readonly rank: number }[];
  skills: ReturnType<typeof farmingSkillEffects>;
} | undefined;
function estateFarmingSkills(snapshot: Pick<OverworldView, 'content' | 'activeFarmSkillNodes'>) {
  const rows = [...(snapshot.activeFarmSkillNodes ?? [])];
  if (estateSkillCache?.registry === snapshot.content.registry
    && rows.length === estateSkillCache.rows.length
    && rows.every((row, index) => row === estateSkillCache!.rows[index])) return estateSkillCache.skills;
  const skills = farmingSkillEffects(snapshot.content.registry,
    Object.fromEntries(rows.map(row => [row.nodeId, row.rank])));
  estateSkillCache = { registry: snapshot.content.registry, rows, skills };
  return skills;
}

function cropDefinitionForSnapshot(
  snapshot: Pick<OverworldView, 'homesteadUpgrades' | 'activeFarmUpgrades' | 'content' | 'activeFarmSkillNodes'>,
  cropKind: string,
) {
  const definition = runtimeCropDefinition(snapshot.content.registry, cropKind);
  if (definition === null) return null;
  const rank = homesteadUpgradeRank(snapshot, 'soil');
  return farmingCropDefinition(rank === 0 ? definition : {
    ...definition,
    growthTicks: richSoilGrowthTicks(definition.growthTicks, rank),
  }, estateFarmingSkills(snapshot));
}

function cropAutomaticallyWateredForSnapshot(
  snapshot: Pick<OverworldView, 'placeables' | 'content'>,
  spaceId: number,
  tileX: number,
  tileY: number,
): boolean {
  return [...snapshot.placeables].some((placeable) => placeable.spaceId === spaceId
    && placeable.carriedBy === undefined
    && runtimeObjectIrrigatesTile(snapshot.content.registry, placeable, tileX, tileY));
}

function cropGreenhouseProtectedForSnapshot(
  snapshot: Pick<OverworldView, 'homesteads' | 'placeables' | 'content'>,
  spaceId: number,
): boolean {
  return snapshot.homesteads.get(spaceId) !== undefined
    && [...snapshot.placeables].some((placeable) => placeable.spaceId === spaceId
      && runtimeObjectProtectsCropSeasons(snapshot.content.registry, placeable)
      && placeable.carriedBy === undefined);
}

const npcInteractionUi = new NpcInteractionUi(kitArt, itemArt, {
  unlockHearthLegendaryRecipe: offer => network.unlockHearthLegendaryRecipe(offer.recipeId, offer.expectedContentHash, offer.expectedSeals),
  fulfillVillageOrder:offer=>network.fulfillVillageOrder(offer.id,offer.revision,offer.contentHash,offer.totalBronze),
  openWork: () => { const speaker = speakerId(latestSnapshot); void network.closeNpcDialogue().catch(() => undefined); openWorkBoard(speaker); },
  payUnionDues: (periods) => showReportedResult(network.payUnionDues(periods), 'Your union dues are paid'),
  leaveGuild: (guildId) => showReportedResult(network.leaveGuild(guildId), 'You left the guild'),
  chooseDialogueOption: (choiceId) => { if (!townLaw.answer(choiceId) && !answerSceneQuestion(choiceId)) showResult(network.chooseDialogueOption(choiceId), null); },
  sortBackpack: () => { showPredictedInventoryResult(network.sortMenuContainer('backpack'), 'Storage sorted'); },
  closeDialogue: () => { if (!townLaw.dismiss() && !closeSceneQuestion()) void network.closeNpcDialogue().catch(() => undefined); },
  buy: (lines) => showReportedResult(network.buyMerchantCart(lines), 'Purchase complete'),
  sell: (lines) => showReportedResult(network.sellMerchantCart(lines), 'Sale complete'),
}, (context, npcId, rect) => {
  const standsIn = latestSnapshot.questTalk?.standIn !== undefined;
  const own = [...latestSnapshot.ownShown, ...sceneStage.rows].find(row => (standsIn && 'standsFor' in row ? row.standsFor === npcId : row.npcId === npcId));
  if (own?.kind === 'thing') { drawOwnThing(context, own, latestSnapshot.content, art, objectPresentations, rect); return; }
  if (own !== undefined) { drawResidentPortrait(context, ownFigure(own), rect); return; }
  const npc = network.npcRow(npcId);
  if (npc === undefined) {
    // An escort may already be on patrol again when the last words are spoken.
    if (townLaw.talk?.npcId === npcId) {
      const speaker = runtimeNpcDefinition(latestSnapshot.content.registry, { id: npcId, kind: '' });
      drawResidentPortrait(context, npcLook(speaker, 'standing'), rect);
    }
    return;
  }
  const profile = latestSnapshot.wildlifeProfiles.get(npcId);
  if (drawResidentPortrait(context, npcLook(runtimeNpcDefinition(latestSnapshot.content.registry, npc), residentActivity(npc)), rect)) return;
  drawNpcPortrait(context, art, {
    npcKind: npc.kind,
    ...(profile === undefined ? {} : { species: profile.species }),
    variant: profile?.variant ?? 0,
  }, rect, 'head');
});
const tradeUi = new TradeUi(kitArt, itemArt, {
  acceptRequest: (tradeId) => showResult(network.acceptTradeRequest(tradeId), 'Trade opened'),
  declineRequest: (tradeId) => showResult(network.declineTrade(tradeId), 'Trade declined'),
  cancel: (tradeId) => showResult(network.cancelTrade(tradeId), 'Trade cancelled'),
  offerItem: (tradeId, cell, tradeSlot, quantity) => showResult(
    network.setTradeOfferItem(tradeId, cell, tradeSlot, quantity), 'Offer updated',
  ),
  removeItem: (tradeId, tradeSlot) => showResult(
    network.removeTradeOfferItem(tradeId, tradeSlot), 'Item removed from offer',
  ),
  offerBronze: (tradeId, amount) => showResult(
    network.setTradeOfferBronze(tradeId, amount), 'Money offer updated',
  ),
  setAccepted: (tradeId, accepted, revision) => showResult(
    network.setTradeAccepted(tradeId, accepted, revision), accepted ? 'Trade accepted' : 'Acceptance cleared',
  ),
});
const questTracker = new QuestTracker(
  kitArt,
  (questId) => { overworldUi.openQuest(questId); },
);

/** The notice board that is read now, by its content id. It closes when the reader walks away or another window opens. */
let boardRead: string | null = null;
const villageBoard = new GameVillageBoard(kitArt, { artwork: itemArt, contentRegistry: () => latestSnapshot.content.registry, onClose: () => { boardRead = null; updateVillageBoard(); },
  onBring: ({ id, totalBronze, itemName }) => {
    const brought = network.bringVillageOrder(id, totalBronze);
    showResult(brought, `Brought the ${itemName}`, undefined, BOARD_FAILURES); return brought;
  },
  onGive: (bronze) => {
    if (boardRead === null) return Promise.resolve();
    const given = network.giveToVillage(boardRead, bronze);
    showResult(given, `You gave ${coinWords(bronze)} to the village`, undefined, BOARD_FAILURES); return given;
  }, });
function updateVillageBoard(): void {
  const board = boardRead === null || predicted === null || !boardAvailable() ? undefined : boardsHere(latestSnapshot.content.registry, activeSpaceDefinition.spaceId).find(({ id }) => id === boardRead);
  if (board === undefined || !besideBoardAt(board, predicted!.position)) boardRead = null;
  const [width, height] = touchControlViewport();
  const { villageWorks: works, villageThanks: thanks, villageGift, wallet, playerCells } = latestSnapshot, purseBronze = wallet?.balanceBronze ?? 0n, nowMicros = BigInt(Date.now()) * 1_000n;
  villageBoard.update(boardRead === null ? null : { ...boardModel(latestSnapshot.content.registry, board!, latestSnapshot.boardOrders, playerCells.carried(), nowMicros), gifts: boardGifts(board!, { works, thanks, own: villageGift.get('own'), purseBronze }) }, { width, height }, toastTicks > 0 ? toast : null);
}
/** The mailbox that is used now, as the world names it. It closes when somebody walks away or another window opens. */
let mailboxUsed: string | null = null;
const mailboxes = new Mailboxes(), mailNews = new MailNews();
const boxesHere = () => mailboxes.here(latestSnapshot.content.registry, latestSnapshot.placeables, activeSpaceDefinition.spaceId);
/** Does something at the mailbox that is open, and says what came of it. */
function atMailbox(act: (box: string) => Promise<void> | null, says: string | null): Promise<void> {
  const done = mailboxUsed === null ? null : act(mailboxUsed);
  if (done === null) return Promise.resolve();
  showResult(done, says, undefined, MAIL_FAILURES); return done;
}
const mail = new GameMail(kitArt, { artwork: itemArt, contentRegistry: () => latestSnapshot.content.registry, onClose: () => { mailboxUsed = null; updateMail(); },
  onOpen: (id) => { worldSounds.action('read'); return atMailbox((box) => network.openLetter(box, BigInt(id)), null); },
  onDrop: (id) => atMailbox((box) => network.dropLetter(box, BigInt(id)), 'The letter is gone'),
  onPay: (id) => atMailbox((box) => network.payLetterBill(box, BigInt(id)), 'Paid'),
  onShutOut: (id) => atMailbox(() => network.shutOutWriter(BigInt(id)), 'No more letters from them'),
  onLetIn: (id) => atMailbox(() => network.letInWriter(BigInt(id)), 'They may write to you again'),
  onFriendsOnly: (friendsOnly) => atMailbox(() => network.setLettersFromFriendsOnly(friendsOnly), friendsOnly ? 'Only friends may write to you now' : 'Everybody may write to you now'),
  onSend: ({ to, answers, text, express }) => atMailbox((box) => {
    const person = answers === null ? latestSnapshot.friends.find(({ state, name }) => state === 'friend' && name === to)?.identity : latestSnapshot.letters.get(BigInt(answers))?.writer;
    return network.sendLetter({ box, person, name: to, text, express });
  }, `Your letter to ${to} is on its way`),
  onSendParcel: (friendId, { id, itemKind, itemName, quantity }, express) => {
    const friend = latestSnapshot.friends.find(({ identity }) => identity.toHexString() === friendId), cell = [...latestSnapshot.playerCells.carried()].find(({ container, index }) => `${container}:${index}` === id);
    return friend === undefined || cell === undefined ? Promise.resolve()
      : atMailbox((board) => network.sendParcel({ board, friend: friend.identity, inventoryContainer: cell.container, inventoryIndex: cell.index, itemKind, quantity, express }), `The ${itemName} is on its way to ${friend.name}`);
  },
  onTake: (id) => atMailbox((box) => network.takeParcel(box, BigInt(id)), 'The parcel is in your bag') });
function updateMail(): void {
  const { content: { registry }, letters, parcels, friends, shutOut, mailChoice, playerCells, wallet } = latestSnapshot;
  const used = mailboxUsed === null || predicted === null || !boardAvailable() || villageBoard.open || company.open ? undefined : boxesHere().find(({ placed }) => mailboxId(placed) === mailboxUsed);
  if (used === undefined || !besideMailboxAt(registry, used.placed, predicted!.position)) mailboxUsed = null;
  const [width, height] = touchControlViewport();
  mail.update(mailboxUsed === null ? null : mailModel(registry, used!.kind, { letters, parcels, friends, shutOut, friendsOnly: mailChoice.get('own')?.friendsOnly ?? false, cells: playerCells.carried(),
    purseBronze: wallet?.balanceBronze ?? 0n, nowMicros: BigInt(Date.now()) * 1_000n }), { width, height }, toastTicks > 0 ? toast : null);
}
const fishNews = new FishNews(), restNews = new RestNews(), treasureNews = new TreasureNews();
/** Where the own character stands, in tiles. */
function standsAt(): CompassPlace | null {
  return predicted === null ? null : { spaceId: activeSpaceDefinition.spaceId, tileX: Math.floor(predicted.position.x / TILE_SIZE_FIXED), tileY: Math.floor(predicted.position.y / TILE_SIZE_FIXED) };
}
/** The treasure map in the hand: says again where the cross is, or asks the world to draw one or to dig. */
function readTreasureMap(): void {
  const here = standsAt(), spot = latestSnapshot.treasure.get('own'), { registry } = latestSnapshot.content; if (here === null) return;
  if (treasureOnlyLooks(registry, spot, here, BigInt(Date.now()) * 1_000n)) { worldSounds.action('read'); setToast(treasureSays(registry, spot, here), 'info', 240); return; }
  showResult(network.useTreasureMap(), null, undefined, TREASURE_FAILURES);
}
let fishBookOpen = false;
const fishBook = new GameFishBook(kitArt, { artwork: itemArt, contentRegistry: () => latestSnapshot.content.registry, onClose: () => { fishBookOpen = false; updateFishBook(); } });
/** Season, night and rain at the fishing pools now. */
function fishingHourNow(): FishingHour { return fishingHour(worldCalendarTick(), worldWeatherMode(), worldDayMinutes()); }
function updateFishBook(): void {
  if (fishBookOpen && (selectedItem(latestSnapshot) !== ANGLERS_NOTEBOOK || !boardAvailable() || villageBoard.open || mail.open || company.open)) fishBookOpen = false;
  const [width, height] = touchControlViewport();
  fishBook.update(fishBookOpen ? fishBookRows(latestSnapshot.content.registry, latestSnapshot.fishRecords, latestSnapshot.fishBest, fishingHourNow()) : null, { width, height });
}
function readFishBook(): void { fishBookOpen = true; worldSounds.action('read'); updateFishBook(); retainedUi.reconcile(); }
/** Once a frame: says what somebody has caught, where the cross on their map is, and that they are rested. */
function tellFishNews(): void {
  if (!latestSnapshot.connected || latestSnapshot.identityHex === null) return;
  const news = fishNews.read(`${latestSnapshot.identityHex}:${network.sessionGeneration}`, latestSnapshot.content.registry, latestSnapshot.fishRecords);
  if (news !== null) setToast(news, 'success', 180);
  const here = standsAt(), treasure = here === null ? null : treasureNews.read(`${latestSnapshot.identityHex}:${network.sessionGeneration}`, latestSnapshot.content.registry, latestSnapshot.treasure.get('own'), here);
  if (treasure !== null) setToast(treasure, 'success', 240);
  if (toastTicks > 0) return;
  const rest = restNews.read(`${latestSnapshot.identityHex}:${network.sessionGeneration}`, latestSnapshot.content.registry, latestSnapshot.rest.get('own')?.extraLeft ?? 0n);
  if (rest !== null) setToast(rest, 'info', 240);
}
/** The stall of the market that is looked at now. It closes as the notice board does. */
let marketRead: string | null = null;
const marketNews = new MarketNews();
function marketView() {
  return { registry: latestSnapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, player: predicted?.position ?? { x: 0, y: 0 }, me: latestSnapshot.identityHex, nowMicros: BigInt(Date.now()) * 1_000n, stalls: network.marketStalls };
}
function answeredAtMarket(done: Promise<void>, says: string): Promise<void> { showResult(done, says, undefined, MARKET_FAILURES); return done; }
const marketStall = new GameMarketStall(kitArt, { artwork: itemArt, contentRegistry: () => latestSnapshot.content.registry, onClose: () => { marketRead = null; updateMarketStall(); },
  onRent: (days) => answeredAtMarket(network.rentMarketStall(days), 'The stall is yours'),
  onLayOut: ({ id, itemKind, itemName, quantity }, priceBronze) => {
    const cell = [...latestSnapshot.playerCells.carried()].find(({ container, index }) => `${container}:${index}` === id);
    return cell === undefined ? Promise.resolve() : answeredAtMarket(network.layOutMarketGood({ inventoryContainer: cell.container, inventoryIndex: cell.index, itemKind, quantity, priceBronze }), `${quantity} ${itemName} on the stall`);
  },
  onTakeBack: ({ id, itemName }) => answeredAtMarket(network.takeMarketGood(BigInt(id)), `${itemName} back in your bag`),
  onBuy: ({ id, itemName, priceBronze }, quantity) => answeredAtMarket(network.buyMarketGood(BigInt(id), quantity, priceBronze), `Bought ${quantity} ${itemName}`) });
function updateMarketStall(): void {
  const view = marketRead === null || predicted === null || !boardAvailable() ? null : marketView();
  if (view === null || stallHere(view)?.stall.id !== marketRead) marketRead = null;
  const [width, height] = touchControlViewport();
  marketStall.update(marketRead === null ? null : marketModel({ ...view!, goods: network.marketGoods, guilds: ownGuilds(latestSnapshot), purseBronze: latestSnapshot.wallet?.balanceBronze ?? 0n, cells: latestSnapshot.playerCells.carried() }), { width, height }, toastTicks > 0 ? toast : null);
}
function boardAvailable(): boolean {
  return retainedUiAvailable() && overworldUi.openWindow === null && !characterNamePrompt.isActive && !npcInteractionUi.active && !tradeUi.active && !onlinePlayersVisible && !chatOverlay.isOpen;
}
const PARTY_SIZE = 5;
let companyOpen = false;
const companyNews = new CompanyNews();
function companyFacts(): CompanyFacts<Identity> {
  const { identityHex, clock, party, partyInvites, friends, profiles } = latestSnapshot;
  return { me: identityHex ?? '', nowTick: clock?.authorityTick ?? 0n, party, invites: partyInvites, friends,
    players: [...profiles].filter(({ online }) => online), mostInParty: PARTY_SIZE, titleOf: (hex) => villageTitle(latestSnapshot.content.registry, latestSnapshot.villageThanks.get(hex)?.rank) };
}
const company = new GameCompany(kitArt, { onClose: () => setCompanyOpen(false), onAction: (group, row, action) => {
  const act = companyAction(group, row, action);
  if (act === null) return Promise.resolve();
  showResult(act.does, act.says, undefined, COMPANY_FAILURES); return act.does;
} });
function companyAction(group: string, row: string | null, action: string): { readonly does: Promise<void>; readonly says: string } | null {
  if (group === 'party' && action === 'leave') return { does: network.leaveParty(), says: 'You left the party' };
  const friend = group === 'friends' || group === 'asked' ? [...latestSnapshot.friends].find(({ id }) => String(id) === row) : undefined;
  const invite = group === 'invites' ? [...latestSnapshot.partyInvites].find(({ partyId }) => String(partyId) === row) : undefined;
  const member = group === 'party' ? latestSnapshot.party.get(row ?? '') : undefined, player = group === 'others' ? latestSnapshot.profiles.get(row ?? '') : undefined;
  if (invite !== undefined) return action === 'join' ? { does: network.acceptPartyInvite(invite.partyId), says: `You play with ${invite.name}` } : { does: network.declinePartyInvite(invite.partyId), says: 'You said no' };
  if (member !== undefined && action === 'remove') return { does: network.removePartyMember(member.identity), says: `${member.name} is out of the party` };
  const someone = friend ?? (player === undefined ? undefined : { identity: player.identity, name: player.displayName });
  if (someone === undefined) return null;
  if (action === 'invite') return { does: network.inviteToParty(someone.identity), says: `You asked ${someone.name} to join` };
  if (action === 'ask' || action === 'yes') return { does: network.askFriend(someone.identity), says: action === 'yes' ? `${someone.name} is your friend now` : `You asked ${someone.name}` };
  if (action === 'whisper') { setCompanyOpen(false); openRetainedChatWith(`/w ${someone.name} `); return null; }
  return friend !== undefined && action === 'drop' ? { does: network.dropFriend(friend.id), says: group === 'asked' ? 'You said no' : 'Taken off your list' } : null;
}
function companyAvailable(): boolean {
  return retainedUiAvailable() && overworldUi.openWindow === null && !characterNamePrompt.isActive && !npcInteractionUi.active && !tradeUi.active && !onlinePlayersVisible && !chatOverlay.isOpen && !villageBoard.open && !marketStall.open && !mail.open && !fishBook.open && !workBoard.open;
}
let companyCall: string | null = null;
function setCompanyOpen(open: boolean): void {
  // The line that says to look here has done its work.
  if (open && companyCall === toast) toastTicks = 0;
  companyOpen = open; updateCompany(); retainedUi.reconcile();
}
function updateCompany(): void {
  // Another window that opens takes its place.
  if (companyOpen && !companyAvailable()) companyOpen = false;
  const [width, height] = touchControlViewport();
  company.update(companyOpen ? companyGroups(companyFacts()) : null, { width, height }, toastTicks > 0 ? toast : null);
}
/** Once a frame: a line on the screen when somebody new asks something, or the post has come. */
function tellCompanyNews(): void {
  if (!latestSnapshot.connected || latestSnapshot.identityHex === null || (latestSnapshot.partyInvites.size === 0 && latestSnapshot.friends.size === 0 && latestSnapshot.parcels.size === 0 && latestSnapshot.letters.size === 0 && !companyOpen)) return;
  // It waits while another window covers the screen.
  if (!companyAvailable()) return;
  const session = `${latestSnapshot.identityHex}:${network.sessionGeneration}`, news = companyNews.read(session, companyFacts());
  if (news !== null && !companyOpen) { companyCall = `${news}. ${touchControls.available ? 'Look in the player list' : 'Press U'}`; setToast(companyCall, 'info', 200); }
  if (toastTicks > 0) return;
  const post = mailNews.read(session, latestSnapshot.content.registry, latestSnapshot.letters, latestSnapshot.parcels, BigInt(Date.now()) * 1_000n);
  if (post !== null) setToast(post, 'info', 200);
}
const onlineRoster = new GameOnlinePlayers(kitArt, {
  onManage: manageOnlinePlayer,
  onClose: () => setOnlinePlayersVisible(false),
  // The roster's whisper glyph closes it and opens chat with the whisper command for that name.
  onWhisper: name => { setOnlinePlayersVisible(false); openRetainedChatWith(`/w ${name} `); },
  onCompany: () => { setOnlinePlayersVisible(false); setCompanyOpen(true); },
});
overworldUi.enableRetainedFeedback();
const gameFeedback = new GameFeedback(kitArt, {
  onOpenRewards: (sessionKey, count) => {
    if (feedbackNoticeAvailable() && touchControls.available && sessionKey === feedbackSessionKey()
      && skillPointNotice === null && latestSnapshot.outdoorRewards?.size === count) overworldUi.openWindow = 'outdoor-rewards';
  },
  onOpenSkillNotice: expected => activateFeedbackNotice(expected, true),
  onDismissSkillNotice: expected => activateFeedbackNotice(expected, false),
});
let feedbackNoticeValue: SkillPointNotice | null = null;
let feedbackNoticeRevision = 0;
function currentSkillNoticeId(): string {
  if (feedbackNoticeValue !== skillPointNotice) { feedbackNoticeValue = skillPointNotice; feedbackNoticeRevision++; }
  return String(feedbackNoticeRevision);
}
function feedbackSessionKey(): string {
  return `${latestSnapshot.identityHex}:${network.sessionGeneration}:${latestSnapshot.connected}:${activeSpaceDefinition.spaceId}:${latestSnapshot.rogueRun?.id ?? ''}`;
}
function feedbackNoticeAvailable(): boolean {
  return retainedUiAvailable() && overworldUi.openWindow === null && !chatOverlay.isOpen && !onlinePlayersVisible
    && !characterNamePrompt.isActive && !npcInteractionUi.active && !tradeUi.active;
}
function feedbackHudProjection(now: number, height: number): Omit<GameFeedbackModel['hud'], 'notice'> {
  const hud = overworldUi.feedbackHud(now);
  // At the smallest logical bounds, keep the actionable notice and rejection
  // message readable. The passive interaction prompt returns with the space.
  return { ...hud, prompt: height < 160 && skillPointNotice !== null && feedbackNoticeAvailable() ? null : hud.prompt };
}
function activateFeedbackNotice(expected: GameSkillNoticeScope, open: boolean): void {
  const notice = skillPointNotice;
  if (!feedbackNoticeAvailable() || notice === null || expected.sessionKey !== feedbackSessionKey()
    || expected.noticeId !== currentSkillNoticeId() || expected.track !== notice.track || expected.points !== notice.points) return;
  if (open) overworldUi.openSkillTrack(notice.track);
  dismissSkillPointNotice();
}
/** The person the player speaks with. */
function speakerId(snapshot: OverworldView): string | undefined {
  const { activeDialogue } = snapshot;
  return activeDialogue === null ? undefined : [...snapshot.content.registry.npcs.values()].find(({ runtimeId }) => String(runtimeId) === String(activeDialogue.npcId))?.id;
}
const workBoard = new GameWorkBoard(kitArt, { artwork: itemArt, contentRegistry: () => latestSnapshot.content.registry, dish: (sprite) => supperArt?.[sprite],
  onAction: (id) => { void workDesk.act(id); }, onClose: () => closeWorkBoard() });
workDesk.onChange = () => updateWorkBoard();
const chartWindow = new GameFieldMap(kitArt, () => closeChart());
/** The end of a talk takes the world a moment, so the board may open over it. */
function workBoardAvailable(): boolean {
  return retainedUiAvailable() && overworldUi.openWindow === null && !characterNamePrompt.isActive && !tradeUi.active && !onlinePlayersVisible && !delve.blocking && !npcInteractionUi.shopOpen
    && !villageBoard.open && !marketStall.open && !mail.open && !fishBook.open && !company.open && !sceneStage.hidesHud;
}
function updateWorkBoard(): void {
  const [width, height] = touchControlViewport(), model = workOpen && workBoardAvailable() ? workDesk.model(workSpeaker) : null;
  if (model === null) workOpen = false;
  workBoard.update(model, { width, height, touch: touchControls.available }, workSpeaker === undefined ? workDesk.firstTab : 'jobs');
}
function openWorkBoard(speaker?: string): void {
  workSpeaker = speaker; workOpen = true; workDesk.forget(); loadSupperArt(); updateWorkBoard(); retainedUi.reconcile();
  if (workOpen) void workDesk.act('check');
}
function closeWorkBoard(): void { workOpen = false; updateWorkBoard(); retainedUi.reconcile(); }
function onlinePlayersScope(): string {
  return `${latestSnapshot.identityHex}:${network.sessionGeneration}:${activeSpaceDefinition.spaceId}`;
}
function canManageOnlinePlayers(): boolean {
  return latestSnapshot.connected && latestSnapshot.identityHex !== null
    && latestSnapshot.homesteads.get(activeSpaceDefinition.spaceId)?.owner.toHexString() === accountHexOf(latestSnapshot.identityHex);
}
function updateOnlinePlayers(): void {
  const [width, height] = touchControlViewport();
  const frameWidth = Math.min(400, Math.max(0, width - 8));
  const frameHeight = Math.min(330, Math.max(0, height - 8));
  onlineRoster.setBounds({ x: Math.round((width-frameWidth)/2), y: Math.round((height-frameHeight)/2), width: frameWidth, height: frameHeight }, width, height);
  onlineRoster.update({ scopeKey: onlinePlayersScope(), identityHex: latestSnapshot.identityHex,
    visible: onlinePlayersVisible && retainedUiAvailable() && !characterNamePrompt.isActive && !npcInteractionUi.active && !tradeUi.active,
    heldTab: rosterOpenedByHeldTab, canManage: canManageOnlinePlayers(), players: onlinePlayerEntries(latestSnapshot) });
}
function setOnlinePlayersVisible(visible: boolean, heldTab = false): void {
  onlinePlayersVisible = visible;
  rosterOpenedByHeldTab = visible && heldTab;
  updateOnlinePlayers(); retainedUi.reconcile(); syncRetainedText();
}
function releaseOnlinePlayersTab(): boolean {
  if (!rosterOpenedByHeldTab) return false;
  setOnlinePlayersVisible(false); return true;
}
function manageOnlinePlayer(request: OnlinePlayerManagementRequest): void {
  if (!onlinePlayersVisible || !retainedUiAvailable() || characterNamePrompt.isActive || npcInteractionUi.active || tradeUi.active || !canManageOnlinePlayers()
    || request.scopeKey !== onlinePlayersScope() || request.expectedIdentityHex === latestSnapshot.identityHex) return;
  const profile = latestSnapshot.profiles.get(request.expectedIdentityHex);
  if (profile === undefined || !profile.online) return;
  const currentRole = homesteadRoleOn(latestSnapshot.homesteadMembers, activeSpaceDefinition.spaceId, request.expectedIdentityHex);
  if (currentRole !== request.expectedRole) return;
  const kick = request.intent === 'remove';
  const role = kick ? null : nextHomesteadMemberRole(currentRole);
  if (role === null) showResult(network.removeHomesteadMember(profile.identity, kick),
    kick ? 'Homestead member removed and kicked' : 'Homestead member removed');
  else showResult(network.setHomesteadMemberRole(profile.identity, role), `Homestead role: ${sentenceCase(role)}`);
}

function retainedUiAvailable(): boolean {
  return !interfaceHidden && worldClientReady() && !overworldUi.blockingUpdatePromptVisible
    && latestSnapshot.rogueRun?.phase !== 'reward' && !delve.blocking;
}
retainedUi.register({ id: 'character-name', priority: 1000, root: characterNamePrompt.root,
  active: () => retainedUiAvailable() && characterNamePrompt.isActive, blocking: () => true });
const overlayRoots = overworldUi.enableRetainedOverlays(kitArt);
const bossHud = new BossHud(kitArt);
const bossLean = new BossLean();
const delve: DelveGate = new DelveGate({
  art: kitArt,
  open: () => !interfaceHidden && worldClientReady() && !overworldUi.blockingUpdatePromptVisible,
  free: () => overworldUi.openWindow === null && !npcInteractionUi.active && !tradeUi.active && !onlinePlayersVisible && !characterNamePrompt.isActive,
  missing: () => setToast('The Delve did not load. Reload the game to go down.', 'failure'),
  touch: () => touchControls.available, still: () => reducedMotionPreference.matches || readReducedMotion(),
  choose: slot => inPlayerWords(network.chooseRogueReward(slot)), leaveTrader: () => inPlayerWords(network.skipRogueReward()),
  start: () => { portalTransitionStartedAtMs = performance.now(); return inPlayerWords(network.startDelveRun(chartInHand())); },
  climb: () => {
    portalTransitionStartedAtMs = performance.now();
    encounter.abandon(portalTransitionStartedAtMs / 1000);
    return inPlayerWords(network.abandonRogueRun());
  },
  enterDoor: enterRogueDoor,
  figures: {
    item: (c, itemKind, x, y, size) => overworldUi.itemPicture(c.context, itemKind, x, y, size),
    // A figure stands nine pixels above the lower edge of its cell.
    player: (c, x, y, zoom) => drawPlayerPaperDoll(c.context, art, dressedPlayer(latestSnapshot.identityHex ?? '', ownAppearanceSelection(latestSnapshot) ?? DEFAULT_PLAYER_APPEARANCE, 'doll'), 'down', { x: x - 16 * zoom, y: y - 31 * zoom, width: 32 * zoom, height: 40 * zoom }),
  },
  // The guardians have no body of their own yet: the bar shows the enemy that stands there.
  face: (c, x, y, s) => {
    const npc = delveGuardian(latestSnapshot);
    if (npc !== undefined) drawNpcPortrait(c.context, art, { npcKind: npc.kind, variant: 0 }, { x, y, width: s, height: s }, npc.kind.includes('slime') ? 'full' : 'head');
  },
});
const delveRoomStage = new DelveRoomStage(), delveSounds = new DelveSounds();
/** The ground that the chart in the hand shows, or ''. */
function chartInHand(): string {
  return /^delve_chart_([a-z]+)$/u.exec(selectedItemRow(latestSnapshot)?.itemKind ?? '')?.[1] ?? '';
}
const NO_EXITS: OverworldView['rogueRoomExits'] = new KeyedStore();
const farmDeed = new FarmDeedGate({ art: kitArt, still: () => reducedMotionPreference.matches || readReducedMotion(),
  open: () => FARM_LAND_OPEN && retainedUiAvailable() && overworldUi.openWindow === null && !npcInteractionUi.active && !tradeUi.active && !onlinePlayersVisible && !characterNamePrompt.isActive });
const campPreview = new CampPreview();
const campVisitorVisible = (id: string) => latestTargetableEntities.some(({ target }) => target.kind === 'player' && target.id === id);
let campRefusal: PitchRefusal | null = 'camp_needs_ground';
const bedroll = new NoticeCard<{ key: string }, 'sleep' | 'pack'>(kitArt, 'camp-bed', 'Your camp',
  () => 'Sleep to leave the world and rest. Pack up to take your things with you.',
  [['sleep', 'Sleep', 'success'], ['pack', 'Pack up', 'primary']], (_ask, answer) => {
    if (answer === 'sleep') returnToCamp('change');
    else showResult(network.changeIslandCamp(null), 'Camp packed. Your goods come back as room opens in your bag.');
  });
const farmKnocks = new FarmKnocks();
const unionReminder = new UnionReminder();
/** Opens when a farmer answers a knock. */
const farmVisitor = new FarmVisitorCard(kitArt, (ask, answer) => {
  const visit = [...network.farmVisits].find(({ id }) => id === ask.key);
  if (visit !== undefined) showResult(network.answerFarmVisitor(visit.account, answer), answer === 'no' ? 'Not today' : answer === 'friend' ? `${ask.name} is a friend of the farm now` : `${ask.name} may come in`);
});
/** The farm one stands on, whether it is one's own, and who has asked to come in. */
function farmDoorView(snapshot: OverworldView) {
  const home = homesteadOfSpace(snapshot.homesteads, activeSpaceDefinition.spaceId);
  return { registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, player: predicted?.position ?? { x: 0, y: 0 }, tick: snapshot.clock?.authorityTick ?? 0n,
    home, own: home !== undefined && snapshot.identityHex !== null && home.owner.toHexString() === accountHexOf(snapshot.identityHex), visits: network.farmVisits, placeables: snapshot.placeables };
}
/** A refusal as the screens of the Delve print it. */
function inPlayerWords(promise: Promise<void>): Promise<void> {
  return promise.catch((error: unknown) => { throw new Error(failureToastText(error)); });
}
/** An ending opens by itself for this long after the run; later it only shows on the board by the way down. */
const DELVE_ENDING_TICKS = BigInt(10 * 60 * AUTHORITY_HZ);
const DELVE_GOODS = 3;
/** What the thumbs press, in units of the interface. */
function thumbControlRects(width: number, height: number): readonly UiRect[] {
  if (!touchControls.visible) return [];
  const thumbs = touchControlLayout(width, height, touchControlPreferences), radius = thumbs.joystickRadius;
  return [thumbs.interactButton, thumbs.secondaryButton, thumbs.jumpButton, thumbs.dodgeButton, thumbs.blockButton, { x: thumbs.joystickCenter.x - radius, y: thumbs.joystickCenter.y - radius, width: radius * 2, height: radius * 2 }];
}
/** What a sheet over the world leaves in sight, and the small buttons it may cover in a low window. */
function hudObstacles(width: number, height: number): { readonly keep: readonly UiRect[]; readonly cover: readonly UiRect[] } {
  const places = overworldUi.hudPlaces, thumbs = thumbControlRects(width, height);
  if (places === null) return { keep: thumbs, cover: [] };
  const [hotbar, ...small] = places.rest;
  return { keep: [places.map, places.bars, places.effects, places.target, hotbar, ...thumbs].filter(rect => rect !== null && rect !== undefined), cover: small };
}
function delveModel(snapshot: OverworldView, width: number, height: number, toScreen: (x: number, y: number) => { readonly x: number; readonly y: number }): DelveGateModel | null {
  const vitals = resolvedPlayerVitals(snapshot);
  if (!network.gameplayReady || snapshot.identityHex === null || vitals === null || predicted === null) return null;
  const { registry } = snapshot.content, { rogueRun: run, delveRecord: record } = snapshot, player = predicted.position, guardian = delveGuardian(snapshot);
  const worn = [...snapshot.playerCells.container('equipment')].filter(row => row.quantity > 0), bar = [...snapshot.playerCells.container('hotbar')].filter(row => row.quantity > 0);
  const strikes = (row: { readonly itemKind: string }, how: 'melee' | 'ranged'): boolean => (runtimeWeaponBaseDamageCenti(registry, row.itemKind, how) ?? 0) > 0;
  const armed = [...worn, ...bar].filter(row => strikes(row, 'melee') || strikes(row, 'ranged')), goes = new Set([...armed, ...worn].map(row => row.itemKind));
  const stays = new Set([...snapshot.playerCells.container('backpack')].filter(row => row.quantity > 0 && !goes.has(row.itemKind)).map(row => row.itemKind));
  const near = (tileX: number, tileY: number, tiles: number): number | null => {
    const point = tileInteractionPoint(tileX, tileY), away = (point.x - player.x) ** 2 + (point.y - player.y) ** 2;
    return away <= (tiles * TILE_SIZE_FIXED) ** 2 ? away : null;
  };
  const exits = run?.phase === 'doors' ? [...snapshot.rogueRoomExits] : [];
  const closest = exits.map(exit => ({ slot: exit.slot, away: near(exit.tileX, exit.tileY, ROGUE_DOOR_REACH_FIXED / TILE_SIZE_FIXED) })).filter(row => row.away !== null).sort((a, b) => a.away! - b.away!)[0]?.slot;
  const tick = snapshot.clock?.authorityTick ?? 0n;
  return {
    sessionKey: `${snapshot.identityHex}:${network.sessionGeneration}`, registry, run,
    offers: [...snapshot.rogueRewardOffers].sort((a, b) => a.slot - b.slot), owned: [...snapshot.rogueRunUpgrades],
    finds: (snapshot.delveState?.finds ?? []).map(({ itemKind, secured, loose }) => ({ itemKind, safe: secured, loose })), keys: snapshot.delveState?.keys ?? 0,
    weapons: { sword: armed.some(row => strikes(row, 'melee')), bow: armed.some(row => strikes(row, 'ranged')) },
    health: [Math.max(0, Math.ceil(vitals.health / 100)), Math.max(1, Math.round(vitals.maxHealth / 100))],
    guardian: guardian === undefined ? null : { name: guardian.displayName, now: guardian.health, full: snapshot.rogueEnemyProfiles.get(guardian.id)?.maxHealth ?? guardian.health },
    doors: exits.map(exit => ({ slot: exit.slot, kind: exit.destinationKind, side: exit.direction === 'east' || exit.direction === 'west' ? exit.direction : 'north',
      ...toScreen(exit.tileX * 16 + 8, exit.tileY * 16 + 8), near: exit.slot === closest })),
    clear: delveClearRoom(overworldUi.hudPlaces, width, height, thumbControlRects(width, height)),
    record, wins: snapshot.delveWins.get(snapshot.identityHex) ?? 0, recent: record !== null && tick - record.endedTick < DELVE_ENDING_TICKS,
    tentOf: fillNames('{first:npc:marlow}', registry.definitions), goes: [...goes].slice(0, DELVE_GOODS), stays: [...stays].slice(0, DELVE_GOODS),
    near: activeSpaceDefinition.generator === 'delve_lobby' || (activeSpaceDefinition.runEntrances ?? []).some(entry => near(entry.tileX, entry.tileY, entry.reachTiles + 6) !== null),
  };
}
function enterRogueDoor(slot: number): void {
  const exit = [...latestSnapshot.rogueRoomExits].find(row => row.slot === slot);
  portalTransitionStartedAtMs = performance.now();
  showResult(network.chooseRogueDoor(slot), exit === undefined ? 'Into the next room' : `Entering ${exit.label}`);
}
retainedUi.register({ id: 'update-ready', priority: 1200, root: overlayRoots.update,
  active: () => !interfaceHidden && overworldUi.blockingUpdatePromptVisible, blocking: () => true });
for (const host of [...delve.hosts(), ...farmDeed.hosts()]) retainedUi.register(host);
retainedUi.register({ id: 'camp-bed', priority: 780, root: bedroll.root, active: () => retainedUiAvailable() && bedroll.active, blocking: () => true });
retainedUi.register({ id: 'farm-visitor', priority: 780, root: farmVisitor.root, active: () => retainedUiAvailable() && farmVisitor.active && !tradeUi.active && !npcInteractionUi.active && !characterNamePrompt.isActive, blocking: () => true });
const hudRoots = overworldUi.enableRetainedHud(kitArt, surface => { retainedUi.focus(`hud-${surface}`); });
for (const surface of ['zoneMinimap', 'hotbarVitals', 'targetEffects'] as const) retainedUi.register({
  id: `hud-${surface}`, root: hudRoots[surface], priority: 50,
  active: () => retainedUiAvailable() && overworldUi.retainedHudVisible(surface) && overworldUi.openWindow === null
    && !characterNamePrompt.isActive && !npcInteractionUi.active && !tradeUi.active && !onlinePlayersVisible && !chatOverlay.isOpen,
  blocking: () => false,
});
const inventoryMenuRoot = overworldUi.enableRetainedInventory(kitArt);
const readingRoots = overworldUi.enableRetainedReading(kitArt);
const characterRoots = overworldUi.enableRetainedCharacter(kitArt);
for (const window of ['character', 'statistics', 'skills'] as const) retainedUi.register({ id: `character-${window}`, priority: 500,
  root: characterRoots[window], active: () => retainedUiAvailable() && overworldUi.openWindow === window && overworldUi.retainedCharacterActive
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible, blocking: () => true });
const systemMenuRoot = overworldUi.enableRetainedSystem(kitArt);
retainedUi.register({ id: 'system-menus', priority: 850, root: systemMenuRoot,
  active: () => retainedUiAvailable() && overworldUi.retainedSystemActive
    && !tradeUi.active && (!npcInteractionUi.active || sceneStage.playing) && !onlinePlayersVisible, blocking: () => true });
retainedUi.register({ id: 'scene-skip', priority: 825, root: sceneSkip.root,
  active: () => retainedUiAvailable() && sceneSkip.active && overworldUi.openWindow === null
    && !characterNamePrompt.isActive && !tradeUi.active && !onlinePlayersVisible, blocking: () => false });
const tradeBenchRoot = overworldUi.enableRetainedBench(kitArt);
retainedUi.register({ id: 'trade-bench', priority: 500, root: tradeBenchRoot,
  active: () => retainedUiAvailable() && overworldUi.retainedBenchActive
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible, blocking: () => true });
retainedUi.register({ id: 'small-windows', priority: 500, root: overworldUi.enableRetainedSmall(kitArt),
  active: () => retainedUiAvailable() && overworldUi.retainedSmallActive
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible, blocking: () => true });
retainedUi.register({ id: 'inventory-menus', priority: 500, root: inventoryMenuRoot,
  active: () => retainedUiAvailable() && overworldUi.retainedInventoryActive
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible,
  blocking: () => true });
for (const window of ['quests', 'help'] as const) retainedUi.register({ id: `reading-${window}`, priority: 500,
  root: readingRoots[window], active: () => retainedUiAvailable() && overworldUi.openWindow === window
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible, blocking: () => true });
retainedUi.register({ id: 'npc-interaction', priority: 800, root: npcInteractionUi.root,
  active: () => retainedUiAvailable() && npcInteractionUi.active && !tradeUi.active, blocking: () => true });
retainedUi.register({ id: 'player-trade', priority: 900, root: tradeUi.root,
  active: () => retainedUiAvailable() && tradeUi.active, blocking: () => true });
retainedUi.register({ id: 'field-map', priority: 815, root: chartWindow.root, active: () => retainedUiAvailable() && chartWindow.open, blocking: () => true });
retainedUi.register({ id: 'work-board', priority: 810, root: workBoard.root, active: () => workBoardAvailable() && workBoard.open, blocking: () => true });
retainedUi.register({ id: 'online-players', priority: 750, root: onlineRoster.root,
  active: () => retainedUiAvailable() && onlineRoster.active && !characterNamePrompt.isActive && !tradeUi.active && !npcInteractionUi.active,
  blocking: () => true });
retainedUi.register({ id: 'market-stall', priority: 740, root: marketStall.root, active: () => boardAvailable() && marketStall.open, blocking: () => true });
retainedUi.register({ id: 'fish-book', priority: 738, root: fishBook.root, active: () => boardAvailable() && fishBook.open, blocking: () => true });
retainedUi.register({ id: 'village-board', priority: 740, root: villageBoard.root, active: () => boardAvailable() && villageBoard.open, blocking: () => true });
retainedUi.register({ id: 'mail', priority: 740, root: mail.root, active: () => boardAvailable() && mail.open, blocking: () => true });
retainedUi.register({ id: 'company', priority: 745, root: company.root, active: () => companyAvailable() && company.open, blocking: () => true });
retainedUi.register({ id: 'build-palette', priority: 200, root: homesteadBuildPalette.root,
  active: () => retainedUiAvailable() && homesteadBuildMode && overworldUi.openWindow === null
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible, blocking: () => false });
retainedUi.register({ id: 'quest-tracker', priority: 100, root: questTracker.root,
  active: () => retainedUiAvailable() && questTracker.isActive && overworldUi.questTrackerVisible && !characterNamePrompt.isActive
    && !tradeUi.active && !npcInteractionUi.active && !onlinePlayersVisible && overworldUi.openWindow === null,
  blocking: () => false });
retainedUi.register({ id: 'feedback-notice', priority: 175, root: gameFeedback.roots.notice,
  active: () => feedbackNoticeAvailable() && gameFeedback.noticeActive, blocking: () => false });
retainedUi.register({ id: 'touch-controls', priority: 25, root: touchControls.root,
  active: () => touchControls.visible && !touchControlsBlocked(), blocking: () => false });
retainedUi.register({ id: 'chat', priority: 150, root: chatOverlay.root,
  active: () => retainedUiAvailable() && chatOverlay.active && !chatInteractionBlocked(), blocking: () => false });
const retainedText = new UiTextBridge(canvas, () => retainedUi.focusedElement,
  event => retainedUi.key(event), element => retainedUiClientRect(retainedUi.hostRect(element), canvas.getBoundingClientRect(),
    { width: renderer.cssWidth, height: renderer.cssHeight }, safeAreaInsets, currentUiScale()), () => {});
let nativeChatOwner = false;
function handleRetainedTextBlur(): void {
  if (nativeChatOwner && !retainedPointers.hasCapture) chatOverlay.blurInput();
  nativeChatOwner = false;
  // A deferred height change need not emit another resize after the keyboard closes.
  const host = canvasHostViewport(canvas);
  if (host.width !== renderer.cssWidth || host.height !== renderer.cssHeight) {
    worldTouchInput.reset();
    resize();
  }
}
retainedText.input.addEventListener('blur', handleRetainedTextBlur);
function syncRetainedText(): void {
  // Both event and frame synchronization obey the Safari capture boundary.
  if (retainedPointers.hasCapture) return;
  retainedText.sync();
  nativeChatOwner = retainedUi.focusedElement?.props['editor'] === chatOverlay.editor;
}
function openRetainedChat(event: Pick<KeyboardEvent, 'key' | 'repeat'> & Partial<Pick<KeyboardEvent, 'isComposing' | 'ctrlKey' | 'metaKey' | 'altKey'>>): boolean {
  if (chatInteractionBlocked() || !chatOverlay.handleGlobalKeyDown(event)) return false;
  retainedUi.focus('chat'); syncRetainedText(); return true;
}
function openRetainedChatWith(initialValue: string): void {
  if (chatInteractionBlocked() || !chatOverlay.active) return;
  chatOverlay.open(initialValue); retainedUi.focus('chat'); syncRetainedText();
}
// Install before recovery and legacy capture listeners so cancelled tails cannot
// become a new command on whichever modal appeared during the gesture.
const retainedPointers = new RetainedUiPointers(canvas, window, retainedUi, event => {
  const [x, y] = pointerUiPosition(event); return { x, y };
}, syncRetainedText, event => {
  const [x, y] = pointerUiPosition(event);
  overworldUi.systemCursorMove({ x, y });
});
import.meta.hot?.dispose(() => {
  closeChart(); seaSheet?.close(); travel.closeWindow(); townLaw.closeWindow();
  gameFeedback.dispose(); touchControls.dispose(); gameHelm.dispose(); onlineRoster.dispose(); villageBoard.dispose(); marketStall.dispose(); mail.dispose(); fishBook.dispose(); company.dispose(); workBoard.dispose(); chartWindow.dispose(); overworldUi.disposeRetainedHud(); delve.dispose(); overworldUi.disposeRetainedOverlays();
  retainedText.input.removeEventListener('blur', handleRetainedTextBlur);
  retainedPointers.dispose(); retainedText.dispose(); retainedUi.dispose(); chatOverlay.dispose();
  npcInteractionUi.dispose(); characterNamePrompt.dispose(); questTracker.dispose(); farmDeed.dispose(); farmVisitor.dispose(); bedroll.dispose(); tradeUi.dispose(); homesteadBuildPalette.dispose(); overworldUi.disposeRetainedInventory(); overworldUi.disposeRetainedReading(); overworldUi.disposeRetainedCharacter(); overworldUi.disposeRetainedSystem(); overworldUi.disposeRetainedBench(); overworldUi.disposeRetainedSmall();
});

/** The stage a quest is in. Absent for one that was taken before there were stages: it is in its first. */
function questStageOf(snapshot: OverworldView, questId: string): string | undefined {
  for (const run of snapshot.questRuns) if (run.questId === questId) return run.stage;
  return undefined;
}

const questsKnown = new WeakMap<OverworldView['content']['registry'], Map<string, QuestDefinition | null>>();
/** A quest as its stage has it. Reading it from the quest's own graph is work, and the list of quests asks in every frame. */
function questNow(registry: OverworldView['content']['registry'], questId: string, stage: string | undefined): QuestDefinition | null {
  let known = questsKnown.get(registry);
  if (known === undefined) questsKnown.set(registry, known = new Map());
  const key = `${questId}:${stage ?? ''}`, before = known.get(key);
  if (before !== undefined) return before;
  const definition = runtimeQuestDefinition(registry, questId, stage);
  known.set(key, definition);
  return definition;
}

let countedItems: { readonly key: readonly unknown[]; readonly counts: ReadonlyMap<string, number> } | undefined;
/** How many of each kind the player has with them, pouches included. Every person with a quest asks for it in every frame. */
function itemsWithMe(snapshot: OverworldView): ReadonlyMap<string, number> {
  const debug = snapshot.survival?.debugBackpackSlots ?? 0, pockets = explorerSkills(snapshot).deepPockets;
  const key = [snapshot.content.registry, snapshot.playerCells, snapshot.playerCells.revision, snapshot.inventoryCursor, snapshot.filledCells, snapshot.filledCells?.revision, debug, pockets];
  if (countedItems === undefined || key.some((part, index) => part !== countedItems!.key[index])) {
    countedItems = { key, counts: carriedItemCounts(snapshot.content.registry, snapshot.playerCells.carried(), snapshot.inventoryCursor, snapshot.filledCells, debug, pockets) };
  }
  return countedItems.counts;
}

function questLogEntries(snapshot: OverworldView): QuestLogEntry[] {
  const statistics = new Map([...snapshot.playerStatistics].map((row) => [
    `${row.statisticKind}:${row.subjectKind}`,
    row.value,
  ]));
  const itemCounts = itemsWithMe(snapshot);
  const source = {
    statistic: (kind: string, subject: string) => statistics.get(`${kind}:${subject}`) ?? 0n,
    itemCount: (itemKind: string) => itemCounts.get(itemKind) ?? 0,
  };
  const entries = [...snapshot.quests].filter((row) => row.state !== 'turned_in').flatMap((row): QuestLogEntry[] => {
    const definition = questNow(snapshot.content.registry, row.questId, questStageOf(snapshot, row.questId));
    if (definition === null) return [];
    const baselines = Object.fromEntries([...snapshot.questBaselines]
      .filter((baseline) => baseline.questId === row.questId)
      .map((baseline) => [baseline.objectiveId, baseline.value]));
    const currentSource={...source,equipmentCount:(category:'weapon'|'body')=>{
      const objective=definition.objectives.find(item=>item.kind==='equipment'&&item.category===category);
      const row=[...snapshot.questBaselines].find(item=>item.questId===definition.id&&item.objectiveId===objective?.id);
      return Number(row?.currentValue??0n);
    },furnishingCount:(category:import('@orchard/sim').HearthFurnishingCategory)=>{
      const objective=definition.objectives.find(item=>item.kind==='furnishing'&&item.category===category);
      const row=[...snapshot.questBaselines].find(item=>item.questId===definition.id&&item.objectiveId===objective?.id);
      return Number(row?.currentValue??0n);
    }};
    const objectives = definition.objectives.map((objective) => {
      const progress = questObjectiveProgress(definition, objective, baselines[objective.id] ?? 0n, currentSource);
      const progressLabel = progress.components.length === 1
        ? `${progress.components[0]!.current}/${progress.components[0]!.target}`
        : progress.components.map((component) => {
        const name = liveItemDefinition(snapshot, component.label)?.displayName ?? component.label.replaceAll('_', ' ');
        return `${component.current}/${component.target} ${name}`;
      }).join(', ');
      return {
        label: progress.complete ? objective.label : questGoalWords(objective.label, cropCalendarOffsetForSnapshot(snapshot), snapshot.clock?.authorityTick ?? 0n),
        complete: progress.complete,
        ...(progressLabel.length === 0 ? {} : { progress: progressLabel }),
      };
    });
    // Nothing is left to do here, so somebody is waiting to hear of it.
    const next = objectives.every(({ complete }) => complete) ? questNextPerson(snapshot.content.registry, row.questId, questStageOf(snapshot, row.questId)) : null;
    if (next !== null) objectives.push({ label: `Speak with ${fillNames(`{first:${next}}`, snapshot.content.registry.definitions)}`, complete: false });
    return [{
      id: row.questId,
      title: definition.title,
      summary: definition.summary,
      state: row.state === 'complete' ? 'complete' : 'active',
      pinned: row.pinned,
      objectives,
      rewards: questRewards(snapshot, definition),
      ...questGiver(snapshot, definition),
    }];
  });
  if (overworldUi.openWindow !== 'quests') return entries;
  const compass = carriedInstruments(snapshot).compass;
  return [...entries.map((entry) => compass && entry.pinned && questGoalNow(snapshot, entry) !== null ? { ...entry, compass } : entry), ...finishedQuests(snapshot)];
}
/** What a quest gives, each with what its picture needs. */
function questRewards(snapshot: OverworldView, { id, rewards }: QuestDefinition): QuestLogReward[] {
  const purse = coinPurseFromBronze(rewards.bronze);
  const prefix = snapshot.content.registry.quests.get(`quest:${id}`)?.contract ? 'Up to ' : '';
  return [
    ...([['gold', purse.gold], ['silver', purse.silver], ['bronze', purse.bronze]] as const).flatMap(([coin, count]) => Number(count) > 0 ? [{ label: `${prefix}${count} ${coin}`, coin }] : []),
    ...rewards.experience.map(({ amount, track }) => ({ label: `${amount} ${skillTrackName(track)} XP`, track })),
    ...rewards.items.map(({ count, itemKind }) => ({ label: `${count} ${liveItemDefinition(snapshot, itemKind)?.displayName ?? itemKind.replaceAll('_', ' ')}`, itemKind })),
  ];
}
function questGiver(snapshot: OverworldView, { giverNpcId }: QuestDefinition): { readonly giver?: string } {
  const id = giverNpcId.toString();
  for (const person of snapshot.content.registry.npcs.values()) if (person.retired !== true && person.runtimeId === id) return { giver: person.displayName };
  return {};
}
let finished: { readonly key: readonly unknown[]; readonly entries: readonly QuestLogEntry[] } | undefined;
/** The quests that were handed in, the last one first. There are ever more of them, so they are only put together again when one is added or a minute has gone by. */
function finishedQuests(snapshot: OverworldView): readonly QuestLogEntry[] {
  const { registry } = snapshot.content, now = snapshot.clock?.authorityTick ?? 0n, key = [registry, snapshot.quests, snapshot.quests.revision, now / BigInt(AUTHORITY_HZ * 60)];
  if (finished === undefined || key.some((part, index) => part !== finished!.key[index])) finished = { key, entries: [...snapshot.quests].filter((row) => row.state === 'turned_in').sort((a, b) => Number((b.turnedInTick ?? 0n) - (a.turnedInTick ?? 0n))).flatMap((row): QuestLogEntry[] => {
    const definition = questNow(registry, row.questId, questStageOf(snapshot, row.questId)); if (definition === null) return [];
    return [{ id: row.questId, title: definition.title, summary: definition.summary, state: 'done', pinned: false, objectives: definition.objectives.map(({ label }) => ({ label, complete: true })), rewards: questRewards(snapshot, definition),
      ...questGiver(snapshot, definition), ...(row.turnedInTick === undefined ? {} : { when: agoWords(Number(now - row.turnedInTick) / AUTHORITY_HZ) }) }];
  }) };
  return finished.entries;
}

function questTrackerEntries(entries: readonly QuestLogEntry[]): QuestTrackerEntry[] {
  return entries.filter((entry) => entry.pinned).map((entry) => ({
    id: entry.id,
    title: entry.title,
    complete: entry.state === 'complete',
    objectives: entry.objectives.map((objective) => objective.complete
      ? `[Done] ${objective.label}`
      : `${objective.progress === undefined ? '' : `${objective.progress} `}${objective.label}`),
  }));
}

const homeMemory = new HomeMemory(explorationWorld, () => localStorage);
/** Where a followed quest goes on, as far as the game knows. */
function questGoalNow(snapshot: OverworldView, quest: QuestLogEntry): CompassPlace | null {
  const { registry } = snapshot.content, definition = questNow(registry, quest.id, questStageOf(snapshot, quest.id));
  return definition && questGoalPlace(registry, definition, quest.state === 'complete', index => quest.objectives[index]?.complete === true, (id: bigint) => {
    const at = (row: typeof snapshot.ownShown[number]): { spaceId: number; x: number; y: number } => ({ spaceId: row.spaceId, x: row.tileX * TILE_SIZE_FIXED, y: row.tileY * TILE_SIZE_FIXED });
    // Somebody or something of the quest's own. What lies hidden stays hidden.
    const own = snapshot.ownShown.find(row => row.npcId === id && (row.kind === 'person' || row.glint));
    if (own !== undefined) return at(own);
    if (!network.isGoneForMe(id)) return snapshot.npcs.get(id);
    const standIn = snapshot.ownShown.find(row => row.standsFor === id);
    return standIn === undefined ? null : at(standIn);
  }, { authorityTick: snapshot.clock?.authorityTick ?? 0n, calendarTick: calendarTickForSnapshot(snapshot) }, questNextPerson(registry, quest.id, questStageOf(snapshot, quest.id)));
}
/** The arrows of the Pocket Compass on the round map. */
function compassMarksNow(snapshot: OverworldView, quests: readonly QuestLogEntry[]): readonly UiRoundMapMark[] {
  if (predicted === null || nearSight?.forest?.open.size) return [];
  const here = { spaceId: activeSpaceDefinition.spaceId, tileX: Math.floor(predicted.position.x / TILE_SIZE_FIXED), tileY: Math.floor(predicted.position.y / TILE_SIZE_FIXED) };
  const { registry } = snapshot.content, account = snapshot.identityHex === null ? null : accountHexOf(snapshot.identityHex);
  let farm: CompassPlace | undefined;
  for (const row of snapshot.homesteads) if (row.owner.toHexString() === account) farm = { spaceId: TOPSIDE_SPACE_ID, tileX: row.overworldTileX, tileY: row.overworldTileY };
  return compassMarks({ registry, outdoors: activeSpaceDefinition.environment === 'outdoor', home: homeMemory.at(account, farm), treasure: [...snapshot.playerCells.carried()].some(({ itemKind, quantity }) => itemKind === TREASURE_MAP && quantity > 0) ? snapshot.treasure.get('own') ?? null : null, doors: snapshot.portals,
    here, goals: quests.filter(quest => quest.pinned).flatMap(quest => { const place = questGoalNow(snapshot, quest); return place ? [place] : []; }) })
    .filter(mark => forestMarker(nearSight?.forest, here.tileX + mark.x, here.tileY + mark.y));
}

/** A quest-authored private resource is derived from private progress rather
 * than a public world_resource row, so other clients never see or target it. */
function personalQuestResource(snapshot: OverworldView): WorldResource | null {
  for (const quest of snapshot.quests) {
    if (quest.state !== 'active') continue;
    const definition = questNow(snapshot.content.registry, quest.questId, questStageOf(snapshot, quest.questId));
    if (definition === null) continue;
    const authored = definition.world?.personalResource;
    if (authored === undefined) continue;
    const objective = definition.objectives.find(({ id }) => id === authored.objectiveId);
    if (objective?.kind !== 'statistic') continue;
    const resourceDefinition = runtimeResourceDefinition(
      snapshot.content.registry, authored.resourceKind,
    );
    if (resourceDefinition === null) continue;
    const baseline = [...snapshot.questBaselines].find((row) => (
      row.questId === quest.questId && row.objectiveId === objective.id
    ))?.value ?? 0n;
    const lifetime = [...snapshot.playerStatistics].find((row) => (
      row.statisticKind === objective.statisticKind && row.subjectKind === objective.subjectKind
    ))?.value ?? 0n;
    const progressed = lifetime > baseline ? lifetime - baseline : 0n;
    const remainingBig = objective.count > progressed ? objective.count - progressed : 0n;
    const remaining = Number(remainingBig);
    if (remaining <= 0) continue;
    return {
      id: authored.resourceId,
      kind: authored.resourceKind,
      tileX: authored.tileX,
      tileY: authored.tileY,
      chunkX: Math.floor(authored.tileX / 16),
      chunkY: Math.floor(authored.tileY / 16),
      health: remaining,
      depleted: false,
      spaceId: authored.spaceId,
      growthStage: 3,
      regrowthProgress: 24,
      miningClass: '',
      richness: remaining,
      maximumRichness: Number(objective.count),
      yieldProgress: 0,
      yieldsProduced: Number(objective.count) - remaining,
      producedOre: false,
      spawnSiteId: 0n,
      activationOrdinal: 0,
      respawnAtTick: 0n,
      miningClaimedBy: undefined,
      miningPartyId: undefined,
      miningClaimUntilTick: 0n,
      definitionId: resourceDefinition.id,
      fruitReadyAtTick: 0n,
    };
  }
  return null;
}

const selectWorldResources = resourceListSelector<WorldResource>();
function worldResourcesIncludingPersonalQuest(snapshot: OverworldView): readonly WorldResource[] {
  return selectWorldResources(snapshot.resources, personalQuestResource(snapshot));
}

function questMarkerForNpc(snapshot: OverworldView, npcId: bigint): 'offer' | 'complete' | null {
  const states = new Map([...snapshot.quests].map((row) => [row.questId, row.state]));
  const state = (questId: string) => states.get(questId);
  return questSignOver(snapshot.content.registry, npcId, {
    state,
    run: (questId) => { for (const row of snapshot.questRuns) if (row.questId === questId) return questRunFromRow(row); return null; },
    // What this screen does not know, no sign speaks of. The menu of the person comes from the world and knows it.
    facts: {
      statistic: (kind, subject) => { for (const row of snapshot.playerStatistics) if (row.statisticKind === kind && row.subjectKind === subject) return row.value; return 0n; },
      itemCount: (itemKind) => itemsWithMe(snapshot).get(itemKind) ?? 0,
      questState: (questId) => (state(questId) ?? 'available') as 'available', bronze: snapshot.wallet?.balanceBronze ?? 0n,
    },
  });
}

function worldCalendarTick(): bigint {
  return calendarTickForSnapshot(latestSnapshot);
}

/** Real minutes of a day. The showers and the wind come by the clock of the people. */
function worldDayMinutes(): number { return dayMinutesOf(cropCalendarOffsetForSnapshot(latestSnapshot)); }

function worldWeatherMode(): WeatherMode {
  const mode = latestSnapshot.environment?.weatherMode ?? 'auto';
  return isWeatherMode(mode) ? mode : 'auto';
}

function worldWindDirection(): WindDirectionMode {
  const direction = latestSnapshot.wind?.direction ?? 'auto';
  return isWindDirectionMode(direction) ? direction : 'auto';
}

function sendOwnerWorldUpdate(request: Promise<void>): void {
  void request.catch((error: unknown) => {
    setFailureToast(error);
  });
}

const OVERHEAD_TOASTS: Readonly<Record<OverheadMode, string>> = { bars: 'Health bars, and names where you point', names: 'Health bars and names', off: 'Nothing above heads' };
function setOverhead(mode: OverheadMode): void {
  overhead = mode;
  try {
    if (overheadIdentity !== null) writePlayerOverhead(overheadIdentity, mode, localStorage);
  } catch {
    // Storage can be unavailable in privacy modes; the in-memory toggle still works.
  }
}

function resize(): void {
  renderer.resize();
  safeAreaInsets = canvasSafeAreaInsets(canvas);
  const minimum = renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16);
  worldZoomTarget = Math.max(minimum, Math.min(MAX_WORLD_ZOOM, worldZoomTarget));
  worldZoom = Math.max(minimum, Math.min(MAX_WORLD_ZOOM, worldZoom));
}

function hudBottomInset(): number {
  // Keep the world full bleed and reserve the gesture area only for touch UI.
  return touchControls.available ? safeAreaInsets.bottom : 0;
}

function hudViewportCss(): { readonly width: number; readonly height: number } {
  return insetCanvasViewport(renderer.cssWidth, renderer.cssHeight, {
    ...safeAreaInsets,
    bottom: hudBottomInset(),
  });
}

function interfaceView(): InterfaceView {
  return { ...hudViewportCss(), dpr: renderer.dpr, touch: touchControls.available };
}

const autoUiScale = createAutoInterfaceScale();
function currentUiScale(): number {
  return heldUiScale ?? autoUiScale(readInterfaceSize(), interfaceView());
}

function softwareKeyboardInset(uiScale: number): number {
  if (!chatOverlay.isOpen || window.visualViewport === null) return 0;
  const visualBottom = window.visualViewport.offsetTop + window.visualViewport.height;
  // The canvas may retain its pre-keyboard height until the editor loses focus.
  const obscuredCssPixels = renderer.cssHeight - visualBottom;
  // Ignore browser chrome and count the gesture area only once.
  return obscuredCssPixels < 80 ? 0 : Math.max(0, obscuredCssPixels - hudBottomInset()) / uiScale;
}

/** The weapon in the hand of the player (wiki: Systems/Weapon Kinds). */
let blowKind = '', lastBlow: { readonly move: string; readonly readyTick: bigint } | null = null;
const blowClock = (now = performance.now()): bigint => BigInt(Math.floor(now / AUTHORITY_TICK_MS));
const shieldKind = (): string => latestSnapshot.playerCells.get({ container: 'equipment', index: OFF_HAND_EQUIPMENT_INDEX })?.itemKind ?? '';
const blocking = (): boolean => latestSnapshot.combatState?.kind === 'block';
const weaponArts = (): boolean => combatSkills(latestSnapshot).weaponArts;
function blowBook(): BlowBook {
  const registry = latestSnapshot.content.registry, kind = selectedItem(latestSnapshot), blows = weaponBlows(registry, kind);
  return { next: nextLightMove(lastBlow, blowClock(), blows?.follow ?? 0), blow: move => move === 'push' ? shieldGuard(registry, shieldKind())?.push ?? null : blows?.[move] ?? null };
}
/** What the blow costs now, or null when the thing in the hand cannot strike. Says why not. */
function blowCost(move: SeenMove, kind: string): number | null {
  const rejection = itemActionRejection(selectedItemRow(latestSnapshot), /* a blow needs no arrows */ [], () => null, value => runtimeDurabilityDefinition(latestSnapshot.content.registry, value) !== null);
  if (rejection !== null) { setFailureToast(new Error(rejection)); return null; }
  const balance = runtimeCharacterCombatBalance(latestSnapshot.content.registry), base = runtimeVigourDefinition(latestSnapshot.content.registry, kind)?.costCenti, blow = blowBook().blow(move);
  if (balance === null || base === undefined || blow === null) return null;
  const cost = resolveModifierTarget('toolVigourCost', Math.ceil(base * blow.cost / 100), snapshotPlayerModifiers(latestSnapshot), balance), stats = latestSnapshot.stats;
  if (stats !== null && (optimisticVigourCenti ?? stats.vigourCenti) < cost) { vigourDenyTicks = 24; setToast('Insufficient vigour', 'failure', 90); return null; }
  return cost;
}
/** Tells the world, one after the other; a wind-up it refuses ends the blow here too. */
function tellBlow(phase: 'begin' | 'fire' | 'cancel', move: BlowMove | 'push', token: number | null): void {
  const send = async (again: boolean): Promise<void> => {
    try { await network.useSelected('secondary', { phase, actionId: move }); } catch (error) {
      // The line was a little faster than the arm: once more.
      if (phase === 'fire' && again && error instanceof Error && error.message.includes('blow_not_ready')) { await new Promise(done => { setTimeout(done, AUTHORITY_TICK_MS); }); return send(false); }
      throw error;
    }
  };
  void send(true).catch((error: unknown) => {
    if (token !== null) localActionPresentation.reject(token); if (phase === 'cancel') return; blowInput.reject();
    if (!(error instanceof Error && /combat_recovery|blow_already_begun|blow_not_begun/.test(error.message))) setFailureToast(error);
  }).finally(() => { if (phase === 'fire') optimisticVigourCenti = null; });
}
const blowInput: BlowInput = new BlowInput({
  begin: (move, shown) => {
    const kind = selectedItem(latestSnapshot); if (blowCost(shown, kind) === null) return false;
    blowKind = kind; tellBlow('begin', move, startPredictedAction(blowAction(shown, false))); return true;
  },
  grow: () => { const before = blowBook().blow('light')?.windup ?? 0; tellBlow('begin', 'heavy', startPredictedAction(blowAction('heavy', false), before * AUTHORITY_TICK_MS)); },
  fire: (shown, again) => {
    const now = performance.now(), blow = blowBook().blow(shown), cost = again > 0 ? 0 : blowCost(shown, blowKind) ?? 0;
    if (latestSnapshot.stats !== null && again === 0) optimisticVigourCenti = Math.max(0, (optimisticVigourCenti ?? latestSnapshot.stats.vigourCenti) - cost);
    if (blow !== null && again === 0) lastBlow = { move: shown, readyTick: blowClock(now) + BigInt(blow.strike * (blow.strikes ?? 1) + blow.recovery) };
    ownHitStop.strike(shown, now); if (blow !== null) for (const sound of blowSounds(blow, weaponKindOf(latestSnapshot.content.registry, blowKind)?.id ?? '')) audio.emit(sound);
    tellBlow('fire', shown === 'second' ? 'light' : shown, again > 0 ? null : startPredictedAction(blowAction(shown, true)));
    if (again === 0) glanceSwing(latestSnapshot, blowKind);
  },
  cancel: () => { localActionPresentation.reset(); tellBlow('cancel', 'light', null); },
});
function pressBlow(move: BlowMove | 'push'): void { blowInput.press(move, blowBook, performance.now()); }
/** The special blow of a weapon, the special shot of a bow that is being drawn. */
let specialShot = false;
function pressSpecial(): void {
  const registry = latestSnapshot.content.registry, kind = weaponKindOf(registry, selectedItem(latestSnapshot)); if (kind?.blows === undefined && kind?.draw === undefined) return;
  if (!weaponArts()) { setToast('Learn Weapon Arts in the combat skills first', 'info', 150); return; }
  if (kind.blows !== undefined) { pressBlow('special'); return; }
  if (bowChargeStartedAtMs === null) { setToast(touchControls.available ? `Draw first, then tap F for ${kind.draw!.special.name}` : `Draw first, then press Y for ${kind.draw!.special.name}`, 'info', 150); return; }
  specialShot = !specialShot; setToast(specialShot ? `${kind.draw!.special.name}: draw it fully` : 'A plain shot', 'info', 90);
}
/** How far the thing in the hand shoots, in pixels. */
function shotRangePixels(): number { return weaponDraw(latestSnapshot.content.registry, selectedItem(latestSnapshot))?.rangePixels ?? BOW_MAX_TARGET_RANGE_PIXELS; }
let attackTouched = false;
function updateBlow(): void {
  // The thumb left the button: what was wound up falls.
  if (attackTouched && !touchControls.attackHeld) { attackTouched = false; blowInput.release(performance.now()); }
  if (blowInput.busy && (!blowInputAvailable() || selectedItem(latestSnapshot) !== blowKind)) blowInput.drop();
  blowInput.step(performance.now());
}

const defenseHoldInput=new DefenseHoldInput(
  (action,aim)=>network.combatDefense(action,aim.x,aim.y),
  error=>setToast(error instanceof Error ? error.message : String(error),'failure'),
);
function defenseAim(): {x: number; y: number} {
  const direction = directionFromKeys();
  const facing = direction === 'idle' ? predicted?.facing ?? 'down' : direction;
  return {x: /left/i.test(facing) ? -1 : /right/i.test(facing) ? 1 : 0,
    y: /up/i.test(facing) ? -1 : /down/i.test(facing) ? 1 : 0};
}
/** The hands are free for a blow. A hidden interface does not bind them. */
function blowInputAvailable(): boolean {
  return worldTouchActionAvailable() && !document.hidden && !homesteadBuildMode
    && !overworldUi.blockingUpdatePromptVisible && latestSnapshot.tradeSession === null
    && !characterNamePrompt.isActive && !npcInteractionUi.active && !spyglass.looking;
}
function defenseInputAvailable(): boolean { return blowInputAvailable() && !interfaceHidden; }
function releaseDefenseHold(): void { defenseHoldInput.release(); }
function updateDefenseHold(): void {
  defenseHoldInput.update(defenseInputAvailable() && (keys.has('KeyX') || touchControls.blockHeld),defenseAim(),performance.now());
}

function directionFromKeys(): NetworkDirection {
  if (industry.enterpriseOpen || travel.modal || townLaw.modal || overworldUi.openWindow !== null || overworldUi.blockingUpdatePromptVisible
    || characterNamePrompt.isActive || npcInteractionUi.active) return 'idle';
  if (touchControls.direction !== 'idle') return touchControls.direction;
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  if (up && left) return 'upLeft';
  if (up && right) return 'upRight';
  if (down && left) return 'downLeft';
  if (down && right) return 'downRight';
  if (up) return 'up';
  if (down) return 'down';
  if (left) return 'left';
  if (right) return 'right';
  return 'idle';
}

function playerState(row: PlayerPosition): PlayerState {
  return {
    position: { x: row.x, y: row.y },
    ...(row.deck ? { deck: true as const } : {}),
    facing: row.facing as Direction,
    moving: row.moving,
    location: 'estate',
  };
}

/** This ground as the player has it under the feet: up on a deck that deck counts, below it the ground does. */
function ownGround(terrain: TerrainArray): TerrainArray {
  return predicted?.deck === true ? deckView(terrain, worldCollision.decks)?.terrain ?? terrain : terrain;
}

function projectedLightObstacle(
  obstacle: CollisionObstacle,
  projection: number,
): CollisionObstacle {
  const offset = Math.round(projection * FIXED_UNITS_PER_PIXEL);
  return {
    ...obstacle,
    top: obstacle.top - offset,
    bottom: obstacle.bottom - offset,
  };
}


function activeTopsideLandmarks(snapshot: OverworldView) {
  return activeSurvivalLandmarks(snapshot.content.registry, TOPSIDE_SPACE_ID);
}

const encounter = new EncounterMusic();
const musicCombat = new CombatMusicSignal();
const musicSailing = new SailingMusicSignal();
/** The bush or tall grass at a place outdoors, as the world sees it. */
function plantUnderfoot(snapshot: OverworldView, foot: { readonly x: number; readonly y: number }): 'bush' | 'tall_grass' | null {
  const records = topsideMapRecords(snapshot);
  return records === null ? null : plantAt(records, foot);
}
const watchMarks = new WatchMarks(), watchCalls = new WatchCalls();
const fightVoices = new FightVoices();
const MUSIC_COMBAT_RADIUS_FIXED = 6 * TILE_SIZE_FIXED;
let musicStruckEnemy = false;
let musicBiomeTile = '';
let musicBiome: string | null = null;

/** Feed the music director: zone, biome underfoot, rain and combat (wiki: Systems/Audio & Music, Music director). */
function updateMusicContext(snapshot: OverworldView, raining: boolean): boolean {
  const player = predicted?.position ?? null;
  let biome: string | null = null;
  if (player !== null && hasPublishedGround(activeSpaceDefinition)) {
    const tileX = Math.floor(player.x / TILE_SIZE_FIXED), tileY = Math.floor(player.y / TILE_SIZE_FIXED);
    const key = `${tileX}:${tileY}`;
    if (key !== musicBiomeTile) {
      musicBiomeTile = key;
      // Static world S6: the chunk window's biome underfoot (null while no window serves).
      const window = worldSource.window(snapshot.content.registry);
      musicBiome = window === undefined ? null : terrainBiomeAt(window.terrain, tileX, tileY);
    }
    biome = musicBiome;
  }
  function* enemies() {
    for (const npc of snapshot.npcs) {
      const outdoor = snapshot.outdoorEnemyProfiles?.get(npc.id);
      if (outdoor || npc.kind === SERPENT || snapshot.rogueEnemyProfiles.get(npc.id)) {
        yield { x: npc.x, y: npc.y, health: npc.health, spaceId: npc.spaceId, wanderDirection: npc.wanderDirection,
          elite: npc.kind === SERPENT || outdoor !== undefined && (isBossKind(npc.kind) || outdoorEnemyPresentation(snapshot.content.registry, outdoor.enemyKind)?.warden === true) };
      }
    }
  }
  const nearby = player ? nearbyThreat(enemies(), player, activeSpaceDefinition.spaceId, MUSIC_COMBAT_RADIUS_FIXED)
    : { count: 0, elite: false };
  const combat = musicCombat.observe({
    nowMs: performance.now(),
    hostileNearby: nearby.count > 0,
    struckEnemy: musicStruckEnemy,
  });
  const defence = snapshot.combatState;
  const live = encounter.observe({
    time: performance.now() / 1000, space: activeSpaceDefinition.spaceId, health: snapshot.stats?.healthCenti,
    moving: lastDirection !== 'idle', combat, nearby, struck: musicStruckEnemy, defence: defence ?? null, run: snapshot.rogueRun,
    winded: defence?.kind === 'recovery' && defence.readyTick - defence.startedTick >= 60n
      && [...snapshot.effects].some(effect => effect.effectKind === 'winded'),
  });
  musicStruckEnemy = false;
  if (live.defeated) musicCombat.reset();
  const harbour = player && hasPublishedGround(activeSpaceDefinition) && isProtectedPlace(
    snapshot.content.registry, activeSpaceDefinition.spaceId, Math.floor(player.x / TILE_SIZE_FIXED), Math.floor(player.y / TILE_SIZE_FIXED));
  const topside = hasPublishedGround(activeSpaceDefinition);
  const mount = localMount(snapshot);
  const ship = mount !== null ? shipShown(snapshot, mount) : null;
  const helmState = ship === null ? null : (shipHelm.state ?? (mount !== null ? network.watchHelm(mount.id) : null));
  const [windX, windY] = windVectorForMode(worldWindDirection(), calendarTickForSnapshot(snapshot), worldDayMinutes());
  const windBlowing = Math.hypot(windX, windY) > 0;
  const inHarbourMouth = player !== null && topside
    && keptOpen(runtimeHearthFerryNetwork(snapshot.content.registry), TOPSIDE_SPACE_ID)
      .some(({ tileX, tileY, radius }) => Math.hypot(player.x / TILE_SIZE_FIXED - (tileX + 0.5), player.y / TILE_SIZE_FIXED - (tileY + 0.5)) <= radius);
  const openWater = topside && biome === 'water' && !harbour && !inHarbourMouth;
  const sailsSet = ship !== null && helmState !== null && helmState.anchor === 'up' && helmState.throttle > ship.neutral && windBlowing;
  const seaState = musicSailing.observe({
    nowMs: performance.now(),
    topside,
    aboard: ship !== null,
    openWater,
    sailsSet,
    fullSail: sailsSet && ship.throttleIds[helmState.throttle] === 'full',
    underWay: ship !== null && helmState !== null && Math.abs(helmState.speed) > ship.poleSpeed,
  });
  const context = worldMusicContext({
    space: activeSpaceDefinition, biome, raining, combat: live.level >= 2,
    inn: activeSpaceDefinition.spaceId === snapshot.content.registry.spaces.get('space:willow_inn')?.spaceId,
    sailing: seaState,
  });
  audio.observeEncounter(live);
  audio.setMusicContext({ ...context, tags: [...context.tags ?? [], ...live.tags, ...(harbour ? ['willowharbour'] : [])] });
  return live.active;
}

/** Topside's map source, resolved once per frame section (static world S4e). Reset
 * at the start of update and render and after the chunk window may move. */
let topsideMapResolution: { readonly snapshot: OverworldView; readonly spaceId: number; readonly records: TopsideMapRecords | null } | null = null;
function resetTopsideMapResolution(): void { topsideMapResolution = null; }

/** Farms lie on the island; a land beside it numbers its tiles alike, so none of them may show there. */
const NO_FARMS = Object.assign([] as never[], { revision: 0, size: 0, get: () => undefined });
const farmPlotsHere = (snapshot: OverworldView) => farmPlotsOf(activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID ? snapshot.homesteads : NO_FARMS);

/** Topside's authored map content: the chunk window's records while its collision serves
 * (static world S4e, S6); null off topside or while no window serves (the world is updating). */
function topsideMapRecords(snapshot: OverworldView): TopsideMapRecords | null {
  const resolved = topsideMapResolution;
  if (resolved !== null && resolved.snapshot === snapshot && resolved.spaceId === activeSpaceDefinition.spaceId) return resolved.records;
  const records = !hasPublishedGround(activeSpaceDefinition) ? null
    : clearFarmPlots(topsideMapRecordsFrom(worldSource, snapshot.content.registry), farmPlotsHere(snapshot));
  topsideMapResolution = { snapshot, spaceId: activeSpaceDefinition.spaceId, records };
  return records;
}

/** Objects that look different for this player only. */
const ownPictures = new OwnPictures();
const ownFollowers = new OwnFollowers();

/** Topside decorations, unsuppressed: the chunk window's records (static world S4e, S6). */
function topsideDecorations(snapshot: OverworldView): readonly RuntimeSurvivalDecoration[] {
  return topsideDecorationsFor(topsideMapRecords(snapshot));
}

function elevatedLightOccluders(
  snapshot: OverworldView,
  seed: number,
  terrain: TerrainArray,
): LightTrunkOccluder[] {
  const result: LightTrunkOccluder[] = [];
  const add = (
    asset: (typeof art)['chest'] | undefined,
    animation: string,
    worldX: number,
    worldY: number,
    obstacle: CollisionObstacle | null,
    tie: string | undefined,
    painterFootY = worldY,
    shadowMode: 'column' | 'silhouette' | 'none' = 'silhouette',
    occludesLocalLight = true,
  ): void => {
    if (asset === undefined || obstacle === null) return;
    const projection = terrainProjectedDepthAtFoot(terrain, worldX, worldY);
    const elevationLayer = terrainElevationAtWorldFoot(terrain, worldX, worldY);
    const projectedWorldY = worldY - projection;
    result.push({
      obstacle: projectedLightObstacle(obstacle, projection),
      receiver: createSpriteLightOccluder(asset, animation, 0, worldX, projectedWorldY),
      footX: worldX,
      footY: projectedWorldY,
      receiverFacing: 'south',
      shadowMode,
      occludesLocalLight,
      elevationLayer,
      ...(tie === undefined ? {} : {
        painterOrder: lightCasterPainterOrder(terrain, worldX, worldY, painterFootY, tie),
      }),
    });
  };
  if (hasPublishedGround(activeSpaceDefinition)) {
    for (const caster of topsideDecorationLightCasters(topsideDecorations(snapshot), topsideMapRecords(snapshot),
      snapshot.content.registry, activeSpaceDefinition.spaceId)) {
      add(art.poiDecorations[caster.decoration.kind], 'base', caster.worldX, caster.worldY, caster.obstacle, caster.tie, caster.painterFootY);
    }
  }
  for (const resource of snapshot.resources) {
    if (liveMapSuppressesGeneratedResource(snapshot, resource.id)) continue;
    if (resource.depleted) continue;
    const definition = runtimeResourceDefinition(snapshot.content.registry, resource);
    if (definition === null || definition.visual.kind === 'tree') continue;
    const asset = authoredResourceVisual(
      art, definition.visual, 'mature',
      miningClassFromWire(resource.miningClass, resource.spaceId), resource.richness,
    )?.asset;
    const obstacle = runtimeResourceObstacle(snapshot.content.registry, resource, resource.tileX, resource.tileY);
    if (obstacle === null) continue;
    add(
      asset, 'base', resource.tileX * 16 + 8, (resource.tileY + 1) * 16,
      obstacle,
      `resource:${resource.id}`,
    );
  }
  for (const chest of snapshot.chests) {
    if (chest.carriedBy !== undefined) continue;
    add(
      art.chest, 'chest', chest.tileX * 16 + 8, (chest.tileY + 1) * 16,
      tileLightObstacle(chest.tileX, chest.tileY),
      `chest:${chest.id}`,
    );
  }
  for (const placeable of snapshot.placeables) {
    if (placeable.carriedBy !== undefined) continue;
    const presentation = objectPresentations.resolve(snapshot.content, placeable);
    const definition = runtimePlaceableDefinition(snapshot.content.registry, placeable);
    const blocksMovement = presentation.collision?.blocksMovement
      ?? (definition?.blocksMovement === true);
    const occludesLight = presentation.collision?.occludesLight ?? blocksMovement;
    if (presentation.lightingAuthored === true) {
      if (!occludesLight && presentation.appearance?.lighting.castsShadow === 'none') continue;
    } else if (!occludesLight || presentation.light?.enabled === true
      || (!presentation.authored && isLightEmitterKind(placeable.kind))) continue;
    const authoredSprite = presentation.authored ? presentation.sprite : null;
    add(
      authoredSprite?.asset ?? art.itemIcons[placeable.kind],
      authoredSprite?.animation ?? liveItemDefinition(snapshot, placeable.kind)?.iconAnimation ?? 'base',
      placeable.tileX * 16 + 8,
      (placeable.tileY + 1) * 16,
      tileLightObstacle(placeable.tileX, placeable.tileY),
      // Furniture groups use a separate contact anchor and parent draw tie;
      // keep their legacy ordering until their receiver collector is migrated.
      hearthFurnitureShapeForPlaceable(snapshot.content.registry, placeable) === null
        ? `placeable:${placeable.id}` : undefined,
      (placeable.tileY + 1) * 16,
      presentation.appearance?.lighting.castsShadow ?? 'silhouette',
      occludesLight,
    );
  }
  return result;
}


function tileLightObstacle(tileX: number, tileY: number): CollisionObstacle {
  return {
    left: tileX * TILE_SIZE_FIXED,
    top: tileY * TILE_SIZE_FIXED,
    right: (tileX + 1) * TILE_SIZE_FIXED - 1,
    bottom: (tileY + 1) * TILE_SIZE_FIXED - 1,
  };
}

const MATURE_TREE_GROWTH_STAGE = 3;

function miningClassFromWire(value: string, spaceId: number): MiningNodeClass {
  return value === 'pure' || value === 'pristine' || value === 'rock' || value === 'mixed'
    ? value
    : spaceId === activeSpaceDefinition.spaceId && hasPublishedGround(activeSpaceDefinition) ? 'mixed' : 'pure';
}
let homesteadSurroundingsKey = '';
let cachedHomesteadResources: readonly RenderWorldResource[] = [];
let cachedHomesteadDecorations: readonly GeneratedSurvivalDecoration[] = [];

/** Static world S6: a homestead exterior samples the topside chunks around its site. The key of
 * the loaded patch: '' outside homesteads, 'awaiting' while it loads (see `terrainReadiness`). */
function homesteadIslandKey(): string {
  const site = activeSpaceDefinition.homesteadSite;
  if (activeSpaceDefinition.generator !== 'homestead' || site === undefined) return '';
  const patch = network.homesteadIslandPatch(site, activeSpaceDefinition.sizeTiles);
  return patch === undefined || (onFarmLand() && farmSpaceNow() === null) ? 'awaiting' : patch.key;
}
/** Whether the player is on a farm that lies on the land of the island. */
const onFarmLand = (): boolean => activeSpaceDefinition.generator === 'homestead' && activeSpaceDefinition.sizeTiles === FARM_SPACE_SIZE_TILES;
const farmSpaces = new FarmSpaceKeeper(picturesWanted ? terrain => farmPictures.of(terrain) : null);
/** The land of that farm; null on every other place, and while it is on its way. */
function farmSpaceNow(): FarmSpace | null {
  const site = activeSpaceDefinition.homesteadSite, row = onFarmLand() ? network.farmPlot(activeSpaceDefinition.spaceId) : null;
  return row === null || site === undefined ? null : farmSpaces.of(row, network.homesteadIslandPatch(site, activeSpaceDefinition.sizeTiles),
    latestSnapshot.worldSeed?.version ?? SURVIVAL_WORLD_VERSION, latestSnapshot.content.registry, farmStairsOf(network.farmStairs(activeSpaceDefinition.spaceId)), farmNeighboursNow({ plot: row }).stairs);
}

/** The kind of ground on a tile, in the words the world uses for it (`landKindAt` there). */
function landKindHere(tileX: number, tileY: number): string | null {
  if (activeSpaceDefinition.generator === 'cellar') return 'cellar';
  if (onFarmLand()) {
    const space = farmSpaceNow();
    if (space === null) return null;
    const shift = farmShift(space.plot), x = tileX + shift.x, y = tileY + shift.y, { land } = space;
    return x < land.x || y < land.y || x >= land.x + land.width || y >= land.y + land.height ? null : farmKindAt(land, x, y);
  }
  return terrainBiomeAt(renderTerrainFor(latestSnapshot), tileX, tileY);
}
/** The height of the ground of a farm; null where nobody knows it. */
function landLevelHere(tileX: number, tileY: number): number | null {
  const space = onFarmLand() ? farmSpaceNow() : null;
  if (space === null) return null;
  const shift = farmShift(space.plot), x = tileX + shift.x, y = tileY + shift.y, { land } = space;
  return x < land.x || y < land.y || x >= land.x + land.width || y >= land.y + land.height ? null : farmLevelAt(land, x, y);
}
const carriedNow = (snapshot: OverworldView) => reachableCarriedRows(snapshot.content.registry,
  snapshot.playerCells.carried(), snapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(snapshot).deepPockets);
const carriedCount = (snapshot: OverworldView, itemKind: string): number => carriedNow(snapshot).reduce((sum, row) => sum + (row.itemKind === itemKind ? row.quantity : 0), 0);
const readsStars = (snapshot: OverworldView): boolean => hasGrowersNotebook(snapshot.content.registry, carriedNow(snapshot));
/** The hands of whoever stands close enough to have picked from this tree, in world pixels; null when nobody does. */
function handsNear(snapshot: OverworldView, tree: { readonly tileX: number; readonly tileY: number; readonly spaceId: number }): { readonly x: number; readonly y: number } | null {
  const foot = tileInteractionPoint(tree.tileX, tree.tileY), own = predicted === null || tree.spaceId !== activeSpaceDefinition.spaceId ? [] : [predicted.position];
  const near = [...own, ...[...snapshot.players].filter(player => player.spaceId === tree.spaceId)]
    .map(({ x, y }) => ({ x, y, away: Math.hypot(x - foot.x, y - foot.y) })).filter(({ away }) => away <= ITEM_PICKUP_REACH_FIXED * 1.2).sort((a, b) => a.away - b.away)[0];
  return near === undefined ? null : { x: near.x / FIXED_UNITS_PER_PIXEL, y: near.y / FIXED_UNITS_PER_PIXEL - 9 };
}
const farmingLevelNow = (snapshot: OverworldView): number => skillLevelForExperience(
  [...snapshot.skillTracks].find(({ track }) => track === 'farming')?.experience ?? 0n, runtimeProgression(snapshot.content.registry));
/** What the notebook says about the fruit of a tree now; null without one. */
function treeForecast(snapshot: OverworldView, tree: WorldResource): StarForecast | null {
  const rules = farmStars(snapshot.content.registry), fruit = runtimeResourceDefinition(snapshot.content.registry, tree)?.fruitHarvest, tick = snapshot.clock?.authorityTick;
  if (rules === null || fruit === undefined || tick === undefined || !readsStars(snapshot)) return null;
  const care = network.plantCare(tree.id), calendarTick = calendarTickForSnapshot(snapshot);
  return treeStars(snapshot.content.registry, { fruitKind: fruit.item.slice('item:'.length), land: landKindHere(tree.tileX, tree.tileY),
    ...(isVine(snapshot.content.registry, tree) ? { slope: vineOnSlope(landLevelHere, tree.tileX, tree.tileY) } : {}), calendarTick, fed: care !== undefined && care !== null && tick < care.fedAtTick + BigInt(rules.treeFoodTicks) && care.fedAtTick > 0n,
    pruned: care !== undefined && care !== null && prunedNow(snapshot.content.registry, care.prunedYear, calendarTick), farmingLevel: farmingLevelNow(snapshot) });
}
/** The fruit tree or vine in reach that the compost or the shears in the hand are for. */
function plantToTend(snapshot: OverworldView): { readonly tree: WorldResource; readonly care: PlantCare } | null {
  const care = plantCareInHand(snapshot.content.registry, selectedItem(snapshot));
  if (care === null || activeSpaceDefinition.generator !== 'homestead' || (care === 'feed' && targetCrop(snapshot) !== null)) return null;
  const target = targetInteraction(snapshot)?.payload;
  return target?.kind === 'orchard' ? { tree: target.resource, care } : null;
}
function tendPlant({ tree, care }: { readonly tree: WorldResource; readonly care: PlantCare }): void {
  showResult(network.tendFruitTree(tree.id), PLANT_CARE_DONE[care], startPredictedAction('pickup'));
}
/** The straw in the hand goes over the bed one points at. */
function layStraw(tile: { readonly tileX: number; readonly tileY: number } | null): void {
  if (tile === null) setToast('Target a growing crop', 'failure', 90);
  else showResult(network.coverBed(tile.tileX, tile.tileY), 'Bed covered with straw', startPredictedAction('pickup'));
}
function plantToTendPrompt(snapshot: OverworldView): string | null {
  const plant = plantToTend(snapshot), tick = snapshot.clock?.authorityTick ?? 0n;
  return plant === null ? null : plantCarePrompt(snapshot.content.registry, plant.care, plant.tree, network.plantCare(plant.tree.id) ?? null, tick, calendarTickForSnapshot(snapshot));
}

let farmNextDoor = NO_FARM_NEIGHBOURS;
const farmNeighbourArt = new FarmNeighbourArt();
/** What stands on the farms round the one the player is on. */
function farmNeighboursNow(farm: Pick<FarmSpace, 'plot'> | null, snapshot: OverworldView = latestSnapshot): FarmNeighbours {
  return farmNextDoor = farm === null ? NO_FARM_NEIGHBOURS : farmNeighbours(activeSpaceDefinition.spaceId, farm.plot, snapshot.homesteads, id => snapshot.homesteadLayouts.get(id), snapshot.content.registry, farmNextDoor);
}

function ensureHomesteadSurroundings(seed: number): void {
  const site = activeSpaceDefinition.homesteadSite;
  const registry = latestSnapshot.content.registry;
  const island = homesteadIslandKey();
  const key = site === undefined ? ''
    : `${activeSpaceDefinition.spaceId}:${activeSpaceDefinition.sizeTiles}:${site.worldTileX}:${site.worldTileY}:${seed}:${registry.contentHash}:${island}:${farmNeighboursNow(farmSpaceNow()).key}`;
  if (key === homesteadSurroundingsKey) return;
  homesteadSurroundingsKey = key;
  if (island === 'awaiting') { cachedHomesteadResources = []; cachedHomesteadDecorations = []; return; }
  const farm = farmSpaceNow();
  if (farm !== null) {
    const next = farmNeighboursNow(farm), free = <T extends { readonly tileX: number; readonly tileY: number }>(rows: readonly T[]): readonly T[] => rows.filter(({ tileX, tileY }) => !next.holds(tileX, tileY));
    cachedHomesteadResources = [...free(farm.beyond), ...next.resources]; cachedHomesteadDecorations = free(farm.flowers);
    return;
  }
  cachedHomesteadResources = buildHomesteadSurroundingResources(seed, registry);
  cachedHomesteadDecorations = buildHomesteadSurroundingDecorations(seed, registry);
}

function buildHomesteadSurroundingResources(
  seed: number,
  registry: OverworldView['content']['registry'],
): readonly RenderWorldResource[] {
  const site = activeSpaceDefinition.homesteadSite;
  if (activeSpaceDefinition.generator !== 'homestead' || site === undefined) return [];
  const result: RenderWorldResource[] = [];
  const occupied = new Set<string>();
  const terrainCenter = Math.floor(activeSpaceDefinition.sizeTiles / 2);
  const plotBounds = homesteadPlotBounds(activeSpaceDefinition.sizeTiles);
  for (let tileY = 1; tileY < activeSpaceDefinition.sizeTiles - 1; tileY += 1) {
    for (let tileX = 1; tileX < activeSpaceDefinition.sizeTiles - 1; tileX += 1) {
      if (tileX >= plotBounds.minimumX - 2 && tileX <= plotBounds.maximumX + 2
        && tileY >= plotBounds.minimumY - 2 && tileY <= plotBounds.maximumY + 2) continue;
      const biome = homesteadExteriorBiomeAt(site, tileX, tileY, activeSpaceDefinition.sizeTiles);
      const distanceWest = plotBounds.minimumX - tileX;
      const distanceEast = tileX - plotBounds.maximumX;
      const distanceNorth = plotBounds.minimumY - tileY;
      const distanceSouth = tileY - plotBounds.maximumY;
      const outsideSide = Math.max(distanceWest, distanceEast);
      const inSouthernApproach = distanceSouth > 0;
      const approachCorridor = inSouthernApproach && Math.abs(tileX - terrainCenter) < 18;
      // A homestead is a clearing within a grove, not a square hedge. Woodland
      // wraps densely around the north, feathers broadly down both sides, and
      // opens into a sparse southern approach around the gate.
      const density = approachCorridor ? 1
        : inSouthernApproach ? (outsideSide > 0 ? 14 : 5)
        : distanceNorth > 0 ? (distanceNorth < 18 ? 82 : 58)
        : outsideSide > 0 ? (outsideSide < 18 ? 68 : 42)
        : biome === 'forest' ? 64 : biome === 'meadow' || biome === 'plains' ? 22
        : biome === 'valley' || biome === 'highland' ? 16 : 6;
      const score = Math.abs(Math.imul(tileX ^ seed, 73_856_093) ^ Math.imul(tileY, 19_349_663));
      if (score % 100 >= density) continue;
      const sourceX = site.worldTileX + Math.floor((tileX - terrainCenter) / 4);
      const sourceY = site.worldTileY + Math.floor((tileY - terrainCenter) / 4);
      const kind = homesteadTreeKindAt(site, seed, sourceX, sourceY, registry);
      if (kind === null) continue;
      const definition = runtimeResourceDefinition(registry, kind);
      if (definition === null) continue;
      const key = `${tileX}:${tileY}`;
      if (occupied.has(key)) continue;
      occupied.add(key);
      result.push({
        id: 8_000_000_000n + BigInt(tileY * activeSpaceDefinition.sizeTiles + tileX), kind,
        tileX, tileY,
        chunkX: Math.floor(tileX / 16), chunkY: Math.floor(tileY / 16),
        health: survivalResourceInitialHealth(kind, MATURE_TREE_GROWTH_STAGE, registry), depleted: false,
        spaceId: activeSpaceDefinition.spaceId, growthStage: MATURE_TREE_GROWTH_STAGE,
        regrowthProgress: 24,
        miningClass: '', richness: 0, maximumRichness: 0, yieldProgress: 0,
        yieldsProduced: 0, producedOre: false, spawnSiteId: 0n,
        activationOrdinal: 0, respawnAtTick: 0n,
        miningClaimedBy: undefined, miningPartyId: undefined, miningClaimUntilTick: 0n,
        definitionId: definition.id,
        fruitReadyAtTick: 0n,
        ambientOnly: true,
      });
    }
  }
  const trees = result.filter((resource) => isChoppableTreeKind(resource.kind, registry));
  const other = result.filter((resource) => !isChoppableTreeKind(resource.kind, registry));
  // Thin independently at each coordinate. Sorting by a resource id—even
  // after xor—retained enough row ordering to spend the entire budget in
  // distant terrain rows, leaving the visible farm apron empty.
  const distributedTrees = trees.filter((resource) => {
    const selectionHash = Math.imul(resource.tileX + seed, 0x45d9f3b)
      ^ Math.imul(resource.tileY - seed, 0x27d4eb2d);
    return Math.abs(selectionHash % 5) === 0;
  });
  return [...other, ...distributedTrees.slice(0, 1_200)];
}

function buildHomesteadSurroundingDecorations(
  seed: number,
  registry: OverworldView['content']['registry'],
): readonly GeneratedSurvivalDecoration[] {
  const site = activeSpaceDefinition.homesteadSite;
  if (activeSpaceDefinition.generator !== 'homestead' || site === undefined) return [];
  const result: GeneratedSurvivalDecoration[] = [];
  const plotBounds = homesteadPlotBounds(activeSpaceDefinition.sizeTiles);
  let id = 6_000_000_000;
  const add = (kind: typeof result[number]['kind'], tileX: number, tileY: number, variant: number): void => {
    if (tileX >= plotBounds.minimumX - 2 && tileX <= plotBounds.maximumX + 2
      && tileY >= plotBounds.minimumY - 2 && tileY <= plotBounds.maximumY + 2) return;
    result.push({ id: id++, kind, tileX, tileY, variant, animationOffset: id % 96 });
  };
  // Forest-floor details follow tree silhouettes, so mushrooms and deadwood
  // read as undergrowth rather than an unrelated uniform decal pass.
  for (const tree of cachedHomesteadResources.filter((resource) => isChoppableTreeKind(resource.kind, registry))) {
    const hash = Math.abs(Math.imul(tree.tileX + seed, 0x45d9f3b) ^ tree.tileY);
    if (hash % 3 === 0) add('nature_mushroom', tree.tileX + hash % 3 - 1, tree.tileY + 1, hash % 8);
    if (hash % 19 === 0) add('poi_stump', tree.tileX + 2, tree.tileY, 0);
    if (hash % 29 === 0) add('poi_fallen_log', tree.tileX - 2, tree.tileY + 1, 0);
    if (hash % 11 === 0) add('nature_rock', tree.tileX + 1, tree.tileY + 2, hash % 14);
  }
  for (let tileY = 2; tileY < activeSpaceDefinition.sizeTiles - 2; tileY += 1) {
    for (let tileX = 2; tileX < activeSpaceDefinition.sizeTiles - 2; tileX += 1) {
      const roll = Math.abs(Math.imul(tileX ^ seed, 0x27d4eb2d) ^ Math.imul(tileY, 0x165667b1)) % 1_000;
      if (roll < 8) add('nature_flower', tileX, tileY, roll % 5);
      else if (roll < 16) add('nature_flower_grass', tileX, tileY, roll % 15);
      else if (roll < 28) add('nature_grass', tileX, tileY, roll % 3);
    }
  }
  // One authored pond sits in the blocked woodland apron. Fish pools are
  // topside-authoritative only; decorative homestead shadows would falsely
  // advertise a fishable target.
  const center = Math.floor(activeSpaceDefinition.sizeTiles / 2);
  const pondX = center + ((site.worldTileX + seed) % 2 === 0 ? 38 : -38);
  const pondY = center + ((site.worldTileY + seed) % 2 === 0 ? 30 : -30);
  add('camp_pond', pondX, pondY, 0);
  add('nature_lily_pad', pondX - 1, pondY, Math.abs(seed) % 12);
  add('nature_water_flower', pondX + 1, pondY, Math.abs(seed + 3) % 12);
  add('nature_cattail', pondX - 1, pondY + 1, Math.abs(seed + 5) % 5);
  add('nature_water_rock', pondX + 1, pondY + 1, Math.abs(seed + 7) % 10);
  return result;
}

function homesteadSurroundingResources(seed: number): readonly RenderWorldResource[] {
  ensureHomesteadSurroundings(seed);
  return cachedHomesteadResources;
}

function homesteadSurroundingDecorations(seed: number): readonly GeneratedSurvivalDecoration[] {
  ensureHomesteadSurroundings(seed);
  return cachedHomesteadDecorations;
}

function treeLightOccluders(snapshot: OverworldView, terrain: TerrainArray): LightTrunkOccluder[] {
  const result: LightTrunkOccluder[] = [];
  for (const resource of snapshot.resources) {
    const definition = runtimeResourceDefinition(snapshot.content.registry, resource);
    if (liveMapSuppressesGeneratedResource(snapshot, resource.id) || definition?.visual.kind !== 'tree') continue;
    const stage = treeGrowthStageName(resource.growthStage);
    const state = resource.depleted
      ? stage === 'small' ? 'depleted_small' : stage === 'medium' ? 'depleted_medium' : 'depleted'
      : stage === 'big' ? 'mature' : stage;
    const visual = authoredResourceVisual(art, definition.visual, state);
    if (visual === null) continue;
    const worldX = resource.tileX * 16 + 8;
    const footY = (resource.tileY + 1) * 16;
    const projection = terrainProjectedDepthAtFoot(terrain, worldX, footY);
    const projectedFootY = footY - projection;
    const original = createSpriteLightOccluder(visual.asset, 'base', 0, worldX, projectedFootY);
    let receiver = original;
    if (original !== null && visual.scale !== 1) {
      const width = Math.max(1, Math.round(original.width * visual.scale));
      const height = Math.max(1, Math.round(original.height * visual.scale));
      const opaque = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        opaque[y * width + x] = original.opaque[Math.min(original.height - 1, Math.floor(y / visual.scale)) * original.width
          + Math.min(original.width - 1, Math.floor(x / visual.scale))]!;
      }
      receiver = { left: worldX - visual.asset.anchor[0] * visual.scale,
        top: projectedFootY - visual.asset.anchor[1] * visual.scale, width, height, opaque };
    }
    result.push({
      obstacle: projectedLightObstacle(survivalResourceObstacle(
        resource.kind, resource.tileX, resource.tileY, snapshot.content.registry,
      ), projection),
      receiver, footX: worldX, footY: projectedFootY, receiverFacing: 'south', shadowMode: 'column',
      elevationLayer: terrainElevationAtWorldFoot(terrain, worldX, footY),
      painterOrder: lightCasterPainterOrder(terrain, worldX, footY, footY, `resource:${resource.id}`),
    });
  }
  return result;
}

/** The tiles this frame's camera will show, before the frame's terrain exists:
 * the same layout and clamping as the render camera, with the unprojected foot
 * (the terrain projection is a few tiles, well inside the window margin). */
function estimatedCameraTiles(localX: number, localY: number): TileBounds {
  if (!hasPreviewCamera(lightingPreview)) return sightTileBounds(localX / 16, localY / 16);
  const layout = worldPassLayout(renderer.cssWidth, renderer.cssHeight, renderer.dpr, worldZoom, renderer.worldScale);
  const viewportWidth = layout.width / layout.integerScale;
  const viewportHeight = layout.height / layout.integerScale;
  const worldPixels = activeSpaceDefinition.sizeTiles * 16;
  const cameraX = lightingPreview?.cameraX ?? cameraAxisOffset(localX, viewportWidth, worldPixels);
  const cameraY = lightingPreview?.cameraY ?? cameraAxisOffset(localY, viewportHeight, worldPixels);
  return { minX: Math.floor(cameraX / 16), minY: Math.floor(cameraY / 16),
    maxX: Math.ceil((cameraX + viewportWidth) / 16), maxY: Math.ceil((cameraY + viewportHeight) / 16) };
}

/** Render terrain: topside is the chunk window (static world S6: no whole-island terrain; an
 * empty water window stands in while none serves, behind the "world updating" overlay). Every
 * other space builds its own bounded terrain. */
function renderTerrainFor(snapshot: OverworldView): TerrainArray {
  if (hasPublishedGround(activeSpaceDefinition)) {
    return worldSource.window(snapshot.content.registry)?.terrain ?? emptyTopsideWindow();
  }
  return spaceTerrainForSnapshot(snapshot);
}

let emptyTopsideTerrain: TerrainArray | null = null;
/** A one-cell water window (nothing walkable, nothing drawn): topside with no chunk window. */
function emptyTopsideWindow(): TerrainArray {
  if (emptyTopsideTerrain?.spaceId !== activeSpaceDefinition.spaceId) emptyTopsideTerrain = Object.freeze({
    spaceId: activeSpaceDefinition.spaceId, seed: 0, version: 0, width: 1, height: 1, originX: 0, originY: 0,
    worldWidth: activeSpaceDefinition.sizeTiles, worldHeight: activeSpaceDefinition.sizeTiles,
    biomes: new Uint8Array([SURVIVAL_BIOMES.indexOf('water')]), blocked: new Uint8Array([1]),
    horseJumpableTerrain: new Uint8Array(1), elevations: new Int16Array(1), dirtCliffRoles: new Uint8Array(1), dirtTerraces: new Uint8Array(1),
  });
  return emptyTopsideTerrain;
}

let awaitingHomesteadTerrain: TerrainArray | null = null;
/** A homestead exterior whose topside patch is still loading: all blocked, behind the terrain wait. */
function awaitingHomesteadWindow(seed: number, version: number): TerrainArray {
  const size = activeSpaceDefinition.sizeTiles, length = size * size;
  if (awaitingHomesteadTerrain?.spaceId !== activeSpaceDefinition.spaceId || awaitingHomesteadTerrain.width !== size) {
    awaitingHomesteadTerrain = Object.freeze({
      spaceId: activeSpaceDefinition.spaceId, seed, version, width: size, height: size, generator: 'homestead' as const,
      biomes: new Uint8Array(length).fill(Math.max(0, SURVIVAL_BIOMES.indexOf('plains'))), blocked: new Uint8Array(length).fill(1),
      horseJumpableTerrain: new Uint8Array(length), elevations: new Int16Array(length), dirtCliffRoles: new Uint8Array(length), dirtTerraces: new Uint8Array(length),
    });
  }
  return awaitingHomesteadTerrain;
}

/** A non-topside space's terrain (homestead, residence, cellar, delve, interiors, rogue rooms). */
function spaceTerrainForSnapshot(snapshot: OverworldView): TerrainArray {
  const seed = snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED;
  const version = snapshot.worldSeed?.version ?? SURVIVAL_WORLD_VERSION;
  if (homesteadIslandKey() === 'awaiting') return awaitingHomesteadWindow(seed, version);
  const farm = farmSpaceNow();
  if (farm !== null) return farm.terrain;
  const base = spaceTerrain(activeSpaceDefinition, seed, version, snapshot.content.registry, homesteadTerrainGenerators);
  if (activeSpaceDefinition.generator !== 'cellar') return base;
  const key = `${activeSpaceDefinition.spaceId}:${seed}:${version}:${network.cellarExcavationRevision}`;
  if (cellarTerrainCache !== null && cellarTerrainCacheKey === key) return cellarTerrainCache;
  cellarTerrainCacheKey = key;
  cellarTerrainCache = terrainWithCellarExcavations(
    base,
    snapshot.cellarExcavations,
    network.cellarExcavationRevision,
  );
  return cellarTerrainCache;
}

function resourcePerceptionForSnapshot(snapshot: OverworldView) {
  const player = snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex);
  const ranks = ranksOfNodes(snapshot.skillNodes);
  return resourcePerceptionCache.project({
    seed: snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED,
    spaceId: activeSpaceDefinition.spaceId,
    underground: activeSpaceDefinition.generator === 'cellar',
    centerTileX: Math.floor((player?.x ?? 0) / TILE_SIZE_FIXED),
    centerTileY: Math.floor((player?.y ?? 0) / TILE_SIZE_FIXED),
    terrain: renderTerrainFor(snapshot),
    revision: [snapshot.content.registry.contentHash, network.resourceRevision,
      network.cellarExcavationRevision, network.chunkRuntimeStatus?.servingRevision ?? '',
      ranksKey(ranks),
    ].join(':'),
    capabilities: perceptionOf(snapshot.content.registry, player === undefined ? NO_RANKS : ranks),
    registry: snapshot.content.registry,
    resources: snapshot.resources,
    resourceVisible: (id) => !liveMapSuppressesGeneratedResource(snapshot, id),
  });
}

function liveMapSuppressesGeneratedResource(snapshot: OverworldView, id: bigint): boolean {
  if (!hasPublishedGround(activeSpaceDefinition)) return false;
  // The serving manifest's suppressions (the server's source, S4d). Hidden while no window serves.
  return worldSource.suppressesGeneratedResource(id, snapshot.content.registry) ?? true;
}

/** The chunk collision serving topside this tick (chunk mode `on`), else undefined. */
function topsideChunkCollision(snapshot: OverworldView): WorldSourceCollision | undefined {
  return hasPublishedGround(activeSpaceDefinition) ? worldSource.collision(snapshot.content.registry) : undefined;
}

function refreshCollision(snapshot: OverworldView): void {
  const seed = snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED;
  const version = snapshot.worldSeed?.version ?? SURVIVAL_WORLD_VERSION;
  const rogueRoom = activeSpaceDefinition.rogueRoom;
  const rogueKey = rogueRoom === undefined ? ''
    : `${rogueRoom.seed}:${rogueRoom.roomNumber}:${rogueRoom.roomKind}:${rogueRoom.theme}:${rogueRoom.marks ?? '-'}`;
  const chunkCollision = topsideChunkCollision(snapshot);
  const standing = industry.machinesOnGround(snapshot, activeSpaceDefinition.spaceId);
  appliedMachines = standing.key;
  const nextKey = `${activeSpaceDefinition.spaceId}:${activeSpaceDefinition.sizeTiles}:${seed}:${version}:${rogueKey}:${network.resourceRevision}:${network.cellarExcavationRevision}:${snapshot.content.registry.contentHash}:${chunkCollision === undefined ? 'none' : `chunks:${chunkCollision.serial}:${farmPlotsOf(snapshot.homesteads).map(({ tileX, tileY }) => `${tileX},${tileY}`).join(';')}`}:${homesteadIslandKey()}:${standing.key}`;
  if (collisionKey === nextKey) return;
  collisionKey = nextKey;
  appliedChunkCollisionSerial = chunkCollision?.serial ?? 0;
  if (chunkCollision !== undefined) {
    refreshChunkCollision(snapshot, chunkCollision);
    return;
  }
  if (hasPublishedGround(activeSpaceDefinition)) {
    // Static world S6: topside only ever collides with chunks. While no window serves, nothing is
    // walkable and movement waits (spawn readiness shows "world updating" and retries).
    worldCollision = INITIAL_COLLISION; furnitureCollision = INITIAL_COLLISION; boatCollision = INITIAL_COLLISION;
    projectileCollision = projectileTraversalCollision(worldCollision, boatCollision);
    return;
  }
  const terrain = spaceTerrainForSnapshot(snapshot);
  resourceTargetPolicy = new CombatRegionPolicy([]);
  const generatedSuppressions = new Set<string>();
  const authoredGroundWalkableTiles = activeSpaceGroundWalkableTiles(
    snapshot.content.registry, activeSpaceDefinition.spaceId,
  );
  // On the land of the island the world's own map is the ground.
  const farm = farmSpaceNow();
  const prepared = { ...worldStaticProjection.prepare(
    terrain,
    `${terrain.version}:${network.cellarExcavationRevision}:${snapshot.content.registry.contentHash}`,
    authoredGroundWalkableTiles,
    art.cliff,
    false,
  ), ...(farm === null ? {} : { ground: farm.ground, water: farm.water }) };
  const baseCollision = createClientCollisionMap(
    terrain,
    snapshot.resources,
    snapshot.chests,
    'ground',
    snapshot.placeables,
    generatedSuppressions,
    authoredGroundWalkableTiles,
    snapshot.content.registry,
    prepared.ground,
  );
  resourceCollisionObstacles = baseCollision.resourceObstacles;
  const ground = [...(baseCollision.obstacles ?? []), ...dynamicCollisionOverlays(snapshot)];
  const obstacles = [...ground, ...standing.obstacles];
  worldCollision = { ...baseCollision, obstacles };
  if (activeSpaceDefinition.generator === 'residence') {
    const withoutFurniture = createClientCollisionMap(terrain, snapshot.resources, snapshot.chests, 'ground',
      [...snapshot.placeables].filter(row => (
        hearthFurnitureShapeForPlaceable(snapshot.content.registry, row) === null
      )),
      generatedSuppressions, authoredGroundWalkableTiles, snapshot.content.registry, prepared.ground);
    furnitureCollision = { ...withoutFurniture, obstacles: [...(withoutFurniture.obstacles ?? []),
      ...obstacles.slice(baseCollision.obstacles?.length ?? 0)] };
  } else furnitureCollision = worldCollision;
  const baseBoatCollision = createClientCollisionMap(
    terrain, [], [], 'water', [], generatedSuppressions, authoredGroundWalkableTiles,
    snapshot.content.registry,
    prepared.water,
  );
  boatCollision = baseBoatCollision;
  const solidGeometry = traversalSolidGeometry(worldCollision, boatCollision);
  // Plans for machines need the ground below the ones that stand there.
  workshopGround = undefined;
  if (standing.obstacles.length > 0) {
    const bare = { ...baseCollision, obstacles: ground };
    workshopGround = runtimeActorCollision(snapshot.content.registry, bare, { kind: 'placement', medium: 'ground' }, snapshot.clock?.authorityTick ?? 0n, traversalSolidGeometry(bare, boatCollision));
  }
  worldCollision = runtimeActorCollision(snapshot.content.registry, worldCollision, { kind: 'placement', medium: 'ground' }, snapshot.clock?.authorityTick ?? 0n, solidGeometry);
  boatCollision = runtimeActorCollision(snapshot.content.registry, boatCollision, { kind: 'placement', medium: 'water' }, snapshot.clock?.authorityTick ?? 0n, solidGeometry);
  projectileCollision = runtimeActorCollision(snapshot.content.registry, worldStaticProjection.projectile(worldCollision, boatCollision),
    { kind: 'projectile' }, snapshot.clock?.authorityTick ?? 0n, traversalSolidGeometry(worldCollision, boatCollision));
  if (!lightingEffectsDisabled) refreshLightOcclusion(snapshot);
}

/** Live obstacles appended after the static composition, identical in every
 * chunk mode: combat targets, surfaces, space furniture, tents and boundaries. */
function dynamicCollisionOverlays(snapshot: OverworldView): CollisionObstacle[] {
  const obstacles: CollisionObstacle[] = [];
  for (const target of snapshot.combatTargets) {
    const definition = combatTargetDefinition(snapshot, target);
    if (target.carriedBy !== undefined || combatTargetHealth(snapshot, target) === null
      || definition?.components.collision?.blocksMovement !== true) continue;
    const tileX = Math.floor(target.x / TILE_SIZE_FIXED);
    const tileY = Math.floor((target.y - 1) / TILE_SIZE_FIXED);
    obstacles.push(...standingObjectObstacles(definition.components.sprite?.asset, tileX, tileY, true));
  }
  for (const hive of snapshot.hives) obstacles.push(...hiveObstacles(hive));
  const lodestones = lodestoneNetwork(snapshot.content.registry);
  if (lodestones?.spaceId === activeSpaceDefinition.spaceId) obstacles.push(...lodestoneObstacles(lodestones));
  for (const surface of snapshot.surfaces) obstacles.push(...spaceSurfaceObstacles(snapshot.content.registry, surface));
  if (activeSpaceDefinition.generator === 'delve_lobby') obstacles.push(
    ...hearthLobbyFurnitureObstacles(snapshot.content.registry,activeSpaceDefinition.spaceId),
  );
  if(activeSpaceDefinition.generator==='village_interior'){
    const interior=hearthInteriorForSpace(snapshot.content.registry,activeSpaceDefinition.spaceId);
    if(interior)obstacles.push(...hearthInteriorFurnitureObstacles(snapshot.content.registry,interior));
  }
  if (activeSpaceDefinition.generator === 'room_plan') obstacles.push(
    ...roomPlanCollisionForSpace(snapshot.content.registry, activeSpaceDefinition.spaceId)?.obstacles ?? [],
  );
  obstacles.push(...interiorFixtureObstacles(activeSpaceDefinition.generator));
  for (const target of homesteadTentPresentationTargets(activeSpaceDefinition, snapshot.homesteads)) {
    // Everybody may walk over a farm on the island, one from before the land farms too. Only the tent inside it stands in the way.
    if (target.interior) obstacles.push(...homesteadTentObstacles(target.tileX, target.tileY, true));
  }
  if (activeSpaceDefinition.generator === 'homestead') {
    obstacles.push(...boundaryObstacles(homesteadBoundaryTiles(activeSpaceDefinition.sizeTiles),
      snapshot.homesteads.get(activeSpaceDefinition.spaceId)?.gateOpen === true));
  }
  return obstacles;
}

/**
 * Static world S4d: topside collision in chunk mode `on`, from the resident
 * chunk window only (no generator, no map document). It is composed like the
 * server's chunk runtime (composeChunkIslandCollision in collisionForSpace):
 * - ground: the window's authority channels; the static base records and the
 *   live resource, chest and placeable boxes, ALL filtered by the suppressed
 *   decoration keys (finding B), then the authored records; then hearth
 *   furniture and the dynamic overlays, which the server appends after it;
 * - water: the authority water channel (the 15 waterfall cells are
 *   boat-enterable, SW-D1) with its base (filtered) and authored records;
 * - combat regions and generated suppressions: the manifest's.
 * The maps are windowed (origin set): tiles outside the window, and cells of
 * window chunks that are not resident, are blocked.
 */
/** A chunk window's light preparation, reusing the tiles it shares unchanged with
 * the last window prepared (static world S4f); identical to a full preparation. */
function prepareChunkWindowLight(window: ChunkTerrainWindow, force = false) {
  return worldStaticProjection.prepareWindowLight(window, art.cliff, force || !lightingEffectsDisabled);
}

interface LightOcclusionInputs {
  readonly key: string;
  readonly terrain: TerrainArray;
  readonly chunkWindow: ChunkTerrainWindow | undefined;
  readonly seed: number;
}

function currentLightOcclusionInputs(snapshot: OverworldView): LightOcclusionInputs | null {
  const seed = snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED;
  const version = snapshot.worldSeed?.version ?? SURVIVAL_WORLD_VERSION;
  const rogueRoom = activeSpaceDefinition.rogueRoom;
  const rogueKey = rogueRoom === undefined ? ''
    : `${rogueRoom.seed}:${rogueRoom.roomNumber}:${rogueRoom.roomKind}:${rogueRoom.theme}:${rogueRoom.marks ?? '-'}`;
  const chunkCollision = topsideChunkCollision(snapshot);
  if (chunkCollision !== undefined) {
    const key = `${activeSpaceDefinition.spaceId}:${seed}:${version}:chunks:${chunkCollision.serial}:${network.resourceRevision}:${snapshot.content.registry.contentHash}`;
    return { key, terrain: chunkCollision.terrain, chunkWindow: chunkCollision.window, seed };
  }
  if (hasPublishedGround(activeSpaceDefinition)) return null;
  const terrain = spaceTerrainForSnapshot(snapshot);
  const key = `${activeSpaceDefinition.spaceId}:${activeSpaceDefinition.sizeTiles}:${seed}:${version}:${rogueKey}:${terrain.version}:${network.resourceRevision}:${network.cellarExcavationRevision}:${snapshot.content.registry.contentHash}`;
  return { key, terrain, chunkWindow: undefined, seed };
}

/**
 * Spreads static terrain light occlusion and base tree/cliff occluder map
 * builds across `preparing` frames before flipping from Basic to Dynamic
 * lighting, avoiding a single-frame activation hitch (BUG-013).
 */
function prewarmDynamicLightingStep(snapshot: OverworldView): boolean {
  const inputs = currentLightOcclusionInputs(snapshot);
  if (inputs === null) return true;
  if (baseLightOcclusion !== undefined && lightOcclusionKey === inputs.key) return true;
  if (lightTerrainPrewarmedKey !== inputs.key) {
    if (inputs.chunkWindow !== undefined) prepareChunkWindowLight(inputs.chunkWindow, true);
    else worldStaticProjection.prepareLight(inputs.terrain, art.cliff, true);
    lightTerrainPrewarmedKey = inputs.key;
    return false;
  }
  const preparedLight = inputs.chunkWindow !== undefined
    ? prepareChunkWindowLight(inputs.chunkWindow, true)
    : worldStaticProjection.prepareLight(inputs.terrain, art.cliff, true);
  baseLightOcclusion = createLightOcclusionMap(
    inputs.terrain,
    [],
    [],
    [...elevatedLightOccluders(snapshot, inputs.seed, inputs.terrain), ...treeLightOccluders(snapshot, inputs.terrain)],
    art.cliff,
    preparedLight,
  );
  lightOcclusion = baseLightOcclusion;
  authoredLightFrameKey = '';
  lightOcclusionKey = inputs.key;
  return false;
}

function refreshLightOcclusion(snapshot: OverworldView): void {
  if (lightingEffectsDisabled) {
    baseLightOcclusion = undefined;
    lightOcclusion = undefined;
    lightOcclusionKey = '';
    lightTerrainPrewarmedKey = '';
    authoredLightFrameKey = '';
    return;
  }
  const inputs = currentLightOcclusionInputs(snapshot);
  if (inputs === null) return;
  if (baseLightOcclusion !== undefined && lightOcclusionKey === inputs.key) return;
  const preparedLight = inputs.chunkWindow !== undefined
    ? prepareChunkWindowLight(inputs.chunkWindow, true)
    : worldStaticProjection.prepareLight(inputs.terrain, art.cliff, true);
  baseLightOcclusion = createLightOcclusionMap(
    inputs.terrain,
    [],
    [],
    [...elevatedLightOccluders(snapshot, inputs.seed, inputs.terrain), ...treeLightOccluders(snapshot, inputs.terrain)],
    art.cliff,
    preparedLight,
  );
  lightOcclusion = baseLightOcclusion;
  authoredLightFrameKey = '';
  lightOcclusionKey = inputs.key;
  lightTerrainPrewarmedKey = inputs.key;
}

function refreshChunkCollision(snapshot: OverworldView, chunks: WorldSourceCollision): void {
  const registry = snapshot.content.registry;
  const tick = snapshot.clock?.authorityTick ?? 0n;
  // With the camps of the content, as in the world: one there takes the place of a line here.
  resourceTargetPolicy = policyWithCamps(new CombatRegionPolicy(chunks.collision.combatRegions), registry, () => activeHearthEncounterDefinitions(registry));
  const live = clientLiveRowObstacles(snapshot.resources, snapshot.chests, snapshot.placeables,
    chunks.collision.generatedSuppressions, registry);
  resourceCollisionObstacles = live.resourceObstacles;
  const maps = composeChunkCollisionMaps({ registry, collision: chunks.collision, tick,
    liveBase: live.entries.filter(({ furniture }) => !furniture).map(({ obstacle }) => obstacle),
    furniture: live.entries.filter(({ furniture }) => furniture).map(({ obstacle }) => obstacle),
    dynamic: dynamicCollisionOverlays(snapshot),
    projectile: (ground, water) => worldStaticProjection.projectile(ground, water) });
  // A farm on the land stops nobody out there, as in the world's own map.
  const plots = farmPlotsHere(snapshot), open = (map: CollisionMap): CollisionMap => openFarmPlots(map, plots, TILE_SIZE_FIXED);
  worldCollision = open(maps.world);
  furnitureCollision = open(maps.furniture);
  boatCollision = open(maps.boat);
  projectileCollision = maps.projectile;
  // Lighting reads the render window, the terrain this frame draws.
  if (!lightingEffectsDisabled) refreshLightOcclusion(snapshot);
}

function update(): void {
  if (developerMode?.active) return;
  resetTopsideMapResolution();
  let previous = predicted;
  effectPhase = (effectPhase + 1) % 4;
  worldZoom = easeWorldZoom(worldZoom, worldZoomTarget);
  network.setViewRadius(viewRadiusForViewport(renderer.cssWidth, renderer.cssHeight, worldZoom));
  latestSnapshot = network.view();
  synchronizeContentArt();
  if (npcArtContentHash !== latestSnapshot.content.registry.contentHash) {
    npcArtContentHash = latestSnapshot.content.registry.contentHash;
    // Static world S6: each NPC's sprite loads when it is first drawn.
    bindAuthoredNpcArt(art, latestSnapshot.content.registry.npcs.values());
  }
  const snapshot = latestSnapshot;
  warmLocalArt(snapshot);
  if (!worldClientReady()) {
    clearConnectionInput();
    predicted = null;
    previousPredicted = null;
    presentationCorrection.clear();
    localActionPresentation.reset();
    return;
  }
  connectionInputCleared = false;
  if (!snapshot.connected || snapshot.identityHex !== localActionIdentity) localActionPresentation.reset();
  localActionIdentity = snapshot.identityHex;
  if (snapshot.identityHex !== null && snapshot.identityHex !== overheadIdentity) {
    overheadIdentity = snapshot.identityHex;
    try {
      overhead = readPlayerOverhead(snapshot.identityHex, localStorage);
    } catch {
      overhead = DEFAULT_OVERHEAD;
    }
  }
  updateSkillPointNotice(snapshot);
  if (outdoorRewardNoticeIdentity !== snapshot.identityHex || !snapshot.connected) {
    outdoorRewardNoticeIdentity = snapshot.identityHex; outdoorRewardNoticeCount = 0;
  }
  if (snapshot.connected && snapshot.identityHex !== null) {
    const count = snapshot.outdoorRewards?.size ?? 0;
    if (count > outdoorRewardNoticeCount) {
      worldSounds.action('reward');
      setToast(touchControls.available ? 'Tap rewards to collect' : 'Expedition rewards ready [O]', 'success', 240);
    }
    outdoorRewardNoticeCount = count;
  }
  if (snapshot.connected && snapshot.fishingCast !== null
    && (snapshot.clock?.authorityTick ?? 0n) - snapshot.fishingCast.startedTick >= fishingBiteTicks(snapshot)) {
    const fishingAction = selectedFishingToolAction(liveItemContentDefinition(snapshot, selectedItem(snapshot)));
    if (fishingAction !== null) {
      const key = `${snapshot.identityHex}:${snapshot.fishingCast.poolId}:${snapshot.fishingCast.startedTick}`;
      const request = fishingReelLifecycleRequest(snapshot.fishingCast, fishingAction.reelActionId);
      void fishingReelGate.request(key, performance.now(), () => network.useSelected(request.verb, request.options))
        ?.then(() => worldSounds.action('reel')).catch((error: unknown) => setFailureToast(error));
    }
  }
  if (homesteadBuildMode && !canUseHomesteadBuildMode(snapshot)) homesteadBuildMode = false;
  furnitureMoves.setScope(`${snapshot.identityHex}:${network.sessionGeneration}:${snapshot.connected}:${activeSpaceDefinition.spaceId}:${canUseHomesteadBuildMode(snapshot)}`);
  if (!homesteadBuildMode) furnitureMoves.cancel();
  if (snapshot.tradeSession !== null) overworldUi.openWindow = null;
  const authoritativePosition = network.ownPosition();
  const nextSpaceDefinition = authoritativePosition === null ? null : clientSpaceDefinition(
    snapshot.content.registry,
    authoritativePosition.spaceId,
    snapshot.rogueRun?.spaceId === authoritativePosition.spaceId
      ? snapshot.rogueRun
      : instanceSpaceRowFor(authoritativePosition.spaceId, snapshot.homesteads),
  );
  const nextSpacePresentationKey = spacePresentationKey(nextSpaceDefinition ?? undefined);
  if (authoritativePosition !== null
    && (predicted === null || authoritativePosition.spaceId !== observedSpaceId
      || nextSpacePresentationKey !== observedSpacePresentationKey)) {
    releaseDynamicLighting();
    const carried = SeaLine.carried(snapshot.content.registry, observedSpaceId, authoritativePosition.spaceId, predicted?.position);
    observedSpaceId = authoritativePosition.spaceId;
    observedSpacePresentationKey = nextSpacePresentationKey;
    activeSpaceDefinition = nextSpaceDefinition
      ?? clientSpaceDefinition(snapshot.content.registry, TOPSIDE_SPACE_ID)
      ?? activeSpaceDefinition;
    const sailed = carried !== null && SeaLine.near(carried, authoritativePosition);
    if (!sailed) portalTransitionStartedAtMs = performance.now();
    collisionKey = '';
    groundCache.invalidateResource(0, 0);
    remoteBuffers.clear(); remoteDisplay.clear(); previousRemoteDisplay.clear();
    npcBuffers.clear(); npcDisplay.clear(); previousNpcDisplay.clear(); projectileBuffers.clear(); projectileDisplay.clear();
    boatHealth.clear(); boatShakeRemaining.clear();
    projectileFlightTicks.clear(); projectileHitProgress.clear();
    localProjectiles.clear();
    predicted = playerState(authoritativePosition);
    previous = predicted;
    previousPredicted = predicted;
    presentationCorrection.clear();
    if (sailed) presentationCorrection.begin(carried, predicted.position, 0.4);
    const minimum = renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16);
    worldZoomTarget = Math.max(minimum, Math.min(MAX_WORLD_ZOOM, worldZoomTarget));
    worldZoom = Math.max(minimum, Math.min(MAX_WORLD_ZOOM, worldZoom));
  }
  // The same room of the Delve with something moved in it.
  else if (nextSpaceDefinition?.rogueRoom !== undefined && nextSpaceDefinition.rogueRoom.marks !== activeSpaceDefinition.rogueRoom?.marks) activeSpaceDefinition = nextSpaceDefinition;
  // BUG-060: a chest or station window the player just closed stays closed until the server confirms the close.
  const closingEntityKey = entityWindowKey(snapshot);
  closingEntityWindows.observe(closingEntityKey, performance.now());
  if (snapshot.activeChest !== null && overworldUi.openWindow !== 'chest' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'chest';
  if (snapshot.activeChest === null && overworldUi.openWindow === 'chest') overworldUi.openWindow = null;
  const activePlaceableFrameId = activeObjectFrameId(snapshot.content.registry, snapshot.activePlaceable);
  const activePlaceableFrame = activePlaceableFrameId === null
    ? null : snapshot.content.registry.frames.get(activePlaceableFrameId) ?? null;
  const activeAuthoredEntityFrameId = activePlaceableFrame?.presentation?.surface === 'entity'
    ? activePlaceableFrame.id : null;
  const activePlaceableTags = snapshot.activePlaceable === null
    ? [] : placeableObjectDefinition(snapshot.content.registry, snapshot.activePlaceable)
      ?.components.identity?.tags ?? [];
  if (snapshot.hearthStashOpen && overworldUi.openWindow !== 'content' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow='content';
  if (snapshot.activeChest === null && activeAuthoredEntityFrameId !== null
    && overworldUi.openWindow !== 'content' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'content';
  if (activeAuthoredEntityFrameId === null && activePlaceableTags.includes('container.barrel') && overworldUi.openWindow !== 'barrel' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'barrel';
  if (activeAuthoredEntityFrameId === null && activePlaceableTags.includes('station.furnace') && overworldUi.openWindow !== 'furnace' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'furnace';
  if (activeAuthoredEntityFrameId === null && activePlaceableTags.includes('station.campfire') && overworldUi.openWindow !== 'cooking' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'cooking';
  if (activeAuthoredEntityFrameId === null && activePlaceableTags.includes('station.press') && overworldUi.openWindow !== 'press' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'press';
  if (activeAuthoredEntityFrameId === null && activePlaceableTags.includes('station.cellar') && overworldUi.openWindow !== 'fermentation' && !closingEntityWindows.suppresses(closingEntityKey)) overworldUi.openWindow = 'fermentation';
  if (!snapshot.hearthStashOpen && snapshot.activePlaceable === null && (overworldUi.openWindow === 'barrel' || overworldUi.openWindow === 'furnace'
    || overworldUi.openWindow === 'cooking' || overworldUi.openWindow === 'press'
    || overworldUi.openWindow === 'fermentation' || overworldUi.openWindow === 'content')) overworldUi.openWindow = null;
  // A workbench's session opens the crafting grid (its frame is the crafting surface); closing the grid ends it.
  if (workbenchCrafting.step(snapshot.content.registry, snapshot.activePlaceable, overworldUi.openWindow,
    () => network.closePlaceable())) overworldUi.openWindow = 'crafting';
  if (tradeBench.step(snapshot.content.registry, snapshot.activePlaceable, overworldUi.openWindow,
    () => network.closePlaceable())) overworldUi.openWindow = 'bench';
  if (snapshot.activePlaceable === null && overworldUi.openWindow === 'bench') overworldUi.openWindow = null;
  // The vats have their session like any bench, but a window of their own.
  dyeVats.step(snapshot.content.registry.dyes, overworldUi.openWindow === 'bench' && isDyeVats(snapshot.content.registry, snapshot.activePlaceable));
  // BUG-060: the entity whose window is now on screen, for the close callbacks to record.
  closingEntityWindows.showing(['chest', 'content', 'barrel', 'furnace', 'cooking', 'press', 'fermentation'].includes(overworldUi.openWindow ?? '')
    ? closingEntityKey : null);
  if (optimisticSelectedSlot !== null && snapshot.survival?.selectedSlot === optimisticSelectedSlot) {
    optimisticSelectedSlot = null;
  }
  const weatherTick = calendarTickForSnapshot(snapshot);
  const calendar = calendarAtTick(Number(weatherTick) * SIM_STEPS_PER_AUTHORITY_TICK);
  audio.setAmbienceContext(
    calendar.season,
    authorityDayProgress(weatherTick),
    activeSpaceDefinition.audioBed === 'cave' || activeSpaceDefinition.audioBed === 'debug' ? 'cellar' : 'estate',
  );
  const activeWeather = weatherVisualState(worldWeatherMode(), weatherTick, worldWindDirection(), worldDayMinutes());
  const weather = activeSpaceDefinition.environment === 'outdoor' && activeSpaceDefinition.weather
    ? activeWeather
    : { ...activeWeather, raining: false, cloudShadow: 0, cloudCover: 0, wind: 0 };
  rain.update();
  const inCombat = updateMusicContext(snapshot, weather.raining);
  const ownPlace = snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex);
  const way = snapshot.identityHex === null ? undefined : snapshot.playerJumps.get(snapshot.identityHex);
  const tick = snapshot.clock?.authorityTick ?? 0n;
  const climbing = ownPlace !== undefined && climbsStill(way, ownPlace.actionStartedTick, tick);
  if (predicted) {
    const ride = localMount(snapshot);
    if (ride !== null) seaLine.approach(snapshot.content.registry, { spaceId: activeSpaceDefinition.spaceId, ...predicted.position });
    const terrain = renderTerrainFor(snapshot);
    const [tileX, tileY] = footTile(predicted.position);
    const plant = plantUnderfoot(snapshot, predicted.position);
    const { biome, ground } = groundUnderFoot(snapshot, terrain, tileX, tileY, predicted.deck === true);
    const alarm = townAlarm.watch(snapshot.worldSpeech, tick, performance.now(), { spaceId: activeSpaceDefinition.spaceId, x: predicted.position.x / TILE_SIZE_FIXED, y: predicted.position.y / TILE_SIZE_FIXED, registry: snapshot.content.registry });
    if (alarm !== null) setToast(alarm, 'info', 240);
    worldSounds.observe(performance.now(), predicted.position, {
      space: activeSpaceDefinition.spaceId, day: authorityDayProgress(weatherTick),
      registry: snapshot.content.registry,
      biome, ground, season: calendar.season,
      low: lastLow, plant, climbing, airborne: !climbing && way !== undefined && tick <= way.untilTick,
      sitting: ownPlace?.actionKind === 'sitting', looking: spyglass.looking, helm: shipHelm.state,
      cave: activeSpaceDefinition.audioBed === 'cave' || activeSpaceDefinition.rogueRoom !== undefined,
      indoor: activeSpaceDefinition.environment === 'indoor', raining: activeWeather.raining,
      cart: cartDriver.pulledBy, mount: !ride ? cartDriver.pulledBy === 'horse' ? 'horse' : null : runtimeNpcMount(snapshot.content.registry, ride)?.adapter === 'boat' ? 'boat' : 'horse',
      window: overworldUi.openWindow, balance: snapshot.wallet?.balanceBronze, chest: snapshot.activeChest?.id,
      health: snapshot.stats?.healthCenti, combat: inCombat,
      fishing: snapshot.fishingCast?.startedTick, cursor: snapshot.inventoryCursor?.itemKind, equipped: selectedItem(snapshot),
      itemTags: kind => liveItemDefinition(snapshot, kind)?.tags,
      voiceOf: id => snapshot.wildlifeProfiles.get(id)?.species ?? snapshot.outdoorEnemyProfiles?.get(id)?.enemyKind,
      hostile: id => network.seaHuntOf(id) !== null || !!(snapshot.outdoorEnemyProfiles?.get(id) ?? snapshot.rogueEnemyProfiles.get(id)),
      npcs: snapshot.npcs, works: industry.audibleMachines, rail: industry.rideSound(), machines: snapshot.placeables, walls: worldCollision.obstacles ?? [],
      ...(roomsShown?.spaceId === activeSpaceDefinition.spaceId
        ? { hidden: (x: number, y: number) => roomsShown!.hides(x / FIXED_UNITS_PER_PIXEL, y / FIXED_UNITS_PER_PIXEL) }
        : eyes === undefined && roomPlanForSpace(snapshot.content.registry, activeSpaceDefinition.spaceId)?.plan.dark === true
          ? { hidden: () => true } : {}),
    });
    const standsAt = String(climbTile(predicted.position));
    if (ownPlace !== undefined) ownHeard = ownNoise.observe(ownPlace, {
      tick, running: lastSprinting, ridesHorse: ride !== null && runtimeNpcMount(snapshot.content.registry, ride)?.adapter === 'horse', picksLock: (network.ownTownLock()?.lock ?? '') !== '', raining: weather.raining,
      surface: ground, space: activeSpaceDefinition.spaceId, plant,
      casts: [...network.magicCasts()].filter(({ owner }) => owner.toHexString() === snapshot.identityHex),
      threwTick: [...network.climbingRopes()].find(rope => rope.owner.toHexString() === snapshot.identityHex && rope.hungTick + 20n > tick && standsAt === String(Object.values(ropeFoot(rope as never))))?.hungTick,
    }, performance.now());
    const groundAt = (x: number, y: number, deck: boolean) => groundUnderFoot(snapshot, terrain, x, y, deck).ground;
    lureThrows.listen({ space: activeSpaceDefinition.spaceId, listener: predicted.position, tick, walls: worldCollision.obstacles ?? [], groundAt, raining: weather.raining });
    othersHeard.observe(otherPlayers(snapshot), {
      space: activeSpaceDefinition.spaceId, listener: predicted.position, tick, registry: snapshot.content.registry,
      raining: weather.raining, walls: worldCollision.obstacles ?? [],
      groundAt,
      mountOf: id => { const mount = snapshot.npcs.find(npc => npc.rider?.toHexString() === id); return mount === undefined ? null : runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'boat' ? 'boat' : 'horse'; },
      aloft: id => { const jump = snapshot.playerJumps.get(id); return jump !== undefined && tick <= jump.untilTick; },
    });
  }
  if (observedResourceRevision !== network.resourceRevision) {
    observedResourceRevision = network.resourceRevision;
    const visibleResourceIds = new Set<bigint>();
    for (const resource of snapshot.resources) {
      visibleResourceIds.add(resource.id);
      const previousHealth = resourceHealth.get(resource.id);
      const previousYield = resourceYieldProgress.get(resource.id);
      if ((previousHealth !== undefined
        && previousHealth <= survivalResourceInitialHealth(
          resource.kind, MATURE_TREE_GROWTH_STAGE, snapshot.content.registry,
        )
        && resource.health < previousHealth
        && !resource.depleted)
        // Mining work between payouts is a landed strike too.
        || (previousYield !== undefined && miningWorkAdvanced(previousYield, resource))) {
        treeShakeRemaining.set(resource.id, 16);
        worldSounds.at({ action: 'strike', kind: resource.kind },
          { x: (resource.tileX + 0.5) * TILE_SIZE_FIXED, y: (resource.tileY + 1) * TILE_SIZE_FIXED }, resource.spaceId);
      } else if (previousHealth !== undefined && previousHealth > 0 && resource.health <= 0 && resource.depleted && !picksFlower(resource.kind)) {
        worldSounds.at({ action: 'fall', kind: resource.kind },
          { x: (resource.tileX + 0.5) * TILE_SIZE_FIXED, y: (resource.tileY + 1) * TILE_SIZE_FIXED }, resource.spaceId);
      }
      const bears = runtimeResourceDefinition(snapshot.content.registry, resource)?.fruitHarvest;
      if (bears !== undefined && fruitPicks.see(resource, bears, snapshot.clock?.authorityTick ?? 0n, cropCalendarOffsetForSnapshot(snapshot), visualTickClock.renderTick, tree => handsNear(snapshot, tree))) {
        treeShakeRemaining.set(resource.id, 6);
      }
      resourceHealth.set(resource.id, resource.health);
      resourceYieldProgress.set(resource.id, resource.yieldProgress);
    }
    for (const id of resourceHealth.keys()) {
      if (!visibleResourceIds.has(id)) { resourceHealth.delete(id); resourceYieldProgress.delete(id); }
    }
    fruitPicks.settle(visualTickClock.renderTick, id => visibleResourceIds.has(id));
    for (const id of treeShakeRemaining.keys()) {
      if (!visibleResourceIds.has(id)) treeShakeRemaining.delete(id);
    }
  }
  for (const [id, remaining] of treeShakeRemaining) {
    if (remaining <= 1) treeShakeRemaining.delete(id);
    else treeShakeRemaining.set(id, remaining - 1);
  }
  for (const [id, remaining] of boatShakeRemaining) {
    if (remaining <= 1) boatShakeRemaining.delete(id);
    else boatShakeRemaining.set(id, remaining - 1);
  }
  for (const [id, remaining] of resourceGlanceRemaining) {
    if (remaining <= 1) resourceGlanceRemaining.delete(id);
    else resourceGlanceRemaining.set(id, remaining - 1);
  }
  // A chunk window move, a chunk arrival or a revision swap changes chunk collision (S4d).
  const chunkCollisionChanged = (topsideChunkCollision(snapshot)?.serial ?? 0) !== appliedChunkCollisionSerial;
  const machinesChanged = industry.machinesOnGround(snapshot, activeSpaceDefinition.spaceId).key !== appliedMachines;
  if ((networkDirty || chunkCollisionChanged || machinesChanged) && collisionBootstrapReady({
    connected: snapshot.connected,
    identityReady: snapshot.identityHex !== null,
    worldSeedReady: snapshot.worldSeed !== null,
    clockReady: snapshot.clock !== null,
    environmentReady: snapshot.environment !== null,
    playerReady: authoritativePosition !== null,
  })) refreshCollision(snapshot);
  syncTouchControls();
  if (!worldTouchActionAvailable()) worldTouchInput.reset();
  updateDefenseHold(); updateBlow();
  const defending = snapshot.combatState?.kind === 'dodge' || snapshot.combatState?.kind === 'block';
  if (perfectGuardWatch.observe(snapshot.combatState?.perfectGuardTick)) {
    perfectGuardUntilMs = performance.now() + 350;
    setToast('Perfect guard', 'success', 40);
    audio.emit({ action: 'block' });
  }
  const foundRegion = runtimeActivityExperience(snapshot.content.registry, 'discover_region');
  const discoveries = [foundRegion, foundRegion + runtimeActivityExperience(snapshot.content.registry, 'discover_coast')]
    .map(amount => discoveryExperience(amount, explorerSkills(snapshot).fieldNotes));
  const trainedTracks = [...snapshot.skillTracks];
  const discovered = discoveryWatch.observe(trainedTracks.length === 0 ? undefined
    : trainedTracks.find(row => row.track === 'explorer')?.experience ?? 0n, discoveries);
  if (discovered !== null) {
    setToast(`New ${discovered === discoveries[1] ? 'coast found' : 'ground explored'}: +${discovered} Journeyman experience`, 'success', 90);
  }
  const turned = spyglass.turn(directionFromKeys(), performance.now());
  if (turned !== null) showResult(turned, null);
  const vessel = helmedShip(snapshot);
  if (steeringChoice.changed(readShipSteering())) setToast('The steering changes the next time you board a ship', 'info', 180);
  const wished = spyglass.looking || defending || climbing || industry.riding() || ownPassage(snapshot) !== null || snapshot.rogueRun?.phase === 'reward' || delve.talking || sceneStage.held ? 'idle' : directionFromKeys();
  const mount = localMount(snapshot);
  const mounted = mount !== null;
  // A ship under sail has orders of its own; its pilot does not walk.
  const direction = vessel === null ? slantHold.steer(wished, mounted, performance.now()) : 'idle';
  const land = cartLand(activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID ? freightCollision(network.willowCart, worldCollision) : worldCollision);
  const movement = movementPlanes(snapshot.content.registry, land, boatCollision, snapshot.clock?.authorityTick ?? 0n);
  const medium = runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'boat' ? 'water' : 'ground';
  const bare = vesselCollision(movement(medium, () => ({
    kind: 'player', mount, effects: [...snapshot.effects],
  })), mount?.kind);
  // The same paths of ice as the authority sees, or every step on them would be taken back.
  const ice = mounted ? [] : frozenPaths(network.spellStates(), activeSpaceDefinition.spaceId, snapshot.clock?.authorityTick ?? 0n);
  const movementCollision = iceCollision(bare, ice), walking = iceCollision(land, ice);
  const sprintRequested = direction !== 'idle'
    && !mounted
    && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
  if (sprintRequested) lowWalk.standUp();
  // The world asks the same before it moves anybody: not on a mount, not with both arms round something.
  const walksLow = lowWalk.low && !mounted && !defending && !handsOccupied(snapshot);
  if (direction !== lastDirection || sprintRequested !== lastSprinting || walksLow !== lastLow) {
    lastDirection = direction;
    lastSprinting = sprintRequested;
    lastLow = walksLow;
    network.setMovementIntent(direction, sprintRequested, walksLow);
  }
  const carts = cartsNow();
  cartDriver.update(ownTeam(snapshot, carts), carts, predicted, movementCollision, activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID ? () => null
    : (tileX, tileY) => terrainBiomeAt(renderTerrainFor(snapshot), tileX, tileY), travelPace(snapshot.content.registry));
  const authoritative = network.ownPosition();
  const helmed = network.watchHelm(vessel?.id ?? null), sailed = shipHelm.update(vessel === null ? null : {
    boatId: vessel.id, ship: shipShown(snapshot, vessel), row: helmed === null ? null : helmRow(helmed), mine: helmed?.pilot?.toHexString() === snapshot.identityHex,
    direction: wished, water: bare, keepOpen: keptOpen(runtimeHearthFerryNetwork(snapshot.content.registry), activeSpaceDefinition.spaceId), weather: helmWeather(snapshot),
  });
  if (sailed?.state != null && !helmExplained) {
    helmExplained = true;
    setToast(helmHint(touchControls.available), 'info', 360);
  }
  const news = seaNews.tell(shipHelm.state, shipHelm.ship, helmWeather(snapshot));
  if (news !== null) setToast(news, 'info', 240);
  const drawn = seaChartNews.tell(snapshot.connected ? snapshot.identityHex : null, snapshot.ownSeaKnown, seaHere(snapshot), hasSeaChart(snapshot));
  if (drawn !== null) setToast(drawn, 'info', 300);
  const afloat = localMount(snapshot), hauled = seaHaul.tell(afloat !== null && predicted !== null && snapshot.shipHolds?.get(afloat.id) !== undefined ? afloat.id : null, afloat === null ? [] : cargoShown(snapshot.shipHolds?.get(afloat.id), snapshot.filledCells)?.cells ?? [], predicted?.position ?? { x: 0, y: 0 },
    seaHere(snapshot) === null ? [] : network.seaDrift(), performance.now() / 1_000, itemKind => liveItemDefinition(snapshot, itemKind)?.displayName ?? sentenceCase(itemKind));
  if (hauled !== null) setToast(hauled, 'info', 200);
  const aboardShip = afloat?.id ?? crewShip(ownPassage(snapshot)?.passage ?? ''), huntedBy = aboardShip === null ? null : [...network.seaHunts()].find(({ boatId }) => boatId === aboardShip) ?? null;
  const call = serpentCalls.tell(huntedBy, huntedBy === null ? '' : snapshot.npcs.get(huntedBy.npcId)?.displayName ?? 'Something large');
  if (call !== null) setToast(call, 'info', 220);
  if (vessel !== null && shipHelm.tiedUp()) {
    stepOffBoat(snapshot, vessel);
  }
  if (sailed?.corrected != null) {
    const { from, to } = sailed.corrected;
    if (previous !== null) previous = { ...previous, position: rebaseInterpolationPosition(previous.position, from, to) };
    if (Math.hypot(from.x - to.x, from.y - to.y) > 24 * TILE_SIZE_FIXED) presentationCorrection.clear(); else presentationCorrection.begin(from, to, glideSeconds(sailed.corrected));
  }
  const ride = ownPassage(snapshot), passageTick = passageClock.step(visualTickClock.renderTick), carried = ride === null ? null : rideAt(snapshot, ride, passageTick, null, 1);
  if (authoritative !== null && sailed?.state == null && carried === null) {
    const reconciliation = network.reconcile(predicted, playerState(authoritative), movementCollision, cartDriver.active ? cartDriver : undefined);
    if (reconciliation !== null) {
      if (previous !== null && predicted !== null) {
        previous = { ...previous, position: rebaseInterpolationPosition(
          previous.position, predicted.position, reconciliation.player.position,
        ) };
      }
      if (predicted !== null && reconciliation.errorFixed > 0 && !reconciliation.hardSnap) {
        presentationCorrection.begin(predicted.position, reconciliation.player.position);
      } else if (reconciliation.hardSnap) {
        presentationCorrection.clear();
        if (predicted !== null && travel.blinked()) cameraGlide.begin(predicted.position, reconciliation.player.position);
      }
      predicted = reconciliation.player;
    }
  }
  if (predicted !== null) {
    const playerVitals = resolvedPlayerVitals(snapshot);
    const sprintCost = playerVitals?.sprint == null
      ? 1
      : sprintVigourCostForSteps(playerVitals.sprint.vigourDrainCentiPerSecond, 1);
    const sprinting = sprintRequested
      && playerVitals?.sprint != null
      && displayedVigourCenti(playerVitals.vigour) >= sprintCost;
    const rogueMoveSpeed = mounted ? 0 : rogueMoveSpeedBonus(snapshot);
    const pace = travelPace(snapshot.content.registry);
    const pathfinder = mounted || activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID ? 0 : explorerSkills(snapshot).pathfinder;
    const { huntersStride, softStep } = mounted ? { huntersStride: 0, softStep: 0 } : combatSkills(snapshot);
    const worn = pathfinder === 0 ? undefined
      : biomeWalked(terrainBiomeAt(renderTerrainFor(snapshot), Math.floor(predicted.position.x / TILE_SIZE_FIXED), Math.floor(predicted.position.y / TILE_SIZE_FIXED)), predicted, worldCollision);
    const sprintPlain = runtimeSprintAbilityDefinition(snapshot.content.registry)?.speedPermille;
    const pacePermille = footPermille(pace, {
      running: sprinting && playerVitals?.sprint != null && sprintPlain !== undefined ? { permille: playerVitals.sprint.speedPermille, plain: sprintPlain } : null,
      low: walksLow, softStep, boonPermille: rogueMoveSpeed,
      skillPermille: huntersStride * HUNTERS_STRIDE_PERCENT * 10 + pathfinderPermille(pathfinder, worn),
    });
    // Roots, frost and fear, just as the authority reckons them.
    const { direction: stepped, permille: stepPermille } = stepWithStatus(mounted ? [] : ownStatuses(network.spellStates(), snapshot.identityHex, activeSpaceDefinition.spaceId, snapshot.clock?.authorityTick ?? 0n),
      direction === 'idle' ? null : direction, pacePermille);
    const ridePermille = medium === 'water' ? boatSpeedPermille(sailingSkills(snapshot), mount?.kind ?? '',
      windVectorForMode(worldWindDirection(), calendarTickForSnapshot(snapshot), worldDayMinutes()), direction === 'idle' ? null : direction, fairWindPercent(snapshot.content.registry, snapshot.effects, snapshot.clock?.authorityTick ?? 0n))
      : mounted ? horsePermille(explorerSkills(snapshot).horsemanship) : 1_000;
    if (carried !== null) presentationCorrection.clear();
    predicted = carried !== null ? { ...predicted, position: { x: Math.round(carried.x), y: Math.round(carried.y) }, facing: carried.facing, moving: false }
      : sailed?.state != null ? { ...predicted, position: { x: sailed.state.x, y: sailed.state.y }, facing: headingFacing(sailed.state.heading), moving: sailed.state.speed !== 0 }
      : authoritative?.actionKind==='sitting' ? playerState(authoritative) : defending ? predicted : cartDriver.active ? cartDriver.step(predicted, stepped) : mounted
      ? movePlayerMounted(predicted, direction === 'idle' ? null : direction, movementCollision, mount?.kind, ridePermille, pace)
      : movePlayerAtSpeedPermille(predicted, stepped, walking, stepPermille);
    network.recordPredictedStep(
      mounted ? direction : stepped ?? 'idle',
      predicted,
      mounted ? mountedPermille(pace, mount?.kind, ridePermille) : stepPermille,
    );
  }
  if (cartDriver.stuck !== undefined && performance.now() - saidStuck > 4_000) { saidStuck = performance.now(); setToast(cartDriver.stuck === 0 ? 'The cart does not fit through here' : 'The last carts do not fit through here', 'info', 120); }
  previousPredicted = previous ?? predicted;
  presentationCorrection.advance(1 / SIM_TICKS_PER_SECOND);
  cameraGlide.advance(1 / SIM_TICKS_PER_SECOND);

  network.drainPositionCommits((player) => {
    const id = player.identity.toHexString();
    if (player.authorityTick > latestPositionAuthorityTick) latestPositionAuthorityTick = player.authorityTick;
    if (id === snapshot.identityHex) return;
    const buffer = remoteBuffers.get(id) ?? new RemoteSnapshotBuffer();
    buffer.push(player);
    remoteBuffers.set(id, buffer);
  });
  network.drainDeletedPositionIds((id) => {
    remoteBuffers.delete(id);
    remoteDisplay.delete(id);
    previousRemoteDisplay.delete(id);
    avatarAnimations.delete(id); holding.forget(id);
  });
  network.drainNpcCommits((npc) => {
    if (npc.kind === 'boat') {
      const previous = boatHealth.get(npc.id);
      if (previous !== undefined && npc.health < previous.health && npc.health > 0) {
        boatShakeRemaining.set(npc.id, 16);
        worldSounds.at({ action: 'strike', material: 'wood' }, npc, npc.spaceId);
      }
      boatHealth.set(npc.id, { health: npc.health, x: npc.x, y: npc.y, spaceId: npc.spaceId });
    }
    const buffer = npcBuffers.get(npc.id) ?? new RemoteSnapshotBuffer();
    buffer.push(npcSnapshot(npc));
    npcBuffers.set(npc.id, buffer);
  });
  network.drainDeletedNpcIds((id) => {
    const previous = boatHealth.get(id);
    if (previous !== undefined && previous.health <= 1 && predicted !== null
      && previous.spaceId === activeSpaceDefinition.spaceId
      && Math.hypot(previous.x - predicted.position.x, previous.y - predicted.position.y) <= 6 * TILE_SIZE_FIXED) {
      worldSounds.at({ action: 'strike', material: 'wood' }, previous, previous.spaceId);
    }
    boatHealth.delete(id);
    boatShakeRemaining.delete(id);
    npcBuffers.delete(id);
    npcDisplay.delete(id);
    previousNpcDisplay.delete(id);
    npcHitFeedback.delete(id);
  });
  network.drainProjectileCommits(({ row, authorityTick }) => {
    const isLocalOwner = snapshot.identityHex !== null && row.owner.toHexString() === snapshot.identityHex;
    if (isLocalOwner) {
      localProjectiles.observeServerRow(row, authorityTick, performance.now(), localMount(snapshot) !== null);
    }
    const buffer = projectileBuffers.get(row.id) ?? new ProjectileSnapshotBuffer();
    const flightTicks = projectileFlightTicks.get(row.id)
      ?? (row.state === 'flying'
        ? Math.max(1, Number(row.expiresTick - row.spawnedTick) - 1)
        : BOW_MAX_PROJECTILE_FLIGHT_TICKS);
    projectileFlightTicks.set(row.id, flightTicks);
    if (row.state === 'hit' && !projectileHitProgress.has(row.id)) {
      if (!isLocalOwner || !localProjectiles.managesServerProjectile(row.id)) {
        worldSounds.at({ action: 'strike', material: row.hitKind, gain: 0.62 }, row, row.spaceId);
      }
      projectileHitProgress.set(row.id, Math.max(
        0,
        Math.min(1, Number(authorityTick - row.spawnedTick) / flightTicks),
      ));
    }
    buffer.push({
      authorityTick,
      spawnedTick: row.spawnedTick,
      x: row.x,
      y: row.y,
      velocityX: row.velocityX,
      velocityY: row.velocityY,
      state: row.state,
    });
    projectileBuffers.set(row.id, buffer);
  });
  network.drainDeletedProjectileIds((id) => {
    localProjectiles.deleteServerProjectile(id);
    projectileBuffers.delete(id);
    projectileDisplay.delete(id);
    projectileFlightTicks.delete(id);
    projectileHitProgress.delete(id);
  });
  const combatTextNow = performance.now();
  const activeSpellBook = spellBook(snapshot.content.registry);
  const combatCasts = [...network.magicCasts(), ...network.peekPassedCasts()];
  network.drainCombatTextCommits((commit) => {
    const delayMs = commit.targetKind === 'npc'
      ? spellJumpImpactDelayMs(combatCasts, activeSpellBook, activeSpaceDefinition.spaceId, commit.targetId, snapshot.clock?.authorityTick)
      : 0;
    const startedAtMs = combatTextNow + delayMs;
    floatingCombatTexts.push({ ...commit, startedAtMs });
    if (commit.targetKind === 'npc') {
      npcHitFeedback.set(commit.targetId, startedAtMs); ownHitStop.hit(combatTextNow);
      const target = snapshot.npcs.get(commit.targetId);
      if (target) {
        worldSounds.at({ action: 'strike', material: 'body', ...(delayMs > 0 ? { delay: delayMs / 1_000 } : {}) }, target, target.spaceId);
        worldSounds.at({ action: 'hurt',
          kind: snapshot.wildlifeProfiles.get(target.id)?.species ?? snapshot.outdoorEnemyProfiles?.get(target.id)?.enemyKind ?? target.kind, gain: 0.72, delay: 0.055 + delayMs / 1_000 }, target, target.spaceId);
      }
    }
    if (commit.targetKind === 'npc' && (snapshot.rogueEnemyProfiles.get(commit.targetId) ?? snapshot.outdoorEnemyProfiles?.get(commit.targetId)) !== undefined) musicStruckEnemy = true;
    if (floatingCombatTexts.length > 32) floatingCombatTexts.shift();
  });
  for (let index = floatingCombatTexts.length - 1; index >= 0; index -= 1) {
    if (combatTextNow - floatingCombatTexts[index]!.startedAtMs >= 1_100) {
      floatingCombatTexts.splice(index, 1);
    }
  }
  for (const [npcId, startedAtMs] of npcHitFeedback) {
    if (combatTextNow - startedAtMs >= NPC_HIT_REMEMBERED_MS) npcHitFeedback.delete(npcId);
  }
  const authorityTick = presentationAuthorityTick(
    snapshot.clock?.authorityTick,
    latestPositionAuthorityTick,
  );
  objectPresentations.litHearth = burningHearth(snapshot, authorityTick);
  const renderTick = renderTickClock.advance(1 / SIM_TICKS_PER_SECOND, authorityTick);
  visualTickClock.advance(
    1 / SIM_TICKS_PER_SECOND,
    authorityTick,
  );
  for (const [id, buffer] of remoteBuffers) {
    const remoteMount = snapshot.npcs.find((npc) => npc.rider?.toHexString() === id);
    // Remote effects are private. Active traversal uses authority positions rather
    // than inventing the remote actor's grants during presentation extrapolation.
    const remoteCollision = runtimeTraversalPolicy(snapshot.content.registry)?.mode === 'active' ? undefined
      : runtimeNpcMount(snapshot.content.registry, remoteMount)?.adapter === 'boat' ? boatCollision : worldCollision;
    const sample = buffer.sample(renderTick, remoteCollision);
    if (sample !== null) {
      const current = remoteDisplay.get(id);
      if (current !== undefined) previousRemoteDisplay.set(id, current);
      remoteDisplay.set(id, sample);
    }
  }
  for (const [id, buffer] of npcBuffers) {
    // Water and flying wildlife intentionally occupy terrain that blocks
    // players, so NPC presentation must not use player collision extrapolation.
    const sample = buffer.sample(renderTick);
    if (sample !== null) {
      previousNpcDisplay.set(id, npcDisplay.get(id) ?? sample);
      npcDisplay.set(id, sample);
    }
  }
  cartViews.tick(carts, renderTick);
  for (const [id, buffer] of projectileBuffers) {
    const sample = buffer.sample(renderTick);
    if (sample !== null) projectileDisplay.set(id, sample);
  }
  if (networkDirty) {
    networkDirty = false;
    const status = snapshot.error === null
      ? snapshot.connected ? 'Shared island online' : 'Connecting to shared island'
      : `Network ${snapshot.error}`;
    if (status !== lastNetworkStatus) {
      lastNetworkStatus = status;
      setToast(status, snapshot.error === null ? 'info' : 'failure');
    }
  }
  if (toastTicks > 0) toastTicks -= 1;
  if (vigourDenyTicks > 0) vigourDenyTicks -= 1;
}

function profileName(profiles: OverworldView['profiles'], identity: string): string {
  return profiles.get(identity)?.displayName ?? 'Farmer';
}

interface OnlinePlayerListEntry {
  readonly identityHex: string;
  readonly displayName: string;
  readonly self: boolean;
  readonly idleMinutes: number | null;
  readonly homesteadRole: 'guest' | 'worker' | 'builder' | null;
}

let onlinePlayerCacheRevision = -1;
let onlinePlayerCacheMinute = -1;
let onlinePlayerCacheIdentity: string | null = null;
let onlinePlayerCacheMembers = '';
let onlinePlayerCache: readonly OnlinePlayerListEntry[] = [];

function onlinePlayerEntries(snapshot: OverworldView): readonly OnlinePlayerListEntry[] {
  const minute = Math.floor(Date.now() / 60_000);
  const farm = homesteadOfRoster(snapshot.homesteads, activeSpaceDefinition.spaceId, snapshot.identityHex);
  const memberSignature = [farm, ...[...snapshot.homesteadMembers]
    .map((row) => `${row.spaceId}:${row.guest.toHexString()}:${row.role}`)
    .sort()]
    .join('|');
  if (onlinePlayerCacheRevision === network.presenceRevision
    && onlinePlayerCacheMinute === minute
    && onlinePlayerCacheIdentity === snapshot.identityHex
    && onlinePlayerCacheMembers === memberSignature) return onlinePlayerCache;
  onlinePlayerCacheRevision = network.presenceRevision;
  onlinePlayerCacheMinute = minute;
  onlinePlayerCacheIdentity = snapshot.identityHex;
  onlinePlayerCacheMembers = memberSignature;
  onlinePlayerCache = [...snapshot.profiles]
    .filter((profile) => profile.online)
    .map((profile) => ({
      identityHex: profile.identity.toHexString(),
      displayName: profile.displayName,
      self: profile.identity.toHexString() === snapshot.identityHex,
      idleMinutes: onlinePlayerIdleMinutes(profile.lastActiveAtMicros),
      homesteadRole: farm === null ? null : homesteadRoleOn(snapshot.homesteadMembers, farm, profile.identity.toHexString()),
    }))
    .sort((left, right) => Number(right.self) - Number(left.self)
      || left.displayName.localeCompare(right.displayName));
  return onlinePlayerCache;
}

let optimisticSelectedSlot: number | null = null;
let optimisticVigourCenti: number | null = null;
let vigourDenyTicks = 0;
function selectedItem(snapshot: OverworldView): string {
  return selectedItemRow(snapshot)?.itemKind ?? 'empty';
}

function liveItemDefinition(snapshot: OverworldView, itemKind: string) {
  return runtimeItemDefinition(snapshot.content.registry, itemKind);
}

function liveItemContentDefinition(snapshot: OverworldView, itemKind: string) {
  if (runtimeItemDefinition(snapshot.content.registry, itemKind) === null) return null;
  return snapshot.content.registry.items.get(`item:${itemKind}`) ?? null;
}

function clientProcessorRuntime(snapshot: OverworldView, placeable: WorldPlaceable) {
  return cachedProcessorRuntime(snapshot.content.registry, placeable);
}

function processorInterfaceForAdapter(adapter: ProcessAdapter) {
  if (adapter === 'smelting') return 'furnace' as const;
  if (adapter === 'campfire_cooking') return 'cooking' as const;
  if (adapter === 'press') return 'press' as const;
  return adapter === 'fermentation' ? 'fermentation' as const : 'barrel' as const;
}

function processorTimingContext(snapshot: OverworldView, placeable: WorldPlaceable): ProcessorTimingContext {
  return {
    registry: snapshot.content.registry,
    slots: snapshot.activePlaceable?.id === placeable.id ? snapshot.openPlaceableSlots : undefined,
    fire: snapshot.activePlaceable?.id === placeable.id ? snapshot.openStationFire ?? null : null,
    barrelRank: homesteadUpgradeRank(snapshot, 'barrel'),
    vintageRank: homesteadUpgradeRank(snapshot, 'vintage'),
    barrelingRank: estateFarmingSkills(snapshot).barreling,
    cooperRank: estateIndustrySkills(snapshot).cooper,
    crankRank: estateIndustrySkills(snapshot).crank,
  };
}

function processorTiming(
  snapshot: OverworldView,
  placeable: WorldPlaceable,
  authorityTick: bigint,
) {
  return projectProcessorTiming(placeable, authorityTick, processorTimingContext(snapshot, placeable));
}

function selectedAimedUseAction(snapshot: OverworldView) {
  const definition = liveItemContentDefinition(snapshot, selectedItem(snapshot));
  if (definition?.tags.includes('item.ranged_weapon') !== true) return null;
  return selectedItemLifecycleAction(definition, 'aimedUse');
}

/** Content prompts may be all capitals; the object's own name keeps the spelling it has in the content. */
function authoredWording(text: string, snapshot: OverworldView, placeable: Parameters<typeof placeableObjectDefinition>[1]): string {
  const name = placeableObjectDefinition(snapshot.content.registry, placeable)?.displayName ?? '';
  return sentenceCase(text, [name, name.split("'s ")[0]!]);
}

function liveItemLabel(snapshot: OverworldView, itemKind: string): string {
  return liveItemDefinition(snapshot, itemKind)?.displayName
    ?? hotbarItemLabel(itemKind, snapshot.content.registry);
}

/** The selected item's row: the hotbar cell or the Main Hand cell the stored selection names. */
function selectedItemRow(snapshot: OverworldView) {
  const selected = optimisticSelectedSlot ?? snapshot.survival?.selectedSlot ?? 0;
  return snapshot.playerCells.get(selectedSlotCell(selected));
}

/** The hotbar and backpack rows: what the build palette and furniture placement draw from. */
function bagAndHotbarRows(snapshot: OverworldView) {
  return [...snapshot.playerCells.container('hotbar'), ...snapshot.playerCells.container('backpack')];
}

function equippedLightRow(snapshot: OverworldView) {
  if (bowChargeStartedAtMs !== null) return null;
  const row = snapshot.playerCells.get({ container: 'equipment', index: OFF_HAND_EQUIPMENT_INDEX });
  if (row === undefined || row.quantity <= 0) return null;
  const definition = liveItemContentDefinition(snapshot, row.itemKind);
  return definition?.light !== undefined
    && definition.equip?.slot === 'off_hand'
    && selectedItemLifecycleAction(definition, 'equipmentUse') !== null
    ? row
    : null;
}

/** The same object until a skill changes, so what is worked out of it can be remembered too. */
function trainedSkillRanks(snapshot: OverworldView): Readonly<Record<string, number>> {
  return ranksOfNodes(snapshot.skillNodes);
}

function fishingBiteTicks(snapshot: OverworldView): bigint {
  return fishingCastTicks(farmingEffects(snapshot.content.registry, trainedSkillRanks(snapshot)).masterAngler);
}

function combatSkills(snapshot: OverworldView) {
  return combatEffects(snapshot.content.registry, trainedSkillRanks(snapshot));
}

/** A ship as the world sails it: with its parts, at the pace of the content. */
function shipShown(snapshot: OverworldView, boat: { readonly id: bigint; readonly kind: string }): Ship | null {
  const ship = fittedShip(boat.kind, network.shipOutfitOf(boat.id)?.parts);
  return ship === null ? null : pacedShip(ship, travelPace(snapshot.content.registry));
}

function explorerSkills(snapshot: OverworldView) {
  return explorerEffects(snapshot.content.registry, trainedSkillRanks(snapshot));
}

/** The land one climbs on; rooms and caves have no such walls. */
const openLand = (): CollisionMap | null => hasPublishedGround(activeSpaceDefinition) ? worldCollision : null;
function climbStrength(snapshot: OverworldView): ClimbStrength | null {
  const { registry } = snapshot.content, vitals = resolvedPlayerVitals(snapshot), usual = runtimeCharacterCombatBalance(registry)?.baseAttribute;
  if (vitals === null || usual === undefined) return null;
  const balance = climbingBalance(registry);
  return { throwSteps: throwSteps(balance, vitals.attributes.dex), stepCostCenti: climbStepCostCenti(balance, vitals.attributes, usual),
    vigourCenti: vitals.vigour, skill: skillCapabilitiesOf(registry, trainedSkillRanks(snapshot)).maximumFootCliffLevels };
}

function sailingSkills(snapshot: OverworldView) {
  return sailingEffects(snapshot.content.registry, trainedSkillRanks(snapshot));
}

function ownIndustrySkills(snapshot: OverworldView) {
  return industryEffects(snapshot.content.registry, trainedSkillRanks(snapshot));
}

/** Barrels and presses on an estate work with the skills of its owner, also for a guest who looks at them. */
function estateIndustrySkills(snapshot: OverworldView) {
  return industrySkillEffects(snapshot.content.registry,
    Object.fromEntries([...(snapshot.activeFarmSkillNodes ?? [])].map(({ nodeId, rank }) => [nodeId, rank])));
}

function sailing(snapshot: OverworldView): boolean {
  return runtimeNpcMount(snapshot.content.registry, localMount(snapshot))?.adapter === 'boat';
}

function snapshotEffectModifiers(snapshot: OverworldView) {
  const authorityTick = snapshot.clock?.authorityTick ?? 0n;
  return modifiersForEffects([...snapshot.effects], authorityTick, (effectKind) => (
    runtimeEffectDefinition(snapshot.content.registry, effectKind)
  ), snapshot.rogueRun === null ? 1 : DELVE_COURSE_SHARE);
}

/** Asked for many times in a frame. A changed cell, skill, slot or drawn bow each give another input, and so a new answer. */
function snapshotLoadout(snapshot: OverworldView) {
  return loadoutOf(snapshot.content.registry, snapshot.playerCells.carried(), optimisticSelectedSlot ?? snapshot.survival?.selectedSlot ?? 0,
    snapshot.equipmentSkillPriority ?? NO_SKILL_PRIORITY, trainedSkillRanks(snapshot), bowChargeStartedAtMs !== null);
}

function rangerStanding(snapshot: OverworldView) {
  const guild = snapshot.content.registry.guilds.get('guild:rangers');
  const record = snapshot.ownGuilds.find(row => row.guildId === guild?.id);
  if (!record || !guild) return [];
  const ranks = guild.ranks.filter(rank => !rank.closed).map(rank => rank.name);
  const serving = record.state === 'member', tracker = record.rank >= 2;
  const desk = guild.desk ? fillNames(`{first:${guild.desk}}`, snapshot.content.registry.definitions) : 'the desk';
  const board = guild.board ? fillNames(`{first:${guild.board.npc}}`, snapshot.content.registry.definitions) : 'the board';
  const hint = record.standing + ' standing. ' + (serving
    ? tracker ? 'There is no higher rank for now.' : `For Tracker, reach Journeyman 8 and 100 standing. Ask ${board} for the trial.`
    : tracker ? `Four watches to return. Speak to ${desk}.` : `Speak to ${desk} to return.`);
  const friendBenefit = serving
    ? '+1 Dexterity. Nine steps of sight and a bunk.' + (tracker ? ' +1 Constitution. Long tallies and Snare Trap.' : '')
    : tracker ? 'You keep Snare Trap.' : 'Visitors are welcome.';
  return [{ name: guild.displayName, icon: 'item:bow', word: serving ? ranks[record.rank - 1] ?? '' : 'Left', hint, friendBenefit, ranks }];
}

function ashguardStanding(snapshot: OverworldView) {
  const guild = snapshot.content.registry.guilds.get('guild:fighters');
  const record = snapshot.ownGuilds.find(row => row.guildId === guild?.id);
  if (!record || !guild) return [];
  const ranks = guild.ranks.filter(rank => !rank.closed).map(rank => rank.name);
  const serving = record.state === 'member';
  const word = serving ? ranks[record.rank - 1] ?? '' : 'Left';
  const next = guild.ranks[record.rank];
  const hint = record.standing + ' standing. ' + (serving
    ? next && !next.closed ? 'For ' + next.name + ', reach Combat ' + next.requiredLevel + ' and ' + next.requiredStanding + ' standing. Take the shield trial in the yard.'
      : 'There is no higher post for now.'
    : record.rank === 1 ? 'Speak to the commander to return.' : 'Face three guards to return as a Recruit. Duties count three times until Guard.');
  const friendBenefit = serving
    ? '+' + record.rank + ' Strength. Taunt draws one foe for four seconds. Sleep in the hall.'
      + (record.rank >= 2 ? ' Enter the store and armoury.' : '')
    : 'You keep Taunt. You can still take contracts.';
  return [{ name: guild.displayName, icon: 'item:hearth_common_shield', word, hint, friendBenefit, ranks }];
}

const ownGuilds = (snapshot: OverworldView) => snapshot.ownGuilds.map(({ guildId, state, rank, standing, paidUntilMicros }) => ({ guildId, state: state as GuildMembershipState, rank, standing, paidUntilMicros }));

function snapshotPlayerModifiers(snapshot: OverworldView, loadout = snapshotLoadout(snapshot)) {
  const rogue = rogueUpgradeModifiers(snapshot.content.registry, snapshot.rogueRunUpgrades);
  const guilds = guildAttributeModifiers(
    snapshot.content.registry.guilds,
    snapshot.ownGuilds.map(({ guildId, state, rank }) => ({ guildId, state: state as GuildMembershipState, rank })),
  );
  return [...loadout.modifiers, ...snapshotEffectModifiers(snapshot), ...rogue, ...guilds];
}

function rogueMoveSpeedBonus(snapshot: OverworldView): number {
  return [...snapshot.rogueRunUpgrades].reduce((total, upgrade) => (
    rogueUpgradeDefinition(snapshot.content.registry,upgrade.upgradeId)?.modifierKind === 'move_speed'
      ? total + upgrade.magnitudePermille : total
  ), 0);
}

function resolvedPlayerVitals(snapshot: OverworldView, loadout?: ReturnType<typeof snapshotLoadout>) {
  const row = snapshot.stats;
  const characterBalance = runtimeCharacterCombatBalance(snapshot.content.registry);
  if (row === null || characterBalance === null) return null;
  const modifiers = snapshotPlayerModifiers(snapshot, loadout);
  const resolved = resolveStatsWithProfile(characterBalance, {
    str: row.str, dex: row.dex, con: row.con, int: row.int, wis: row.wis, cha: row.cha,
  }, modifiers);
  const sprintDefinition = runtimeSprintAbilityDefinition(snapshot.content.registry);
  const sprint = sprintDefinition === null ? null
    : resolveSprintAbility(
      sprintDefinition, resolved.attributes, modifiers, characterBalance,
    );
  return {
    health: row.healthCenti, maxHealth: resolved.maxHealthCenti,
    mana: row.manaCenti, maxMana: resolved.maxManaCenti,
    vigour: row.vigourCenti, maxVigour: resolved.maxVigourCenti,
    attributes: resolved.attributes,
    sprint,
  };
}

/** A swing that only met veins this pickaxe can't work glances off them: sparks and a dull clink, no text. */
function glanceSwing(snapshot: OverworldView, itemKind: string): void {
  if (predicted === null) return;
  const facing = liveEquippedItemFacing(snapshot, itemKind, predicted.facing, cursorFacing());
  const glancing = glancingSwingNodes(snapshot.content.registry, itemKind, predicted.position, facing,
    worldResourcesIncludingPersonalQuest(snapshot).filter((resource) => !liveMapSuppressesGeneratedResource(snapshot, resource.id)),
    worldCollision);
  if (glancing.length === 0) return;
  for (const resource of glancing) resourceGlanceRemaining.set(resource.id, MINING_GLANCE_TICKS);
  audio.emit({ action: 'strike', material: 'metal' });
}

function performToolAction(
  call: () => Promise<void>,
  success: string | null,
  itemKind: string,
  whiff = false,
  presentationElapsedMs = 0,
): boolean {
  const rejection = itemActionRejection(
    selectedItemRow(latestSnapshot),
    ammunitionInReach(latestSnapshot.content.registry, latestSnapshot.playerCells.carried(), latestSnapshot.filledCells, latestSnapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(latestSnapshot).deepPockets),
    (kind) => runtimeRangedWeaponDefinition(
      latestSnapshot.content.registry, kind,
    )?.ammunitionItemKind ?? null,
    (kind) => runtimeDurabilityDefinition(latestSnapshot.content.registry, kind) !== null,
  );
  if (rejection !== null) {
    setFailureToast(new Error(rejection));
    return false;
  }
  const stats = latestSnapshot.stats;
  const runtimeVigour = runtimeVigourDefinition(latestSnapshot.content.registry, itemKind);
  const baseCost = runtimeToolDefinition(latestSnapshot.content.registry, itemKind) === null
    ? undefined : runtimeVigour?.costCenti;
  if (baseCost === undefined) {
    setToast('This tool is not ready for world use', 'failure', 90);
    return false;
  }
  const characterBalance = runtimeCharacterCombatBalance(latestSnapshot.content.registry);
  if (characterBalance === null) {
    setToast('Character balance is not ready', 'failure', 90);
    return false;
  }
  const fullCost = resolveModifierTarget(
    'toolVigourCost', baseCost, snapshotPlayerModifiers(latestSnapshot), characterBalance,
  );
  const cost = whiff ? Math.ceil(fullCost / 2) : fullCost;
  const available = optimisticVigourCenti ?? stats?.vigourCenti ?? 0;
  if (stats !== null && available < cost) {
    vigourDenyTicks = 24;
    setToast('Insufficient vigour', 'failure', 90);
    return false;
  }
  if (stats !== null) optimisticVigourCenti = Math.max(0, available - cost);
  const actionKind = runtimeItemAvatarAction(latestSnapshot.content.registry, itemKind) ?? undefined;
  const presentationToken = actionKind === undefined ? null : startPredictedAction(actionKind, presentationElapsedMs);
  audio.emit({ action: 'swing', kind: itemKind });
  showResult(call().catch((error: unknown) => {
    if (presentationToken !== null) localActionPresentation.reject(presentationToken);
    throw error;
  }).finally(() => { optimisticVigourCenti = null; }), success);
  return true;
}

interface FarmToolTarget {
  readonly tileX: number;
  readonly tileY: number;
}

function facePredictedTowardTile(target: FarmToolTarget): void {
  if (predicted === null) return;
  const facing = directionFromAim(
    target.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - predicted.position.x,
    target.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - predicted.position.y,
  );
  if (facing !== null) predicted = { ...predicted, facing };
}

function performFarmToolAction(
  target: FarmToolTarget,
  itemKind: string,
  mode: SelectedFarmToolMode,
  actionId: 'use' | 'restore',
): boolean {
  if (tileToolInputOutOfReach(
    runtimeToolDefinition(latestSnapshot.content.registry, itemKind), predicted?.position ?? null, target,
    network.ownPosition(),
  )) return false;
  const ground = mode === 'dig' ? targetDigGround(target) : null;
  if (mode === 'dig' && ground === null) {
    setToast('Dig sand on a beach or in the desert, clay at a river\'s edge', 'info', 150);
    return false;
  }
  const restoring = actionId === 'restore';
  const uprooting = !restoring && mode === 'cultivate' && latestSnapshot.crops.get(farmSoilKey(
    target.tileX,
    target.tileY,
    activeSpaceDefinition.spaceId,
  )) !== undefined;
  const performed = performToolAction(
    () => network.useSelected('place', {
      tileX: target.tileX,
      tileY: target.tileY,
      actionId,
    }).then(() => {
      if (mode !== 'water') return;
      rain.spawnWorldSplash(
        target.tileX * 16 + 8,
        target.tileY * 16 + 12,
      );
    }),
    ground !== null ? `${sentenceCase(ground)} dug`
      : restoring ? 'Grass restored'
      : uprooting ? 'Crop dug up'
        : mode === 'cultivate' ? 'Soil tilled' : 'Soil watered',
    itemKind,
  );
  if (performed) facePredictedTowardTile(target);
  return performed;
}

function resolvedBowChargeCostCenti(chargeMs: number): number {
  const selectedKind = selectedItem(latestSnapshot);
  const maximumCost = runtimeVigourDefinition(
    latestSnapshot.content.registry,
    selectedKind,
  )?.costCenti;
  const characterBalance = runtimeCharacterCombatBalance(latestSnapshot.content.registry);
  if (characterBalance === null) return Number.MAX_SAFE_INTEGER;
  return resolveModifierTarget(
    'toolVigourCost',
    bowChargeVigourCostCenti(chargeMs, maximumCost),
    snapshotPlayerModifiers(latestSnapshot),
    characterBalance,
  );
}

function affordableBowChargeMs(availableVigourCenti: number): number {
  return affordableBowCharge(BOW_MAX_CHARGE_MS, (chargeMs) => resolvedBowChargeCostCenti(chargeMs) <= availableVigourCenti);
}

function currentBowChargeMs(nowMs = performance.now()): number {
  if (bowChargeStartedAtMs === null) return 0;
  const available = bowChargeStartingVigourCenti
    ?? latestSnapshot.stats?.vigourCenti
    ?? 0;
  return Math.min(
    BOW_MAX_CHARGE_MS,
    affordableBowChargeMs(available),
    bowDrawProgressMs(nowMs - bowChargeStartedAtMs, bowDrawTime),
  );
}

function displayedVigourCenti(authoritativeVigourCenti: number): number {
  if (bowChargeStartedAtMs === null || bowChargeStartingVigourCenti === null) {
    return optimisticVigourCenti ?? authoritativeVigourCenti;
  }
  return Math.max(
    0,
    bowChargeStartingVigourCenti - resolvedBowChargeCostCenti(currentBowChargeMs()),
  );
}

function isVitalsTool(value: string): boolean {
  return runtimeToolDefinition(latestSnapshot.content.registry, value) !== null
    && runtimeVigourDefinition(latestSnapshot.content.registry, value) !== null;
}

function bowTargetOriginWorld(): { readonly x: number; readonly y: number } | null {
  if (predicted === null) return null;
  const origin = bowProjectileTargetOrigin(predicted.position);
  return {
    x: origin.x / FIXED_UNITS_PER_PIXEL,
    y: origin.y / FIXED_UNITS_PER_PIXEL,
  };
}

function cursorAimVector(): { readonly x: number; readonly y: number } | null {
  const origin = bowTargetOriginWorld();
  if (origin === null || worldPointer === null) return null;
  return bowAimFromCursor(ownGround(renderTerrainFor(latestSnapshot)), origin, worldPointer,
    latestCameraX, latestCameraY, latestRenderedZoom);
}

function cursorFacing(): Direction | null {
  const aim = cursorAimVector();
  return aim === null ? null : directionFromAim(aim.x, aim.y);
}

function liveEquippedItemFacing(
  snapshot: OverworldView,
  itemKind: string,
  characterFacing: Direction,
  aimedFacing: Direction | null,
): Direction {
  return runtimeRangedWeaponDefinition(snapshot.content.registry, itemKind) === null
    ? characterFacing
    : aimedFacing ?? characterFacing;
}

function drawBowAimGuide(
  context: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  zoom: number,
  terrainProjectionAt: (worldX: number, worldY: number) => number,
): boolean {
  if (predicted === null) return false;
  const aim = cursorAimVector();
  if (aim === null) return false;
  const chargeMs = currentBowChargeMs();
  const encodedAim = encodedBowTargetAim(aim.x, aim.y, shotRangePixels());
  if (encodedAim === null) return false;
  const normalizedAim = normalizedBowAim(encodedAim.x, encodedAim.y);
  const shot = bowShotForTarget(encodedAim.x, encodedAim.y, shotRangePixels());
  if (normalizedAim === null || shot === null) return false;
  const mounted = localMount(latestSnapshot) !== null;
  const origin = bowProjectileOrigin(predicted.position, normalizedAim, mounted);
  const range = bowProjectileRangePixels(
    { x: shot.velocityX, y: shot.velocityY },
    shot.lifetimeTicks,
  );
  const targetDistance = Math.max(
    BOW_MIN_TARGET_RANGE_PIXELS,
    shot.rangeFraction * shotRangePixels(),
  );
  const chargedTracerFraction = bowChargeTracerFraction(
    chargeMs,
    targetDistance,
    shotRangePixels(),
  );
  const dots = Math.max(2, Math.floor(range / 12));
  const pixel = Math.max(1, Math.round(zoom));
  let landingX = 0;
  let landingY = 0;
  // The line ends at the wall or trunk that stops the arrow.
  const stop = firstProjectileBlock(origin, { x: origin.x + shot.velocityX * shot.lifetimeTicks, y: origin.y + shot.velocityY * shot.lifetimeTicks }, projectileCollision)?.fraction ?? 1;
  context.save();
  for (let dot = 1; dot <= dots; dot += 1) {
    const progress = Math.min(stop, dot / dots);
    const physical = {
      x: origin.x + shot.velocityX * shot.lifetimeTicks * progress,
      y: origin.y + shot.velocityY * shot.lifetimeTicks * progress,
    };
    const arc = bowProjectileArcPresentation(
      physical,
      { x: shot.velocityX, y: shot.velocityY },
      mounted,
      progress,
      shot.lifetimeTicks,
    );
    const physicalX = physical.x / FIXED_UNITS_PER_PIXEL;
    const physicalY = physical.y / FIXED_UNITS_PER_PIXEL;
    const screenX = Math.round((arc.point.x / FIXED_UNITS_PER_PIXEL - cameraX) * zoom);
    const screenY = Math.round((
      arc.point.y / FIXED_UNITS_PER_PIXEL
      - terrainProjectionAt(physicalX, physicalY)
      - cameraY
    ) * zoom);
    context.fillStyle = progress <= chargedTracerFraction ? '#e34b43' : '#f1dfb4cc';
    context.fillRect(screenX, screenY, pixel, pixel);
    landingX = screenX;
    landingY = screenY;
    if (progress === stop) break;
  }
  context.fillStyle = '#f1dfb4cc';
  context.fillRect(landingX - 2 * pixel, landingY, 5 * pixel, pixel);
  context.fillRect(landingX, landingY - 2 * pixel, pixel, 5 * pixel);
  context.restore();
  return true;
}

function targetResource(snapshot: OverworldView): WorldResource | null {
  if (predicted === null) return null;
  const itemKind = selectedItem(snapshot);
  const definition = liveItemContentDefinition(snapshot, itemKind);
  const worldTool = selectedContextualWorldToolAction(definition);
  if (worldTool === null) return null;
  const tool = runtimeToolDefinition(snapshot.content.registry, itemKind);
  const gatheringContentReady = hearthGatheringContentReady(snapshot.content.registry);
  const eligible = worldResourcesIncludingPersonalQuest(snapshot).filter((resource) => !liveMapSuppressesGeneratedResource(snapshot, resource.id)
    && hearthResourceTargetAllowed(resource, predicted!.position, activeSpaceDefinition.spaceId,
      worldCollision, resourceCollisionObstacles, definition?.tool?.mineableResources,
      resourceTargetPolicy, gatheringContentReady, snapshot.content.registry)
    && runtimeResourceToolAllowed(snapshot.content.registry, resource, tool));
  return facedResource(
    predicted.position.x,
    predicted.position.y,
    liveEquippedItemFacing(snapshot, itemKind, predicted.facing, cursorFacing()),
    eligible,
    (definition?.tool?.reachTiles ?? 1) * TILE_SIZE_FIXED,
    TILE_SIZE_FIXED,
    snapshot.content.registry,
  );
}

function targetCellarWall(snapshot: OverworldView): { readonly tileX: number; readonly tileY: number } | null {
  const definition = liveItemContentDefinition(snapshot, selectedItem(snapshot));
  if (predicted === null || activeSpaceDefinition.generator !== 'cellar'
    || selectedCellarToolAction(definition) === null) {
    return null;
  }
  const target = targetInteractionTile();
  if (target === null) return null;
  const terrain = renderTerrainFor(snapshot);
  // A faced tile is a logical neighbour: strike it directly when it is an
  // exposed wall. A pointer lands on the drawn wall, which is displaced two
  // rows north of the rock that owns it, so pointer picks are mapped back.
  const wall = cellarExposedWallAt(terrain, target.tileX, target.tileY)
    ? target
    : cellarWallSourceAtProjectedTile(terrain, target.tileX, target.tileY);
  if (wall === null) return null;
  const targetX = wall.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
  const targetY = wall.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
  const reach = 2 * TILE_SIZE_FIXED;
  const dx = targetX - predicted.position.x;
  const dy = targetY - predicted.position.y;
  if (dx * dx + dy * dy > reach * reach) return null;
  return wall;
}

function targetGatherableResource(snapshot: OverworldView): WorldResource | null {
  if (predicted === null) return null;
  return facedGatherableResource(
    predicted.position.x,
    predicted.position.y,
    predicted.facing,
    [...snapshot.resources].filter((resource) => resource.spaceId === activeSpaceDefinition.spaceId
      && !liveMapSuppressesGeneratedResource(snapshot, resource.id)
      && runtimeResourcePickupPresentation(snapshot.content.registry, resource) !== null),
  );
}

function targetInteractionTile(): { readonly tileX: number; readonly tileY: number } | null {
  if (predicted === null) return null;
  if (worldPointer !== null) return hoveredInteractionTile;
  const tile = facedInteractionTile(predicted.position.x, predicted.position.y, predicted.facing);
  return forestAllows(nearSight?.forest, tile.tileX, tile.tileY) ? tile : null;
}

// When facing a clearing, leave the camper just outside the five-tile square.
// A pointer chooses the centre directly. Both the preview and F use this same target.
function campTarget() {
  // Further off the square stays in view, red, and says to come closer.
  if (worldPointer !== null) return pointedTile(2 * SITE_REACH_FIXED);
  const aim = targetInteractionTile();
  if (!aim || predicted === null) return aim;
  const x = Math.floor(predicted.position.x / TILE_SIZE_FIXED), y = Math.floor(predicted.position.y / TILE_SIZE_FIXED);
  return { tileX: x + 3 * (aim.tileX - x), tileY: y + 3 * (aim.tileY - y) };
}

function targetFarmTile(): { readonly tileX: number; readonly tileY: number } | null {
  if (!hasPublishedGround(activeSpaceDefinition)) {
    // The garden, and the cellar for what grows without light.
    const home = activeSpaceDefinition.generator === 'cellar'
      ? [...latestSnapshot.homesteads].find(({ residenceSpaceId }) => residenceSpaceId !== undefined && residenceSpaceId + 1 === activeSpaceDefinition.spaceId)
      : latestSnapshot.homesteads.get(activeSpaceDefinition.spaceId);
    if (home === undefined || (home.spaceId !== activeSpaceDefinition.spaceId && activeSpaceDefinition.generator !== 'cellar')
      || latestSnapshot.identityHex === null
      || home.owner.toHexString() !== accountHexOf(latestSnapshot.identityHex)) return null;
  }
  return targetInteractionTile();
}

/** Digging works on published ground only, the island's or a land's, like the server's rule. */
function targetDigGround(tile: FarmToolTarget): DigGround | null {
  if (!hasPublishedGround(activeSpaceDefinition)) return null;
  const window = worldSource.window(latestSnapshot.content.registry);
  return window === undefined ? null
    : digGroundAt((tileX, tileY) => terrainBiomeAt(window.terrain, tileX, tileY), tile.tileX, tile.tileY);
}

function fishingTargetBlocked(tile: FarmToolTarget): boolean {
  return tileTargetIsBlocked(boatCollision, tile);
}

function targetFishingTile(): FarmToolTarget | null {
  const tile = targetInteractionTile();
  return tile === null || fishingTargetBlocked(tile) ? null : tile;
}

function ignoreDistantTileToolInput(snapshot: OverworldView): boolean {
  return tileToolInputOutOfReach(
    runtimeToolDefinition(snapshot.content.registry, selectedItem(snapshot)),
    predicted?.position ?? { x: 0, y: 0 },
    targetInteractionTile(),
    network.ownPosition(),
  );
}

function fishingPoolAtTile(snapshot: OverworldView, tile: FarmToolTarget): WorldResource | null {
  return worldResourcesIncludingPersonalQuest(snapshot).find((resource) => (
    !resource.depleted
    && !liveMapSuppressesGeneratedResource(snapshot, resource.id)
    && runtimeResourceDefinition(snapshot.content.registry, resource)?.interaction.mode === 'fish'
    && resource.spaceId === activeSpaceDefinition.spaceId
    && resource.tileX === tile.tileX
    && resource.tileY === tile.tileY
  )) ?? null;
}

function performFishingCast(target: FarmToolTarget, itemKind: string, actionId: 'cast'): boolean {
  const pool = fishingPoolAtTile(latestSnapshot, target);
  const request = fishingCastLifecycleRequest(pool?.id ?? 0n, target, actionId);
  const performed = performToolAction(
    () => network.useSelected(request.verb, request.options),
    pool === null ? 'Line cast — no fish shadow' : 'Line cast',
    itemKind,
    pool === null,
  );
  if (performed) facePredictedTowardTile(target);
  return performed;
}

function targetCrop(snapshot: OverworldView): WorldCrop | null {
  const tile = targetFarmTile();
  if (tile === null) return null;
  return snapshot.crops.get(farmSoilKey(
    tile.tileX,
    tile.tileY,
    activeSpaceDefinition.spaceId,
  )) ?? null;
}

/** The tile under the pointer, up to `reachFixed` from the player. */
function pointedTile(reachFixed?: number): { readonly tileX: number; readonly tileY: number } | null {
  if (predicted === null || worldPointer === null) return null;
  const terrain = ownGround(renderTerrainFor(latestSnapshot));
  const playerWorldX = predicted.position.x / FIXED_UNITS_PER_PIXEL;
  const playerWorldY = predicted.position.y / FIXED_UNITS_PER_PIXEL;
  const terrainProjectionPixels = terrainProjectedDepthAtFoot(
    terrain,
    playerWorldX,
    terrainContactWorldYForPlayer(playerWorldY),
  );
  const tile = interactionTileAtProjectedWorldPoint(
    predicted.position.x,
    predicted.position.y,
    latestCameraX + worldPointer.x / latestRenderedZoom,
    latestCameraY + worldPointer.y / latestRenderedZoom,
    terrainProjectionPixels,
    activeSpaceDefinition.sizeTiles,
    reachFixed,
  );
  return tile && forestAllows(nearSight?.forest, tile.tileX, tile.tileY) ? tile : null;
}

function refreshHoveredInteractionTile(): void { hoveredInteractionTile = pointedTile(); }

/** Where the item in hand would be set down: a farm covers more ground than anything else, and may lie further off. */
function placementTarget(tags: readonly string[] | undefined): { readonly tileX: number; readonly tileY: number } | null {
  return worldPointer !== null && tags?.includes('item.homestead_deed') ? pointedTile(SITE_REACH_FIXED) : targetInteractionTile();
}

function placementTileBlocked(
  snapshot: OverworldView,
  tile: { readonly tileX: number; readonly tileY: number },
  excludeLocalPlayer = false,
  footprintReference?: { readonly kind: string; readonly definitionId?: string },
): boolean {
  if (activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID
    && survivalLandmarkRoleReservedAt(
      activeTopsideLandmarks(snapshot), 'wildlife_feed', tile.tileX, tile.tileY,
    )) return true;
  const players = [...snapshot.players].filter((player) => {
    const id = player.identity.toHexString();
    const local = id === snapshot.identityHex;
    return (!excludeLocalPlayer || !local)
      && worldPlayerParticipatesInCollision(local, snapshot.profiles.get(id)?.online);
  }).map((player) => {
    const local = player.identity.toHexString() === snapshot.identityHex;
    return local && predicted !== null ? predicted.position : { x: player.x, y: player.y };
  });
  const cells = footprintReference === undefined ? [tile]
    : runtimeObjectFootprintTiles(snapshot.content.registry, { ...footprintReference, ...tile }, 'placement');
  if (cells.some(cell => !forestAllows(nearSight?.forest, cell.tileX, cell.tileY))) return true;
  const farm = farmSpaceNow();
  return cells.length === 0 || cells.some(cell => worldPlacementTileIsBlocked(worldCollision, cell, players))
    || (farm !== null && farmUseRefusal(farm, cells, 'build') !== null);
}

/** Land and water as somebody in a boat meets them (`landing.ts` in sim). */
function shoreNow(snapshot: OverworldView): Shore {
  const terrain = renderTerrainFor(snapshot), records = hasPublishedGround(activeSpaceDefinition) ? topsideMapRecords(snapshot) : null;
  return { ground: worldCollision, water: boatCollision, docks: records === null ? undefined : dockTiles(records), biomeAt: (x, y) => terrainBiomeAt(terrain, x, y) };
}
/** Where the boat in hand would come to lie when it is put in the water at a tile. Asked for every picture, so the answer is kept for a moment. */
let berthKnown: { readonly key: string; readonly water: CollisionMap; readonly until: number; readonly berth: Vec2Fixed | null } | null = null;
function boatBerth(snapshot: OverworldView, tile: { readonly tileX: number; readonly tileY: number }): Vec2Fixed | null {
  if (predicted === null) return null;
  const kind = selectedItem(snapshot), { position } = predicted, now = performance.now(), key = [kind, tile.tileX, tile.tileY, Math.floor(position.x / 64), Math.floor(position.y / 64)].join();
  if (berthKnown === null || berthKnown.key !== key || berthKnown.water !== boatCollision || berthKnown.until < now) {
    const lying = [...snapshot.npcs].filter((npc) => runtimeNpcMount(snapshot.content.registry, npc)?.adapter === 'boat').map(({ x, y }) => `${Math.floor(x / TILE_SIZE_FIXED)},${Math.floor(y / TILE_SIZE_FIXED)}`);
    berthKnown = { key, water: boatCollision, until: now + 400, berth: launchBerth(position, tile, boatCollision, kind, (tileX, tileY) => lying.includes(`${tileX},${tileY}`)) };
  }
  return berthKnown.berth;
}
function boatMayLaunch(snapshot: OverworldView, tile: { readonly tileX: number; readonly tileY: number }): boolean {
  const berth = boatBerth(snapshot, tile);
  return predicted === null || berth === null || boatLandings.mayLaunch(predicted.position, { ...berth, kind: selectedItem(snapshot) }, shoreNow(snapshot));
}
/** What E does for the player in this boat. */
function boatStepNow(snapshot: OverworldView, boat: WorldNpc): BoatStep & { readonly ship: WorldNpc | null } {
  const position = predicted?.position ?? boat, helm = shipHelm.boat === boat.id ? shipHelm.state : null, ship = shipToClimb(snapshot.content.registry, snapshot.npcs, boat, position);
  const facing = helm === null ? boat.facing as Direction : headingFacing(helm.heading);
  return { ...boatStep(boatLandings.way({ x: position.x, y: position.y, kind: boat.kind }, facing, helm, shoreNow(snapshot), keptOpen(runtimeHearthFerryNetwork(snapshot.content.registry), activeSpaceDefinition.spaceId)), ship, sailingShip(boat.kind)), ship };
}

function boatPlacementTileBlocked(
  snapshot: OverworldView,
  tile: { readonly tileX: number; readonly tileY: number },
): boolean {
  return !predicted || !tileTargetInReach(predicted.position.x, predicted.position.y, tile) || boatBerth(snapshot, tile) === null || !boatMayLaunch(snapshot, tile);
}

function homesteadPlacementBlocked(
  snapshot: OverworldView,
  anchor: { readonly tileX: number; readonly tileY: number },
): boolean {
  return homesteadPreviewBlocked(snapshot, anchor, tile => placementTileBlocked(snapshot, tile, true));
}

function targetWorldItem(snapshot: OverworldView): WorldItem | null {
  if (predicted === null) return null;
  return nearbyWorldItem(predicted.position.x, predicted.position.y, worldCollision.decks === undefined ? snapshot.worldItems : [...snapshot.worldItems].filter(onMyLevel));
}

function targetEmbeddedArrow(snapshot: OverworldView): WorldProjectile | null {
  if (predicted === null) return null;
  return nearbyWorldItem(
    predicted.position.x,
    predicted.position.y,
    [...snapshot.projectiles].filter((projectile) => (
      projectile.state === 'hit' && projectile.hitKind === 'combat_target' && onMyLevel(projectile)
    )),
  );
}

function targetGroundItemUse(snapshot: OverworldView): WorldItem | null {
  if (predicted === null) return null;
  return nearbyWorldItem(
    predicted.position.x,
    predicted.position.y,
    [...snapshot.worldItems].filter((item) => {
      const definition = liveItemContentDefinition(snapshot, item.itemKind);
      return definition?.light !== undefined
        && definition.equip?.slot === 'off_hand'
        && selectedItemLifecycleAction(definition, 'worldItemUse') !== null;
    }),
  );
}

function carriedChest(snapshot: OverworldView): WorldChest | null {
  if (snapshot.identityHex === null) return null;
  return snapshot.chests.find((chest) => chest.carriedBy?.toHexString() === snapshot.identityHex) ?? null;
}

function combatTargetTile(target: WorldCombatTarget): { readonly tileX: number; readonly tileY: number } {
  return {
    tileX: Math.floor(target.x / TILE_SIZE_FIXED),
    tileY: Math.floor((target.y - 1) / TILE_SIZE_FIXED),
  };
}

function combatTargetObjectReference(target: WorldCombatTarget): {
  readonly kind: string;
  readonly definitionId?: string;
} {
  const definitionId = 'definitionId' in target && typeof target.definitionId === 'string'
    ? target.definitionId.trim() : '';
  return definitionId === '' ? { kind: target.kind } : { kind: target.kind, definitionId };
}

function combatTargetDefinition(snapshot: OverworldView, target: WorldCombatTarget) {
  return runtimeObjectDefinition(snapshot.content.registry, combatTargetObjectReference(target));
}

function combatTargetHealth(snapshot: OverworldView, target: WorldCombatTarget) {
  const damageable = runtimeObjectDamageable(
    snapshot.content.registry,
    combatTargetObjectReference(target),
  );
  return damageable?.model === 'health' ? damageable : null;
}

function combatTargetCarry(snapshot: OverworldView, target: WorldCombatTarget) {
  return runtimeObjectCarry(snapshot.content.registry, combatTargetObjectReference(target));
}

function carriedCombatTarget(snapshot: OverworldView): WorldCombatTarget | null {
  if (snapshot.identityHex === null) return null;
  return snapshot.combatTargets.find(
    (target) => target.carriedBy?.toHexString() === snapshot.identityHex,
  ) ?? null;
}

function carriedCarriableCombatTarget(snapshot: OverworldView): WorldCombatTarget | null {
  const target = carriedCombatTarget(snapshot);
  return target !== null && combatTargetCarry(snapshot, target) !== null ? target : null;
}

function carriedPlaceable(snapshot: OverworldView): WorldPlaceable | null {
  if (snapshot.identityHex === null) return null;
  return snapshot.placeables.find(
    (placeable) => placeable.carriedBy?.toHexString() === snapshot.identityHex,
  ) ?? null;
}

/** The chest or barrel in the arms, by name, when it goes into a ship or a freight car. */
/** The load of the cart that was opened, until its window is shut or one walks away. */
function openedCartHold(snapshot: OverworldView) {
  if (openedCart === null) return undefined;
  const row = overworldUi.openWindow !== 'inventory' || predicted === null ? undefined : cartsNow().find(({ id }) => id === openedCart);
  if (row === undefined || Math.hypot(row.x - predicted!.position.x, row.y - predicted!.position.y) > 5 * TILE_SIZE_FIXED) { openedCart = null; return undefined; }
  return cargoShown(snapshot.shipHolds?.get(cartHoldNumber(row.id)), snapshot.filledCells);
}
function loadInArms(snapshot: OverworldView): string | null {
  const carried = carriedPlaceable(snapshot) ?? (carriedChest(snapshot) === null ? null : { kind: 'chest' });
  return carried !== null && goesAboard(snapshot.content.registry, carried) ? liveItemLabel(snapshot, carried.kind).toLowerCase() : null;
}

function carriedAnything(snapshot: OverworldView): boolean {
  return carriedChest(snapshot) !== null || carriedCombatTarget(snapshot) !== null || carriedPlaceable(snapshot) !== null;
}
function handsOccupied(snapshot: OverworldView): boolean {
  return carriedAnything(snapshot) || ownStatuses(network.spellStates(), snapshot.identityHex, activeSpaceDefinition.spaceId, snapshot.clock?.authorityTick ?? 0n).some(({ kind }) => kind === 'dragging');
}

function carriedCarriablePlaceable(snapshot: OverworldView): WorldPlaceable | null {
  const placeable = carriedPlaceable(snapshot);
  return placeable !== null
    && runtimeObjectCarry(snapshot.content.registry, placeable) !== null ? placeable : null;
}

function targetFacedCombatTarget(snapshot: OverworldView): WorldCombatTarget | null {
  if (predicted === null) return null;
  const tile = facedInteractionTile(predicted.position.x, predicted.position.y, predicted.facing);
  return snapshot.combatTargets.find((target) => {
    if (target.carriedBy !== undefined || combatTargetCarry(snapshot, target) === null) return false;
    const targetTile = combatTargetTile(target);
    return targetTile.tileX === tile.tileX && targetTile.tileY === tile.tileY;
  }) ?? null;
}

function targetMeleeCombatTarget(
  snapshot: OverworldView,
  itemKind: string,
): WorldCombatTarget | WorldNpc | null {
  if (predicted === null) return null;
  const tool = runtimeToolDefinition(snapshot.content.registry, itemKind);
  if (tool === null) return null;
  let nearest: WorldCombatTarget | WorldNpc | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  for (const target of snapshot.combatTargets) {
    if (target.carriedBy !== undefined || combatTargetHealth(snapshot, target) === null) continue;
    const tile = combatTargetTile(target);
    const targetX = tile.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const targetY = tile.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    if (!forwardSwingTargetInReach(
      predicted.position.x,
      predicted.position.y,
      predicted.facing,
      targetX,
      targetY,
      tool,
    )) continue;
    const dx = targetX - predicted.position.x;
    const dy = targetY - predicted.position.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < nearestDistanceSquared
      || (distanceSquared === nearestDistanceSquared && target.id < (nearest?.id ?? target.id + 1n))) {
      nearest = target;
      nearestDistanceSquared = distanceSquared;
    }
  }
  for (const npc of snapshot.npcs) {
    const profile = wildlifeProfile(snapshot, npc.id);
    const rogueEnemy = snapshot.rogueEnemyProfiles.get(npc.id) ?? snapshot.outdoorEnemyProfiles?.get(npc.id);
    if (npc.health <= 0 || (rogueEnemy === undefined && npc.kind !== SERPENT
      && (profile === null || profile.farm === true || !runtimeCreatureIsHuntable(
        snapshot.content.registry, profile.species,
      )))) continue;
    if (!forwardSwingTargetInReach(
      predicted.position.x, predicted.position.y, predicted.facing, npc.x, npc.y, tool,
    )) continue;
    const dx = npc.x - predicted.position.x;
    const dy = npc.y - predicted.position.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < nearestDistanceSquared
      || (distanceSquared === nearestDistanceSquared && npc.id < (nearest?.id ?? npc.id + 1n))) {
      nearest = npc;
      nearestDistanceSquared = distanceSquared;
    }
  }
  return nearest;
}

function targetChest(snapshot: OverworldView): WorldChest | null {
  if (predicted === null) return null;
  return nearestTileTarget(
    predicted.position.x,
    predicted.position.y,
    [...snapshot.chests].filter((chest) => chest.carriedBy === undefined),
    CHEST_INTERACTION_REACH_FIXED,
  );
}

function targetFacedChest(snapshot: OverworldView): WorldChest | null {
  if (predicted === null) return null;
  let tileX = Math.floor(predicted.position.x / TILE_SIZE_FIXED);
  let tileY = Math.floor(predicted.position.y / TILE_SIZE_FIXED);
  if (predicted.facing.includes('Left') || predicted.facing === 'left') tileX -= 1;
  if (predicted.facing.includes('Right') || predicted.facing === 'right') tileX += 1;
  if (predicted.facing.includes('up') || predicted.facing === 'up') tileY -= 1;
  if (predicted.facing.includes('down') || predicted.facing === 'down') tileY += 1;
  return snapshot.chests.find((chest) => !isLoan(chest.id) && chest.carriedBy === undefined && chest.tileX === tileX && chest.tileY === tileY) ?? null;
}

function targetPlaceable(snapshot: OverworldView): WorldPlaceable | null {
  if (predicted === null) return null;
  return placeableWorkedAt(
    snapshot.content.registry,
    [...snapshot.placeables].filter((row) => row.carriedBy === undefined && row.spaceId === activeSpaceDefinition.spaceId),
    { x: predicted.position.x, y: predicted.position.y, facing: predicted.facing },
  );
}

/** The placed thing that the held item would change, such as furniture that gem dust tints: what lies on a table before the table. */
function targetToChange(snapshot: OverworldView, definition: ReturnType<typeof liveItemContentDefinition>): WorldPlaceable | null {
  if (predicted === null || selectedItemLifecycleAction(definition, 'secondary') === null) return null;
  const actor = { x: predicted.position.x, y: predicted.position.y, facing: predicted.facing }, { registry } = snapshot.content;
  const reached = [...snapshot.placeables].filter(row => row.carriedBy === undefined && row.spaceId === activeSpaceDefinition.spaceId
    && placeableReach(registry, row, actor) !== null
    && selectedChangeAction(definition, placeableObjectDefinition(registry, row), objectPresentations.resolve(snapshot.content, row).state) !== null);
  return reached.find(row => objectPresentations.resolve(snapshot.content, row).collision?.blocksMovement !== true) ?? reached[0] ?? null;
}

/** A damaged tool faced at an anvil is repaired by F rather than swung. The
 * authority re-checks the facing tile, durability and repair material. */
function targetAnvilRepairReady(
  snapshot: OverworldView,
  definition: ReturnType<typeof liveItemContentDefinition>,
): boolean {
  const anvil = targetPlaceable(snapshot);
  if (anvil === null || !objectHasAuthoredTag(snapshot.content.registry, anvil, 'station.anvil')) return false;
  if (selectedItemLifecycleAction(definition, 'useWith') === null) return false;
  if (localMount(snapshot) !== null || carriedChest(snapshot) !== null
    || carriedCombatTarget(snapshot) !== null || carriedPlaceable(snapshot) !== null) return false;
  const row = selectedItemRow(snapshot);
  if (row === undefined || row.quantity <= 0) return false;
  const durability = runtimeDurabilityDefinition(snapshot.content.registry, row.itemKind);
  return durability !== null && row.durability < durability.maximum;
}

/** What mending the selected thing takes now, in words: "2 Iron Bar, 1 Stick". */
function selectedRepairCost(snapshot: OverworldView): string {
  const row = selectedItemRow(snapshot);
  const parts = row === undefined ? null : repairMaterials(snapshot.content.registry, row.itemKind, row.durability);
  return (parts ?? []).map(({ itemKind, count }) => `${count} ${liveItemLabel(snapshot, itemKind)}`).join(', ');
}

/** The hearth that keeps this character's metal hot: the nearest one, until the metal is dark. */
function burningHearth(snapshot: OverworldView, tick: bigint): bigint | null {
  const row = network.hotWork, player = network.ownPosition();
  if (row === null || player === null) return null;
  const { registry } = snapshot.content, recipe = registry.compiled.recipes[row.recipeId];
  const bright = recipe === undefined ? undefined : benchWorkTerms(registry, recipe, trainedSkillRanks(snapshot)).brightTicks;
  if (row.pumps === 0 && metalHeat({ brightTick: row.brightTick ?? null }, tick, bright).heat === 'dark') return null;
  const away = (hearth: { readonly tileX: number; readonly tileY: number }): number => Math.hypot(hearth.tileX - player.x / TILE_SIZE_FIXED, hearth.tileY - player.y / TILE_SIZE_FIXED);
  let nearest: WorldPlaceable | null = null;
  for (const hearth of snapshot.placeables) {
    if (hearth.definitionId !== 'object:forge_hearth' || hearth.carriedBy !== undefined || hearth.spaceId !== player.spaceId || away(hearth) > HOT_WORK_REACH + 2) continue;
    if (nearest === null || away(hearth) < away(nearest)) nearest = hearth;
  }
  return nearest?.id ?? null;
}

/** The stations of a smithy near enough for hot work: the same reach the server uses. */
function hotWorkStations(snapshot: OverworldView): ReadonlySet<string> {
  const near = new Set<string>(), player = network.ownPosition();
  if (player === null) return near;
  const at = { spaceId: player.spaceId, tileX: Math.floor(player.x / TILE_SIZE_FIXED), tileY: Math.floor(player.y / TILE_SIZE_FIXED) };
  for (const row of snapshot.placeables) {
    if (row.carriedBy !== undefined || !craftingStationWithinReach(at, row, HOT_WORK_REACH)) continue;
    const station = runtimePlaceableDefinition(snapshot.content.registry, row)?.station;
    if (station) near.add(station);
  }
  return near;
}

function nearbyCraftingStations(snapshot: OverworldView): readonly CraftingStation[] {
  const player = network.ownPosition();
  if (player === null) return [];
  const playerTile = {
    spaceId: player.spaceId,
    tileX: Math.floor(player.x / TILE_SIZE_FIXED),
    tileY: Math.floor(player.y / TILE_SIZE_FIXED),
  };
  const policy = runtimeWorldPolicyBalance(snapshot.content.registry);
  const stations = new Set<CraftingStation>();
  for (const row of snapshot.placeables) {
    if (row.carriedBy !== undefined) continue;
    const station = runtimePlaceableDefinition(snapshot.content.registry, row)?.station;
    if (station === null || station === undefined) continue;
    const inReach = station === 'campfire'
      ? tileTargetWithinFixedReach(player.x, player.y, row, CAMPFIRE_INTERACTION_REACH_FIXED)
      : policy !== null
        && craftingStationWithinReach(playerTile, row, policy.craftingStationReachTiles);
    if (inReach) stations.add(station);
  }
  return [...stations];
}

/** The ground as the footstep sounds and the dust under the feet know it. */
function groundUnderFoot(snapshot: OverworldView, terrain: TerrainArray, tileX: number, tileY: number, up = false): { readonly biome: string; readonly ground: string } {
  const biome = activeSpaceDefinition.rogueRoom?.theme ?? terrainBiomeAt(terrain, tileX, tileY);
  if (activeSpaceDefinition.audioBed === 'cave' || activeSpaceDefinition.rogueRoom !== undefined) return { biome, ground: 'stone' };
  const tile = terrainIndexAt(terrain, tileX, tileY);
  return { biome, ground: activeSpaceDefinition.environment === 'indoor' ? floorOf(snapshot.content.registry, activeSpaceDefinition.spaceId, tileX, tileY)
    : deckSurface(topsideMapRecords(snapshot)?.objects, worldCollision, tileX, tileY, up)
      ?? footSurface(biome, terrain.cellParts?.get(tile)) };
}

function* otherPlayers(snapshot: OverworldView): Generator<OtherPlayer> {
  for (const player of snapshot.players) { const id = player.identity.toHexString(); if (id !== snapshot.identityHex) yield { ...player, id }; }
}

/** Everybody whose feet or hooves touch the ground now: not on a deck, not in the air, not on a wall, not in a boat. Whoever hides under a shroud leaves no trail. */
function* walkersInSight(snapshot: OverworldView, anchors: ReadonlyMap<string, PlayerAnchor>): Generator<Walker> {
  const mounts = new Map<string, WorldNpc>();
  for (const npc of snapshot.npcs) if (npc.rider !== undefined) mounts.set(npc.rider.toHexString(), npc);
  const tick = snapshot.clock?.authorityTick ?? 0n;
  for (const [id, anchor] of anchors) {
    const jump = snapshot.playerJumps.get(id), mount = mounts.get(id);
    if (anchor.deck === true || jump !== undefined && tick <= jump.untilTick) continue;
    if (shroudStepOf(snapshot.players.get(id)?.shroud ?? 0) !== 0) continue;
    if (mount !== undefined && runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'boat') continue;
    yield { id, x: anchor.x, y: anchor.y + (anchor.lift ?? 0), mounted: mount !== undefined };
  }
}

const footPuffs = new FootPuffs();
let footPuffSpace: number | null = null;
function enqueueFootPuffs(snapshot: OverworldView, terrain: TerrainArray, scene: FootPuffScene, anchors: Parameters<typeof walkersInSight>[1]): void {
  const still = reducedMotionPreference.matches || readReducedMotion();
  if (still || footPuffSpace !== activeSpaceDefinition.spaceId) footPuffs.clear();
  footPuffSpace = activeSpaceDefinition.spaceId;
  if (still) return;
  const now = performance.now(), { season } = calendarAtTick(Number(calendarTickForSnapshot(snapshot)) * SIM_STEPS_PER_AUTHORITY_TICK);
  footPuffs.step(walkersInSight(snapshot, anchors), now, (x, y) => groundUnderFoot(snapshot, terrain, Math.floor(x / 16), Math.floor(y / 16)).ground, season);
  footPuffs.enqueue(scene, now);
}

function localMount(snapshot: OverworldView): WorldNpc | null {
  if (snapshot.identityHex === null) return null;
  return snapshot.npcs.find((npc) => npc.rider?.toHexString() === snapshot.identityHex) ?? null;
}

/** Whether somebody is in a boat: then no bridge is under them, only over them. */
const rowsABoat = (snapshot: OverworldView, id: string | null): boolean => id !== null && [...snapshot.npcs].some(npc => npc.rider?.toHexString() === id && runtimeNpcMount(snapshot.content.registry, npc)?.adapter === 'boat');
const NO_EGGS: ReadonlyMap<bigint, number> = new Map();
const calendarTickNow = calendarTickForSnapshot;
/** Farm animals live by days of 46 real minutes, however long the day of the world is. */
const animalTickNow = (snapshot: OverworldView): bigint => steadyCalendarAt(cropCalendarOffsetForSnapshot(snapshot), snapshot.clock?.authorityTick ?? 0n);
/** What an animal looks like. One of a farm has a `family` of pictures while it is young or shorn, and `farm` set: nobody hunts it. */
function wildlifeProfile(snapshot: OverworldView, npcId: bigint): { readonly species: string; readonly variant: number; readonly family?: string; readonly farm?: true } | null {
  const farmAnimal = network.farmAnimal(npcId);
  if (farmAnimal !== undefined) {
    const picture = farmAnimalPicture(snapshot.content.registry, farmAnimal, animalTickNow(snapshot));
    return picture === null ? null : { ...picture, farm: true };
  }
  const profile = snapshot.wildlifeProfiles.get(npcId);
  if (profile === undefined || runtimeCreatureDefinition(snapshot.content.registry, profile.species) === null) return null;
  return { species: profile.species, variant: profile.variant };
}

function targetableFromVisualBounds(
  target: SelectedEntityTarget,
  bounds: WorldVisualBounds | null,
  fallbackX: number,
  fallbackY: number,
  fallback: { readonly halfWidth: number; readonly height: number },
): TargetableWorldEntity {
  if (bounds === null) return { target, x: fallbackX, y: fallbackY, ...fallback };
  const padding = 2;
  const left = bounds.left - padding;
  const right = bounds.right + padding;
  const top = bounds.top - padding;
  const bottom = bounds.bottom + padding;
  const y = bottom - 3;
  return {
    target,
    x: (left + right) / 2,
    y,
    halfWidth: Math.max(2, (right - left) / 2),
    height: Math.max(1, y - top),
  };
}

function selectedTargetVitals(snapshot: OverworldView): OverworldUiTargetVitals | undefined {
  const target = selectedEntityTarget;
  if (target === null) return undefined;
  if (target.kind === 'player') {
    if (target.id === snapshot.identityHex || snapshot.players.get(target.id) === undefined
      || snapshot.profiles.get(target.id)?.online !== true) return undefined;
    const displayName = profileName(snapshot.profiles, target.id);
    return {
      targetId: targetKey(target), displayName,
      // The world tells in steps how somebody else is doing, never the numbers.
      kind: 'person', doing: 'Player', health: snapshot.players.get(target.id)!.healthStep, maxHealth: VITAL_STEPS, healthInSteps: true,
      portrait: { kind: 'player', playerId: target.id },
    };
  }
  if (target.kind === 'combat_target') {
    const combatTarget = snapshot.combatTargets.get(target.id);
    const definition = combatTarget === undefined ? null : combatTargetDefinition(snapshot, combatTarget);
    const damageable = combatTarget === undefined ? null : combatTargetHealth(snapshot, combatTarget);
    if (combatTarget === undefined || combatTarget.carriedBy !== undefined
      || definition === null || damageable === null) return undefined;
    return {
      targetId: targetKey(target),
      displayName: definition.displayName, kind: 'thing',
      health: Math.ceil(combatTarget.healthCenti / 100),
      maxHealth: Math.max(1, Math.ceil(combatTarget.maxHealthCenti / 100)),
      portrait: { kind: 'combat_target' },
    };
  }
  const npc = snapshot.npcs.get(target.id);
  if (npc === undefined || npc.health === 0 || npc.rider !== undefined || npc.wanderDirection === 'inside_hive' || npc.wanderDirection === 'inside_barn' || npc.wanderDirection === INSIDE_HUT) return undefined;
  const profile = wildlifeProfile(snapshot, npc.id);
  const rogueProfile = snapshot.rogueEnemyProfiles.get(npc.id);
  const authored = runtimeNpcDefinition(snapshot.content.registry, npc);
  const outdoorProfile = snapshot.outdoorEnemyProfiles?.get(npc.id);
  const outdoorPresentation=outdoorProfile===undefined?null
    :outdoorEnemyPresentation(snapshot.content.registry,outdoorProfile.enemyKind);
  const hunting = npc.kind === SERPENT ? network.seaHuntOf(npc.id) : null;
  const maximumHealth = wholeHealth(snapshot, npc, profile?.species, hunting?.maximumHealth);
  if (maximumHealth === null) return undefined;
  const displayName = outdoorProfile!==undefined&&outdoorPresentation?.warden===true
    ? outdoorWardenDisplayName(outdoorPresentation,outdoorProfile.wardenPhase)
    : npc.displayName.trim() || sentenceCase((profile?.species ?? npc.kind).replaceAll('_', ' '));
  return {
    targetId: targetKey(target),
    displayName,
    ...targetKind({ name: displayName, species: profile?.species, mount: authored?.mount?.adapter,
      ...(outdoorProfile === undefined && rogueProfile === undefined && hunting === null ? {} : { enemy: { warden: outdoorPresentation?.warden === true || isBossKind(npc.kind) } }) }),
    ...targetPerson(authored),
    health: npc.health,
    maxHealth: maximumHealth,
    portrait: {
      kind: 'npc', npcKind: npc.kind,
      ...(profile === null ? {} : { species: profile.species }),
      variant: profile?.variant ?? 0,
    },
  };
}

function drawSelectedEntityMarker(
  context: CanvasRenderingContext2D,
  entity: TargetableWorldEntity,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  const left = Math.round((entity.x - entity.halfWidth - cameraX) * zoom);
  const right = Math.round((entity.x + entity.halfWidth - cameraX) * zoom);
  const top = Math.round((entity.y - entity.height - cameraY) * zoom);
  const bottom = Math.round((entity.y + 3 - cameraY) * zoom);
  const arm = Math.max(3, Math.round(4 * zoom));
  const thickness = Math.max(1, Math.round(zoom));
  context.save();
  context.fillStyle = '#3f2832';
  for (const offset of [-thickness, thickness] as const) {
    context.fillRect(left + offset, top + offset, arm, thickness);
    context.fillRect(left + offset, top + offset, thickness, arm);
    context.fillRect(right - arm + offset, top + offset, arm, thickness);
    context.fillRect(right - thickness + offset, top + offset, thickness, arm);
    context.fillRect(left + offset, bottom - thickness + offset, arm, thickness);
    context.fillRect(left + offset, bottom - arm + offset, thickness, arm);
    context.fillRect(right - arm + offset, bottom - thickness + offset, arm, thickness);
    context.fillRect(right - thickness + offset, bottom - arm + offset, thickness, arm);
  }
  context.fillStyle = '#fee761';
  context.fillRect(left, top, arm, thickness); context.fillRect(left, top, thickness, arm);
  context.fillRect(right - arm, top, arm, thickness); context.fillRect(right - thickness, top, thickness, arm);
  context.fillRect(left, bottom - thickness, arm, thickness); context.fillRect(left, bottom - arm, thickness, arm);
  context.fillRect(right - arm, bottom - thickness, arm, thickness);
  context.fillRect(right - thickness, bottom - arm, thickness, arm);
  context.restore();
}

function horseLabel(horse: WorldNpc): string {
  return horse.displayName.trim() || 'Horse';
}

function targetHorse(snapshot: OverworldView): WorldNpc | null {
  const mounted = localMount(snapshot);
  if (runtimeNpcMount(snapshot.content.registry, mounted)?.adapter === 'horse') return mounted;
  if (mounted !== null || predicted === null) return null;
  let nearest: WorldNpc | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const npc of snapshot.npcs) {
    const mount = runtimeNpcMount(snapshot.content.registry, npc);
    if (mount?.adapter !== 'horse' || npc.rider !== undefined) continue;
    if (!isMountWithinReach(predicted.position, npc, mount) || !onMyLevel(npc)) continue;
    const dx = npc.x - predicted.position.x;
    const dy = npc.y - predicted.position.y;
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = npc;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function targetBoat(snapshot: OverworldView): WorldNpc | null {
  const mounted = localMount(snapshot);
  if (runtimeNpcMount(snapshot.content.registry, mounted)?.adapter === 'boat') return mounted;
  if (mounted !== null || predicted === null) return null;
  let nearest: WorldNpc | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const npc of snapshot.npcs) {
    const mount = runtimeNpcMount(snapshot.content.registry, npc);
    if (mount?.adapter !== 'boat' || npc.rider !== undefined || npc.health === 0) continue;
    if (!isMountWithinReach(predicted.position, npc, mount) || !onMyLevel({ x: npc.x, y: npc.y, afloat: true })) continue;
    const dx = npc.x - predicted.position.x;
    const dy = npc.y - predicted.position.y;
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = npc;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** Whether no deck lies between the player and somebody or something, as the world judges it. */
function onMyLevel(at: Standing): boolean {
  return worldCollision.decks === undefined || predicted === null || sameLevel(ownStanding()!, at, worldCollision);
}

function targetMerchant(snapshot: OverworldView): WorldNpc | null {
  if (predicted === null || localMount(snapshot) !== null) return null;
  const maximumDistanceSquared = (3 * TILE_SIZE_FIXED) ** 2;
  let nearest: WorldNpc | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  for (const npc of snapshot.npcs) {
    if (snapshot.merchants.get(npc.id) === undefined || childAsleep(snapshot.content.registry, npc) || keeperAsleep(snapshot.content.registry, npc)) continue;
    const dx = npc.x - predicted.position.x;
    const dy = npc.y - predicted.position.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared > maximumDistanceSquared || distanceSquared >= nearestDistanceSquared || !onMyLevel(npc)) continue;
    nearest = npc;
    nearestDistanceSquared = distanceSquared;
  }
  return nearest;
}

type TargetCampfire =
  | { readonly targetKind: 'landmark'; readonly id: bigint; readonly tileX: number; readonly tileY: number; readonly lit: boolean }
  | { readonly targetKind: 'placeable'; readonly id: bigint; readonly kind: string; readonly tileX: number; readonly tileY: number;
      readonly lit: boolean; readonly authoredLandmark: boolean };

function targetCampfire(snapshot: OverworldView): TargetCampfire | null {
  if (predicted === null || localMount(snapshot) !== null) return null;
  const placed = nearestTileTarget(
    predicted.position.x,
    predicted.position.y,
    [...snapshot.placeables].filter((row) => row.carriedBy === undefined
      && runtimePlaceableDefinition(snapshot.content.registry, row)?.station === 'campfire'),
    CAMPFIRE_INTERACTION_REACH_FIXED,
  );
  if (placed !== null) {
    const definition=placeableObjectDefinition(snapshot.content.registry,placed);
    const authoredLandmark=isLoan(placed.id) || runtimeLandmarkCampfirePlans(snapshot.content.registry).some(plan => plan.runtimeId===placed.id
      &&plan.objectDefinitionId===definition?.id&&plan.spaceId===placed.spaceId
      &&plan.tileX===placed.tileX&&plan.tileY===placed.tileY);
    return {
    targetKind: 'placeable', id: placed.id, kind: placed.kind,
    tileX: placed.tileX, tileY: placed.tileY, lit: placed.lit, authoredLandmark,
    };
  }
  let nearest:TargetCampfire|null=null,nearestDistance=CAMPFIRE_INTERACTION_REACH_FIXED**2;
  for(const plan of runtimeLandmarkCampfirePlans(snapshot.content.registry)){
    if(plan.spaceId!==activeSpaceDefinition.spaceId)continue;
    const state=snapshot.campfires?.get(plan.runtimeId);
    const target=objectSecondaryTarget(state,plan.object,{lit:state?.lit??false});
    if(target===null||target.spaceId!==plan.spaceId||target.tileX!==plan.tileX||target.tileY!==plan.tileY)continue;
    const x=plan.tileX*TILE_SIZE_FIXED+TILE_SIZE_FIXED/2,y=plan.tileY*TILE_SIZE_FIXED+TILE_SIZE_FIXED/2;
    const distance=(x-predicted.position.x)**2+(y-predicted.position.y)**2;
    if(distance>nearestDistance)continue;
    nearestDistance=distance;
    nearest={targetKind:'landmark',id:target.id,tileX:target.tileX,tileY:target.tileY,lit:target.lit};
  }
  return nearest;
}

/** The door in reach on this screen. The world may see it a moment later; `doorAhead` keeps the key until then. */
function portalAhead(snapshot: OverworldView): SpacePortal | null {
  const settled = network.ownPosition();
  return settled === null || predicted === null ? null
    : targetPortal(snapshot, { ...settled, x: predicted.position.x, y: predicted.position.y, facing: predicted.facing });
}
function targetPortal(snapshot: OverworldView, position = network.ownPosition()): SpacePortal | null {
  if (position === null) return null;
  const tileX = Math.floor(position.x / TILE_SIZE_FIXED);
  const tileY = Math.floor(position.y / TILE_SIZE_FIXED);
  const sourceLobby=runtimeHearthLobbyDefinition(snapshot.content.registry,position.spaceId);
  return [...snapshot.portals].find((portal) => {
    if(portal.fromSpace!==position.spaceId||farmLandDoor(portal,snapshot.homesteads))return false;
    const authoredPortal = authoredSpacePortalPrompt(snapshot.content.registry, portal);
    if (authoredPortal.authored && authoredPortal.prompt === null) return false;
    const destination=runtimeSpaceDefinition(snapshot.content.registry,portal.toSpace);
    const destinationLobby=runtimeHearthLobbyDefinition(snapshot.content.registry,portal.toSpace);
    if((activeSpaceDefinition.generator==='delve_lobby'&&sourceLobby===null)
      ||(destination?.generator==='delve_lobby'&&destinationLobby===null))return false;
    if(sourceLobby!==null||destinationLobby!==null)return hearthLobbyPortalApproachClear(position,portal,worldCollision);
    // The cellar ladder is a wall fixture climbed from the tile at its foot.
    // Reading the settled row rather than prediction keeps the prompt and the
    // reducer's own reach test in agreement on the exact tile and facing.
    if(cellarLadderPortal(portal.kind))return cellarLadderApproachClear(position,portal);
    return Math.abs(portal.fromTileX-tileX)<=1&&Math.abs(portal.fromTileY-tileY)<=1;
  })??null;
}

function targetOwnedHomesteadGate(snapshot: OverworldView): { readonly way: FarmWay } | null {
  if (predicted === null || snapshot.identityHex === null) return null;
  const home = snapshot.homesteads.get(activeSpaceDefinition.spaceId);
  if (home === undefined || home.spaceId !== activeSpaceDefinition.spaceId
    || home.owner.toHexString() !== accountHexOf(snapshot.identityHex)) return null;
  // Without a gate one opens and closes the farm at the door of the house.
  const gate = onFarmLand() ? activeSpaceDefinition.homesteadTent ?? HOMESTEAD_GATE_TILE : HOMESTEAD_GATE_TILE, point = tileInteractionPoint(gate.tileX, gate.tileY);
  const dx = point.x - predicted.position.x;
  const dy = point.y - predicted.position.y;
  return dx * dx + dy * dy <= (2 * TILE_SIZE_FIXED) ** 2 ? { way: farmWay(home) } : null;
}

/** Opens or closes the farm. A farm on the land of the island has no gate, only visitors who may come or not. */
function toggleFarmGate(gate: { readonly way: FarmWay }): void {
  chooseFarmWay(nextFarmWay(gate.way), gate.way);
}
/** The gate of an old farm swings only when it opens for everybody or shuts again. */
function chooseFarmWay(way: FarmWay, before: FarmWay): void {
  const swings = !onFarmLand() && (way === 'everybody') !== (before === 'everybody');
  showResult(network.chooseFarmVisitors(way).then(() => { if (swings) worldSounds.gate(way === 'everybody'); }), FARM_WAY_WORDS[way].now);
}

function canUseHomesteadBuildMode(snapshot: OverworldView): boolean {
  return permittedOnLand(snapshot, 'build');
}

function permittedOnLand(snapshot: OverworldView, action: 'build' | 'use'): boolean {
  if (snapshot.identityHex === null) return false;
  const home = homesteadOfSpace(snapshot.homesteads, activeSpaceDefinition.spaceId);
  const role = home === undefined ? 'visitor'
    : home.owner.toHexString() === accountHexOf(snapshot.identityHex)
      ? 'owner'
      : homesteadRoleOn(snapshot.homesteadMembers, home.spaceId, snapshot.identityHex);
  return checkSpaceLandAction(snapshot.content.registry, {
    spaceId: activeSpaceDefinition.spaceId,
    generator: activeSpaceDefinition.generator,
    home: home === undefined ? null : { spaceId: home.spaceId, residenceSpaceId: home.residenceSpaceId },
    role, action,
  }).allowed;
}

type EInteractionTarget =
  | (InteractionCandidate & {readonly kind:'hearth_stash'})
  | (InteractionCandidate & {readonly kind:'hearth_supply_cache'})
  | (InteractionCandidate & {readonly kind:'ferry';readonly dock:HearthFerryDock})
  | (InteractionCandidate & { readonly kind: 'outdoor_encounter'; readonly encounterId: string; readonly name: string })
  | (InteractionCandidate & { readonly kind: 'portal'; readonly portal: SpacePortal })
  | (InteractionCandidate & { readonly kind: 'placeable'; readonly placeable: WorldPlaceable;
      readonly presentation: ReturnType<typeof objectUseMetadata> })
  | (InteractionCandidate & { readonly kind: 'chest'; readonly chest: WorldChest })
  | (InteractionCandidate & { readonly kind: 'merchant'; readonly npc: WorldNpc })
  | (InteractionCandidate & { readonly kind: 'player'; readonly player: PlayerPosition })
  | (InteractionCandidate & { readonly kind: 'horse'; readonly npc: WorldNpc })
  | (InteractionCandidate & { readonly kind: 'boat'; readonly npc: WorldNpc })
  | (InteractionCandidate & { readonly kind: 'gatherable'; readonly resource: WorldResource;
      readonly presentation: NonNullable<ReturnType<typeof runtimeResourcePickupPresentation>> })
  | (InteractionCandidate & { readonly kind: 'quest_item'; readonly item: QuestWorldItem })
  | (InteractionCandidate & { readonly kind: 'embedded_arrow'; readonly projectile: WorldProjectile })
  | (InteractionCandidate & { readonly kind: 'orchard'; readonly resource: WorldResource })
  | (InteractionCandidate & { readonly kind: 'crop'; readonly crop: WorldCrop })
  | (InteractionCandidate & { readonly kind: 'rogue_entrance' })
  | (InteractionCandidate & { readonly kind: 'rogue_door'; readonly exit: RogueRoomExit })
  | (InteractionCandidate & { readonly kind: 'delve_fixture'; readonly fixture: DelveFixture })
  | (InteractionCandidate & { readonly kind: 'world_item'; readonly item: WorldItem });

function tileInteractionPoint(tileX: number, tileY: number): { readonly x: number; readonly y: number } {
  return {
    x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
  };
}

function collectLegacyInteractions(snapshot: OverworldView): EInteractionTarget[] {
  if (predicted === null) return [];
  // While riding, E always means dismount, even beside a portal or another NPC.
  const ridden = localMount(snapshot);
  const mount = runtimeNpcMount(snapshot.content.registry, ridden);
  if (ridden !== null && mount !== null) return [{
    kind: mount.adapter, x: ridden.x, y: ridden.y,
    stableId: `${mount.adapter}:${ridden.id}`, npc: ridden,
  }];
  const candidates: EInteractionTarget[] = [];
  if(activeSpaceDefinition.generator==='delve_lobby'&&snapshot.rogueRun===null){
    const lobby=activeHearthLobbyDefinition(snapshot.content.registry);
    const point=lobby===null||lobby.spaceId!==activeSpaceDefinition.spaceId?null
      :tileInteractionPoint(lobby.points.stash.tileX,lobby.points.stash.tileY);
    if(point!==null&&Math.hypot(point.x-predicted.position.x,point.y-predicted.position.y)<=1.5*TILE_SIZE_FIXED)
      candidates.push({kind:'hearth_stash',...point,stableId:'hearth:personal-stash'});
  }
  if(activeSpaceDefinition.spaceId===TOPSIDE_SPACE_ID){
    const supplyCache=runtimeHearthSupplyCache(snapshot.content.registry,undefined,activeSpaceDefinition.spaceId);
    if (snapshot.rogueRun === null && supplyCache!==null
      && hearthSupplyCacheInstalled(supplyCache,topsideMapRecords(snapshot))
      && hearthSupplyCacheApproachClear(supplyCache,predicted.position, worldCollision)) {
      candidates.push({kind:'hearth_supply_cache',
        ...tileInteractionPoint(supplyCache.frontage.tileX, supplyCache.frontage.tileY),
        stableId:`hearth:supply-cache:${supplyCache.endpointId}`});
    }
    const ferry=runtimeHearthFerryNetwork(snapshot.content.registry);
    for(const destination of ferry?.spaceId===activeSpaceDefinition.spaceId?ferry.destinations:[]){
      const installed=topsideMapRecords(snapshot)?.combatRegions
        ?.some(region=>region.id===destination.availabilityRegion)===true;
      if(destination.home&&!installed)continue;
      const dock=destination.id,point=hearthFerryStandPoint(destination.threshold.tileX,destination.threshold.tileY);
      if(hearthFerryApproachClear(predicted.position,destination,worldCollision))
        candidates.push({kind:'ferry',dock,...point,stableId:`ferry:${dock}`});
    }
  }
  for(const profile of snapshot.outdoorEnemyProfiles??[]) {
    const guardian=outdoorEnemyPresentation(snapshot.content.registry,profile.enemyKind);
    if(guardian===null||guardian?.warden!==true&&!isBossKind(profile.enemyKind))continue;
    const npc=snapshot.npcs.get(profile.npcId);
    if(npc===undefined||npc.wanderDirection!=='dormant'||npc.spaceId!==activeSpaceDefinition.spaceId)continue;
    if((npc.x-predicted.position.x)**2+(npc.y-predicted.position.y)**2<=(3*TILE_SIZE_FIXED)**2)
      candidates.push({kind:'outdoor_encounter',encounterId:profile.encounterId,name:guardian.displayName,x:npc.x,y:npc.y,stableId:`encounter:${profile.encounterId}`});
  }
  if (snapshot.rogueRun === null) {
    for (const entry of activeSpaceDefinition.runEntrances ?? []) {
      const entrance = tileInteractionPoint(entry.tileX, entry.tileY);
      const dx = entrance.x - predicted.position.x;
      const dy = entrance.y - predicted.position.y;
      if (dx * dx + dy * dy <= (entry.reachTiles * TILE_SIZE_FIXED) ** 2) candidates.push({
        kind: 'rogue_entrance', ...entrance, stableId: `run-entrance:${entry.id}`,
      });
    }
  }
  if (snapshot.rogueRun?.phase === 'doors') {
    for (const exit of snapshot.rogueRoomExits) {
      const point = tileInteractionPoint(exit.tileX, exit.tileY);
      const dx = point.x - predicted.position.x;
      const dy = point.y - predicted.position.y;
      if (dx * dx + dy * dy <= ROGUE_DOOR_REACH_FIXED ** 2) candidates.push({
        kind: 'rogue_door', ...point, stableId: `rogue-door:${exit.slot}`, exit,
      });
    }
  }
  const delveRoom = snapshot.rogueRun === null || snapshot.rogueRun.phase === 'combat' ? null : delveRoomNow(activeSpaceDefinition.rogueRoom);
  if (delveRoom !== null) {
    const feet = playerHitboxBounds(predicted.position), tileX = Math.floor((feet.left + feet.right) / 2 / TILE_SIZE_FIXED), tileY = Math.floor((feet.top + feet.bottom) / 2 / TILE_SIZE_FIXED);
    for (const fixture of delveFixturesNear(delveRoom, tileX, tileY)) {
      const tile = delveFixtureTile(fixture, delveRoom.marks);
      candidates.push({ kind: 'delve_fixture', ...tileInteractionPoint(tile.tileX, tile.tileY), stableId: `delve-fixture:${fixture.id}`, fixture });
    }
  }
  const portal = targetPortal(snapshot) ?? portalAhead(snapshot);
  if (portal !== null) candidates.push({
    kind: 'portal', ...tileInteractionPoint(portal.fromTileX, portal.fromTileY),
    stableId: `portal:${portal.id}`, portal,
  });
  const facedSeat=facedHearthSeat(snapshot.placeables,snapshot.content.registry,activeSpaceDefinition.spaceId,
    facedInteractionTile(predicted.position.x,predicted.position.y,predicted.facing));
  const placeable = facedSeat??targetPlaceable(snapshot);
  if (placeable !== null) {
    const presentation = objectUseMetadata(snapshot.content.registry, placeable,
      objectPresentations.resolve(snapshot.content, placeable).state);
    if (isSeat(snapshot.content.registry, placeable)
      || (isCampPiece(placeable.id) && placeable.kind === 'camp_bedroll' && placeable.placedBy.toHexString() === snapshot.identityHex)
      || presentation !== null) candidates.push({
      kind: 'placeable', ...tileInteractionPoint(placeable.tileX, placeable.tileY),
      stableId: `placeable:${placeable.id}`, placeable, presentation,
      // Whoever reaches a free seat beside a friend wants to sit there, not to trade.
      ...((isLoan(placeable.id) || (isSeat(snapshot.content.registry, placeable)
        && seatHasRoom(snapshot.content.registry, placeable, snapshot.players)))
        && { beforePeople: true }),
    });
  }
  for (const radial of snapshot.placeables) {
    if (radial.carriedBy !== undefined || radial.spaceId !== activeSpaceDefinition.spaceId
      || radial.id === placeable?.id) continue;
    const point = tileInteractionPoint(radial.tileX, radial.tileY);
    const presentation = objectUseMetadata(snapshot.content.registry, radial,
      objectPresentations.resolve(snapshot.content, radial).state);
    if (!objectUseWithinRadialReach(presentation, predicted.position.x, predicted.position.y,
      point.x, point.y, TILE_SIZE_FIXED)) continue;
    candidates.push({ kind: 'placeable', ...point,
      stableId: `placeable:${radial.id}`, placeable: radial, presentation });
  }
  const chest = targetChest(snapshot);
  if (chest !== null) candidates.push({
    kind: 'chest', ...tileInteractionPoint(chest.tileX, chest.tileY),
    stableId: `chest:${chest.id}`, chest,
  });
  const merchant = targetMerchant(snapshot);
  if (merchant !== null) candidates.push({
    kind: 'merchant', x: merchant.x, y: merchant.y, deck: merchant.deck,
    stableId: `merchant:${merchant.id}`, npc: merchant,
  });
  for (const player of snapshot.players) {
    const id = player.identity.toHexString();
    // In a scene nobody else is there to trade with.
    if (!forestAllows(nearSight?.forest, player.x / TILE_SIZE_FIXED, terrainContactWorldYForPlayer(player.y / FIXED_UNITS_PER_PIXEL) / 16)
      || sceneStage.playing || id === snapshot.identityHex || player.spaceId !== activeSpaceDefinition.spaceId
      || snapshot.profiles.get(id)?.online !== true) continue;
    const dx = player.x - predicted.position.x;
    const dy = player.y - predicted.position.y;
    if (dx * dx + dy * dy > (3 * TILE_SIZE_FIXED) ** 2) continue;
    candidates.push({ kind: 'player', x: player.x, y: player.y, deck: player.deck, ...(worldCollision.decks !== undefined && rowsABoat(snapshot, id) && { afloat: true }), stableId: `player:${id}`, player });
  }
  const horse = targetHorse(snapshot);
  if (horse !== null) candidates.push({
    kind: 'horse', x: horse.x, y: horse.y, deck: horse.deck,
    stableId: `horse:${horse.id}`, npc: horse,
  });
  const boat = targetBoat(snapshot);
  if (boat !== null) candidates.push({
    kind: 'boat', x: boat.x, y: boat.y, afloat: true,
    stableId: `boat:${boat.id}`, npc: boat,
  });
  for (const resource of snapshot.resources) {
    if (resource.spaceId !== activeSpaceDefinition.spaceId || resource.depleted
      || liveMapSuppressesGeneratedResource(snapshot, resource.id)
      || runtimeResourceDefinition(snapshot.content.registry, resource)?.fruitHarvest === undefined) continue;
    const point = tileInteractionPoint(resource.tileX, resource.tileY);
    const dx = point.x - predicted.position.x;
    const dy = point.y - predicted.position.y;
    if (dx * dx + dy * dy > ITEM_PICKUP_REACH_FIXED ** 2) continue;
    candidates.push({ kind: 'orchard', ...point, stableId: `resource:${resource.id}`, resource });
  }
  const gatherable = targetGatherableResource(snapshot);
  const gatherablePresentation = gatherable === null ? null
    : runtimeResourcePickupPresentation(snapshot.content.registry, gatherable);
  if (gatherable !== null && gatherablePresentation !== null) candidates.push({
    kind: 'gatherable', ...tileInteractionPoint(gatherable.tileX, gatherable.tileY),
    stableId: `resource:${gatherable.id}`, resource: gatherable, presentation: gatherablePresentation,
  });
  for (const questItem of snapshot.questWorldItems) {
    const surface = snapshot.surfaces.get(questItem.surfaceId);
    if (surface === undefined || surface.spaceId !== activeSpaceDefinition.spaceId
      || runtimeSpaceSurfaceDefinition(snapshot.content.registry, surface) === null) continue;
    const point = tileInteractionPoint(surface.tileX, surface.tileY);
    const dx = point.x - predicted.position.x;
    const dy = point.y - predicted.position.y;
    if (dx * dx + dy * dy > (2 * TILE_SIZE_FIXED) ** 2) continue;
    candidates.push({
      kind: 'quest_item', ...point,
      stableId: `quest-item:${questItem.id}`,
      item: questItem,
    });
  }
  const embeddedArrow = targetEmbeddedArrow(snapshot);
  if (embeddedArrow !== null) candidates.push({
    kind: 'embedded_arrow', x: embeddedArrow.x, y: embeddedArrow.y, deck: embeddedArrow.deck,
    stableId: `embedded-arrow:${embeddedArrow.id}`, projectile: embeddedArrow,
  });
  const crop = targetCrop(snapshot);
  const cropSoil = crop === null ? undefined : snapshot.soil.get(crop.id);
  const cropDefinitionValue = cropDefinitionForSnapshot(snapshot, crop?.cropKind ?? '');
  if (crop !== null && cropSoil !== undefined && cropDefinitionValue !== null
    && snapshot.identityHex !== null && crop.owner.toHexString() === accountHexOf(snapshot.identityHex)
    && cropGrowthAt(
      cropDefinitionValue,
      crop.growthTicks,
      crop.growthUpdatedAtTick,
      cropSoil.wateredAtTick,
      snapshot.clock?.authorityTick ?? 0n,
      cropSoil.watered,
      cropAutomaticallyWateredForSnapshot(snapshot, crop.spaceId, crop.tileX, crop.tileY),
      cropCalendarOffsetForSnapshot(snapshot),
      winterCover(cropGreenhouseProtectedForSnapshot(snapshot, crop.spaceId), crop),
    ).mature) candidates.push({
    kind: 'crop', ...tileInteractionPoint(crop.tileX, crop.tileY),
    stableId: `crop:${crop.id}`, crop,
  });
  const item = targetWorldItem(snapshot);
  if (item !== null) candidates.push({
    kind: 'world_item', x: item.x, y: item.y, deck: item.deck,
    stableId: `item:${item.id}`, item,
  });
  return candidates;
}

/** Existing entity adapters register through the same extension point as new
 * UI-opening or action-performing world entities. */
export const worldInteractions = new WorldInteractionRegistry<OverworldView, EInteractionTarget>();
worldInteractions.register('seated-player', () => {
  const position = network.ownPosition();
  return position?.actionKind !== 'sitting' ? [] : [{
    kind: 'player-state', stableId: 'self:stand', x: position.x, y: position.y,
    exclusive: true, priority: -1, prompt: '[E] Stand / move to stand',
    activate: () => showResult(network.standHearthFurniture(), null),
  }];
});
worldInteractions.register('guild-bed', snapshot => {
  const position = network.ownPosition();
  const bed = position && guildBedAt(snapshot.content.registry, position);
  if (!position || position.actionKind === 'sitting' || !bed
    || !snapshot.ownGuilds.some(row => row.guildId === bed.guildId && row.state === 'member')) return [];
  return [{ kind: 'player-state', stableId: 'self:sleep', x: position.x, y: position.y,
    exclusive: true, priority: -1, prompt: '[E] Sleep',
    activate: () => showResult(network.sitHearthFurniture(0n), null) }];
});
worldInteractions.register('existing-world-entities', snapshot => {
  const riding = localMount(snapshot) !== null;
  return collectLegacyInteractions(snapshot).map(target => ({
    ...target,
    exclusive: riding && (target.kind === 'horse' || target.kind === 'boat'),
    prompt: interactionPrompt(target, snapshot),
    // BUG-060: a fresh interact never waits for an old close (review of #252, finding 2).
    activate: () => { closingEntityWindows.interacted(); activateInteraction(target, snapshot); },
    payload: target,
  }));
});
worldInteractions.register('lodestone', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : travel.interactions(travelView(snapshot, Number(snapshot.clock?.authorityTick ?? 0n)), predicted.position));
worldInteractions.register('market-stall', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : marketInteractions(marketView(), stall => { marketRead = stall; updateMarketStall(); retainedUi.reconcile(); }));
worldInteractions.register('village-board', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : boardInteractions(snapshot.content.registry, activeSpaceDefinition.spaceId, predicted.position, board => { boardRead = board.id; updateVillageBoard(); retainedUi.reconcile(); }));
worldInteractions.register('mailbox', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : mailInteractions(snapshot.content.registry, boxesHere(), predicted.position, id => { mailboxUsed = id; updateMail(); retainedUi.reconcile(); }));
worldInteractions.register('climbing-rope', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : climbingRopes.interactions(snapshot.identityHex, activeSpaceDefinition.spaceId, ownStanding()!, openLand, () => climbStrength(snapshot)));
worldInteractions.register('town-law', snapshot => predicted === null || localMount(snapshot) !== null ? []
  : townLaw.interactions(townView(snapshot), { position: ownStanding()!, low: network.ownPosition()?.low === true }, snapshot.npcs));
const quietTools = new QuietTools({
  use: (npcId, item, towards) => { if (predicted !== null) predicted = { ...predicted, facing: towards }; showResult(network.useQuietTool(npcId, item), null, undefined, QUIET_FAILURES); },
  drag: npcId => showResult(network.dragSleeper(npcId), null, undefined, QUIET_FAILURES), letGo: () => showResult(network.letGoOfSleeper(), null, undefined, QUIET_FAILURES), tell: words => setToast(words, 'info', 200),
});
worldInteractions.register('quiet-tools', snapshot => predicted === null || localMount(snapshot) !== null || carriedAnything(snapshot) ? [] : quietTools.interactions({
  registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, tick: snapshot.clock?.authorityTick ?? 0n, player: { ...predicted.position, low: network.ownPosition()?.low === true, facing: predicted.facing },
  identityHex: snapshot.identityHex, inHand: selectedItem(snapshot), bag: [...snapshot.playerCells.carried().map(({ itemKind }) => itemKind), ...itemsWithMe(snapshot).keys()], enemies: snapshot.outdoorEnemyProfiles, states: network.spellStates(),
}, snapshot.npcs));
const worldSpellPages = new WorldSpellPages();
worldInteractions.register('own-shown', snapshot => localMount(snapshot) !== null ? [] : ownShownInteractions(ownFollowers.placed(snapshot.ownShown), activeSpaceDefinition.spaceId, row => {
  overworldUi.openWindow = null;
  showResult(network.interactNpc(row.npcId), null);
}));
worldInteractions.register('spell-pages', () => spellPageInteractions(network.ownNearbySpellPages(), spot => {
  showResult(network.claimSpellPage(spot.trailSlug, spot.spotId), 'Picked up a spell page');
}));
worldInteractions.register('room-words', snapshot => localMount(snapshot) !== null ? [] : roomWords(roomPlanForSpace(snapshot.content.registry, activeSpaceDefinition.spaceId)?.plan, words => setToast(words)));
worldInteractions.register('passage', snapshot => {
  const offer = predicted === null || localMount(snapshot) !== null ? null : passageOffer(snapshot.content.registry, ownPassage(snapshot), predicted.position, activeSpaceDefinition.spaceId, visualTickClock.renderTick);
  if (offer === null) return [];
  const at = predicted!.position, { registry } = snapshot.content, ships = offer.kind !== 'board' ? [] : [...snapshot.npcs].filter(boat => {
    const mount = boat.health === 0 || boat.rider !== undefined && crewPlaces(boat.kind) === 0 ? null : runtimeNpcMount(registry, boat);
    return mount?.adapter === 'boat' && isMountWithinReach(at, boat, mount);
  });
  return [{ kind: 'ferry', stableId: 'passage', x: offer.x, y: offer.y, prompt: offer.prompt, ...offerRank(offer, at, ships), activate: () => {
    if (offer.kind === 'board') showResult(network.takePassage(), null, undefined, PASSAGE_FAILURES);
    else if (offer.kind === 'ashore') showResult(network.quitPassage(), 'You step ashore and have your fare back', undefined, PASSAGE_FAILURES);
    else setToast(offer.prompt, 'info', 120);
  } }];
});
worldInteractions.register('crew', snapshot => {
  if (predicted === null || localMount(snapshot) !== null) return [];
  const at = predicted.position, { registry } = snapshot.content, ride = ownPassage(snapshot), own = ride === null ? null : crewShip(ride.passage);
  if (own !== null) {
    const boat = snapshot.npcs.get(own), free = boat !== undefined && boat.rider === undefined;
    return [{ kind: 'boat', stableId: 'crew', x: at.x, y: at.y, prompt: free ? '[E] Take the helm' : '[E] Step ashore', exclusive: true, activate: () => {
      if (free) showResult(network.interactEntity('npc', own, 'use'), 'You take the helm', undefined, BOAT_FAILURES); else showResult(network.quitPassage(), null, undefined, PASSAGE_FAILURES);
    } }];
  }
  return ride !== null ? [] : [...snapshot.npcs].flatMap(boat => {
    const mount = boat.rider === undefined || crewPlaces(boat.kind) === 0 ? null : runtimeNpcMount(registry, boat);
    return mount === null || boat.health === 0 || !isMountWithinReach(at, boat, mount) ? [] : [{ kind: 'boat' as const, stableId: `crew:${boat.id}`, x: boat.x, y: boat.y, prompt: `[E] Go aboard with ${profileName(snapshot.profiles, boat.rider!.toHexString())}`,
      activate: () => { showResult(network.joinShip(boat.id), null, undefined, PASSAGE_FAILURES); } }];
  });
});
worldInteractions.register('workshop', snapshot => localMount(snapshot) !== null ? [] : industry.interactions(loadInArms(snapshot)));
worldInteractions.register('horse-carts', snapshot => {
  if (predicted === null || activeSpaceDefinition.environment === 'indoor') return [];
  const rows = cartsNow(), mount = localMount(snapshot), counts = itemsWithMe(snapshot);
  return cartInteractions({
    rows, holds: snapshot.shipHolds, player: { ...predicted.position, facing: predicted.facing }, pulls: ownTeam(snapshot, rows)?.lead ?? null,
    riding: mount === null ? null : runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'horse' ? 'horse' : 'other',
    handsFull: handsOccupied(snapshot), load: loadInArms(snapshot), selected: selectedItem(snapshot), map: cartLand(worldCollision),
    count: item => counts.get(item) ?? 0, label: item => liveItemLabel(snapshot, item),
    act: (action, cart, done) => showResult(network.cartAction(action, cart), done, undefined, CART_FAILURES),
    place: (item, tileX, tileY) => showResult(network.cartAction('place', 0n, item, tileX, tileY), 'Bring the parts, step by step', undefined, CART_FAILURES),
    open: cart => { openedCart = cart; overworldUi.openWindow = 'inventory'; },
    stow: boatId => showResult(network.stowCarriedContainer(boatId), 'Loaded onto the cart', undefined, [['container_full', 'The cart is full']]),
  });
});
worldInteractions.register('ship-loading', snapshot => predicted === null || localMount(snapshot) !== null ? [] : shipLoading({
  registry: snapshot.content.registry, npcs: snapshot.npcs, holds: snapshot.shipHolds, player: predicted.position, load: loadInArms(snapshot),
  stow: boatId => showResult(network.stowCarriedContainer(boatId), 'Loaded onto the ship', undefined, [['container_full', 'The hold is full']]),
}));
/** What somebody who stands before a farm may do there: go in, knock, or wait. */
function farmOffer(snapshot: OverworldView, spaceId: number) {
  const home = snapshot.homesteads.get(spaceId);
  if (home === undefined || snapshot.identityHex === null) return null;
  const own = accountHexOf(snapshot.identityHex);
  const role = home.owner.toHexString() === own ? 'owner' : homesteadRoleOn(snapshot.homesteadMembers, home.spaceId, snapshot.identityHex);
  const belongs = checkSpaceLandAction(snapshot.content.registry, {
    spaceId: home.spaceId, generator: 'homestead', home: { spaceId: home.spaceId, residenceSpaceId: home.residenceSpaceId }, role, action: 'enter_closed_farm',
  }).allowed;
  return farmGateOffer({ registry: snapshot.content.registry, home, role, belongs, tick: snapshot.clock?.authorityTick ?? 0n,
    visit: [...network.farmVisits].find((row) => row.spaceId === home.spaceId && row.account.toHexString() === own) });
}
function acceptFarmOffer(offer: ReturnType<typeof farmGateOffer>, spaceId: number, enter: () => Promise<void>): void {
  if (offer.does === 'wait') setToast(offer.prompt, 'info');
  else if (offer.does === 'knock') showResult(network.knockAtHomestead(spaceId), 'You knock');
  else { portalTransitionStartedAtMs = performance.now(); showResult(enter(), null); }
}
/** On a farm that lies on the land: everybody goes in from where they stand, and who may not is told why. */
worldInteractions.register('farm-plot', snapshot => {
  const position = network.ownPosition();
  if (position === null || position.spaceId !== TOPSIDE_SPACE_ID || localMount(snapshot) !== null) return [];
  const spaceId = farmUnder(snapshot.homesteads, position)?.spaceId, offer = spaceId === undefined ? null : farmOffer(snapshot, spaceId);
  if (spaceId === undefined || offer === null) return [];
  return [{
    kind: 'farm-plot', stableId: `farm-plot:${spaceId}`, x: position.x, y: position.y, last: true, prompt: offer.does === 'wait' ? offer.prompt : `[E] ${offer.prompt}`,
    activate: () => { acceptFarmOffer(offer, spaceId, () => network.enterFarm(spaceId)); },
  }];
});
worldInteractions.register('willow-cart', snapshot => willowCartInteractions(localMount(snapshot) === null && canDonateApples(), donateToBramble));
worldInteractions.register('night-shops', snapshot => localMount(snapshot) !== null ? [] : counterCalls(nightView(snapshot), ({ npcId, call }) => callShopkeeper(npcId, call === 'bell')));
worldInteractions.register('farm-visits', snapshot => predicted === null || localMount(snapshot) !== null ? [] : farmVisitInteractions(farmDoorView(snapshot), {
  choose: way => { const home = farmDoorView(snapshot).home; if (home !== undefined) chooseFarmWay(way, farmWay(home)); },
  answer: visit => { farmVisitor.open({ key: visit.id, name: visit.name }); }, say: message => setToast(message, 'info'),
}));
worldInteractions.register('farm-life', snapshot => {
  if (predicted === null || localMount(snapshot) !== null) return [];
  return farmLifeInteractions({
    registry: snapshot.content.registry, skillRanks: trainedSkillRanks(snapshot), authorityTick: snapshot.clock?.authorityTick ?? 0n,
    spaceId: activeSpaceDefinition.spaceId, player: { ...predicted.position, facing: predicted.facing }, npcs: snapshot.npcs,
    speciesOf: id => snapshot.wildlifeProfiles.get(id)?.species, placeables: snapshot.placeables, hives: snapshot.hives,
    friends: network.animalFriends, produce: network.animalProduce, held: selectedItemRow(snapshot),
    beePace: hive => beePace(snapshot.content.registry, farmFlowers(snapshot.content.registry, calendarTickNow(snapshot), { trees: snapshot.resources, crops: snapshot.crops, placeables: snapshot.placeables }), hive),
  }, {
    gatherHoneycomb: (kept, id, success) => showResult(network.gatherHoneycomb(kept, id), success, startPredictedAction('pickup')),
    tendAnimal: (id, success) => showResult(network.tendAnimal(id), success, startPredictedAction('pickup')),
    treadFruit: (id, success) => showResult(network.treadGrapes(id), success, startPredictedAction('jump')),
    notReady: message => setToast(message, 'info'),
  });
});

worldInteractions.register('farm-yard', snapshot => {
  if (predicted === null || localMount(snapshot) !== null || activeSpaceDefinition.generator !== 'homestead') return [];
  return farmYardInteractions({
    registry: snapshot.content.registry, animalTick: animalTickNow(snapshot), spaceId: activeSpaceDefinition.spaceId, player: predicted.position,
    animals: network.farmAnimals(activeSpaceDefinition.spaceId), walkerOf: id => snapshot.npcs.get(id), placeables: snapshot.placeables, held: selectedItemRow(snapshot),
  }, {
    house: (id, success) => showResult(network.houseFarmAnimal(id), success, startPredictedAction('pickup')),
    care: (id, success) => showResult(network.careForFarmAnimal(id), success, startPredictedAction('pickup')),
    eggs: (id, success) => showResult(network.gatherEggs(id), success, startPredictedAction('pickup')),
    fill: (id, success) => showResult(network.fillFeeder(id), success, startPredictedAction('pickup')),
    say: message => setToast(message, 'info'),
  });
});

worldInteractions.register('farmhand', snapshot => {
  if (predicted === null || localMount(snapshot) !== null || activeSpaceDefinition.generator !== 'homestead') return [];
  return farmhandInteractions({
    registry: snapshot.content.registry, dayMinutes: dayMinutesOf(cropCalendarOffsetForSnapshot(snapshot)), spaceId: activeSpaceDefinition.spaceId, player: predicted.position,
    hands: network.farmhands(activeSpaceDefinition.spaceId), walkerOf: id => snapshot.npcs.get(id), placeables: snapshot.placeables,
  }, {
    work: (id, job, success) => showResult(network.giveFarmhandWork(id, job), success, startPredictedAction('pickup')),
    pay: (id, success) => showResult(network.payFarmhand(id), success, startPredictedAction('pickup')),
    say: message => setToast(message, 'info'),
  });
});

function targetInteraction(snapshot: OverworldView) {
  return predicted === null ? null
    : worldInteractions.resolve(snapshot, predicted.position.x, predicted.position.y, worldCollision.decks === undefined ? undefined
      : at => onMyLevel({ x: at.x, y: at.y, deck: at.deck ?? arrivesUp(at, worldCollision), ...(at.afloat === true && { afloat: true }) }));
}

function interactionPrompt(target: EInteractionTarget, snapshot: OverworldView): string | null {
  const woodcuttingAction = selectedWoodcuttingUseWithAction(
    liveItemContentDefinition(snapshot, selectedItem(snapshot)),
  );
  switch (target.kind) {
    case 'hearth_stash': return '[E] Personal stash';
    case 'hearth_supply_cache': return '[E] Personal supply cache';
    case 'ferry': return '[E] Choose ferry destination';
    case 'outdoor_encounter': return `[E] Awaken ${target.name}`;
    case 'portal': {
      const ownerName = homesteadPortalName(target.portal.kind);
      if (ownerName !== null) return farmOffer(snapshot, target.portal.toSpace)?.does === 'knock' ? `[E] Knock at ${ownerName}'s farm` : `[E] Enter ${ownerName}'s farm`;
      if (target.portal.kind.startsWith('residence_enter:')) return '[E] Enter home';
      if (target.portal.kind.startsWith('residence_exit:')) return '[E] Leave home';
      if (target.portal.kind.startsWith('cellar_enter:')) return '[E] Climb down';
      if (target.portal.kind.startsWith('cellar_exit:')) return '[E] Climb up';
      const authoredPrompt = authoredSpacePortalPrompt(snapshot.content.registry, target.portal).prompt;
      if (authoredPrompt !== null) { const night = nightView(snapshot), comes = comesToDoor(night, target.portal); return `[E] ${authoredPrompt}${comes !== null ? `  ${comes}` : knockAt(night, target.portal) === null ? '' : '  [F] Knock'}`; }
      return target.portal.kind.startsWith('homestead_exit:') ? '[E] Leave farm' : '[E] Use portal';
    }
    case 'placeable': {
      if (isCampPiece(target.placeable.id) && target.placeable.kind === 'camp_bedroll') return '[E] Sleep or pack up';
      if(isSeat(snapshot.content.registry,target.placeable))return '[E] Sit';
      const usePrompt = `[E] ${authoredWording(target.presentation?.prompt ?? 'use', snapshot, target.placeable)}`;
      if (isLoan(target.placeable.id)) return usePrompt;
      const damageable = runtimeObjectDamageable(snapshot.content.registry, target.placeable);
      if (damageable?.model === 'hits' && damageable.toolSpecialization === 'woodcutting'
        && woodcuttingAction !== null) return `${usePrompt}  [F] Break with axe`;
      // Heavy stations are carried in both hands, never pocketed: the hint
      // only appears while the placeable is faced and the hands are free.
      const carriable = targetPlaceable(snapshot)?.id === target.placeable.id
        && runtimeObjectCarry(snapshot.content.registry, target.placeable)?.mode === 'preserve_entity'
        && carriedChest(snapshot) === null && carriedCombatTarget(snapshot) === null
        && carriedPlaceable(snapshot) === null;
      return carriable ? `${usePrompt}  [F] Carry` : usePrompt;
    }
    case 'chest': return isCampPiece(target.chest.id) ? '[E] Open camp chest' : woodcuttingAction !== null
      ? '[E] Open chest  [F] Break with axe'
      : targetFacedChest(snapshot)?.id === target.chest.id
        ? '[E] Open chest  [F] Pick up'
        : '[E] Open chest';
    case 'merchant': return `[E] Talk to ${target.npc.displayName}`;
    case 'player': return `[E] Trade with ${snapshot.profiles.get(target.player.identity.toHexString())?.displayName ?? 'player'}`;
    case 'horse': return localMount(snapshot) !== null
      ? `[E] Dismount ${horseLabel(target.npc)}`
      : `[E] Ride ${horseLabel(target.npc)}`;
    case 'boat': {
      if (runtimeNpcMount(snapshot.content.registry, localMount(snapshot))?.adapter !== 'boat') {
        return target.npc.kind === 'boat' && woodcuttingAction !== null
          ? '[E] Board boat  [F] Break with axe'
          : '[E] Board boat';
      }
      const helm = shipHelm.state === null || shipHelm.ship === null || gameHelm.bounds !== null ? '' : `${helmLine(shipHelm.state, shipHelm.ship, helmWeather(snapshot), carriedInstruments(snapshot).compass)}  [R] Anchor  `;
      const step = boatStepNow(snapshot, target.npc).prompt, cargo = snapshot.shipHolds?.get(target.npc.id) ? touchControls.available ? 'Tap purse for cargo' : '[I] Cargo' : null;
      return `${helm}${[step, cargo].filter(part => part !== null).join('  ')}` || null;
    }
    case 'orchard': return withGrowersNote(orchardHarvestPrompt(snapshot.content.registry, target.resource, snapshot.clock?.authorityTick ?? 0n, timeKnown, cropCalendarOffsetForSnapshot(snapshot)), treeForecast(snapshot, target.resource));
    case 'gatherable': return resourceIsOpen(snapshot.content.registry, target.resource, calendarTickForSnapshot(snapshot))
      ? `[E] Pick up ${target.presentation.promptLabel}` : `${target.presentation.promptLabel} opens only at night`;
    case 'quest_item': return `[E] Pick up ${liveItemLabel(snapshot, target.item.itemKind)}`;
    case 'embedded_arrow': return `[E] Recover ${liveItemLabel(snapshot, target.projectile.ammunitionItemKind).toLowerCase()}`;
    case 'crop': return `[E] Harvest ${runtimeCropDefinition(snapshot.content.registry, target.crop.cropKind)?.displayName ?? 'crop'}`;
    case 'rogue_entrance': return '[E] Look into the Delve';
    case 'rogue_door': return `[E] Enter ${target.exit.label}`;
    case 'delve_fixture': return delveFixturePrompt(target.fixture.kind);
    case 'world_item': {
      const definition = liveItemContentDefinition(snapshot, target.item.itemKind);
      const worldUse = selectedItemLifecycleAction(definition, 'worldItemUse');
      const pickUp = `[E] Pick up ${liveItemLabel(snapshot, target.item.itemKind)} x${target.item.quantity}`;
      return worldUse !== null && definition?.light !== undefined
        ? `${pickUp}  [F] Turn ${target.item.lit ? 'off' : 'on'}`
        : pickUp;
    }
  }
}

/** Ashore, into the boat of the ship, or from it back aboard. */
function stepOffBoat(snapshot: OverworldView, boat: WorldNpc): void {
  const step = boatStepNow(snapshot, boat);
  if (step.kind === 'none') { setToast(step.why, 'failure', 120); return; }
  showResult(network.interactEntity('npc', step.kind === 'climb' ? step.ship!.id : boat.id, 'use'), step.done, undefined, BOAT_FAILURES);
}
function activateInteraction(target: EInteractionTarget, snapshot: OverworldView): void {
  switch (target.kind) {
    case 'hearth_stash':
      showResult(network.openHearthStash(),null);return;
    case 'hearth_supply_cache':
      showResult(network.openHearthSupplyCache(), 'Personal stash: shared with delve lobby');return;
    case 'ferry':
      overworldUi.openFerry(target.dock);return;
    case 'outdoor_encounter':
      showResult(network.activateOutdoorEncounter(target.encounterId), `${/^the /iu.test(target.name) ? target.name : `The ${target.name}`} awakens`);
      return;
    case 'portal': {
      const offer = homesteadPortalName(target.portal.kind) === null ? null : farmOffer(snapshot, target.portal.toSpace);
      if (offer !== null) { acceptFarmOffer(offer, target.portal.toSpace, () => network.usePortal(target.portal.id)); return; }
      doorAhead.press(target.portal.id, targetPortal(snapshot)?.id, performance.now(), () => {
        portalTransitionStartedAtMs = performance.now();
        showResult(network.usePortal(target.portal.id), null);
      });
      return;
    }
    case 'placeable':
      if (isCampPiece(target.placeable.id) && target.placeable.kind === 'camp_bedroll') { bedroll.open({ key: String(target.placeable.id) }); return; }
      if(isSeat(snapshot.content.registry,target.placeable)){showResult(network.sitHearthFurniture(target.placeable.id),null);return;}
      workbenchCrafting.interacted(snapshot.content.registry, target.placeable);
      tradeBench.interacted(snapshot.content.registry, target.placeable);
      showResult(
        network.interactEntity('placeable', target.placeable.id, 'use').then(() => worldSounds.interact(target.placeable.kind)),
        target.presentation?.feedback === undefined ? null : authoredWording(target.presentation.feedback, snapshot, target.placeable),
      );
      return;
    case 'chest':
      showResult(network.interactEntity('placeable', target.chest.id, 'use'), 'Chest opened');
      return;
    case 'merchant':
      overworldUi.openWindow = null;
      showResult(network.interactNpc(target.npc.id), null);
      return;
    case 'player':
      showResult(network.requestTrade(target.player.identity), 'Trade request sent');
      return;
    case 'horse': {
      const dismounting = localMount(snapshot) !== null;
      showResult(
        network.interactEntity('npc', target.npc.id, 'use'),
        dismounting
          ? `Dismounted ${horseLabel(target.npc)}`
          : `Riding ${horseLabel(target.npc)}`,
      );
      return;
    }
    case 'boat': {
      const dismounting = runtimeNpcMount(snapshot.content.registry, localMount(snapshot))?.adapter === 'boat';
      if (dismounting && shipHelm.underWay()) { shipHelm.tieUp(); setToast('Lowering the sails to tie up'); return; }
      if (dismounting) stepOffBoat(snapshot, target.npc);
      else showResult(network.interactEntity('npc', target.npc.id, 'use'), 'Boarded boat', undefined, BOAT_FAILURES);
      return;
    }
    case 'orchard':
      if (!orchardHasFruit(snapshot.content.registry, target.resource, snapshot.clock?.authorityTick ?? 0n, cropCalendarOffsetForSnapshot(snapshot))) return;
      showResult(network.gatherWorldResource(target.resource.id), 'Fruit picked', startPredictedAction('pickup'));
      return;
    case 'gatherable':
      if (!resourceIsOpen(snapshot.content.registry, target.resource, calendarTickForSnapshot(snapshot))) return;
      showPickup(network.gatherWorldResource(target.resource.id), `Picked up ${target.presentation.feedbackLabel}`,
        picksFlower(target.resource.kind) ? 'flower' : 'pickup');
      return;
    case 'quest_item':
      showResult(network.pickupQuestWorldItem(target.item.id), 'Quest objective complete', startPredictedAction('pickup'));
      return;
    case 'embedded_arrow':
      showResult(network.pickupEmbeddedArrow(target.projectile.id), `Recovered ${liveItemLabel(latestSnapshot, target.projectile.ammunitionItemKind).toLowerCase()}`, startPredictedAction('pickup'));
      return;
    case 'crop':
      showPickup(network.harvestCropTile(target.crop.tileX, target.crop.tileY), 'Crop harvested',
        picksFlower(target.crop.cropKind) ? 'flower' : 'pickup');
      return;
    case 'rogue_entrance':
      delve.open('entrance');
      return;
    case 'rogue_door':
      enterRogueDoor(target.exit.slot);
      return;
    case 'delve_fixture':
      showResult(network.useDelveFixture(target.fixture.id), null, startPredictedAction('pickup'));
      return;
    case 'world_item':
      showResult(
        network.pickupWorldItem(target.item.id),
        `Picked up ${liveItemLabel(snapshot, target.item.itemKind)} x${target.item.quantity}`,
        startPredictedAction('pickup'),
      );
  }
}

function drawPlayerCollisionOverlay(
  context: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  scale: number,
  snapshot: OverworldView,
  terrain: TerrainArray,
): void {
  for (const player of snapshot.players) {
    const id = player.identity.toHexString();
    const local = id === snapshot.identityHex;
    if (!worldPlayerParticipatesInCollision(local, snapshot.profiles.get(id)?.online)) continue;
    const display = local ? null : remoteDisplay.get(id) ?? null;
    const position = {
      x: local ? predicted?.position.x ?? player.x : display?.x ?? player.x,
      y: local ? predicted?.position.y ?? player.y : display?.y ?? player.y,
    };
    const bounds = playerHitboxBounds(position);
    const projection = terrainProjectedDepthAtFoot(
      terrain,
      position.x / FIXED_UNITS_PER_PIXEL,
      terrainContactWorldYForPlayer(position.y / FIXED_UNITS_PER_PIXEL),
    );
    const left = (bounds.left / FIXED_UNITS_PER_PIXEL - cameraX) * scale;
    const top = (bounds.top / FIXED_UNITS_PER_PIXEL - projection - cameraY) * scale;
    const width = (bounds.right - bounds.left + 1) / FIXED_UNITS_PER_PIXEL * scale;
    const height = (bounds.bottom - bounds.top + 1) / FIXED_UNITS_PER_PIXEL * scale;
    context.fillStyle = local ? '#33e6ff55' : '#d36dff44';
    context.strokeStyle = local ? '#33e6ff' : '#d36dff';
    context.lineWidth = 1;
    context.fillRect(Math.round(left), Math.round(top), Math.ceil(width), Math.ceil(height));
    context.strokeRect(Math.round(left), Math.round(top), Math.ceil(width), Math.ceil(height));
    const footX = Math.round((position.x / FIXED_UNITS_PER_PIXEL - cameraX) * scale);
    const footY = Math.round((position.y / FIXED_UNITS_PER_PIXEL - projection - cameraY) * scale);
    context.fillRect(footX - 2, footY, 5, 1);
    context.fillRect(footX, footY - 2, 1, 5);
  }
}

function drawToolInteractionOverlay(
  context: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  scale: number,
  snapshot: OverworldView,
  terrain: TerrainArray,
  renderedPosition: { readonly x: number; readonly y: number },
): void {
  if (predicted === null) return;
  const itemKind = selectedItem(snapshot);
  const toolDefinition = runtimeToolDefinition(snapshot.content.registry, itemKind);
  if (toolDefinition === null) return;
  const swingTool = toolUsesForwardSwing(toolDefinition);
  const reachFixed = resourceToolReachFixed(toolDefinition);
  const origin = swingTool ? playerInteractionOrigin(renderedPosition)
    : tileToolInteractionOrigin(toolDefinition, renderedPosition);
  const facing = liveEquippedItemFacing(snapshot, itemKind, predicted.facing, cursorFacing());
  const vector = directionUnitVector(facing);
  const forwardOffset = resourceToolForwardOffsetFixed(toolDefinition);
  const centerX = origin.x + vector[0] * forwardOffset;
  const centerY = origin.y + vector[1] * forwardOffset;
  const projection = terrainProjectedDepthAtFoot(
    terrain,
    centerX / FIXED_UNITS_PER_PIXEL,
    toolDefinition.specialization === 'farming'
      ? terrainContactWorldYForPlayer(renderedPosition.y / FIXED_UNITS_PER_PIXEL)
      : centerY / FIXED_UNITS_PER_PIXEL,
  );
  const x = (centerX / FIXED_UNITS_PER_PIXEL - cameraX) * scale;
  const y = (centerY / FIXED_UNITS_PER_PIXEL - projection - cameraY) * scale;
  const radius = reachFixed / FIXED_UNITS_PER_PIXEL * scale;
  context.save();
  context.fillStyle = '#d77bff18';
  context.strokeStyle = '#e6a3ffdd';
  context.lineWidth = Math.max(1, scale);
  context.setLineDash([Math.max(2, 3 * scale), Math.max(1, 2 * scale)]);
  context.beginPath();
  context.arc(Math.round(x), Math.round(y), radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = '#f3c5ff';
  context.fillRect(Math.round(x) - 2, Math.round(y), 5, 1);
  context.fillRect(Math.round(x), Math.round(y) - 2, 1, 5);
  const target = swingTool ? targetResource(snapshot) : null;
  if (target !== null) {
    const bounds = survivalResourceObstacle(
      target.kind, target.tileX, target.tileY, snapshot.content.registry,
    );
    const left = (bounds.left / FIXED_UNITS_PER_PIXEL - cameraX) * scale;
    const targetProjection = terrainProjectedDepthAtFoot(
      terrain,
      (bounds.left + bounds.right + 1) / 2 / FIXED_UNITS_PER_PIXEL,
      bounds.bottom / FIXED_UNITS_PER_PIXEL,
    );
    const top = (bounds.top / FIXED_UNITS_PER_PIXEL - targetProjection - cameraY) * scale;
    const width = (bounds.right - bounds.left + 1) / FIXED_UNITS_PER_PIXEL * scale;
    const height = (bounds.bottom - bounds.top + 1) / FIXED_UNITS_PER_PIXEL * scale;
    context.fillStyle = '#fff36a55';
    context.strokeStyle = '#fff36a';
    context.lineWidth = Math.max(1, scale);
    context.fillRect(Math.round(left), Math.round(top), Math.ceil(width), Math.ceil(height));
    context.strokeRect(Math.round(left), Math.round(top), Math.ceil(width), Math.ceil(height));
  }
  context.restore();
}

function drawCollisionOverlay(
  context: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
  terrain: TerrainArray,
  activeElevation: number,
  showEntityObstacles: boolean,
): void {
  const planeProjection = (activeElevation - terrainBaseDatum(terrain))
    * terrainVisualProjectionRowsPerLevel(terrain) * 16;
  const bounds = terrainTileBounds(terrain);
  const minX = Math.max(bounds.minX, Math.floor(cameraX / 16));
  const minY = Math.max(bounds.minY, Math.floor((cameraY + planeProjection) / 16));
  const maxX = Math.min(bounds.maxX, Math.ceil((cameraX + viewportWidth / scale) / 16));
  const maxY = Math.min(
    bounds.maxY,
    Math.ceil((cameraY + viewportHeight / scale + planeProjection) / 16),
  );
  for (let tileY = minY; tileY <= maxY; tileY += 1) for (let tileX = minX; tileX <= maxX; tileX += 1) {
    const cell = terrainPlaneCollisionCellAt(terrain, tileX, tileY, activeElevation);
    // Projected terrain intentionally lets a lower-plane actor occupy some
    // logical coordinates owned by the plateau above (the walk-behind band).
    // Show the mask consumed by movement, not every different-height cell.
    const blocked = collisionTileIsBlockedAtPlane(worldCollision, tileX, tileY, activeElevation);
    const screenX = Math.round((tileX * 16 - cameraX) * scale);
    const screenY = Math.round((tileY * 16 - planeProjection - cameraY) * scale);
    if (blocked || cell === 'transition') {
      context.fillStyle = blocked ? '#ff335588' : '#38f6ff77';
      context.fillRect(screenX, screenY, 16 * scale, 16 * scale);
    }
    context.strokeStyle = blocked ? '#ff7588cc' : cell === 'transition' ? '#76fbffff' : '#ffffff24';
    context.lineWidth = 1;
    context.strokeRect(screenX, screenY, 16 * scale, 16 * scale);
  }
  for (const obstacle of showEntityObstacles ? worldCollision.obstacles ?? [] : []) {
    const left = obstacle.left / FIXED_UNITS_PER_PIXEL;
    const top = obstacle.top / FIXED_UNITS_PER_PIXEL;
    const width = (obstacle.right - obstacle.left + 1) / FIXED_UNITS_PER_PIXEL;
    const height = (obstacle.bottom - obstacle.top + 1) / FIXED_UNITS_PER_PIXEL;
    if (terrainElevationAtWorldFoot(terrain, left + width / 2, top + height) !== activeElevation) continue;
    const projection = terrainProjectedDepthAtFoot(
      terrain,
      left + width / 2,
      top + height,
    );
    context.fillStyle = '#ff9d2377';
    context.strokeStyle = '#ffbf57';
    context.fillRect(
      Math.round((left - cameraX) * scale),
      Math.round((top - projection - cameraY) * scale),
      Math.ceil(width * scale),
      Math.ceil(height * scale),
    );
    context.strokeRect(
      Math.round((left - cameraX) * scale),
      Math.round((top - projection - cameraY) * scale),
      Math.ceil(width * scale),
      Math.ceil(height * scale),
    );
  }
  context.save();
  const label = `Height ${activeElevation}`;
  const labelScale = Math.max(1, Math.round(scale));
  context.fillStyle = '#07120ddd';
  context.fillRect(4, 4, Math.max(96, measurePixelText(label, labelScale, art.ui.font) + 8), 7 * labelScale + 4);
  drawPixelText(context, art.ui, label, 8, 6, { color: '#f6f0d8', scale: labelScale });
  context.restore();
}

function currentFurniture() {
  return [...latestSnapshot.placeables].filter(row => row.spaceId === activeSpaceDefinition.spaceId)
    .flatMap(row => { const item = hearthFurniturePlacementFromRow(
      latestSnapshot.content.registry, row,
    ); return item ? [item] : []; });
}

function furniturePreviewAt(tile: { tileX: number; tileY: number }, itemKind: string, movingId?: string) {
  const quantity = movingId !== undefined ? 1 : bagAndHotbarRows(latestSnapshot).filter(row => row.itemKind === itemKind)
    .reduce((sum, row) => sum + row.quantity, 0);
  const position = predicted?.position ?? { x: 0, y: 0 };
  const occupants = [...latestSnapshot.players].filter(row => row.spaceId === activeSpaceDefinition.spaceId);
  const canBuild = canUseHomesteadBuildMode(latestSnapshot);
  const key = `${latestSnapshot.content.registry.contentHash}:${network.resourceRevision}:${canBuild}:${tile.tileX},${tile.tileY}:${itemKind}:${movingId ?? ''}:${quantity}:${position.x},${position.y}:`
    + occupants.map(row => `${row.x},${row.y}`).join(';');
  if (furniturePreviewCache?.collision === furnitureCollision && furniturePreviewCache.key === key) return furniturePreviewCache.value;
  const corrupt = [...latestSnapshot.placeables].some(row => row.spaceId === activeSpaceDefinition.spaceId && row.carriedBy === undefined
    && hearthFurnitureShapeForPlaceable(latestSnapshot.content.registry, row) !== null
    && !objectPresentations.resolve(latestSnapshot.content, row).stateJsonValid);
  let value = corrupt ? { candidate: null, failure: 'Furniture state needs repair' } : furnishingPreview(latestSnapshot.content.registry, {
    canBuild, collision: furnitureCollision, existing: currentFurniture(),
    reserved: residenceReservedTiles(activeSpaceDefinition.residenceExpansionRank),
    exit: RESIDENCE_EXIT_TILE, occupants,
  }, position, itemKind, tile.tileX, tile.tileY, quantity, movingId);
  if(value.candidate!==null && value.failure===null && activeSpaceDefinition.residenceArchitectureJson!==undefined) {
    const state=parseHearthArchitectureState(activeSpaceDefinition.residenceArchitectureJson);
    const rank=activeSpaceDefinition.residenceExpansionRank??0;
    const checked=state===null?null:composeHearthArchitecture(rank,{...furnitureCollision,
      blocked:cellFlagsWhere(furnitureCollision.width*furnitureCollision.height,i=>
        !residencePlayableTile(i%furnitureCollision.width,Math.floor(i/furnitureCollision.width),rank)),
      obstacles:[...(furnitureCollision.obstacles??[]), ...[...currentFurniture().filter(item=>item.id!==movingId),value.candidate]
        .flatMap(item=>{const obstacle=hearthFurnitureObstacle(item);return obstacle?[obstacle]:[];})],
    },state.cells);
    if(state!==null&&hearthDoorwayWallAttachmentFailure(state.cells,[value.candidate])!==null)value={...value,failure:'Doorway support needs clear wall space'};
    if(checked===null || checked.failure!==null)value={...value,failure:checked===null?'Construction state needs repair':'Keep the doorway and its approach clear'};
  }
  furniturePreviewCache = { collision: furnitureCollision, key, value };
  return value;
}

function computeConstructionPreviewAt(tile:{tileX:number;tileY:number}) {
  const state=parseHearthArchitectureState(activeSpaceDefinition.residenceArchitectureJson??EMPTY_HEARTH_ARCHITECTURE_JSON);
  const tool=homesteadBuildPalette.constructionTool;
  if(state===null||tool===null)return {failure:'Construction state needs repair',footprint:[tile]} as const;
  const footprint=hearthConstructionToolFootprint(state,tool,tile.tileX,tile.tileY);
  const intent=hearthConstructionToolEdits(state,tool,tile.tileX,tile.tileY);
  if(intent.failure!==null)return {...intent,footprint};
  const rank=activeSpaceDefinition.residenceExpansionRank??0;
  const plan=planHearthArchitectureEdits(latestSnapshot.content.registry,{rank,state,expectedRevision:state.revision,edits:intent.edits,
    context:{canBuild:canUseHomesteadBuildMode(latestSnapshot),existing:currentFurniture(),occupants:[],
      collision:{...furnitureCollision,blocked:cellFlagsWhere(furnitureCollision.width*furnitureCollision.height,i=>
        !residencePlayableTile(i%furnitureCollision.width,Math.floor(i/furnitureCollision.width),rank))}},
  });
  if(plan.failure!==null)return {...plan,failure:plan.failure==='doorway_support_occupied'?'Doorway support needs clear wall space':plan.failure,footprint};
  const materials=Object.entries(plan.materialDelta).map(([item,count])=>`${count>0?'Return':'Use'} ${Math.abs(count)} ${liveItemDefinition(latestSnapshot,item)?.displayName??sentenceCase(item)}`);
  return {failure:null,edits:intent.edits,revision:state.revision,materials,footprint};
}

let constructionProposal:{scope:string;tool:NonNullable<typeof homesteadBuildPalette.constructionTool>;tile:{tileX:number;tileY:number};
  preview:Extract<ReturnType<typeof computeConstructionPreviewAt>,{failure:null}>}|null=null;
function constructionScope():string{return `${latestSnapshot.identityHex}:${network.sessionGeneration}:${activeSpaceDefinition.spaceId}`;}
function applyConstructionProposal():void {
  const proposal=constructionProposal;
  if(proposal===null||constructionRequests.pending)return;
  const preview=computeConstructionPreviewAt(proposal.tile);
  if(proposal.scope!==constructionScope()||proposal.tool!==homesteadBuildPalette.constructionTool||preview.failure!==null
    ||preview.revision!==proposal.preview.revision||JSON.stringify(preview.edits)!==JSON.stringify(proposal.preview.edits)){
    constructionProposal=null;setToast('Construction changed — select the tile again','failure',150);return;
  }
  constructionRequests.sync(proposal.scope,preview.revision);
  const request=constructionRequests.begin();
  if(request!==null)void network.editResidenceArchitecture(request.revision,preview.edits).catch(error=>{
    if(constructionRequests.fail(request.token)){constructionProposal=null;setToast(sentenceCase(String(error)),'failure',180);}
  });
}

let constructionPreviewCache:{collision:CollisionMap;key:string;value:ReturnType<typeof computeConstructionPreviewAt>}|null=null;
function constructionPreviewAt(tile:{tileX:number;tileY:number}) {
  const key=`${activeSpaceDefinition.spaceId}:${activeSpaceDefinition.residenceExpansionRank}:${activeSpaceDefinition.residenceArchitectureJson}:${network.resourceRevision}:${latestSnapshot.content.registry.contentHash}:${canUseHomesteadBuildMode(latestSnapshot)}:${homesteadBuildPalette.constructionTool}:${tile.tileX},${tile.tileY}`;
  if(constructionPreviewCache?.collision===furnitureCollision&&constructionPreviewCache.key===key)return constructionPreviewCache.value;
  const value=computeConstructionPreviewAt(tile);
  constructionPreviewCache={collision:furnitureCollision,key,value};return value;
}

/** The furniture in the player's hand, and whether this is a home it can go in. Null while riding or carrying something. */
function heldFurniture(snapshot: OverworldView) {
  const itemKind = selectedItem(snapshot);
  if (homesteadBuildMode || itemKind === null || hearthFurnitureDefinition(snapshot.content.registry, itemKind) === null
    || localMount(snapshot) !== null || carriedCombatTarget(snapshot) !== null || carriedChest(snapshot) !== null
    || carriedPlaceable(snapshot) !== null) return null;
  return { itemKind, place: furniturePlacementPlace({ generator: activeSpaceDefinition.generator, canBuild: canUseHomesteadBuildMode(snapshot), registry: snapshot.content.registry }) };
}

/** Same check and same request as clicking a tile in furnish mode. */
function placeFurnitureAt(tile: { tileX: number; tileY: number }, itemKind: string): void {
  const preview = furniturePreviewAt(tile, itemKind);
  if (preview.failure !== null || !preview.candidate) setToast(preview.failure ?? 'Choose furniture', 'failure', 120);
  else showResult(network.placeHearthFurniture(itemKind, tile.tileX, tile.tileY,
    preview.candidate.supportId === undefined ? undefined : BigInt(preview.candidate.supportId)), 'Furniture placed');
}

function drawHeldFurniturePreview(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number): void {
  const held = heldFurniture(latestSnapshot);
  const tile = held?.place === 'ready' ? targetInteractionTile() : null;
  if (held === null || tile === null) return;
  const preview = furniturePreviewAt(tile, held.itemKind);
  drawFurnitureFootprint(context, preview.candidate ? hearthFurnitureCells(preview.candidate) : [tile], preview.failure === null,
    { candidate: preview.candidate, itemKind: held.itemKind }, cameraX, cameraY, scale);
}

/** Tinted cells, and the piece itself when one is being placed. `valid` is null for an existing piece that can be picked up. */
function drawFurnitureFootprint(context: CanvasRenderingContext2D, cells: readonly { tileX: number; tileY: number }[], valid: boolean | null,
  ghost: { candidate: ReturnType<typeof furnishingPreview>['candidate']; itemKind: string } | null, cameraX: number, cameraY: number, scale: number): void {
  context.save();
  for (const cell of cells) {
    const x = Math.round((cell.tileX * 16 - cameraX) * scale), y = Math.round((cell.tileY * 16 - cameraY) * scale);
    context.fillStyle = valid === null ? 'rgba(220,180,70,0.3)' : valid ? 'rgba(92,199,102,0.3)' : 'rgba(190,48,61,0.4)';
    context.fillRect(x, y, 16 * scale, 16 * scale);
    context.strokeStyle = valid === null ? '#edcb79' : valid ? '#9df38c' : '#ff6671';
    context.strokeRect(x, y, 16 * scale, 16 * scale);
  }
  if (ghost?.candidate) {
    const definition = placeableObjectDefinition(latestSnapshot.content.registry, ghost.itemKind);
    const sprite = definition ? objectPresentations.resolve(latestSnapshot.content, { id: 0n, kind: ghost.itemKind,
      definitionId: definition.id, stateJson: '{}', lit: true, open: false }).sprite : null;
    const anchor = hearthFurniturePresentationAnchor(ghost.candidate, currentFurniture());
    if (sprite?.asset && anchor) {
      context.globalAlpha = valid ? .65 : .35;
      drawAuthoredOverworldObject(context, sprite.asset, sprite.animation, 0, anchor.x, anchor.y, cameraX, cameraY, scale, sprite.scale);
    }
  }
  context.restore();
}

function drawFurniturePreview(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number): void {
  const tile = constructionProposal?.tile??hoveredInteractionTile;
  if (tile === null) { furnishingStatus = undefined; constructionStatus=undefined; return; }
  if(homesteadBuildPalette.constructionTool!==null){
    const preview=constructionProposal?.preview??constructionPreviewAt(tile);
    constructionStatus={footprint:preview.footprint.length,materials:preview.failure===null?preview.materials:[],
      notice:constructionRequests.pending?'Waiting for server':preview.failure!==null?sentenceCase(preview.failure):constructionProposal?'Reach, space and bags checked on apply':buildGuidance(touchControls.available).review};
    furnishingStatus=undefined;
    context.save();
    context.fillStyle=preview.failure===null?'rgba(220,180,70,0.3)':'rgba(190,48,61,0.4)';
    context.strokeStyle=preview.failure===null?'#edcb79':'#ff6671';
    for(const cell of preview.footprint){
      const x=Math.round((cell.tileX*16-cameraX)*scale),y=Math.round((cell.tileY*16-cameraY)*scale);
      context.fillRect(x,y,16*scale,16*scale);context.strokeRect(x,y,16*scale,16*scale);
    }
    context.restore();return;
  }
  const selection = homesteadBuildPalette.selection;
  const moving = selection.kind === 'move' ? furnitureMoves.selected : null;
  const preview = selection.kind === 'place' ? furniturePreviewAt(tile, selection.itemKind)
    : moving ? furniturePreviewAt(tile, moving.kind, moving.id.toString()) : null;
  const picked = selection.kind === 'remove' || (selection.kind === 'move' && !moving)
    ? furnitureAtTile(currentFurniture(), tile.tileX, tile.tileY) : null;
  const item = preview?.candidate ?? picked;
  const pickupFailure = picked ? furniturePickupFailure(picked, currentFurniture(), predicted?.position ?? { x: 0, y: 0 },
    furnitureCollision, latestSnapshot.activePlaceable?.id.toString() === picked.id) : 'Select furniture to pick up';
  furnishingStatus = furnitureMoves.pending ? 'Waiting for server' : preview?.failure ?? (preview ? undefined : pickupFailure
    ?? (selection.kind === 'move' ? 'Select furniture to move' : buildGuidance(touchControls.available).pickup));
  const valid = preview ? preview.failure === null : picked === null || pickupFailure !== null ? false : null;
  const previewItemKind = selection.kind === 'place' ? selection.itemKind : moving?.kind;
  drawFurnitureFootprint(context, item ? hearthFurnitureCells(item) : [tile], valid,
    preview && previewItemKind ? { candidate: preview.candidate, itemKind: previewItemKind } : null, cameraX, cameraY, scale);
}

let farmPalette: { readonly plain: typeof homesteadPaletteEntries; readonly entries: typeof homesteadPaletteEntries } | null = null;
/** On the land of the island the build menu has stairs for its cliffs as well. */
function farmPaletteEntries(): typeof homesteadPaletteEntries {
  if (farmPalette?.plain !== homesteadPaletteEntries) farmPalette = { plain: homesteadPaletteEntries, entries: [...FARM_STAIR_ENTRIES, ...homesteadPaletteEntries] };
  return farmPalette.entries;
}
function paletteCounts(snapshot: OverworldView): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const row of bagAndHotbarRows(snapshot)) if (row.itemKind !== 'empty' && row.quantity > 0) counts[row.itemKind] = (counts[row.itemKind] ?? 0) + row.quantity;
  return onFarmLand() ? { ...counts, ...farmStairCounts(counts) } : counts;
}
/** The stair that a click would build now; null while something else is chosen. */
function farmStairPreviewNow() {
  const selection = homesteadBuildPalette.selection, kind = selection.kind === 'place' ? farmStairOfEntry(selection.itemKind) : null, farm = kind === null ? null : farmSpaceNow();
  return kind === null || farm === null || hoveredInteractionTile === null ? null : farmStairPreview(farm, kind, hoveredInteractionTile, predicted?.facing ?? 'up', activeSpaceDefinition.homesteadTent ?? null);
}

/** The stair an owner built on this tile. */
function farmStairAtTile(tile: { readonly tileX: number; readonly tileY: number }) {
  const farm = farmSpaceNow();
  return farm === null ? null : farmStairOver(farm, farmStairsOf(network.farmStairs(activeSpaceDefinition.spaceId)), tile);
}

function drawHomesteadBuildGrid(
  context: CanvasRenderingContext2D,
  cameraX: number,
  cameraY: number,
  scale: number,
): void {
  if (activeSpaceDefinition.generator === 'residence') {
    drawFurniturePreview(context, cameraX, cameraY, scale);
    return;
  }
  const bounds = homesteadPlotBounds(activeSpaceDefinition.sizeTiles), farm = farmSpaceNow();
  const left = (bounds.minimumX * 16 - cameraX) * scale;
  const top = (bounds.minimumY * 16 - cameraY) * scale;
  const right = ((bounds.maximumX + 1) * 16 - cameraX) * scale;
  const bottom = ((bounds.maximumY + 1) * 16 - cameraY) * scale;
  /** On a farm with hills every tile lies at its own height. */
  const lift = (tileX: number, tileY: number): number => farm === null ? 0 : terrainProjectedDepthAtFoot(farm.terrain, tileX * 16 + 8, (tileY + 1) * 16);
  context.save();
  if (farm !== null) drawFarmBuildGrid(context, farm, lift, cameraX, cameraY, scale);
  else {
  context.fillStyle = 'rgba(255, 225, 137, 0.055)';
  context.fillRect(left, top, right - left, bottom - top);
  context.strokeStyle = 'rgba(255, 241, 184, 0.22)';
  context.lineWidth = 1;
  context.beginPath();
  for (let tileX = bounds.minimumX; tileX <= bounds.maximumX + 1; tileX += 1) {
    const x = Math.round((tileX * 16 - cameraX) * scale) + 0.5;
    context.moveTo(x, top);
    context.lineTo(x, bottom);
  }
  for (let tileY = bounds.minimumY; tileY <= bounds.maximumY + 1; tileY += 1) {
    const y = Math.round((tileY * 16 - cameraY) * scale) + 0.5;
    context.moveTo(left, y);
    context.lineTo(right, y);
  }
  context.stroke();
  context.strokeStyle = 'rgba(255, 211, 105, 0.9)';
  context.lineWidth = Math.max(1, scale);
  context.strokeRect(left, top, right - left, bottom - top);
  }
  const stair = farmStairPreviewNow();
  if (stair !== null) drawFarmStairPreview(context, stair, lift, cameraX, cameraY, scale);
  const tile = hoveredInteractionTile;
  if (tile !== null && stair === null) {
    const selection = homesteadBuildPalette.selection;
    const door = activeSpaceDefinition.homesteadTent ?? HOMESTEAD_TENT_TILE, tent = homesteadTentFootprint(door.tileX, door.tileY, true);
    const selectedBuild = selection.kind === 'place'
      ? runtimeHomesteadBuildDefinition(latestSnapshot.content.registry, selection.itemKind)
      : null;
    const previewTiles = selectedBuild === null
      ? [tile]
      : homesteadBuildFootprintTiles(selectedBuild, tile.tileX, tile.tileY);
    const existing = latestSnapshot.placeables.find((placeable) => {
      if (placeable.carriedBy !== undefined) return false;
      const build = runtimeHomesteadBuildDefinition(latestSnapshot.content.registry, placeable);
      return homesteadBuildFootprintTiles(
        build ?? { footprint: { width: 1, height: 1 } },
        placeable.tileX,
        placeable.tileY,
      ).some((footprintTile) => footprintTile.tileX === tile.tileX && footprintTile.tileY === tile.tileY);
    });
    const valid = selection.kind === 'remove'
      ? existing !== undefined || farmStairAtTile(tile) !== null
      : previewTiles.every((previewTile) => {
        const residenceBlocked = previewTile.tileX >= tent.minX && previewTile.tileX <= tent.maxX
          && previewTile.tileY >= tent.minY && previewTile.tileY <= tent.maxY;
        return homesteadPlayableTile(previewTile.tileX, previewTile.tileY, activeSpaceDefinition.sizeTiles)
          && !residenceBlocked
          && latestSnapshot.soil.get(farmSoilKey(
            previewTile.tileX,
            previewTile.tileY,
            activeSpaceDefinition.spaceId,
          )) === undefined
          && !placementTileBlocked(latestSnapshot, previewTile);
      });
    for (const previewTile of previewTiles) {
      const tileLeft = Math.round((previewTile.tileX * 16 - cameraX) * scale);
      const tileTop = Math.round((previewTile.tileY * 16 - lift(previewTile.tileX, previewTile.tileY) - cameraY) * scale);
      context.fillStyle = valid ? 'rgba(92, 199, 102, 0.38)' : 'rgba(190, 48, 61, 0.44)';
      context.fillRect(tileLeft, tileTop, 16 * scale, 16 * scale);
      context.strokeStyle = valid ? '#9df38c' : '#ff6671';
      context.lineWidth = Math.max(1, scale);
      context.strokeRect(tileLeft, tileTop, 16 * scale, 16 * scale);
    }
    if (selection.kind === 'place') {
      context.save();
      context.globalAlpha = valid ? 0.62 : 0.42;
      context.filter = valid ? 'brightness(1.15)' : 'grayscale(0.7) sepia(1) hue-rotate(315deg) saturate(3)';
      drawOverworldPlaceable(
        context,
        art,
        selection.itemKind,
        false,
        0,
        0,
        tile.tileX * 16 + 8,
        (tile.tileY + 1) * 16 - lift(tile.tileX, tile.tileY),
        cameraX,
        cameraY,
        scale,
        true,
      );
      context.restore();
    }
  }
  context.restore();
}

const CELLAR_ORE_PREVIEW_COLORS: Readonly<Record<string, string>> = {
  ore_iron: '#b9c1c8aa',
  ore_copper: '#e58b55aa',
  ore_gold: '#ffd35cbb',
  ore_emerald: '#55d889bb',
  ore_sapphire: '#5999f0bb',
  ore_topaz: '#e8a94fbb',
  ore_ruby: '#e4525fbb',
  ore_amethyst: '#b576e8bb',
};

function developerOrePreviewEnabled(snapshot: OverworldView): boolean {
  return cellarOrePreview && canAdministerWorld(snapshot.membership?.role)
    && activeSpaceDefinition.generator === 'cellar';
}

function drawCellarOreVeinPreview(
  context: CanvasRenderingContext2D,
  terrain: TerrainArray,
  seed: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (!developerOrePreviewEnabled(latestSnapshot)) return 0;
  const bounds = terrainTileBounds(terrain);
  const minimumX = Math.max(bounds.minX + 1, Math.floor(cameraX / 16) - 1);
  const minimumY = Math.max(bounds.minY + 1, Math.floor(cameraY / 16) - 1);
  const maximumX = Math.min(bounds.maxX - 1, Math.ceil((cameraX + viewportWidth / scale) / 16) + 1);
  const maximumY = Math.min(bounds.maxY - 1, Math.ceil((cameraY + viewportHeight / scale) / 16) + 1);
  let count = 0;
  context.save();
  for (let tileY = minimumY; tileY <= maximumY; tileY += 1) {
    for (let tileX = minimumX; tileX <= maximumX; tileX += 1) {
      if (!terrain.blocked[terrainIndexAt(terrain, tileX, tileY)]) continue;
      const kind = cellarOreKindAt(seed, activeSpaceDefinition.spaceId, tileX, tileY);
      if (kind === null) continue;
      context.fillStyle = CELLAR_ORE_PREVIEW_COLORS[kind] ?? '#ffffff99';
      context.fillRect(
        Math.round((tileX * 16 - cameraX) * scale),
        Math.round((tileY * 16 - cameraY) * scale),
        Math.max(1, Math.round(16 * scale)),
        Math.max(1, Math.round(16 * scale)),
      );
      count += 1;
    }
  }
  context.restore();
  return count > 0 ? 1 : 0;
}

function drawDetectedBuriedOre(
  context: CanvasRenderingContext2D,
  snapshot: OverworldView,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (developerOrePreviewEnabled(snapshot)) return 0;
  const ores = resourcePerceptionForSnapshot(snapshot).buriedOre;
  let count = 0;
  context.save();
  for (const ore of ores) {
    const x = (ore.tileX * 16 - cameraX) * scale;
    const y = (ore.tileY * 16 - cameraY) * scale;
    if (x + 16 * scale < 0 || y + 16 * scale < 0 || x >= viewportWidth || y >= viewportHeight) continue;
    context.fillStyle = ore.identified ? CELLAR_ORE_PREVIEW_COLORS[ore.oreKind] ?? '#969696aa' : '#969696aa';
    context.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(16 * scale)), Math.max(1, Math.round(16 * scale)));
    count += 1;
  }
  context.restore();
  return count > 0 ? 1 : 0;
}

/** What decides how much light there is to work out: the zoom, the space, sixteen tiles of way and the hour. */
function lightingPlace(): string {
  const { x, y } = predicted?.position ?? { x: 0, y: 0 }, part = 16 * TILE_SIZE_FIXED;
  const hour = Math.floor(lightingPreview?.clockHours ?? clockMinutesAtDayProgress(authorityDayProgress(calendarTickForSnapshot(latestSnapshot))) / 60);
  return `${worldZoom} ${observedSpaceId} ${Math.floor(x / part)},${Math.floor(y / part)} ${hour}`;
}
function render(alpha = 1): void {
  try {
    renderWithGameplayLightingFallback(alpha, renderFrame, () => lightingEffectsDisabled,
      (reason) => { lightingFailure = reason; });
  } finally { frameReady = undefined; }
}

/** Shoulder buttons page an open window's inventory (Uncapped Storage step 2). */
const gamepadPaging = new GamepadPaging();

function renderFrame(alpha = 1): void {
  // Keep the last world pass while the character is out of play. In particular, waiting
  // for a newly committed terrain window must never prevent the editor reading its head.
  const atDesk = developerMode?.active === true;
  // The game draws its own pointer and the desk does not: there the one of the system shows.
  canvas.classList.toggle('developer-desk', atDesk);
  if (atDesk) {
    const scale = currentUiScale(), covered = developerMode.covers;
    const width = renderer.cssWidth / scale, height = renderer.cssHeight / scale, now = performance.now();
    if (developerMode.needsDraw?.(width, height, scale, now) === false) return;
    // The last picture of the world stays until the desk is there. After that nothing of it is drawn.
    if (!covered) renderer.compositeWorld();
    const context = renderer.beginUi(scale);
    if (covered) { context.fillStyle = '#202826'; context.fillRect(0, 0, Math.ceil(width), Math.ceil(height)); }
    try { developerMode.draw(context, width, height, scale, now); }
    finally { renderer.endUi(); }
    return;
  }
  gamepadPaging.poll(overworldUi.openWindow !== null || tradeUi.active || npcInteractionUi.active);
  resetTopsideMapResolution();
  const renderStarted = performance.now();
  let renderItems = 0;
  let snapshot = latestSnapshot;
  if (touchControlsBlocked() || industry.targeting) spellCaster.disarm();
  const showDonation = touchControls.available && canDonateApples();
  const previousQuality = lightingQuality.effective;
  if (lightingRecovery.due(lightingFailure ?? atlasPresentation.failure, previousQuality, lightingPlace(), renderStarted)) { lightingFailure = null; atlasPresentation.reset(); }
  atlasPresentation.prepare(lightingQuality, lightingModel, lightingFailure, () => prewarmDynamicLightingStep(snapshot));
  const frameLightingModel = atlasPresentation.model;
  lightingEffectsDisabled = lightingQuality.effective === 'basic';
  if (previousQuality !== lightingQuality.effective || atlasPresentation.modelChanged) {
    if (renderDiagnostics.enabled) renderDiagnostics.reset();
    if (lightingEffectsDisabled) {
      releaseDynamicLighting();
      for (const stage of ['lightingBoundsResize', 'lightingOcclusionRaster', 'lightingSolve', 'lightingMerge', 'lightingUpload', 'lightingReceiver', 'lightingComposite'] as const) renderMetrics.resetStage(stage);
    } else {
      refreshLightOcclusion(snapshot);
    }
  }
  const dynamicLighting = !lightingEffectsDisabled;
  const seasonalDynamic = dynamicLighting && frameLightingModel === 'unified';
  const predictedPosition = predicted?.position;
  const renderedLocalBase = predictedPosition === undefined
    ? null
    : interpolateFixedPosition(previousPredicted?.position ?? predictedPosition, predictedPosition, alpha);
  const renderedLocal = renderedLocalBase === null ? null : presentationCorrection.apply(renderedLocalBase, alpha);
  const localAuthority = snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex);
  readClocks(snapshot);
  const law = snapshot.connected ? network.ownTownLaw() : undefined;
  const escort = law?.ledAtMicros ? escortScreen(law.ledAtMicros, law.ledToCell, BigInt(Date.now()) * 1_000n) : null;
  // The move is already complete on the server. Fade the last world pass out before drawing the destination.
  if (worldArtSettled && !snapshot.ownScene && escort?.cover && !escort.cover.leaves && escort.cover.level < 1) {
    sceneStage.update(null, { tick: renderTickClock.renderTick, spaceId: activeSpaceDefinition.spaceId, calm: true, escort });
    renderer.compositeWorld();
    const context = renderer.beginUi(1), { width, height } = context.canvas;
    const screen = sceneStage.screenState(width, height, (x, y) => ({ x, y }));
    if (screen) sceneScreenPainter.draw(context, { x: 0, y: 0, width, height }, 1, screen);
    renderer.endUi();
    return;
  }
  const loadingStage = currentWorldLoadingStage();
  setLoadingScreenStage(loadingStage);
  if (loadingStage.ready !== true || !network.gameplayReady) {
    industry.clear();
    worldWholeSince = null;
    // S4f: while movement waits for terrain (a topside arrival in chunk mode `on`), the chunk
    // pin follows the player, not the last camera, so the spawn ring can load.
    const readinessNow = spawnReadiness.status(renderStarted);
    const terrainWait: false | 'terrain' | 'world-updating' = readinessNow.ready ? false
      : readinessNow.reason === 'world_updating' ? 'world-updating' : 'terrain';
    // Static world S6: no fallback, so a topside without a serving chunk runtime retries.
    if (terrainWait === 'world-updating') network.retryChunkRuntimeEvery(renderStarted, 5_000);
    if (terrainWait && localAuthority !== undefined && groundSpaceOf(localAuthority.spaceId, activeSpaceDefinition, hasPublishedGround) !== null) {
      const tileX = Math.floor(localAuthority.x / TILE_SIZE_FIXED), tileY = Math.floor(localAuthority.y / TILE_SIZE_FIXED);
      worldSource.setView({ minX: tileX, minY: tileY, maxX: tileX, maxY: tileY });
      // The served window keeps catching up with arrived chunks while nothing is drawn.
      worldSource.advance(snapshot.content.registry);
      worldSource.window(snapshot.content.registry);
    }
    const viewport = hudViewportCss();
    const uiScale = currentUiScale();
    overworldUi.setPwaUpdateStatus(pwaClient.status, {
      width: viewport.width / uiScale, height: viewport.height / uiScale,
    });
    canvas.classList.add('update-prompt-active');
    dismissLoadingScreen();
    if (overworldUi.blockingUpdatePromptVisible) {
      if (worldArtSettled) worldGate.close();
      else worldGate.loading(loadingStage);
      worldUpdateOverlay.draw(renderer, overworldUi, { scale: uiScale, left: safeAreaInsets.left, top: safeAreaInsets.top }, worldArtSettled);
    } else {
      worldUpdateOverlay.reset();
      const now = performance.now();
      worldGapStartedAt ??= now;
      const gap = worldGapPresentation(
        // Until the first whole picture nobody has seen the world, so the camp stays up.
        connectionRecoveryState(), worldArtSettled, loadingStage.error === true, worldGapStartedAt, now,
        WORLD_GAP_GRACE_MS, terrainWait,
      );
      lastFramePresentation = gap.kind;
      const crossing = terrainWait === 'terrain' && (gap.kind === 'resyncing' || gap.kind === 'retained-world') ? travel.crossing(now, snapshot.identityHex) : undefined;
      const entering = terrainWait === 'terrain' && onFarmLand() && now - worldGapStartedAt < FARM_ENTRY_FADE_MS && (gap.kind === 'resyncing' || gap.kind === 'retained-world');
      if (entering) { worldGate.close(); renderer.compositeWorld(); drawEntryFade(renderer.beginUi(1), renderer.cssWidth, renderer.cssHeight, Math.min(1, (now - worldGapStartedAt) / 200)); renderer.endUi(); }
      else if (crossing !== undefined) { worldGate.close(); renderer.compositeWorld(); drawTravelVeil(renderer.beginUi(1), renderer.cssWidth, renderer.cssHeight, crossing); renderer.endUi(); }
      else if (gap.kind === 'initial-loading') worldGate.loading(loadingStage);
      else if (gap.kind === 'recovery') { sceneStage.update(null, { tick: 0, spaceId: 0, calm: true }); worldGate.recovery(gap.state, network.recoveryWait); }
      else if (gap.kind === 'resyncing') worldGate.note(gap.reason);
      else { worldGate.close(); renderer.compositeWorld(); }
    }
    const submittedAt = performance.now();
    renderMetrics.record(submittedAt - renderStarted, 0);
    renderMetrics.recordRenderSubmit(submittedAt);
    return;
  }
  worldUpdateOverlay.reset();
  dismissLoadingScreen();
  worldGate.close();
  worldTookOver();
  worldGapStartedAt = null;
  lastFramePresentation = 'playing';
  const standInsBeforeFrame = lazyArtStandInReads();
  const localJumpState = snapshot.identityHex === null ? undefined : snapshot.playerJumps.get(snapshot.identityHex);
  const cameraJump = localAuthority === undefined ? null : playerJumpPose(renderTerrainFor(snapshot), localJumpState, localAuthority, renderTickClock.renderTick, deckView(renderTerrainFor(snapshot), worldCollision.decks)?.terrain);
  // The first picture of an arrival comes before the tick that sets the predicted place. It has to look at the place the
  // world gives: the look chooses which land is kept, and a look elsewhere sent the land of the arrival away again.
  const standing = renderedLocal ?? localAuthority;
  const ownX = (cameraJump?.x ?? standing?.x ?? 96 * TILE_SIZE_FIXED) / FIXED_UNITS_PER_PIXEL;
  const ownY = (cameraJump?.footY ?? standing?.y ?? 96 * TILE_SIZE_FIXED) / FIXED_UNITS_PER_PIXEL;
  // Through a spyglass the whole picture is of a place far away: everything below that draws goes by this point.
  const far = spyglass.frame({ x: ownX, y: ownY, outside: hasPublishedGround(activeSpaceDefinition) && !nearSight?.forest?.open.size,
    worldSizeTiles: activeSpaceDefinition.sizeTiles, now: performance.now(), calm: reducedMotionPreference.matches });
  const localX = far?.x ?? ownX, localY = far?.y ?? ownY;
  const seed = snapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED;
  // The camera's tiles choose the chunk window (and what the chunk runtime pins)
  // before this frame's terrain is served (S4c), so a teleport, a return to
  // topside or a newly serving store never draws from the previous window.
  if (hasPublishedGround(activeSpaceDefinition)) {
    // The window reaches 56 tiles from the player at least, so it holds all that a spyglass shows.
    worldSource.setView(estimatedCameraTiles(ownX, ownY));
    // One stage of the window prepared ahead of the view (S4f), before this frame's terrain.
    worldSource.advance(snapshot.content.registry);
    resetTopsideMapResolution();
  }
  const island = hasPublishedGround(activeSpaceDefinition);
  const terrain = renderTerrainFor(snapshot);
  const localTerrainContactY = terrainContactWorldYForPlayer(localY);
  const ownContactY = terrainContactWorldYForPlayer(ownY);
  // Whoever climbs hangs at no height of the ground: the picture and the round of sight go with them.
  const projectedOwnY = cameraJump?.climb ? ownY - cameraJump.climb.lift : terrainProjectedWorldYAtFoot(ownGround(terrain), ownX, ownContactY) + (ownY - ownContactY);
  const projectedLocalY = far === null ? projectedOwnY : terrainProjectedWorldYAtFoot(terrain, localX, localTerrainContactY) + (localY - localTerrainContactY);
  roomsShown = roomSight.update({ identity: snapshot.identityHex, registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, x: ownX, y: ownContactY,
    remembered: snapshot.ownRoomsSeen, now: renderStarted, calm: reducedMotionPreference.matches || readReducedFlashes() });
  eyes = lineOfSight.update({ identity: snapshot.identityHex, registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, x: ownX, y: ownContactY,
    doors: shutDoors.of(snapshot, activeSpaceDefinition.spaceId), dark: roomsShown, remembered: snapshot.ownRoomsSeen, now: renderStarted, calm: reducedMotionPreference.matches || readReducedFlashes() });
  const roomsInSight = eyes?.rooms ?? roomsShown;
  nearSight = island ? terrainSight(terrain, ownX, ownY, projectedOwnY) : roomsInSight && { x: 0, y: 0, rooms: roomsInSight };
  const forestX = Math.floor(ownX / 16), forestY = Math.floor(ownContactY / 16);
  const night = island && mappedWood(terrain, forestX, forestY) && (lightingPreview
    ? lightingPreview.clockHours < 6 || lightingPreview.clockHours >= 19
    : streetlampState('{}', dayLook.skyTick(snapshotTimingClocks(snapshot))).lit);
  const lamp = night ? equippedLightRow(snapshot) : null;
  const forest = forestPaths.update(island ? terrain : undefined, snapshot.identityHex, forestX, forestY,
    snapshot.forest, night && !(lamp && lamp.lit !== false) && !lightPreviewKind);
  if (nearSight) nearSight.forest = forest;
  // Two tiles more than the round, for what is wider than its feet.
  sight = far === null ? nearSight : { ...terrainSight(terrain, localX, localY, projectedLocalY), forest, radius: SPYGLASS.radius + 2 };
  explored = undefined;
  if (roomsInSight && sight) snapshot = sightProjection.project(snapshot, sight, eyes ? { x: 0, y: 0, rooms: eyes.still } : sight);
  else if (sight) {
    const size = activeSpaceDefinition.sizeTiles;
    const terrainWindow = worldSource.servedWindow;
    const records = topsideMapRecords(snapshot);
    const identity = snapshot.identityHex;
    // The lighting inspector can move the camera independently. Never record
    // its remote terrain or relax the player-centred actor filter below.
    if (identity && !hasPreviewCamera(lightingPreview)) {
      const world = snapshot.worldSeed;
      explored = journal.open(JSON.stringify([explorationWorld, identity, world?.seed ?? seed, world?.version ?? SURVIVAL_WORLD_VERSION,
        activeSpaceDefinition.spaceId, size]), size, size);
      if (!snapshot.ownScene?.tries && records && terrainWindow?.terrain === terrain && renderedLocal && localAuthority?.spaceId === activeSpaceDefinition.spaceId) {
        // What one sees through the glass is only drawn on a map that one carries.
        if (far === null || carriedInstruments(snapshot).fieldMap) explored.observe(far === null ? sight : { ...sight, radius: SPYGLASS.radius },
          terrain, records, activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID ? snapshot.homesteads : NO_FARMS, snapshot, terrainWindow.missing ? terrainWindow.present : undefined);
      }
      journal.schedule();
    }
    snapshot = sightProjection.project(snapshot, sight);
  }
  if (chart) {
    if (chart.sheet.memory !== explored || chart.scope !== onlinePlayersScope() || !snapshot.connected
      || anotherModalBlocksIndustry()) closeChart();
    else showChart(ownX / 16, ownY / 16);
  }
  if (seaSheet) {
    if (seaSheet.memory !== explored || seaSheet.scope !== onlinePlayersScope() || !snapshot.connected || anotherModalBlocksIndustry()) seaSheet.close();
    else seaSheet.refresh();
  }
  // Chunk window moves (S4c) drop only the ground chunks whose data changed.
  worldSource.drainGroundInvalidations((region) => {
    groundCache.invalidateRegion(region.minX, region.minY, region.maxX, region.maxY);
  });
  const frame = renderer.beginWorld(worldZoom);
  const context = frame.world;
  setWorldAssetPresentation(context, seasonalDynamic ? atlasPresentation.pages : undefined,
    seasonalDynamic ? 'omit-baked-shadow' : 'original');
  setGroundLightSource(context);
  if (terrainProjectionStyle(terrain) === 'interior') {
    // Cave_Walls is authored against this rock-shadow colour. Painting the
    // viewport first lets projected transparent pixels blend into solid cave
    // instead of exposing a disconnected black void.
    const family = terrain.defaultCliffFamily ?? 'stone_1';
    context.fillStyle = terrain.delveGround !== undefined ? DELVE_DARK[terrain.delveGround.theme]!
      : family === 'volcanic_interior'
      ? '#211519'
      : family.startsWith('dungeon_') ? '#131827'
        : terrain.rogueTheme === 'cave' ? '#241d25' : '#3f2023';
    context.fillRect(0, 0, frame.layout.width, frame.layout.height);
  }
  const scale = frame.layout.integerScale;
  const viewportWidth = frame.layout.width / scale;
  const viewportHeight = frame.layout.height / scale;
  const worldPixels = activeSpaceDefinition.sizeTiles * 16;
  const calmMotion = reducedMotionPreference.matches || readReducedMotion() || readReducedFlashes();
  sceneStage.update(snapshot.connected ? snapshot.ownScene : null, { tick: renderTickClock.renderTick, spaceId: activeSpaceDefinition.spaceId, calm: calmMotion, escort });
  const sceneCam = far === null && !lightingPreview ? sceneStage.camera(localX, projectedLocalY, (x, y) => terrainProjectedElevationAtFoot(ownGround(terrain), x, y)) : null;
  const glide = cameraGlide.apply({ x: 0, y: 0 }, alpha);
  const greatFoe = bossHud.shown === null || calmMotion || sceneCam !== null || far !== null ? undefined : snapshot.npcs.get(bossHud.shown);
  const lean = bossLean.next(bossLeanTo(greatFoe === undefined ? null : { x: greatFoe.x / FIXED_UNITS_PER_PIXEL, y: greatFoe.y / FIXED_UNITS_PER_PIXEL,
    high: bossStandsHigh(greatFoe.kind) }, { x: localX, y: localY }, { width: viewportWidth, height: viewportHeight }), renderStarted);
  const cameraX = snapGameplayCamera(
    lightingPreview?.cameraX ?? (far && far.x - viewportWidth / 2) ?? cameraAxisOffset((sceneCam?.x ?? localX) + lean.x + glide.x / FIXED_UNITS_PER_PIXEL, viewportWidth, worldPixels), scale,
  );
  const cameraY = snapGameplayCamera(
    // The plate of a Delve run hangs over the north wall, where a door may be.
    lightingPreview?.cameraY ?? (far && projectedLocalY - viewportHeight / 2) ?? cameraAxisOffsetWithStartPadding((sceneCam?.y ?? projectedLocalY) + lean.y + glide.y / FIXED_UNITS_PER_PIXEL, viewportHeight, worldPixels, activeSpaceDefinition.rogueRoom === undefined ? 0 : 48), scale,
  );
  // Names and speech stand on the same world-pass pixel as the figure under them.
  const anchorOffsetX = (worldX: number): number => gameplayAnchorOffset(worldX, cameraX, scale);
  const anchorOffsetY = (worldY: number): number => gameplayAnchorOffset(worldY, cameraY, scale);
  latestCameraX = cameraX;
  latestCameraY = cameraY;
  latestRenderedZoom = worldZoom;
  refreshHoveredInteractionTile();
  const renderWeatherTick = calendarTickForSnapshot(snapshot);
  const renderAuthorityTick = snapshot.clock?.authorityTick ?? 0n;
  const weatherVisualTick = weatherTickClock.advance(renderStarted, renderWeatherTick);
  const activeWeather = weatherVisualState(worldWeatherMode(), renderWeatherTick, worldWindDirection(), worldDayMinutes());
  const renderWeather = activeSpaceDefinition.environment === 'outdoor' && activeSpaceDefinition.weather
    ? activeWeather
    : { ...activeWeather, raining: false, cloudShadow: 0, cloudCover: 0, wind: 0 };
  const hudViewport = hudViewportCss();
  const uiScale = currentUiScale();
  renderMetrics.recordStage('snapshotPrepare', performance.now() - renderStarted);
  const sightCrop = explored && visibleGround(cameraX, cameraY, frame.layout.width, frame.layout.height,
      scale, localX, projectedLocalY, sight?.radius);
  const seaScenery = seaSceneNow(snapshot, { left: cameraX / 16 - 2, top: cameraY / 16 - 2, right: (cameraX + frame.layout.width / scale) / 16 + 2, bottom: (cameraY + frame.layout.height / scale) / 16 + 5 },
    weatherVisualTick * AUTHORITY_TICK_MS / 1_000, renderWeatherTick, boatCollision);
  const craftTick = passageClock.frame(alpha), riders = new Map([...network.passageRiders()].map(rider => [rider.identity.toHexString(), rider])), crewed = new Set([...riders.values()].map(({ passage }) => crewShip(passage))), craftSeconds = weatherVisualTick * AUTHORITY_TICK_MS / 1_000, craftHour = calendarAtTick(Number(renderWeatherTick) * SIM_STEPS_PER_AUTHORITY_TICK).hour;
  const crafts = passageCrafts(snapshot.content.registry, activeSpaceDefinition.spaceId, craftTick, { left: cameraX / 16, top: cameraY / 16, right: (cameraX + frame.layout.width / scale) / 16, bottom: (cameraY + frame.layout.height / scale) / 16 })
    .map((craft, index) => craft.passage.craft === 'balloon' ? { craft, pose: null } : { craft, pose: ferryPose(craft, index, helmWeather(snapshot).wind, craftHour, reducedMotionPreference.matches ? 0 : craftSeconds) });
  const hunts = [...network.seaHunts()].filter(({ spaceId, phase }) => spaceId === activeSpaceDefinition.spaceId && phase !== 'gone'); serpentView.keep(new Set(hunts.map(({ npcId }) => npcId)));
  for (const { event, x, y } of seaVoices.hear(craftSeconds, seaScenery, crafts.flatMap(({ craft, pose }) => pose === null ? [] : [{ id: craft.passage.id, x: craft.now.x, y: craft.now.y, lying: craft.now.waiting }])))
    worldSounds.at(event, { x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED }, activeSpaceDefinition.spaceId);
  for (const { craft, pose } of crafts) { const hull = pose === null ? null : shipHullOf(craft.passage.look); if (pose !== null && hull !== null) shipWater.note({ id: `passage:${craft.passage.id}`, x: craft.x, y: craft.y, heading: pose.heading, sails: pose.sails, hull }, renderStarted); }
  const drawGround = (): void => {
    const groundStartedAt = performance.now();
    const crop = sightCrop;
    const groundWidth = crop?.width ?? frame.layout.width;
    const groundHeight = crop?.height ?? frame.layout.height;
    const groundX = cameraX + (crop?.left ?? 0) / scale;
    const groundY = cameraY + (crop?.top ?? 0) / scale;
    if (crop) {
      context.save();
      context.translate(crop.left, crop.top);
    }
    try {
      if (groundWidth && groundHeight) {
        const seaAround = seaHere(snapshot), foul = foulWeather(worldWeatherMode(), renderWeatherTick, worldDayMinutes()), seaMs = weatherVisualTick * AUTHORITY_TICK_MS, seaWind = { x: renderWeather.windDirectionX, y: renderWeather.windDirectionY, strength: renderWeather.wind };
        groundCache.moveSea(seaMs, seaWind);
        renderItems += groundCache.draw(context, art, terrain, groundX, groundY, scale, groundWidth, groundHeight);
        renderItems += seaWaves.draw(context, terrain, groundX, groundY, scale, groundWidth / scale, groundHeight / scale, seaMs, seaWind, seaAround === null ? undefined : { quiet: (x, y) => (seaAround.streamAt(tilePlace(x, y))?.part ?? 0) >= 380, swell: (x, y) => seaAround.swellAt(tilePlace(x, y), foul) / 1_000 });
        if (seaAround !== null) renderItems += streamWater.draw(context, seaAround.streams, (x, y) => seaAround.streamAt(tilePlace(x, y)), headingOf(renderWeather.windDirectionX * 1_000, renderWeather.windDirectionY * 1_000), groundX, groundY, scale, groundWidth / scale, groundHeight / scale, seaMs, reducedMotionPreference.matches);
        renderItems += drawAnimatedTerrain(
          context,
          art,
          terrain,
          groundX,
          groundY,
          scale,
          groundWidth / scale,
          groundHeight / scale,
          weatherVisualTick * AUTHORITY_TICK_MS,
          renderWeather.wind,
          renderWeather.windDirectionX,
          activeSpaceDefinition.generator === 'land' ? 'all' : farmGround,
        );
        renderItems += shipWater.draw(context, groundX, groundY, scale, groundWidth / scale, groundHeight / scale, renderStarted, (tileX, tileY) => {
          const at = collisionCellIndex(boatCollision, tileX, tileY);
          return at >= 0 && boatCollision.blocked[at] === 0;
        }, reducedMotionPreference.matches);
        for (const { craft, pose } of crafts) if (pose === null) renderItems += drawSeaSight(context, balloonSights(craft, craftSeconds, craftHour).shade, groundX, groundY, scale);
        for (const sight of seaScenery.high) drawGullShade(context, sight, groundX, groundY, scale);
        for (const sight of seaScenery.low) renderItems += drawSeaSight(context, sight, groundX, groundY, scale);
        for (const hunt of hunts) { const line = ramLine(hunt, travelPace(snapshot.content.registry)); if (line !== null) drawEnemyAttackTelegraph(context, line, renderAuthorityTick, groundX, groundY, scale, (_x, y) => y); }
        renderItems += drawInsetGround(
          context,
          art.dirtTerrace,
          art.farmlandGrassInset,
          activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID
            ? [
                ...survivalLandmarkPathTiles(
                  activeTopsideLandmarks(snapshot), 'automated_campfire',
                  (tileX, tileY) => terrainBiomeAt(terrain, tileX, tileY) === 'dirt_terrace',
                ),
                ...[...snapshot.homesteads].filter(home => !isFarmLand(home)).map((home) => ({
                  tileX: home.overworldTileX, tileY: home.overworldTileY + 1,
                })),
              ]
            : activeSpaceDefinition.generator === 'homestead' ? homesteadPathTiles(activeSpaceDefinition.sizeTiles) : [],
          groundX,
          groundY,
          scale,
          groundWidth,
          groundHeight,
        );
        if (activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID) drawWreckTrail(snapshot.content.registry, { context, cameraX: groundX, cameraY: groundY, scale }, groundWidth, groundHeight);
        const authoredFarmerSoil = activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID
          ? topsideDecorations(snapshot)
            .filter((decoration) => decoration.kind.startsWith('farm_crop_'))
            .map((decoration) => ({
              tileX: decoration.tileX,
              tileY: decoration.tileY,
              watered: decoration.role === 'soil.watered',
            }))
          : [];
        renderItems += drawFarmSoil(
          context,
          art.farmland,
          art.farmlandWet,
          art.farmlandGrassInset,
          [
            ...authoredFarmerSoil,
            ...farmNeighboursNow(farmSpaceNow(), snapshot).soil,
            ...[...snapshot.soil].map((soil) => ({
              ...soil,
              watered: soil.watered && renderAuthorityTick < soil.wateredAtTick + CROP_WATERING_TICKS * BigInt(4 + Math.min(3, estateFarmingSkills(snapshot).tenderHand)) / 4n,
            })),
          ],
          groundX,
          groundY,
          scale,
          groundWidth,
          groundHeight,
        );
      }
    } finally {
      if (crop) context.restore();
    }
    if (homesteadBuildMode) {
      drawHomesteadBuildGrid(context, cameraX, cameraY, scale);
      renderItems += 1;
    } else drawHeldFurniturePreview(context, cameraX, cameraY, scale);
    renderMetrics.recordStage('ground', performance.now() - groundStartedAt);
  };
  const ownPicture = ownPictures.look({ content: snapshot.content, spaceId: activeSpaceDefinition.spaceId, rows: snapshot.ownShown, placeables: snapshot.placeables, records: topsideMapRecords(snapshot) });
  boxesHere(); objectPresentations.altered = mailboxes.altered(mailWaits(snapshot.letters, snapshot.parcels, BigInt(Date.now()) * 1_000n), ownPicture.altered);
  let weatherStageMs = 0;
  const weatherFollowStartedAt = performance.now();
  // The rain goes on by the clock of the world also while the player is under a roof.
  const rainLook = shownRain.follow(rainLookAt(worldWeatherMode(), renderWeatherTick, worldDayMinutes()), Number(renderWeatherTick) / AUTHORITY_TICKS_PER_DAY * 24,
    Number(steadyCalendarAt(cropCalendarOffsetForSnapshot(snapshot), renderAuthorityTick)) / AUTHORITY_TICKS_PER_DAY * 24);
  const rainsHere = activeSpaceDefinition.environment === 'outdoor' && activeSpaceDefinition.weather, wetShown = rainsHere && dynamicLighting ? rainLook : null;
  wetSkins.begin(wetShown, rainDaylight, renderStarted); setWetSkins(context, wetSkins.active ? wetSkins : null);
  weatherStageMs += performance.now() - weatherFollowStartedAt;

  const painterBuildStartedAt = performance.now();
  const sea = helmWeather(snapshot), shipRow = (id: bigint) => { const row = network.shipHelmOf(id); return row === null ? null : helmRow(row); };
  const farmPlots = activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID ? farmPlotTargets(snapshot.homesteads) : [];
  const clearStandTiles = clearStandTilesFor(terrain, debugEntitiesHidden ? [] : industry.occupiedTiles());
  // Whoever walks is judged by the ground for walkers; nobody afloat is asked for.
  // Use the existing sky lift in every lighting mode. Even the last open tile gets at least one third light.
  const pathLight = forest?.open.size && night ? Math.ceil(100 / (3 * NIGHT_EYES_PERCENT)) : 0;
  const painterInput = {
    decks: deckView(terrain, worldCollision.decks), localOnDeck: far === null && predicted?.deck === true,
    standsHigh: (x: number, y: number, deck: boolean | undefined) => standsUp({ x, y }, deck, worldCollision),
    terrain, cameraX, cameraY, frame, scale, sightCrop, nightEyes: Math.max(pathLight, explorerSkills(snapshot).nightEyes), brightness: sceneStage.brightness, clearStandTiles,
    context, seasonalDynamic, localX, localTerrainContactY, art,
    groundCache, viewportWidth, viewportHeight, debugEntitiesHidden, projectedLocalY, farView: far !== null,
    snapshot, celestialPass, activeSpaceDefinition, renderItems, weatherVisualTick,
    lightingPreview, renderWeatherTick, renderWeather, alpha,
    skyTick: dayLook.skyTick(snapshotTimingClocks(snapshot)),
    // Every lighting mode lights its sources: Basic draws them as hard-edged pools (BUG-061).
    collectLights: true,
    farmMiniature: (spaceId: number) => {
      const layout = snapshot.homesteadLayouts.get(spaceId);
      return layout === undefined ? null : farmMiniatures.of(layout, snapshot.content.registry, worldDetailScale(context) > 1 ? 2 : 1);
    },
    aboard: (id: string) => { const rider = riders.get(id); return rider === undefined ? null : rideAt(snapshot, rider, craftTick, renderedLocal, alpha); },
    crewed: (boatId: bigint) => crewed.has(boatId),
    shipPose: (boat: Boat, facing: Direction, moving: boolean) => shipViews.pose(boat, boat.id === shipHelm.boat ? shipHelm.state === null ? null : { ...shipHelm.state, pilot: true } : shipRow(boat.id), sea.wind,
      { facing, moving }, shipLoad(snapshot, boat.id), reducedMotionPreference.matches ? 0 : renderStarted / 1_000,
      // Hook for drawing the rowing boat on deck: once deck state is published, subtract ships whose boat is out.
      sailingShip(boat.kind)?.boat != null, sternLight(network.shipOutfitOf(boat.id)?.parts)),
    shipOnWater: (boat: Boat, pose: ShipPose, x: number, y: number) => { const hull = shipHullOf(boat.kind); if (hull !== null) shipWater.note({ id: String(boat.id), x, y, heading: pose.heading, sails: pose.sails, hull }, renderStarted); },
    farmNeighbours: farmNeighboursNow(farmSpaceNow(), snapshot), farmNeighbourArt: (name: string) => farmNeighbourArt.of(name),
    farmPlots, farmPlotPicture: ({ spaceId, house }: FarmPlotTarget) => farmMiniatures.plotOf(
      snapshot.homesteadLayouts.get(spaceId) ?? { spaceId, revision: -1, layout: '' }, snapshot.content.registry, worldDetailScale(context) > 1 ? 2 : 1, house),
    objectPresentations, homesteadSurroundingDecorations, seed, topsideDecorations, topsideMapRecords: ownPicture.records, roomsShown, visualTickClock,
    frameLightingModel, worldResourcesIncludingPersonalQuest, homesteadSurroundingResources, liveMapSuppressesGeneratedResource, treeShakeRemaining, boatShakeRemaining, resourceGlanceRemaining, fruitPicks,
    effectPhase, miningClassFromWire, cropDefinitionForSnapshot, renderAuthorityTick, cropAutomaticallyWateredForSnapshot,
    cropCalendarOffsetForSnapshot, cropGreenhouseProtectedForSnapshot, liveItemContentDefinition, projectileDisplay, projectileFlightTicks,
    darts: network.nearDarts(), projectileHitProgress, renderTickClock, localProjectiles,
    onLocalProjectileHit: (hit: import('./local-projectile-flight.js').LocalProjectileHitEvent) => {
      worldSounds.at({ action: 'strike', material: hit.hitKind, gain: 0.62 }, hit, hit.spaceId);
    },
    projectileCollision, animatedOpenChestId,
    closingChestId, chestAnimationStartedAtMs, clientProcessorRuntime, npcDisplay, previousNpcDisplay, renderStarted,
    npcHitFeedback, NPC_HIT_HOP_MS, reducedMotionPreference, questMarkerForNpc, targetableFromVisualBounds,
    farmhands: activeSpaceDefinition.generator === 'homestead' ? network.farmhands(activeSpaceDefinition.spaceId) : [],
    wildlifeProfile, eggsInNests: activeSpaceDefinition.generator === 'homestead' ? eggsByNest(snapshot.content.registry, network.farmAnimals(activeSpaceDefinition.spaceId), snapshot.placeables, animalTickNow(snapshot)) : NO_EGGS, NPC_HIT_FLASH_MS, remoteDisplay, previousRemoteDisplay,
    renderedLocal, equippedLightRow, selectedItem, lightPreviewKind, predicted,
    liveEquippedItemFacing, cursorFacing, previousPredicted, profileName, avatarAnimations, holding,
    bowChargeStartedAtMs, localActionPresentation, authoredActionArt, unknownActionKinds, currentBowChargeMs,
  };
  if (activeSpaceDefinition.generator === 'homestead' || activeSpaceDefinition.generator === 'cellar') {
    industry.sync(snapshot, { spaceId: activeSpaceDefinition.spaceId, cameraX, cameraY, scale },
      workshopGround ?? worldCollision, boatCollision, canUseHomesteadBuildMode(snapshot),
      interfaceHidden || anotherModalBlocksIndustry(), Number(renderAuthorityTick));
  } else industry.clear();
  const painter = prepareGameplayPainter(painterInput);
  renderItems = painter.renderItems;
  const painterContext = { ...painterInput, ...painter, horseAnimationFrame: 0,
    openCell: law?.cellOpen ? townLaw.cellDoor(townView(snapshot)) : null };
  ({ farmGround } = enqueueGameplayDecorations(painterContext));
  farmMiniatures.work();
  enqueueGameplayResources({ ...painterContext, farmGround });
  enqueueGameplayProjectiles(painterContext);
  const painterPlaceables = enqueueGameplayPlaceables(painterContext);
  animatedOpenChestId = painterPlaceables.animatedOpenChestId;
  closingChestId = painterPlaceables.closingChestId;
  chestAnimationStartedAtMs = painterPlaceables.chestAnimationStartedAtMs;
  painterContext.horseAnimationFrame = painterPlaceables.horseAnimationFrame;
  const carts = debugEntitiesHidden ? [] : cartsNow(), shafts = new Map(carts.filter(row => row.pulledBy === 'horse').map(row => [row.horseId, row]));
  const handHauled = new Map(carts.filter(row => row.pulledBy === 'person').flatMap(row => { const hex = network.horseTeam(row.id)?.person?.toHexString(); return hex === undefined ? [] : [[row.id, hex] as const]; }));
  const haulers = new Set(handHauled.values());
  enqueueGameplayNpcs({ ...painterContext, inShafts: id => shafts.has(id) });
  ownFollowers.step(ownPicture.rows, { spaceId: activeSpaceDefinition.spaceId, x: ownX, y: ownContactY }, performance.now());
  const ownRows = [...ownFollowers.placed(ownPicture.rows), ...sceneStage.rows];
  if (ownRows.length > 0) enqueueOwnShown({ ...painterContext, spaceId: activeSpaceDefinition.spaceId, rows: ownRows });
  enqueueMarketSlates(painterContext, marketSlates({ registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, nowMicros: BigInt(Date.now()) * 1_000n, stalls: network.marketStalls, goods: network.marketGoods }));
  const nearbySpellPages = network.ownNearbySpellPages();
  if (nearbySpellPages.length > 0) {
    worldSpellPages.enqueue(nearbySpellPages, {
      ...painterContext,
      nowMs: performance.now(),
      still: reducedMotionPreference.matches || readReducedFlashes(),
    });
  }
  // While a scene plays, nobody else walks through it.
  if (carts.length > 0) {
    const own = cartDriver.poses(alpha), glide = presentationCorrection.apply({ x: 0, y: 0 }, alpha), dark = streetlampState('{}', dayLook.skyTick(snapshotTimingClocks(snapshot))).lit;
    const playerAt = (hex: string) => {
      if (hex === snapshot.identityHex) return renderedLocal === null ? null : { ...renderedLocal, facing: predicted?.facing ?? 'right' };
      const now = remoteDisplay.get(hex);
      return now === undefined ? null : { ...interpolateFixedPosition(previousRemoteDisplay.get(hex) ?? now, now, alpha), facing: now.facing };
    };
    enqueueCarts(carts, row => { const pose = own.get(row.id); return pose === undefined ? cartViews.pose(row, alpha) : { ...pose, x: pose.x + glide.x, y: pose.y + glide.y }; }, {
      context, cameraX, cameraY, scale, dark, visible: (x, y) => inSight(x, y) && worldPointVisible(x, y, painter.visible),
      enqueue: (x, y, item, deck) => levelOf(painter, deck).enqueueWorldDepth(x, y, item), light: (light, y, deck) => { if (inSight(light.worldX, light.worldY)) painter.pointLights.push(levelOf(painter, deck).projectedLight(light, y)); },
      puller: lead => {
        const hand = handHauled.get(lead.id), horse = hand === undefined ? snapshot.npcs.get(lead.horseId) : undefined, rider = hand ?? horse?.rider?.toHexString();
        const now = horse === undefined ? undefined : npcDisplay.get(horse.id);
        const at = rider !== undefined ? playerAt(rider) : now === undefined ? null : { ...interpolateFixedPosition(previousNpcDisplay.get(horse!.id) ?? now, now, alpha), facing: now.facing };
        return at === null ? null : { x: at.x / FIXED_UNITS_PER_PIXEL, y: at.y / FIXED_UNITS_PER_PIXEL, facing: at.facing as Direction, hand: hand !== undefined };
      },
    });
  }
  enqueueGameplayPlayers({ ...painterContext, forestVisible: (x, y) => forestAllows(forest, x / 16, y / 16), inShafts: (id, mount) => mount === null ? haulers.has(id) : shafts.has(mount), passengerAt: industry.passengerAt, passing: id => travel.passing(id) || sceneStage.playing && id !== snapshot.identityHex,
    lanternWatchTiles: sailing(snapshot) ? sailingSkills(snapshot).lantern * LANTERN_WATCH_TILES : 0,
    castStance: id => castStance(network.magicCasts(), id, renderAuthorityTick, spellBook(snapshot.content.registry)) });
  enqueueFootPuffs(snapshot, terrain, painterContext, painter.renderedPlayerAnchors);
  const {
    terrainProjectionMargin, projectionAt, worldDepthItems, movingCelestialCasters, upper,
    nameplates, questMarkerAnchors, renderedPlayerAnchors, targetableEntities, shownFeet, shownPlayers, pointLights,
    frameAmbient, frameSky, windTrees,
  } = painter;
  // Where somebody is drawn who may stand on a deck, and what belongs to the player's own height.
  const projectionOn = (x: number, y: number, deck: boolean | undefined): number => levelOf({ projectionAt, upper }, deck).projectionAt(x, y);
  const ownProjectionAt = predicted?.deck === true && upper !== undefined ? upper.projectionAt : projectionAt;
  const { supper } = workDesk;
  if (supper && supper.spaceId === activeSpaceDefinition.spaceId) {
    loadSupperArt();
    const camera = { spaceId: supper.spaceId, cameraX, cameraY, scale };
    for (const item of innServiceDepthItems(supper, camera, supperArt, performance.now())) {
      worldDepthItems.push({ ...item, draw: () => item.draw(context) });
    }
  }
  if (!debugEntitiesHidden) {
    const ground: DelveGroundScene = { context, cameraX, cameraY, scale, projectionAt,
      elevationAt: (x, y) => terrain.elevations?.[terrainIndexAt(terrain, Math.floor(x / 16), Math.floor(y / 16))] ?? 0,
      standing: npc => { const now = npcDisplay.get(npc.id); return now === undefined ? npc : interpolateFixedPosition(previousNpcDisplay.get(npc.id) ?? now, now, alpha); } };
    const room = snapshot.rogueRun === null ? null : delveRoomNow(activeSpaceDefinition.rogueRoom);
    if (room !== null) {
      const { seed, roomNumber } = snapshot.rogueRun!, people = [{ x: ownX, y: ownY }, ...[...remoteDisplay.values()].map(({ x, y }) => ({ x: x / FIXED_UNITS_PER_PIXEL, y: y / FIXED_UNITS_PER_PIXEL }))];
      const scene: DelveRoomScene = { context, cameraX, cameraY, scale, tick: renderTickClock.renderTick + REMOTE_INTERPOLATION_DELAY_TICKS, room, roomKey: `${seed}:${roomNumber}`,
        doors: [...snapshot.rogueRoomExits], people, calm: calmMotion };
      delveRoomStage.observe(scene, snapshot.rogueRun!.phase === 'doors');
      delveSounds.hear({ room, roomKey: scene.roomKey, tick: scene.tick, doorsOpen: snapshot.rogueRun!.phase === 'doors', tileX: Math.floor(ownX / 16), tileY: Math.floor(ownY / 16) },
        (sound, tileX, tileY) => worldSounds.at(sound, { x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED }, activeSpaceDefinition.spaceId));
      worldDepthItems.push(...delveRoomStage.items(scene), ...delveGroundItems(delve, { ...snapshot, rogueRoomExits: NO_EXITS }, ground));
      for (const light of delveRoomStage.lights(scene)) if (inSight(light.worldX, light.worldY)) pointLights.push(light);
    } else if (activeSpaceDefinition.generator === 'roguelike') worldDepthItems.push(...delveGroundItems(delve, snapshot, ground));
    else worldDepthItems.push(...delvePlanterItems(snapshot, ground));
    // The hall above the Delve is dressed like a room of it.
    const lobby = activeSpaceDefinition.generator === 'delve_lobby' ? activeHearthLobbyDefinition(snapshot.content.registry) : null, hall = lobby === null ? null : delveLobbyRoom(terrain, lobby);
    if (hall !== null) {
      const people = [{ x: ownX, y: ownY }, ...[...remoteDisplay.values()].map(({ x, y }) => ({ x: x / FIXED_UNITS_PER_PIXEL, y: y / FIXED_UNITS_PER_PIXEL }))];
      const scene: DelveRoomScene = { context, cameraX, cameraY, scale, tick: renderTickClock.renderTick + REMOTE_INTERPOLATION_DELAY_TICKS, room: hall, roomKey: 'lobby', doors: [], people, calm: calmMotion };
      delveRoomStage.observe(scene, false);
      worldDepthItems.push(...delveRoomStage.items(scene));
      for (const light of delveRoomStage.lights(scene)) if (inSight(light.worldX, light.worldY)) pointLights.push(light);
    }
  }
  // One line: for the machine that is pointed at, or else for whatever is nearest, a machine or a station.
  const machineLine = debugEntitiesHidden ? null : industry.label(Number(renderAuthorityTick));
  const reader = { x: ownX / 16, y: ownY / 16 };
  const station = debugEntitiesHidden || machineLine?.pointed === true || !ownIndustrySkills(snapshot).eye ? null
    : nearestStation({ registry: snapshot.content.registry, spaceId: activeSpaceDefinition.spaceId, rows: snapshot.placeables, ...reader });
  if (machineLine !== null && (station === null || machineLine.away <= tilesAway(station, reader))) nameplates.push({ id: 'machine:label', ...machineLine });
  else if (station !== null) {
    // The pane under the pointer already says it for the station pointed at.
    const timing = station.id === pointedStationId ? null : processorTiming(snapshot, station, renderAuthorityTick);
    if (timing !== null) nameplates.push({ id: `station:${station.id}`, x: station.tileX * 16 + 8, y: station.tileY * 16 - 4,
      name: stationLine(timing.object.displayName, timingLabels(timeTold(timing.timing))) });
  }
  const freight = activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID
    ? freightView(network.willowCart, showDonation ? 'touch-ready' : touchControls.available ? 'touch' : 'keyboard')
    : null;
  if (freight) {
    const [x,y] = freight.frame.cart;
    if (inSight(x,y) && Math.abs(x-localX)<viewportWidth+96 && Math.abs(y-localY)<viewportHeight+96) {
      nameplates.push({ id: 'freight:willow-cart', x, y: y-14, name: freight.name });
      worldDepthItems.push({footY:y+12, tie:'willow-cart', elevationLayer:0, depthPhase:'entity',
        draw:()=>drawFreight(context,freight,cameraX,cameraY,scale)});
    }
  }
  const fightSigns:(()=>void)[]=[];
  const shelters=[...snapshot.enemyPatches??[]].filter(patch=>patch.spaceId===activeSpaceDefinition.spaceId&&patch.until>renderAuthorityTick
    &&snapshot.content.registry.combatAbilities.get(`combat_ability:${patch.ability}`)?.patch?.shelter===true);
  warningCover.keep(new Set([...snapshot.enemyAttacks??[]].map(({npcId})=>String(npcId))));
  for(const attack of snapshot.enemyAttacks??[]) {
    if(attack.spaceId!==activeSpaceDefinition.spaceId || (sight && !snapshot.npcs.get(attack.npcId)))continue;
    const ability=attack.ability?snapshot.content.registry.combatAbilities.get(`combat_ability:${attack.ability}`):undefined;
    if(attack.ability&&ability===undefined)continue;
    // On the level of whoever strikes.
    const deck=snapshot.npcs.get(attack.npcId)?.deck,fightGroundView={cameraX,cameraY,scale,projectY:(x:number,y:number)=>y-projectionOn(x,y,deck)};
    const draw=()=>ability===undefined?drawEnemyAttackTelegraph(context,{...attack,pattern:attack.pattern as EnemyAttackPattern},renderAuthorityTick,
      cameraX,cameraY,scale,fightGroundView.projectY):drawAbilityWarning(context,ability,attack,renderAuthorityTick,fightGroundView,
        warningCover.reached(String(attack.npcId),ability,attack,shelters,projectileCollision));
    fightSigns.push(draw);
    worldDepthItems.push({
      // All caps on this elevation draw first; floor intent stays beneath actors.
      footY:(terrain.worldHeight??terrain.height)*16+16,elevationLayer:attack.elevation,depthPhase:'surface',
      mapY:terrainLyingMapY(terrain,attack.targetX/FIXED_UNITS_PER_PIXEL,Math.max(attack.originY,attack.targetY)/FIXED_UNITS_PER_PIXEL),
      tie:`combat-intent:${attack.npcId}`,draw,
    });
  }
  for(const {key,elevation,missile} of foeMissilesOf(snapshot,activeSpaceDefinition.spaceId)) {
    if(!inSight(missile.x,missile.y))continue;
    worldDepthItems.push({footY:missile.y+(missile.high>0?4:0),elevationLayer:elevation,depthPhase:'entity',tie:`foe-missile:${key}`,
      draw:()=>drawFoeMissile(context,art,{...missile,y:missile.y-projectionAt(missile.x,missile.y)},cameraX,cameraY,scale)});
  }
  for(const patch of snapshot.enemyPatches??[]) {
    const authored=snapshot.content.registry.combatAbilities.get(`combat_ability:${patch.ability}`)?.patch;
    if(authored===undefined||patch.spaceId!==activeSpaceDefinition.spaceId||!inSight(patch.x/FIXED_UNITS_PER_PIXEL,patch.y/FIXED_UNITS_PER_PIXEL))continue;
    const draw=()=>drawEnemyPatch(context,authored.ground,patch,renderAuthorityTick,{cameraX,cameraY,scale,projectY:(x,y)=>y-projectionAt(x,y)},authored.shelter);
    fightSigns.push(draw);
    worldDepthItems.push({footY:(terrain.worldHeight??terrain.height)*16+16,elevationLayer:patch.elevation,depthPhase:'surface',
      mapY:terrainLyingMapY(terrain,patch.x/FIXED_UNITS_PER_PIXEL,patch.y/FIXED_UNITS_PER_PIXEL),tie:`combat-ground:${patch.id}`,draw});
  }
  enqueueBossBlows(snapshot,{context,cameraX,cameraY,scale,spaceId:activeSpaceDefinition.spaceId,tick:renderAuthorityTick,groundFootY:(terrain.worldHeight??terrain.height)*16+16,projectionAt,visible:inSight},worldDepthItems);
  bossSounds.update(snapshot,renderAuthorityTick);
  for(const profile of snapshot.outdoorEnemyProfiles??[]) {
    if(profile.spaceId!==activeSpaceDefinition.spaceId)continue;
    const npc=snapshot.npcs.get(profile.npcId);
    const summon=profile.role==='add'&&profile.summonState==='marking';
    const guardian=outdoorEnemyPresentation(snapshot.content.registry,profile.enemyKind)?.warden===true
      &&npc!==undefined&&npc.health>0;
    if(!summon&&!guardian)continue;
    const x=(summon?profile.summonX:npc!.x)/FIXED_UNITS_PER_PIXEL;
    const y=(summon?profile.summonY:npc!.y)/FIXED_UNITS_PER_PIXEL;
    if (!inSight(x,y)) continue;
    const elevation=terrain.elevations?.[terrainIndexAt(terrain,Math.floor(x/16),Math.floor(y/16))]??0;
    worldDepthItems.push({footY:(terrain.worldHeight??terrain.height)*16+16,mapY:terrainLyingMapY(terrain,x,y),elevationLayer:elevation,depthPhase:'surface',tie:`warden-cue:${profile.npcId}`,
      draw:()=>summon?drawOutdoorSummonMark(context,x,y-projectionAt(x,y),renderAuthorityTick,profile.summonTick,cameraX,cameraY,scale)
        :drawWardenCrest(context,x,y-projectionAt(x,y),profile.wardenPhase,profile.phaseCueUntilTick,renderAuthorityTick,cameraX,cameraY,scale)});
  }
  latestTargetableEntities = targetableEntities;
  // Lighting needs the spells before the depth pass. A hand and a tip are measured while the figures are drawn.
  spellStage.update({ rows: network.magicCasts(), passed: network.passedCasts(), passing: id => travel.passing(id), states: network.spellStates(), book: spellBook(snapshot.content.registry), reducedFlashes: readReducedFlashes(), space: activeSpaceDefinition.spaceId, tick: renderTickClock.renderTick, anchors: renderedPlayerAnchors,
    project: ownProjectionAt, elevationAt: (x, y) => terrainProjectedElevationAtFoot(ownGround(terrain), x, y), visible: inSight, own: snapshot.identityHex ?? undefined,
    centreX: cameraX + frame.layout.width / scale / 2, centreY: cameraY + frame.layout.height / scale / 2, calm: reducedMotionPreference.matches,
    // Fire clings to what it hit, wherever that runs.
    target: (id, fallen) => {
      const npc = snapshot.npcs.get(id), display = npcDisplay.get(id);
      if (npc === undefined || npc.health <= 0 && !fallen) return undefined;
      const at = display === undefined ? npc : interpolateFixedPosition(previousNpcDisplay.get(id) ?? display, display, alpha);
      return { x: at.x / FIXED_UNITS_PER_PIXEL, y: at.y / FIXED_UNITS_PER_PIXEL };
    } });
  worldSounds.spells(spellStage.views(), activeSpaceDefinition.spaceId, (x, y) => impactGround(terrainBiomeAt(terrain, Math.floor(x / 16), Math.floor(y / 16)), activeSpaceDefinition.environment === 'indoor'));
  spellStage.pushLights(pointLights);
  for (const light of industry.lights()) if (inSight(light.worldX, light.worldY)) pointLights.push(light);
  const mapYOfDrawn = (x: number, footY: number, level: number, lying: boolean): number => terrainMapYOfDrawn(terrain, x, footY, level, lying);
  spellStage.enqueue(worldDepthItems, context, cameraX, cameraY, scale, (terrain.worldHeight ?? terrain.height) * 16 + 16, painter.drawSouthFacingReceiver, mapYOfDrawn);
  const journeys = travelView(snapshot, renderTickClock.renderTick);
  travel.update(journeys, { tick: renderTickClock.renderTick, reducedFlashes: readReducedFlashes(), project: ownProjectionAt, elevationAt: (x, y) => terrainProjectedElevationAtFoot(ownGround(terrain), x, y), visible: inSight,
    viewerX: ownX, viewerY: ownY, centreX: cameraX + frame.layout.width / scale / 2, centreY: cameraY + frame.layout.height / scale / 2, calm: reducedMotionPreference.matches, ambient: frameAmbient }, picture => sceneStage.doors(picture));
  for (const stone of travel.stones(journeys)) {
    if (!inSight(stone.x, stone.y)) continue;
    if (stone.light !== null && worldPointVisible(stone.x, stone.y, painter.lightVisible)) pointLights.push(painter.projectedLight(stone.light, stone.y));
    if (worldPointVisible(stone.x, stone.y, painter.visible)) painter.enqueueWorldDepth(stone.x, stone.y, { footY: stone.y, tie: `lodestone:${stone.id}`, draw: () => stone.draw(context, cameraX, cameraY, scale) });
  }
  climbingRopes.enqueue({ context, terrain: painterInput.decks?.terrain ?? terrain, spaceId: activeSpaceDefinition.spaceId, cameraX, cameraY, scale, enqueue: painter.enqueueWorldDepth, parapet: (x, y) => worldCollision.decks?.tiles.get(deckTileKey(x, y))?.floor === false,
    visible: (x, y) => inSight(x, y) && worldPointVisible(x, y, painter.visible) });
  if (!interfaceHidden && !sceneStage.hidesHud) privateAreas.enqueue(areaView(snapshot), snapshot.portals, { context, cameraX, cameraY, scale, inSight, lift: projectionOn, enqueue: (kind, x, y, item, up) => {
    fightSigns.push(item.draw);
    // It is lifted already, and the painter lifts whatever stands on the ground.
    if (kind === 'wall') { const back = projectionOn(x, y, up) * scale; levelOf(painter, up).enqueueWorldDepth(x, y, { ...item, footY: y, draw: () => { context.save(); context.translate(0, back); item.draw(); context.restore(); } }); return; }
    const { decks } = painterInput, floor = up ? decks?.terrain ?? terrain : terrain;
    worldDepthItems.push({ ...item, footY: (terrain.worldHeight ?? terrain.height) * 16 + 16, mapY: (up && decks !== undefined ? deckLyingMapY(decks, terrain, x, y) : undefined) ?? terrainLyingMapY(terrain, x, y), elevationLayer: terrainElevationAt(floor, Math.floor(x / 16), Math.floor((y - .001) / 16)), depthPhase: 'surface' });
  } });
  for (const { row, x, y, up } of lureThrows.flying(activeSpaceDefinition.spaceId, renderTickClock.renderTick)) if (art !== null && inSight(x, y) && worldPointVisible(x, y, painter.visible))
    painter.enqueueWorldDepth(x, y, { footY: y, tie: `lure:${row.id}`, draw: () => drawOverworldItem(context, art!, row.item, x, y - up, 0, cameraX, cameraY, scale) });
  const town = townView(snapshot); townLaw.update(town, snapshot.npcs, predicted?.position ?? null);
  const fittings = { context, cameraX, cameraY, scale,
    enqueue: (x: number, y: number, item: Parameters<typeof painter.enqueueWorldDepth>[2]) => {
      if (inSight(x, y) && worldPointVisible(x, y, painter.visible)) painter.enqueueWorldDepth(x, y, item);
    } };
  townLaw.enqueue(town, { ...fittings, picture: kind => art?.itemIcons[kind], own: renderedPlayerAnchors.get(snapshot.identityHex ?? '') ?? null });
  const shelfGlow = town.registry.spaces.get(TOWER_SHELF.space)?.spaceId === town.spaceId && inSight(TOWER_SHELF.x, TOWER_SHELF.y)
    ? enqueueShelf({ ...fittings, light: (point, y) => pointLights.push(painter.projectedLight(point, y)) },
      town.registry, network.ownTownLaw(), renderTickClock.renderTick, worldCollision, predicted?.position, snapshot.npcs, snapshot.players) : undefined;
  const breaking = breakingView(snapshot); lockBreaking.update(breaking);
  lockBreaking.enqueue(breaking, { context, cameraX, cameraY, scale, enqueue: (x, y, item) => { if (inSight(x, y) && worldPointVisible(x, y, painter.visible)) painter.enqueueWorldDepth(x, y, item); } });
  for (const { craft, pose } of crafts) {
    const tie = `passage:${craft.passage.id}`, art = pose === null ? null : shipArtOf(craft.passage.look);
    if (pose !== null && art !== null) {
      painter.enqueueWorldDepth(craft.x, craft.y, { footY: craft.y, tie, draw: () => { drawShip(context, art, pose, craft.x, craft.y, cameraX, cameraY, scale, { ship: tie, water: false, part: 'under' }); } });
      painter.enqueueWorldDepth(craft.x, craft.y, { footY: craft.y + BEFORE_CREW, tie: `${tie}:sails`, draw: () => { drawShip(context, art, pose, craft.x, craft.y, cameraX, cameraY, scale, { ship: tie, water: false, part: 'over' }); } });
      const lamp = ferryLight(craft, pose); if (lamp !== null && inSight(lamp.worldX, lamp.worldY)) pointLights.push(painter.projectedLight(lamp, craft.y));
    } else if (pose === null) {
      const { back, front } = balloonSights(craft, craftSeconds, craftHour), flying = aloftDepth(craft.up);
      painter.enqueueWorldDepth(craft.x, craft.y, { footY: craft.y + flying, tie, draw: () => { drawSeaSight(context, back, cameraX, cameraY, scale); } });
      painter.enqueueWorldDepth(craft.x, craft.y, { footY: craft.y + flying + 3, tie: `${tie}:front`, draw: () => { drawSeaSight(context, front, cameraX, cameraY, scale); } });
    }
  }
  const serpents = hunts.flatMap(hunt => {
    const now = npcDisplay.get(hunt.npcId) ?? snapshot.npcs.get(hunt.npcId); if (now === undefined) return [];
    const at = interpolateFixedPosition(previousNpcDisplay.get(hunt.npcId) ?? now, now, alpha); return serpentView.sights(hunt, { x: at.x / TILE_SIZE_FIXED, y: at.y / TILE_SIZE_FIXED }, Number(renderAuthorityTick), craftSeconds);
  });
  for (const [height, sights] of [['standing', [...seaScenery.standing, ...serpents]], ['high', seaScenery.high]] as const) sights.forEach((sight, one) => {
    // A bird flies over whatever lies on the water below it.
    const footY = sight.y * 16 + (height === 'high' ? 40 : 0);
    painter.enqueueWorldDepth(sight.x * 16, sight.y * 16, { footY, tie: `sea:${height}:${one}`, draw: () => { drawSeaSight(context, sight, cameraX, cameraY, scale); } });
  });
  for (const light of seaScenery.lights) if (inSight(light.worldX, light.worldY)) pointLights.push(painter.projectedLight(light, light.worldY));
  travel.stage.pushLights(pointLights);
  travel.stage.enqueue(worldDepthItems, context, cameraX, cameraY, scale, (terrain.worldHeight ?? terrain.height) * 16 + 16, painter.drawSouthFacingReceiver, mapYOfDrawn);
  latestLightCount = pointLights.length;
  renderMetrics.recordStage('painterBuild', performance.now() - painterBuildStartedAt);
  if (!lightingEffectsDisabled) {
    const records=ownPicture.records;
    const timeMs=weatherVisualTick*AUTHORITY_TICK_MS;
    const key=`${collisionKey}:${ownPictures.turn}:${mailboxes.turn}:${mapObjectLightFrameKey(records,snapshot.content.registry,timeMs)}`;
    if(baseLightOcclusion&&key!==authoredLightFrameKey){
      const authored=mapObjectLightOccluders(records,terrain,TERRAIN_ARRAY_MAP_OBJECT_SAMPLER,snapshot.content.registry,timeMs);
      lightOcclusion=createLightOcclusionMap(terrain,baseLightOcclusion.softObstacles,
        baseLightOcclusion.spriteOccluders,[...baseLightOcclusion.trunkOccluders,...authored],undefined,baseLightOcclusion);
      authoredLightFrameKey=key;
    }
    lightmap.prepare(
      terrain,
      cameraX,
      cameraY,
      scale,
      frame.layout.width,
      frame.layout.height,
      frameAmbient,
      pointLights,
      lightOcclusion,
      frameLightingModel,
      seasonalDynamic,
    );
  }
  if (seasonalDynamic) {
    celestialPass.prepare(terrain, lightOcclusion, movingCelestialCasters, frameSky, lightmap,
      cameraX, cameraY, viewportWidth, viewportHeight, terrainProjectionMargin, `${collisionKey}:${authoredLightFrameKey}`, debugEntitiesHidden);
    setGroundLightSource(context, (source, x, y, level) => celestialPass.renderer!.groundSource(source, x, y, level));
  }
  const wetStartedAt = performance.now();
  rainDaylight = Math.max(0, Math.min(1, ((frameAmbient.r * .3 + frameAmbient.g * .59 + frameAmbient.b * .11) / 255 - .2) / .3));
  const wetPlace = wetPlaceNow(terrain);
  wetLand.begin(wetShown === null ? null : { wet: wetShown.wet, pools: wetShown.pools, day: rainDaylight, nowMs: renderStarted, light: seasonalDynamic ? frameAmbient : null }, wetPlace);
  groundCache.wet = wetLand;
  rain.begin(!rainsHere || rainLook.amount <= 0 ? null : { look: rainLook, nowMs: renderStarted, cameraX, cameraY, scale, width: frame.layout.width, height: frame.layout.height,
    highest: painter.highest, landingAt: (x, y) => rainLandsAt(terrain, wetPlace, painter.projectionAt, upper?.projectionAt, x, y), light: seasonalDynamic ? frameAmbient : null,
    puddles: wetLand.puddles(Math.floor(cameraX / 256), Math.floor(cameraY / 256), Math.floor((cameraX + viewportWidth) / 256), Math.floor((cameraY + viewportHeight + painter.highest) / 256)) });
  weatherStageMs += performance.now() - wetStartedAt;
  drawGround();
  if (seasonalDynamic) {
    celestialPass.renderer!.compositeGround(context, scale);
    // Out of sight there is no ground to shine.
    const { left = 0, top = 0, width = frame.layout.width, height = frame.layout.height } = sightCrop || {};
    if (width && height) {
      context.save();
      context.translate(left, top);
      renderItems += groundCache.drawGlow(context, terrain, cameraX + left / scale, cameraY + top / scale, scale, width, height);
      context.restore();
    }
    celestialPass.renderer!.compositeFlameGlows(context, pointLights, scale);
  }
  roomSight.draw(context, cameraX, cameraY, scale, renderStarted);
  if (!debugEntitiesHidden) {
    industry.draw(context, snapshot, art, renderStarted);
    worldDepthItems.push(...workshopWorldItems(industry.depthItems(snapshot, art, renderStarted), terrain, context));
  }
  const painterSortStartedAt = performance.now();
  const sortedWorldDepthItems = sortGameplayWorldDepthItems(worldDepthItems);
  if (!forest?.open.size) openCoverRoundPlayer(sortedWorldDepthItems, { context, cameraX, cameraY, scale, now: painterSortStartedAt, localTie: `player:${snapshot.identityHex}` });
  if (farmPlots.length > 0) openFarmPlotCover(sortedWorldDepthItems, farmPlots.map(({ plot }) => plot), projectionAt, { x: localX, y: projectedLocalY }, { context, cameraX, cameraY, scale });
  renderMetrics.recordStage('painterSort', performance.now() - painterSortStartedAt);
  const painterDrawStartedAt = performance.now();
  let painterWeatherMs = 0;
  const rainLight = !seasonalDynamic ? undefined
    : (draw: () => void): void => { withWorldReceiverLight(context, celestialPass.renderer!.frames, frameAmbient, draw); };
  const seenItems = forestOpening.active(forest, renderStarted) ? forestLayers(sortedWorldDepthItems) : lineOfSight.part(sortedWorldDepthItems, context);
  for (const item of seenItems.under) item.draw();
  forestOpening.draw(context, terrain, forest, cameraX, cameraY, scale, frame.layout.width, frame.layout.height, renderStarted);
  lineOfSight.draw(context, cameraX, cameraY, scale, frame.layout.width, frame.layout.height);
  renderItems += drawSortedWorldDepthQueue(
    seenItems.over,
    cameraY,
    scale,
    (minimumDepth, maximumDepth) => {
      if (!rain.due(maximumDepth)) return 0;
      const weatherStartedAt = performance.now();
      const draws = rain.drawDepthRange(
        context,
        cameraX,
        cameraY,
        scale,
        minimumDepth,
        maximumDepth,
        rainLight,
      );
      const elapsed = performance.now() - weatherStartedAt;
      painterWeatherMs += elapsed;
      weatherStageMs += elapsed;
      return draws;
    },
  );
  if (seasonalDynamic) shineLightFields(context, pointLights, cameraX, cameraY, scale);
  renderMetrics.recordStage(
    'painterDraw',
    Math.max(0, performance.now() - painterDrawStartedAt - painterWeatherMs),
  );
  renderItems += worldDepthItems.length;
  if (dynamicLighting) {
    renderMetrics.recordStage('lightingBoundsResize', lightmap.boundsResizeMs);
    renderMetrics.recordStage('lightingOcclusionRaster', lightmap.rasterizeMs);
    renderMetrics.recordStage('lightingSolve', lightmap.floodMs);
    renderMetrics.recordStage('lightingMerge', lightmap.mergeMs + (seasonalDynamic ? celestialPass.renderer!.mergeMs : 0));
    renderMetrics.recordStage('lightingUpload', lightmap.uploadMs + (seasonalDynamic ? celestialPass.renderer!.uploadMs : 0));
    renderMetrics.recordStage('lightingReceiver', lightmap.receiverMs + (seasonalDynamic ? celestialPass.renderer!.receiverMs : 0));
  }
  renderItems += drawCellarOreVeinPreview(
    context,
    terrain,
    seed,
    cameraX,
    cameraY,
    scale,
    frame.layout.width,
    frame.layout.height,
  );
  renderItems += drawDetectedBuriedOre(
    context, snapshot, cameraX, cameraY, scale, frame.layout.width, frame.layout.height,
  );
  const windWeatherStartedAt = performance.now();
  renderItems += rain.drawFalling(context);
  const drawWind = (): void => { renderItems += weatherEffects.drawWind(
    context,
    renderWeather,
    weatherVisualTick,
    cameraX,
    cameraY,
    scale,
    viewportWidth,
    viewportHeight,
    windTrees,
  ); };
  if (seasonalDynamic) withWorldReceiverLight(context, celestialPass.renderer!.frames, frameAmbient, drawWind);
  else drawWind();
  if (dynamicLighting) {
    renderItems += weatherEffects.drawCloudShadows(context, renderWeather, weatherVisualTick, cameraX, cameraY, scale,
      viewportWidth, viewportHeight, frameSky.sun.intensity);
  }
  weatherStageMs += performance.now() - windWeatherStartedAt;
  renderMetrics.recordStage('weather', weatherStageMs);
  if (!dynamicLighting) {
    const basicStartedAt = performance.now();
    // BUG-061: Basic keeps object light as hard-edged, two-band pools in its one multiply pass (owner approved).
    basicObjectLight.composite(context, frame.layout.width, frame.layout.height, scale, cameraX, cameraY, frameAmbient, pointLights);
    renderMetrics.recordStage('lightingComposite', performance.now() - basicStartedAt);
  } else if (!seasonalDynamic) {
    // Original one-pass lightmap: baked sprite shadows plus object illumination.
    lightmap.composite(context, cameraX, cameraY, scale);
    // The camera shows the rock above a Delve room, where the lightmap of the room ends.
    if (activeSpaceDefinition.rogueRoom !== undefined && cameraY < 0) shadeAboveRoom(context, frameAmbient, cameraX, cameraY, worldPixels, scale);
    renderMetrics.recordStage('lightingComposite', lightmap.compositeMs);
  }
  spellStage.compose(context, cameraX, cameraY, scale, frameAmbient, dynamicLighting);
  travel.stage.compose(context, cameraX, cameraY, scale, frameAmbient, dynamicLighting);
  shelfGlow?.();
  // What an enemy is about to do can be seen at night as well: its warning once more, faintly, over the darkness.
  const signs=fightSigns.length===0?0:warningOverDark(frameAmbient);
  if(signs>0){context.save();context.globalAlpha*=signs;for(const draw of fightSigns)draw();context.restore();}
  // Selection markers, tile reticles, aim guides and debug overlays are interface:
  // drawn after the lighting pass so night and shade never dim them. The unified
  // model lights each receiver as it draws, so it reaches the same result.
  const markersHidden = interfaceHidden || sceneStage.hidesHud;
  const markerTarget = selectedEntityTarget;
  const markedTarget = markerTarget === null ? undefined
    : targetableEntities.find((entity) => sameEntityTarget(entity.target, markerTarget));
  const pointedEntity = worldPointer === null || overhead === 'off' || overworldUi.openWindow !== null ? null
    : entityTargetAtWorldPoint(cameraX + worldPointer.x / worldZoom, cameraY + worldPointer.y / worldZoom, targetableEntities);
  const bars: readonly HealthBar[] = markersHidden || overhead === 'off' ? [] : healthBars.show({ snapshot, entities: targetableEntities, feet: shownFeet, players: shownPlayers, looked: [pointedEntity, selectedEntityTarget], now: renderStarted,
    speciesOf: id => wildlifeProfile(snapshot, id)?.species, huntedHealth: id => snapshot.npcs.get(id)?.kind === SERPENT ? network.seaHuntOf(id)?.maximumHealth : undefined });
  drawHealthBars(context, bars, cameraX, cameraY, scale);
  if (!markersHidden && markedTarget !== undefined) {
    drawSelectedEntityMarker(context, markedTarget, cameraX, cameraY, scale);
  }
  const farmItem = selectedItem(snapshot);
  const placementItemDefinition = liveItemDefinition(snapshot, farmItem);
  const placementContentDefinition = liveItemContentDefinition(snapshot, farmItem);
  const farmToolAction = selectedFarmToolAction(placementContentDefinition);
  const fishingToolAction = selectedFishingToolAction(placementContentDefinition);
  const farmTileSelected = farmToolAction !== null
    || placementItemDefinition?.tags.includes('item.seed') === true
    || placementItemDefinition?.tags.includes('item.farming.compost') === true
    || placementItemDefinition?.tags.includes('item.farming.straw') === true;
  const tileToolSelected = farmTileSelected || fishingToolAction !== null;
  const pack = campPackAction(farmItem, network.campPitched);
  const campSelected = pack !== null;
  const placeableSelected = campSelected || carriedChest(snapshot) !== null
    || carriedCarriableCombatTarget(snapshot) !== null
    || carriedCarriablePlaceable(snapshot) !== null
    || (!farmTileSelected
      && selectedItemLifecycleAction(placementContentDefinition, 'place') !== null);
  const interactionTarget = campSelected ? campTarget() : tileToolSelected || placeableSelected ? placementTarget(placementItemDefinition?.tags) : null;
  farmDeedAim = null;
  campRefusal = 'camp_needs_ground';
  const farmTarget = farmTileSelected ? interactionTarget : null;
  if (!markersHidden && !debugEntitiesHidden && interactionTarget !== null && localMount(snapshot) === null
    && overworldUi.openWindow === null && !chatOverlay.isOpen) {
    const deedSelected = placementItemDefinition?.tags.includes('item.homestead_deed') === true;
    const boatSelected = placementItemDefinition?.tags.includes('vehicle.boat') === true;
    const outsideToolReach = tileToolSelected && tileToolInputOutOfReach(
      runtimeToolDefinition(snapshot.content.registry, farmItem), predicted?.position ?? { x: 0, y: 0 },
      interactionTarget, network.ownPosition(),
    );
    const carriedPlacement = carriedCarriablePlaceable(snapshot);
    const footprintReference = carriedPlacement ?? (carriedChest(snapshot) !== null
      || carriedCarriableCombatTarget(snapshot) !== null ? undefined : { kind: selectedItem(snapshot) });
    const blocked = outsideToolReach || (fishingToolAction !== null
      ? fishingTargetBlocked(interactionTarget)
      : boatSelected
      ? boatPlacementTileBlocked(snapshot, interactionTarget)
      : deedSelected
      ? homesteadPlacementBlocked(snapshot, interactionTarget)
      : placeableSelected && placementTileBlocked(snapshot, interactionTarget, false, footprintReference));
    const previewTiles = deedSelected
      ? homesteadMarkerPlacementTiles(interactionTarget.tileX, interactionTarget.tileY)
      : placeableSelected && !boatSelected && footprintReference !== undefined
        ? runtimeObjectFootprintTiles(snapshot.content.registry, { ...footprintReference, ...interactionTarget }, 'placement')
        : [interactionTarget];
    // A ship goes to where it has room: that tile is shown as well.
    const berth = boatSelected && !blocked ? boatBerth(snapshot, interactionTarget) : null;
    const berthTile = berth === null ? interactionTarget : { tileX: Math.floor(berth.x / TILE_SIZE_FIXED), tileY: Math.floor(berth.y / TILE_SIZE_FIXED) };
    const shownTiles = berthTile.tileX === interactionTarget.tileX && berthTile.tileY === interactionTarget.tileY ? previewTiles : [...previewTiles, berthTile];
    const store = network.chunkTerrainStore;
    if (campSelected) {
      if (store && predicted && activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID && !network.ownPosition()?.deck) {
        campRefusal = campPreview.at(interactionTarget, predicted.position, store, snapshot, landRegions(), campVisitorVisible);
      }
      drawFarmPlot(context, { plot: farmPlotRound(interactionTarget.tileX, interactionTarget.tileY), allowed: campRefusal === null },
        (x, y) => projectionAt(x * 16 + 8, (y + 1) * 16 - 0.001), cameraX, cameraY, scale, '#90ed83');
      renderItems += 1;
    } else if (FARM_LAND_OPEN && deedSelected && store !== undefined) {
      farmDeedAim = farmDeedPreview.at(interactionTarget.tileX, interactionTarget.tileY, farmDeedWorld(store, snapshot.content.registry, snapshot.portals, snapshot.homesteads, (placementContentDefinition?.economy.buy ?? 0) / Number(BRONZE_PER_GOLD)), performance.now());
      if (farmDeedAim !== null) drawFarmPlot(context, farmDeedAim, (tileX, tileY) => projectionAt(tileX * 16 + 8, (tileY + 1) * 16 - 0.001), cameraX, cameraY, scale);
      renderItems += 1;
    } else for (const tile of shownTiles) {
      drawInteractionTileReticle(
        context,
        blocked ? art.uiSkin.selectorDeny : art.uiSkin.selectorNeutral,
        tile.tileX,
        tile.tileY,
        cameraX,
        cameraY,
        scale,
        projectionAt(tile.tileX * 16 + 8, (tile.tileY + 1) * 16 - 0.001),
      );
      renderItems += 1;
    }
  }
  const cellarWallTarget = targetCellarWall(snapshot);
  if (!markersHidden && !debugEntitiesHidden && cellarWallTarget !== null && localMount(snapshot) === null
    && overworldUi.openWindow === null && !chatOverlay.isOpen) {
    drawInteractionTileReticle(
      context,
      art.uiSkin.selectorNeutral,
      cellarWallTarget.tileX,
      cellarWallTarget.tileY,
      cameraX,
      cameraY,
      scale,
      projectionAt(cellarWallTarget.tileX * 16 + 8, (cellarWallTarget.tileY + 1) * 16 - 0.001),
    );
    renderItems += 1;
  }
  if (!interfaceHidden && !debugEntitiesHidden && selectedAimedUseAction(snapshot) !== null
    && overworldUi.openWindow === null && !chatOverlay.isOpen
    && drawBowAimGuide(
      context,
      cameraX,
      cameraY,
      scale,
      projectionAt,
    )) renderItems += 1;
  if (!interfaceHidden && !debugEntitiesHidden) {
    const scene: LureScene = { context, spaceId: activeSpaceDefinition.spaceId, cameraX, cameraY, scale, tick: renderTickClock.renderTick, projectedY: (x, y, deck) => y - projectionOn(x, y, deck) };
    renderItems += lureThrows.drawRings(scene, reducedMotionPreference.matches || readReducedMotion());
    if (far === null && !touchControls.available && overworldUi.openWindow === null && !chatOverlay.isOpen && !homesteadBuildMode && localMount(snapshot) === null && worldPointer !== null
      && lureThrows.drawAim(scene, selectedItem(snapshot), ownStanding(), lureAim(), worldCollision)) renderItems += 1;
  }
  if (!debugEntitiesHidden) for (const look of network.spyglassLooks()) {
    const at = renderedPlayerAnchors.get(look.identity.toHexString());
    if (at === undefined || look.spaceId !== activeSpaceDefinition.spaceId) continue;
    drawRaisedSpyglass(context, (at.x - cameraX) * scale, (at.y - cameraY) * scale, scale, look.way);
    renderItems += 1;
  }
  if (!interfaceHidden && !debugEntitiesHidden && far === null) {
    const guarded = performance.now() < perfectGuardUntilMs;
    const glint = guarded ? 5 : liveItemDefinition(snapshot, selectedItem(snapshot))?.tags.includes('item.melee_weapon') !== true ? null
      : powerSwingGlintSize(combatSkills(snapshot).powerSwing,
        snapshot.stats?.lastSwingTick ?? 0n, presentationAuthorityTick(snapshot.clock?.authorityTick, latestPositionAuthorityTick));
    if (glint !== null) {
      drawSkillGlint(context, (localX + 7 - cameraX) * scale,
        (localTerrainContactY - 17 - ownProjectionAt(localX, localTerrainContactY) - cameraY) * scale, scale, glint, guarded ? '#9fdcff' : '#ffd34e');
      renderItems += 1;
    }
  }
  if (!interfaceHidden && !debugEntitiesHidden) renderItems += drawOwnGlints(context, snapshot.ownShown, {
    spaceId: activeSpaceDefinition.spaceId, x: ownX, y: ownContactY, nowMs: performance.now(), still: reducedMotionPreference.matches || readReducedMotion() || readReducedFlashes(),
    cameraX, cameraY, scale, projectedWorldY: (x, y) => y - projectionAt(x, y),
  });
  if (!interfaceHidden && !debugEntitiesHidden) for (const { npcId, untilTick } of network.animalFriends) {
    const npc = untilTick > (snapshot.clock?.authorityTick ?? 0n) ? snapshot.npcs.get(npcId) : undefined;
    if (npc === undefined || npc.spaceId !== activeSpaceDefinition.spaceId || npc.health === 0) continue;
    const shown = npcDisplay.get(npcId) ?? npc;
    const x = shown.x / FIXED_UNITS_PER_PIXEL, y = shown.y / FIXED_UNITS_PER_PIXEL;
    drawFriendHeart(context, (x - cameraX) * scale, (y - 32 - projectionOn(x, y, shown.deck) - cameraY) * scale, scale);
    renderItems += 1;
  }
  if (!interfaceHidden && !debugEntitiesHidden && far === null && predicted !== null) {
    const alpha = whisperArrowAlpha(standingStill.observe(predicted.position, performance.now()));
    const tileX = Math.floor(predicted.position.x / TILE_SIZE_FIXED), tileY = Math.floor(predicted.position.y / TILE_SIZE_FIXED);
    const target = alpha <= 0 ? null : caveWhispererTarget([
      ...spaceEntrances(snapshot.content.registry, activeSpaceDefinition.spaceId, snapshot.portals)
        .filter(entrance => forestMarker(nearSight?.forest, entrance.tileX, entrance.tileY) && !(eyes?.still ?? roomsShown)?.hides(entrance.tileX * 16 + 8, entrance.tileY * 16 + 8)),
      ...(snapshot.rogueRun?.phase === 'doors' ? [...snapshot.rogueRoomExits].map(exit => ({ tileX: exit.tileX, tileY: exit.tileY, leads: 'outside' as const })) : []),
    ], explorerSkills(snapshot).caveWhisperer, activeSpaceDefinition.environment === 'outdoor', tileX, tileY);
    if (target !== null && (target.tileX !== tileX || target.tileY !== tileY)) {
      drawWhisperArrow(context, (localX - cameraX) * scale,
        (localTerrainContactY - 8 - ownProjectionAt(localX, localTerrainContactY) - cameraY) * scale, scale,
        target.tileX - tileX, target.tileY - tileY, alpha);
      renderItems += 1;
    }
  }
  if (!interfaceHidden && debugCollision) {
    const activeElevation = terrainElevationAtWorldFoot(terrain, localX, localTerrainContactY);
    drawCollisionOverlay(
      context,
      cameraX,
      cameraY,
      scale,
      frame.layout.width,
      frame.layout.height,
      terrain,
      activeElevation,
      !debugEntitiesHidden,
    );
    if (!debugEntitiesHidden) drawPlayerCollisionOverlay(context, cameraX, cameraY, scale, snapshot, terrain);
    drawToolInteractionOverlay(context, cameraX, cameraY, scale, snapshot, terrain, {
      x: localX * FIXED_UNITS_PER_PIXEL, y: localY * FIXED_UNITS_PER_PIXEL,
    });
    if (debugTerrainPoint !== null && terrainInspector !== null) {
      const draft = terrainInspector.inspectTerrainAtProjectedPoint(
        terrain,
        debugTerrainPoint.worldX,
        debugTerrainPoint.worldY,
        activeElevation,
        false,
      );
      const selectedScreenX = Math.round((draft.tileX * 16 - cameraX) * scale);
      const selectedScreenY = Math.round((draft.tileY * 16
        - (activeElevation - terrainBaseDatum(terrain))
          * terrainVisualProjectionRowsPerLevel(terrain) * 16 - cameraY) * scale);
      context.save();
      context.strokeStyle = '#fff36a';
      context.lineWidth = Math.max(1, scale);
      context.strokeRect(selectedScreenX, selectedScreenY, 16 * scale, 16 * scale);
      context.restore();
    }
  }
  // The ring of the spyglass covers all that lies outside its round, so there is no fog to draw.
  if (far === null) explored?.draw(context, cameraX, cameraY, frame.layout.width, frame.layout.height, scale, localX, projectedLocalY,
    frameAmbient);
  const finalWorldCompositeStartedAt = performance.now();
  renderer.compositeWorld();
  hasRenderedWorldFrame = true;
  renderMetrics.recordStage(
    'finalWorldComposite',
    performance.now() - finalWorldCompositeStartedAt,
  );
  renderItems += 1;

  const uiModelStartedAt = performance.now();
  frameReady = undefined; frameReady = worldClientReady();
  const canvasUiWidth = renderer.cssWidth / uiScale;
  const canvasUiHeight = renderer.cssHeight / uiScale;
  const uiWidth = hudViewport.width / uiScale;
  const uiHeight = hudViewport.height / uiScale;
  const uiOriginX = safeAreaInsets.left / uiScale;
  const uiOriginY = safeAreaInsets.top / uiScale;
  const uiContext = renderer.beginUi(uiScale);
  const canvasDpr = uiContext.canvas.width / Math.max(1, renderer.cssWidth);
  const sceneScreen = sceneStage.screenState(uiContext.canvas.width, uiContext.canvas.height, (wx, wy) => ({
    x: anchorOffsetX(wx) * worldZoom * canvasDpr,
    y: anchorOffsetY(wy - projectionAt(wx, wy)) * worldZoom * canvasDpr,
  }));
  if (sceneScreen !== null) {
    sceneScreenPainter.draw(uiContext, { x: 0, y: 0, width: uiContext.canvas.width, height: uiContext.canvas.height }, worldZoom * canvasDpr, sceneScreen);
  }
  const sceneWords = sceneStage.words();
  if (sceneWords !== null) {
    drawSceneWords(uiContext, kitArt.pixel, canvasUiWidth, canvasUiHeight, sceneWords.body, sceneWords.level, sceneWords.on, escort ? canvasUiWidth : undefined);
  }
  sceneSkip.update(sceneStage.canSkip, uiWidth, uiHeight);
  const interaction = targetInteraction(snapshot);
  const handsChest = carriedChest(snapshot);
  const handsCombatTarget = carriedCombatTarget(snapshot);
  const handsPlaceable = carriedPlaceable(snapshot);
  const facedCombatTarget = targetFacedCombatTarget(snapshot);
  const groundLightItem = targetGroundItemUse(snapshot);
  const selectedLight = equippedLightRow(snapshot);
  const equippedLightUseAction = selectedLight === null ? null : selectedItemLifecycleAction(
    liveItemContentDefinition(snapshot, selectedLight.itemKind),
    'equipmentUse',
  );
  const farmSoil = farmTarget === null ? undefined
    : snapshot.soil.get(farmSoilKey(
      farmTarget.tileX, farmTarget.tileY, activeSpaceDefinition.spaceId,
    ));
  const farmCrop = farmTarget === null ? undefined
    : snapshot.crops.get(farmSoilKey(
      farmTarget.tileX, farmTarget.tileY, activeSpaceDefinition.spaceId,
    ));
  const farmCropDefinition = cropDefinitionForSnapshot(snapshot, farmCrop?.cropKind ?? '');
  const farmCropGrowth = farmCrop === undefined || farmSoil === undefined || farmCropDefinition === null
    ? null
    : cropGrowthAt(
      farmCropDefinition,
      farmCrop.growthTicks,
      farmCrop.growthUpdatedAtTick,
      farmSoil.wateredAtTick,
      renderAuthorityTick,
      farmSoil.watered,
      cropAutomaticallyWateredForSnapshot(snapshot, farmCrop.spaceId, farmCrop.tileX, farmCrop.tileY),
      cropCalendarOffsetForSnapshot(snapshot),
      winterCover(cropGreenhouseProtectedForSnapshot(snapshot, farmCrop.spaceId), farmCrop),
    );
  const cropForecast = farmCrop === undefined || farmSoil === undefined || farmCropDefinition === null || farmTarget === null || !readsStars(snapshot) ? null
    : cropStars(snapshot.content.registry, {
      definition: farmCropDefinition, plantedAtTick: farmCrop.plantedAtTick, growthTicks: farmCrop.growthTicks, growthUpdatedAtTick: farmCrop.growthUpdatedAtTick,
      composted: farmCrop.composted, strawAtTick: farmCrop.strawAtTick, watered: farmSoil.watered, wateredAtTick: farmSoil.wateredAtTick,
      automaticallyWatered: cropAutomaticallyWateredForSnapshot(snapshot, farmCrop.spaceId, farmCrop.tileX, farmCrop.tileY),
      calendarOffsetTicks: cropCalendarOffsetForSnapshot(snapshot), greenhouse: cropGreenhouseProtectedForSnapshot(snapshot, farmCrop.spaceId),
      land: landKindHere(farmTarget.tileX, farmTarget.tileY), farmingLevel: farmingLevelNow(snapshot), authorityTick: renderAuthorityTick,
    });
  const farmPrompt = withGrowersNote(farmActionPrompt({
    targeted: farmTarget !== null,
    selectedTool: farmToolAction?.mode ?? null,
    digGround: farmToolAction?.mode === 'dig' && farmTarget !== null ? targetDigGround(farmTarget) : null,
    seedSelected: liveItemDefinition(snapshot, farmItem)?.tags.includes('item.seed') === true,
    compostSelected: liveItemDefinition(snapshot, farmItem)?.tags.includes('item.farming.compost') === true,
    cropComposted: farmCrop?.composted === true,
    strawSelected: liveItemDefinition(snapshot, farmItem)?.tags.includes('item.farming.straw') === true,
    strawRefusal: farmCrop === undefined || farmCropDefinition === null ? null
      : strawRefusal(farmCropDefinition, farmCrop, cropGreenhouseProtectedForSnapshot(snapshot, farmCrop.spaceId), farmCropGrowth?.mature === true),
    treePlanting: treePlantingPrompt(snapshot.content.registry, farmItem, kind => carriedCount(snapshot, kind)),
    seedRefusal: liveItemDefinition(snapshot, farmItem)?.tags.includes('item.seed') === true
      ? cropPlantingRefusal(runtimeCropDefinitionForSeed(snapshot.content.registry, farmItem), activeSpaceDefinition.generator === 'cellar') : null,
    underground: activeSpaceDefinition.generator === 'cellar',
    soilExists: farmSoil !== undefined,
    soilWatered: farmSoil !== undefined && farmSoil.watered
      && renderAuthorityTick < farmSoil.wateredAtTick + CROP_WATERING_TICKS * BigInt(4 + Math.min(3, estateFarmingSkills(snapshot).tenderHand)) / 4n,
    cropName: farmCropDefinition?.displayName ?? null,
    cropMature: farmCropGrowth?.mature === true,
    cropWatered: farmCropGrowth?.watered === true,
    cropAsleep: farmCropGrowth?.asleep === true,
    cropWinter: farmCropGrowth === null ? null : !farmCropGrowth.inSeason ? 'waits' : farmCropGrowth.slowed ? 'straw' : null,
    outOfReach: farmToolAction !== null && ignoreDistantTileToolInput(snapshot),
  }), cropForecast);
  const farmGate = targetOwnedHomesteadGate(snapshot);
  const nearbyCampfire = targetCampfire(snapshot);
  const actionPlaceable = targetPlaceable(snapshot);
  const selectedContentDefinition = liveItemContentDefinition(snapshot, selectedItem(snapshot));
  const selectedDefinition = liveItemDefinition(snapshot, selectedItem(snapshot));
  const selectedPlaceAction = selectedItemLifecycleAction(selectedContentDefinition, 'place');
  const selectedPlaceIsFarmAction = selectedDefinition?.tags.includes('item.seed') === true
      || selectedDefinition?.tags.includes('item.farming.compost') === true
      || selectedDefinition?.tags.includes('item.farming.straw') === true
    || selectedFarmToolAction(selectedContentDefinition, selectedPlaceAction) !== null;
  const selectedPlacePrompt = selectedPlaceIsFarmAction ? null
    : selectedItemLifecyclePrompt(selectedContentDefinition, 'place');
  const selectedRepairPrompt = actionPlaceable !== null
    && objectHasAuthoredTag(snapshot.content.registry, actionPlaceable, 'station.anvil')
    ? selectedItemLifecyclePrompt(selectedContentDefinition, 'useWith', 'F', selectedRepairCost(snapshot))
    : null;
  const plantCareLine = plantToTendPrompt(snapshot);
  const basePrompt = debugEntitiesHidden || npcInteractionUi.active ? null
    : network.ownPosition()?.actionKind==='sitting' ? '[E] Stand / move to stand'
    : farmGate !== null ? `[F] ${FARM_WAY_WORDS[nextFarmWay(farmGate.way)].offer}`
    : handsCombatTarget !== null ? '[F] Place Archery Target'
      : facedCombatTarget !== null ? '[F] Carry Archery Target'
        : handsPlaceable !== null ? `[F] Place ${liveItemLabel(snapshot, handsPlaceable.kind)}`
        : handsChest !== null ? '[F] Place chest'
          : selectedPlacePrompt !== null ? selectedPlacePrompt
            : actionPlaceable !== null
              && objectHasAuthoredTag(snapshot.content.registry, actionPlaceable, 'station.anvil')
              ? selectedRepairPrompt ?? `[F] Carry ${liveItemLabel(snapshot, actionPlaceable.kind)}`
              : plantCareLine !== null ? plantCareLine
              : (farmToolAction !== null || selectedDefinition?.tags.includes('item.farming.compost') === true || selectedDefinition?.tags.includes('item.farming.straw') === true) && farmPrompt !== null
                ? farmPrompt
              : interaction === null ? farmPrompt : interaction.prompt;
  const groundItemUseAction = groundLightItem === null ? null : selectedItemLifecycleAction(
    liveItemContentDefinition(snapshot, groundLightItem.itemKind),
    'worldItemUse',
  );
  const hotbarLightEquip = selectedLightEquipRequest(selectedContentDefinition, selectedItemRow(snapshot));
  const namesLightKey = heldLightHint.shown(selectedLight?.itemKind ?? null, renderStarted);
  const lightPrompt = groundLightItem !== null && groundItemUseAction !== null
    ? `[F] Turn ${groundLightItem.lit ? 'off' : 'on'} ${liveItemLabel(snapshot, groundLightItem.itemKind)}`
    : hotbarLightEquip !== null ? `[F] Equip ${liveItemLabel(snapshot, selectedItem(snapshot))}`
    : namesLightKey && selectedLight !== null && equippedLightUseAction !== null
      ? `[F] Turn ${selectedLight.lit ? 'off' : 'on'} ${liveItemLabel(snapshot, selectedLight.itemKind)}`
      : null;
  const selectedWorldTool = selectedItemSpeaksOfItsTarget(selectedContentDefinition);
  const selectedWoodcuttingAction = selectedWoodcuttingUseWithAction(selectedContentDefinition);
  const ropePrompt = localMount(snapshot) === null ? climbingRopes.prompt(selectedItem(snapshot), activeSpaceDefinition.spaceId, ownClimber(), openLand, () => climbStrength(snapshot)) : null;
  const selectedUsePrompt = lockBreaking.prompt(breakingView(snapshot)) ?? (selectedWorldTool ? null : selectedItemUsePrompt(
    selectedContentDefinition,
  ) ?? magicItemPrompt(selectedItem(snapshot), spellBook(snapshot.content.registry), selectedContentDefinition?.displayName)
    ?? ropePrompt
    ?? lureThrows.prompt(selectedItem(snapshot))
    ?? (isSpyglass(selectedContentDefinition) ? `[F] Look through the ${selectedContentDefinition!.displayName}` : null));
  const promptBase = basePrompt;
  const campfireAlreadyInPrompt = interaction?.payload?.kind === 'placeable'
    && nearbyCampfire?.targetKind === 'placeable'
    && interaction.payload.placeable.id === nearbyCampfire.id;
  const campfirePrompt = nearbyCampfire === null || campfireAlreadyInPrompt
    ? null
    : nearbyCampfire.targetKind === 'placeable'
      && !nearbyCampfire.authoredLandmark
      && selectedWoodcuttingAction !== null
      ? '[F] Break campfire with axe'
      : `[F] ${nearbyCampfire.lit ? 'Extinguish' : 'Light'} campfire`;
  const actionPrompt = promptBase === null ? campfirePrompt
    : campfirePrompt === null ? promptBase : `${promptBase}  ${campfirePrompt}`;
  const changePrompt = debugEntitiesHidden || targetToChange(snapshot, selectedContentDefinition) === null ? null
    : selectedItemLifecyclePrompt(selectedContentDefinition, 'secondary');
  const targetPrompt = changePrompt !== null ? [actionPrompt, changePrompt].filter(Boolean).join('  ')
    : lightPrompt === null
    || (interaction?.payload?.kind === 'world_item'
      && selectedItemLifecycleAction(
        liveItemContentDefinition(snapshot, interaction.payload.item.itemKind),
        'worldItemUse',
      ) !== null)
    ? actionPrompt
    : actionPrompt === null ? lightPrompt : `${actionPrompt}  ${lightPrompt}`;
  // The authority resolves selected-item handlers before target handlers. Show
  // the same single winning F action. E remains independently available and
  // must describe the exact target selected by the E-key handler.
  const nearbyPrompt = debugEntitiesHidden || npcInteractionUi.active
    || interaction === null
    ? null : interaction.prompt;
  const contextualPrompt = pack && !debugEntitiesHidden && !npcInteractionUi.active
    ? pack.prompt(nearbyPrompt, campRefusal)
    : worldActionPrompt(nearbyPrompt, selectedUsePrompt ?? targetPrompt);
  const furniture = debugEntitiesHidden || npcInteractionUi.active ? null : heldFurniture(snapshot);
  const furniturePrompt = furniture === null ? null
    : furniturePlacementPrompt(furniture.place, liveItemLabel(snapshot, furniture.itemKind), touchControls.available);
  // At home the held piece wins F, as in the key handler. Elsewhere it only explains itself when nothing else is on offer.
  const cellLock = interaction?.kind === 'town_lock' ? nearbyPrompt : null;
  const sitting = townLaw.sitting(town, cellLock);
  const worldPrompt = sitting !== null ? sitting : furniture?.place === 'ready' ? worldActionPrompt(nearbyPrompt, furniturePrompt)
    : withWallHint(contextualPrompt ?? furniturePrompt, localMount(snapshot) === null && predicted !== null && !debugEntitiesHidden && ropePrompt === null
      ? climbingRopes.wallHint(activeSpaceDefinition.spaceId, ownClimber(), openLand, () => climbStrength(snapshot)) : null);
  const armedSpell = spellCaster.armed === null ? undefined : spellBook(snapshot.content.registry).spells.get(spellCaster.armed);
  const prompt = sceneStage.hidesHud ? null : far !== null ? touchControls.available ? '[E] Lower the glass' : '[WASD] Look around  [E] Lower the glass'
    : armedSpell !== undefined ? spellTargetPrompt(armedSpell, touchControls.available)
    : homesteadBuildMode
    ? buildModePrompt(touchControls.available, activeSpaceDefinition.generator === 'residence', contextualPrompt)
    : worldPrompt;
  // Why one should not go in, under the prompt of the door or alone at the line on the floor.
  const promptNote = sceneStage.hidesHud || far !== null || homesteadBuildMode || debugEntitiesHidden || npcInteractionUi.active || sitting !== null ? null
    : interaction?.payload?.kind === 'portal' ? closedDoorNote(snapshot, interaction.payload.portal) : privateAreas.line(areaView(snapshot));
  const { authorityTick, calendarTick } = snapshotTimingClocks(snapshot);
  const activeProcessorTiming = snapshot.activePlaceable === null
    ? null : processorTiming(snapshot, snapshot.activePlaceable, authorityTick);
  const activeProcessorInterface = activeProcessorTiming === null
    ? null : processorInterfaceForAdapter(activeProcessorTiming.adapter);
  const activeFurnaceRemaining = activeProcessorTiming?.adapter === 'smelting'
    ? activeProcessorTiming.remaining : null;
  const activeCookingRemaining = activeProcessorTiming?.adapter === 'campfire_cooking'
    ? activeProcessorTiming.remaining : null;
  const activeCellarInterface = activeProcessorInterface === 'press'
    || activeProcessorInterface === 'fermentation' ? activeProcessorInterface : null;
  const estateVintageBasePrice = [...snapshot.content.registry.items.values()]
    .find((definition) => definition.economy.salePremium === 'estate_vintage')?.economy.sell ?? 0;
  const vintage = estateVintageTier(
    homesteadUpgradeRank(snapshot, 'vintage'),
    BigInt([...snapshot.content.registry.processes.values()]
      .find(({ adapter }) => adapter === 'fermentation')?.ticksPerUnit ?? 0),
    estateVintageBasePrice,
  );
  const activeCellarRemaining = activeCellarInterface === null
    ? null : activeProcessorTiming?.remaining ?? null;
  const calendar = calendarAtTick(Number(calendarTick) * SIM_STEPS_PER_AUTHORITY_TICK);
  const weatherMode = worldWeatherMode();
  const onlinePlayers = onlinePlayerEntries(snapshot);
  // Use one projection for this frame. A prediction or an authoritative
  // inventory change gives another one.
  const playerLoadout = snapshotLoadout(snapshot);
  const playerVitals = resolvedPlayerVitals(snapshot, playerLoadout);
  const ownProfile = snapshot.identityHex === null ? undefined : snapshot.profiles.get(snapshot.identityHex);
  const appearanceCatalog = runtimePlayerAppearanceCatalog(snapshot.content.registry);
  const appearance = ownAppearanceSelection(snapshot);
  const skillTracksByKind = new Map([...snapshot.skillTracks].map((row) => [row.track, row]));
  const skillTracks = SKILL_TRACKS.map((track) => {
    const row = skillTracksByKind.get(track);
    return {
      track,
      experience: row?.experience ?? 0n,
      spentPoints: row?.spentPoints ?? 0,
      bonusPoints: row?.bonusPoints ?? 0,
      respecCount: row?.respecCount ?? 0,
    };
  });
  const skillRanks = [...snapshot.skillNodes]
    .filter((row) => isSkillTrack(row.track))
    .map((row) => ({ nodeId: row.nodeId, rank: row.rank }));
  const trainedRanks = trainedSkillRanks(snapshot);
  const personalFarmingSkills = farmingEffects(snapshot.content.registry, trainedRanks);
  const skillCapabilities = skillCapabilitiesOf(snapshot.content.registry, trainedRanks);
  const targetVitals = selectedTargetVitals(snapshot);
  if (selectedEntityTarget !== null && targetVitals === undefined) selectedEntityTarget = null;
  // Keep the authored dialogue and the E/F action labels intact. Selection
  // also reaches residents who have no merchant interaction.
  const remarkOf = (npc: Parameters<typeof runtimeNpcDefinition>[1] & { readonly id: bigint; readonly wanderDirection: string } | undefined) => npc && personRemark(runtimeNpcDefinition(snapshot.content.registry, npc), npc, {
    authorityTick: snapshot.clock?.authorityTick ?? 0n, calendarTick, season: calendar.season, sky: weatherVisualState(weatherMode, calendarTick, worldWindDirection(), worldDayMinutes()), statistics: snapshot.playerStatistics, quests: snapshot.quests,
  });
  const speaker = interaction?.payload?.kind === 'merchant' ? interaction.payload.npc
    : selectedEntityTarget?.kind === 'npc' ? snapshot.npcs.get(selectedEntityTarget.id) : undefined;
  const aside = speaker && !debugEntitiesHidden && !npcInteractionUi.active && !homesteadBuildMode && !privateAreas.noticed()
    ? residentWords(runtimeNpcDefinition(snapshot.content.registry, speaker), speaker, () => remarkOf(speaker)) : undefined;
  const effectAuthorityTick = snapshot.clock?.authorityTick ?? 0n;
  const visibleEffects = [...snapshot.effects]
    .filter((effect) => effect.expiresTick > effectAuthorityTick
      && runtimeEffectDefinition(snapshot.content.registry, effect.effectKind) !== null)
    .sort((left, right) => left.appliedTick > right.appliedTick ? -1 : left.appliedTick < right.appliedTick ? 1 : 0)
    .map((effect) => {
      const definition = runtimeEffectDefinition(snapshot.content.registry, effect.effectKind);
      if (definition === null) return null;
      const remainingTicks = Number(effect.expiresTick - effectAuthorityTick);
      return {
        effectKind: effect.effectKind,
        name: definition.name,
        stacks: effect.stacks,
        harmful: definition.modifiers.length > 0 && definition.modifiers.every(({ value }) => value < 0),
        remainingTicks,
        durationTicks: definition.durationTicks,
      };
    }).filter((effect): effect is NonNullable<typeof effect> => effect !== null);
  const quests = questLogEntries(snapshot);
  const trackedQuests = questTrackerEntries(quests);
  const hunger = snapshot.survival === null
    ? HUNGER_MAX_CENTI
    : Math.max(0, Math.min(HUNGER_MAX_CENTI, snapshot.survival.hungerCenti));
  const capacityEquipment = snapshot.playerCells.get({ container: 'equipment', index: BACKPACK_EQUIPMENT_INDEX });
  const authoredInventoryCapacity = equippedBackpackCapacity(snapshot.content.registry, capacityEquipment);
  // The world's own rule (BUG-054, Uncapped Storage step 5): the bag (at least 8), or more debug slots; no 20 clamp.
  const backpackSlotCapacity = clientBackpackSlotCapacity(snapshot.content.registry, capacityEquipment,
    snapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(snapshot).deepPockets);
  const activeChestPlaceable = snapshot.activeChest === null
    ? null : snapshot.placeables.get(snapshot.activeChest.id) ?? null;
  const modelPlaceableFrameId = activeObjectFrameId(snapshot.content.registry, snapshot.activePlaceable);
  const modelPlaceableFrame = modelPlaceableFrameId === null
    ? null : snapshot.content.registry.frames.get(modelPlaceableFrameId) ?? null;
  const activeFrameId = snapshot.hearthStashOpen ? 'frame:hearth_stash' : snapshot.activeChest === null
    ? modelPlaceableFrame?.presentation?.surface === 'entity' ? modelPlaceableFrame.id : null
    : activeObjectFrameId(snapshot.content.registry, activeChestPlaceable ?? {
      kind: 'chest', definitionId: 'object:chest',
    });
  const activeFramePlaceable = snapshot.activeChest === null ? snapshot.activePlaceable : activeChestPlaceable;
  // The open container's size, so a frame pane bound to `entitySlots: all` shows every slot (Uncapped Storage step 3):
  // the stash's authored capacity, the chest's or placeable's object container, or a legacy `world_chest` row's fixed
  // chest storage (as the world's legacy chest rules use).
  const openEntityCapacity = snapshot.hearthStashOpen
    ? activeHearthLobbyDefinition(snapshot.content.registry)?.stashCapacity
    : snapshot.activeChest !== null && activeChestPlaceable === null ? CHEST_STORAGE_CAPACITY
      : placeableObjectDefinition(snapshot.content.registry, activeFramePlaceable ?? { kind: '' })?.components.container?.slotCount;
  const openEntitySize = snapshot.activeChest !== null && activeChestPlaceable === null ? runtimeItemContainerSize(snapshot.content.registry, 'chest')
    : activeFramePlaceable === null ? null : runtimeObjectContainerSize(snapshot.content.registry, placeableObjectDefinition(snapshot.content.registry, activeFramePlaceable));
  const activeFrameProgress = activeProcessorTiming?.progress ?? 0;
  const inventoryFrameState = processJobFrameState(snapshot.content.registry, snapshot.cookingJob, authorityTick);
  const frameJob = snapshot.activeChest === null && processJobMatchesFrame(
    snapshot.cookingJob, activeFramePlaceable,
    snapshot.cookingJob === null ? undefined : snapshot.campfires?.get(snapshot.cookingJob.targetId),
  ) ? snapshot.cookingJob : null;
  renderMetrics.recordStage('uiModel', performance.now() - uiModelStartedAt);
  const cargoMount = localMount(snapshot);
  const shipHold = cargoMount && runtimeNpcMount(snapshot.content.registry, cargoMount)?.adapter === 'boat'
    ? cargoShown(snapshot.shipHolds?.get(cargoMount.id), snapshot.filledCells) : openedCartHold(snapshot);
  shownCargoId = shipHold?.id; shownCargoBoat = shipHold?.boatId;
  const uiLayoutStartedAt = performance.now();
  readHomesteadMenus();
  const instruments = carriedInstruments(snapshot);
  // Only the named land outdoors; a room keeps its own name, and coming out of one is no arrival.
  const here = !snapshot.ownScene?.tries && localAuthority?.spaceId === activeSpaceDefinition.spaceId && island ? (() => {
    const tileX = Math.floor(localAuthority.x / TILE_SIZE_FIXED), tileY = Math.floor(localAuthority.y / TILE_SIZE_FIXED);
    // The chart names the home waters. A destination on another coast need not be the name of its sea.
    const land = regionWalk.step(landRegions(), tileX, tileY, () => localAuthority.spaceId === TOPSIDE_SPACE_ID
      && terrainBiomeAt(terrain, tileX, tileY) === 'water' ? seaHere(snapshot)?.name : undefined, renderStarted), { registry } = snapshot.content;
    const zone = zoneWalk.step((x, y) => zoneAt(registry, localAuthority.spaceId, x, y), tileX, tileY, renderStarted, ({ levels }) => zoneIsDangerous(levelBalance(registry), levels, ownFighterLevel(snapshot, renderStarted)));
    return { ...land, arrival: joinArrivals(land.arrival, zone) };
  })() : null;
  const dangerAt = snapshot.rogueRun !== null || localAuthority === undefined ? null
    : { spaceId: localAuthority.spaceId, tileX: localAuthority.x / TILE_SIZE_FIXED, tileY: localAuthority.y / TILE_SIZE_FIXED };
  const recipesShown = knownRecipes.read({ registry: snapshot.content.registry, identity: snapshot.identityHex, ready: network.gameplayReady,
    knownRecipes: snapshot.knownRecipes, record: network.madeRecord });
  const showingStanding = overworldUi.openWindow === 'character' || snapshot.activeDialogue !== null || townLaw.talk !== null;
  const localWords = showingStanding ? network.ownLocalStanding() : [];
  const localEntries = (showingStanding ? standingRules(snapshot.content.registry) : []).map(rule => {
    const entry = localWords.find(row => row.holder === rule.holder);
    const word = entry?.word ?? 'Stranger';
    return { name: rule.name, word, last: entry?.last, icon: rule.icon, friendBenefit: rule.friendBenefit, hint: rule.hint, people: rule.people, greeting: word === 'Known' || word === 'Friend' || word === 'One of ours' ? rule.greeting : undefined };
  });
  overworldUi.update({
    homesteadMenus,
    trackedQuestCount: trackedQuests.length,
    outdoorRewardCount: snapshot.outdoorRewards?.size ?? 0,
    outdoorRewards: outdoorRewardsModel.entries(snapshot.outdoorRewards, snapshot.outdoorRewardsRevision, snapshot.content.registry),
    width: uiWidth,
    height: uiHeight,
    connected: snapshot.connected,
    lookingFar: far !== null,
    sceneHidesHud: sceneStage.hidesHud,
    touchControls: touchControls.available,
    touchControlPreferences: controlPreferences(),
    playerCount: onlinePlayers.length,
    onlinePlayersVisible,
    canManageHomestead: snapshot.identityHex !== null
      && snapshot.homesteads.get(activeSpaceDefinition.spaceId)?.owner.toHexString() === accountHexOf(snapshot.identityHex),
    dangerNotice: dangerAt === null ? null : hearthDangerNotice(resourceTargetPolicy, dangerAt),
    dangerPlace: dangerAt === null ? undefined : dangerPlaceAt(resourceTargetPolicy, dangerAt),
    ...(here?.title === undefined ? {} : { landName: here.title }),
    arrival: here?.arrival ?? null,
    privateSign: privateAreas.sign(areaView(snapshot)), ...(questTracker.isActive && overworldUi.questTrackerVisible ? { questsAt: questTracker.currentBounds } : {}),
    // Outdoors only the land has a name (`landName`); without one the flag stays away.
    zoneName: hasPublishedGround(activeSpaceDefinition)
      ? ''
      : activeSpaceDefinition.rogueRoom !== undefined ? delvePlace(activeSpaceDefinition.rogueRoom.theme).name
      : activeSpaceDefinition.name
        .split('_')
        .map((part) => part.length > 0 ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part)
        .join(' '),
    selectedSlot: optimisticSelectedSlot ?? snapshot.survival?.selectedSlot ?? 0,
    spells: ownSpellEntries(snapshot),
    itemRest: slotRests(snapshot.clock?.authorityTick ?? 0n, network.ownSpells(), snapshot.combatState, snapshot.content.registry, liveSpellBook()),
    armedSpell: spellCaster.armed ?? chargingSpell(network.magicCasts(), snapshot.identityHex),
    balanceBronze: snapshot.wallet?.balanceBronze ?? 0n,
    inventory: snapshot.playerCells.carried(),
    cursorStack: snapshot.inventoryCursor,
    ...(playerVitals === null ? {} : { vitals: {
      playerId: snapshot.identityHex ?? 'local', ...(ownProfile ? { name: ownProfile.displayName } : {}),
      ...playerVitals,
      vigour: displayedVigourCenti(playerVitals.vigour),
    } }),
    ...(targetVitals === undefined ? {} : { targetVitals }),
    vigourDenied: vigourDenyTicks > 0,
    effects: [...statusEffects(ownStatuses(network.spellStates(), snapshot.identityHex, activeSpaceDefinition.spaceId, effectAuthorityTick), effectAuthorityTick), ...visibleEffects],
    openChestInventory: [...snapshot.openChestSlots],
    openPlaceableInventory: [...snapshot.openPlaceableSlots],
    ...(shipHold ? { shipHold } : {}),
    ...(snapshot.filledCells ? { filledCells: snapshot.filledCells } : {}),
    openEntitySize,
    openStashInventory: snapshot.playerCells.container('stash'),
    ...(openEntityCapacity === undefined ? {} : { openEntityCapacity }),
    inventoryFrameState,
    ...(activeFrameId === null ? {} : {
      activeFrameId,
      activeFrameProgress,
      activeFrameTiming: activeProcessorTiming?.timing,
      ...(activeFramePlaceable ? { activeStationKind: activeFramePlaceable.kind } : {}),
      activeStationFire: snapshot.activePlaceable === null ? null
        : projectStationFire(snapshot.activePlaceable, authorityTick, processorTimingContext(snapshot, snapshot.activePlaceable)),
      activeFrameState: {
        ...activeObjectFrameState(activeFramePlaceable),
        ...processJobFrameState(snapshot.content.registry, frameJob, authorityTick),
      },
    }),
    furnaceProgress: activeProcessorTiming?.adapter === 'smelting'
      ? activeProcessorTiming.progress : 0,
    furnaceRemainingSeconds: activeFurnaceRemaining === null
      ? null : Number(activeFurnaceRemaining) / AUTHORITY_HZ,
    cookingFireProgress: activeProcessorTiming?.adapter === 'campfire_cooking'
      ? activeProcessorTiming.progress : 0,
    cookingFireRemainingSeconds: activeCookingRemaining === null
      ? null : Number(activeCookingRemaining) / AUTHORITY_HZ,
    cookingFireLit: activeProcessorTiming?.adapter === 'campfire_cooking'
      ? snapshot.activePlaceable?.lit ?? false
      : true,
    cellarProcessorProgress: snapshot.activePlaceable !== null && activeCellarInterface !== null
      ? activeProcessorTiming?.progress ?? 0
      : 0,
    cellarProcessorRemainingSeconds: activeCellarRemaining === null
      ? null : Number(activeCellarRemaining) / AUTHORITY_HZ,
    cellarProductLabel: activeCellarInterface === 'fermentation'
      ? `${vintage.label} Bottles`
      : undefined,
    hunger: { current: hunger, maximum: HUNGER_MAX_CENTI },
    barrelProgress: activeProcessorTiming?.adapter === 'barrel'
      ? activeProcessorTiming.progress : 0,
    barrelSealed: activeProcessorTiming?.adapter === 'barrel'
      && snapshot.activePlaceable?.barrelSealedTick !== undefined,
    hasBackpack: authoredInventoryCapacity > BASE_BACKPACK_CAPACITY,
    backpackSlotCapacity,
    interfaceSize: interfaceSizeModel(interfaceView(), readInterfaceSize(), currentUiScale()),
    audioVolumes: audio.getSettings(),
    audioBackground: {
      music: audio.getSettings().musicInBackground,
      sounds: audio.getSettings().soundsInBackground,
    },
    overhead,
    canAdministerWorld: canAdministerWorld(snapshot.membership?.role),
    delveActive: snapshot.rogueRun !== null,
    dateLabel: `${sentenceCase(calendar.season)} ${calendar.dayOfSeason}`,
    timeLabel: formatDayTime(simTickOfDayAtAuthorityTick(calendarTick), TICKS_PER_DAY),
    timeFraction: authorityDayProgress(calendarTick),
    moonPhase: lunarPhaseAtAuthorityTick(calendarTick),
    clockInRoom,
    ...(instrumentInRoom(snapshot, FORECAST_TAG) ? { forecast: forecastForSnapshot(snapshot) } : {}),
    moonIlluminationPerMille: lunarIlluminationAtAuthorityTick(calendarTick),
    raining: rain.enabled,
    weatherMode,
    windDirectionMode: worldWindDirection(),
    windDirectionLabel: windDirectionLabel(renderWeather.windDirectionX, renderWeather.windDirectionY),
    lightingEffectsDisabled,
    lightingQuality: lightingQuality.requested,
    lightingFallbackReason: lightingQuality.reason,
    lightingModel,
    cellarOrePreview,
    dayLook: { minutes: dayLook.minutes, sun: formatDayTime(simTickOfDayAtAuthorityTick(dayLook.skyTick(snapshotTimingClocks(snapshot))), TICKS_PER_DAY), world: dayMinutesOf(cropCalendarOffsetForSnapshot(snapshot)) },
    fullscreen: standaloneWebApp || documentIsFullscreen(),
    fullscreenAvailable: webFullscreenAvailable,
    pwaUpdateStatus: pwaClient.status,
    interactionSessionKey: `${snapshot.identityHex}:${network.sessionGeneration}:${snapshot.connected}`,
    prompt, promptNote,
    // BUG-043: the whole message; the HUD toast wraps it by words (two lines, then '...').
    toast: toastTicks > 0 ? toast : null,
    toastKind,
    skillPointNotice,
    nearbyCraftingStations: nearbyCraftingStations(snapshot),
    knownRecipeIds: recipesShown.ids,
    madeKinds: recipesShown.made,
    tradeBench: tradeBenchFacts.read(overworldUi.openWindow !== 'bench' || dyeVats.modal || snapshot.activePlaceable === null ? null : {
      registry: snapshot.content.registry, placeable: snapshot.activePlaceable, cells: snapshot.playerCells, ...(snapshot.filledCells ? { filled: snapshot.filledCells } : {}),
      backpackSlots: backpackSlotCapacity, record: network.madeRecord, knownRecipes: snapshot.knownRecipes, ranks: trainedRanks,
      near: hotWorkStations(snapshot), hotWork: network.hotWork, benchWork: network.benchWork, alchemyJson: network.alchemyJson,
      level: (track) => skillLevelForExperience(skillTracks.find((row) => row.track === track)?.experience ?? 0n, runtimeProgression(snapshot.content.registry)),
      grimoire: network.ownGrimoire() ?? null,
      bookbindingJob: network.ownBookbindingJobs().find((job) => job.placeableId === snapshot.activePlaceable?.id) ?? null,
    }),
    authorityTick,
    grimoire: (() => {
      const own = network.ownGrimoire();
      return own === undefined ? null : {
        claimedSpots: own.claimedSpots,
        foundPages: own.foundPages,
        selfFoundPages: own.selfFoundPages,
        unsealedPages: own.unsealedPages,
        boundChapters: own.boundChapters,
        followedTrail: own.followedTrail,
        earnedHints: Object.fromEntries(own.earnedHints.map(({ key, hint }) => [key, hint])),
        chapterBooks: Object.fromEntries(own.chapterBooks.map(({ chapterKind, bookItemKind }) => [chapterKind, bookItemKind])),
      };
    })(),
    resting: (() => {
      const fightReady = network.ownTravel()?.fightReady ?? 0n;
      const activeCast = [...network.magicCasts()].some((c) => c.owner.toHexString() === snapshot.identityHex && c.release > authorityTick);
      return authorityTick >= fightReady && !activeCast;
    })(),
    minimapTrackingEnabled: skillCapabilities.minimapPlayerTracking,
    instruments, indoors: activeSpaceDefinition.environment !== 'outdoor',
    ...(instruments.compass ? { mapMarks: compassMarksNow(snapshot, quests) } : {}),
    contentRegistry: snapshot.content.registry,
    skills: {
      progression: runtimeProgression(snapshot.content.registry),
      skillPriority:snapshot.equipmentSkillPriority??[],
      nodes: snapshot.content.registry.compiled.skillNodes,
      tracks: skillTracks,
      ranks: skillRanks,
      equipmentSkills: playerLoadout.skills,
      balanceBronze: snapshot.wallet?.balanceBronze ?? 0n,
    },
    statistics: {
      statistics: [...snapshot.playerStatistics].map((row) => ({
        statisticKind: row.statisticKind,
        subjectKind: row.subjectKind,
        value: row.value,
        id: row.id, createdTick: row.createdTick, updatedTick: row.updatedTick,
      })),
      milestones: [...snapshot.statisticMilestones], now: effectAuthorityTick,
      subjectName: ({ statisticKind, subjectKind }) => statisticKind.startsWith('quests_') ? runtimeQuestDefinition(snapshot.content.registry, subjectKind)?.title : undefined,
    },
    quests,
    ...(playerVitals === null || snapshot.stats === null || appearance === null || appearanceCatalog === null ? {} : { character: {
      standing: [...ashguardStanding(snapshot), ...rangerStanding(snapshot), ...localEntries],
      progression: runtimeProgression(snapshot.content.registry),
      playerId: snapshot.identityHex ?? 'local',
      displayName: ownProfile?.displayName ?? 'Farmer',
      appearance,
      appearanceCatalog,
      baseAttributes: {
        str: snapshot.stats.str, dex: snapshot.stats.dex, con: snapshot.stats.con,
        int: snapshot.stats.int, wis: snapshot.stats.wis, cha: snapshot.stats.cha,
      },
      resolvedAttributes: playerVitals.attributes,
      health: playerVitals.health,
      maxHealth: playerVitals.maxHealth,
      mana: playerVitals.mana,
      maxMana: playerVitals.maxMana,
      vigour: displayedVigourCenti(playerVitals.vigour),
      maxVigour: playerVitals.maxVigour,
      tracks: skillTracks.map(({ track, experience, spentPoints, bonusPoints }) => ({ track, experience, spentPoints, bonusPoints })),
      effects: visibleEffects.map(({ effectKind, name, harmful, remainingTicks }) => ({ kind: effectKind, name, harmful, seconds: remainingTicks / AUTHORITY_HZ })),
      equipment: (worn => snapshot.playerCells.container('equipment')
        .filter((row) => ACTIVE_EQUIPMENT_SLOT_INDEXES.includes(row.index)
          && activeEquipmentSlotAccepts(row.index, row.itemKind, itemContainerContentResolver(snapshot.content.registry))
          && row.itemKind !== 'empty' && row.quantity > 0)
        .map((row) => ({
          // The character screen's paper-doll cell: the equipment container's own index.
          slot: row.index,
          itemKind: row.itemKind,
          quantity: row.quantity,
          durability: row.durability,
          lit: row.lit,
          dyes: worn.get(row.itemKind),
        })))(ownDyes(snapshot.appearances.get(snapshot.identityHex ?? '')?.visibleGear)),
    } }),
  });
  delve.update(delveModel(snapshot, uiWidth, uiHeight, (x, y) => ({
    x: (x - cameraX) * worldZoom / uiScale - uiOriginX, y: (y - projectionAt(x, y) - cameraY) * worldZoom / uiScale - uiOriginY,
  })), { cssWidth: hudViewport.width, cssHeight: hudViewport.height, dpr: renderer.dpr, uiWidth, uiHeight }, snapshot.identityHex);
  canvas.classList.toggle('update-prompt-active', overworldUi.blockingUpdatePromptVisible);
  if (homesteadPaletteRegistry !== snapshot.content.registry) {
    homesteadPaletteRegistry = snapshot.content.registry;
    homesteadPaletteEntries = [...homesteadBuildDefinitions(snapshot.content.registry).values()].map((definition) => ({
      ...definition,
      iconAnimation: liveItemDefinition(snapshot, definition.itemKind)?.iconAnimation ?? 'base',
    }));
    homesteadPaletteUpgrades = Object.values(snapshot.content.registry.compiled.upgrades);
    furnishingPaletteEntries = [...snapshot.content.registry.objects.values()].filter(definition => definition.retired !== true
      && definition.components.placement !== undefined
      && hearthFurnitureDefinition(snapshot.content.registry, definition.components.placement.item.slice(5))?.definition.id === definition.id)
      .map(definition => ({ itemKind: definition.components.placement!.item.slice(5), displayName: definition.displayName,
        layer: 'prop' as const, iconAnimation: 'base' }));
  }
  const furnishingHome = activeSpaceDefinition.generator === 'residence'
    ? [...snapshot.homesteads].find(home => home.residenceSpaceId === activeSpaceDefinition.spaceId) : undefined;
  if(constructionProposal!==null&&(constructionProposal.scope!==constructionScope()
    ||constructionProposal.tool!==homesteadBuildPalette.constructionTool
    ||constructionProposal.preview.revision!==parseHearthArchitectureState(activeSpaceDefinition.residenceArchitectureJson??EMPTY_HEARTH_ARCHITECTURE_JSON)?.revision))constructionProposal=null;
  constructionRequests.sync(`${snapshot.identityHex}:${network.sessionGeneration}:${activeSpaceDefinition.spaceId}`,
    activeSpaceDefinition.generator==='residence'?parseHearthArchitectureState(activeSpaceDefinition.residenceArchitectureJson??EMPTY_HEARTH_ARCHITECTURE_JSON)?.revision??null:null);
  homesteadBuildPalette.setModel({
    constructionStatus,
    constructionCanApply:constructionProposal!==null,constructionPending:constructionRequests.pending,
    residenceRank: furnishingHome?.residenceExpansionRank,
    residenceOwner: furnishingHome?.owner.toHexString() === accountHexOf(snapshot.identityHex),
    scope: `${snapshot.identityHex}:${network.sessionGeneration}:${activeSpaceDefinition.spaceId}`,
    furnishing: activeSpaceDefinition.generator === 'residence',
    canUndoMove: furnitureMoves.canUndo,
    status: activeSpaceDefinition.generator === 'residence' ? furnishingStatus : undefined,
    width: uiWidth,
    height: uiHeight,
    entries: activeSpaceDefinition.generator === 'residence'
      ? furnishingPaletteEntries
      : activeSpaceDefinition.generator === 'cellar' ? [] : onFarmLand() ? farmPaletteEntries() : homesteadPaletteEntries,
    upgrades: homesteadPaletteUpgrades,
    counts: paletteCounts(snapshot),
    upgradeRanks: Object.fromEntries(
      [...(snapshot.activeFarmUpgrades ?? snapshot.homesteadUpgrades)].map((row) => [row.upgradeKind, row.rank]),
    ),
    balanceBronze: snapshot.wallet?.balanceBronze ?? 0n,
  });
  const tradeSession = snapshot.tradeSession;
  tradeUi.update(!snapshot.connected || tradeSession === null || snapshot.identityHex === null ? null : {
    connectionScope: `${snapshot.identityHex}:${network.sessionGeneration}`,
    backpackSlotCapacity,
    selectedSlot: optimisticSelectedSlot ?? snapshot.survival?.selectedSlot ?? 0,
    contentRegistry: snapshot.content.registry,
    identityHex: snapshot.identityHex,
    session: tradeSession,
    offers: [...snapshot.tradeOffers],
    inventorySlots: snapshot.playerCells.carried(),
    walletBronze: snapshot.wallet?.balanceBronze ?? 0n,
    requesterName: snapshot.profiles.get(tradeSession.requester.toHexString())?.displayName ?? 'Player',
    recipientName: snapshot.profiles.get(tradeSession.recipient.toHexString())?.displayName ?? 'Player',
  });
  const npcWasActive = npcInteractionUi.active;
  const sceneQuestion = townLaw.talk ?? (snapshot.activeDialogue === null ? sceneStage.question() : null);
  const dialogue = sceneQuestion === null ? snapshot.activeDialogue : { npcId: sceneQuestion.npcId, dialogueId: 'own', nodeId: sceneQuestion.talk.nodeId, socialGreeting: '' };
  if (dialogue === null) greetings.close();
  const talkingTo = dialogue && runtimeNpcDefinition(snapshot.content.registry, { id: dialogue.npcId, kind: '' });
  npcInteractionUi.update(dialogue === null || !network.gameplayReady ? null : {
    interactionSessionKey: `${snapshot.identityHex}:${network.sessionGeneration}:${snapshot.connected}`,
    ...(network.gameplayReady ? { sealSessionKey: `${snapshot.identityHex}:${network.sessionGeneration}`,
      knownRecipeIds: [...snapshot.knownRecipes].map(row => row.recipeId) } : {}),
    orderSessionKey:`${snapshot.identityHex}:${network.sessionGeneration}:${snapshot.connected}`,
    villageOrders:[...(snapshot.villageOrders??[])],
    width: uiWidth,
    height: uiHeight,
    npcId: dialogue.npcId,
    dialogueId: dialogue.dialogueId,
    shopId: snapshot.merchants.get(dialogue.npcId)?.shopId,
    nodeId: dialogue.nodeId,
    socialGreeting: dialogue.socialGreeting ?? '',
    standing: talkingTo ? localEntries.find(row => row.people.includes(talkingTo.id)) : undefined,
    balanceBronze: snapshot.wallet?.balanceBronze ?? 0n,
    inventory: snapshot.playerCells.carried(),
    inventoryRevision: snapshot.playerCells.revision,
    selectedSlot: optimisticSelectedSlot ?? snapshot.survival?.selectedSlot ?? 0,
    backpackSlotCapacity,
    shopSale: {
      meters: [...snapshot.shopHunger], spared: Object.fromEntries([...snapshot.shopSpared].map((row) => [row.itemKind, row.quantity])),
      vintageRank: homesteadUpgradeRank(snapshot, 'vintage'), nowMicros: BigInt(Date.now()) * 1_000n,
    },
    dearerPermille: townLaw.dearer(townView(snapshot), dialogue.npcId), nightDearerPermille: nightDearer(snapshot, dialogue.npcId),
    guilds: ownGuilds(snapshot), realMicros: BigInt(Date.now()) * 1_000n, shelf: network.shopShelf(),
    sellPriceOverrides: Object.fromEntries([...snapshot.content.registry.items.values()]
      .filter((definition) => runtimeItemSalePremium(
        snapshot.content.registry,
        definition.id.slice('item:'.length),
      ) === 'estate_vintage')
      .map((definition) => {
        const agingTicks = BigInt([...snapshot.content.registry.processes.values()]
          .find((process) => process.adapter === 'fermentation'
            && process.outputs.some(({ item }) => item === definition.id))?.ticksPerUnit ?? 0);
        return [definition.id.slice('item:'.length), estateVintageTier(
          runtimeHomesteadUpgradeRank(snapshot.content.registry, [...snapshot.homesteadUpgrades], 'vintage'), agingTicks, paidPrice(definition.economy.sell, townLaw.dearer(townView(snapshot), dialogue.npcId)),
        ).sellPriceBronze];
      })),
    quests: [...snapshot.quests],
    questTalk: sceneQuestion?.talk ?? snapshot.questTalk,
    hasWork: workDesk.asks(speakerId(snapshot)),
    greeting: greetings.line(`${dialogue.npcId}:${dialogue.dialogueId}`, () => talkingTo?.keepsOpening ? undefined : remarkOf(snapshot.npcs.get(dialogue.npcId))),
    touchControls: touchControls.available,
    contentRegistry: snapshot.content.registry,
  });
  if (!npcWasActive && npcInteractionUi.active) npcInteractionUi.focus();
  // Leave the speaker visible between the transient notice and the dialogue ribbon.
  const talkTop = npcInteractionUi.windowTop;
  overworldUi.coverFrom(talkTop === null ? null : Math.min(talkTop, uiHeight / 3));
  if (workOpen || workBoard.open) updateWorkBoard();
  questTracker.update({
    width: uiWidth,
    height: uiHeight,
    anchorRect: overworldUi.minimapBounds,
    entries: trackedQuests,
    layoutRegion: overworldUi.questTrackerRegion,
    visible: overworldUi.questTrackerVisible,
  });
  for (const { words, kind } of farmKnocks.observe(network.farmVisits, snapshot.identityHex === null ? null : accountHexOf(snapshot.identityHex), snapshot.clock?.authorityTick ?? 0n)) setToast(words, kind);
  if (!campHintSeen && snapshot.connected && snapshot.characterProfile?.nameChosen && worldClientReady()
    && activeSpaceDefinition.spaceId === TOPSIDE_SPACE_ID && runtimeLandRules(snapshot.content.registry)?.switches.campEnabled) {
    campHintSeen = true;
    if (snapshot.identityHex !== null && needsCampHint(network.hasCamped,
      [...snapshot.homesteads].some(home => home.owner.toHexString() === accountHexOf(snapshot.identityHex!)))) {
      setToast('Select your Camp Pack and press F in a clearing for a bed, fire and tools.', 'info', 420);
    }
  }
  if (!hungerHintSeen && snapshot.connected && snapshot.survival !== null && predicted !== null && worldClientReady() && needsHungerHint(hunger, snapshot.playerStatistics)) {
    hungerHintSeen = true;
    setToast(hungerHint(snapshot.content.registry, activeSpaceDefinition.spaceId, predicted.position), 'info', 480);
  }
  const unionWords = snapshot.connected ? unionReminder.observe(snapshot.content.registry, snapshot.identityHex === null ? null : `${snapshot.identityHex}:${network.sessionGeneration}`, ownGuilds(snapshot), BigInt(Date.now()) * 1_000n) : null;
  if (unionWords !== null) setToast(unionWords, 'info', 300);
  if (bedroll.active) {
    const bed = targetPlaceable(snapshot);
    bedroll.update(uiWidth, uiHeight, new Set(bed && network.gameplayReady ? [String(bed.id)] : []));
  }
  farmVisitor.update(uiWidth, uiHeight, new Set(knocksAt(farmDoorView(snapshot)).map(({ id }) => id)));
  if (boardRead !== null || villageBoard.open) updateVillageBoard();
  doorAhead.follow(() => targetPortal(snapshot)?.id, () => portalAhead(snapshot)?.id, performance.now());
  if (marketRead !== null || marketStall.open) updateMarketStall();
  const sold = marketNews.read(snapshot.identityHex, network.marketStalls);
  if (sold !== null && !marketStall.open) setToast(sold, 'info', 200);
  if (mailboxUsed !== null || mail.open) updateMail();
  if (fishBookOpen || fishBook.open) updateFishBook();
  tellFishNews();
  tellCompanyNews(); if (companyOpen || company.open) updateCompany();
  if (FARM_LAND_OPEN) farmDeed.update(farmDeedAim?.deed ?? null, { width: uiWidth, height: uiHeight, scale: uiScale, dpr: renderer.dpr, touch: touchControls.available, ...hudObstacles(uiWidth, uiHeight) }, performance.now());
  const chatWasActive = chatOverlay.active;
  chatOverlay.update({
    sessionKey: `${snapshot.identityHex}:${network.sessionGeneration}:${snapshot.connected}`,
    width: uiWidth,
    height: uiHeight,
    connected: snapshot.connected,
    canAdministerWorld: canAdministerWorld(snapshot.membership?.role),
    onlinePlayerNames: onlinePlayers.map((player) => player.displayName),
    replyPlayerName: latestIncomingWhisper(snapshot)?.senderDisplayName ?? null,
    touchControls: touchControls.available,
    keyboardInset: softwareKeyboardInset(uiScale),
    framesTop: overworldUi.touchFramesTop, twoBars: overworldUi.twoBars,
    interactionBlocked: chatInteractionBlocked(),
    messages: chatSaid(snapshot),
  });
  if (!chatWasActive && chatOverlay.active && chatOverlay.isOpen) { chatOverlay.open(); retainedUi.focus('chat'); }
  characterNamePrompt.update(
    uiWidth,
    uiHeight,
    snapshot.connected && snapshot.characterProfile?.nameChosen === false,
  );
  updateOnlinePlayers();
  retainedUi.resize(uiWidth, uiHeight);
  retainedUi.reconcile(); syncRetainedText();
  renderMetrics.recordStage('uiLayout', performance.now() - uiLayoutStartedAt);
  const uiDrawStartedAt = performance.now();
  const feedbackNow = performance.now();
  const feedbackEntries: GameFeedbackModel['world']['feedback'][number][] = [];
  const feedbackSpeech: GameFeedbackModel['world']['speech'][number][] = [];
  if (!interfaceHidden) {
    const bubblePoint = (wx: number, wy: number) => {
      const px = anchorOffsetX(wx) * worldZoom * canvasDpr, py = anchorOffsetY(wy - projectionAt(wx, wy)) * worldZoom * canvasDpr;
      const moved = sceneScreen !== null && (sceneScreen.shake !== undefined || sceneScreen.near !== undefined)
        ? sceneScreenPoint(sceneScreen, uiContext.canvas.width, uiContext.canvas.height, worldZoom * canvasDpr, { x: px, y: py })
        : { x: px, y: py };
      return { x: moved.x / (uiScale * canvasDpr), y: moved.y / (uiScale * canvasDpr) - speechBubbleHeadOffset(worldZoom, uiScale) };
    };
    for (const { id, text, x, y } of sceneStage.said()) feedbackSpeech.push({ id, text, kind: 'say', direction: 'down', ...bubblePoint(x, y) });
  }
  let feedbackHint: GameFeedbackModel['world']['hint'] = null;
  let feedbackFishing: GameFeedbackModel['world']['fishing'] = null;
  const worldHudHidden = interfaceHidden || sceneStage.hidesHud;
  const feedbackNames = !worldHudHidden && overhead !== 'off' ? shownNames(nameplates, overhead === 'names', [pointedEntity, selectedEntityTarget], targetableEntities, bars).map((nameplate) => ({
    ...(nameplate.id === undefined ? {} : { id: nameplate.id }),
    x: anchorOffsetX(nameplate.x) * worldZoom / uiScale,
    y: anchorOffsetY(nameplate.bottom) * worldZoom / uiScale,
    small: nameplate.small,
    text: nameplate.name,
    ...(nameplate.offline === true ? { offline: true } : {}),
    ...(nameplate.own === true ? { own: true } : {}),
    ...(nameplate.level === undefined ? {} : { level: nameplate.level }),
  })) : [];
  if (!worldHudHidden && snapshot.fishingCast !== null && snapshot.identityHex !== null) {
    const anchor = renderedPlayerAnchors.get(snapshot.identityHex);
    if (anchor !== undefined) feedbackFishing = { id: snapshot.identityHex,
      progress: Math.max(0, Math.min(1, Number(renderAuthorityTick - snapshot.fishingCast.startedTick) / Number(fishingBiteTicks(snapshot)))),
      x: Math.round((anchor.x - cameraX) * worldZoom / uiScale),
      y: Math.round((anchor.y - cameraY - 34) * worldZoom / uiScale),
    };
  }
  if (!worldHudHidden) for (const marker of questMarkerAnchors) {
    const asset = art.itemIcons[`quest_${marker.kind}`];
    if (asset === undefined) continue;
    feedbackEntries.push({ id: `quest:${marker.kind}:${marker.x}:${marker.y}`, kind: 'quest', artwork: asset,
      x: (marker.x - cameraX) * worldZoom / uiScale,
      y: (marker.y - cameraY - 40) * worldZoom / uiScale });
  }
  const watchers = markedWatchers(snapshot.npcs, snapshot.outdoorEnemyProfiles);
  const seenMarks = watchMarks.observe(watchers, feedbackNow);
  if (!worldHudHidden && seenMarks.size > 0) for (const npc of watchers) {
    const mark = seenMarks.get(npc.id), asset = mark === undefined ? undefined : art.itemIcons[`watch_${mark}`];
    if (asset === undefined) continue;
    const display = npcDisplay.get(npc.id);
    const at = display === undefined ? npc : interpolateFixedPosition(previousNpcDisplay.get(npc.id) ?? display, display, alpha);
    const x = at.x / FIXED_UNITS_PER_PIXEL, y = at.y / FIXED_UNITS_PER_PIXEL;
    if (!inSight(x, y)) continue;
    // The sign stands over the bar, and over the name of whoever is pointed at.
    const above = 34 + (bars.some(({ id }) => id === `npc:${npc.id}`) ? 6 : 0) + (feedbackNames.some(({ id }) => id === `npc:${npc.id}`) ? 5 : 0);
    feedbackEntries.push({ id: `watch:${npc.id}`, kind: 'quest', artwork: asset, label: mark === 'alarm' ? 'Has noticed somebody' : 'Wonders',
      x: anchorOffsetX(x) * worldZoom / uiScale, y: (anchorOffsetY(y - projectionOn(x, y, display === undefined ? npc.deck : display.deck)) - above) * worldZoom / uiScale });
  }
  const ownRow = snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex);
  const eye = worldHudHidden || ownRow === undefined ? null : ownSign(ownRow, ownHeard, () => carriedInstruments(snapshot).smokedGlass);
  const eyeAt = eye === null ? undefined : renderedPlayerAnchors.get(snapshot.identityHex!);
  if (eye !== null && eyeAt !== undefined && art.itemIcons[eye.icon] !== undefined) feedbackEntries.push({ id: 'watch:own', kind: 'quest', artwork: art.itemIcons[eye.icon]!, label: eye.label, waves: eye.waves,
    x: anchorOffsetX(eyeAt.x) * worldZoom / uiScale, y: (anchorOffsetY(eyeAt.y) - 33) * worldZoom / uiScale });
  // What lies under the coat, for its owner only, beside the eye.
  const under = worldHudHidden || ownRow?.low !== true ? 0 : network.ownTownLaw()?.carriedGoods.length ?? 0, underAt = under === 0 ? undefined : renderedPlayerAnchors.get(snapshot.identityHex!);
  if (underAt !== undefined && art.itemIcons['stolen_mark'] !== undefined) feedbackEntries.push({ id: 'town:own', kind: 'quest', artwork: art.itemIcons['stolen_mark'], label: `${under} under your coat`,
    x: (anchorOffsetX(underAt.x) + (eye === null ? 0 : 31)) * worldZoom / uiScale, y: (anchorOffsetY(underAt.y) - 33) * worldZoom / uiScale });
  // Those that have words say them; the marks stay for everybody who does not read them.
  const callsOf = (id: bigint) => { const kind = snapshot.outdoorEnemyProfiles?.get(id)?.enemyKind; return [...snapshot.content.registry.enemies.values()].find(({ runtimeKind }) => runtimeKind === kind)?.calls; };
  if (!worldHudHidden) for (const call of watchCalls.observe(watchers, seenMarks, callsOf, feedbackNow)) {
    const display = npcDisplay.get(call.id), x = call.x / FIXED_UNITS_PER_PIXEL, y = call.y / FIXED_UNITS_PER_PIXEL;
    if (display === undefined || !inSight(x, y)) continue;
    feedbackSpeech.push({ id: `watch-call:${call.id}`, text: call.text, kind: 'say', direction: 'down', x: anchorOffsetX(x) * worldZoom / uiScale,
      y: (anchorOffsetY(y - projectionOn(x, y, display.deck)) - 10) * worldZoom / uiScale - speechBubbleHeadOffset(worldZoom, uiScale) });
  }
  const hoveredDetectedOre = !worldHudHidden && worldPointer !== null
    && overworldUi.openWindow === null && !chatOverlay.isOpen
    ? identifiedOreAtWorldPoint(
      resourcePerceptionForSnapshot(snapshot).buriedOre,
      latestCameraX + worldPointer.x / latestRenderedZoom,
      latestCameraY + worldPointer.y / latestRenderedZoom,
    ) : null;
  if (hoveredDetectedOre !== null && inSight(hoveredDetectedOre.tileX * 16 + 8, hoveredDetectedOre.tileY * 16 + 8)) {
    const title = `${sentenceCase(hoveredDetectedOre.oreKind.replace(/^ore_/, ''))} vein`;
    const distance = `${hoveredDetectedOre.distanceTiles.toFixed(1)} tiles away`;
    const worldX = hoveredDetectedOre.tileX * 16 + 8, worldY = hoveredDetectedOre.tileY * 16 + 8;
    feedbackHint = { title, lines: [distance], tone: 'neutral',
      x: (worldX - cameraX) * worldZoom / uiScale,
      y: (worldY - cameraY - 22) * worldZoom / uiScale };
  }
  if (hoveredDetectedOre === null && !worldHudHidden && hoveredInteractionTile !== null && worldPointer !== null
    && inSight(hoveredInteractionTile.tileX * 16 + 8, hoveredInteractionTile.tileY * 16 + 8)
    && overworldUi.openWindow === null && !chatOverlay.isOpen) {
    const hoveredMiningResource = worldResourcesIncludingPersonalQuest(snapshot).find((resource) => (
      !resource.depleted
      && resource.spaceId === activeSpaceDefinition.spaceId
      && resource.tileX === hoveredInteractionTile!.tileX
      && resource.tileY === hoveredInteractionTile!.tileY
      && ['fish', 'mine'].includes(runtimeResourceDefinition(snapshot.content.registry, resource)?.interaction.mode ?? '')
    ));
    if (hoveredMiningResource !== undefined) {
      if (runtimeResourceDefinition(snapshot.content.registry, hoveredMiningResource)?.interaction.mode === 'fish') {
        const catches = hoveredMiningResource.richness;
        const status = `${catches} catch${catches === 1 ? '' : 'es'} left`;
        const worldX = hoveredMiningResource.tileX * 16 + 8, worldY = (hoveredMiningResource.tileY + 1) * 16;
        feedbackHint = { title: 'Fish pool', lines: [status], tone: 'success', artwork: art.itemIcons.raw_fish ?? art.missingItem,
          x: (worldX - cameraX) * worldZoom / uiScale,
          y: (worldY - projectionAt(worldX, worldY) - cameraY - 22) * worldZoom / uiScale };
      } else {
      const nodeClass = miningClassFromWire(
        hoveredMiningResource.miningClass, hoveredMiningResource.spaceId,
      );
      const richness = hoveredMiningResource.richness || hoveredMiningResource.health;
      const maximumRichness = hoveredMiningResource.maximumRichness || richness;
      const efficientRank = skillCapabilities.efficientStrikesRank;
      const prospectorRank = skillCapabilities.miningYieldInspection ? 1 : 0;
      const oreDressingRank = skillCapabilities.oreDressingRank;
      const rockhoundRank = skillCapabilities.rockhoundRank;
      const material = sentenceCase(hoveredMiningResource.kind.replace(/^ore_/, ''));
      const title = isBreakableRockKind(hoveredMiningResource.kind, snapshot.content.registry)
        ? 'Rock' : `${material} vein`;
      const classLabel = nodeClass === 'pristine' ? 'Pristine surface node'
        : nodeClass === 'pure' ? 'Pure cave vein'
          : nodeClass === 'rock' ? 'Common rock' : 'Mixed surface node';
      const hits = miningHitsUntilYield(hoveredMiningResource.yieldProgress, efficientRank);
      const status = `${miningNodeRichnessLabel(richness)} ${richness}/${maximumRichness} - ${hits} hit${hits === 1 ? '' : 's'} to yield`;
      // Yield odds only for prospectors; a vein the held pickaxe can't work names the one it needs.
      const odds = prospectorRank <= 0 ? null
        : nodeClass === 'rock' ? `Pebble + ${1 + Math.min(2, rockhoundRank)}% ore chance`
          : nodeClass === 'mixed' ? `${mixedNodeStoneChancePercent(oreDressingRank)}% stone / ${100 - mixedNodeStoneChancePercent(oreDressingRank)}% ore`
            : 'Guaranteed full ore chunk';
      const needed = miningToolNeeded(snapshot.content.registry, hoveredMiningResource, selectedItem(snapshot) || null);
      const worldX = hoveredMiningResource.tileX * 16 + 8, worldY = (hoveredMiningResource.tileY + 1) * 16;
      feedbackHint = { title, lines: [classLabel, status, ...(needed !== null ? [needed] : odds !== null ? [odds] : [])],
        roles: ['subtitle', 'status', 'muted'], tone: 'neutral',
        progress: Math.max(0, Math.min(1, hoveredMiningResource.yieldProgress / 12)),
        x: (worldX - cameraX) * worldZoom / uiScale,
        y: (worldY - projectionAt(worldX, worldY) - cameraY - 22) * worldZoom / uiScale };
      }
    }
  }
  pointedStationId = null;
  if (hoveredDetectedOre === null && !worldHudHidden && !debugEntitiesHidden && worldPointer !== null
    && overworldUi.openWindow === null && !chatOverlay.isOpen) {
    const hoveredProcessor = timingHoverIndex.pick({
      registry: snapshot.content.registry,
      revision: `${snapshot.placeables.revision ?? network.resourceRevision}:${network.chunkRuntimeStatus?.servingRevision ?? ''}`,
      spaceId: activeSpaceDefinition.spaceId, rows: snapshot.placeables,
      x: cameraX + worldPointer.x / worldZoom, y: cameraY + worldPointer.y / worldZoom,
      projectionAt,
    });
    if (hoveredProcessor !== null) {
      pointedStationId = hoveredProcessor.id;
      const result = inSight(hoveredProcessor.tileX * 16 + 8, hoveredProcessor.tileY * 16 + 8)
        ? processorTiming(snapshot, hoveredProcessor, authorityTick) : null;
      if (result !== null) {
        const x = hoveredProcessor.tileX * 16 + 8, y = (hoveredProcessor.tileY + 1) * 16;
        const labels = timingLabels(timeTold(result.timing));
        feedbackHint = { title: result.object.displayName, lines: [labels.status, labels.time].filter(Boolean),
          tone: 'neutral', progress: result.timing.progress,
          x: (x - cameraX) * worldZoom / uiScale,
          y: (y - projectionAt(x, y) - cameraY) * worldZoom / uiScale - 8 };
      }
    } else {
      const target = growthTimingHoverIndex.pick({ registry: snapshot.content.registry,
        revision: `${snapshot.resources.revision ?? network.resourceRevision}:${snapshot.crops.revision ?? snapshot.crops.size}:${network.chunkRuntimeStatus?.servingRevision ?? ''}`,
        spaceId: activeSpaceDefinition.spaceId, crops: snapshot.crops, resources: snapshot.resources,
        resourceVisible: row => !liveMapSuppressesGeneratedResource(snapshot, row.id),
        x: cameraX + worldPointer.x / worldZoom, y: cameraY + worldPointer.y / worldZoom, projectionAt });
      if (target !== null && inSight(target.row.tileX*16+8,target.row.tileY*16+8)) {
        const row = target.row;
        const definition = target.kind === 'crop' ? cropDefinitionForSnapshot(snapshot, target.row.cropKind) : null;
        const soil = target.kind === 'crop' ? snapshot.soil.get(target.row.id) : undefined;
        const timing = target.kind === 'resource'
          ? projectResourceTiming(snapshot.content.registry, target.row, authorityTick, rainForWeatherMode(worldWeatherMode(), calendarTick, worldDayMinutes()), cropCalendarOffsetForSnapshot(snapshot))
          : definition === null || soil === undefined ? null
            : projectTiming({ kind: 'crop', definition, storedGrowthTicks: target.row.growthTicks,
              growthUpdatedAtTick: target.row.growthUpdatedAtTick, wateredAtTick: soil.wateredAtTick,
              watered: soil.watered, automaticallyWatered: cropAutomaticallyWateredForSnapshot(snapshot, row.spaceId, row.tileX, row.tileY),
              calendarOffsetTicks: cropCalendarOffsetForSnapshot(snapshot),
              greenhouseProtected: winterCover(cropGreenhouseProtectedForSnapshot(snapshot, row.spaceId), target.row) }, authorityTick);
        if (timing !== null) {
          const name = definition?.displayName ?? (target.kind === 'resource'
            ? runtimeResourceDefinition(snapshot.content.registry, target.row)?.displayName : undefined) ?? 'Growth';
          const x = row.tileX * 16 + 8, y = (row.tileY + 1) * 16;
          let detail = timing.stage === null ? '' : `Stage ${timing.stage + 1}`;
          if (target.kind === 'crop' && definition !== null && soil !== undefined && personalFarmingSkills.soilWhisperer) {
            const growth = cropGrowthAt(definition, target.row.growthTicks, target.row.growthUpdatedAtTick,
              soil.wateredAtTick, authorityTick, soil.watered,
              cropAutomaticallyWateredForSnapshot(snapshot, row.spaceId, row.tileX, row.tileY),
              cropCalendarOffsetForSnapshot(snapshot), winterCover(cropGreenhouseProtectedForSnapshot(snapshot, row.spaceId), target.row));
            detail = soilWhisper(timing, growth, definition, authorityTick, timeKnown);
          }
          const labels = timingLabels(timeTold(timing)), straw = target.kind === 'crop' && target.row.strawAtTick > 0n ? 'Under straw: half speed in winter' : '';
          feedbackHint = { title: name, lines: [labels.status, labels.time, detail, straw].filter(Boolean),
            tone: 'neutral', progress: timing.progress,
            x: (x - cameraX) * worldZoom / uiScale,
            y: (y - projectionAt(x, y) - cameraY) * worldZoom / uiScale - 8 };
        }
      }
    }
  }
  if (!interfaceHidden) {
    for (const [combatIndex, combatText] of floatingCombatTexts.entries()) {
      const age = feedbackNow - combatText.startedAtMs;
      if (age < 0) continue;
      const progress = Math.max(0, Math.min(1, age / 1_100));
      const target = combatText.targetKind === 'npc'
        ? snapshot.npcs.get(combatText.targetId)
        : snapshot.combatTargets.get(combatText.targetId);
      const worldX = (target?.x ?? combatText.x) / FIXED_UNITS_PER_PIXEL;
      const worldY = (target?.y ?? combatText.y) / FIXED_UNITS_PER_PIXEL;
      if (!inSight(worldX, worldY)) continue;
      const projection = projectionOn(worldX, worldY, target !== undefined && 'deck' in target && target.deck === true);
      const screenX = (worldX - cameraX) * worldZoom / uiScale;
      const screenY = (worldY - projection - cameraY - 35 - progress * 13) * worldZoom / uiScale;
      feedbackEntries.push({ id: `combat:${combatText.targetKind}:${combatText.targetId}:${combatText.startedAtMs}:${combatIndex}`,
        kind: 'damage', amount: combatText.amountCenti / 100, critical: combatText.critical, progress,
        presentation: 'combat', x: screenX, y: screenY });
    }
  }
  if (!interfaceHidden) {
    const mountedRiderIds = new Set<string>();
    for (const npc of snapshot.npcs) {
      if (npc.rider !== undefined) mountedRiderIds.add(npc.rider.toHexString());
    }
    const speechAuthorityTick = snapshot.clock?.authorityTick ?? 0n;
    for (const speech of snapshot.worldSpeech) {
      // The server sweeps expired speech once a second. Hide it on its own tick.
      if (speech.expiresTick <= speechAuthorityTick) continue;
      if (speech.kind === TOWN_ALARM.speech) continue;
      const speakerId = speech.speaker.toHexString();
      if (speech.speakerNpcId !== undefined && network.isGoneForMe(speech.speakerNpcId)) continue;
      if (sceneStage.hushes(speech.speakerNpcId === undefined && speakerId === snapshot.identityHex)) continue;
      const npcRow = speech.speakerNpcId === undefined ? undefined : snapshot.npcs.get(speech.speakerNpcId);
      const npcSpeaker = npcRow && seenAt(snapshot.content.registry, snapshot.npcs, npcRow);
      const renderedPosition = renderedPlayerAnchors.get(speakerId);
      const livePosition = renderedPosition === undefined ? snapshot.players.get(speakerId) : undefined;
      const worldX = npcSpeaker !== undefined
        ? npcSpeaker.x / FIXED_UNITS_PER_PIXEL
        : renderedPosition?.x ?? (livePosition?.x ?? speech.x) / FIXED_UNITS_PER_PIXEL;
      const worldY = npcSpeaker !== undefined
        ? npcSpeaker.y / FIXED_UNITS_PER_PIXEL
        : renderedPosition?.y ?? (livePosition?.y ?? speech.y) / FIXED_UNITS_PER_PIXEL;
      const screenX = anchorOffsetX(worldX) * worldZoom / uiScale;
      const screenY = anchorOffsetY(worldY) * worldZoom / uiScale;
      const onScreen = screenX >= 0 && screenX <= canvasUiWidth
        && screenY >= 0 && screenY <= canvasUiHeight;
      if (!onScreen && speech.kind !== 'shout') continue;
      const kind = speech.kind === 'shout' ? 'shout' : 'say';
      const anchor: EdgeSpeechAnchor = onScreen
        ? {
            x: screenX,
            y: screenY - speechBubbleHeadOffset(
              worldZoom, uiScale, npcSpeaker === undefined && mountedRiderIds.has(speakerId),
            ),
            direction: 'down',
          }
        : edgeSpeechAnchor(screenX, screenY, canvasUiWidth, canvasUiHeight);
      feedbackSpeech.push({ id: `public:${speech.id}`, text: speech.body, kind, ...anchor });
    }
    // What a resident says about their day stands over their own head. The action hint is for actions only.
    const spoken = aside && speaker && !sceneStage.hushes(false) ? spokenRemarks.shown(String(speaker.id), aside, feedbackNow) : undefined;
    if (spoken && speaker && ![...snapshot.worldSpeech].some((speech) => speech.speakerNpcId === speaker.id && speech.expiresTick > speechAuthorityTick)) {
      const seen = seenAt(snapshot.content.registry, snapshot.npcs, speaker);
      const screenX = anchorOffsetX(seen.x / FIXED_UNITS_PER_PIXEL) * worldZoom / uiScale;
      const screenY = anchorOffsetY(seen.y / FIXED_UNITS_PER_PIXEL) * worldZoom / uiScale;
      if (screenX >= 0 && screenX <= canvasUiWidth && screenY >= 0 && screenY <= canvasUiHeight) {
        feedbackSpeech.push({ id: `aside:${speaker.id}:${spoken}`, text: spoken, kind: 'say',
          x: screenX, y: screenY - speechBubbleHeadOffset(worldZoom, uiScale), direction: 'down' });
      }
    }
    // Robbers and their like speak when they come for somebody, and when they give up.
    const fighters = watchers.flatMap((npc) => { const person = personEnemy(snapshot.content.registry, snapshot.outdoorEnemyProfiles?.get(npc.id)?.enemyKind); return person === null ? [] : [{ npc, voice: person.voice }]; });
    for (const [id, text] of fightVoices.observe(fighters.map(({ npc, voice }) => ({ id: npc.id, health: npc.health, wanderDirection: npc.wanderDirection, voice })), feedbackNow)) {
      const npc = snapshot.npcs.get(id); if (npc === undefined) continue;
      const screenX = anchorOffsetX(npc.x / FIXED_UNITS_PER_PIXEL) * worldZoom / uiScale, screenY = anchorOffsetY(npc.y / FIXED_UNITS_PER_PIXEL) * worldZoom / uiScale;
      ownLineFirst(feedbackSpeech, fighters.map((fighter) => fighter.npc.id));
      if (screenX >= 0 && screenX <= canvasUiWidth && screenY >= 0 && screenY <= canvasUiHeight) feedbackSpeech.push({ id: `fight:${id}`, text, kind: 'say', x: screenX, y: screenY - speechBubbleHeadOffset(worldZoom, uiScale), direction: 'down' });
    }
    // Whispers never enter public world-speech storage. Render the latest
    // recent message per sender from the recipient-filtered chat view so the
    // purple tell bubble remains private to its two participants.
    const recentTellBySpeaker = new Map<string, ChatMessage>();
    const nowMicros = BigInt(Date.now()) * 1_000n;
    for (const message of snapshot.chatMessages) {
      if (message.kind !== 'whisper'
        || !speechBubbleIsRecent(message.sentAt.microsSinceUnixEpoch, nowMicros)) continue;
      const speakerId = message.sender.toHexString();
      const previous = recentTellBySpeaker.get(speakerId);
      if (previous === undefined || message.id > previous.id) recentTellBySpeaker.set(speakerId, message);
    }
    for (const [speakerId, message] of recentTellBySpeaker) {
      if (sceneStage.hushes(false)) break;
      const renderedPosition = renderedPlayerAnchors.get(speakerId);
      const livePosition = renderedPosition === undefined ? snapshot.players.get(speakerId) : undefined;
      if (renderedPosition === undefined && livePosition === undefined) continue;
      const worldX = renderedPosition?.x ?? livePosition!.x / FIXED_UNITS_PER_PIXEL;
      const worldY = renderedPosition?.y ?? livePosition!.y / FIXED_UNITS_PER_PIXEL;
      const screenX = anchorOffsetX(worldX) * worldZoom / uiScale;
      const screenY = anchorOffsetY(worldY) * worldZoom / uiScale;
      if (screenX < 0 || screenX > canvasUiWidth || screenY < 0 || screenY > canvasUiHeight) continue;
      const anchor: EdgeSpeechAnchor = {
        x: screenX,
        y: screenY - speechBubbleHeadOffset(worldZoom, uiScale, mountedRiderIds.has(speakerId)),
        direction: 'down',
      };
      feedbackSpeech.push({ id: `tell:${message.id}`, text: message.body, kind: 'tell', ...anchor });
    }
    const thought = snapshot.thought;
    const ownAnchor = snapshot.identityHex === null ? undefined : renderedPlayerAnchors.get(snapshot.identityHex);
    if (thought !== null && ownAnchor !== undefined
      && (snapshot.clock?.authorityTick ?? 0n) <= thought.expiresTick) {
      const screenX = anchorOffsetX(ownAnchor.x) * worldZoom / uiScale;
      const screenY = anchorOffsetY(ownAnchor.y) * worldZoom / uiScale;
      const anchor: EdgeSpeechAnchor = {
        x: screenX,
        y: screenY - speechBubbleHeadOffset(worldZoom, uiScale, localMount(snapshot) !== null),
        direction: 'down',
      };
      feedbackSpeech.push({ id: 'own-thought', text: thought.body, kind: 'thought', ...anchor });
    }
    gameFeedback.setBounds({ worldWidth: canvasUiWidth, worldHeight: canvasUiHeight, hudWidth: uiWidth, hudHeight: uiHeight });
    presentHelm(snapshot, uiWidth, uiHeight);
    gameFeedback.update({ sessionKey: feedbackSessionKey(), reducedMotion: reducedMotionPreference.matches || readReducedMotion(),
      world: { nameplates: sceneStage.hidesHud ? [] : feedbackNames, feedback: feedbackEntries, speech: feedbackSpeech, hint: sceneStage.hidesHud ? null : feedbackHint, fishing: sceneStage.hidesHud ? null : feedbackFishing },
      hud: { ...gameHelm.keepClear(feedbackHudProjection(feedbackNow, uiHeight)),
        touchRewards: touchControls.available ? snapshot.outdoorRewards?.size : 0, touchPreferences: controlPreferences(),
        notice: skillPointNotice === null ? null : {
          id: currentSkillNoticeId(), track: skillPointNotice.track, points: skillPointNotice.points,
          y: overworldUi.skillPointNoticeLayout()?.frame.y ?? 4, ...(overworldUi.noticeCorner ? { corner: overworldUi.noticeCorner } : {}),
        } },
    });
    retainedUi.reconcile();
    gameFeedback.roots.world.drawInContext(uiContext, feedbackNow);
    if (far !== null) spyglassRing.draw(uiContext, renderer.cssWidth, renderer.cssHeight, worldZoom, uiScale);
    uiContext.save();
    uiContext.translate(uiOriginX, uiOriginY);
    const sceneHudHidden = sceneStage.hidesHud;
    if (!sceneHudHidden) {
      touchControls.showOnly(far === null ? null : 'interact');
      touchControls.draw(uiContext);
    }
    overworldUi.drawHud(uiContext);
    if (!sceneHudHidden) gameHelm.draw(uiContext);
    if (far !== null && !sceneHudHidden && playerVitals !== null) drawSpyglassHealth(uiContext, 8, 8, playerVitals.health, playerVitals.maxHealth);
    delve.drawRun(uiContext);
    bossHud.draw(uiContext, sceneHudHidden || far !== null || predicted === null ? null : bossPlateOf(snapshot, { ...predicted.position, spaceId: activeSpaceDefinition.spaceId }, bossHud.shown), feedbackNow,
      { width: uiWidth, height: uiHeight, map: overworldUi.hudPlaces?.map ?? null, effects: overworldUi.hudPlaces?.effects ?? null });
    if (far === null && !sceneHudHidden) questTracker.draw(uiContext);
    drawChatAndDeed(uiContext, far !== null || sceneHudHidden, chatOverlay.isOpen,
      (context) => chatOverlay.draw(context),
      (context, reading) => farmDeed.draw(context, reading));
    if (!overworldUi.retainedSystemActive) overworldUi.draw(uiContext, false);
    gameFeedback.roots.hud.drawInContext(uiContext, feedbackNow);
    if (feedbackNoticeAvailable() && gameFeedback.noticeVisible) gameFeedback.roots.notice.drawInContext(uiContext, feedbackNow);
    if (homesteadBuildMode && overworldUi.openWindow === null && !sceneHudHidden) {
      homesteadBuildPalette.draw(uiContext);
    }
    onlineRoster.draw(uiContext);
    villageBoard.draw(uiContext);
    marketStall.draw(uiContext);
    mail.draw(uiContext);
    fishBook.draw(uiContext);
    company.draw(uiContext);
    workBoard.draw(uiContext);
    chartWindow.draw(uiContext);
    npcInteractionUi.draw(uiContext);
    sceneSkip.draw(uiContext);
    if (overworldUi.retainedSystemActive) overworldUi.draw(uiContext, false);
    tradeUi.draw(uiContext, uiWidth, uiHeight);
    characterNamePrompt.draw(uiContext);
    if (!characterNamePrompt.isActive && !npcInteractionUi.active && !chatOverlay.isOpen
      && snapshot.tradeSession === null && !sceneHudHidden) overworldUi.drawBuildControl(uiContext);
    farmDeed.draw(uiContext, true);
    farmVisitor.draw(uiContext);
    bedroll.draw(uiContext);
    delve.drawOver(uiContext, { left: uiOriginX, top: uiOriginY, width: canvasUiWidth, height: canvasUiHeight });
    overworldUi.drawBlockingOverlay(uiContext);
    overworldUi.drawCursorOverlay(uiContext);
    uiContext.restore();
  }
  if (interfaceHidden && far !== null) spyglassRing.draw(uiContext, renderer.cssWidth, renderer.cssHeight, worldZoom, uiScale);
  if (!interfaceHidden && debugCollision && debugTerrainPoint !== null && terrainInspector !== null) {
    uiContext.save();
    uiContext.translate(uiOriginX, uiOriginY);
    const {
      drawTerrainInspectionVisuals,
      inspectTerrainAtProjectedPoint,
      terrainInspectionLines,
      terrainInspectionThumbnailRects,
      terrainInspectionVisualLayout,
    } = terrainInspector;
    const activeElevation = terrainElevationAtWorldFoot(terrain, localX, localTerrainContactY);
    const draft = inspectTerrainAtProjectedPoint(
      terrain,
      debugTerrainPoint.worldX,
      debugTerrainPoint.worldY,
      activeElevation,
      false,
    );
    const inspection = inspectTerrainAtProjectedPoint(
      terrain,
      debugTerrainPoint.worldX,
      debugTerrainPoint.worldY,
      activeElevation,
      collisionTileIsBlockedAtPlane(worldCollision, draft.tileX, draft.tileY, activeElevation),
    );
    const layerKey = [
      inspection.tileX,
      inspection.tileY,
      ...inspection.layers.map((layer) => (
        `${layer.asset}:${layer.frame ?? '-'}:${layer.role}:${layer.tileX}:${layer.tileY}`
      )),
    ].join('|');
    if (layerKey !== debugTerrainLayerKey) {
      debugTerrainLayerKey = layerKey;
      debugTerrainLayerVisibility = Array<boolean>(inspection.layers.length).fill(true);
      debugTerrainSelectedLayerIndex = null;
    }
    const allLines = terrainInspectionLines(inspection, debugTerrainSelectedLayerIndex);
    const maximumLines = Math.max(6, Math.floor((uiHeight - 12) / 9));
    const lines = allLines.length <= maximumLines
      ? allLines
      : [...allLines.slice(0, maximumLines - 1), `... ${allLines.length - maximumLines + 1} more lines`];
    const width = Math.max(...lines.map((line) => measurePixelText(line))) + 14;
    const visualLayout = terrainInspectionVisualLayout(inspection);
    const visualX = Math.max(4, uiWidth - visualLayout.width - 4);
    const visualY = 17;
    debugTerrainThumbnailRects = terrainInspectionThumbnailRects(
      inspection,
      visualX,
      visualY,
    );
    const panelX = Math.max(4, visualX - width - 4);
    drawPixelPanel(uiContext, art.ui, panelX, 4, width, lines.length * 9 + 8);
    for (let index = 0; index < lines.length; index += 1) {
      drawPixelText(uiContext, art.ui, lines[index] ?? '', panelX + 7, 9 + index * 9);
    }
    drawPixelPanel(
      uiContext,
      art.ui,
      visualX,
      4,
      visualLayout.width,
      visualLayout.height + 13,
    );
    drawPixelText(uiContext, art.ui, 'Composed / numbered layers', visualX + 6, 9);
    drawTerrainInspectionVisuals(
      uiContext,
      art,
      terrain,
      groundCache,
      inspection,
      visualX,
      visualY,
      {
        layerVisibility: debugTerrainLayerVisibility,
        selectedLayerIndex: debugTerrainSelectedLayerIndex,
      },
    );
    uiContext.restore();
  }
  if (!interfaceHidden && renderDiagnostics.enabled) {
    uiContext.save();
    uiContext.translate(uiOriginX, uiOriginY);
    const lines = renderDiagnostics.lines(renderStarted, () => {
      const metrics = renderMetricsSnapshot();
      const net = network.metrics();
      const ownPosition = network.ownPosition();
      const remoteDepths = [...remoteBuffers.values()].map((buffer) => buffer.depth);
      const remoteMin = remoteDepths.length === 0 ? 0 : Math.min(...remoteDepths);
      const remoteMax = remoteDepths.length === 0 ? 0 : Math.max(...remoteDepths);
      const activeModifiers = snapshotPlayerModifiers(snapshot, playerLoadout);
      const gpu = metrics.worldPass.gpu;
      const gpuTime = gpu?.gpuTimingAvailable && gpu.gpuTimeMs != null ? ' GPU ' + gpu.gpuTimeMs.toFixed(2) + 'ms' : '';
      return [
        `Render P95 ${metrics.frame.p95.toFixed(2)}ms ${metrics.worldPass.backend}${gpuTime}`,
        `Items ${metrics.renderItems} chunks ${groundCache.residentCount} particles ${rain.activeCount}`,
        `Light ${dynamicLighting ? frameLightingModel : 'basic'} ${lightmap.averageMs.toFixed(2)}ms avg ${lightmap.floodMs.toFixed(2)}ms flood #${lightmap.fieldRebuilds}`,
        `Bnd ${lightmap.boundsResizeMs.toFixed(2)} occ ${lightmap.rasterizeMs.toFixed(2)} solve ${lightmap.floodMs.toFixed(2)} merge ${lightmap.mergeMs.toFixed(2)}`,
        `Up ${lightmap.uploadMs.toFixed(2)} rec ${lightmap.receiverMs.toFixed(2)} cmp ${lightmap.compositeMs.toFixed(2)} cache ${lightmap.occlusionCacheHits}/${lightmap.occlusionRebuilds}`,
        `Lights ${pointLights.length} visited ${lightmap.floodTexelsVisited}`,
        `Moon ${sentenceCase(lunarPhaseAtAuthorityTick(calendarTick))} ${lunarIlluminationAtAuthorityTick(calendarTick)}/1000`,
        `Zoom ${worldZoom.toFixed(2)} K ${frame.layout.integerScale} DPR ${renderer.dpr.toFixed(2)}`,
        `Net RTT ${net.rttMs.toFixed(0)}ms lag ${net.lagMs}+/-${net.jitterMs}`,
        `Replay ${net.replayDepth} error ${net.reconciliationErrorFixed.toFixed(1)} fixed`,
        `Remote buffer ${remoteMin}-${remoteMax} refresh ${net.inputRefreshAgeSteps}/${INPUT_REFRESH_STEPS}`,
        `Handovers ${net.handoverCount}${net.persistentInputError === null ? '' : ` input ${net.persistentInputError}`}`,
        `Space ${net.spaceId} sub/space ${Object.entries(net.perSpaceSubscriptionCounts).map(([spaceId, count]) => `${spaceId}:${count}`).join(' ') || 'none'}`,
        ownPosition === null
          ? 'Coordinates not ready'
          : `Coord tile X ${(ownPosition.x / TILE_SIZE_FIXED).toFixed(2)} Y ${(ownPosition.y / TILE_SIZE_FIXED).toFixed(2)}`,
        `Sub queries ${net.subscriptionQueryCount} cache pos ${net.cacheSizes['playerPosition']} res ${net.cacheSizes['worldResource']} NPC ${net.cacheSizes['worldNpc']} hive ${net.cacheSizes['worldHive']}`,
        `Cache item ${net.cacheSizes['worldItem']} chest ${net.cacheSizes['worldChest']} proj ${net.cacheSizes['worldProjectile']} chat ${net.cacheSizes['chat']}`,
        `Unknown actions ${[...unknownActionKinds].join(',') || 'none'}`,
        `Entity art ${debugEntitiesHidden ? 'hidden' : 'visible'} [H]`,
        `Collision overlay ${debugCollision ? 'on' : 'off'} [G]`,
        ...(playerVitals === null || snapshot.stats === null ? ['Stats not ready'] : [
          `Attr STR ${snapshot.stats.str}->${playerVitals.attributes.str} DEX ${snapshot.stats.dex}->${playerVitals.attributes.dex} CON ${snapshot.stats.con}->${playerVitals.attributes.con}`,
          `Attr INT ${snapshot.stats.int}->${playerVitals.attributes.int} WIS ${snapshot.stats.wis}->${playerVitals.attributes.wis} CHA ${snapshot.stats.cha}->${playerVitals.attributes.cha}`,
          `Vital H ${playerVitals.health}/${playerVitals.maxHealth} M ${playerVitals.mana}/${playerVitals.maxMana} V ${playerVitals.vigour}/${playerVitals.maxVigour}`,
          `Effects ${[...snapshot.effects].map((effect) => effect.effectKind).join(',') || 'none'}`,
          ...activeModifiers.map((modifier) => `Mod ${modifier.source} ${modifier.id} ${modifier.target} ${modifier.value}`),
        ]),
      ];
    });
    const width = Math.max(...lines.map((line) => measurePixelText(line))) + 14;
    drawPixelPanel(uiContext, art.ui, 4, 27, width, lines.length * 9 + 8);
    for (let index = 0; index < lines.length; index += 1) {
      drawPixelText(uiContext, art.ui, lines[index] ?? '', 11, 32 + index * 9);
    }
    uiContext.restore();
  }
  const portalTransitionElapsed = performance.now() - portalTransitionStartedAtMs;
  if (portalTransitionStartedAtMs >= 0 && portalTransitionElapsed < 250) {
    drawEntryFade(uiContext, renderer.cssWidth / uiScale, renderer.cssHeight / uiScale, Math.max(0, 1 - portalTransitionElapsed / 250));
  }
  const veil = travel.veil(performance.now());
  if (veil > 0) drawTravelVeil(uiContext, renderer.cssWidth / uiScale, renderer.cssHeight / uiScale, veil);
  const fall = knockedOut.look({ defence: snapshot.combatState ?? null, winded: [...snapshot.effects].some(({ effectKind }) => effectKind === 'winded') }, renderStarted);
  if (fall !== null) {
    sceneScreenPainter.draw(uiContext, { x: 0, y: 0, width: uiContext.canvas.width, height: uiContext.canvas.height }, worldZoom * canvasDpr, { cover: { way: 'fade', colour: 'black', level: fall.dark } });
    drawSceneWords(uiContext, kitArt.pixel, canvasUiWidth, canvasUiHeight, KNOCKED_OUT_WORDS, fall.words);
  }
  worldGate.fade(uiContext);
  renderer.endUi();
  settleWorldArt(standInsBeforeFrame, performance.now());
  renderMetrics.recordStage('uiDraw', performance.now() - uiDrawStartedAt);
  const renderSubmittedAt = performance.now();
  renderMetrics.record(renderSubmittedAt - renderStarted, renderItems);
  renderMetrics.recordRenderSubmit(renderSubmittedAt);
}

/** Static world S6 (art by need): the first world frames can draw lazy art that is still loading
 * (terrain, trees, the player's outfit), which reads as an unpainted island. The loading screen
 * stays over the world until one frame draws no stand-in, for at most WORLD_ART_SETTLE_TIMEOUT_MS,
 * and input waits with it (worldClientReady). The first frame also asks for the land of the whole view,
 * which can send the world back to waiting, so the picture must stay whole for WORLD_WHOLE_MS. Only the first arrival waits: later pop-in is brief. */
function settleWorldArt(standInsBeforeFrame: number, now: number): void {
  if (worldArtSettled) return;
  worldArtWaitStartedAt ??= now;
  worldWholeSince = lazyArtStandInReads() === standInsBeforeFrame ? worldWholeSince ?? now : null;
  if (worldWholeSince !== null && now - worldWholeSince >= WORLD_WHOLE_MS || now - worldArtWaitStartedAt >= WORLD_ART_SETTLE_TIMEOUT_MS) {
    worldArtSettled = true;
    return;
  }
  worldGate.loading({ title: 'Unpacking your wagon', detail: 'Painting the island around you', progress: 96 });
}

function pointerUiPosition(event: MouseEvent): readonly [number, number] {
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  const uiScale = currentUiScale();
  return [
    (canvasX - safeAreaInsets.left) / uiScale,
    (canvasY - safeAreaInsets.top) / uiScale,
  ];
}

function pointerCanvasPosition(event: MouseEvent): readonly [number, number] {
  const rect = canvas.getBoundingClientRect();
  const canvasX = (event.clientX - rect.left) * renderer.cssWidth / rect.width;
  const canvasY = (event.clientY - rect.top) * renderer.cssHeight / rect.height;
  return [canvasX, canvasY];
}

function showResult(promise: Promise<void>, success: string | null, presentationToken?: number, failures: FailureWording = []): void {
  void promise.then(() => {
    if (success !== null) setToast(success, 'success');
  }).catch((error: unknown) => {
    if (presentationToken !== undefined) localActionPresentation.reject(presentationToken);
    setFailureToast(error, 120, failures);
  });
}

function showPredictedInventoryResult(promise: Promise<void>, success: string | null, failures: FailureWording = []): Promise<void> {
  return promise.then(() => {
    if (success !== null) setToast(success, 'success');
  }).catch((error: unknown) => {
    setFailureToast(error, 120, failures);
    throw error;
  });
}

function showReportedResult(promise: Promise<void>, success: string): Promise<void> {
  return promise.then(() => {
    setToast(success, 'success');
  }).catch((error: unknown) => {
    setFailureToast(error);
    throw error;
  });
}

function selectSlotOptimistically(slot: number): void {
  spellCaster.disarm();
  const cancellation = bowChargeStartedAtMs === null
    ? Promise.resolve()
    : cancelBowChargePresentation();
  optimisticSelectedSlot = slot;
  void cancellation.then(async () => await network.selectHotbar(slot)).then(() => {
    if (latestSnapshot.survival?.selectedSlot === slot) optimisticSelectedSlot = null;
  }).catch((error: unknown) => {
    optimisticSelectedSlot = null;
    setFailureToast(error);
  });
}

function showPickup(result: Promise<void>, message: string, sound: 'pickup' | 'flower' | 'rope_cast' | 'rope_pull'): void {
  const space = activeSpaceDefinition.spaceId;
  showResult(result.then(() => {
    if (space === activeSpaceDefinition.spaceId) worldSounds.action(sound);
  }), message, startLocalPresentation('pickup', 0));
}

function startPredictedAction(kind: string, elapsedMs = 0): number {
  if (kind === 'pickup' || kind === 'drop') worldSounds.action(kind);
  return startLocalPresentation(kind, elapsedMs);
}

function startLocalPresentation(kind: string, elapsedMs: number): number {
  const authority = network.ownPosition();
  return localActionPresentation.start(kind, performance.now() - Math.max(0, elapsedMs), {
    kind: authority?.actionKind ?? 'none', startedTick: authority?.actionStartedTick ?? 0n,
  }, bowChargeStartedAtMs === null);
}

function clearBowChargePresentation(): void {
  bowChargeStartedAtMs = null;
  bowChargeStartingVigourCenti = null;
  bowChargeAuthorityPromise = null;
  bowChargePointerId = null;
}

function settleCanceledBowCharge(startPromise: Promise<void> | null, chargeMs: number): Promise<void> {
  if (startPromise === null) return Promise.resolve();
  return startPromise
    .then(async () => await network.useSelected('aimed_use', { phase: 'cancel', chargeMs }))
    .catch(() => undefined);
}

function cancelBowChargePresentation(): Promise<void> {
  if (bowChargeStartedAtMs === null) return Promise.resolve();
  const chargeMs = currentBowChargeMs();
  const startPromise = bowChargeAuthorityPromise;
  clearBowChargePresentation();
  return settleCanceledBowCharge(startPromise, chargeMs);
}

function releaseBowShot(): void {
  if (bowChargeStartedAtMs === null) return;
  const aim = cursorAimVector();
  const chargeMs = currentBowChargeMs();
  const startingVigour = bowChargeStartingVigourCenti
    ?? latestSnapshot.stats?.vigourCenti
    ?? 0;
  const startPromise = bowChargeAuthorityPromise;
  clearBowChargePresentation();
  const ammunition = ammunitionInReach(latestSnapshot.content.registry, latestSnapshot.playerCells.carried(), latestSnapshot.filledCells, latestSnapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(latestSnapshot).deepPockets);
  const rejection = itemActionRejection(
    selectedItemRow(latestSnapshot),
    ammunition,
    (kind) => runtimeRangedWeaponDefinition(
      latestSnapshot.content.registry, kind,
    )?.ammunitionItemKind ?? null,
    (kind) => runtimeDurabilityDefinition(latestSnapshot.content.registry, kind) !== null,
  );
  if (rejection !== null) {
    settleCanceledBowCharge(startPromise, chargeMs);
    setFailureToast(new Error(rejection));
    return;
  }
  if (aim === null) {
    settleCanceledBowCharge(startPromise, chargeMs);
    return;
  }
  const chargedRangePixels = bowChargedRangePixels(chargeMs, shotRangePixels()), special = specialShot && chargeMs >= FULL_DRAW_MS;
  specialShot = false;
  const encodedAim = encodedBowTargetAim(aim.x, aim.y, chargedRangePixels);
  if (encodedAim === null) {
    settleCanceledBowCharge(startPromise, chargeMs);
    return;
  }
  const { x: aimX, y: aimY } = encodedAim;
  const normalizedAim = normalizedBowAim(aimX, aimY);
  const shot = bowShotForTarget(aimX, aimY, chargedRangePixels);
  const token = nextPendingBowProjectileToken;
  nextPendingBowProjectileToken += 1;
  const mounted = localMount(latestSnapshot) !== null;
  const candidate = predicted === null || normalizedAim === null || shot === null
    ? null
    : {
        token,
        ammunitionItemKind: runtimeRangedWeaponDefinition(
          latestSnapshot.content.registry, selectedItem(latestSnapshot),
        )?.ammunitionItemKind ?? 'arrow',
        origin: bowProjectileOrigin(predicted.position, normalizedAim, mounted),
        velocity: { x: shot.velocityX, y: shot.velocityY },
        lifetimeTicks: shot.lifetimeTicks,
        startedAtMs: performance.now(),
        mounted,
        ownerProjectileIdsAtRelease: new Set(
          [...latestSnapshot.projectiles]
            .filter((projectile) => projectile.owner.toHexString() === latestSnapshot.identityHex)
            .map((projectile) => projectile.id),
        ),
        releasedAtAuthorityTick: latestSnapshot.clock?.authorityTick ?? 0n,
        deck: predicted.deck === true,
      } satisfies PendingBowProjectile;
  if (startPromise === null) {
    setToast('Bow draw was not ready', 'failure', 90);
    return;
  }
  if (candidate !== null) {
    // A fan leaves the string as a whole; the world counts the arrows by the same rule.
    const art = special ? weaponDraw(latestSnapshot.content.registry, selectedItem(latestSnapshot))?.special : undefined;
    const carried = ammunition.reduce((sum, { itemKind, quantity }) => sum + (itemKind === candidate.ammunitionItemKind ? quantity : 0), 0);
    (art === undefined ? [{ angleDegrees: 0 }] : specialVolley(art, carried).arrows).forEach(({ angleDegrees }, part) => {
      localProjectiles.start({ ...candidate, part, velocity: rotatedShot(candidate.velocity.x, candidate.velocity.y, angleDegrees) });
    });
  }
  optimisticVigourCenti = Math.max(0, startingVigour - resolvedBowChargeCostCenti(chargeMs));
  const actionPresentationToken = startPredictedAction('ranged_weapon', 450);
  audio.emit({ action: 'swing', kind: 'bow' });
  showResult(
    startPromise.then(async () => await network.useSelected('aimed_use', {
      phase: 'fire', aimX, aimY, chargeMs, ...(special ? { actionId: 'special' } : {}),
    })).catch((error: unknown) => {
      localProjectiles.reject(token);
      // The world keeps the bow drawn when it refuses a shot, and Vigour does not come back meanwhile.
      if (bowChargeStartedAtMs === null) void settleCanceledBowCharge(startPromise, chargeMs);
      throw error;
    }).finally(() => { optimisticVigourCenti = null; }),
    `${selectedAmmunitionLabel()} loosed`,
    actionPresentationToken,
  );
}

function setInterfaceHidden(hidden: boolean): void {
  if (interfaceHidden === hidden) return;
  interfaceHidden = hidden;
  retainedPointers.cancel();
  worldTouchInput.reset();
  setOnlinePlayersVisible(false);
  retainedUi.clearHover();
  chatOverlay.root.input.clearHover();
  overworldUi.pointerLeave();
  touchControls.setBlocked(hidden);
  if (!hidden) return;
  chatOverlay.dismiss();
}

function chatInteractionBlocked(): boolean {
  return overworldUi.openWindow !== null
    || overworldUi.blockingUpdatePromptVisible
    || onlinePlayersVisible
    || villageBoard.open || marketStall.open || mail.open || fishBook.open
    || company.open
    || workBoard.open || chartWindow.open
    || characterNamePrompt.isActive
    || tradeUi.active
    || npcInteractionUi.active;
}

function connectionRecoveryState(): ConnectionRecoveryState | null {
  if (latestSnapshot.error === 'content_registry_invalid') return 'content-incompatible';
  const state = network.recoveryState;
  if (state === 'offline' || state === 'sign-in-required' || state === 'update-required') return state;
  return hasRenderedWorldFrame && state !== 'ready' ? 'reconnecting' : null;
}

/** The first view of a farm is still being painted, so the entry fade stays a moment longer (Farm-D3, wiki: Roadmap/Farms From the Land). */
function farmPicturesAwaited(position: { readonly spaceId: number; readonly x: number; readonly y: number } | undefined): boolean {
  const here = picturesWanted && position !== undefined && position.spaceId === activeSpaceDefinition.spaceId && onFarmLand(), farm = here ? farmSpaceNow() : null;
  const waits = farmArrival.waits(here ? position.spaceId : null, farm === null ? null : () => {
    const { width, height, integerScale } = worldPassLayout(renderer.cssWidth, renderer.cssHeight, renderer.dpr, worldZoom, renderer.worldScale), tile = integerScale * 16;
    const x = position!.x / TILE_SIZE_FIXED, y = position!.y / TILE_SIZE_FIXED, row = y - (farm.terrain.elevations[Math.floor(y) * farm.terrain.width + Math.floor(x)] ?? 0);
    return farmPictures.ready({ minX: Math.floor(x - width / tile / 2), maxX: Math.ceil(x + width / tile / 2), minY: Math.floor(row - height / tile / 2), maxY: Math.ceil(row + height / tile / 2) });
  }, performance.now());
  // The fade opens when there is something to see.
  if (waits) portalTransitionStartedAtMs = performance.now();
  return waits;
}

/** The world has put the player on the island, and the client still shows another land. */
function arrivesOnTheIsland(): boolean {
  const own = latestSnapshot.identityHex === null ? undefined : latestSnapshot.players.get(latestSnapshot.identityHex);
  return own?.spaceId === TOPSIDE_SPACE_ID && activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID;
}

/** Terrain readiness around the local player (static world S4f): always ready in chunk
 * modes off and shadow and in other spaces, so those behave exactly as before. */
function terrainReadiness(): SpawnReadiness {
  const snapshot = latestSnapshot;
  const position = snapshot.identityHex === null ? undefined : snapshot.players.get(snapshot.identityHex);
  const status = network.chunkRuntimeStatus;
  return spawnReadiness.update({
    mode: status?.mode, state: status?.state, store: network.chunkTerrainStore, resolved: network.chunkFailedKeys,
    window: worldSource.servedWindow, spaceId: position?.spaceId, publishedGround: position !== undefined && position.spaceId === activeSpaceDefinition.spaceId && hasPublishedGround(activeSpaceDefinition), awaitingSpaceTerrain: homesteadIslandKey() === 'awaiting',
    awaitingSpacePictures: farmPicturesAwaited(position),
    collisionBlocked: worldSource.collisionBlocked,
    atlasPacksPending: status?.atlasPacksPending === true,
    tileX: position === undefined ? undefined : Math.floor(position.x / TILE_SIZE_FIXED),
    tileY: position === undefined ? undefined : Math.floor(position.y / TILE_SIZE_FIXED),
  }, performance.now());
}

function currentWorldLoadingStage(): ReturnType<typeof worldLoadingStage> {
  const snapshot = latestSnapshot;
  const terrain = terrainReadiness();
  return worldLoadingStage({
    connected: snapshot.connected, error: snapshot.error,
    identityReady: snapshot.identityHex !== null,
    worldReady: snapshot.worldSeed !== null && snapshot.clock !== null && snapshot.environment !== null,
    playerReady: snapshot.identityHex !== null && snapshot.players.get(snapshot.identityHex) !== undefined,
    // Undefined unless waiting, so modes off and shadow pass exactly the fields they always did.
    ...(terrain.ready ? {} : { terrainReady: false }),
    profileReady: snapshot.characterProfile !== null
      && (localProfilesEnabled || snapshot.membership !== null) && snapshot.survival !== null,
  });
}

function worldClientReady(): boolean {
  return frameReady ?? worldIsReady();
}
function worldIsReady(): boolean {
  return network.gameplayReady && currentWorldLoadingStage().ready === true && worldArtSettled;
}

function clearConnectionInput(): void {
  if (connectionInputCleared) return;
  connectionInputCleared = true;
  retainedPointers.cancel();
  keys.clear();
  touchControls.reset();
  worldTouchInput.reset();
  // A stale charge must never be replayed against a replacement connection.
  clearBowChargePresentation();
  localProjectiles.clear();
  lastDirection = 'idle';
  lastSprinting = false;
  lastLow = false;
  network.setMovementIntent('idle', false);
  clearPointerPresentation();
  chatOverlay.dismiss();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function activateConnectionRecovery(action: ConnectionRecoveryAction): void {
  if (action === 'sign-in') location.assign('/?menu=1');
  // The world refused this client's protocol: a navigation reload fetches the current client (network-first shell).
  else if (action === 'reload') location.reload();
  else if (action === 'sign-out') { rememberPlaying(false); location.assign('/?logout=1'); }
  else network.retryConnection();
}

pwaClient.subscribe((status) => {
  overworldUi.setPwaUpdateStatus(status);
  retainedUi.reconcile(); syncRetainedText();
  canvas.classList.toggle('update-prompt-active', overworldUi.blockingUpdatePromptVisible || !worldClientReady());
  if (status !== 'available') return;
  setInterfaceHidden(false);
  canvas.classList.add('update-prompt-active');
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  cancelBowChargePresentation();
  overworldUi.pointerLeave();
  keys.clear();
  touchControls.reset();
  worldTouchInput.reset();
  network.setMovementIntent('idle', false);
});

function resizeForViewportChange(): void {
  // Reallocating the canvas during keyboard presentation can dismiss the iOS
  // editor. Rotation changes the host width, so fit that immediately even
  // while editing. softwareKeyboardInset handles the keyboard-only case.
  if ((document.activeElement instanceof HTMLInputElement
    || document.activeElement instanceof HTMLTextAreaElement)
    && canvasHostViewport(canvas).width === renderer.cssWidth) return;
  worldTouchInput.reset();
  resize();
}

window.addEventListener('resize', resizeForViewportChange);
window.visualViewport?.addEventListener('resize', resizeForViewportChange);
// Recovery owns input even when the HUD was hidden. Update decisions retain
// priority and continue through the existing canvas UI event handlers.
let recoveryPointerId: number | null = null;
window.addEventListener('keydown', (event) => {
  if (worldClientReady() || overworldUi.blockingUpdatePromptVisible) return;
  event.stopImmediatePropagation();
  if (event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  if (!event.repeat) worldGate.key(event);
}, { capture: true });
for (const eventName of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
  window.addEventListener(eventName, (event) => {
    const ownsPointer = recoveryPointerId === event.pointerId;
    if (!ownsPointer && (worldClientReady() || overworldUi.blockingUpdatePromptVisible)) return;
    if (event.target !== canvas && !ownsPointer) return;
    event.stopImmediatePropagation();
    if (event.cancelable) event.preventDefault();
    if (eventName === 'pointerdown') recoveryPointerId = event.pointerId;
    else if (eventName !== 'pointermove') recoveryPointerId = null;
    worldGate.pointer(eventName.slice('pointer'.length) as 'down' | 'move' | 'up' | 'cancel', event);
  }, { capture: true, passive: false });
}
window.addEventListener('wheel', (event) => {
  if (worldClientReady() || overworldUi.blockingUpdatePromptVisible || event.target !== canvas) return;
  event.stopImmediatePropagation();
  if (event.cancelable) event.preventDefault();
}, { capture: true, passive: false });
for (const activityEvent of ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const) {
  window.addEventListener(activityEvent, (event) => {
    network.noteUserActivity();
    if (activityEvent !== 'pointermove' && event.isTrusted) {
      renderMetrics.recordInputTimestamp(event.timeStamp);
    }
  }, { capture: true, passive: true });
}
window.addEventListener('focus', () => network.noteUserActivity());
window.addEventListener('keydown', (event) => {
  const activeElement = document.activeElement;
  const textEntryActive = activeElement instanceof HTMLInputElement
    || activeElement instanceof HTMLTextAreaElement
    || (activeElement instanceof HTMLElement && activeElement.isContentEditable);
  if (!isInterfaceVisibilityToggle(
    event.code,
    event.repeat,
    textEntryActive || event.isComposing,
  )) return;
  setInterfaceHidden(!interfaceHidden);
  event.preventDefault();
  event.stopPropagation();
}, { capture: true });
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && documentIsFullscreen()) event.preventDefault();
}, { capture: true });
window.addEventListener('keydown', (event) => {
  // The game menu waits until every panel of the workshop and the railway is closed.
  if (event.code === 'Escape' && !event.repeat && !chart && !seaSheet && industry.closeTopmost()) { event.preventDefault(); return; }
  if (event.target === retainedText.input || industry.enterpriseOpen || travel.modal || townLaw.modal || dyeVats.modal || seaSheet) return;
  if (spyglass.looking && !touchControlsBlocked() && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const use = spyglassKey(event.code);
    if (use === 'steer') keys.add(event.code);
    else if (use === 'lower' && !event.repeat) lowerSpyglass();
    if (use !== 'pass') { event.preventDefault(); return; }
  }
  if (event.code === 'KeyM' && !event.ctrlKey && !event.metaKey && !event.altKey && !touchControlsBlocked()) {
    if (!event.repeat) readChart();
    event.preventDefault(); return;
  }
  void audio.unlock().catch(() => undefined);
  if (!interfaceHidden) {
    if (retainedUi.key(event, 'update-ready') || retainedUi.key(event, 'delve-rewards') || retainedUi.key(event, 'delve-confirmation')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (retainedUi.key(event, 'character-name')) {
      syncRetainedText(); event.preventDefault();
      return;
    }
    if (retainedUi.key(event, 'player-trade')) {
      syncRetainedText(); event.preventDefault();
      return;
    }
    if (retainedUi.key(event, 'online-players')) { syncRetainedText(); event.preventDefault(); return; }
    if (retainedUi.key(event, 'village-board') || retainedUi.key(event, 'market-stall')) { event.preventDefault(); return; }
    if (retainedUi.key(event, 'mail')) { syncRetainedText(); event.preventDefault(); return; }
    if (retainedUi.key(event, 'fish-book')) { event.preventDefault(); return; }
    if (event.code === 'KeyU' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && (company.open || companyAvailable())) { setCompanyOpen(!company.open); event.preventDefault(); return; }
    if (retainedUi.key(event, 'company')) { event.preventDefault(); return; }
    if (retainedUi.key(event, 'field-map')) { syncRetainedText(); event.preventDefault(); return; }
    if (retainedUi.key(event, 'small-windows')) { syncRetainedText(); event.preventDefault(); return; }
    if (retainedUi.key(event, 'work-board')) { syncRetainedText(); event.preventDefault(); return; }
    if (!chatOverlay.isOpen && retainedUi.key(event, 'build-palette')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (retainedUi.key(event, 'feedback-notice')) { event.preventDefault(); return; }
    if (bedroll.active) { if (event.code === 'Escape') bedroll.close(); else retainedUi.key(event, 'camp-bed'); event.preventDefault(); return; }
    if (farmVisitor.active) { if (event.code === 'Escape') farmVisitor.close(); else retainedUi.key(event, 'farm-visitor'); event.preventDefault(); return; }
    if (farmDeed.reading) { if (event.code === 'Escape') farmDeed.close(); else retainedUi.key(event, 'farm-deed'); event.preventDefault(); return; }
    if (!chatOverlay.isOpen && retainedUi.key(event, 'quest-tracker')) {
      syncRetainedText(); event.preventDefault();
      return;
    }
    if (retainedUi.key(event, 'chat')) { syncRetainedText(); event.preventDefault(); return; }
    if (openRetainedChat(event)) { event.preventDefault(); return; }
    if (retainedUi.key(event, 'system-menus')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (retainedUi.key(event, 'npc-interaction')) {
      syncRetainedText();
      event.preventDefault();
      return;
    }
    if (retainedUi.key(event, 'character-skills') || retainedUi.key(event, 'character-character') || retainedUi.key(event, 'character-statistics') || retainedUi.key(event, 'trade-bench') || retainedUi.key(event, 'reading-quests') || retainedUi.key(event, 'reading-help')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (retainedUi.key(event, 'inventory-menus')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (retainedUi.key(event, 'hud-zoneMinimap') || retainedUi.key(event, 'hud-hotbarVitals') || retainedUi.key(event, 'hud-targetEffects')) {
      syncRetainedText(); event.preventDefault(); return;
    }
    if (event.code === 'KeyJ' && event.shiftKey && !event.repeat && canDonateApples()) {
      event.preventDefault();
      donateToBramble();
      return;
    }
    if (event.code === 'Tab') {
      setOnlinePlayersVisible(true, true);
      event.preventDefault();
      return;
    }
    // BUG-060: Escape closes the topmost open surface first (blocking hosts took it above); the menu opens only when
    // nothing is open.
    const escapeSurface = escapeClosesSurface(event.code, event.repeat, {
      chatOpen: chatOverlay.isOpen, buildMode: homesteadBuildMode, windowOpen: overworldUi.openWindow !== null,
    });
    if (escapeSurface === 'chat-input') { chatOverlay.dismiss(); syncRetainedText(); event.preventDefault(); return; }
    if (escapeSurface === 'build-mode') { toggleHomesteadBuildMode(); event.preventDefault(); return; }
    if (overworldUi.handleKeyDown(event.code, event.repeat, { ctrl: event.ctrlKey })) {
      event.preventDefault();
      return;
    }
  }
  if (isNameplateToggle(event.code, event.repeat)) {
    setOverhead(nextOverheadMode(overhead));
    setToast(OVERHEAD_TOASTS[overhead], 'info', 90);
    event.preventDefault();
    return;
  }
  const barStep = barKeyStep(event);
  if (barStep !== null && overworldUi.spellBars.usable) {
    overworldUi.turnBar(barStep, true);
    event.preventDefault();
    return;
  }
  const selectedSlot = hotbarSlotForCode(event.code);
  if (selectedSlot !== null && !event.repeat) {
    // The number keys work on the bar that is shown.
    if (overworldUi.spellBars.shown === 0) pressHotbarSlot(selectedSlot);
    else pressSpellSlot(overworldUi.spellBars.slot(selectedSlot));
    event.preventDefault();
    return;
  }
  if ((event.code === 'Minus' || event.code === 'NumpadSubtract') && !event.repeat) {
    if (event.shiftKey) changeInterfaceSize(steppedInterfaceSize(readInterfaceSize(), interfaceView(), -1, currentUiScale()));
    else worldZoomTarget = stepWorldZoom(
      worldZoomTarget,
      -1,
      renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16),
      MAX_WORLD_ZOOM,
    );
    event.preventDefault();
    return;
  }
  if ((event.code === 'Equal' || event.code === 'NumpadAdd') && !event.repeat) {
    if (event.shiftKey) changeInterfaceSize(steppedInterfaceSize(readInterfaceSize(), interfaceView(), 1, currentUiScale()));
    else worldZoomTarget = stepWorldZoom(
      worldZoomTarget,
      1,
      renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16),
      MAX_WORLD_ZOOM,
    );
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyB' && !event.repeat) {
    toggleHomesteadBuildMode();
    event.preventDefault();
    return;
  }
  const debug = debugKey(event.code, event.repeat, renderDiagnostics.enabled);
  if (debug !== null) {
    if (debug === 'panel') {
      renderDiagnostics.enabled = !renderDiagnostics.enabled;
      if (!renderDiagnostics.enabled) { debugEntitiesHidden = false; setCollisionDebug(false); }
    } else if (debug === 'collision') {
      setCollisionDebug(!debugCollision);
      setToast(debugCollision
        ? 'Collision: red blocked / cyan transition / click to inspect terrain'
        : 'Collision overlay off', 'info', 180);
    } else {
      debugEntitiesHidden = !debugEntitiesHidden;
      setToast(debugEntitiesHidden
        ? 'Entity art hidden: terrain-only debug'
        : 'Entity art visible', 'info', 180);
    }
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyF' && !event.repeat) {
    const snapshot = latestSnapshot;
    const pack = campPackAction(selectedItem(snapshot), network.campPitched);
    if (pack) {
      event.preventDefault();
      const site = campTarget(), source = network.chunkTerrainStore;
      if (!site || !source || !predicted || activeSpaceDefinition.spaceId !== TOPSIDE_SPACE_ID || network.ownPosition()?.deck) {
        setToast(PITCH_WORDS.camp_needs_ground, 'failure', 90);
        return;
      }
      const reason = campPreview.at(site, predicted.position, source, snapshot, landRegions(), campVisitorVisible);
      pack.use(site, reason, (tile, message) => showResult(network.changeIslandCamp(tile), message),
        message => setToast(message, 'failure', 90));
      return;
    }
    const door = targetInteraction(snapshot)?.payload, knocked = door?.kind === 'portal' ? knockAt(nightView(snapshot), door.portal) : null;
    if (knocked !== null) { callShopkeeper(knocked.npcId, false); event.preventDefault(); return; }
    const selectedUseDefinition = liveItemContentDefinition(snapshot, selectedItem(snapshot));
    const selectedUseAction = selectedItemUseAction(selectedUseDefinition);
    const selectedUseKind = selectedItem(snapshot);
    if (selectedUseDefinition?.tags.includes('alchemy.use')) {
      const target = selectedUseKind.startsWith('vial_') && !(selectedUseKind === 'vial_antidote' && event.shiftKey)
        ? { tileX: 0, tileY: 0 } : targetInteractionTile();
      if (!target) { setToast('Point to a place within reach', 'info'); return; }
      const coating = selectedUseKind.startsWith('vial_') && selectedUseKind !== 'vial_antidote';
      showResult(network.useMixture(selectedUseKind, target.tileX, target.tileY, event.shiftKey), coating ? 'Stand still for two seconds to coat your blade' : `${selectedUseDefinition.displayName} used`, undefined, ALCHEMY_FAILURES);
      event.preventDefault(); return;
    }
    if (selectedUseKind === 'sea_chart') { readSeaChart(); event.preventDefault(); return; }
    if (shipPartOf(selectedUseKind) !== null) { fitPart(snapshot, selectedUseKind); event.preventDefault(); return; }
    if (selectedUseKind === 'field_map') {
      readChart(); event.preventDefault(); return;
    }
    if (selectedUseKind === 'anglers_notebook') { readFishBook(); event.preventDefault(); return; }
    if (selectedUseKind === 'treasure_map') { readTreasureMap(); event.preventDefault(); return; }
    if (climbingRopes.use(selectedUseKind)) { event.preventDefault(); return; }
    if (lureThrows.use(selectedUseKind, lureAim())) { event.preventDefault(); return; }
    if (lockBreaking.use(breakingView(snapshot))) { event.preventDefault(); return; }
    if (isSpyglass(selectedUseDefinition)) { raiseSpyglass(); event.preventDefault(); return; }
    if (readMagicItem(selectedUseKind)) { event.preventDefault(); return; }
    const cellarToolAction = selectedCellarToolAction(selectedUseDefinition);
    const swingIntent = swingKeyIntent({
      hasAuthoredSwing: runtimeToolDefinition(snapshot.content.registry, selectedUseKind)?.swing !== undefined,
      resourceTargeted: targetResource(snapshot) !== null,
      cellarWallInReach: targetCellarWall(snapshot) !== null,
      cellarToolReady: cellarToolAction !== null && isVitalsTool(selectedUseKind)
        && localMount(snapshot) === null,
      anvilRepairReady: targetAnvilRepairReady(snapshot, selectedUseDefinition),
      farmToolReady: selectedFarmToolAction(selectedUseDefinition) !== null,
    });
    const swingGate = swingKeyOpensGate(swingIntent, targetResource(snapshot) !== null, selectedUseDefinition) ? targetOwnedHomesteadGate(snapshot) : null;
    if (swingGate !== null) { toggleFarmGate(swingGate); event.preventDefault(); return; }
    if (swingIntent === 'dig_cellar') {
      const cellarWall = targetCellarWall(snapshot)!;
      const performed = performToolAction(() => network.useSelected('use_at', {
        tileX: cellarWall.tileX, tileY: cellarWall.tileY, actionId: cellarToolAction!.actionId,
      }), 'Cellar wall struck', selectedUseKind);
      if (performed) facePredictedTowardTile(cellarWall);
      event.preventDefault();
      return;
    }
    if (swingIntent === 'swing' && localMount(snapshot) === null && weaponBlows(snapshot.content.registry, selectedUseKind) !== null) {
      pressBlow(blocking() && weaponArts() && shieldGuard(snapshot.content.registry, shieldKind()) !== null ? 'push' : 'light');
      event.preventDefault();
      return;
    }
    if (swingIntent === 'swing') {
      if (performToolAction(() => network.useSelected('secondary'), null, selectedUseKind)) glanceSwing(snapshot, selectedUseKind);
      event.preventDefault();
      return;
    }
    const selectedWoodcuttingAction = selectedWoodcuttingUseWithAction(selectedUseDefinition);
    const selectedUseIsContextualWorldTool = selectedContextualWorldToolAction(selectedUseDefinition) !== null;
    const selectedUseIsMelee = selectedUseAction !== null
      && selectedUseDefinition?.tags.includes('item.melee_weapon') === true
      && isVitalsTool(selectedUseKind);
    if (selectedUseIsMelee
      && localMount(snapshot) === null
      && carriedCombatTarget(snapshot) === null
      && carriedChest(snapshot) === null
      && carriedPlaceable(snapshot) === null) {
      const target = targetMeleeCombatTarget(snapshot, selectedUseKind);
      const performed = performToolAction(
        () => network.useSelected('secondary', target === null ? {} : {
          targetKind: 'homeX' in target ? 'npc' : 'combat_target',
          entityId: target.id,
        }),
        target === null ? null : 'Target struck',
        selectedUseKind,
        target === null,
      );
      if (performed && target !== null) {
        const tile = 'homeX' in target
          ? { tileX: Math.floor(target.x / TILE_SIZE_FIXED), tileY: Math.floor(target.y / TILE_SIZE_FIXED) }
          : combatTargetTile(target);
        facePredictedTowardTile(tile);
      }
      event.preventDefault();
      return;
    }
    if (selectedUseAction !== null && !selectedUseIsMelee && !selectedUseIsContextualWorldTool
      && selectedFarmToolAction(selectedUseDefinition) === null) {
      showResult(network.useSelected('secondary'), null);
      event.preventDefault();
      return;
    }
    const furniture = heldFurniture(snapshot);
    if (furniture?.place === 'ready') {
      const tile = targetInteractionTile();
      if (tile === null) setToast(worldPointer === null ? 'No placement tile targeted' : 'Move closer to place it', 'failure', 90);
      else placeFurnitureAt(tile, furniture.itemKind);
      event.preventDefault();
      return;
    }
    const farmGate = targetOwnedHomesteadGate(snapshot);
    if (farmGate !== null) {
      toggleFarmGate(farmGate);
      event.preventDefault();
      return;
    }
    const groundLightItem = targetGroundItemUse(snapshot);
    const groundItemUseAction = groundLightItem === null ? null : selectedItemLifecycleAction(
      liveItemContentDefinition(snapshot, groundLightItem.itemKind),
      'worldItemUse',
    );
    if (groundLightItem !== null && groundItemUseAction !== null) {
      showResult(
        network.interactEntity('world_item', groundLightItem.id, 'use'),
        `${liveItemLabel(snapshot, groundLightItem.itemKind)} turned ${groundLightItem.lit ? 'off' : 'on'}`,
      );
      event.preventDefault();
      return;
    }
    const campfire = targetCampfire(snapshot);
    if (campfire?.targetKind === 'placeable'
      && !campfire.authoredLandmark
      && selectedWoodcuttingAction !== null
      && isVitalsTool(selectedUseKind)) {
      performToolAction(
        () => network.useSelected('use_with', { targetKind: 'placeable', entityId: campfire.id }),
        'Campfire struck',
        selectedUseKind,
      );
      event.preventDefault();
      return;
    }
    const cookingFire = targetPlaceable(snapshot);
    if (cookingFire !== null
      && objectHasAuthoredTag(snapshot.content.registry, cookingFire, 'station.campfire')
      && objectSecondaryTarget(cookingFire,
        placeableObjectDefinition(snapshot.content.registry, cookingFire),
        objectPresentations.resolve(snapshot.content, cookingFire).state) !== null) {
      showResult(
        network.useSelected('secondary', { targetKind: 'placeable', entityId: cookingFire.id }),
        cookingFire.lit ? 'Cooking Fire extinguished' : 'Cooking Fire lit',
      );
      event.preventDefault();
      return;
    }
    const campfirePlaceable = campfire?.targetKind === 'placeable'
      ? snapshot.placeables.get(campfire.id) : undefined;
    if (campfire !== null && (campfire.targetKind === 'landmark'
      || (campfirePlaceable !== undefined && objectSecondaryTarget(campfirePlaceable,
        placeableObjectDefinition(snapshot.content.registry, campfirePlaceable),
        objectPresentations.resolve(snapshot.content, campfirePlaceable).state) !== null))) {
      showResult(
        network.useSelected('secondary', { targetKind: campfire.targetKind, entityId: campfire.id }),
        campfire.lit ? 'Campfire extinguished' : 'Campfire lit',
      );
      event.preventDefault();
      return;
    }
    const actionPlaceable = targetPlaceable(snapshot);
    if (actionPlaceable !== null
      && objectHasAuthoredTag(snapshot.content.registry, actionPlaceable, 'station.anvil')
      && selectedItemLifecycleAction(selectedUseDefinition, 'useWith') !== null) {
      showResult(network.useSelected('use_with', { targetKind: 'placeable', entityId: actionPlaceable.id }).then(() => worldSounds.action('repair')), 'Tool repaired', undefined, ANVIL_FAILURES);
      event.preventDefault();
      return;
    }
    const changed = targetToChange(snapshot, selectedUseDefinition);
    if (changed !== null) {
      showResult(network.useSelected('secondary', { targetKind: 'placeable', entityId: changed.id }), `${liveItemLabel(snapshot, changed.kind)} tinted`);
      event.preventDefault();
      return;
    }
    const hotbarLight = selectedItemRow(snapshot);
    const equipLight = selectedLightEquipRequest(selectedUseDefinition, hotbarLight);
    if (equipLight !== null && hotbarLight !== undefined) {
      showResult(network.moveInventoryItem(equipLight).then(() => hotbarLight.lit === false
        ? network.useSelected('equipment_use', { equipmentIndex: OFF_HAND_EQUIPMENT_INDEX }) : undefined),
        `${liveItemLabel(snapshot, hotbarLight.itemKind)} equipped and lit`);
      event.preventDefault();
      return;
    }
    const selectedLight = equippedLightRow(snapshot);
    const equippedLightUseAction = selectedLight === null ? null : selectedItemLifecycleAction(
      liveItemContentDefinition(snapshot, selectedLight.itemKind),
      'equipmentUse',
    );
    if (selectedLight !== null && equippedLightUseAction !== null) {
      showResult(
        network.useSelected('equipment_use', { equipmentIndex: selectedLight.index }),
        `${liveItemLabel(snapshot, selectedLight.itemKind)} turned ${selectedLight.lit === false ? 'on' : 'off'}`,
      );
      event.preventDefault();
      return;
    }
    const chest = targetChest(snapshot);
    if (chest !== null && selectedWoodcuttingAction !== null
      && isVitalsTool(selectedUseKind)) {
      performToolAction(
        () => network.useSelected('use_with', {
          targetKind: network.chestTargetKind(chest.id), entityId: chest.id,
        }),
        'Chest struck',
        selectedUseKind,
      );
      event.preventDefault();
      return;
    }
    const selectedDefinition = liveItemDefinition(snapshot, selectedItem(snapshot));
    const selectedPlaceAction = selectedItemLifecycleAction(selectedUseDefinition, 'place');
    const selectedPlaceIsFarmAction = selectedDefinition?.tags.includes('item.seed') === true
      || selectedDefinition?.tags.includes('item.farming.compost') === true
      || selectedDefinition?.tags.includes('item.farming.straw') === true
      || selectedFarmToolAction(selectedUseDefinition, selectedPlaceAction) !== null;
    if (selectedPlaceAction !== null && !selectedPlaceIsFarmAction
      && carriedCombatTarget(snapshot) === null
      && carriedChest(snapshot) === null
      && carriedPlaceable(snapshot) === null) {
      const tile = placementTarget(selectedDefinition?.tags);
      const homestead = selectedDefinition?.tags.includes('item.homestead_deed') === true;
      const boat = selectedDefinition?.tags.includes('vehicle.boat') === true;
      if (tile === null) setToast(
        homestead ? 'No homestead site targeted' : boat ? 'No water tile targeted' : 'No placement tile targeted',
        'failure',
        90,
      );
      else if (homestead && FARM_LAND_OPEN && farmDeedAim?.allowed !== true) {
        setToast(farmDeedAim?.deed.lines[0] ?? 'The surveyor is still on the way', 'failure', 90);
      } else if (homestead && !FARM_LAND_OPEN && homesteadPlacementBlocked(snapshot, tile)) {
        setToast('Homestead cannot be placed there', 'failure', 90);
      } else if (boat && boatPlacementTileBlocked(snapshot, tile)) {
        setToast(boatMayLaunch(snapshot, tile) ? 'Boats can only be placed on open water' : launchRefusal(selectedItem(snapshot)), 'failure', 90);
      } else if (!homestead && !boat && placementTileBlocked(snapshot, tile, false, { kind: selectedItem(snapshot) })) {
        setToast('Placement blocked', 'failure', 90);
      } else showResult(
        network.useSelected('place', { tileX: tile.tileX, tileY: tile.tileY }).then(() => { if (FARM_LAND_OPEN && homestead) farmDeed.grant(snapshot.profiles.get(snapshot.identityHex ?? '')?.displayName ?? 'Farmer', performance.now()); }),
        homestead ? 'Homestead established' : boat ? 'Boat launched'
          : `${liveItemLabel(snapshot, selectedItem(snapshot))} placed`,
        undefined, boat ? BOAT_FAILURES : [],
      );
      event.preventDefault();
      return;
    }
    const carriedTarget = carriedCarriableCombatTarget(snapshot);
    if (carriedTarget !== null || targetFacedCombatTarget(snapshot) !== null) {
      const placing = carriedTarget !== null;
      const tile = placing ? targetInteractionTile() : facedInteractionTile(
        predicted?.position.x ?? 0,
        predicted?.position.y ?? 0,
        predicted?.facing ?? 'down',
      );
      if (tile === null) {
        setToast('No placement tile targeted', 'failure', 90);
      } else if (placing && placementTileBlocked(snapshot, tile)) {
        setToast(`${combatTargetDefinition(snapshot, carriedTarget)!.displayName} cannot be placed there`, 'failure', 90);
      } else {
        const namedTarget = carriedTarget ?? targetFacedCombatTarget(snapshot)!;
        const label = combatTargetDefinition(snapshot, namedTarget)!.displayName;
        showResult(
          placing
            ? network.useSelected('place', { tileX: tile.tileX, tileY: tile.tileY })
            : network.interactEntity('combat_target', targetFacedCombatTarget(snapshot)!.id, 'pickup'),
          placing ? `${label} placed` : `${label} carried`,
        );
      }
      event.preventDefault();
      return;
    }
    if (carriedChest(snapshot) !== null || targetFacedChest(snapshot) !== null) {
      const placing = carriedChest(snapshot) !== null;
      const tile = placing ? targetInteractionTile() : facedInteractionTile(
        predicted?.position.x ?? 0,
        predicted?.position.y ?? 0,
        predicted?.facing ?? 'down',
      );
      if (tile === null) {
        setToast('No placement tile targeted', 'failure', 90);
      } else if (placing && placementTileBlocked(snapshot, tile)) {
        setToast('Chest cannot be placed there', 'failure', 90);
      } else {
        showResult(
          placing
            ? network.useSelected('place', { tileX: tile.tileX, tileY: tile.tileY })
            : network.interactEntity('placeable', targetFacedChest(snapshot)!.id, 'pickup'),
          placing ? 'Chest placed' : 'Chest picked up',
        );
      }
      event.preventDefault();
      return;
    }
    const selectedPlaceable = targetPlaceable(snapshot);
    const facedPlaceable = selectedPlaceable !== null && !isLoan(selectedPlaceable.id)
      && runtimeObjectCarry(snapshot.content.registry, selectedPlaceable) !== null
      ? selectedPlaceable : null;
    const handsPlaceable = carriedCarriablePlaceable(snapshot);
    if (handsPlaceable !== null || facedPlaceable !== null) {
      const placing = handsPlaceable !== null;
      const tile = placing ? targetInteractionTile() : facedInteractionTile(
        predicted?.position.x ?? 0,
        predicted?.position.y ?? 0,
        predicted?.facing ?? 'down',
      );
      if (tile === null) {
        setToast('No placement tile targeted', 'failure', 90);
      } else if (placing && placementTileBlocked(snapshot, tile, false, handsPlaceable ?? undefined)) {
        setToast('Placement blocked', 'failure', 90);
      } else {
        showResult(
          placing
            ? network.useSelected('place', { tileX: tile.tileX, tileY: tile.tileY })
            : network.interactEntity('placeable', facedPlaceable!.id, 'pickup'),
          placing
            ? `${liveItemLabel(snapshot, handsPlaceable.kind)} placed`
            : `${liveItemLabel(snapshot, facedPlaceable!.kind)} carried`,
        );
      }
      event.preventDefault();
      return;
    }
    const item = selectedItem(snapshot);
    if (selectedAimedUseAction(snapshot) !== null) {
      setToast('Hold left mouse to draw the bow');
      event.preventDefault();
      return;
    }
    if (localMount(snapshot) !== null) {
      setToast('Tools cannot be used while riding', 'failure');
      event.preventDefault();
      return;
    }
    if (furniture !== null) {
      setToast(furniturePlacementRefusal(furniture.place,
        [...snapshot.homesteads].some(home => home.owner.toHexString() === accountHexOf(snapshot.identityHex)),
        fillNames('{first:npc:marlow}', snapshot.content.registry.definitions)), 'info', 180);
      event.preventDefault();
      return;
    }
    const fishingToolAction = selectedFishingToolAction(selectedUseDefinition);
    if (fishingToolAction !== null) {
      if (ignoreDistantTileToolInput(snapshot)) {
        event.preventDefault();
        return;
      }
      const target = targetFishingTile();
      if (target === null) setToast('Target a clear water tile', 'failure', 90);
      else performFishingCast(target, item, fishingToolAction.castActionId);
      event.preventDefault();
      return;
    }
    const cropTile = targetFarmTile();
    const selectedCropItem = selectedItem(snapshot);
    const cropAtTarget = targetCrop(snapshot);
    if (plantCareInHand(snapshot.content.registry, selectedCropItem) === 'prune') {
      const plant = plantToTend(snapshot);
      if (plant !== null) tendPlant(plant); else setToast('Stand beside a vine or a fruit tree of a farm', 'failure', 90);
      event.preventDefault();
      return;
    }
    if (liveItemDefinition(snapshot, selectedCropItem)?.tags.includes('item.farming.compost') === true) {
      const plant = plantToTend(snapshot);
      if (plant !== null) tendPlant(plant);
      else if (cropTile === null) setToast('Target a growing crop', 'failure', 90);
      else showResult(network.useSelected('place', { tileX: cropTile.tileX, tileY: cropTile.tileY }), 'Crop composted');
      event.preventDefault();
      return;
    }
    if (liveItemDefinition(snapshot, selectedCropItem)?.tags.includes('item.farming.straw') === true) {
      layStraw(cropTile);
      event.preventDefault();
      return;
    }
    if (cropTile !== null && cropAtTarget === null
      && liveItemDefinition(snapshot, selectedCropItem)?.tags.includes('item.seed') === true) {
      showResult(
        network.useSelected('place', { tileX: cropTile.tileX, tileY: cropTile.tileY }),
        'Seeds planted',
      );
      event.preventDefault();
      return;
    }
    const farmToolAction = selectedFarmToolAction(selectedUseDefinition);
    if (farmToolAction !== null) {
      if (ignoreDistantTileToolInput(snapshot)) {
        event.preventDefault();
        return;
      }
      const tile = targetFarmTile();
      if (tile === null) {
        // With a tile under the pointer, a farm refuses only those it does not belong to.
        setToast(targetInteractionTile() !== null && latestSnapshot.homesteads.get(activeSpaceDefinition.spaceId) !== undefined ? 'Only the owner farms this land' : 'No farm tile targeted', 'failure', 90);
      } else {
        const restoring = farmToolAction.restoreActionId !== null && cropAtTarget === null
          && latestSnapshot.soil.get(farmSoilKey(
            tile.tileX,
            tile.tileY,
            activeSpaceDefinition.spaceId,
          )) !== undefined;
        performFarmToolAction(
          tile,
          item,
          farmToolAction.mode,
          restoring ? farmToolAction.restoreActionId! : farmToolAction.useActionId,
        );
      }
      event.preventDefault();
      return;
    }
    const selectedWorldToolAction = selectedContextualWorldToolAction(selectedUseDefinition);
    // Items with no world action simply do nothing on the use key.
    if (selectedWorldToolAction !== null) {
      const resource = targetResource(snapshot);
      const cellarWall = resource === null ? targetCellarWall(snapshot) : null;
      const cellarToolAction = selectedCellarToolAction(selectedUseDefinition);
      if (!isVitalsTool(item)) {
        setToast('This tool is not ready for world use', 'failure', 90);
      } else if (cellarWall !== null && cellarToolAction !== null) {
        const performed = performToolAction(
          () => network.useSelected('use_at', {
            tileX: cellarWall.tileX,
            tileY: cellarWall.tileY,
            actionId: cellarToolAction.actionId,
          }),
          'Cellar wall struck',
          item,
        );
        if (performed) facePredictedTowardTile(cellarWall);
      } else if (resource === null) {
        if (performToolAction(() => network.useSelected('secondary'), null, item, true)) glanceSwing(snapshot, item);
      } else {
        const efficientRank = runtimeSkillCapabilities(
          snapshot.content.registry,
          Object.fromEntries([...snapshot.skillNodes].map(({ nodeId, rank }) => [nodeId, rank])),
        ).efficientStrikesRank;
        const miningPayout = resource.yieldProgress + miningWorkPerHit(efficientRank) >= MINING_YIELD_WORK;
        const resourceDefinition = runtimeResourceDefinition(snapshot.content.registry, resource);
        const result = resourceDefinition?.mining?.nodeClass === 'rock'
          ? miningPayout && resource.richness <= 1 ? 'Rock depleted'
            : miningPayout ? 'Pebble chipped' : 'Rock struck'
          : resourceDefinition?.interaction.mode === 'mine'
            || (resourceDefinition === null && isMineableOreKind(resource.kind, snapshot.content.registry))
          ? miningPayout && resource.richness <= 1 ? 'Vein depleted'
            : miningPayout ? 'Yield produced' : 'Ore struck'
          : resource.health > 1 ? 'Chop!' : 'Tree felled';
        performToolAction(
          () => network.useSelected('use_with', { targetKind: 'resource', entityId: resource.id }),
          result,
          item,
        );
      }
    }
    event.preventDefault();
    return;
  }
  if (event.code === TOUCH_ACTION_KEY_CODES.dodge && !event.repeat) {
    if (shipHelm.state !== null) { useAnchor(); event.preventDefault(); return; }
    if (!defenseInputAvailable()) {event.preventDefault();return;}
    const aim=defenseAim();
    showResult(network.combatDefense('dodge',aim.x,aim.y),'Dodge · 18 vigour');
    event.preventDefault();return;
  }
  if (event.code === WEAPON_ART_KEY && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && blowInputAvailable()) { pressSpecial(); event.preventDefault(); return; }
  if (event.code === 'KeyX') { keys.add(event.code); event.preventDefault();return; }
  if (event.code === LOW_WALK_KEY && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (!event.repeat) lowWalk.press(performance.now());
    event.preventDefault(); return;
  }
  if (event.code === 'Space' && !event.repeat) {
    const mountedNpc = localMount(latestSnapshot);
    const mount = runtimeNpcMount(latestSnapshot.content.registry, mountedNpc);
    if (jumpInputSkillAvailable(
      latestSnapshot.skillNodes, mount, mountedNpc !== null, latestSnapshot.content.registry,
    )) {
      showResult(network.jumpHorse(), mount?.adapter === 'horse' ? 'Horse jump!' : 'Jump!');
    }
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyE' && !event.repeat) {
    const interaction = targetInteraction(latestSnapshot);
    if (interaction !== null) interaction.activate();
    // Nothing here to use. The world knows whether there is more to it, and never says so.
    else if (localMount(latestSnapshot) === null) void network.feelWall().catch(() => undefined);
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyV' && !event.repeat) {
    const weapon=latestSnapshot.playerCells.get(selectedSlotCell(MAIN_HAND_SELECTED_SLOT));
    if (weapon !== undefined && weapon.itemKind !== 'empty' && weapon.quantity > 0) selectSlotOptimistically(MAIN_HAND_SELECTED_SLOT);
    else setToast('Equip a weapon in Main Hand first', 'failure');
    event.preventDefault();
    return;
  }
  if (event.code === 'KeyQ' && !event.repeat) {
    if (localMount(latestSnapshot) !== null) {
      setToast('Items cannot be dropped while riding', 'failure');
      event.preventDefault();
      return;
    }
    showResult(network.dropSelected(), 'Dropped selected slot', startPredictedAction('drop'));
    event.preventDefault();
    return;
  }
  if (event.code.startsWith('Arrow')) event.preventDefault();
  if (!event.repeat && (event.code === 'KeyW' || event.code === 'ArrowUp')) shipHelm.tap('up');
  if (!event.repeat && (event.code === 'KeyS' || event.code === 'ArrowDown')) shipHelm.tap('down');
  keys.add(event.code);
});
window.addEventListener('keyup', (event) => {
  if (event.code !== 'Tab' || !releaseOnlinePlayersTab()) return;
  event.preventDefault();
});
document.addEventListener('visibilitychange', () => {
  weatherTickClock.pause();
  if (renderDiagnostics.enabled) renderDiagnostics.reset();
  if (document.hidden) { retainedPointers.cancel(); releaseDefenseHold(); clearPointerPresentation(); }
});
window.addEventListener('keyup', (event) => {
  keys.delete(event.code);
  if (event.code === 'KeyF') blowInput.release(performance.now());
  if (event.code === LOW_WALK_KEY) lowWalk.release(performance.now());
});

function clearPointerPresentation(): void {
  worldPointer = null;
  hoveredInteractionTile = null;
  retainedUi.clearHover();
  chatOverlay.root.input.clearHover();
  overworldUi.pointerLeave();
}

window.addEventListener('blur', () => {
  retainedPointers.cancel();
  releaseDefenseHold(); blowInput.drop();
  setOnlinePlayersVisible(false);
  keys.clear();
  lowWalk.release(performance.now());
  touchControls.reset();
  worldTouchInput.reset();
  cancelBowChargePresentation();
  clearPointerPresentation();
});
function dispatchTouchControlAction(action: TouchControlAction): void {
  if (action === 'movement' || action === 'block') return;
  if (action === 'dodge' && shipHelm.state !== null) { useAnchor(); return; }
  // Both thumbs at once, or the attack button while the bow is drawn: the art of the weapon.
  if (action === 'dodge' && touchControls.attackHeld && blowInput.busy && weaponArts()) { blowInput.drop(); pressSpecial(); return; }
  if (action === 'secondary' && bowChargeStartedAtMs !== null) { pressSpecial(); return; }
  if (action === 'dodge') { if(!defenseInputAvailable())return; const aim=defenseAim();showResult(network.combatDefense('dodge',aim.x,aim.y),'Dodge · 18 vigour');return; }
  // Control touches are intercepted before world-pointer handling, preserving
  // the last deliberately selected tile without replacing it with this button.
  const code = action === 'interact' ? 'KeyE' : action === 'secondary' ? 'KeyF' : 'Space';
  window.dispatchEvent(new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    code,
    key: action === 'interact' ? 'e' : action === 'secondary' ? 'f' : ' ',
  }));
  if (action === 'secondary') attackTouched = true;
}

function touchControlsBlocked(): boolean {
  return chart !== undefined || seaSheet !== undefined || travel.modal || townLaw.modal || dyeVats.modal || industry.enterpriseOpen || anotherModalBlocksIndustry();
}
function anotherModalBlocksIndustry(): boolean {
  return !retainedUiAvailable() || overworldUi.openWindow !== null || onlinePlayersVisible
    || characterNamePrompt.isActive || npcInteractionUi.active || tradeUi.active || chatOverlay.isOpen
    || delve.blocking || farmDeed.reading || bedroll.active || farmVisitor.active || villageBoard.open || marketStall.open || mail.open || fishBook.open || company.open || workBoard.open;
}
function syncTouchControls(): void {
  const [width, height] = touchControlViewport();
  touchControls.setBounds(width, height);
  touchControls.setBlocked(touchControlsBlocked());
}

function touchControlViewport(): readonly [number, number] {
  const viewport = hudViewportCss();
  const uiScale = currentUiScale();
  return [viewport.width / uiScale, viewport.height / uiScale];
}

// Unowned world gestures retain their separate pinch/hold authority. Retained
// thumb-control tails are captured earlier by RetainedUiPointers, including
// outside-canvas releases and lost capture.
window.addEventListener('pointermove', (event) => {
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  if (worldTouchInput.pointerMove({ pointerId: event.pointerId, x: canvasX, y: canvasY })) {
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    return;
  }
}, { capture: true });
window.addEventListener('pointerup', (event) => {
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  if (worldTouchInput.pointerUp({ pointerId: event.pointerId, x: canvasX, y: canvasY }, false)) {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    return;
  }
}, { capture: true });
window.addEventListener('pointercancel', (event) => {
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  if (worldTouchInput.pointerUp({ pointerId: event.pointerId, x: canvasX, y: canvasY }, true)) {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    return;
  }
}, { capture: true });
let spyglassPointer: number | null = null;
function pullSpyglass(event: PointerEvent): void {
  const [x, y] = pointerCanvasPosition(event), right = x - renderer.cssWidth / 2, down = y - renderer.cssHeight / 2;
  spyglass.pull(Math.hypot(right, down) < 24 ? null : [right, down]);
}
/** While one looks only the stick and the button that lowers the glass are there; anywhere else one pulls it that way. */
function spyglassTakes(event: PointerEvent): boolean {
  if (!spyglass.looking || touchControlsBlocked()) return false;
  if (!retainedPointers.dispatch('down', event, 'touch-controls') && event.button === 0) {
    spyglassPointer = event.pointerId; pullSpyglass(event); canvas.setPointerCapture(event.pointerId);
  }
  return true;
}
function releaseSpyglass(event: PointerEvent): void {
  if (event.pointerId === spyglassPointer) { spyglassPointer = null; spyglass.pull(null); }
}
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(end, releaseSpyglass);
canvas.addEventListener('pointermove', (event) => {
  // Every window is offered the move and asks whether the world is ready. That cannot change while one move is handled.
  frameReady = worldIsReady();
  try { pointerMoved(event); } finally { frameReady = undefined; }
});
function pointerMoved(event: PointerEvent): void {
  if (event.pointerId === spyglassPointer) pullSpyglass(event);
  touchControls.notePointerType(event.pointerType);
  syncTouchControls();
  const [x, y] = pointerUiPosition(event);
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  worldPointer = { x: canvasX, y: canvasY };
  industry.pointer(canvasX, canvasY, latestRenderedZoom, 'move', event.pointerId);
  refreshHoveredInteractionTile();
  if (interfaceHidden) return;
  overworldUi.systemCursorMove({ x, y });
  if (retainedPointers.dispatch('move', event, 'update-ready') || retainedPointers.dispatch('move', event, 'delve-rewards') || retainedPointers.dispatch('move', event, 'delve-confirmation')) return;
  if (retainedPointers.dispatch('move', event, 'character-name')) return;
  if (retainedPointers.dispatch('move', event, 'player-trade')) return;
  if (retainedPointers.dispatch('move', event, 'npc-interaction')) return;
  if (retainedPointers.dispatch('move', event, 'camp-bed') || retainedPointers.dispatch('move', event, 'farm-visitor') || retainedPointers.dispatch('move', event, 'online-players')) return;
  if (retainedPointers.dispatch('move', event, 'village-board') || retainedPointers.dispatch('move', event, 'market-stall')) return;
  if (retainedPointers.dispatch('move', event, 'mail')) return;
  if (retainedPointers.dispatch('move', event, 'fish-book')) return;
  if (retainedPointers.dispatch('move', event, 'company')) return;
  if (retainedPointers.dispatch('move', event, 'field-map')) return;
  if (retainedPointers.dispatch('move', event, 'small-windows')) return;
  if (retainedPointers.dispatch('move', event, 'work-board')) return;
  if (retainedPointers.dispatch('move', event, 'inventory-menus')) return;
  if (retainedPointers.dispatch('move', event, 'character-skills') || retainedPointers.dispatch('move', event, 'character-character') || retainedPointers.dispatch('move', event, 'character-statistics') || retainedPointers.dispatch('move', event, 'system-menus') || retainedPointers.dispatch('move', event, 'trade-bench') || retainedPointers.dispatch('move', event, 'reading-quests') || retainedPointers.dispatch('move', event, 'reading-help')) return;
  if (retainedPointers.dispatch('move', event, 'build-palette')) { chatOverlay.root.input.clearHover(); return; }
  if (retainedPointers.dispatch('move', event, 'feedback-notice')) return;
  if (retainedPointers.dispatch('move', event, 'chat')) return;
  overworldUi.pointerMove({ x, y }, { shift: event.shiftKey });
  if (overworldUi.openWindow === null && !chatOverlay.isHovered && retainedPointers.dispatch('move', event, 'quest-tracker')) return;
  if (retainedPointers.dispatch('move', event, 'farm-deed') || retainedPointers.dispatch('move', event, 'delve-run')) return;
  if (retainedPointers.dispatch('move', event, 'hud-zoneMinimap') || retainedPointers.dispatch('move', event, 'hud-hotbarVitals') || retainedPointers.dispatch('move', event, 'hud-targetEffects')) return;
  retainedPointers.dispatch('move', event, 'touch-controls');
}
canvas.addEventListener('pointerleave', (event) => {
  industry.leave();
  // A captured retained gesture can finish outside the canvas. Legacy leave
  // cleanup must not clear its inventory preview before the owned release.
  if (retainedUi.tracksPointer(event.pointerId)) { retainedUi.clearHover(); return; }
  clearPointerPresentation();
});
const industryPointers = new Set<number>();
function cancelIndustryPointer(event: PointerEvent) {
  if (industryPointers.delete(event.pointerId)) industry.cancel(event.pointerId);
}
canvas.addEventListener('pointercancel', cancelIndustryPointer);
canvas.addEventListener('lostpointercapture', cancelIndustryPointer);
canvas.addEventListener('pointerdown', (event) => {
  if (overworldUi.openWindow !== null && event.button === 0) audio.emit({ action: 'button' });
  // Scoped pointer misses can synchronously blur native editing. Preserve the
  // gesture's original dismissal ownership before any dispatch or text sync.
  const wasChatOpen = chatOverlay.isOpen;
  // Keep an existing chat draft while its own retained controls take capture.
  if (!wasChatOpen) { retainedUi.clearFocus(); syncRetainedText(); }
  void audio.unlock().catch(() => undefined);
  touchControls.notePointerType(event.pointerType);
  syncTouchControls();
  const [x, y] = pointerUiPosition(event);
  if (event.pointerType === 'touch' && worldTouchInput.pinching) {
    const [canvasX, canvasY] = pointerCanvasPosition(event);
    worldTouchInput.pointerDown({ pointerId: event.pointerId, x: canvasX, y: canvasY });
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (!interfaceHidden) overworldUi.systemCursorDown({ x, y });
  if (spyglassTakes(event)) { event.preventDefault(); return; }
  if (!interfaceHidden && (retainedPointers.dispatch('down', event, 'update-ready') || retainedPointers.dispatch('down', event, 'delve-rewards') || retainedPointers.dispatch('down', event, 'delve-confirmation'))) {
    event.preventDefault(); return;
  }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'player-trade')) {
    event.preventDefault();
    return;
  }
  if (!interfaceHidden && (retainedPointers.dispatch('down', event, 'camp-bed') || retainedPointers.dispatch('down', event, 'farm-visitor') || retainedPointers.dispatch('down', event, 'online-players'))) { event.preventDefault(); return; }
  if (!interfaceHidden && (retainedPointers.dispatch('down', event, 'village-board') || retainedPointers.dispatch('down', event, 'market-stall'))) { event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'mail')) { syncRetainedText(); event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'fish-book')) { event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'company')) { event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'field-map')) { event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'small-windows')) { event.preventDefault(); return; }
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'work-board')) { event.preventDefault(); return; }
  if (event.button === 0 && terrainInspectorPointerDown(x, y)) {
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (!interfaceHidden && !characterNamePrompt.isActive && !npcInteractionUi.active
    && !chatOverlay.isOpen && overworldUi.pointerBuildControl({ x, y }, event.button)) {
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  // Scoped dispatch does not sort passive hosts. Match paint order before a
  // thumb control can claim a compact HUD overlap or mutate the world target.
  if (!interfaceHidden && retainedPointers.dispatch('down', event, 'build-palette')) { event.preventDefault(); return; }
  if (retainedPointers.dispatch('down', event, 'feedback-notice')) { event.preventDefault(); return; }
  const passiveHudRouted = touchControls.visible && !touchControlsBlocked();
  if (!interfaceHidden && (retainedPointers.dispatch('down', event, 'farm-deed') || retainedPointers.dispatch('down', event, 'delve-run'))) { event.preventDefault(); return; }
  if (passiveHudRouted) {
    if (retainedPointers.dispatch('down', event, 'quest-tracker')
      || retainedPointers.dispatch('down', event, 'hud-zoneMinimap')
      || retainedPointers.dispatch('down', event, 'hud-hotbarVitals')
      || retainedPointers.dispatch('down', event, 'hud-targetEffects')) {
      event.preventDefault(); return;
    }
  }
  if (retainedPointers.dispatch('down', event, 'touch-controls')) {
    event.preventDefault(); return;
  }
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  worldPointer = { x: canvasX, y: canvasY };
  refreshHoveredInteractionTile();
  if (debugCollision) {
    if (event.button === 0) {
      debugTerrainPoint = {
        worldX: latestCameraX + canvasX / latestRenderedZoom,
        worldY: latestCameraY + canvasY / latestRenderedZoom,
      };
      resetTerrainInspectorLayers();
    } else if (event.button === 2) {
      debugTerrainPoint = null;
      resetTerrainInspectorLayers();
    }
    event.preventDefault();
    return;
  }
  if (!interfaceHidden) {
    if (retainedPointers.dispatch('down', event, 'character-name')) {
      event.preventDefault();
      return;
    }
    if (retainedPointers.dispatch('down', event, 'npc-interaction')) {
      event.preventDefault(); return;
    }
    if (retainedPointers.dispatch('down', event, 'character-skills') || retainedPointers.dispatch('down', event, 'character-character') || retainedPointers.dispatch('down', event, 'character-statistics') || retainedPointers.dispatch('down', event, 'system-menus') || retainedPointers.dispatch('down', event, 'trade-bench') || retainedPointers.dispatch('down', event, 'reading-quests') || retainedPointers.dispatch('down', event, 'reading-help')) {
      event.preventDefault(); return;
    }
    if (retainedPointers.dispatch('down', event, 'inventory-menus')) {
      event.preventDefault(); return;
    }
    // The retained window tree is visually above chat and therefore receives
    // the first opportunity to capture input as well. Previously chat could
    // activate through a modal that was correctly painted over it.
    if (overworldUi.pointerDown({ x, y }, event.button, {
      shift: event.shiftKey,
      pointerType: event.pointerType,
    })) {
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (retainedPointers.dispatch('down', event, 'chat')) {
      event.preventDefault();
      return;
    }
    if (!passiveHudRouted && overworldUi.openWindow === null && retainedPointers.dispatch('down', event, 'quest-tracker')) {
      event.preventDefault();
      return;
    }
    if (!passiveHudRouted && !interfaceHidden && (retainedPointers.dispatch('down', event, 'hud-zoneMinimap') || retainedPointers.dispatch('down', event, 'hud-hotbarVitals') || retainedPointers.dispatch('down', event, 'hud-targetEffects'))) {
      event.preventDefault(); return;
    }
  }
  retainedUi.clearFocus(); syncRetainedText();
  if (wasChatOpen) { chatOverlay.blurInput(); event.preventDefault(); return; }
  const worldPointerAvailable = interfaceHidden
    || (overworldUi.openWindow === null && !chatOverlay.isOpen);
  // An armed spell is cast at a machine, not swallowed by it: its window stays shut.
  if (event.button === 0 && worldPointerAvailable && !touchControlsBlocked() && spellCaster.armed === null && industry.pointer(canvasX, canvasY, latestRenderedZoom, 'down', event.pointerId)) {
    industryPointers.add(event.pointerId);
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (event.pointerType !== 'touch' && event.button === 0 && worldPointerAvailable && spellCaster.target()) { event.preventDefault(); return; }
  if (event.pointerType === 'touch' && event.button === 0 && worldPointerAvailable) {
    if (worldTouchActionAvailable()) worldTouchInput.pointerDown({ pointerId: event.pointerId, x: canvasX, y: canvasY }, spellCaster.pendingTarget);
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  performWorldPointerAction(event, canvasX, canvasY, worldPointerAvailable);
});
function worldTouchActionAvailable(): boolean {
  // Hidden HUD alone allows world gestures; an open window, chat, or blocking
  // dialogue still owns input even if it appeared after this touch started.
  return !industry.enterpriseOpen && !travel.modal && !townLaw.modal && worldClientReady() && overworldUi.openWindow === null && !chatOverlay.isOpen
    && !chatInteractionBlocked() && latestSnapshot.rogueRun?.phase !== 'reward';
}

function dispatchWorldTouchAction(point: WorldTouchPoint, capturePointer: boolean): void {
  if (!worldTouchActionAvailable()) return;
  worldPointer = { x: point.x, y: point.y };
  refreshHoveredInteractionTile();
  performWorldPointerAction({
    button: 0, pointerId: point.pointerId, preventDefault: () => undefined,
  }, point.x, point.y, true, capturePointer);
}

function performWorldPointerAction(
  event: Pick<PointerEvent, 'button' | 'pointerId' | 'preventDefault'>,
  canvasX: number,
  canvasY: number,
  worldPointerAvailable: boolean,
  capturePointer = true,
): void {
  if (homesteadBuildMode && event.button === 0 && worldPointerAvailable
    && hoveredInteractionTile !== null) {
    const selection = homesteadBuildPalette.selection;
    if (activeSpaceDefinition.generator === 'residence') {
      const tile = hoveredInteractionTile;
      if (furnitureMoves.pending || constructionRequests.pending) { event.preventDefault(); return; }
      if(homesteadBuildPalette.constructionTool!==null){
        const preview=constructionPreviewAt(tile);
        if(preview.failure!==null)setToast(sentenceCase(preview.failure),'failure',120);
        else constructionProposal={scope:constructionScope(),tool:homesteadBuildPalette.constructionTool,tile:{...tile},preview};
        event.preventDefault();return;
      }
      if (selection.kind === 'move') {
        try {
        if (!furnitureMoves.selected) {
          const item = furnitureAtTile(currentFurniture(), tile.tileX, tile.tileY);
          const row = item ? latestSnapshot.placeables.get(BigInt(item.id)) : undefined;
          const failure = item ? furniturePickupFailure(item, currentFurniture(), predicted?.position ?? { x: 0, y: 0 }, furnitureCollision,
            latestSnapshot.activePlaceable?.id.toString() === item.id) : 'Select furniture to move';
          if (failure || !row) setToast(failure ?? 'Select furniture', 'failure', 120);
          else {
            const definition = placeableObjectDefinition(latestSnapshot.content.registry, row);
            furnitureMoves.select({ ...row, kind: definition?.components.placement?.item.slice(5) ?? row.kind });
            setToast(buildGuidance(touchControls.available).move, 'info', 120);
          }
        } else {
          const moving = furnitureMoves.selected, current = latestSnapshot.placeables.get(moving.id);
          if (!current || hearthFurnitureRevision(current.stateJson) !== hearthFurnitureRevision(moving.stateJson)) {
            furnitureMoves.cancel(); setToast('Furniture changed — select it again', 'failure', 120);
          } else {
            const preview = furniturePreviewAt(tile, moving.kind, moving.id.toString());
            if (preview.failure !== null || !preview.candidate) setToast(preview.failure ?? 'Choose a destination', 'failure', 120);
            else showResult(furnitureMoves.moveTo(tile.tileX, tile.tileY,
              preview.candidate.supportId === undefined ? undefined : BigInt(preview.candidate.supportId)), 'Furniture moved');
          }
        }
        } catch {
          furnitureMoves.cancel();
          setToast('Furniture state needs repair', 'failure', 120);
        }
      } else if (selection.kind === 'remove') {
        const item = furnitureAtTile(currentFurniture(), tile.tileX, tile.tileY);
        if (!item) setToast('Select furniture to pick up', 'failure', 90);
        else {
          const failure = furniturePickupFailure(item, currentFurniture(), predicted?.position ?? { x: 0, y: 0 }, furnitureCollision,
            latestSnapshot.activePlaceable?.id.toString() === item.id);
          if (failure) setToast(failure, 'failure', 120);
          else showResult(network.pickupHearthFurniture(BigInt(item.id)), 'Furniture returned to your bag');
        }
      } else if (selection.kind === 'place') {
        placeFurnitureAt(tile, selection.itemKind);
      }
      event.preventDefault();
      return;
    }
    if (selection.kind === 'remove') {
      const target = latestSnapshot.placeables.find((placeable) => {
        if (placeable.carriedBy !== undefined) return false;
        return homesteadBuildFootprintTiles(
          runtimeHomesteadBuildDefinition(latestSnapshot.content.registry, placeable) ?? { footprint: { width: 1, height: 1 } },
          placeable.tileX,
          placeable.tileY,
        ).some((tile) => tile.tileX === hoveredInteractionTile!.tileX
          && tile.tileY === hoveredInteractionTile!.tileY);
      });
      const stair = farmStairAtTile(hoveredInteractionTile);
      if (stair !== null) showResult(network.removeFarmStair(stair.id), 'Stair taken down, all material returned');
      else if (target === undefined) setToast('Select a built object to remove', 'failure', 90);
      else showResult(network.removeHomesteadBuildable(target.id), 'Build removed — refund delivered');
    } else if (selection.kind === 'place' && farmStairOfEntry(selection.itemKind) !== null) {
      const preview = farmStairPreviewNow();
      if (preview?.refusal != null) setToast(failureToastText(`farm_stair_${preview.refusal}`), 'failure', 120);
      else if (preview !== null) showResult(network.buildFarmStair(preview.stair), `${FARM_STAIRS[preview.stair.kind].displayName} built`);
    } else if (selection.kind === 'place') {
      showResult(
        network.placeHomesteadBuildable(
          selection.itemKind,
          hoveredInteractionTile.tileX,
          hoveredInteractionTile.tileY,
        ),
        `${liveItemDefinition(latestSnapshot, selection.itemKind)?.displayName ?? sentenceCase(selection.itemKind)} built`,
      );
    }
    event.preventDefault();
    return;
  }
  if (event.button === 0 && worldPointerAvailable && !homesteadBuildMode) {
    const tool = selectedItem(latestSnapshot);
    if (tool === 'sea_chart') { readSeaChart(); event.preventDefault(); return; }
    if (shipPartOf(tool) !== null) { fitPart(latestSnapshot, tool); event.preventDefault(); return; }
    if (tool === 'field_map') {
      readChart(); event.preventDefault(); return;
    }
    if (tool === ANGLERS_NOTEBOOK) { readFishBook(); event.preventDefault(); return; }
    if (tool === TREASURE_MAP) { readTreasureMap(); event.preventDefault(); return; }
    if (climbingRopes.use(tool)) { event.preventDefault(); return; }
    if (isSpyglass(liveItemContentDefinition(latestSnapshot, tool))) { raiseSpyglass(); event.preventDefault(); return; }
  }
  if ((event.button === 0 || event.button === 2) && worldPointerAvailable && predicted && hoveredInteractionTile
    && !homesteadBuildMode && localMount(latestSnapshot) === null
    && selectedAimedUseAction(latestSnapshot) === null) {
    const tile = hoveredInteractionTile, registry = latestSnapshot.content.registry;
    const placeable = [...latestSnapshot.placeables].find(row => isLoan(row.id) && row.spaceId === activeSpaceDefinition.spaceId
      && row.kind !== 'camp_tent' && (row.kind !== 'camp_bedroll' || row.placedBy.toHexString() === latestSnapshot.identityHex)
      && runtimeObjectFootprintTiles(registry, row).some(at => at.tileX === tile.tileX && at.tileY === tile.tileY));
    if (placeable && besideLoan(registry, placeable, predicted.position)) {
      const presentation = objectUseMetadata(registry, placeable, objectPresentations.resolve(latestSnapshot.content, placeable).state);
      activateInteraction({ kind: 'placeable', ...tileInteractionPoint(tile.tileX, tile.tileY),
        stableId: 'placeable:' + placeable.id, placeable, presentation }, latestSnapshot);
      event.preventDefault();
      return;
    }
  }
  if ((event.button === 0 || event.button === 2) && worldPointerAvailable) {
    const nextTarget = entityTargetAtWorldPoint(
      latestCameraX + canvasX / latestRenderedZoom,
      latestCameraY + canvasY / latestRenderedZoom,
      latestTargetableEntities,
    );
    if (event.button === 2) {
      if (nextTarget === null) selectedEntityTarget = null;
    } else {
      const equipped = selectedItem(latestSnapshot);
      const equippedDefinition = liveItemContentDefinition(latestSnapshot, equipped);
      const aimedUse = selectedAimedUseAction(latestSnapshot) !== null;
      const fishingTool = selectedFishingToolAction(equippedDefinition);
      const farmTool = selectedFarmToolAction(equippedDefinition);
      // As with a bow: whom one points at is marked, and it flies there all the same.
      if (lureThrows.use(equipped, lureAim())) { selectedEntityTarget = nextTarget; event.preventDefault(); return; }
      if (nextTarget !== null && fishingTool === null) {
        selectedEntityTarget = nextTarget;
        if (!aimedUse) {
          event.preventDefault();
          return;
        }
      } else if (!aimedUse && farmTool === null && fishingTool === null) {
        selectedEntityTarget = null;
      }
    }
  }
  if (event.button === 0 && selectedAimedUseAction(latestSnapshot) !== null
    && carriedChest(latestSnapshot) === null
    && carriedCombatTarget(latestSnapshot) === null
    && carriedPlaceable(latestSnapshot) === null
    && worldPointerAvailable) {
    const rejection = itemActionRejection(
      selectedItemRow(latestSnapshot),
      ammunitionInReach(latestSnapshot.content.registry, latestSnapshot.playerCells.carried(), latestSnapshot.filledCells, latestSnapshot.survival?.debugBackpackSlots ?? 0, explorerSkills(latestSnapshot).deepPockets),
      (kind) => runtimeRangedWeaponDefinition(
        latestSnapshot.content.registry, kind,
      )?.ammunitionItemKind ?? null,
      (kind) => runtimeDurabilityDefinition(latestSnapshot.content.registry, kind) !== null,
    );
    if (rejection !== null) {
      setFailureToast(new Error(rejection));
      event.preventDefault();
      return;
    }
    const availableVigour = optimisticVigourCenti
      ?? latestSnapshot.stats?.vigourCenti
      ?? 0;
    if (latestSnapshot.stats !== null && availableVigour < resolvedBowChargeCostCenti(0)) {
      vigourDenyTicks = 24;
      setToast('Insufficient vigour', 'failure', 90);
      event.preventDefault();
      return;
    }
    specialShot = false;
    bowDrawTime = Math.round(bowDrawTimeMs(snapshotPlayerModifiers(latestSnapshot)) * (weaponDraw(latestSnapshot.content.registry, selectedItem(latestSnapshot))?.drawMs ?? BOW_MAX_CHARGE_MS) / BOW_MAX_CHARGE_MS);
    bowChargeStartedAtMs = performance.now();
    bowChargeStartingVigourCenti = availableVigour;
    bowChargePointerId = event.pointerId;
    const authorityPromise = network.useSelected('aimed_use', { phase: 'begin' });
    bowChargeAuthorityPromise = authorityPromise;
    const actionPresentationToken = startPredictedAction('ranged_weapon');
    void authorityPromise.catch((error: unknown) => {
      localActionPresentation.reject(actionPresentationToken);
      if (bowChargeAuthorityPromise !== authorityPromise) return;
      clearBowChargePresentation();
      setFailureToast(error);
    });
    if (capturePointer) canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  const farmItem = selectedItem(latestSnapshot);
  const farmItemDefinition = liveItemContentDefinition(latestSnapshot, farmItem);
  const cellarAction = selectedCellarToolAction(farmItemDefinition);
  if (event.button === 0 && worldPointerAvailable && cellarAction !== null
    && localMount(latestSnapshot) === null) {
    const wall = targetCellarWall(latestSnapshot);
    if (wall !== null) {
      const performed = performToolAction(() => network.useSelected('use_at', {
        tileX: wall.tileX, tileY: wall.tileY, actionId: cellarAction.actionId,
      }), 'Cellar wall struck', farmItem);
      if (performed) facePredictedTowardTile(wall);
      event.preventDefault();
      return;
    }
  }
  const farmToolAction = selectedFarmToolAction(farmItemDefinition);
  const fishingToolAction = selectedFishingToolAction(farmItemDefinition);
  if ((event.button === 0 || event.button === 2) && worldPointerAvailable
    && (farmToolAction !== null || fishingToolAction !== null)
    && ignoreDistantTileToolInput(latestSnapshot)) {
    event.preventDefault();
    return;
  }
  const farmTarget = targetFarmTile();
  const pointerCrop = targetCrop(latestSnapshot);
  if (event.button === 0 && worldPointerAvailable && plantCareInHand(latestSnapshot.content.registry, selectedItem(latestSnapshot)) === 'prune') {
    const plant = plantToTend(latestSnapshot);
    if (plant !== null) tendPlant(plant); else setToast('Stand beside a vine or a fruit tree of a farm', 'failure', 90);
    event.preventDefault();
    return;
  }
  if (event.button === 0 && worldPointerAvailable
    && farmItemDefinition?.tags.includes('item.farming.compost') === true) {
    const plant = plantToTend(latestSnapshot);
    if (plant !== null) tendPlant(plant);
    else if (farmTarget === null) setToast('Target a growing crop', 'failure', 90);
    else showResult(network.useSelected('place', { tileX: farmTarget.tileX, tileY: farmTarget.tileY }), 'Crop composted');
    event.preventDefault();
    return;
  }
  if (event.button === 0 && worldPointerAvailable && farmItemDefinition?.tags.includes('item.farming.straw') === true) {
    layStraw(farmTarget);
    event.preventDefault();
    return;
  }
  const restoringFarmTile = event.button === 2 && farmToolAction !== null
    && farmToolAction.restoreActionId !== null && farmTarget !== null
    && pointerCrop === null
    && latestSnapshot.soil.get(farmSoilKey(
      farmTarget.tileX, farmTarget.tileY, activeSpaceDefinition.spaceId,
    )) !== undefined;
  if (restoringFarmTile && localMount(latestSnapshot) === null
    && worldPointerAvailable) {
    performFarmToolAction(farmTarget, farmItem, farmToolAction.mode, farmToolAction.restoreActionId!);
    event.preventDefault();
    return;
  }
  if (event.button === 0 && farmToolAction !== null
    && farmTarget !== null && localMount(latestSnapshot) === null
    && worldPointerAvailable) {
    performFarmToolAction(farmTarget, farmItem, farmToolAction.mode, farmToolAction.useActionId);
    event.preventDefault();
    return;
  }
  if (event.button === 0 && fishingToolAction !== null
    && localMount(latestSnapshot) === null && worldPointerAvailable) {
    const fishingTarget = targetFishingTile();
    if (fishingTarget === null) setToast('Target a clear water tile', 'failure', 90);
    else performFishingCast(fishingTarget, farmItem, fishingToolAction.castActionId);
    event.preventDefault();
    return;
  }
  if (event.button === 0 && farmTarget !== null && localMount(latestSnapshot) === null
    && worldPointerAvailable && (
      liveItemDefinition(latestSnapshot, farmItem)?.tags.includes('item.seed') === true
      || pointerCrop !== null
    )) {
    showResult(
      pointerCrop === null
        ? network.useSelected('place', { tileX: farmTarget.tileX, tileY: farmTarget.tileY })
        : network.harvestCropTile(farmTarget.tileX, farmTarget.tileY),
      pointerCrop === null ? 'Seeds planted' : 'Crop harvested',
    );
    event.preventDefault();
  }
}

canvas.addEventListener('pointerup', (event) => {
  if (industryPointers.delete(event.pointerId)) {
    const [x, y] = pointerCanvasPosition(event);
    const bounds = canvas.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top ||
        event.clientY >= bounds.bottom || (!interfaceHidden && (overworldUi.openWindow !== null || chatOverlay.isOpen)) ||
        touchControlsBlocked()) industry.cancel(event.pointerId);
    else industry.pointer(x, y, latestRenderedZoom, 'up', event.pointerId);
    event.preventDefault();
    return;
  }
  if (!interfaceHidden && (overworldUi.blockingUpdatePromptVisible || delve.blocking)) {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    event.preventDefault(); return;
  }
  const [canvasX, canvasY] = pointerCanvasPosition(event);
  worldPointer = { x: canvasX, y: canvasY };
  const [x, y] = pointerUiPosition(event);
  if (!interfaceHidden) {
    if (characterNamePrompt.isActive) {
      event.preventDefault();
      return;
    }
    if (tradeUi.active) {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (npcInteractionUi.active) {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
  }
  if (event.button === 0 && bowChargePointerId === event.pointerId && bowChargeStartedAtMs !== null) {
    releaseBowShot();
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  if (interfaceHidden) {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }
  // Release Canvas ownership before a Canvas UI control focuses its native
  // text input. Mobile Safari otherwise may discard the just-opened keyboard
  // when it completes this captured pointer gesture.
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  const consumed = overworldUi.pointerUp({ x, y }, event.button, { shift: event.shiftKey });
  if (consumed) event.preventDefault();
});
canvas.addEventListener('lostpointercapture', (event) => {
  worldTouchInput.pointerUp({ pointerId: event.pointerId, x: 0, y: 0 }, true);
});
canvas.addEventListener('pointercancel', () => {
  cancelBowChargePresentation();
  worldPointer = null;
  hoveredInteractionTile = null;
  chatOverlay.root.input.cancelPointers();
  overworldUi.pointerLeave();
});
/** Ctrl + wheel turns the bars. It watches the key itself, because browsers report a pinch as Ctrl + wheel. */
const barWheel = new BarWheel();
const slotWheel = new SlotWheel();
for (const name of ['keydown', 'keyup', 'pointermove', 'pointerdown'] as const) {
  window.addEventListener(name, (event) => barWheel.modifier(event), { capture: true, passive: true });
}
window.addEventListener('blur', () => barWheel.release());
canvas.addEventListener('wheel', (event) => {
  const [x, y] = pointerUiPosition(event);
  if (!interfaceHidden && overworldUi.openWindow === null && overworldUi.spellBars.usable) {
    const turn = barWheel.wheel(event, retainedUi.panelAt({ x, y }, 'hud-hotbarVitals'));
    if (turn !== 'pass') event.preventDefault();
    if (turn !== 'pass' && turn !== 'panel') {
      if (turn !== 'hold' && retainedUiAvailable()) overworldUi.turnBar(turn, true);
      return;
    }
  }
  const slotStep = interfaceHidden || overworldUi.openWindow !== null || retainedUi.panelAt({ x, y }, 'hud-hotbarVitals') ? null : slotWheel.wheel(event);
  if (slotStep !== null) {
    event.preventDefault();
    if (slotStep !== 0 && retainedUiAvailable()) {
      overworldUi.spellBars.show(0);
      const held = optimisticSelectedSlot ?? latestSnapshot.survival?.selectedSlot ?? 0;
      const slot = nextItemSlot(held, slotStep, HOTBAR_SLOT_COUNT, (index) => overworldUi.barSpell(index) !== null);
      if (slot !== held) selectSlotOptimistically(slot);
    }
    return;
  }
  if (!interfaceHidden) {
    const overlayWheel = { point: { x, y },
      deltaX: event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale(),
      deltaY: event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale() };
    if (retainedUi.wheel(overlayWheel, 'update-ready') || retainedUi.wheel(overlayWheel, 'delve-rewards') || retainedUi.wheel(overlayWheel, 'delve-confirmation')) {
      event.preventDefault(); return;
    }
    if (retainedUi.wheel({ point: { x, y }, deltaX: event.deltaX, deltaY: event.deltaY }, 'character-name')) {
      event.preventDefault(); return;
    }
    if (retainedUi.wheel({ point: { x, y },
      deltaX: event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale(),
      deltaY: event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale(),
    }, 'player-trade')) {
      event.preventDefault();
      return;
    }
    if (retainedUi.wheel({ point: { x, y },
      deltaX: event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale(),
      deltaY: event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1) / currentUiScale(),
    }, 'npc-interaction')) {
      event.preventDefault();
      return;
    }
    const wheelUnit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.cssHeight : 1;
    const retainedWheel = { point: { x, y }, deltaX: event.deltaX * wheelUnit / currentUiScale(),
      deltaY: event.deltaY * wheelUnit / currentUiScale() };
    if (retainedUi.wheel(retainedWheel, 'online-players')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'village-board') || retainedUi.wheel(retainedWheel, 'market-stall')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'mail')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'fish-book')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'company')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'field-map')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'small-windows')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'work-board')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'build-palette')) {
      event.preventDefault(); return;
    }
    if (retainedUi.wheel(retainedWheel, 'character-skills') || retainedUi.wheel(retainedWheel, 'character-character') || retainedUi.wheel(retainedWheel, 'character-statistics') || retainedUi.wheel(retainedWheel, 'system-menus') || retainedUi.wheel(retainedWheel, 'trade-bench') || retainedUi.wheel(retainedWheel, 'reading-quests') || retainedUi.wheel(retainedWheel, 'reading-help')) {
      event.preventDefault(); return;
    }
    if (retainedUi.wheel(retainedWheel, 'inventory-menus')) {
      event.preventDefault(); return;
    }
    if (overworldUi.wheel({ x, y }, event.deltaX, event.deltaY)) {
      event.preventDefault();
      return;
    }
    if (retainedUi.wheel(retainedWheel, 'feedback-notice')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'chat')) { event.preventDefault(); return; }
    if (retainedUi.wheel(retainedWheel, 'quest-tracker')) {
      event.preventDefault(); return;
    }
    if (retainedUi.wheel(retainedWheel, 'hud-zoneMinimap') || retainedUi.wheel(retainedWheel, 'hud-hotbarVitals') || retainedUi.wheel(retainedWheel, 'hud-targetEffects')) {
      event.preventDefault(); return;
    }
  }
  if (event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  if (event.timeStamp < wheelZoomLockedUntil) return;
  wheelZoomLockedUntil = event.timeStamp + 120;
  worldZoomTarget = stepWorldZoom(
    worldZoomTarget,
    event.deltaY > 0 ? -1 : 1,
    renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16),
    MAX_WORLD_ZOOM,
  );
}, { passive: false });

resize();
const loop = createGameplayLoop({ update, render }, renderMetrics);
const removeConnectionLifecycle = installConnectionLifecycle(window, document, {
  suspend: () => {
    // A tab hidden mid-gap gets its full grace period back on return (BUG-040).
    worldGapStartedAt = null;
    clearConnectionInput();
    network.pause();
    weatherTickClock.pause();
    loop.stop();
  },
  resume: () => {
    network.resume();
    networkDirty = true;
    latestSnapshot = network.view();
    loop.start();
  },
  connectionChanged: () => { network.resume(); networkDirty = true; },
});
import.meta.hot?.dispose(removeConnectionLifecycle);
Object.assign(window, {
  __orchardOverworld: {
    protocolLighting: gameplayProtocolLighting(lightingQuality, atlasPresentation, celestialPass),
    prepareProtocolWorkload: createGameplayProtocolWorkload({
      renderer, pass: celestialPass,
      get cameraX() { return latestCameraX; }, get cameraY() { return latestCameraY; },
      get zoom() { return worldZoom; },
      get seed() { return latestSnapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED; },
      get contentRevision() { return latestSnapshot.content.registry.contentHash; },
      // Static world S6: the served chunk publication's map source (the client has no live map document).
      get mapRevision() { return worldSource.window(latestSnapshot.content.registry)?.manifest.sourceRevision ?? 0; },
      get mapContentHash() { return worldSource.window(latestSnapshot.content.registry)?.manifest.sourceHash ?? ''; },
      get resourceRevision() { return network.resourceRevision; },
      get uiWindow() { return overworldUi.openWindow; }, setUiWindow(value) { overworldUi.openWindow = value; },
      get playerIdentity() { return latestSnapshot.identityHex; },
      get lightingPreview() { return lightingPreview; }, get lightPreview() { return lightPreviewKind; },
      setLightingPreview(value) { lightingPreview = value; }, setLightPreview(value) { lightPreviewKind = value; },
      pondTies: () => protocolPondTies(activeSpaceDefinition.generator === 'homestead'
        ? homesteadSurroundingDecorations(latestSnapshot.worldSeed?.seed ?? SURVIVAL_WORLD_SEED)
        : topsideDecorations(latestSnapshot),
      topsideMapRecords(latestSnapshot)),
    }),
    nearDarts: () => [...network.nearDarts()],
    snapshot: () => network.snapshot(),
    update,
    render,
    setDirection: (direction: NetworkDirection) => network.setDirection(direction),
    harvestCropTile: (tileX: number, tileY: number) => network.harvestCropTile(tileX, tileY),
    pickupWorldItem: (itemId: bigint) => network.pickupWorldItem(itemId),
    interactNpc: (npcId: bigint) => network.interactNpc(npcId),
    chooseDialogueOption: (choiceId: string) => network.chooseDialogueOption(choiceId),
    closeNpcDialogue: () => network.closeNpcDialogue(),
    buyMerchantItem: (itemKind: string, quantity: number) => network.buyMerchantItem(itemKind, quantity),
    buyMerchantCart: (lines: readonly MerchantCartLine[]) => network.buyMerchantCart(lines),
    sellMerchantItem: (itemKind: string, quantity: number) => network.sellMerchantItem(itemKind, quantity),
    sellMerchantCart: (lines: readonly MerchantCartLine[]) => network.sellMerchantCart(lines),
    interactHorse: (horseId: bigint) => network.interactHorse(horseId),
    jumpHorse: () => network.jumpHorse(),
    dropSelected: () => network.dropSelected(),
    selectHotbar: (selectedSlot: number) => network.selectHotbar(selectedSlot),
    setCollisionDebug,
    setLightingModel,
    setLightingQuality,
    // Presentation-only review seam; never changes the shared clock or player position.
    setLightingPreview: (preview: typeof lightingPreview) => { lightingPreview = preview; },
    setMetricsDebug: (enabled: boolean) => { renderDiagnostics.enabled = enabled; },
    setEntitiesHidden: (hidden: boolean) => { debugEntitiesHidden = hidden; },
    benchmarkScenario: async (id: RenderBenchmarkScenarioId) => {
      const { renderBenchmarkScenario } = await import('@orchard/engine/render-benchmark-scenarios');
      return renderBenchmarkScenario(id);
    },
    renderMetrics: () => renderMetricsSnapshot(),
    farmMiniatures: () => farmMiniatures.diagnostics(),
    developer: () => developerMode?.look() ?? null,
    diagnostics: () => gameplayDiagnostics({ atlasPresentation, lightingModel, lightingEffectsDisabled,
      lightingQuality, lightmap, celestialPass, renderer, worldZoom, currentUiScale,
      activeSpaceDefinition, latestLightCount, rain, groundCache,
      chunks: { runtime: network.chunkRuntimeStatus ?? null, window: worldSource.status, collision: worldSource.collisionStatus, records: worldSource.recordsStatus,
        staging: worldSource.stagingStatus, readiness: spawnReadiness.status(performance.now()) } }),
    lightmapMetrics: () => ({
      averageMs: lightmap.averageMs,
      floodMs: lightmap.floodMs,
      fieldRebuilds: lightmap.fieldRebuilds,
      floodTexelsVisited: lightmap.floodTexelsVisited,
      occlusionRebuilds: lightmap.occlusionRebuilds,
      occlusionCacheHits: lightmap.occlusionCacheHits,
      boundsResizeMs: lightmap.boundsResizeMs,
      rasterizeMs: lightmap.rasterizeMs,
      mergeMs: lightmap.mergeMs,
      uploadMs: lightmap.uploadMs,
      receiverMs: lightmap.receiverMs,
      compositeMs: lightmap.compositeMs,
      model: lightingModel,
    }),
    netcodeMetrics: () => network.metrics(),
    connectionStatus: () => ({ recoveryState: network.recoveryState, gameplayReady: network.gameplayReady,
      generation: network.sessionGeneration, presentation: lastFramePresentation, recoveryModal: lastFramePresentation === 'recovery' ? connectionRecoveryState() : null }),
    audioStatus: () => audio.getStatus(),
    predictedPosition: () => predicted === null ? null : { ...predicted.position },
    travelStatus: () => ({ tick: renderTickClock.renderTick, stones: [...network.ownTravel()?.stones ?? []], word: network.ownTravel()?.word ?? '',
      casts: [...network.travelCasts()].map(cast => ({ owner: cast.owner.toHexString(), kind: cast.kind, start: Number(cast.start), ends: Number(cast.ends), ready: cast.ready })),
      passages: [...network.travelPassages()].map(row => ({ owner: row.owner.toHexString(), coming: row.coming, tick: Number(row.tick) })),
      doors: [...network.travelPortals()].map(row => ({ entrance: row.entrance, stone: row.stone, guests: row.guests, opened: Number(row.opened), closes: Number(row.closes) })) }),
    /** The player's own bench and notes, as the server sent them. */
    alchemyStatus: () => network.alchemyJson,
    townStatus: () => ({ law: network.ownTownLaw() ?? null, lock: network.ownTownLock() ?? null, area: network.ownPrivateAreas() ?? null }),
    remoteBufferDepths: () => [...remoteBuffers.entries()].map(([identity, buffer]) => ({ identity, depth: buffer.depth })),
    setWorldZoom: (zoom: number) => {
      worldZoom = Math.max(renderer.minimumZoom(activeSpaceDefinition.sizeTiles * 16), Math.min(MAX_WORLD_ZOOM, zoom));
      worldZoomTarget = worldZoom;
    },
    setUiScale: (scale: number) => { heldUiScale = scale; },
    setWorldTime: (tick: bigint) => network.setWorldTime(tick),
    setLightPreview: (kind: 'lantern' | 'torch' | null) => { lightPreviewKind = kind; },
    setWorldWeather: (mode: WeatherMode) => network.setWorldWeather(mode),
    setWorldWindDirection: (direction: WindDirectionMode) => network.setWorldWindDirection(direction),
    setNameplatesVisible: (visible: boolean) => setOverhead(visible ? 'names' : 'off'),
    setInterfaceHidden,
    interfaceHidden: () => interfaceHidden,
    openChat: () => openRetainedChat({ key: 'Enter', repeat: false }),
    openWindow: (window: 'inventory' | 'pack' | 'crafting' | 'barrel' | 'furnace' | 'cooking' | 'system' | 'settings' | null) => { overworldUi.openWindow = window; },
    uiWindow: () => overworldUi.openWindow,
  },
});
loop.start();
