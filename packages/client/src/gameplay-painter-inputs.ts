import type { GameplayCelestialPass } from './gameplay-celestial-pass.js';
import type { generateSurvivalDecorations, CollisionMap, Direction, PlayerState, SpaceDefinition, MiningNodeClass, GeneratedSurvivalDecoration, MapLandmarkInstance, RuntimeObjectProcessor } from '@orchard/sim';
import type { NearDart, WorldPlaceable, WorldResource } from '@orchard/world-bindings/types';
import type { OverworldView } from './net/overworld-connection.js';
import type { PlayerCellRow } from './net/player-container-cells.js';
import type { AvatarAnimationController, LocalActionPresentation, RenderTickClock, VisualTickClock, SampledProjectile, SampledRemote } from './net/netcode.js';
import type { WorldVisualBounds } from '@orchard/engine/overworld-art';
import type { GroundChunkCache } from '@orchard/engine/ground-cache';
import type { PointLight, UnifiedLightReceiver } from '@orchard/engine/lighting';
import type { WindTreeSource } from '@orchard/engine/weather-effects';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';
import type { LocalProjectileHitEvent, LocalProjectileStart, LocalProjectileTracker } from './local-projectile-flight.js';
import type { SelectedEntityTarget, TargetableWorldEntity } from './entity-targeting.js';
import type { LiveObjectPresentationCache } from './content/object-presentation.js';
import type { AuthoredActionArt } from './content/action-art.js';
import type { FarmMiniature, FarmPlotPicture } from './farm-miniature.js';
import type { FarmPlotTarget } from './farm-plot.js';
import type { FarmNeighbours } from './farm-neighbours.js';
import type { LoadedAsset } from '@orchard/ui';
import type { TopsideMapRecords } from '@orchard/engine/chunk-map-records';

export type PendingBowProjectile = LocalProjectileStart;

export interface RuntimeSurvivalDecoration extends GeneratedSurvivalDecoration {
  readonly landmark?: MapLandmarkInstance;
}

export type RenderWorldResource = WorldResource & { readonly ambientOnly?: boolean };

export interface GameplayPainterInputs {
  readonly terrain: TerrainArray;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly frame: import("@orchard/engine/renderer").RenderFrame;
  readonly scale: number;
  readonly context: CanvasRenderingContext2D;
  readonly seasonalDynamic: boolean;
  readonly localX: number;
  readonly localTerrainContactY: number;
  readonly art: import("@orchard/engine/overworld-art").OverworldArt;
  readonly groundCache: GroundChunkCache;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly debugEntitiesHidden: boolean;
  readonly projectedLocalY: number;
  /** The picture is of a place where the player does not stand, so no cliff is opened for them. */
  readonly farView?: boolean;
  readonly snapshot: OverworldView;
  readonly celestialPass: GameplayCelestialPass;
  readonly activeSpaceDefinition: SpaceDefinition;
  readonly renderItems: number;
  readonly weatherVisualTick: number;
  readonly lightingPreview: { clockHours: number; continuousDay: number; lunarProgress: number; lunarIllumination: number; cloudCover?: number; cameraX?: number; cameraY?: number; } | null;
  readonly renderWeatherTick: bigint;
  /** The calendar tick of the sun, the moon, the lamps and the lit windows, when somebody looks at a day of another length. Absent: that of the world. */
  readonly skyTick?: bigint;
  readonly renderWeather: import("@orchard/sim").WeatherVisualState;
  readonly alpha: number;
  /** Gather light sources into pointLights. Every lighting mode uses them; Basic draws hard-edged pools (BUG-061). */
  readonly collectLights: boolean;
  readonly objectPresentations: LiveObjectPresentationCache;
  /** How a sailing ship is drawn; the facing and the movement count for one that is moved the old way. */
  /** Where somebody stands who rides on a ferry or a balloon; null for everybody else. */
  /** Whether anybody goes along on this ship besides its helmsman. */
  readonly crewed?: (boatId: bigint) => boolean;
  readonly aboard?: (id: string) => import('./passages.js').AboardAt | null;
  readonly shipPose: (boat: import('./ship-view.js').Boat, facing: Direction, moving: boolean) => import('@orchard/engine/ship-art').ShipPose;
  /** Tells the water where a ship lies in this frame. */
  readonly shipOnWater: (boat: import('./ship-view.js').Boat, pose: import('@orchard/engine/ship-art').ShipPose, x: number, y: number) => void;
  /** The small picture of a farm in the place of its marker's tent, when there is one. */
  readonly farmMiniature: (spaceId: number) => FarmMiniature | null;
  /** Farms that lie on the land of the island, and the small picture of each when it is ready. */
  readonly farmPlots?: readonly FarmPlotTarget[];
  /** What stands on the farms next door, seen from a farm on the land of the island. */
  readonly farmNeighbours?: FarmNeighbours;
  readonly farmNeighbourArt?: (name: string) => LoadedAsset | null;
  readonly farmPlotPicture?: (target: FarmPlotTarget) => FarmPlotPicture | null;
  readonly lightVisible: import("@orchard/engine/camera").VisibleWorldBounds;
  readonly pointLights: PointLight[];
  readonly projectedLight: (light: PointLight, terrainSampleY?: number, terrainSampleX?:number) => PointLight;
  readonly homesteadSurroundingDecorations: (seed: number) => ReturnType<typeof generateSurvivalDecorations>;
  readonly seed: number;
  readonly topsideDecorations: (snapshot: OverworldView, seed: number) => readonly RuntimeSurvivalDecoration[];
  /** Topside's authored map content (static world S4e): the chunk window's records in
   * chunk mode `on`, else the live map document; null off topside. */
  readonly topsideMapRecords: TopsideMapRecords | null;
  /** In a place where rooms stay dark: what can be seen of it. */
  readonly roomsShown?: import('./room-sight.js').RoomsShown | undefined;
  readonly visible: import("@orchard/engine/camera").VisibleWorldBounds;
  readonly enqueueWorldDepth: (worldX: number, worldFootY: number, item: import("@orchard/engine/renderer").WorldDepthItem, terrainSampleY?: number, unifiedReceiver?: UnifiedLightReceiver, shadowContactY?: number, shadowBody?: import("@orchard/engine/overworld-art").ActorShadowBody) => void;
  readonly visualTickClock: VisualTickClock;
  readonly frameLightingModel: "classic" | "unified";
  readonly drawSouthFacingReceiver: (footX: number, footY: number, draw: () => void, face?: UnifiedLightReceiver) => void;
  readonly nameplates: { id?: string; x: number; y: number; name: string; offline?: boolean; own?: boolean; level?: import('./enemy-levels.js').PlateLevel | undefined; }[];
  readonly worldResourcesIncludingPersonalQuest: (snapshot: OverworldView) => readonly WorldResource[];
  readonly homesteadSurroundingResources: (seed: number) => readonly RenderWorldResource[];
  readonly liveMapSuppressesGeneratedResource: (snapshot: OverworldView, id: bigint) => boolean;
  readonly windTrees: WindTreeSource[];
  readonly treeShakeRemaining: Map<bigint, number>;
  readonly boatShakeRemaining: Map<bigint, number>;
  /** Veins a swing glanced off, ticks remaining; drawn as sparks without a shake. */
  readonly resourceGlanceRemaining: ReadonlyMap<bigint, number>;
  /** Fruit on its way from a tree to whoever picked it. */
  readonly fruitPicks?: import('./fruit-picking.js').FruitPicks;
  readonly effectPhase: number;
  readonly miningClassFromWire: (value: string, spaceId: number) => MiningNodeClass;
  readonly cropDefinitionForSnapshot: (snapshot: Pick<OverworldView, "homesteadUpgrades" | "content">, cropKind: string) => import("@orchard/sim").CropDefinition | null;
  readonly renderAuthorityTick: bigint;
  readonly cropAutomaticallyWateredForSnapshot: (snapshot: Pick<OverworldView, "placeables" | "content">, spaceId: number, tileX: number, tileY: number) => boolean;
  readonly cropCalendarOffsetForSnapshot: (snapshot: Pick<OverworldView, "clock" | "environment">) => import("@orchard/sim/calendar-pace").CalendarLead;
  readonly cropGreenhouseProtectedForSnapshot: (snapshot: Pick<OverworldView, "homesteads" | "placeables" | "content">, spaceId: number) => boolean;
  readonly liveItemContentDefinition: (snapshot: OverworldView, itemKind: string) => import("@orchard/sim").ItemContentDefinition | null;
  readonly darts?: Iterable<NearDart>;
  readonly projectileDisplay: Map<bigint, SampledProjectile>;
  readonly projectileFlightTicks: Map<bigint, number>;
  readonly projectileHitProgress: Map<bigint, number>;
  readonly renderTickClock: RenderTickClock;
  readonly localProjectiles: LocalProjectileTracker;
  readonly localProjectileNowMs?: number;
  readonly onLocalProjectileHit?: (event: LocalProjectileHitEvent) => void;
  readonly projectileCollision: CollisionMap;
  readonly animatedOpenChestId: bigint | null;
  readonly closingChestId: bigint | null;
  readonly chestAnimationStartedAtMs: number;
  readonly projectionAt: (worldX: number, worldFootY: number) => number;
  /** The tools for whatever is on a deck; undefined on a map without one. */
  readonly upper?: import('./painter-level.js').PainterLevel | undefined;
  readonly decks?: import('@orchard/engine/deck-view').DeckView | undefined;
  /** Whether the player of this screen stands on one. */
  readonly localOnDeck?: boolean;
  /** Whether somebody or something stands on a deck there. */
  readonly standsHigh?: import('./painter-level.js').StandsHigh | undefined;
  readonly targetableEntities: TargetableWorldEntity[];
  /** Where the feet of every person and animal in sight are drawn. Whoever is under the floor one stands on is not in it. */
  readonly shownFeet: Map<bigint, import('./health-bars.js').Feet>;
  /** The other players whose names may be seen. */
  readonly shownPlayers: Map<string, import('./health-bars.js').ShownPlayer>;
  readonly clientProcessorRuntime: (
    snapshot: OverworldView,
    placeable: WorldPlaceable,
  ) => RuntimeObjectProcessor | null;
  readonly npcDisplay: Map<bigint, SampledRemote>;
  readonly previousNpcDisplay: Map<bigint, SampledRemote>;
  readonly renderStarted: number;
  readonly npcHitFeedback: Map<bigint, number>;
  readonly NPC_HIT_HOP_MS: number;
  readonly reducedMotionPreference: MediaQueryList;
  readonly questMarkerForNpc: (snapshot: OverworldView, npcId: bigint) => "offer" | "complete" | null;
  readonly questMarkerAnchors: { x: number; y: number; kind: "offer" | "complete"; }[];
  readonly projectedWorldY: (worldX: number, worldFootY: number) => number;
  readonly projectTargetable: (entity: TargetableWorldEntity, worldX: number, worldFootY: number) => TargetableWorldEntity;
  readonly horseAnimationFrame: number;
  readonly targetableFromVisualBounds: (target: SelectedEntityTarget, bounds: WorldVisualBounds | null, fallbackX: number, fallbackY: number, fallback: { readonly halfWidth: number; readonly height: number; }) => TargetableWorldEntity;
  readonly wildlifeProfile: (snapshot: OverworldView, npcId: bigint) => { readonly species: string; readonly variant: number; readonly family?: string } | null;
  /** The eggs in each nest of this farm. */
  readonly eggsInNests: ReadonlyMap<bigint, number>;
  /** The hired hands of the farm one stands on. */
  readonly farmhands: readonly import('./farmhands.js').Farmhand[];
  readonly NPC_HIT_FLASH_MS: number;
  readonly remoteDisplay: Map<string, SampledRemote>;
  readonly previousRemoteDisplay: Map<string, SampledRemote>;
  readonly renderedLocal: { readonly x: number; readonly y: number; } | null;
  readonly renderedPlayerAnchors: Map<string, import('./gameplay-residents.js').PlayerAnchor>;
  readonly equippedLightRow: (snapshot: OverworldView) => PlayerCellRow | null;
  readonly selectedItem: (snapshot: OverworldView) => string;
  readonly lightPreviewKind: "lantern" | "torch" | null;
  readonly predicted: PlayerState | null;
  readonly liveEquippedItemFacing: (snapshot: OverworldView, itemKind: string, characterFacing: Direction, aimedFacing: Direction | null) => Direction;
  readonly cursorFacing: () => Direction | null;
  readonly previousPredicted: PlayerState | null;
  readonly profileName: (profiles: OverworldView["profiles"], identity: string) => string;
  readonly avatarAnimations: Map<string, AvatarAnimationController>;
  readonly bowChargeStartedAtMs: number | null;
  readonly localActionPresentation: LocalActionPresentation;
  readonly authoredActionArt: AuthoredActionArt;
  readonly unknownActionKinds: Set<string>;
  readonly currentBowChargeMs: (nowMs?: number) => number;
}
