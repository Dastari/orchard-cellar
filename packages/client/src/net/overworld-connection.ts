import type { CalendarPace } from '@orchard/sim/calendar-pace';
import { shownFarmhands } from '../farmhands.js';
import { EDITOR_CAMP } from '../../../sim/src/developer-mode.js';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { atlasPackDeliveryEnabled, loadAtlasPacks } from '@orchard/ui';
import { parseChunkRuntimeMode } from '@orchard/sim/chunk-runtime';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import { FARM_SPACE_SIZE_TILES } from '@orchard/sim/spaces';
import { ChunkRuntimeController, type ChunkAuthorityGate, type ChunkRuntimeSource, type ChunkView } from '../chunk-runtime-controller.js';
import { spaceAdminFlagChunkAuthority } from '../chunk-authority-seam.js';
import { browserChunkBlobCache, type ChunkBlobCache } from '../chunk-shadow-cache.js';
import { fetchChunkBlob } from '../chunk-shadow-loader.js';
import { ensureHomesteadIslandPatch, loadedHomesteadIslandPatch, type HomesteadIslandPatch } from '../homestead-terrain-source.js';
import type { BoundedChunkTerrainStore } from '@orchard/engine/bounded-chunk-terrain-store';
import { chunkWindowForView, chunkWindowPinBounds } from '@orchard/engine/chunk-terrain-window';
import {
  CAMP_NOTICE, INPUT_REFRESH_STEPS, REMOTE_SNAPSHOT_CAPACITY, CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  SURVIVAL_CHUNK_TILES, SURVIVAL_WORLD_SIZE, TILE_SIZE_FIXED, TILE_SIZE_PIXELS, hasPublishedGround, TOPSIDE_SPACE_ID,
  collisionCellIndex, instanceSpaceRowFor,
  runtimeResourcePerception,
  runtimeChestObjectDefinition,
  type ContentRegistry,
  type CollisionMap, type ItemStack, type MerchantCartLine, type MoveItemRequest, type PlayerState,
  contentsOf,
} from '@orchard/sim';
import { clientSpaceDefinition, spaceStreamingKey } from '../content/space-authority.js';
import type { Identity } from 'spacetimedb';
import { roomRows } from './room-rows.js';
import { DbConnection, tables, type EventContext, type SubscriptionHandle } from '@orchard/world-bindings';
import type { HorseCart as HorseCartTableRow, HorseTeam as HorseTeamTableRow, ShipHelm as ShipHelmTableRow } from '@orchard/world-bindings/types';
import type { HelmOrder } from '@orchard/sim/sailing';
import type { WorkshopRows } from '../workshop-source.js';
import { ensureOidcSession, localProfilesEnabled, oidcConfigured, readOidcSession } from '@orchard/auth';
import type {
  FishRecord, FishBestCatch, PlayerRest, TreasureSpot, DelveRecord, FarmPlot, FarmStair, ShipHold, VillageOrderQuote, OutdoorEnemyProfile, OutdoorRewardClaim, PlayerCombatState, EnemyAttack, EnemyFight, EnemyPatch, CellarExcavation, CharacterProfile, ChatChannel, ChatMessage, ConnectionNotice, RuntimeContentDefinition, ContentHead, FishingCast, Homestead, HomesteadGuest, HomesteadLayout, HomesteadUpgrade, Membership, PlayerAppearance, PlayerCookingJob, PlayerEffect, PlayerJumpState, PlayerKnownRecipe, PlayerPosition, PlayerPredictionState, PlayerPublic, PlayerQuest, PlayerQuestBaseline as StoredPlayerQuestBaseline, PlayerQuestRun, PlayerSkillNode, PlayerSkillTrack, PlayerStatistic, PlayerStats, PlayerSurvival, PlayerThought, OwnGuildRecord, OwnForestRecord, OwnRoomsSeenRecord, OwnSceneRecord, QuestOwnShown, QuestTalkShown, QuestWorldItem, RogueEnemyProfile, RogueRewardOffer, RogueRoomExit, RogueRun, RogueRunUpgrade, SessionChatNotice, ShopHunger, ShopSpared, OwnBoardOrder, OwnFriend, OwnPartyInvite, OwnPartyMember, VillageGift, VillageThanksRow, VillageWork, OwnLetter, ShutOutRow, OwnParcel, MailChoice, PassageRider, SeaDrift, SeaHunt, ShipOutfit, OwnSeaKnownRecord, PlayerStatisticMilestone, DelveStateRecord,
  SpacePortal, WorldCampfireState, WorldChest, WorldClock, WorldCombatTarget, WorldCrop, WorldEnvironment, WorldHive, WorldItem, WorldMerchant, WorldNpc, PlaceableContainerCell, WorldPlaceable, StationFire, WorldProjectile, WorldResource, WorldSeed, WorldSoil, WorldSpeech, WorldWildlifeProfile, WorldWind,
  WorldSurface, BenchWork, HotWork,
} from '@orchard/world-bindings/types';
import type { WeatherMode, WindDirectionMode } from '@orchard/sim';
import { ActivePlaceableSession } from './active-placeable-session.js';
import { FilledContainerCells } from './filled-container-cells.js';
import { PlayerContainerCells, type PlayerCellRow, type ReadonlyPlayerContainerCells } from './player-container-cells.js';
import { BoundedKeyedQueue, KeyedStore, StoreWithout, type ReadonlyKeyedStore } from './keyed-store.js';
import { SpyglassWindow, spyglassViewTile } from './spyglass-window.js';
import {
  LatencyInjector, LocalPredictionBuffer, latencyFromSearch,
  inputRefreshDue,
  type InputDirection, type MovementReplay, type ReconciliationResult,
} from './netcode.js';
import {
  LiveContentRegistry,
  type ContentDraftOverlay,
  type LiveContentState,
} from '../content/live-content.js';
import { FoundRecipes } from '../content/found-recipes.js';
import { clientErrorReporter } from '../client-error-reporter.js';
import { isOwnConnection, rememberOwnConnection } from '../camp-session.js';
import { WORLD_DATABASE, WORLD_HOST, worldTokenKey } from './world-address.js';
import { PassedCasts } from './passed-casts.js';
import { resourceDiscoveryQueries, resourceDiscoveryRadii } from './resource-discovery-queries.js';
import { ConnectionRecovery, recoveryTerminalFor, sdkConnectionFailureTerminal, type ConnectionRecoveryState, type RecoveryWait } from './connection-recovery.js';
import {
  TOPSIDE_DYNAMIC_DEADBAND_TILES,
  TOPSIDE_DYNAMIC_HANDOFF_MARGIN_TILES,
  TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  TOPSIDE_SIGHT_RADIUS_TILES,
  TOPSIDE_STATIC_DEADBAND_TILES,
  TOPSIDE_STATIC_HANDOFF_MARGIN_TILES,
  TOPSIDE_STATIC_RETENTION_MAX_MS,
  TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_STATIC_TOTAL_QUERIES,
  TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES,
  TopsideStaticRetentionTracker,
  buildTopsideDynamicQueries,
  buildTopsideStaticQueries,
  isTopsideTeleport,
  outsideCenterDeadband,
  topsideDynamicQueryCount,
  topsideDynamicWindowBounds,
  topsideStaticWindowBounds,
  type TileBounds,
  type TopsideStaticRetentionSnapshot,
  type TopsideWindowBounds,
} from './topside-fog-subscriptions.js';

export {
  TOPSIDE_DYNAMIC_DEADBAND_TILES,
  TOPSIDE_DYNAMIC_HANDOFF_MARGIN_TILES,
  TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  TOPSIDE_SIGHT_RADIUS_TILES,
  TOPSIDE_STATIC_DEADBAND_TILES,
  TOPSIDE_STATIC_HANDOFF_MARGIN_TILES,
  TOPSIDE_STATIC_RETENTION_MAX_MS,
  TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES,
  TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES,
};

type PlayerQuestBaseline=StoredPlayerQuestBaseline & {readonly currentValue?:bigint};

const SURVIVAL_CHUNK_COUNT = Math.ceil(SURVIVAL_WORLD_SIZE / SURVIVAL_CHUNK_TILES);
const SURVIVAL_CHUNK_PIXELS = SURVIVAL_CHUNK_TILES * TILE_SIZE_PIXELS;
const RADIUS_SETTLE_MS = 180;
const NOTHING_MADE: readonly string[] = [];
/** Presence heartbeat cadence; the server's lease is 30 s (PRESENCE_LEASE_MICROS). */
export const HEARTBEAT_INTERVAL_MS = 10_000;
/**
 * A hidden tab keeps its presence this long, then lets the lease lapse once (#250 review). Below
 * Chrome's 5-minute intensive throttling, which fires timers about once a minute: heartbeats every
 * ~60 s against a 30 s lease would flap the player offline and online (a chat notice a minute).
 */
export const HIDDEN_HEARTBEAT_LIMIT_MS = 4 * 60_000;
const RTT_SAMPLE_CAPACITY = 256;
const WORLD_REGION_RANGE_QUERIES = 22;
const ROGUE_REGION_RANGE_QUERIES = 11;
export const MAX_VIEW_RADIUS = 9;
export const REGION_CENTER_DEADBAND_TILES = 8;

export interface ViewRadius {
  readonly x: number;
  readonly y: number;
}

function clampViewRadius(radius: number): number {
  return Math.max(1, Math.min(MAX_VIEW_RADIUS, SURVIVAL_CHUNK_COUNT, Math.ceil(radius)));
}

export function viewRadiusForViewport(canvasWidth: number, canvasHeight: number, zoom: number): ViewRadius {
  const chunkDiameter = Math.max(0.01, zoom) * SURVIVAL_CHUNK_PIXELS * 2;
  return {
    x: clampViewRadius(Math.ceil(canvasWidth / chunkDiameter) + 1),
    y: clampViewRadius(Math.ceil(canvasHeight / chunkDiameter) + 1),
  };
}

export function subscriptionChunkBounds(
  chunkX: number,
  chunkY: number,
  radius: ViewRadius,
  sizeTiles = SURVIVAL_WORLD_SIZE,
): {
  readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number;
} {
  const chunkCount = Math.max(1, Math.ceil(sizeTiles / SURVIVAL_CHUNK_TILES));
  return { minX: Math.max(0, chunkX - radius.x), minY: Math.max(0, chunkY - radius.y),
    maxX: Math.min(chunkCount - 1, chunkX + radius.x),
    maxY: Math.min(chunkCount - 1, chunkY + radius.y) };
}

export function outsideRegionCenterDeadband(
  subscribedCenter: readonly [number, number] | null,
  tileX: number,
  tileY: number,
): boolean {
  return subscribedCenter === null
    || Math.abs(tileX - subscribedCenter[0]) > REGION_CENTER_DEADBAND_TILES
    || Math.abs(tileY - subscribedCenter[1]) > REGION_CENTER_DEADBAND_TILES;
}

/** The middle of a farm this many island tiles away can still lie on what one sees from a farm. */
const FARM_NEXT_TILES = 15;
/** The farms round a farm, and what stands on them. */
function farmsNextDoorQueries({ worldTileX, worldTileY }: { readonly worldTileX: number; readonly worldTileY: number }) {
  const minX = Math.max(0, worldTileX - FARM_NEXT_TILES), minY = Math.max(0, worldTileY - FARM_NEXT_TILES), maxX = worldTileX + FARM_NEXT_TILES, maxY = worldTileY + FARM_NEXT_TILES;
  return [
    tables.homestead.where((row) => row.overworldTileX.gte(minX)).where((row) => row.overworldTileX.lte(maxX)).where((row) => row.overworldTileY.gte(minY)).where((row) => row.overworldTileY.lte(maxY)),
    tables.homesteadLayout.where((row) => row.overworldTileX.gte(minX)).where((row) => row.overworldTileX.lte(maxX)).where((row) => row.overworldTileY.gte(minY)).where((row) => row.overworldTileY.lte(maxY)),
  ];
}

export function regionSubscriptionQueryCount(
  bounds: ReturnType<typeof subscriptionChunkBounds>,
  spaceId = TOPSIDE_SPACE_ID,
  generator?: string,
): number {
  if (generator === 'roguelike') return ROGUE_REGION_RANGE_QUERIES;
  if (spaceId === TOPSIDE_SPACE_ID) {
    const tileBounds: TileBounds = {
      minX: bounds.minX * SURVIVAL_CHUNK_TILES,
      minY: bounds.minY * SURVIVAL_CHUNK_TILES,
      maxX: (bounds.maxX + 1) * SURVIVAL_CHUNK_TILES - 1,
      maxY: (bounds.maxY + 1) * SURVIVAL_CHUNK_TILES - 1,
    };
    return topsideDynamicQueryCount(tileBounds) + TOPSIDE_STATIC_TOTAL_QUERIES;
  }
  return WORLD_REGION_RANGE_QUERIES
    + (generator === 'cellar' ? 1 : generator === 'homestead' ? 2 : 0);
}

export type DelveRun = RogueRun & { readonly marks?: string };

export function rogueRunRequiresRegionRefresh(
  previous: Pick<RogueRun, 'spaceId'> | null,
  next: Pick<RogueRun, 'spaceId'> | null,
  currentSpaceId: number,
): boolean {
  return next !== null
    && next.spaceId === currentSpaceId
    && previous?.spaceId !== next.spaceId;
}

export interface ActiveDialogue {
  readonly socialGreeting?: string;
  readonly identity: Identity;
  readonly npcId: bigint;
  readonly dialogueId: string;
  readonly nodeId: string;
}

export interface PlayerWallet {
  readonly identity: Identity;
  readonly balanceBronze: bigint;
}

export interface PlayerTradeSession {
  readonly id: string;
  readonly requester: Identity;
  readonly recipient: Identity;
  readonly state: string;
  readonly requesterAccepted: boolean;
  readonly recipientAccepted: boolean;
  readonly requesterBronze: bigint;
  readonly recipientBronze: bigint;
  readonly revision: bigint;
  readonly createdTick: bigint;
}

export interface PlayerTradeOffer {
  readonly id: string;
  readonly tradeId: string;
  readonly owner: Identity;
  readonly slot: number;
  readonly itemKind: string;
  readonly quantity: number;
  readonly durability: number;
  readonly lit: boolean;
  readonly contents: bigint | undefined;
}

export interface OperationalChatNotice {
  readonly id: bigint;
  readonly kind: 'last' | 'baltop';
  readonly body: string;
  readonly issuedAtMicros: bigint;
}

/** The rows of `calendar_pace` go with it, once the day has had another length. */
export type PacedEnvironment = WorldEnvironment & { readonly paces?: readonly CalendarPace[] };
export interface OverworldView {
  readonly connected: boolean; readonly error: string | null; readonly identityHex: string | null;
  readonly content: LiveContentState;
  readonly region: readonly [number, number];
  readonly profiles: ReadonlyKeyedStore<string, PlayerPublic>;
  readonly appearances: ReadonlyKeyedStore<string, PlayerAppearance>;
  readonly players: ReadonlyKeyedStore<string, PlayerPosition>;
  readonly playerJumps: ReadonlyKeyedStore<string, PlayerJumpState>;
  readonly fishingCasts: ReadonlyKeyedStore<string, FishingCast>;
  readonly resources: ReadonlyKeyedStore<bigint, WorldResource>;
  readonly soil: ReadonlyKeyedStore<string, WorldSoil>;
  readonly crops: ReadonlyKeyedStore<string, WorldCrop>;
  readonly worldItems: ReadonlyKeyedStore<bigint, WorldItem>;
  readonly projectiles: ReadonlyKeyedStore<bigint, WorldProjectile>;
  readonly combatTargets: ReadonlyKeyedStore<bigint, WorldCombatTarget>;
  readonly chests: ReadonlyKeyedStore<bigint, WorldChest>;
  readonly placeables: ReadonlyKeyedStore<bigint, WorldPlaceable>;
  readonly campfires?: ReadonlyKeyedStore<bigint, WorldCampfireState>;
  readonly npcs: ReadonlyKeyedStore<bigint, WorldNpc>;
  readonly merchants: ReadonlyKeyedStore<bigint, WorldMerchant>;
  readonly wildlifeProfiles: ReadonlyKeyedStore<bigint, WorldWildlifeProfile>;
  readonly outdoorEnemyProfiles?: ReadonlyKeyedStore<bigint, OutdoorEnemyProfile>;
  readonly outdoorRewardsRevision?: number;
  readonly outdoorRewards?: ReadonlyKeyedStore<string, OutdoorRewardClaim>;
  readonly rogueEnemyProfiles: ReadonlyKeyedStore<bigint, RogueEnemyProfile>;
  readonly enemyAttacks?: ReadonlyKeyedStore<bigint, EnemyAttack>;
  readonly enemyFights?: ReadonlyKeyedStore<bigint, EnemyFight>;
  readonly enemyPatches?: ReadonlyKeyedStore<string, EnemyPatch>;
  readonly hives: ReadonlyKeyedStore<bigint, WorldHive>;
  readonly portals: ReadonlyKeyedStore<number, SpacePortal>;
  readonly homesteads: ReadonlyKeyedStore<number, Homestead>;
  /** What stands on the farms near by, for their small pictures. */
  readonly homesteadLayouts: ReadonlyKeyedStore<number, HomesteadLayout>;
  readonly homesteadUpgrades: ReadonlyKeyedStore<string, HomesteadUpgrade>;
  readonly activeFarmUpgrades?: ReadonlyKeyedStore<string, HomesteadUpgrade>;
  readonly homesteadMembers: ReadonlyKeyedStore<string, HomesteadGuest>;
  readonly cellarExcavations: ReadonlyKeyedStore<string, CellarExcavation>;
  readonly surfaces: ReadonlyKeyedStore<bigint, WorldSurface>;
  /** The player's items by container and cell, the stash included (`own_player_container_cells`). */
  readonly playerCells: ReadonlyPlayerContainerCells;
  readonly knownRecipes: ReadonlyKeyedStore<string, PlayerKnownRecipe>;
  readonly inventoryCursor: ItemStack | null;
  readonly effects: ReadonlyKeyedStore<bigint, PlayerEffect>;
  /** How full the shops are for this account, by group of goods, and what it still sells from before shops got full. */
  readonly shopHunger: ReadonlyKeyedStore<string, ShopHunger>;
  readonly shopSpared: ReadonlyKeyedStore<string, ShopSpared>;
  /** The open chest's cells by index: the open placeable's own cells when it is a chest. */
  readonly openChestSlots: ReadonlyKeyedStore<number, PlaceableContainerCell>;
  readonly shipHolds?: ReadonlyKeyedStore<bigint, ShipHold>;
  /** What lies in the filled containers the player may look into, by the number on the stack. */
  readonly filledCells?: FilledContainerCells;
  readonly villageOrders?:ReadonlyKeyedStore<string,VillageOrderQuote>;
  /** What hangs on the notice boards now, and what this account has brought of it. */
  readonly boardOrders: ReadonlyKeyedStore<string, OwnBoardOrder>;
  /** What the village wishes for and has been given, who has a title for it, and what this account gave. */
  readonly villageWorks: ReadonlyKeyedStore<string, VillageWork>;
  readonly villageThanks: ReadonlyKeyedStore<string, VillageThanksRow>;
  readonly villageGift: ReadonlyKeyedStore<string, VillageGift>;
  /** Parcels in the post, to this account and from it. */
  readonly parcels: ReadonlyKeyedStore<bigint, OwnParcel>;
  readonly letters: ReadonlyKeyedStore<bigint, OwnLetter>;
  readonly mailChoice: ReadonlyKeyedStore<string, MailChoice>;
  /** Whose letters this account takes no more. */
  readonly shutOut: ReadonlyKeyedStore<bigint, ShutOutRow>;
  /** What this character has caught of each fish with a weight. */
  readonly fishRecords: ReadonlyKeyedStore<string, FishRecord>;
  /** Where the cross on the treasure map of this character is; at most one row. */
  readonly treasure: ReadonlyKeyedStore<string, TreasureSpot>;
  /** One row while extra experience waits for this character. */
  readonly rest: ReadonlyKeyedStore<string, PlayerRest>;
  /** The heaviest of each kind anybody has caught. */
  readonly fishBest: ReadonlyKeyedStore<string, FishBestCatch>;
  /** Friends and questions, the party this character is in, and who asks it to join theirs. */
  readonly friends: ReadonlyKeyedStore<bigint, OwnFriend>;
  readonly party: ReadonlyKeyedStore<string, OwnPartyMember>;
  readonly partyInvites: ReadonlyKeyedStore<bigint, OwnPartyInvite>;
  readonly hearthStashOpen?:boolean;
  /** The open placeable's cells by index (`own_open_placeable_container_cells`). */
  readonly openPlaceableSlots: ReadonlyKeyedStore<number, PlaceableContainerCell>;
  /** The fire of the open furnace or campfire (`own_open_station_fire`). */
  readonly openStationFire?: StationFire | null;
  readonly chatChannels: ReadonlyKeyedStore<bigint, ChatChannel>;
  readonly chatMessages: ReadonlyKeyedStore<bigint, ChatMessage>;
  readonly sessionChatNotices: ReadonlyKeyedStore<bigint, SessionChatNotice>;
  readonly operationalChatNotices: ReadonlyKeyedStore<bigint, OperationalChatNotice>;
  readonly worldSpeech: ReadonlyKeyedStore<bigint, WorldSpeech>;
  readonly motd: string | null;
  readonly characterProfile: CharacterProfile | null; readonly membership: Membership | null; readonly survival: PlayerSurvival | null;
  readonly stats: PlayerStats | null;
  readonly activeChest: WorldChest | null;
  readonly activePlaceable: WorldPlaceable | null;
  readonly cookingJob: PlayerCookingJob | null;
  readonly fishingCast: FishingCast | null;
  readonly activeDialogue: ActiveDialogue | null; readonly questTalk: QuestTalkShown | null; readonly ownShown: readonly QuestOwnShown[]; readonly ownScene: OwnSceneRecord | null; readonly forest?: OwnForestRecord | undefined; readonly ownRoomsSeen: readonly OwnRoomsSeenRecord[]; readonly ownSeaKnown: readonly OwnSeaKnownRecord[]; readonly ownGuilds: readonly OwnGuildRecord[]; readonly wallet: PlayerWallet | null;
  readonly tradeSession: PlayerTradeSession | null;
  readonly tradeOffers: ReadonlyKeyedStore<string, PlayerTradeOffer>;
  readonly quests: ReadonlyKeyedStore<string, PlayerQuest>;
  readonly questBaselines: ReadonlyKeyedStore<string, PlayerQuestBaseline>;
  /** In which stage each quest is. A quest taken before there were stages has none until something happens in it. */
  readonly questRuns: ReadonlyKeyedStore<string, PlayerQuestRun>;
  readonly playerStatistics: ReadonlyKeyedStore<string, PlayerStatistic>;
  readonly statisticMilestones: ReadonlyKeyedStore<string, PlayerStatisticMilestone>;
  readonly skillTracks: ReadonlyKeyedStore<string, PlayerSkillTrack>;
  readonly combatState?: PlayerCombatState | null;
  readonly equipmentSkillPriority?: readonly string[];
  readonly skillNodes: ReadonlyKeyedStore<string, PlayerSkillNode>;
  readonly activeFarmSkillNodes?: ReadonlyKeyedStore<string, PlayerSkillNode>;
  readonly questWorldItems: ReadonlyKeyedStore<string, QuestWorldItem>;
  readonly thought: PlayerThought | null;
  /** With the marks of its room (sim: delve-marks.ts) when it is a run of the newer kind. */
  readonly rogueRun: DelveRun | null;
  /** What the run through the newer Delve knows besides: keys, finds, who is with us. */
  readonly delveState?: DelveStateRecord | null;
  readonly rogueRoomExits: ReadonlyKeyedStore<string, RogueRoomExit>;
  readonly rogueRewardOffers: ReadonlyKeyedStore<string, RogueRewardOffer>;
  readonly rogueRunUpgrades: ReadonlyKeyedStore<string, RogueRunUpgrade>;
  /** The player's last run and the best so far. */
  readonly delveRecord: DelveRecord | null;
  /** Won Delves of everybody who won one, by identity. */
  readonly delveWins: ReadonlyMap<string, number>;
  readonly worldSeed: WorldSeed | null; readonly clock: WorldClock | null; readonly environment: PacedEnvironment | null; readonly wind: WorldWind | null;
}

export interface OverworldSnapshot {
  readonly connected: boolean; readonly error: string | null; readonly identityHex: string | null;
  readonly content: LiveContentState;
  readonly region: readonly [number, number]; readonly profiles: readonly PlayerPublic[];
  readonly appearances: readonly PlayerAppearance[];
  readonly players: readonly PlayerPosition[];
  readonly playerJumps: readonly PlayerJumpState[];
  readonly fishingCasts: readonly FishingCast[];
  readonly resources: readonly WorldResource[]; readonly soil: readonly WorldSoil[]; readonly crops: readonly WorldCrop[];
  readonly worldItems: readonly WorldItem[]; readonly projectiles: readonly WorldProjectile[]; readonly combatTargets: readonly WorldCombatTarget[]; readonly chests: readonly WorldChest[]; readonly placeables: readonly WorldPlaceable[]; readonly campfires?: readonly WorldCampfireState[]; readonly npcs: readonly WorldNpc[]; readonly merchants: readonly WorldMerchant[];
  readonly wildlifeProfiles: readonly WorldWildlifeProfile[]; readonly hives: readonly WorldHive[];
  readonly outdoorEnemyProfiles?: readonly OutdoorEnemyProfile[];
  readonly outdoorRewardsRevision?: number;
  readonly outdoorRewards?: readonly OutdoorRewardClaim[];
  readonly rogueEnemyProfiles: readonly RogueEnemyProfile[];
  readonly enemyAttacks?: readonly EnemyAttack[];
  readonly enemyFights?: readonly EnemyFight[];
  readonly enemyPatches?: readonly EnemyPatch[];
  readonly portals: readonly SpacePortal[];
  readonly homesteads: readonly Homestead[];
  readonly homesteadLayouts: readonly HomesteadLayout[];
  readonly homesteadUpgrades: readonly HomesteadUpgrade[];
  readonly activeFarmUpgrades?: readonly HomesteadUpgrade[];
  readonly homesteadMembers: readonly HomesteadGuest[];
  readonly cellarExcavations: readonly CellarExcavation[];
  readonly surfaces: readonly WorldSurface[];
  readonly villageOrders?:readonly VillageOrderQuote[];
  readonly hearthStashOpen?:boolean;
  readonly playerCells: readonly PlayerCellRow[]; readonly knownRecipes: readonly PlayerKnownRecipe[]; readonly openChestSlots: readonly PlaceableContainerCell[]; readonly openPlaceableSlots: readonly PlaceableContainerCell[]; readonly chatChannels: readonly ChatChannel[];
  readonly inventoryCursor: ItemStack | null;
  readonly effects: readonly PlayerEffect[];
  readonly shopHunger: readonly ShopHunger[];
  readonly shopSpared: readonly ShopSpared[];
  readonly chatMessages: readonly ChatMessage[]; readonly sessionChatNotices: readonly SessionChatNotice[]; readonly operationalChatNotices: readonly OperationalChatNotice[]; readonly worldSpeech: readonly WorldSpeech[];
  readonly motd: string | null; readonly characterProfile: CharacterProfile | null;
  readonly membership: Membership | null; readonly survival: PlayerSurvival | null; readonly stats: PlayerStats | null; readonly activeChest: WorldChest | null; readonly activePlaceable: WorldPlaceable | null; readonly cookingJob: PlayerCookingJob | null; readonly fishingCast: FishingCast | null;
  readonly activeDialogue: ActiveDialogue | null; readonly questTalk: QuestTalkShown | null; readonly ownShown: readonly QuestOwnShown[]; readonly ownScene: OwnSceneRecord | null; readonly forest?: OwnForestRecord | undefined; readonly ownRoomsSeen: readonly OwnRoomsSeenRecord[]; readonly ownSeaKnown: readonly OwnSeaKnownRecord[]; readonly ownGuilds: readonly OwnGuildRecord[]; readonly wallet: PlayerWallet | null;
  readonly tradeSession: PlayerTradeSession | null; readonly tradeOffers: readonly PlayerTradeOffer[];
  readonly quests: readonly PlayerQuest[]; readonly questBaselines: readonly PlayerQuestBaseline[]; readonly questRuns: readonly PlayerQuestRun[];
  readonly playerStatistics: readonly PlayerStatistic[]; readonly statisticMilestones: readonly PlayerStatisticMilestone[]; readonly skillTracks: readonly PlayerSkillTrack[];
  readonly combatState?: PlayerCombatState | null;
  readonly equipmentSkillPriority?: readonly string[];
  readonly skillNodes: readonly PlayerSkillNode[];
  readonly activeFarmSkillNodes?: readonly PlayerSkillNode[];
  readonly questWorldItems: readonly QuestWorldItem[]; readonly thought: PlayerThought | null;
  readonly rogueRun: DelveRun | null; readonly rogueRoomExits: readonly RogueRoomExit[];
  readonly rogueRewardOffers: readonly RogueRewardOffer[]; readonly rogueRunUpgrades: readonly RogueRunUpgrade[];
  readonly delveRecord: DelveRecord | null; readonly delveWins: ReadonlyMap<string, number>;
  readonly worldSeed: WorldSeed | null; readonly clock: WorldClock | null; readonly environment: PacedEnvironment | null; readonly wind: WorldWind | null;
}

export interface NetcodeMetrics {
  readonly rttMs: number; readonly replayDepth: number; readonly reconciliationErrorFixed: number;
  readonly inputRefreshAgeSteps: number; readonly handoverCount: number;
  readonly persistentInputError: string | null; readonly lagMs: number; readonly jitterMs: number;
  readonly subscriptionQueryCount: number;
  readonly spaceId: number;
  readonly perSpaceSubscriptionCounts: Readonly<Record<string, number>>;
  readonly cacheSizes: Readonly<Record<string, number>>;
}

export interface TimedProjectileCommit {
  readonly row: WorldProjectile;
  readonly authorityTick: bigint;
}

export interface CombatTextCommit {
  readonly targetKind: 'combat_target' | 'npc';
  readonly targetId: bigint;
  readonly amountCenti: number;
  readonly critical: boolean;
  readonly x: number;
  readonly y: number;
}

export type NetworkDirection = InputDirection;
interface HelmSubscription { readonly boatId: bigint; handle?: SubscriptionHandle; retryAt?: number }
function identityHex(identity: Identity): string { return identity.toHexString(); }

function isUnifiedChest(
  registry: Pick<ContentRegistry, 'objects' | 'items'>,
  row: Pick<WorldPlaceable, 'kind' | 'definitionId'>,
): boolean {
  return runtimeChestObjectDefinition(registry, row) !== null;
}

export function chestLifecycleTargetKind(
  chestId: bigint,
  placeable: Pick<WorldPlaceable, 'id' | 'kind' | 'definitionId'> | null | undefined,
  registry: Pick<ContentRegistry, 'objects' | 'items'>,
): 'placeable' | 'chest' {
  return placeable?.id === chestId && isUnifiedChest(registry, placeable)
    ? 'placeable'
    : 'chest';
}

function compatibilityChest(row: WorldPlaceable): WorldChest {
  return {
    id: row.id,
    owner: row.placedBy,
    tileX: row.tileX,
    tileY: row.tileY,
    chunkX: row.chunkX,
    chunkY: row.chunkY,
    carriedBy: row.carriedBy,
    spaceId: row.spaceId,
  };
}


interface TopsideSubscriptionPair {
  readonly core: SubscriptionHandle;
  readonly auxiliary: SubscriptionHandle | null;
}

export interface TopsideFogNetworkState {
  readonly active: boolean;
  readonly sightRadiusTiles: number;
  readonly dynamicCenter: readonly [number, number] | null;
  readonly dynamicTileBounds: TileBounds | null;
  readonly dynamicQueryCount: number;
  readonly includesWillowCart: boolean;
  readonly staticRetention: TopsideStaticRetentionSnapshot;
}

export class OverworldConnection {
  private connection: DbConnection | null = null;
  private chunkRuntime: ChunkRuntimeController | undefined;
  // Validated by the build gate; `shadow` and `on` follow the server's chunkAuthority (space_admin_flag, BUG-053).
  private readonly chunkRuntimeMode = parseChunkRuntimeMode(import.meta.env.VITE_CHUNK_RUNTIME_MODE);
  get chunkRuntimeStatus() { return this.chunkRuntime?.status; }
  /** The serving chunk store (effective mode `on` only), read by the render window. */
  get chunkTerrainStore(): BoundedChunkTerrainStore | undefined { return this.chunkRuntime?.store; }
  /** Chunks of the serving store whose load failed (static world S4f spawn readiness). */
  get chunkFailedKeys(): ReadonlySet<string> | undefined { return this.chunkRuntime?.failedChunks; }
  #lastChunkRetryAt = -Infinity;
  /** Static world S6 "world updating": re-apply the chunk runtime (re-reads the server switch and
   * the publication, re-subscribes after an error) at most every `intervalMs`. */
  retryChunkRuntimeEvery(now: number, intervalMs: number): void {
    if (now - this.#lastChunkRetryAt < intervalMs) return;
    this.#lastChunkRetryAt = now;
    this.chunkRuntime?.retry();
  }
  /** Whether the serving chunk revision may stand in for the server's authority now (S4d). */
  chunkAuthorityGate(): ChunkAuthorityGate | null {
    // BUG-055: `not_on` only without a controller. The controller's `null` (no gate: the serving
    // revision may stand in for the server) must pass through, or chunk collision never serves.
    return this.chunkRuntime === undefined ? 'not_on' : this.chunkRuntime.authorityGate();
  }
  /** A picture of painted ground from the world, while the origin does not have it yet. */
  readTerrainPicture(contentHash: string): Promise<Uint8Array> {
    const connection = this.connection;
    return connection === null ? Promise.reject(new Error('terrain_picture_connection_unavailable')) : connection.procedures.readTerrainPicture({ contentHash }).then(bytes => Uint8Array.from(bytes));
  }
  private chunkRuntimeSource(): ChunkRuntimeSource {
    // Static world S6: the client no longer receives the whole live map document, so only the
    // content can be compared with the publication (the server reports a map lag itself, SW-D2).
    return { contentHash: this.content.state.registry.contentHash };
  }
  /** Topside tile bounds to pin, derived from the camera's chunk window (static world S4c). */
  private chunkPin: ChunkView | null = null;
  /** The space the pin belongs to: the camera of one land says nothing about another. */
  private chunkPinSpace = TOPSIDE_SPACE_ID;
  private connected = false;
  private error: string | null = null;
  private identity: Identity | null = null;
  private region: readonly [number, number] = [0, 0];
  private viewRadius: ViewRadius = { x: 1, y: 1 };
  private requestedRadius: ViewRadius = { x: 1, y: 1 };
  private subscribedRadius: ViewRadius = { x: 0, y: 0 };
  private subscribedSpaceId = TOPSIDE_SPACE_ID;
  private ownSpaceId = TOPSIDE_SPACE_ID;
  private subscribedCenterTiles: readonly [number, number] | null = null;
  private subscribedSpaceDefinitionKey = '';
  private radiusTimer: number | null = null;
  private pendingRegion: string | null = null;
  private timeSubscription: SubscriptionHandle | null = null;
  private readonly timeRecoverySubscriptions: SubscriptionHandle[] = [];
  private globalSubscription: SubscriptionHandle | null = null;
  private selfSubscription: SubscriptionHandle | null = null;
  private helmSubscription: HelmSubscription | undefined;
  private helmRow: ShipHelmTableRow | null = null;
  private enterpriseSubscription?: { handle?: SubscriptionHandle; ready: boolean; retryAt?: number };
  private regionSubscription: SubscriptionHandle | null = null;
  private regionAuxiliarySubscription: SubscriptionHandle | null = null;
  private cellarExcavationSubscription: SubscriptionHandle | null = null;
  private subscribedCellarSpaceId: number | null = null;
  private pendingCellarSpaceId: number | null = null;
  private topsideDynamicSubscription: SubscriptionHandle | null = null;
  private readonly spyglassWindow = new SpyglassWindow((queries, applied, failed) => {
    const connection = this.connection!;
    return connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => { applied(); this.resourceRevisionValue += 1; this.onChanged(); })).onError((context) => {
      if (!this.currentConnection(connection)) return;
      console.warn('[orchard] The window of the spyglass failed; core world streaming remains active', context.event);
      failed();
    }).subscribe(queries);
  });
  private topsideDynamicAuxiliarySubscription: SubscriptionHandle | null = null;
  private topsideDynamicWindow: TopsideWindowBounds | null = null;
  private topsideDynamicDefinitionKey = '';
  private topsideDynamicIncludesWillowCart = false;
  private pendingTopsideDynamicKey: string | null = null;
  private pendingTopsideDynamicHandle: SubscriptionHandle | null = null;
  private pendingTopsideDynamicAuxiliaryHandle: SubscriptionHandle | null = null;
  private activeTopsideDynamicQueryCount = 0;
  private pendingTopsideDynamicQueryCount = 0;
  private topsideDynamicHydrated = false;
  private readonly topsideStaticRetention = new TopsideStaticRetentionTracker<TopsideSubscriptionPair>();
  private pendingTopsideStaticKey: string | null = null;
  private pendingTopsideStaticHandle: SubscriptionHandle | null = null;
  private pendingTopsideStaticAuxiliaryHandle: SubscriptionHandle | null = null;
  private pendingTopsideStaticQueryCount = 0;
  private topsideStaticHydrated = false;
  private topsideStaticExpiryTimer: number | null = null;
  private timeSubscriptionPending = false;
  private globalBootstrapComplete = false;
  private timeRecoveryTimer: number | null = null;
  private timeCacheWatchdogTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  /** Wall time the tab became hidden (null while visible): bounds hidden heartbeats. */
  private hiddenSince: number | null = null;
  private activitySinceHeartbeat = true;
  private sequence = 0n;
  private inputReady = false;
  private desiredDirection: NetworkDirection = 'idle';
  private desiredSprinting = false;
  private desiredLow = false;
  private idleRefreshPending = false;
  private lastIdleSequence = 0n;
  private inputRefreshAge = 0;
  private retryArmed = true;
  private persistentInputError: string | null = null;
  private resourceRevisionValue = 0;
  private presenceRevisionValue = 0;
  private handoverCount = 0;
  private contentRowSubscription: SubscriptionHandle | null = null;
  private contentRows: 'none' | 'asked' | 'here' = 'none';
  private readonly contentRowWaiters: (() => void)[] = [];
  private globalSubscriptionQueryCount = 0;
  private selfSubscriptionQueryCount = 0;
  private activeRegionQueryCount = 0;
  private pendingRegionQueryCount = 0;
  private rttEmaMs = 0;
  private readonly sentAt = new Map<bigint, number>();
  private replayDepth = 0;
  private reconciliationErrorFixed = 0;
  private lastReconciledRowKey = '';
  private readonly positionCommits = new BoundedKeyedQueue<string, PlayerPosition>(REMOTE_SNAPSHOT_CAPACITY);
  private readonly deletedPositionIds = new Set<string>();
  private readonly npcCommits = new BoundedKeyedQueue<bigint, WorldNpc>(REMOTE_SNAPSHOT_CAPACITY);
  private readonly deletedNpcIds = new Set<bigint>();
  private readonly projectileCommits = new BoundedKeyedQueue<bigint, TimedProjectileCommit>(REMOTE_SNAPSHOT_CAPACITY);
  private readonly deletedProjectileIds = new Set<bigint>();
  private readonly lastProjectileAuthorityTicks = new Map<bigint, bigint>();
  private readonly prediction = new LocalPredictionBuffer();
  private latency: LatencyInjector;
  private readonly profiles = new KeyedStore<string, PlayerPublic>();
  private readonly appearances = new KeyedStore<string, PlayerAppearance>();
  private readonly positions = new KeyedStore<string, PlayerPosition>();
  private readonly visiblePlayers = new KeyedStore<string, PlayerPosition>();
  private readonly playerJumps = new KeyedStore<string, PlayerJumpState>();
  private readonly fishingCasts = new KeyedStore<string, FishingCast>();
  private readonly passedMagicCasts = new PassedCasts();
  private predictionState: PlayerPredictionState | null = null;
  private readonly resources = new KeyedStore<bigint, WorldResource>();
  private readonly soil = new KeyedStore<string, WorldSoil>();
  private readonly crops = new KeyedStore<string, WorldCrop>();
  private readonly worldItems = new KeyedStore<bigint, WorldItem>();
  private readonly projectiles = new KeyedStore<bigint, WorldProjectile>();
  private readonly combatTargets = new KeyedStore<bigint, WorldCombatTarget>();
  private readonly combatTextCommits: CombatTextCommit[] = [];
  private readonly chests = new KeyedStore<bigint, WorldChest>();
  private readonly chestPlaceableSources = new KeyedStore<bigint, WorldPlaceable>();
  private readonly placeables = new KeyedStore<bigint, WorldPlaceable>();
  private readonly campfires = new KeyedStore<bigint, WorldCampfireState>();
  private readonly npcs = new KeyedStore<bigint, WorldNpc>();
  /** Without whoever is gone for this player. */
  private readonly npcsSeen = new StoreWithout(this.npcs);
  private readonly merchants = new KeyedStore<bigint, WorldMerchant>();
  private readonly wildlifeProfiles = new KeyedStore<bigint, WorldWildlifeProfile>();
  private readonly enemyAttacks = new KeyedStore<bigint, EnemyAttack>();
  private readonly enemyFights = new KeyedStore<bigint, EnemyFight>();
  private readonly enemyPatches = new KeyedStore<string, EnemyPatch>();
  private readonly outdoorEnemyProfiles = new KeyedStore<bigint, OutdoorEnemyProfile>();
  private outdoorRewardsRevision = 0;
  private readonly outdoorRewards = new KeyedStore<string, OutdoorRewardClaim>();
  private readonly rogueEnemyProfiles = new KeyedStore<bigint, RogueEnemyProfile>();
  private readonly hives = new KeyedStore<bigint, WorldHive>();
  private readonly portals = new KeyedStore<number, SpacePortal>();
  private readonly homesteads = new KeyedStore<number, Homestead & { caveSeed?: number }>();
  private readonly homesteadLayouts = new KeyedStore<number, HomesteadLayout>();
  private readonly activeFarmUpgrades = new KeyedStore<string, HomesteadUpgrade>();
  private readonly homesteadUpgrades = new KeyedStore<string, HomesteadUpgrade>();
  private readonly homesteadMembers = new KeyedStore<string, HomesteadGuest>();
  private readonly cellarExcavations = new KeyedStore<string, CellarExcavation>();
  private readonly surfaces = new KeyedStore<bigint, WorldSurface>();
  private readonly playerCells = new PlayerContainerCells();
  private readonly knownRecipes = new KeyedStore<string, PlayerKnownRecipe>();
  private inventoryCursor: ItemStack | null = null;
  private readonly effects = new KeyedStore<bigint, PlayerEffect>();
  private readonly shopHunger = new KeyedStore<string, ShopHunger>();
  private readonly shopSpared = new KeyedStore<string, ShopSpared>();
  private readonly openChestSlots = new KeyedStore<number, PlaceableContainerCell>();
  private readonly shipHolds = new KeyedStore<bigint, ShipHold>();
  private readonly filledCells = new FilledContainerCells();
  private readonly villageOrders=new KeyedStore<string,VillageOrderQuote>();
  private readonly boardOrders = new KeyedStore<string, OwnBoardOrder>();
  private readonly villageWorks = new KeyedStore<string, VillageWork>();
  private readonly villageThanks = new KeyedStore<string, VillageThanksRow>();
  private readonly villageGift = new KeyedStore<string, VillageGift>();
  private readonly parcels = new KeyedStore<bigint, OwnParcel>();
  private readonly letters = new KeyedStore<bigint, OwnLetter>();
  private readonly mailChoice = new KeyedStore<string, MailChoice>();
  private readonly shutOut = new KeyedStore<bigint, ShutOutRow>();
  private readonly fishRecords = new KeyedStore<string, FishRecord>();
  private readonly fishBest = new KeyedStore<string, FishBestCatch>();
  private readonly rest = new KeyedStore<string, PlayerRest>();
  private readonly treasure = new KeyedStore<string, TreasureSpot>();
  private readonly friends = new KeyedStore<bigint, OwnFriend>();
  private readonly party = new KeyedStore<string, OwnPartyMember>();
  private readonly partyInvites = new KeyedStore<bigint, OwnPartyInvite>();
  private hearthStashOpen=false;
  private readonly openPlaceableSlots = new KeyedStore<number, PlaceableContainerCell>();
  private readonly chatChannels = new KeyedStore<bigint, ChatChannel>();
  private readonly chatMessages = new KeyedStore<bigint, ChatMessage>();
  private readonly sessionChatNotices = new KeyedStore<bigint, SessionChatNotice>();
  private readonly operationalChatNotices = new KeyedStore<bigint, OperationalChatNotice>();
  private nextOperationalChatNoticeId = 1n;
  private readonly worldSpeech = new KeyedStore<bigint, WorldSpeech>();
  private motd: string | null = null;
  private characterProfile: CharacterProfile | null = null;
  private membership: Membership | null = null;
  private survival: PlayerSurvival | null = null;
  private stats: PlayerStats | null = null;
  /** The open placeable session and its chest copies; removals of a replaced session are ignored (BUG-058). */
  private readonly placeableSession = new ActivePlaceableSession<WorldChest, PlaceableContainerCell>(
    this.openPlaceableSlots, this.openChestSlots, {
      isChest: (row) => isUnifiedChest(this.content.state.registry, row),
      // The chest window reads the chest's own cells.
      toChest: compatibilityChest, toChestSlot: (row) => row,
    });
  private get activeChest(): WorldChest | null { return this.placeableSession.activeChest; }
  private get activePlaceable(): WorldPlaceable | null { return this.placeableSession.active; }
  private cookingJob: PlayerCookingJob | null = null;
  private fishingCast: FishingCast | null = null;
  private activeDialogue: ActiveDialogue | null = null;
  private questTalk: QuestTalkShown | null = null;
  private ownShown: readonly QuestOwnShown[] = [];
  private ownScene: OwnSceneRecord | null = null;
  private forest: OwnForestRecord | undefined;
  private ownRoomsSeen: readonly OwnRoomsSeenRecord[] = [];
  private ownSeaKnown: readonly OwnSeaKnownRecord[] = [];
  private ownGuilds: readonly OwnGuildRecord[] = [];
  private readonly quests = new KeyedStore<string, PlayerQuest>();
  private readonly questBaselines = new KeyedStore<string, PlayerQuestBaseline>();
  private readonly questRuns = new KeyedStore<string, PlayerQuestRun>();
  private readonly playerStatistics = new KeyedStore<string, PlayerStatistic>();
  private readonly statisticMilestones = new KeyedStore<string, PlayerStatisticMilestone>();
  private readonly skillTracks = new KeyedStore<string, PlayerSkillTrack>();
  private combatState: PlayerCombatState | null = null;
  private defenseSequence = 0n;
  private equipmentSkillPriority: readonly string[] = [];
  private readonly activeFarmSkillNodes = new KeyedStore<string, PlayerSkillNode>();
  private readonly skillNodes = new KeyedStore<string, PlayerSkillNode>();
  private readonly questWorldItems = new KeyedStore<string, QuestWorldItem>();
  private thought: PlayerThought | null = null;
  private rogueRun: RogueRun | null = null; private delveState: DelveStateRecord | null = null; private delveRunNow: DelveRun | null = null;
  // By row id, not slot: the next room's row arrives before the last room's row in the same slot goes.
  private readonly rogueRoomExits = new KeyedStore<string, RogueRoomExit>();
  private readonly rogueRewardOffers = new KeyedStore<string, RogueRewardOffer>();
  private readonly rogueRunUpgrades = new KeyedStore<string, RogueRunUpgrade>();
  private delveRecord: DelveRecord | null = null;
  private readonly delveWins = new Map<string, number>();
  private wallet: PlayerWallet | null = null;
  private tradeSession: PlayerTradeSession | null = null;
  private readonly tradeOffers = new KeyedStore<string, PlayerTradeOffer>();
  private worldSeed: WorldSeed | null = null;
  private clock: WorldClock | null = null;
  private environment: PacedEnvironment | null = null;
  private wind: WorldWind | null = null;
  private cellarExcavationRevisionValue = 0;
  private readonly content: LiveContentRegistry;
  /** A draft of somebody at the desk, on their own screen only. The world, and what this client foretells of it, keep the live one. */
  private contentTrial: LiveContentState | null = null;
  private readonly foundRecipes = new FoundRecipes();
  private contentRefreshQueued = false;
  private readonly recovery: ConnectionRecovery;
  private readonly connectionMonitorTimer: number;
  private accountSubject: string | null = null;
  /** The signed-in account; `identity` is the character it plays. */
  private account: Identity | null = null;
  // The editor borrows this socket. Only entry requires a playable character.
  readonly editorConnection = () => this.connected ? this.connection : null;
  private sentToCamp = false;
  /** Called once when this connection has no place in the world any more. */
  onSentToCamp: (() => void) | undefined;
  private connectionGeneration = 0;
  get sessionGeneration(): number { return this.connectionGeneration; }
  private selfHydrated = false;
  private initialRegionHydrated = false;
  private globalsHydrated = false;

  constructor(
    private readonly slot: string,
    private readonly onChanged: () => void,
    private readonly host = WORLD_HOST,
    private readonly database = WORLD_DATABASE,
    latency = latencyFromSearch(location.search),
  ) {
    this.latency = latency;
    this.content = new LiveContentRegistry(`${host}:${database}`);
    if (!oidcConfigured && !localProfilesEnabled) throw new Error('account_login_not_configured');
    this.accountSubject = readOidcSession()?.subject ?? null;
    this.recovery = new ConnectionRecovery({
      connect: (generation) => this.connect(generation),
      disconnect: () => this.releaseConnection(),
      changed: (error) => { if (error !== undefined) this.error = error; this.onChanged(); },
      online: () => navigator.onLine !== false,
      visible: () => !document.hidden,
      socketClosed: () => this.connection?.isSocketClosed === true,
    });
    this.connectionMonitorTimer = window.setInterval(() => this.recovery.check(), 1_000);
    this.recovery.resume();
  }

  private get cellarPending(): boolean {
    if (this.pendingCellarSpaceId !== null) return true;
    return this.subscribedCellarSpaceId !== null
      && instanceSpaceRowFor(this.subscribedCellarSpaceId, this.homesteads)?.caveSeed === undefined;
  }
  get gameplayReady(): boolean { return this.connected && this.inputReady && this.recovery.state === 'ready' && !this.cellarPending; }
  get recoveryState(): ConnectionRecoveryState { return this.recovery.state; }
  get recoveryWait(): RecoveryWait | null { return this.recovery.waiting; }
  pause(): void {
    if (document.hidden) this.hiddenSince ??= Date.now();
    this.clearHeldInput();
    if (this.gameplayReady) this.sendDesiredDirection();
    this.recovery.pause();
  }
  resume(): void {
    if (!document.hidden) this.hiddenSince = null;
    // Held keys stay: this also comes when only the network changed. A pause and a new connection forget them on their own.
    this.recovery.resume();
    // Back from a hidden or frozen tab (BUG-062): renew the presence lease now rather than at the
    // next interval tick, and refresh the sign-in if it lapsed so a needed reconnect is quick.
    const connection = this.connection;
    if (connection !== null && this.gameplayReady) this.sendHeartbeat(connection);
    if (connection !== null && this.currentConnection(connection)) this.pruneExpiredTopsideStaticLeases();
    if (oidcConfigured && !document.hidden) void ensureOidcSession().catch(() => undefined);
    this.onChanged();
  }
  private sendHeartbeat(connection: DbConnection): void {
    if (!this.currentConnection(connection) || !navigator.onLine) return;
    if (document.hidden) {
      // Hidden past the limit: stop, so the lease lapses once instead of flapping (resume renews it).
      this.hiddenSince ??= Date.now();
      if (Date.now() - this.hiddenSince > HIDDEN_HEARTBEAT_LIMIT_MS) return;
    } else this.hiddenSince = null;
    const active = this.activitySinceHeartbeat && !document.hidden;
    this.activitySinceHeartbeat = false;
    void this.call(() => connection.reducers.heartbeat({ active })).catch(() => {
      if (active && this.currentConnection(connection)) this.activitySinceHeartbeat = true;
    });
  }
  signedIn(): void { this.clearHeldInput(); this.recovery.signedIn(); }
  retryConnection(): void { this.clearHeldInput(); this.recovery.retry(); }
  dispose(): void { window.clearInterval(this.connectionMonitorTimer); this.recovery.stop(); }

  private async connect(generation: number): Promise<void> {
    const oidcSession = oidcConfigured ? await ensureOidcSession() : readOidcSession();
    if (!this.recovery.isCurrent(generation)) return;
    if (oidcConfigured && oidcSession === null) {
      this.recovery.fail(generation, 'authentication_required', true);
      return;
    }
    if (oidcSession !== null) {
      if (this.accountSubject !== null && this.accountSubject !== oidcSession.subject) {
        this.recovery.fail(generation, 'authentication_identity_changed', true);
        return;
      }
      this.accountSubject = oidcSession.subject;
    }
    const tokenKey = worldTokenKey(this.host, this.database, this.slot);
    const localToken = localProfilesEnabled ? localStorage.getItem(tokenKey) ?? undefined : undefined;
    const savedToken = oidcSession?.idToken ?? localToken;
    this.connectionGeneration = generation;
    this.connection = DbConnection.builder().withUri(this.host).withDatabaseName(this.database).withToken(savedToken)
      .onConnect(async (connection, account, token) => {
        if (!this.recovery.isCurrent(generation)) { connection.disconnect(); return; }
        if (this.account !== null && !this.account.isEqual(account)) {
          this.recovery.fail(generation, 'authentication_identity_changed', true);
          return;
        }
        if (localProfilesEnabled && oidcSession === null && savedToken === undefined) localStorage.setItem(tokenKey, token);
        rememberOwnConnection(connection.connectionId.toHexString());
        // An account can have several characters: the world says which one this connection plays.
        const played = this.playedCharacter(connection, account);
        try {
          // Inventory protocol 3 (Uncapped Storage steps 4 and 5): this client reads container cells and sends container +
          // u32 index, and names an equipment cell by its index; the world refuses a client that cannot.
          await connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
        } catch (error) {
          if (!this.recovery.isCurrent(generation)) return;
          const message = error instanceof Error ? error.message : 'inventory_client_update_required';
          // A protocol refusal needs a newer client, not a new sign-in: reconnecting (or signing in) with this
          // bundle would only be refused again.
          this.recovery.fail(generation, message, recoveryTerminalFor(message));
          connection.disconnect();
          return;
        }
        const identity = await played;
        if (!this.recovery.isCurrent(generation)) { connection.disconnect(); return; }
        this.connected = true; this.error = null; this.account = account; this.identity = identity;
        clientErrorReporter.attach({ reportClientError: async (report) => {
          if (!this.currentConnection(connection)) return;
          await connection.reducers.reportClientError({
            clientMutationId: report.clientMutationId,
            kind: report.kind,
            message: report.message,
            stack: report.stack,
            route: report.route,
            buildId: report.buildId,
            fingerprint: report.fingerprint,
            observedAtMs: report.observedAtMs,
          });
        } });
        this.bindTableEvents(connection); this.subscribeTimeState(connection, identity);
        if (localProfilesEnabled && oidcSession === null) {
          void this.call(() => connection.reducers.setDisplayName({ displayName: this.displayName() })).catch(() => undefined);
        }
        // Hidden tabs keep their presence lease (the server's 30 s idle timeout) as inactive
        // heartbeats: time away from the tab is not counted as leaving (BUG-062). Browsers still
        // throttle these timers, and a frozen tab sends nothing; `resume` then heartbeats at once.
        this.heartbeatTimer = window.setInterval(() => this.sendHeartbeat(connection), HEARTBEAT_INTERVAL_MS);
        this.timeCacheWatchdogTimer = window.setInterval(() => {
          if (!this.currentConnection(connection) || document.hidden || !navigator.onLine) return;
          if (!this.hasTimeState(connection)) this.scheduleTimeStateRecovery(connection, identity);
        }, 500);
        this.onChanged();
      })
      .onConnectError((_context, error) => {
        if (!this.recovery.isCurrent(generation)) return;
        clientErrorReporter.capture('connection', error);
        this.recovery.fail(generation, error.message, sdkConnectionFailureTerminal(error)
          ?? /^authentication_|^unauthorized$|membership_required/.test(error.message));
      })
      .onDisconnect((_context, error) => {
        if (!this.recovery.isCurrent(generation)) return;
        if (error !== undefined) clientErrorReporter.capture('connection', error);
        // A world message these bindings cannot decode fails every retry the same way (SDK 2.19 never retries it).
        this.recovery.fail(generation, error?.message ?? this.error ?? 'disconnected', sdkConnectionFailureTerminal(error) ?? false);
      }).build();
  }

  private playedCharacter(connection: DbConnection, account: Identity): Promise<Identity> {
    return new Promise((resolve) => {
      const handle = connection.subscriptionBuilder().onApplied(() => {
        const played = [...connection.db.ownCharacters.iter()].find((row) => row.played);
        resolve(played?.identity ?? account);
        if (handle.isActive()) handle.unsubscribe();
      }).onError(() => { resolve(account); }).subscribe([tables.ownCharacters]);
    });
  }

  private clearHeldInput(): void {
    this.desiredDirection = 'idle'; this.desiredSprinting = false; this.desiredLow = false;
    this.idleRefreshPending = false; this.inputRefreshAge = 0;
  }

  private currentConnection(connection: DbConnection): boolean {
    return this.connection === connection && this.recovery.isCurrent(this.connectionGeneration);
  }

  private maybeGameplayReady(connection: DbConnection): void {
    if (!this.currentConnection(connection) || this.inputReady || !this.selfHydrated
      || !this.globalsHydrated || !this.initialRegionHydrated) return;
    if (!localProfilesEnabled && this.membership === null) {
      this.recovery.fail(this.connectionGeneration, 'membership_required', true);
      return;
    }
    if (this.characterProfile === null || this.survival === null || this.worldSeed === null
      || this.clock === null || this.environment === null || this.ownPosition() === null
      || this.content.state.status !== 'ready') return;
    const position = this.ownPosition();
    if (position !== null) {
      const definition = clientSpaceDefinition(this.content.state.registry, position.spaceId,
        instanceSpaceRowFor(position.spaceId, this.homesteads));
      if (definition?.generator === 'cellar' && (this.cellarPending
        || this.subscribedCellarSpaceId !== position.spaceId)) return;
    }
    this.inputReady = true;
    this.error = null;
    this.recovery.ready(this.connectionGeneration);
    this.sendDesiredDirection();
  }

  #topsideShadowFor: DbConnection | undefined;
  #homesteadChunkCache: ChunkBlobCache | null | undefined;
  /**
   * Static world S6: the published topside chunks around a homestead site, which its exterior
   * enlarges (biomes and woodland; see `homestead-terrain-source.ts`). Subscribes to the topside
   * publication row once per connection and loads the site's one to four chunks; `undefined` until
   * they are loaded (the caller keeps its terrain wait up meanwhile).
   */
  homesteadIslandPatch(site: { readonly worldTileX: number; readonly worldTileY: number }, sizeTiles: number): HomesteadIslandPatch | undefined {
    const connection = this.connection;
    if (connection === null) return loadedHomesteadIslandPatch(site);
    if (this.#topsideShadowFor !== connection) {
      this.#topsideShadowFor = connection;
      connection.subscriptionBuilder().subscribe([`SELECT * FROM world_chunk_shadow WHERE space_id = ${TOPSIDE_SPACE_ID}`]);
    }
    if (this.#homesteadChunkCache === undefined) this.#homesteadChunkCache = browserChunkBlobCache() ?? null;
    const row = connection.db.worldChunkShadow.spaceId.find(BigInt(TOPSIDE_SPACE_ID));
    return ensureHomesteadIslandPatch(site, sizeTiles, row ? { revision: Number(row.revision), manifestJson: row.manifestJson } : null,
      fetchChunkBlob, this.#homesteadChunkCache ?? undefined, head => connection.procedures.readWorldChunkBlob({
        spaceId: BigInt(head.spaceId), cx: head.cx, cy: head.cy, contentHash: head.contentHash }));
  }

  /** The land of the farm the player is on, or null while it is on its way or on a farm of before. */
  farmPlot(spaceId: number): FarmPlot | null {
    for (const row of this.connection?.db.farmPlot.iter() ?? []) if (row.spaceId === spaceId) return row;
    return null;
  }

  /** The stairs the owner of a farm built there. */
  farmStairs(spaceId: number): FarmStair[] { return [...this.connection?.db.farmStair.iter() ?? []].filter((row) => row.spaceId === spaceId); }

  private releaseConnection(): void {
    this.enterpriseSubscription = undefined; this.helmSubscription = undefined; this.helmRow = null;
    const connection = this.connection;
    this.chunkRuntime?.dispose(); this.chunkRuntime = undefined;
    this.connection = null;
    clientErrorReporter.detach();
    this.clearHeldInput();
    this.latency = new LatencyInjector(this.latency.lagMs, this.latency.jitterMs);
    this.persistentInputError = null; this.retryArmed = false;
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
    if (this.timeCacheWatchdogTimer !== null) window.clearInterval(this.timeCacheWatchdogTimer);
    if (this.timeRecoveryTimer !== null) window.clearTimeout(this.timeRecoveryTimer);
    this.heartbeatTimer = null; this.timeCacheWatchdogTimer = null; this.timeRecoveryTimer = null;
    this.inputReady = false; this.connected = false;
    this.prediction.reset(); this.sentAt.clear();
    this.predictionState = null; this.playerJumps.clear(); this.fishingCasts.clear(); this.passedMagicCasts.clear();
    this.sessionChatNotices.clear(); this.operationalChatNotices.clear(); this.inventoryCursor = null; this.knownRecipes.clear();
    this.fishingCast = null;
    this.activeFarmUpgrades.clear(); this.homesteadUpgrades.clear();
    this.homesteadMembers.clear();
    this.rogueRun = null; this.delveState = null; this.rogueRoomExits.clear(); this.rogueRewardOffers.clear();
    this.rogueRunUpgrades.clear(); this.delveRecord = null; this.delveWins.clear(); this.outdoorRewards.clear(); this.outdoorRewardsRevision++; this.outdoorEnemyProfiles.clear(); this.rogueEnemyProfiles.clear(); this.enemyAttacks.clear(); this.enemyFights.clear(); this.enemyPatches.clear();
    this.tradeSession = null; this.tradeOffers.clear();
    this.timeSubscription = null; this.timeRecoverySubscriptions.length = 0;
    this.globalSubscription = null; this.selfSubscription = null; this.regionSubscription = null;
    this.contentRowSubscription = null; this.contentRows = 'none'; this.contentRowsSettled();
    this.regionAuxiliarySubscription = null;
    this.cellarExcavationSubscription = null;
    this.subscribedCellarSpaceId = null; this.pendingCellarSpaceId = null;
    this.clearTopsideStaticExpiryTimer();
    this.topsideStaticRetention.clear();
    this.spyglassWindow.forget();
    this.topsideDynamicSubscription = null;
    this.topsideDynamicAuxiliarySubscription = null;
    this.topsideDynamicWindow = null;
    this.topsideDynamicDefinitionKey = '';
    this.topsideDynamicIncludesWillowCart = false;
    this.pendingTopsideDynamicKey = null;
    this.pendingTopsideDynamicHandle = null;
    this.pendingTopsideDynamicAuxiliaryHandle = null;
    this.activeTopsideDynamicQueryCount = 0;
    this.pendingTopsideDynamicQueryCount = 0;
    this.topsideDynamicHydrated = false;
    this.pendingTopsideStaticKey = null;
    this.pendingTopsideStaticHandle = null;
    this.pendingTopsideStaticAuxiliaryHandle = null;
    this.pendingTopsideStaticQueryCount = 0;
    this.topsideStaticHydrated = false;
    this.timeSubscriptionPending = false; this.globalBootstrapComplete = false;
    this.globalSubscriptionQueryCount = 0; this.selfSubscriptionQueryCount = 0;
    this.activeRegionQueryCount = 0; this.pendingRegionQueryCount = 0;
    this.selfHydrated = false; this.initialRegionHydrated = false; this.globalsHydrated = false;
    this.pendingRegion = null; this.subscribedCenterTiles = null;
    this.subscribedRadius = { x: 0, y: 0 }; this.subscribedSpaceDefinitionKey = '';
    this.contentRefreshQueued = false; this.lastReconciledRowKey = '';
    this.clock = null; this.environment = null; this.worldSeed = null; this.wind = null;
    this.characterProfile = null; this.membership = null; this.survival = null; this.stats = null;
    this.shipHolds.clear(); this.filledCells.clear();
    this.villageOrders.clear(); this.boardOrders.clear(); this.villageWorks.clear(); this.villageThanks.clear(); this.villageGift.clear(); this.parcels.clear(); this.letters.clear(); this.mailChoice.clear(); this.shutOut.clear(); this.fishRecords.clear(); this.fishBest.clear(); this.rest.clear(); this.treasure.clear(); this.friends.clear(); this.party.clear(); this.partyInvites.clear();
    this.hearthStashOpen=false;
    this.placeableSession.reset(); this.cookingJob = null; this.activeDialogue = null; this.questTalk = null; this.takeOwnShown([]); this.ownScene = null; this.ownRoomsSeen = []; this.forest = undefined; this.ownSeaKnown = []; this.ownGuilds = [];
    this.content.setPrivatePlaces([]);
    this.wallet = null; this.thought = null;
    this.clearSpaceScopedCaches();
    this.campfires.clear(); this.merchants.clear(); this.combatTargets.clear();
    this.combatTextCommits.length = 0; this.motd = null;
    this.profiles.clear(); this.appearances.clear(); this.portals.clear(); this.homesteads.clear(); this.homesteadLayouts.clear();
    this.playerCells.clear(); this.effects.clear(); this.shopHunger.clear(); this.shopSpared.clear(); this.openChestSlots.clear(); this.openPlaceableSlots.clear();
    this.chatChannels.clear(); this.chatMessages.clear(); this.quests.clear(); this.questBaselines.clear(); this.questRuns.clear();
    this.playerStatistics.clear(); this.statisticMilestones.clear(); this.skillTracks.clear(); this.skillNodes.clear(); this.activeFarmSkillNodes.clear(); this.equipmentSkillPriority=[]; this.combatState=null; this.questWorldItems.clear();
    this.positionCommits.drain(() => undefined); this.npcCommits.drain(() => undefined); this.projectileCommits.drain(() => undefined);
    this.deletedPositionIds.clear(); this.deletedNpcIds.clear(); this.deletedProjectileIds.clear();
    this.lastProjectileAuthorityTicks.clear();
    if (this.radiusTimer !== null) window.clearTimeout(this.radiusTimer);
    this.radiusTimer = null;
    connection?.disconnect();
  }

  private takeOwnShown(rows: Iterable<QuestOwnShown>): void {
    this.ownShown = [...rows];
    this.npcsSeen.hide(new Set(this.ownShown.filter(({ kind }) => kind === 'gone').map(({ npcId }) => npcId)));
  }
  /** Everybody else still sees them. */
  isGoneForMe(npcId: bigint): boolean { return this.npcsSeen.hides(npcId); }
  /** Somebody of the world, gone or not: a talk with them can still be open. */
  npcRow(npcId: bigint): WorldNpc | undefined { return this.npcs.get(npcId); }

  view(): OverworldView {
    return { connected: this.connected, error: this.error,
      identityHex: this.identity === null ? null : identityHex(this.identity), region: this.region,
      content: this.foundRecipes.over(this.contentTrial ?? this.content.state, this.connection?.db.ownUntoldRecipes.iter() ?? []),
      profiles: this.profiles, appearances: this.appearances, players: this.visiblePlayers, playerJumps: this.playerJumps, fishingCasts: this.fishingCasts,
      resources: this.resources, soil: this.soil, crops: this.crops, worldItems: this.worldItems, projectiles: this.projectiles, combatTargets: this.combatTargets, chests: this.chests, placeables: this.placeables, campfires: this.campfires, npcs: this.npcsSeen, merchants: this.merchants,
      wildlifeProfiles: this.wildlifeProfiles, outdoorEnemyProfiles:this.outdoorEnemyProfiles,outdoorRewards:this.outdoorRewards,outdoorRewardsRevision:this.outdoorRewardsRevision,rogueEnemyProfiles: this.rogueEnemyProfiles, enemyAttacks:this.enemyAttacks, enemyFights: this.enemyFights, enemyPatches: this.enemyPatches, hives: this.hives, portals: this.portals, homesteads: this.homesteads, homesteadLayouts: this.homesteadLayouts, homesteadUpgrades: this.homesteadUpgrades, activeFarmUpgrades: this.activeFarmUpgrades, homesteadMembers: this.homesteadMembers, cellarExcavations: this.cellarExcavations, surfaces: this.surfaces, playerCells: this.playerCells, knownRecipes: this.knownRecipes, inventoryCursor: this.inventoryCursor, effects: this.effects, shopHunger: this.shopHunger, shopSpared: this.shopSpared,
      openChestSlots: this.openChestSlots,
      shipHolds: this.shipHolds, filledCells: this.filledCells,
      villageOrders:this.villageOrders, boardOrders: this.boardOrders, villageWorks: this.villageWorks, villageThanks: this.villageThanks, villageGift: this.villageGift, parcels: this.parcels, letters: this.letters, mailChoice: this.mailChoice, shutOut: this.shutOut, fishRecords: this.fishRecords, fishBest: this.fishBest, rest: this.rest, treasure: this.treasure, friends: this.friends, party: this.party, partyInvites: this.partyInvites,
      hearthStashOpen:this.hearthStashOpen,
      openPlaceableSlots: this.openPlaceableSlots,
      openStationFire: this.placeableSession.stationFire,
      chatChannels: this.chatChannels, chatMessages: this.chatMessages, sessionChatNotices: this.sessionChatNotices, operationalChatNotices: this.operationalChatNotices, worldSpeech: this.worldSpeech, motd: this.motd,
      characterProfile: this.characterProfile, membership: this.membership, survival: this.survival, stats: this.stats, activeChest: this.activeChest, activePlaceable: this.activePlaceable, cookingJob: this.cookingJob, fishingCast: this.fishingCast,
      activeDialogue: this.activeDialogue, questTalk: this.questTalk, ownShown: this.ownShown, ownScene: this.ownScene, forest: this.forest, ownRoomsSeen: this.ownRoomsSeen, ownSeaKnown: this.ownSeaKnown, ownGuilds: this.ownGuilds, wallet: this.wallet,
      tradeSession: this.tradeSession, tradeOffers: this.tradeOffers,
      quests: this.quests, questBaselines: this.questBaselines, questRuns: this.questRuns, playerStatistics: this.playerStatistics, statisticMilestones: this.statisticMilestones,
      combatState:this.combatState, equipmentSkillPriority:this.equipmentSkillPriority, skillTracks: this.skillTracks, skillNodes: this.skillNodes, activeFarmSkillNodes: this.activeFarmSkillNodes, questWorldItems: this.questWorldItems, thought: this.thought,
      rogueRun: this.delveRun(), delveState: this.delveState, rogueRoomExits: this.rogueRoomExits,
      rogueRewardOffers: this.rogueRewardOffers, rogueRunUpgrades: this.rogueRunUpgrades, delveRecord: this.delveRecord, delveWins: this.delveWins,
      worldSeed: this.worldSeed,
      clock: this.clock, environment: this.environment, wind: this.wind };
  }

  /** Materialized compatibility view for tests and browser diagnostics only. */
  snapshot(): OverworldSnapshot {
    const view = this.view();
    return { ...view, profiles: this.profiles.toArray(), appearances: this.appearances.toArray(),
      players: this.visiblePlayers.toArray(), playerJumps: this.playerJumps.toArray(), fishingCasts: this.fishingCasts.toArray(), resources: this.resources.toArray(), soil: this.soil.toArray(), crops: this.crops.toArray(), worldItems: this.worldItems.toArray(), projectiles: this.projectiles.toArray(), combatTargets: this.combatTargets.toArray(), chests: this.chests.toArray(), placeables: this.placeables.toArray(), campfires: this.campfires.toArray(), npcs: [...this.npcsSeen], merchants: this.merchants.toArray(),
      wildlifeProfiles: this.wildlifeProfiles.toArray(), outdoorEnemyProfiles:this.outdoorEnemyProfiles.toArray(),outdoorRewards:this.outdoorRewards.toArray(),outdoorRewardsRevision:this.outdoorRewardsRevision,rogueEnemyProfiles: this.rogueEnemyProfiles.toArray(), enemyAttacks:this.enemyAttacks.toArray(), enemyFights: this.enemyFights.toArray(), enemyPatches: this.enemyPatches.toArray(), hives: this.hives.toArray(), portals: this.portals.toArray(), homesteads: this.homesteads.toArray(), homesteadLayouts: this.homesteadLayouts.toArray(), homesteadUpgrades: this.homesteadUpgrades.toArray(), activeFarmUpgrades: this.activeFarmUpgrades.toArray(), homesteadMembers: this.homesteadMembers.toArray(), cellarExcavations: this.cellarExcavations.toArray(), surfaces: this.surfaces.toArray(),
      playerCells: [...this.playerCells],
      knownRecipes: this.knownRecipes.toArray().sort((left, right) => left.recipeId.localeCompare(right.recipeId)),
      shopHunger: this.shopHunger.toArray(),
      shopSpared: this.shopSpared.toArray(),
      effects: this.effects.toArray().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      openChestSlots: this.openChestSlots.toArray().sort((left, right) => left.index - right.index),
      villageOrders:this.villageOrders.toArray(),
      openPlaceableSlots: this.openPlaceableSlots.toArray().sort((left, right) => left.index - right.index),
      chatChannels: this.chatChannels.toArray(),
      chatMessages: this.chatMessages.toArray().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      sessionChatNotices: this.sessionChatNotices.toArray().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      operationalChatNotices: this.operationalChatNotices.toArray().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      worldSpeech: this.worldSpeech.toArray().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
      quests: this.quests.toArray(), questBaselines: this.questBaselines.toArray(), questRuns: this.questRuns.toArray(),
      combatState:this.combatState, equipmentSkillPriority:this.equipmentSkillPriority, playerStatistics: this.playerStatistics.toArray(), statisticMilestones: this.statisticMilestones.toArray(), skillTracks: this.skillTracks.toArray(), skillNodes: this.skillNodes.toArray(), activeFarmSkillNodes: this.activeFarmSkillNodes.toArray(),
      questWorldItems: this.questWorldItems.toArray(), thought: this.thought,
      rogueRoomExits: this.rogueRoomExits.toArray().sort((left, right) => left.slot - right.slot),
      rogueRewardOffers: this.rogueRewardOffers.toArray().sort((left, right) => left.slot - right.slot),
      rogueRunUpgrades: this.rogueRunUpgrades.toArray(),
      tradeOffers: this.tradeOffers.toArray().sort((left, right) => left.slot - right.slot) };
  }

  ownPosition(): PlayerPosition | null { return this.identity === null ? null : this.positions.get(identityHex(this.identity)) ?? null; }
  get resourceRevision(): number { return this.resourceRevisionValue; }
  get presenceRevision(): number { return this.presenceRevisionValue; }
  get cellarExcavationRevision(): number { return this.cellarExcavationRevisionValue; }
  contentWithDraft(overlay: ContentDraftOverlay | null): LiveContentState {
    return this.content.withDraft(overlay);
  }
  /** False: the game could not read the draft, and nothing is shown. */
  tryContent(overlay: ContentDraftOverlay | null): boolean {
    if (overlay === null) { if (this.contentTrial !== null) { this.contentTrial = null; this.onChanged(); } return true; }
    const state = this.contentWithDraft(overlay); if (state.status !== 'ready') return false;
    this.contentTrial = state; this.onChanged(); return true;
  }

  noteUserActivity(): void {
    this.activitySinceHeartbeat = true;
  }

  setDirection(direction: NetworkDirection): void {
    this.setMovementIntent(direction, false);
  }
  setMovementIntent(direction: NetworkDirection, sprinting: boolean, low = false): void {
    if (!this.gameplayReady) { this.clearHeldInput(); return; }
    const nextSprinting = direction !== 'idle' && sprinting, nextLow = low && !nextSprinting;
    if (direction === this.desiredDirection && nextSprinting === this.desiredSprinting && nextLow === this.desiredLow) return;
    this.desiredDirection = direction;
    this.desiredSprinting = nextSprinting;
    this.desiredLow = nextLow;
    if (direction === 'idle') this.idleRefreshPending = true;
    this.retryArmed = true; this.sendDesiredDirection();
  }
  recordPredictedStep(direction: NetworkDirection, state: PlayerState, speedPermille = 1_000): void {
    if (direction !== 'idle') this.activitySinceHeartbeat = true;
    this.prediction.recordStep(direction, state, speedPermille);
    if (direction === 'idle' && !this.idleRefreshPending) {
      this.inputRefreshAge = 0;
      return;
    }
    this.inputRefreshAge += 1;
    if (inputRefreshDue(direction, this.idleRefreshPending, this.inputRefreshAge, INPUT_REFRESH_STEPS)) {
      this.retryArmed = true; this.sendDesiredDirection();
    }
  }
  reconcile(predicted: PlayerState | null, authoritative: PlayerState, collision: CollisionMap, replay?: MovementReplay): ReconciliationResult | null {
    const x = Math.floor(authoritative.position.x / TILE_SIZE_FIXED), y = Math.floor(authoritative.position.y / TILE_SIZE_FIXED);
    const cell = collisionCellIndex(collision, x, y);
    if (cell >= 0) this.chunkRuntime?.compare(x, y, (collision.blocked[cell] ?? 1) !== 0);
    const row = this.ownPosition(); if (row === null) return null;
    if(row.actionKind==='sitting'){
      this.prediction.discardPendingMovement();
      this.lastReconciledRowKey='';
      return {player:authoritative,replayDepth:0,errorFixed:0,hardSnap:true};
    }
    const lastProcessedSequence = this.predictionState?.lastProcessedSequence ?? 0n;
    const key = `${row.authorityTick}:${lastProcessedSequence}:${row.x}:${row.y}`;
    if (key === this.lastReconciledRowKey) return null;
    this.lastReconciledRowKey = key;
    if (this.combatState?.kind === 'dodge' || this.combatState?.kind === 'block' || this.combatState?.kind === 'leap') {
      this.prediction.discardPendingMovement();
      return { player: authoritative, replayDepth: 0, errorFixed: 0, hardSnap: true };
    }
    const result = this.prediction.reconcile(predicted, authoritative, lastProcessedSequence, collision, replay);
    this.replayDepth = result.replayDepth; this.reconciliationErrorFixed = result.errorFixed;
    return result;
  }
  metrics(): NetcodeMetrics {
    const perSpaceSubscriptionCounts: Record<string, number> = {
      [String(this.subscribedSpaceId)]: this.activeRegionQueryCount,
    };
    const hasPendingRegion = this.pendingRegion !== null
      || this.pendingTopsideDynamicKey !== null
      || this.pendingTopsideStaticKey !== null;
    if (hasPendingRegion) {
      const key = String(this.ownSpaceId);
      perSpaceSubscriptionCounts[key] = (perSpaceSubscriptionCounts[key] ?? 0) + this.pendingRegionQueryCount;
    }
    return { rttMs: this.rttEmaMs, replayDepth: this.replayDepth,
      reconciliationErrorFixed: this.reconciliationErrorFixed, inputRefreshAgeSteps: this.inputRefreshAge,
      handoverCount: this.handoverCount, persistentInputError: this.persistentInputError,
      lagMs: this.latency.lagMs, jitterMs: this.latency.jitterMs,
      subscriptionQueryCount: this.globalSubscriptionQueryCount + (this.contentRowSubscription === null ? 0 : 1)
        + this.selfSubscriptionQueryCount
        + this.activeRegionQueryCount
        + this.pendingRegionQueryCount,
      spaceId: this.ownSpaceId,
      perSpaceSubscriptionCounts,
      cacheSizes: {
        contentDefinition: this.content.publishedCount,
        playerPublic: this.profiles.size,
        playerAppearance: this.appearances.size,
        playerPosition: this.positions.size,
        worldResource: this.resources.size,
        worldSoil: this.soil.size,
        worldCrop: this.crops.size,
        worldItem: this.worldItems.size,
        worldProjectile: this.projectiles.size,
        worldCombatTarget: this.combatTargets.size,
        worldChest: this.chests.size,
        worldPlaceable: this.placeables.size,
        worldNpc: this.npcs.size,
        worldHive: this.hives.size,
        wildlifeProfile: this.wildlifeProfiles.size,
        rogueEnemyProfile: this.rogueEnemyProfiles.size,
        enemyAttack: this.enemyAttacks.size,
        enemyFight: this.enemyFights.size,
        enemyPatch: this.enemyPatches.size,
        merchant: this.merchants.size,
        inventory: this.playerCells.size,
        effects: this.effects.size,
        chat: this.chatMessages.size,
        chatNotices: this.sessionChatNotices.size,
        speech: this.worldSpeech.size,
      } };
  }
  chestTargetKind(chestId: bigint): 'placeable' | 'chest' {
    return chestLifecycleTargetKind(
      chestId, this.chestPlaceableSources.get(chestId), this.content.state.registry,
    );
  }
  drainPositionCommits(visit: (row: PlayerPosition) => void): void {
    this.positionCommits.drain(visit);
  }
  drainDeletedPositionIds(visit: (identity: string) => void): void {
    for (const identity of this.deletedPositionIds) visit(identity);
    this.deletedPositionIds.clear();
  }
  drainNpcCommits(visit: (row: WorldNpc) => void): void { this.npcCommits.drain(visit); }
  drainDeletedNpcIds(visit: (id: bigint) => void): void {
    for (const id of this.deletedNpcIds) visit(id);
    this.deletedNpcIds.clear();
  }
  drainProjectileCommits(visit: (commit: TimedProjectileCommit) => void): void {
    this.projectileCommits.drain(visit);
  }
  drainCombatTextCommits(visit: (commit: CombatTextCommit) => void): void {
    for (const commit of this.combatTextCommits) visit(commit);
    this.combatTextCommits.length = 0;
  }
  drainDeletedProjectileIds(visit: (id: bigint) => void): void {
    for (const id of this.deletedProjectileIds) visit(id);
    this.deletedProjectileIds.clear();
  }

  /**
   * Pins the chunk runtime to the camera's chunk window (static world S4c) rather than
   * the entity view radius, so large and ultrawide screens never pin more than the
   * bounded store's 25 chunks. Called by the render window with the window's pin bounds.
   */
  setChunkPin(bounds: ChunkView | null): void {
    if (bounds === this.chunkPin || (bounds !== null && this.chunkPin !== null && bounds.every((value, index) => value === this.chunkPin![index]))) return;
    this.chunkPin = bounds; this.chunkPinSpace = this.ownSpaceId;
    const connection = this.connection, position = this.ownPosition();
    if (connection !== null && position !== null && this.currentConnection(connection)) this.updateChunkRuntime(connection, position);
  }

  private updateChunkRuntime(connection: DbConnection, position: PlayerPosition): void {
    if (this.chunkRuntimeMode !== 'shadow' && this.chunkRuntimeMode !== 'on') return;
    // Atlas packs load through the chunk runtime only when pack delivery is enabled (S4f).
    // The runtime follows the server's chunkAuthority switch; only shadow and on builds subscribe to it.
    if (this.chunkRuntime === undefined) {
      const authority = spaceAdminFlagChunkAuthority();
      this.chunkRuntime = new ChunkRuntimeController({ buildMode: this.chunkRuntimeMode, authority: authority.source, watchAuthority: authority.watch,
        retryAuthority: authority.retry,
        ...(atlasPackDeliveryEnabled() ? { loadAtlasPacks: (ids: readonly string[]) => loadAtlasPacks(ids) } : {}) });
    }
    this.chunkRuntime.update(connection, BigInt(position.spaceId), this.chunkPinFor(position), this.chunkRuntimeSource());
  }

  /** The camera window's pin on topside; before the first topside frame, and in other
   * spaces, the same 5 x 5 chunk window centred on the player. */
  private chunkPinFor(position: PlayerPosition): ChunkView {
    const space = clientSpaceDefinition(this.content.state.registry, position.spaceId, undefined);
    if (this.chunkPin !== null && position.spaceId === this.chunkPinSpace && (space === undefined ? position.spaceId === TOPSIDE_SPACE_ID : hasPublishedGround(space))) return this.chunkPin;
    const x = Math.floor(position.x / TILE_SIZE_FIXED), y = Math.floor(position.y / TILE_SIZE_FIXED);
    const size = space?.generator === 'land' ? space.sizeTiles : SURVIVAL_WORLD_SIZE;
    return chunkWindowPinBounds(chunkWindowForView({ minX: x, minY: y, maxX: x, maxY: y }, size, size));
  }

  topsideFogState(): TopsideFogNetworkState {
    const active = this.publishedGround(this.ownSpaceId)
      && (this.topsideDynamicWindow !== null || this.topsideStaticRetention.active !== null);
    return {
      active,
      sightRadiusTiles: TOPSIDE_SIGHT_RADIUS_TILES,
      dynamicCenter: this.topsideDynamicWindow === null
        ? null
        : [this.topsideDynamicWindow.centerX, this.topsideDynamicWindow.centerY],
      dynamicTileBounds: this.topsideDynamicWindow?.tileBounds ?? null,
      dynamicQueryCount: this.activeTopsideDynamicQueryCount,
      includesWillowCart: this.topsideDynamicIncludesWillowCart,
      staticRetention: this.topsideStaticRetention.snapshot(),
    };
  }

  setViewRadius(radius: ViewRadius): void {
    const next = { x: clampViewRadius(radius.x), y: clampViewRadius(radius.y) };
    if (next.x === this.requestedRadius.x && next.y === this.requestedRadius.y) return;
    this.requestedRadius = next;
    if (this.radiusTimer !== null) window.clearTimeout(this.radiusTimer);
    this.radiusTimer = window.setTimeout(() => {
      this.radiusTimer = null; this.viewRadius = this.requestedRadius;
      const position = this.ownPosition();
      // Topside exploration fog is centered on the local player with a fixed 24-tile sight radius,
      // independent of camera zoom or viewport dimensions.
      if (position !== null && !this.publishedGround(position.spaceId) && this.connection !== null) {
        this.subscribeRegion(this.connection, position, true);
      }
    }, RADIUS_SETTLE_MS);
  }

  /** The world's row for the ship this player is on. Pass null on land and in a rowing boat. */
  watchHelm(boatId: bigint | null): ShipHelmTableRow | null {
    const connection = this.connection, current = this.helmSubscription;
    if (boatId === null || connection === null || !this.gameplayReady) {
      if (current?.handle?.isActive()) current.handle.unsubscribe();
      this.helmSubscription = undefined; this.helmRow = null;
      return null;
    }
    if (current?.boatId !== boatId || (current.retryAt !== undefined && Date.now() >= current.retryAt)) {
      if (current?.handle?.isActive()) current.handle.unsubscribe();
      this.helmRow = null;
      const slot: HelmSubscription = { boatId };
      this.helmSubscription = slot;
      slot.handle = connection.subscriptionBuilder()
        .onApplied(() => { if (this.helmSubscription !== slot && slot.handle?.isActive()) slot.handle.unsubscribe(); })
        .onError(() => { slot.retryAt = Date.now() + 2_000; })
        .subscribe([tables.shipHelm.where(row => row.boatId.eq(boatId))]);
    }
    return this.helmRow;
  }
  /** The horse carts of a land, as far as one sees. */
  horseCarts(spaceId: number): HorseCartTableRow[] { return [...this.connection?.db.horseCart.iter() ?? []].filter(row => row.spaceId === spaceId); }
  horseTeam(lead: bigint): HorseTeamTableRow | null { return this.connection?.db.horseTeam.lead.find(lead) ?? null; }
  cartAction(action: string, cartId: bigint, item = '', tileX = 0, tileY = 0): Promise<void> {
    this.activitySinceHeartbeat = true;
    return this.reducer(connection => connection.reducers.cartAction({ action, cartId, item, tileX, tileY }));
  }
  /** How a ship in sight lies and moves; null for one that nobody has sailed yet. */
  shipHelmOf(boatId: bigint): ShipHelmTableRow | null { return this.connection?.db.shipHelm.boatId.find(boatId) ?? null; }
  /** How full a ship is and what is fitted to it; null for a plain, empty one. */
  shipOutfitOf(boatId: bigint): ShipOutfit | null { return this.connection?.db.shipOutfit.boatId.find(boatId) ?? null; }
  /** Everybody who rides on a ferry or a balloon. */
  passageRiders(): Iterable<PassageRider> { return this.connection?.db.passageRider.iter() ?? []; }
  takePassage(): Promise<void> { return this.reducer(connection => connection.reducers.takePassage({})); }
  /** Goes along on a ship that somebody else steers. */
  joinShip(boatId: bigint): Promise<void> { return this.reducer(connection => connection.reducers.joinShip({ boatId })); }
  quitPassage(): Promise<void> { return this.reducer(connection => connection.reducers.quitPassage({})); }
  /** Goods adrift and wrecks. */
  seaDrift(): Iterable<SeaDrift> { return this.connection?.db.seaDrift.iter() ?? []; }
  /** Serpents and the ships they hunt. */
  seaHunts(): Iterable<SeaHunt> { return this.connection?.db.seaHunt.iter() ?? []; }
  seaHuntOf(npcId: bigint): SeaHunt | null { return this.connection?.db.seaHunt.npcId.find(npcId) ?? null; }
  fitShipPart(itemKind: string): Promise<void> { return this.reducer(connection => connection.reducers.fitShipPart({ itemKind })); }
  steerShip(boatId: bigint, sequence: number, order: HelmOrder): Promise<void> {
    this.activitySinceHeartbeat = true;
    return this.reducer(connection => connection.reducers.steerShip({ boatId, sequence, ...order }));
  }
  combatDefense(action: 'dodge' | 'block' | 'release', aimX = 0, aimY = 1): Promise<void> {
    const sequence = ++this.defenseSequence;
    return this.reducer(connection => connection.reducers.combatDefense({action, aimX, aimY, sequence}));
  }
  travelHearthFerry(fromDock:string,toDock:string):Promise<void> {return this.reducer(connection=>connection.reducers.travelHearthFerry({fromDock,toDock}));}
  /** The owner view depends on the world clock and workshop inventory. Keep it
   * off the gameplay stream until the Workshop drawer or staff modal needs it. */
  setEnterpriseVisible(visible: boolean): void {
    const connection = this.connection;
    const current = this.enterpriseSubscription;
    if (!visible || !connection || !this.gameplayReady) {
      if (current?.ready && current.handle?.isActive()) current.handle.unsubscribe();
      this.enterpriseSubscription = undefined;
      return;
    }
    // The Workshop calls this each frame. Retry a failed stream without
    // repeatedly subscribing during an outage or keeping a timer after close.
    if (current && (current.retryAt === undefined || Date.now() < current.retryAt)) return;
    const slot: NonNullable<typeof this.enterpriseSubscription> = { ready: false };
    this.enterpriseSubscription = slot;
    slot.handle = connection.subscriptionBuilder()
      .onApplied(() => {
        if (!this.currentConnection(connection)) return;
        if (this.enterpriseSubscription !== slot) {
          if (slot.handle?.isActive()) slot.handle.unsubscribe();
          return;
        }
        slot.ready = true;
        this.onChanged();
      })
      .onError(() => {
        if (this.enterpriseSubscription !== slot) return;
        slot.ready = false;
        slot.retryAt = Date.now() + 5_000;
        this.onChanged();
      })
      .subscribe([tables.ownEnterprise]);
  }
  get enterpriseSnapshotJson(): string | null {
    if (!this.connection || !this.gameplayReady || !this.enterpriseSubscription?.ready) return null;
    for (const row of this.connection.db.ownEnterprise.iter()) return row.snapshotJson;
    return null;
  }
  enterpriseCommand(commandJson: string): Promise<void> {
    if (this.enterpriseSnapshotJson === null) return Promise.reject(new Error('enterprise_unavailable'));
    return this.reducer(connection => connection.reducers.enterpriseCommand({ commandJson }));
  }
  industryRows(spaceId: number): (WorkshopRows & { readonly railway: import('@orchard/world-bindings/types').RailSnapshot | undefined }) | null {
    if (!this.connection || !this.gameplayReady) return null;
    const railway = this.connection.db.activeRailway.iter().next().value;
    // The owner's too: `own_workshop` would send all of it on every beat.
    const workshop = this.connection.db.visitedWorkshop.iter().next().value;
    if (railway?.spaceId !== spaceId && workshop?.spaceId !== spaceId) return null;
    return {
      railway: railway?.spaceId === spaceId ? railway : undefined,
      workshop: workshop?.spaceId === spaceId ? workshop : undefined,
      machines: this.connection.db.visitedMachine.iter(),
    };
  }
  railwayAction(commandJson: string) {
    return this.reducer(connection => connection.reducers.railwayAction({commandJson}));
  }
  workshopAction(commandJson: string) {
    return this.reducer(connection => connection.reducers.workshopAction({commandJson}));
  }
  get innBoard() {
    if (!this.connection || !this.identity || !this.gameplayReady) return null;
    const position = roomRows(this.connection).playerPosition.identity.find(this.identity);
    const board = this.connection.db.ownInnBoard.iter().next().value;
    return position && board ? { position, board } : null;
  }
  innOrder(action: string, revision: number): Promise<void> {
    return this.reducer(connection => connection.reducers.innOrder({ action, revision }));
  }
  fulfillVillageOrder(orderId:string,expectedRevision:bigint,expectedContentHash:string,expectedTotalBronze:bigint):Promise<void>{
    return this.reducer(connection=>connection.reducers.fulfillVillageOrder({orderId,expectedRevision,expectedContentHash,expectedTotalBronze}));
  }
  sendParcel(parcel: { readonly board: string; readonly friend: Identity; readonly inventoryContainer: string; readonly inventoryIndex: number; readonly itemKind: string; readonly quantity: number; readonly express: boolean }): Promise<void> {
    return this.reducer(connection => connection.reducers.sendParcel(parcel));
  }
  sendLetter(letter: { readonly box: string; readonly person: Identity | undefined; readonly name: string; readonly text: string; readonly express: boolean }): Promise<void> {
    return this.reducer(connection => connection.reducers.sendLetter(letter));
  }
  openLetter(box: string, id: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.openLetter({ box, id }));
  }
  dropLetter(box: string, id: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.dropLetter({ box, id }));
  }
  payLetterBill(box: string, id: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.payLetterBill({ box, id }));
  }
  shutOutWriter(letter: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.shutOutWriter({ letter }));
  }
  letInWriter(id: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.letInWriter({ id }));
  }
  setLettersFromFriendsOnly(friendsOnly: boolean): Promise<void> {
    return this.reducer(connection => connection.reducers.setLettersFromFriendsOnly({ friendsOnly }));
  }
  useTreasureMap(): Promise<void> {
    return this.reducer(connection => connection.reducers.useTreasureMap({}));
  }
  takeParcel(board: string, id: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.takeParcel({ board, id }));
  }
  giveToVillage(board: string, amountBronze: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.giveToVillage({ board, amountBronze }));
  }
  bringVillageOrder(orderId: string, expectedTotalBronze: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.bringVillageOrder({ orderId, expectedTotalBronze }));
  }
  askFriend(player: Identity): Promise<void> { return this.reducer(connection => connection.reducers.askFriend({ player })); }
  dropFriend(id: bigint): Promise<void> { return this.reducer(connection => connection.reducers.dropFriend({ id })); }
  /** Asks somebody into the party, and begins one first when there is none. */
  async inviteToParty(invitee: Identity): Promise<void> {
    if (this.party.size === 0) await this.reducer(connection => connection.reducers.createParty({}));
    await this.reducer(connection => connection.reducers.inviteToParty({ invitee }));
  }
  acceptPartyInvite(partyId: bigint): Promise<void> { return this.reducer(connection => connection.reducers.acceptPartyInvite({ partyId })); }
  declinePartyInvite(partyId: bigint): Promise<void> { return this.reducer(connection => connection.reducers.declinePartyInvite({ partyId })); }
  leaveParty(): Promise<void> { return this.reducer(connection => connection.reducers.leaveParty({})); }
  removePartyMember(memberIdentity: Identity): Promise<void> { return this.reducer(connection => connection.reducers.removePartyMember({ memberIdentity })); }
  unlockHearthLegendaryRecipe(recipeId:string,expectedContentHash:string,expectedSeals:number):Promise<void>{
    return this.reducer(connection=>connection.reducers.unlockHearthLegendaryRecipe({recipeId,expectedContentHash,expectedSeals}));
  }
  claimOutdoorReward(claimId:string):Promise<void> { return this.reducer(connection=>connection.reducers.claimOutdoorReward({claimId})); }
  selectHotbar(slot: number): Promise<void> { return this.reducer((c) => c.reducers.selectHotbar({ slot })); }
  moveInventoryItem(request: MoveItemRequest): Promise<void> {
    const involvesChest = request.fromContainer === 'chest' || request.toContainer === 'chest';
    const involvesPlaceable = request.fromContainer === 'placeable' || request.toContainer === 'placeable';
    return this.reducer((connection) => involvesPlaceable
      ? connection.reducers.movePlaceableItem(request)
      : involvesChest
      ? connection.reducers.moveChestItem(request)
      : connection.reducers.moveInventoryItem(request));
  }
  fillCraftingRecipe(recipeId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.fillCraftingRecipe({ recipeId }));
  }
  quickMoveInventoryItem(fromContainer: string, fromIndex: number, toContainers: readonly string[]): Promise<void> {
    return this.reducer((connection) => connection.reducers.quickMoveMenuItem({
      fromContainer, fromIndex, toContainers: [...toContainers],
    }));
  }
  quickMoveAllInventoryItems(itemKind: string, fromContainers: readonly string[], toContainers: readonly string[]): Promise<void> {
    const request = { itemKind, fromContainers: [...fromContainers], toContainers: [...toContainers] };
    return this.reducer((connection) => connection.reducers.quickMoveAllMenuItems(request));
  }
  distributeInventoryItem(fromContainer: string, fromIndex: number, targets: readonly { container: string; index: number }[], quantity: number): Promise<void> {
    const request = { fromContainer, fromIndex, targetContainers: targets.map((target) => target.container),
      targetIndexes: targets.map((target) => target.index), quantity };
    const involvesChest = fromContainer === 'chest' || targets.some((target) => target.container === 'chest');
    return this.reducer((connection) => involvesChest
      ? connection.reducers.distributeChestItem(request)
      : connection.reducers.distributeInventoryItem(request));
  }
  inventoryCursorClick(container: string, index: number, button: 'left' | 'right'): Promise<void> {
    return this.reducer((connection) => connection.reducers.inventoryCursorClick({ container, index, button }));
  }
  /** From the arms into the hold of the player's own ship. */
  stowCarriedContainer(boatId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.stowCarriedContainer({ boatId }));
  }
  /** Out of the hold, into the arms. Whoever steers the ship steps off with it. */
  takeStowedContainer(boatId: bigint, place: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.takeStowedContainer({ boatId, place }));
  }
  sortMenuContainer(container: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.sortMenuContainer({ container }));
  }
  inventoryCursorQuickCraft(targets: readonly { container: string; index: number }[], mode: 'even' | 'one_each'): Promise<void> {
    return this.reducer((connection) => connection.reducers.inventoryCursorQuickCraft({
      targetContainers: targets.map((target) => target.container),
      targetIndexes: targets.map((target) => target.index), mode,
    }));
  }
  inventoryCursorPickupAll(containerOrder: readonly string[]): Promise<void> {
    return this.reducer((connection) => connection.reducers.inventoryCursorPickupAll({ containerOrder: [...containerOrder] }));
  }
  inventoryCursorSwapHotbar(container: string, index: number, hotbarIndex: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.inventoryCursorSwapHotbar({ container, index, hotbarIndex }));
  }
  dropInventoryCursor(button: 'left' | 'right'): Promise<void> {
    return this.reducer((connection) => connection.reducers.dropInventoryCursor({ button }));
  }
  throwMenuItem(container: string, index: number, wholeStack: boolean): Promise<void> {
    return this.reducer((connection) => connection.reducers.throwMenuItem({ container, index, wholeStack }));
  }
  returnInventoryCursor(): Promise<void> { return this.reducer((connection) => connection.reducers.returnInventoryCursor({})); }
  craftInventoryRecipe(recipeId: string, craftAll = false): Promise<void> {
    return this.reducer((connection) => connection.reducers.craftInventoryRecipe({ recipeId, craftAll }));
  }
  tryGoods(): Promise<void> { return this.reducer((connection) => connection.reducers.tryGoods({})); }
  makeAtStation(recipeId: string, count: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.makeAtStation({ recipeId, count }));
  }
  startForging(recipeId: string): Promise<void> { return this.reducer((connection) => connection.reducers.startForging({ recipeId })); }
  pumpForge(): Promise<void> { return this.reducer((connection) => connection.reducers.pumpForge({})); }
  strikeForging(blow: string): Promise<void> { return this.reducer((connection) => connection.reducers.strikeForging({ blow })); }
  quenchForging(): Promise<void> { return this.reducer((connection) => connection.reducers.quenchForging({})); }
  putDownForging(): Promise<void> { return this.reducer((connection) => connection.reducers.putDownForging({})); }
  /** Work at a bench that takes its time (wiki: Systems/Trades). */
  startWork(placeableId: bigint, recipeId: string, count: number): Promise<void> { return this.reducer((connection) => connection.reducers.startWork({ placeableId, recipeId, count })); }
  stopWork(): Promise<void> { return this.reducer((connection) => connection.reducers.stopWork({})); }
  layHide(placeableId: bigint): Promise<void> { return this.reducer((connection) => connection.reducers.layHide({ placeableId })); }
  takeHide(placeableId: bigint, place: number): Promise<void> { return this.reducer((connection) => connection.reducers.takeHide({ placeableId, place })); }
  /** The Alchemy Bench (wiki: Roadmap/Chemistry). */
  useMixture(itemKind: string, tileX: number, tileY: number, friend: boolean): Promise<void> {
    return this.reducer((connection) => connection.reducers.useMixture({ itemKind, tileX, tileY, friend }));
  }
  studyAlchemy(itemKind: string): Promise<void> { return this.reducer((connection) => connection.reducers.studyAlchemy({ itemKind })); }
  beginAlchemy(batch: { readonly first: string; readonly firstWay: string; readonly second: string; readonly secondWay: string; readonly base: string; readonly size: number; readonly again: boolean }): Promise<void> { return this.reducer((connection) => connection.reducers.beginAlchemy(batch)); }
  handAlchemy(act: string, at: number): Promise<void> { return this.reducer((connection) => connection.reducers.handAlchemy({ act, at })); }
  fillAlchemyVials(): Promise<void> { return this.reducer((connection) => connection.reducers.fillAlchemyVials({})); }
  takeAlchemy(): Promise<void> { return this.reducer((connection) => connection.reducers.takeAlchemy({})); }
  putAwayAlchemy(): Promise<void> { return this.reducer((connection) => connection.reducers.putAwayAlchemy({})); }
  /** This character's work at the bench and what the notebook knows, or null in a world without it. */
  get alchemyJson(): string | null { return this.connection?.db.ownAlchemy.iter().next().value?.alchemyJson ?? null; }
  /** What this character works on at a bench, or null. The row stays the same object until it changes. */
  get benchWork(): BenchWork | null { return this.connection?.db.ownBenchWork.iter().next().value ?? null; }
  /** The piece this character forges hot, or null. The row stays the same object until it changes. */
  get hotWork(): HotWork | null {
    const row = this.connection?.db.ownHotWork.iter().next().value;
    return row === undefined || row.recipeId === '' ? null : row;
  }
  /** The first machines and first pieces this character has made. The array stays the same until the row changes. */
  get madeRecord(): readonly string[] {
    return this.connection?.db.ownPlayerIndustry.iter().next().value?.machineKinds ?? NOTHING_MADE;
  }
  closeCrafting(): Promise<void> { return this.reducer((c) => c.reducers.closeCrafting({})); }
  interactEntity(
    targetKind: 'placeable' | 'chest' | 'combat_target' | 'world_item' | 'landmark' | 'npc',
    entityId: bigint,
    verb: 'use' | 'pickup' | 'break',
  ): Promise<void> {
    return this.reducer((connection) => connection.reducers.interactEntity({ targetKind, entityId, verb }));
  }
  useSelected(
    verb: 'secondary' | 'equipment_use' | 'use_with' | 'use_at' | 'aimed_use' | 'place' | 'frame_action',
    options: { readonly targetKind?: string; readonly entityId?: bigint; readonly tileX?: number; readonly tileY?: number; readonly actionId?: string; readonly quantity?: number; readonly phase?: 'begin' | 'cancel' | 'fire'; readonly aimX?: number; readonly aimY?: number; readonly chargeMs?: number; readonly equipmentIndex?: number } = {},
  ): Promise<void> {
    return this.reducer((connection) => connection.reducers.useSelected({
      verb,
      targetKind: options.targetKind ?? '',
      entityId: options.entityId ?? 0n,
      tileX: options.tileX ?? 0,
      tileY: options.tileY ?? 0,
      actionId: options.actionId ?? '',
      quantity: options.quantity ?? 0,
      phase: options.phase ?? '',
      aimX: options.aimX ?? 0,
      aimY: options.aimY ?? 0,
      chargeMs: options.chargeMs ?? 0,
      equipmentIndex: options.equipmentIndex ?? 0,
    }));
  }
  frameAction(actionId: string): Promise<void> {
    return this.useSelected('frame_action', { actionId });
  }
  openHearthStash():Promise<void>{return this.reducer(connection=>connection.reducers.openHearthStash({}));}
  openHearthSupplyCache():Promise<void>{return this.reducer(connection=>connection.reducers.openHearthSupplyCache({}));}
  closeHearthStash():Promise<void>{return this.reducer(connection=>connection.reducers.closeHearthStash({}));}
  closePlaceable(): Promise<void> { return this.reducer((connection) => connection.reducers.closePlaceable({})); }
  closeChest(): Promise<void> { return this.reducer((c) => c.reducers.closeChest({})); }
  /** The run with the marks of its room, the same object as long as neither changes. */
  private delveRun(): DelveRun | null {
    const { rogueRun: run, delveState: state } = this;
    if (run === null || state === null || state.runId !== run.id) return run;
    if (this.delveRunNow?.marks !== state.marks || this.delveRunNow.updatedTick !== run.updatedTick || this.delveRunFrom !== run) { this.delveRunNow = { ...run, marks: state.marks }; this.delveRunFrom = run; }
    return this.delveRunNow;
  }
  private delveRunFrom: RogueRun | null = null;
  /** Goes down; `chart` is the ground a chart in the hand shows, or ''. */
  startDelveRun(chart: string): Promise<void> { return this.reducer((connection) => connection.reducers.startDelveRun({ chart })); }
  useDelveFixture(fixture: number): Promise<void> { return this.reducer((connection) => connection.reducers.useDelveFixture({ fixture })); }
  startRogueRun(): Promise<void> {
    return this.reducer((connection) => connection.reducers.startRogueRun({}));
  }
  chooseRogueReward(slot: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.chooseRogueReward({ slot }));
  }
  skipRogueReward(): Promise<void> {
    return this.reducer((connection) => connection.reducers.skipRogueReward({}));
  }
  chooseRogueDoor(slot: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.chooseRogueDoor({ slot }));
  }
  abandonRogueRun(): Promise<void> {
    return this.reducer((connection) => connection.reducers.abandonRogueRun({}));
  }
  activateOutdoorEncounter(encounterId:string):Promise<void>{return this.reducer(connection=>connection.reducers.activateOutdoorEncounter({encounterId}));}
  interactNpc(npcId: bigint): Promise<void> { return this.reducer((connection) => connection.reducers.interactNpc({ npcId })); }
  requestTrade(target: Identity): Promise<void> {
    return this.reducer((connection) => connection.reducers.requestTrade({ target }));
  }
  acceptTradeRequest(tradeId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.acceptTradeRequest({ tradeId }));
  }
  declineTrade(tradeId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.declineTrade({ tradeId }));
  }
  cancelTrade(tradeId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.cancelTrade({ tradeId }));
  }
  /** Offers a stack from a carried cell: the container and its u32 index, never a global slot. */
  setTradeOfferItem(tradeId: string, cell: { readonly container: string; readonly index: number }, tradeSlot: number, quantity: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.setTradeOfferItem({
      tradeId, inventoryContainer: cell.container, inventoryIndex: cell.index, tradeSlot, quantity,
    }));
  }
  removeTradeOfferItem(tradeId: string, tradeSlot: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.removeTradeOfferItem({ tradeId, tradeSlot }));
  }
  setTradeOfferBronze(tradeId: string, amount: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.setTradeOfferBronze({ tradeId, amount }));
  }
  setTradeAccepted(tradeId: string, accepted: boolean, revision: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.setTradeAccepted({ tradeId, accepted, revision }));
  }
  chooseDialogueOption(choiceId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.chooseDialogueOption({ choiceId }));
  }
  enterFarm(spaceId: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.enterFarm({ spaceId }));
  }
  pickupQuestWorldItem(itemId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.pickupQuestWorldItem({ itemId }));
  }
  setQuestPinned(questId: string, pinned: boolean): Promise<void> {
    return this.reducer((connection) => connection.reducers.setQuestPinned({ questId, pinned }));
  }
  abandonQuest(questId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.abandonQuest({ questId }));
  }
  answerScene(step: number, answer: string): Promise<void> { return this.reducer((connection) => connection.reducers.answerScene({ step, answer })); }
  lookAtScene(): Promise<void> { return this.reducer((connection) => connection.reducers.lookAtScene({})); }
  skipScene(): Promise<void> { return this.reducer((connection) => connection.reducers.skipScene({})); }
  takeTimeInScene(step: number): Promise<void> { return this.reducer((connection) => connection.reducers.takeTimeInScene({ step })); }
  playTestScene(): Promise<void> { return this.reducer((connection) => connection.reducers.playTestScene({})); }
  closeNpcDialogue(): Promise<void> { return this.reducer((connection) => connection.reducers.closeNpcDialogue({})); }
  buyMerchantItem(itemKind: string, quantity: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.buyMerchantItem({ itemKind, quantity }));
  }
  buyMerchantCart(lines: readonly MerchantCartLine[]): Promise<void> {
    return this.reducer((connection) => connection.reducers.buyMerchantCart({
      itemKinds: lines.map((line) => line.itemKind),
      quantities: lines.map((line) => line.quantity),
    }));
  }
  sellMerchantItem(itemKind: string, quantity: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.sellMerchantItem({ itemKind, quantity }));
  }
  payUnionDues(periods: number): Promise<void> { return this.reducer((connection) => connection.reducers.payUnionDues({ periods })); }
  leaveGuild(guildId: string): Promise<void> { return this.reducer((connection) => connection.reducers.leaveGuild({ guildId })); }

  sellMerchantCart(lines: readonly MerchantCartLine[]): Promise<void> {
    return this.reducer((connection) => connection.reducers.sellMerchantCart({
      itemKinds: lines.map((line) => line.itemKind),
      quantities: lines.map((line) => line.quantity),
    }));
  }
  harvestCropTile(tileX: number, tileY: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.harvestCropTile({ tileX, tileY }));
  }
  placeHomesteadBuildable(itemKind: string, tileX: number, tileY: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.placeHomesteadBuildable({ itemKind, tileX, tileY }));
  }
  buildFarmStair({ kind, climb, tileX, tileY }: Pick<FarmStair, 'kind' | 'climb' | 'tileX' | 'tileY'>): Promise<void> {
    return this.reducer((connection) => connection.reducers.buildFarmStair({ kind, climb, tileX, tileY }));
  }

  removeFarmStair(stairId: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.removeFarmStair({ stairId }));
  }

  removeHomesteadBuildable(placeableId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.removeHomesteadBuildable({ placeableId }));
  }
  placeHearthFurniture(itemKind: string, tileX: number, tileY: number, supportId?: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.placeHearthFurniture({ itemKind, tileX, tileY, supportId }));
  }
  moveHearthFurniture(placeableId: bigint, tileX: number, tileY: number, expectedRevision: bigint, supportId?: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.moveHearthFurniture({ placeableId, tileX, tileY, supportId, expectedRevision }));
  }
  sitHearthFurniture(placeableId: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.sitHearthFurniture({placeableId}));
  }
  standHearthFurniture(): Promise<void> {
    return this.reducer(connection => connection.reducers.standHearthFurniture({}));
  }
  pickupHearthFurniture(placeableId: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.pickupHearthFurniture({ placeableId }));
  }
  editResidenceArchitecture(expectedRevision: bigint, edits: readonly import('@orchard/sim').HearthArchitectureEdit[]): Promise<void> {
    return this.reducer((connection) => connection.reducers.editResidenceArchitecture({expectedRevision, editsJson: JSON.stringify(edits)}));
  }

  purchaseResidenceExpansion(expectedRank: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.purchaseResidenceExpansion({expectedRank}));
  }

  purchaseHomesteadUpgrade(upgradeKind: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.purchaseHomesteadUpgrade({ upgradeKind }));
  }
  setHomesteadMemberRole(identity: Identity, role: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.setHomesteadMemberRole({ identity, role }));
  }
  removeHomesteadMember(identity: Identity, kick: boolean): Promise<void> {
    return this.reducer((connection) => connection.reducers.removeHomesteadMember({ identity, kick }));
  }
  dropSelected(): Promise<void> { return this.reducer((c) => c.reducers.dropSelected({})); }
  get shipment() { return this.connection?.db.ownShipment.iter().next().value ?? null; }
  shipFreight(action: string, expectedLot: string): Promise<void> {
    return this.reducer(c => c.reducers.shipFreight({action, expectedLot}));
  }
  get willowCart() { return this.connection?.db.willowCart.id.find(0) ?? null; }
  donateWillowApples(): Promise<void> { return this.reducer(c => c.reducers.donateWillowApples({})); }
  pickupWorldItem(itemId: bigint): Promise<void> { return this.reducer((c) => c.reducers.pickupWorldItem({ itemId })); }
  pickupEmbeddedArrow(projectileId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.pickupEmbeddedArrow({ projectileId }));
  }
  /** The local player's animals: those following now, and those already gathered from. Both views hold a few rows. */
  get animalFriends() { return this.connection?.db.ownAnimalFriends.iter() ?? []; }
  get animalProduce() { return this.connection?.db.ownAnimalProduce.iter() ?? []; }
  treadGrapes(tubId: bigint): Promise<void> { return this.reducer((c) => c.reducers.treadGrapes({ tubId })); }
  gatherHoneycomb(kept: boolean, id: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.gatherHoneycomb({ kept, id }));
  }
  tendAnimal(npcId: bigint): Promise<void> { return this.reducer((connection) => connection.reducers.tendAnimal({ npcId })); }
  gatherWorldResource(resourceId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.gatherWorldResource({ resourceId }));
  }
  interactHorse(horseId: bigint): Promise<void> { return this.interactEntity('npc', horseId, 'use'); }
  jumpHorse(): Promise<void> { return this.reducer((c) => c.reducers.jumpHorse({})); }
  coverBed(tileX: number, tileY: number): Promise<void> { return this.reducer((c) => c.reducers.coverBed({ tileX, tileY })); }
  tendFruitTree(resourceId: bigint): Promise<void> { return this.reducer((c) => c.reducers.tendFruitTree({ resourceId })); }
  /** What was done for a fruit tree on a farm, or undefined. */
  farmAnimal(npcId: bigint) { return this.gameplayReady ? this.connection?.db.farmAnimal.npcId.find(npcId) ?? undefined : undefined; }
  get marketStalls() {
    const till = [...this.connection?.db.ownMarketTill.iter() ?? []][0];
    return [...this.connection?.db.marketStall.iter() ?? []].map((row) => ({ ...row, takenBronze: till?.owner.isEqual(row.owner) === true ? till.takenBronze : 0n }));
  }
  get marketGoods() { return this.connection?.db.marketGood.iter() ?? []; }
  rentMarketStall(days: number): Promise<void> { return this.reducer((c) => c.reducers.rentMarketStall({ days })); }
  layOutMarketGood(good: { readonly inventoryContainer: string; readonly inventoryIndex: number; readonly itemKind: string; readonly quantity: number; readonly priceBronze: bigint }): Promise<void> { return this.reducer((c) => c.reducers.layOutMarketGood(good)); }
  takeMarketGood(id: bigint): Promise<void> { return this.reducer((c) => c.reducers.takeMarketGood({ id })); }
  buyMarketGood(id: bigint, quantity: number, priceBronze: bigint): Promise<void> { return this.reducer((c) => c.reducers.buyMarketGood({ id, quantity, priceBronze })); }
  get farmVisits() { return this.connection?.db.ownFarmVisits.iter() ?? []; }
  knockAtHomestead(spaceId: number): Promise<void> { return this.reducer((c) => c.reducers.knockAtHomestead({ spaceId })); }
  answerFarmVisitor(visitor: Identity, answer: string): Promise<void> { return this.reducer((c) => c.reducers.answerFarmVisitor({ visitor, answer })); }
  chooseFarmVisitors(way: string): Promise<void> { return this.reducer((c) => c.reducers.chooseFarmVisitors({ way })); }
  farmhands(spaceId: number) {
    const tables = this.gameplayReady ? this.connection?.db : undefined;
    return tables === undefined ? [] : shownFarmhands([...tables.farmhand.iter()].filter((row) => row.spaceId === spaceId), tables.ownFarmhands.iter());
  }
  farmAnimals(spaceId: number) { return this.gameplayReady ? [...this.connection?.db.farmAnimal.iter() ?? []].filter((row) => row.spaceId === spaceId) : []; }
  houseFarmAnimal(placeableId: bigint): Promise<void> { return this.reducer((c) => c.reducers.houseFarmAnimal({ placeableId })); }
  careForFarmAnimal(npcId: bigint): Promise<void> { return this.reducer((c) => c.reducers.careForFarmAnimal({ npcId })); }
  gatherEggs(nestId: bigint): Promise<void> { return this.reducer((c) => c.reducers.gatherEggs({ nestId })); }
  fillFeeder(placeableId: bigint): Promise<void> { return this.reducer((c) => c.reducers.fillFeeder({ placeableId })); }
  giveFarmhandWork(hutId: bigint, job: string): Promise<void> { return this.reducer((c) => c.reducers.giveFarmhandWork({ hutId, job })); }
  payFarmhand(hutId: bigint): Promise<void> { return this.reducer((c) => c.reducers.payFarmhand({ hutId })); }
  plantCare(resourceId: bigint) { return this.gameplayReady ? this.connection?.db.plantCare.resourceId.find(resourceId) : undefined; }
  /** The ropes on the walls near here. */
  climbingRopes() { return this.gameplayReady && this.connection ? roomRows(this.connection).climbingRope.iter() : []; }
  /** Pebbles thrown near here in the last minute. */
  nearLures() { return this.gameplayReady ? this.connection?.db.nearLures.iter() ?? [] : []; }
  throwLure(aim: { readonly x: number; readonly y: number }): Promise<void> { return this.reducer((c) => c.reducers.throwLure({ x: aim.x, y: aim.y })); }
  ownLocalStanding() { return this.gameplayReady ? [...this.connection?.db.ownLocalStanding.iter() ?? []] : []; }
  ownTownLaw() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownTownLaw.iter() ?? []) return row; return undefined; }
  ownPrivateAreas() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownPrivateAreas.iter() ?? []) return row; return undefined; }
  /** Furniture for sale at the shop one is talking to. */
  shopShelf() { return this.gameplayReady ? [...this.connection?.db.ownShopShelf.iter() ?? []] : []; }
  ownNightShop() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownNightShop.iter() ?? []) return row; return undefined; }
  callForShopkeeper(npcId: bigint): Promise<void> { return this.reducer((c) => c.reducers.callForShopkeeper({ npcId })); }
  nearDarts() { return this.gameplayReady ? this.connection?.db.nearDarts.iter() ?? [] : []; }
  ownTownLock() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownTownLock.iter() ?? []) return row; return undefined; }
  /** The chest one strikes at, and its cracks. */
  ownLockCrack() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownLockCrack.iter() ?? []) return row; return undefined; }
  strikeLock(lock: string): Promise<void> { return this.reducer((c) => c.reducers.strikeLock({ lock })); }
  beginTownLock(lock: string): Promise<void> { return this.reducer((c) => c.reducers.beginTownLock({ lock })); }
  setTownPin(heldMs: number): Promise<void> { return this.reducer((c) => c.reducers.setTownPin({ heldMs })); }
  useQuietTool(npcId: bigint, item: string): Promise<void> { return this.reducer((c) => c.reducers.useQuietTool({ npcId, item })); }
  dragSleeper(npcId: bigint): Promise<void> { return this.reducer((c) => c.reducers.dragSleeper({ npcId })); }
  letGoOfSleeper(): Promise<void> { return this.reducer((c) => c.reducers.letGoOfSleeper({})); }
  easeTownLock(): Promise<void> { return this.reducer((c) => c.reducers.easeTownLock({})); }
  askForTownGood(good: string): Promise<void> { return this.reducer((c) => c.reducers.askForTownGood({ good })); }
  takeTableFood(good: string, eat: boolean): Promise<void> { return this.reducer((c) => c.reducers.takeTableFood({ good, eat })); }
  takeTownGood(good: string): Promise<void> { return this.reducer((c) => c.reducers.takeTownGood({ good })); }
  letGoOfTownGood(): Promise<void> { return this.reducer((c) => c.reducers.letGoOfTownGood({})); }
  putTownGoodBack(good: string): Promise<void> { return this.reducer((c) => c.reducers.putTownGoodBack({ good })); }
  settleWithTownGuard(way: string): Promise<void> { return this.reducer((c) => c.reducers.settleWithTownGuard({ way })); }
  sellTownGood(good: string): Promise<void> { return this.reducer((c) => c.reducers.sellTownGood({ good })); }
  clearTownGood(good: string): Promise<void> { return this.reducer((c) => c.reducers.clearTownGood({ good })); }
  hangClimbingRope(): Promise<void> { return this.reducer((c) => c.reducers.hangClimbingRope({})); }
  dyeClothes(slot: string, part: string, dye: string): Promise<void> { return this.reducer((c) => c.reducers.dyeClothes({ slot, part, dye })); }
  climbClimbingRope(rope: bigint): Promise<void> { return this.reducer((c) => c.reducers.climbClimbingRope({ rope })); }
  takeClimbingRope(rope: bigint): Promise<void> { return this.reducer((c) => c.reducers.takeClimbingRope({ rope })); }
  get campPitched(): boolean { return this.connection?.db.ownIslandCamp.iter().next().done === false; }
  get hasCamped(): boolean { return (this.connection?.db.ownCampHistory.iter().next().done === false); }
  changeIslandCamp(site: { tileX: number; tileY: number } | null): Promise<void> {
    return this.reducer(c => c.reducers.changeIslandCamp({ pack: !site, tileX: site?.tileX ?? 0, tileY: site?.tileY ?? 0 }));
  }
  sendChatMessage(channelId: bigint, body: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.sendChatMessage({ channelId, body }));
  }
  sendWhisper(recipient: Identity, body: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.sendWhisper({ recipient, body }));
  }
  sendWorldSpeech(kind: 'say' | 'shout', body: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.sendWorldSpeech({ kind, body }));
  }
  createChatChannel(displayName: string, kind: 'custom' | 'group'): Promise<void> {
    return this.reducer((connection) => connection.reducers.createChatChannel({ displayName, kind }));
  }
  joinChatChannel(channelId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.joinChatChannel({ channelId }));
  }
  leaveChatChannel(channelId: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.leaveChatChannel({ channelId }));
  }
  inviteChatMember(channelId: bigint, identity: Identity): Promise<void> {
    return this.reducer((connection) => connection.reducers.inviteChatMember({ channelId, identity }));
  }
  setCharacterName(displayName: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.setDisplayName({ displayName }));
  }
  setAppearance(appearance: PlayerAppearanceSelection): Promise<void> {
    return this.reducer((connection) => connection.reducers.setAppearance(appearance));
  }
  prioritizeEquipmentSkill(nodeId:string):Promise<void> {
    return this.reducer(connection=>connection.reducers.prioritizeEquipmentSkill({nodeId}));
  }
  purchaseSkillNode(nodeId: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.purchaseSkillNode({ nodeId }));
  }
  resetSkillTree(track: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.resetSkillTree({ track }));
  }
  /** How many real minutes a day lasts from now on, for everybody. */
  setWorldDayMinutes(dayMinutes: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.setWorldDayMinutes({ dayMinutes }));
  }

  setWorldTime(calendarTick: bigint): Promise<void> {
    return this.reducer((connection) => connection.reducers.setWorldTime({ calendarTick }));
  }
  setWorldWeather(weatherMode: WeatherMode): Promise<void> {
    return this.reducer((connection) => connection.reducers.setWorldWeather({ weatherMode }));
  }
  setWorldWindDirection(direction: WindDirectionMode): Promise<void> {
    return this.reducer((connection) => connection.reducers.setWorldWindDirection({ direction }));
  }
  setMessageOfDay(body: string): Promise<void> {
    return this.reducer((connection) => connection.reducers.setMessageOfDay({ body }));
  }
  feelWall(): Promise<void> { return this.reducer((connection) => connection.reducers.feelWall({})); }
  usePortal(portalId: number): Promise<void> {
    return this.reducer((connection) => connection.reducers.usePortal({ portalId }));
  }
  magicCasts() {
    return this.gameplayReady && this.connection ? roomRows(this.connection).magicCast.iter() : [];
  }
  /** Casts that ended since they were asked for last. */
  passedCasts() {
    return this.passedMagicCasts.take();
  }
  peekPassedCasts() {
    return this.passedMagicCasts.peek();
  }
  spellStates() {
    return this.gameplayReady && this.connection ? roomRows(this.connection).spellState.iter() : [];
  }

  /** The character's known spells: hotbar slot and cooldown. */
  ownSpells() {
    return this.gameplayReady ? this.connection?.db.ownSpells.iter() ?? [] : [];
  }

  /** Casts left in the ingredient opened for a spell. */
  ownSpellCasts(): ReadonlyMap<string, number> {
    return new Map(this.gameplayReady && this.connection ? [...this.connection.db.ownSpellCasts.iter()].map(row => [row.spell, row.castsLeft] as const) : []);
  }

  setSpellSlot(spell: string, slot: number): Promise<void> {
    return this.reducer(connection => connection.reducers.setSpellSlot({ spell, slot }));
  }

  castSpellAt(args: import('@orchard/world-bindings/types/reducers').CastSpellAtParams) {
    return this.reducer(connection => connection.reducers.castSpellAt(args));
  }

  // ---- grimoire & spell pages ----
  ownGrimoire() {
    if (!this.gameplayReady) return undefined;
    for (const row of this.connection?.db.ownGrimoire.iter() ?? []) return row;
    return undefined;
  }
  ownBookbindingJobs() {
    return this.gameplayReady ? [...(this.connection?.db.ownBookbindingJobs.iter() ?? [])] : [];
  }
  ownNearbySpellPages() {
    return this.gameplayReady ? [...(this.connection?.db.ownNearbySpellPages.iter() ?? [])] : [];
  }
  claimSpellPage(trailSlug: string, spotId: string): Promise<void> {
    return this.reducer(connection => connection.reducers.claimSpellPage({ trailSlug, spotId }));
  }
  unsealSpellPage(trailSlug: string, pageNumber: number): Promise<void> {
    return this.reducer(connection => connection.reducers.unsealSpellPage({ trailSlug, pageNumber }));
  }
  setFollowedSpellTrail(trailSlug: string): Promise<void> {
    return this.reducer(connection => connection.reducers.setFollowedSpellTrail({ trailSlug }));
  }
  startPageMend(placeableId: bigint, trailSlug: string, pageNumber: number): Promise<void> {
    return this.reducer(connection => connection.reducers.startPageMend({ placeableId, trailSlug, pageNumber }));
  }
  startChapterBind(placeableId: bigint, trailSlug: string): Promise<void> {
    return this.reducer(connection => connection.reducers.startChapterBind({ placeableId, trailSlug }));
  }
  cancelBookbindingJob(placeableId: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.cancelBookbindingJob({ placeableId }));
  }
  collectBookbindingJob(placeableId: bigint): Promise<void> {
    return this.reducer(connection => connection.reducers.collectBookbindingJob({ placeableId }));
  }

  // ---- travel magic ----
  /** What this character has woken, and when it may travel again. */
  ownTravel() { if (!this.gameplayReady) return undefined; for (const row of this.connection?.db.ownTravel.iter() ?? []) return row; return undefined; }
  travelCasts() { return this.gameplayReady && this.connection ? roomRows(this.connection).travelCast.iter() : []; }
  travelPassages() { return this.gameplayReady && this.connection ? roomRows(this.connection).travelPassage.iter() : []; }
  /** The ends of doors of light near here. */
  travelPortals() { return this.gameplayReady ? this.connection?.db.travelPortal.iter() ?? [] : []; }
  enterPortal(portal: bigint): Promise<void> { return this.reducer(connection => connection.reducers.enterPortal({ portal })); }
  tendMemoryStone(stone: string, container: string, index: number, wipe: boolean): Promise<void> { return this.reducer(connection => connection.reducers.tendMemoryStone({ stone, container, index, wipe })); }
  touchLodestone(stone: string, to: string): Promise<void> { return this.reducer(connection => connection.reducers.touchLodestone({ stone, to })); }
  leaveLodestone(): Promise<void> { return this.reducer(connection => connection.reducers.leaveLodestone({})); }
  travelLandReady(cast: bigint): Promise<void> { return this.reducer(connection => connection.reducers.travelLandReady({ cast })); }
  prefetchLand(tileX: number, tileY: number): Promise<void> { return this.chunkRuntime?.prefetch(tileX, tileY) ?? Promise.resolve(); }
  /** The sea beyond the line one sails towards; false until its publication is known. */
  prefetchSea(spaceId: number, tileX: number, tileY: number): boolean { return this.connection !== null && this.chunkRuntime?.prefetchBeyond(this.connection, spaceId, tileX, tileY) === true; }

  // ---- spyglass ----
  /** Everybody near who looks through a glass, oneself among them. */
  spyglassLooks() { return this.gameplayReady && this.connection ? roomRows(this.connection).spyglassLook.iter() : []; }
  ownSpyglassLook() { return this.gameplayReady && this.identity !== null && this.connection ? roomRows(this.connection).spyglassLook.identity.find(this.identity) : null; }
  lookThroughSpyglass(way: number): Promise<void> { return this.reducer(connection => connection.reducers.lookThroughSpyglass({ way })); }
  lowerSpyglass(): Promise<void> { return this.reducer(connection => connection.reducers.lowerSpyglass({})); }
  /** The window of the glass goes where the world's own row says that one looks. */
  private followSpyglass(connection: DbConnection): void {
    const position = this.ownPosition(), look = this.identity === null ? null : roomRows(connection).spyglassLook.identity.find(this.identity) ?? null;
    const size = clientSpaceDefinition(this.content.state.registry, position?.spaceId ?? TOPSIDE_SPACE_ID, undefined)?.sizeTiles ?? SURVIVAL_WORLD_SIZE;
    this.spyglassWindow.follow(look === null || position === null || !this.publishedGround(position.spaceId) ? null
      : spyglassViewTile(Math.floor(position.x / TILE_SIZE_FIXED), Math.floor(position.y / TILE_SIZE_FIXED), look.way, size), size, position?.spaceId);
  }

  private reducer(call: (connection: DbConnection) => Promise<unknown>): Promise<void> {
    const connection = this.connection;
    if (!this.gameplayReady || connection === null) return Promise.reject(new Error('not_connected'));
    return this.call(() => {
      if (!this.currentConnection(connection) || !this.gameplayReady) throw new Error('not_connected');
      return call(connection);
    }).then(() => {
      if (!this.currentConnection(connection)) throw new Error('connection_changed');
    });
  }
  private appendOperationalChatNotices(kind: 'last' | 'baltop', bodies: readonly string[]): void {
    const issuedAtMicros = BigInt(Date.now()) * 1_000n;
    for (const [index, body] of bodies.entries()) {
      const id = this.nextOperationalChatNoticeId++;
      this.operationalChatNotices.set(id, { id, kind, body, issuedAtMicros: issuedAtMicros + BigInt(index) });
    }
    while (this.operationalChatNotices.size > 50) {
      const oldest = this.operationalChatNotices.toArray()[0]?.id;
      if (oldest === undefined) break;
      this.operationalChatNotices.delete(oldest);
    }
    this.onChanged();
  }
  private call<T>(call: () => Promise<T>): Promise<T> {
    const connection = this.connection;
    return this.latency.outgoing(() => {
      if (connection === null || !this.currentConnection(connection)) throw new Error('connection_changed');
      return call();
    }).then((result) => {
      if (connection === null || !this.currentConnection(connection)) throw new Error('connection_changed');
      return result;
    });
  }
  private sendDesiredDirection(): void {
    const connection = this.connection;
    if (!this.connected || !this.inputReady || connection === null) return;
    this.sequence += 1n; this.inputRefreshAge = 0;
    const command = this.prediction.recordSend(
      this.sequence, this.desiredDirection, this.desiredSprinting,
    ), low = this.desiredLow;
    if (command.direction === 'idle') this.lastIdleSequence = command.sequence;
    this.sentAt.set(command.sequence, performance.now());
    if (this.sentAt.size > RTT_SAMPLE_CAPACITY) {
      const oldest = this.sentAt.keys().next().value as bigint | undefined;
      if (oldest !== undefined) this.sentAt.delete(oldest);
    }
    void this.call(() => {
      if (!this.currentConnection(connection)) throw new Error('not_connected');
      return connection.reducers.setMovement({
      direction: command.direction,
      sequence: command.sequence,
      clientTick: command.clientTick,
      sprinting: command.sprinting,
      low,
      });
    })
      .then(() => { if (this.currentConnection(connection)) this.persistentInputError = null; })
      .catch((error: unknown) => {
        if (!this.currentConnection(connection)) return;
        this.persistentInputError = error instanceof Error ? error.message : String(error); this.onChanged();
        if (this.retryArmed) {
          this.retryArmed = false;
          this.sendDesiredDirection();
        }
      });
  }
  private displayName(): string {
    const cleaned = this.slot.replace(/[^A-Za-z0-9 '-]/g, '').trim();
    return cleaned.length >= 3 ? cleaned.slice(0, 20) : 'Farmer One';
  }

  private hasTimeState(connection: DbConnection): boolean {
    return connection.db.worldClock.id.find(0) !== null
      && connection.db.worldEnvironment.id.find(0) !== null;
  }

  private scheduleTimeStateRecovery(connection: DbConnection, identity: Identity): void {
    if (!this.currentConnection(connection) || !this.connected || this.timeSubscriptionPending || this.timeRecoveryTimer !== null) return;
    this.timeRecoveryTimer = window.setTimeout(() => {
      if (!this.currentConnection(connection)) return;
      this.timeRecoveryTimer = null;
      if (!this.hasTimeState(connection)) this.subscribeTimeState(connection, identity, true);
    }, 50);
  }

  /** The environment of the world with the lengths its days have had, so that whoever reads the calendar has both. */
  private readEnvironment(connection: DbConnection, row = connection.db.worldEnvironment.id.find(0)): void {
    const paces = [...connection.db.calendarPace.iter()].sort((one, two) => one.atTick < two.atTick ? -1 : 1);
    this.environment = row === null ? null : paces.length === 0 ? row : { ...row, paces };
  }

  private subscribeTimeState(connection: DbConnection, identity: Identity, recovery = false): void {
    if (!this.currentConnection(connection) || this.timeSubscriptionPending) return;
    this.timeSubscriptionPending = true;
    const handle = connection.subscriptionBuilder().onApplied(() => {
      if (!this.currentConnection(connection)) return;
      this.timeSubscriptionPending = false;
      this.clock = connection.db.worldClock.id.find(0);
      this.readEnvironment(connection);
      if (!this.hasTimeState(connection)) {
        this.scheduleTimeStateRecovery(connection, identity);
        return;
      }
      if (!this.globalBootstrapComplete) {
        this.globalBootstrapComplete = true;
        this.subscribeGlobals(connection, identity);
      }
      this.onChanged();
    }).onError(() => { if (!this.currentConnection(connection)) return;
      this.timeSubscriptionPending = false;
      this.scheduleTimeStateRecovery(connection, identity);
    }).subscribe([tables.worldClock, tables.worldEnvironment, tables.calendarPace]);
    if (recovery) this.timeRecoverySubscriptions.push(handle);
    else this.timeSubscription = handle;
  }

  private subscribeGlobals(connection: DbConnection, identity: Identity): void {
    const onlineProfiles = tables.playerPublic.where((row) => row.online.eq(true));
    const onlineAppearances = onlineProfiles.rightSemijoin(
      tables.playerAppearance,
      (profile, appearance) => profile.identity.eq(appearance.identity),
    );
    const queries = [
      onlineProfiles,
      onlineAppearances,
      tables.worldWind,
      tables.worldSeed,
      tables.worldMerchant,
      tables.contentHead.where((row) => row.packId.eq('live')),
    ];
    this.globalSubscriptionQueryCount = queries.length + 2;
    this.globalSubscription = connection.subscriptionBuilder().onApplied(() => {
      if (!this.currentConnection(connection)) return;
      // Everything after this reads the content, so a browser that does not hold it gets the rows first.
      const head = connection.db.contentHead.packId.find('live') as ContentHead | null;
      const missing = head !== null && this.content.needsRows(head);
      if (missing) this.subscribeContentRows(connection, () => this.subscribeSelf(connection, identity));
      this.hydrateGlobals(connection);
      if (!missing) this.subscribeSelf(connection, identity);
    }).onError(() => { if (!this.currentConnection(connection)) return;
      this.recovery.fail(this.connectionGeneration, 'global_subscription_failed');
    }).subscribe(queries);
  }
  /** The content as rows, over two megabytes. The head says which content is live, and nearly every browser holds that one
   * already: in the game's own files or in its store. The rows are asked for when it does not, and when somebody goes to edit
   * them: all that the world says after them has to wait for them, the land of an arrival too. */
  private subscribeContentRows(connection: DbConnection, next?: () => void): void {
    if (this.contentRows !== 'none') return;
    this.contentRows = 'asked';
    this.contentRowSubscription = connection.subscriptionBuilder().onApplied(() => {
      if (!this.currentConnection(connection)) return;
      this.contentRows = 'here';
      this.incoming(connection, () => {
        if (!this.currentConnection(connection)) return;
        this.refreshContent(connection);
        this.maybeGameplayReady(connection); this.onChanged();
        this.contentRowsSettled();
      });
      next?.();
    }).onError(() => { if (!this.currentConnection(connection)) return;
      this.recovery.fail(this.connectionGeneration, 'content_subscription_failed');
    }).subscribe([tables.runtimeContentDefinitions]);
  }
  /** The tools that write content read its rows from the connection. Null: they are here. Else they are on their way,
   * and it resolves when they are here or the connection is gone. */
  readonly contentRowsArrival = (): Promise<void> | null => {
    if (this.contentRows === 'here' || this.connection === null) return null;
    this.subscribeContentRows(this.connection);
    return new Promise(resolve => { this.contentRowWaiters.push(resolve); });
  };
  private contentRowsSettled(): void { for (const resolve of this.contentRowWaiters.splice(0)) resolve(); }
  private subscribeSelf(connection: DbConnection, identity: Identity): void {
    const queries = [
      tables.playerPosition.where((row) => row.identity.eq(identity)),
      tables.ownPlayerPrediction,
      tables.ownSurvival,
      tables.ownCookingJob,
      tables.ownFishingCast,
      tables.ownStats,
      tables.ownWallet,
      tables.ownTradeSession,
      tables.ownTradeOffers,
      tables.ownEffects,
      tables.ownShopHunger,
      tables.ownShopSpared,
      tables.ownRogueRun,
      tables.ownDelveState,
      tables.ownRogueRoomExits,
      tables.ownRogueRewardOffers,
      tables.ownRogueRunUpgrades,
      tables.ownDelveRecord,
      tables.delveWins,
      tables.ownPlayerContainerCells,
      tables.ownKnownRecipes,
      tables.ownUntoldRecipes,
      tables.ownAnimalFriends,
      tables.ownFarmVisits,
      tables.ownFarmhands,
      tables.marketStall,
      tables.ownMarketTill,
      tables.marketGood,
      tables.ownPlayerIndustry,
      tables.ownHotWork,
      tables.ownBenchWork,
      tables.ownAlchemy,
      tables.ownAnimalProduce,
      tables.ownInventoryCursor,
      tables.activeRailway,tables.visitedWorkshop,tables.visitedMachine,tables.ownActiveHearthStash,tables.ownInnBoard,tables.ownVillageOrders,tables.ownBoardOrders,tables.villageWork,tables.villageThanks,tables.ownVillageGift,tables.ownParcels,tables.ownLetters,tables.ownMailChoice,tables.ownShutOut,tables.ownFishRecords,tables.fishBest,tables.ownRest,tables.ownTreasureSpot,tables.ownFriends,tables.ownParty,tables.ownPartyInvites,tables.ownShipHolds,tables.ownFilledContainerCells,tables.ownShipment,
      tables.ownActivePlaceable,
      tables.ownOpenPlaceableContainerCells,
      tables.ownOpenStationFire,
      tables.ownActiveDialogue,
      tables.ownPlayerQuests,
      tables.ownPlayerQuestBaselines,
      tables.ownPlayerQuestRuns,
      tables.ownQuestTalk,
      tables.ownShown,
      tables.ownScene,
      tables.ownPrivatePlaces,
      tables.roomPlayerPosition, tables.roomPlayerJumpState, tables.roomWorldItem,
      tables.roomWorldProjectile, tables.roomWorldPlaceable, tables.roomWorldChest,
      tables.roomWorldCombatTarget, tables.roomWorldNpc, tables.roomMagicCast,
      tables.roomSpellState, tables.roomTravelCast, tables.roomTravelPassage,
      tables.roomSpyglassLook, tables.roomClimbingRope, tables.roomWorldCampfireState,
      tables.ownForestPaths,
      tables.ownRoomsSeen,
      tables.ownLocalStanding, tables.ownTownLaw,
      tables.nearDarts,
      tables.ownTownLock,
      tables.ownLockCrack,
      tables.ownPrivateAreas,
      tables.ownNightShop,
      tables.ownShopShelf,
      tables.ownSeaKnown,
      tables.shipOutfit,
      tables.seaDrift,
      tables.seaHunt,
      tables.passageRider,
      tables.ownGuilds,
      tables.ownIslandCamp, tables.ownCampHistory,
      tables.ownPlayerStatistics,
      tables.ownPlayerStatisticMilestones,
      tables.ownEquipmentPreferences,
      tables.ownCombatState,
      tables.ownSpells,
      tables.ownSpellCasts,
      tables.ownGrimoire,
      tables.ownBookbindingJobs,
      tables.ownNearbySpellPages,
      tables.ownTravel,
      tables.ownOutdoorRewards,
      tables.ownPlayerSkillTracks,
      tables.ownPlayerSkillNodes,
      tables.activeFarmSkillNodes,
      tables.ownQuestWorldItems,
      tables.ownPlayerThought,
      tables.ownCharacterProfile,
      tables.ownMembership,
      tables.ownCurrentHomestead,
      tables.ownCellarCave,
      tables.ownHomesteadUpgrades,
      tables.activeFarmUpgrades,
      tables.ownHomesteadMembers,
      tables.ownConnectionNotices,
      tables.ownSessionChatNotices,
      tables.ownChatChannels,
      tables.visibleChatMessages,
      tables.visibleWorldSpeech,
      tables.nearLures,
    ];
    this.selfSubscriptionQueryCount = queries.length;
    this.selfSubscription = connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => {
      if (!this.currentConnection(connection)) return;
      this.hydrateSelf(connection);
      const row = roomRows(connection).playerPosition.identity.find(identity);
      if (row === null) { this.error = 'self_position_missing'; this.onChanged(); return; }
      const lastProcessedSequence = this.predictionState?.lastProcessedSequence ?? 0n;
      this.sequence = lastProcessedSequence > this.sequence ? lastProcessedSequence : this.sequence;
      this.prediction.reset(lastProcessedSequence); this.selfHydrated = true;
      this.subscribeRegion(connection, row); this.maybeGameplayReady(connection); this.onChanged();
    })).onError(() => { if (!this.currentConnection(connection)) return; this.recovery.fail(this.connectionGeneration, 'self_subscription_failed'); })
      .subscribe(queries);
  }
  /** The island, or a land beside it: spaces whose ground comes in chunks and that are followed by sight. */
  private publishedGround(spaceId: number): boolean {
    const space = spaceId === TOPSIDE_SPACE_ID ? undefined : clientSpaceDefinition(this.content.state.registry, spaceId, undefined);
    return spaceId === TOPSIDE_SPACE_ID || (space !== undefined && hasPublishedGround(space));
  }
  private subscribeRegion(connection: DbConnection, position: PlayerPosition, force = false): void {
    if (!this.currentConnection(connection)) return;
    const chunkX = position.chunkX; const chunkY = position.chunkY;
    const spaceId = position.spaceId;
    const centerTiles = [
      Math.floor(position.x / TILE_SIZE_FIXED),
      Math.floor(position.y / TILE_SIZE_FIXED),
    ] as const;
    this.updateChunkRuntime(connection, position);
    if (this.publishedGround(spaceId)) {
      this.subscribeTopsideRegion(connection, position, centerTiles, force);
      return;
    }
    this.clearTopsideSubscriptions();
    const radius = this.viewRadius;
    const definition = clientSpaceDefinition(
      this.content.state.registry,
      spaceId,
      this.rogueRun?.spaceId === spaceId
        ? this.delveRun()
        : instanceSpaceRowFor(spaceId, this.homesteads),
    );
    const discoveryRadii = resourceDiscoveryRadii(runtimeResourcePerception(
      this.content.state.registry,
      Object.fromEntries([...this.skillNodes].map((row) => [row.nodeId, row.rank])),
    ));
    const definitionKey = `${spaceStreamingKey(definition)}:discovery:${discoveryRadii.ore}:${discoveryRadii.fishing}`;
    const regionKey = `${spaceId}:${chunkX},${chunkY},${radius.x},${radius.y}:${definitionKey}`;
    const activeRegionKey = `${this.subscribedSpaceId}:${this.region[0]},${this.region[1]},${this.subscribedRadius.x},${this.subscribedRadius.y}:${this.subscribedSpaceDefinitionKey}`;
    this.subscribeCellarExcavations(connection, spaceId, definition?.generator === 'cellar');
    if (this.pendingRegion !== null || (activeRegionKey === regionKey && this.regionSubscription !== null)) return;
    // On another floor of the same house the numbers of the tiles may be nearly the same.
    if (!force && this.regionSubscription !== null && this.subscribedSpaceId === spaceId
      && !outsideRegionCenterDeadband(this.subscribedCenterTiles, centerTiles[0], centerTiles[1])) return;
    this.pendingRegion = regionKey;
    const bounds = subscriptionChunkBounds(chunkX, chunkY, radius, definition?.sizeTiles ?? SURVIVAL_WORLD_SIZE);
    const positions = tables.playerPosition
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const playerJumps = tables.playerJumpState
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const resources = tables.worldResource
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const soil = tables.worldSoil
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const crops = tables.worldCrop
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    // The animals of the farm one is on: a few rows, all of them, because hens and nests belong together.
    const farmAnimals = tables.farmAnimal.where((row) => row.spaceId.eq(spaceId));
    const farmhands = tables.farmhand.where((row) => row.spaceId.eq(spaceId));
    // What was done for the fruit trees of a farm. The wild ones have none.
    const plantCare = tables.plantCare
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const worldItems = tables.worldItem
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const magicCasts = tables.magicCast
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    // They follow their bearers from chunk to chunk, and there are few of them.
    const spellStates = tables.spellState.where((row) => row.spaceId.eq(spaceId));
    // A cart that rolls writes its row every few ticks: only whoever is near hears of it.
    const horseCarts = [tables.horseCart
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY)), tables.horseTeam
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY))];
    const travelCasts = tables.travelCast
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const travelPassages = tables.travelPassage
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const travelPortals = tables.travelPortal
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const projectiles = tables.worldProjectile
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const combatTargets = tables.worldCombatTarget
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    // A wheel moves water far from where it stands, so a place that has one tells of all its things. They are few.
    const placed = tables.worldPlaceable.where((row) => row.spaceId.eq(spaceId));
    const placeables = roomPlanForSpace(this.content.state.registry, spaceId)?.plan.sluices !== undefined ? placed : placed
      .where((row) => row.chunkX.gte(bounds.minX))
      .where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY))
      .where((row) => row.chunkY.lte(bounds.maxY));
    const npcs = tables.worldNpc
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const wildlifeProfiles = tables.worldWildlifeProfile
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const rogueEnemyProfiles = tables.rogueEnemyProfile
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const enemyAttacks = tables.enemyAttack
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    // Guardians below the ground play abilities as well.
    const enemyFights = tables.enemyFight
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const enemyPatches = tables.enemyPatch
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const hives = tables.worldHive
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const surfaces = tables.worldSurface
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minX)).where((row) => row.chunkX.lte(bounds.maxX))
      .where((row) => row.chunkY.gte(bounds.minY)).where((row) => row.chunkY.lte(bounds.maxY));
    const portals = tables.spacePortal.where((row) => row.fromSpace.eq(spaceId));
    const minimumTileX = bounds.minX * SURVIVAL_CHUNK_TILES;
    const minimumTileY = bounds.minY * SURVIVAL_CHUNK_TILES;
    const maximumTileX = (bounds.maxX + 1) * SURVIVAL_CHUNK_TILES - 1;
    const maximumTileY = (bounds.maxY + 1) * SURVIVAL_CHUNK_TILES - 1;
    const campfires = tables.worldCampfireState
      .where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.tileX.gte(minimumTileX)).where((row) => row.tileX.lte(maximumTileX))
      .where((row) => row.tileY.gte(minimumTileY)).where((row) => row.tileY.lte(maximumTileY));
    const fishingCasts = tables.activeFishingCasts
      .where((row) => row.targetTileX.gte(minimumTileX)).where((row) => row.targetTileX.lte(maximumTileX))
      .where((row) => row.targetTileY.gte(minimumTileY)).where((row) => row.targetTileY.lte(maximumTileY));
    const rogueInstance = definition?.generator === 'roguelike';
    const discoveryQueries = resourceDiscoveryQueries(
      spaceId, chunkX, chunkY, definition?.sizeTiles ?? SURVIVAL_WORLD_SIZE,
      discoveryRadii, REGION_CENTER_DEADBAND_TILES,
      this.content.state.registry,
    );
    const coreQueries = rogueInstance
      ? [positions, playerJumps, projectiles, magicCasts, spellStates, travelPassages, npcs, rogueEnemyProfiles, enemyAttacks, enemyFights, enemyPatches, ...discoveryQueries]
      : [
          positions, playerJumps, ...horseCarts, resources, soil, crops, plantCare, farmAnimals, farmhands, worldItems, projectiles, magicCasts, spellStates, travelCasts, travelPassages, travelPortals, combatTargets,
          placeables, npcs, wildlifeProfiles, enemyAttacks, hives, surfaces, ...discoveryQueries,
          ...(definition?.generator === 'homestead' ? [tables.farmPlot.where((row) => row.spaceId.eq(spaceId)), tables.farmStair.where((row) => row.spaceId.eq(spaceId))] : []),
        ];
    const auxiliaryQueries = rogueInstance ? [] : [portals, campfires, fishingCasts];
    // Seen from a farm on the land of the island.
    const nextDoor = definition?.sizeTiles === FARM_SPACE_SIZE_TILES && definition.homesteadSite !== undefined ? farmsNextDoorQueries(definition.homesteadSite) : [];
    const queryCount = regionSubscriptionQueryCount(bounds, spaceId, definition?.generator) + discoveryQueries.length + nextDoor.length;
    this.pendingRegionQueryCount = queryCount;
    const previous = this.regionSubscription;
    const previousAuxiliary = this.regionAuxiliarySubscription;
    const nextAuxiliary = auxiliaryQueries.length === 0 ? null
      : connection.subscriptionBuilder().onError((context) => {
      if (!this.currentConnection(connection)) return;
          console.warn('[orchard] Regional metadata subscription failed; core world streaming remains active', context.event);
        }).subscribe([...auxiliaryQueries, ...nextDoor]);
    this.regionAuxiliarySubscription = nextAuxiliary;
    let nextCore: SubscriptionHandle | null = null;
    nextCore = connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => {
      if (!this.currentConnection(connection) || nextCore === null || this.regionSubscription !== nextCore) {
        if (nextCore !== null) this.unsubscribePair({ core: nextCore, auxiliary: nextAuxiliary });
        return;
      }
      this.region = [chunkX, chunkY]; this.subscribedRadius = radius; this.subscribedSpaceId = spaceId;
      this.subscribedSpaceDefinitionKey = definitionKey;
      this.subscribedCenterTiles = centerTiles; this.pendingRegion = null;
      if (previous?.isActive()) previous.unsubscribe();
      if (previousAuxiliary?.isActive()) previousAuxiliary.unsubscribe();
      this.activeRegionQueryCount = queryCount; this.pendingRegionQueryCount = 0;
      this.handoverCount += 1; this.resourceRevisionValue += 1;
      this.initialRegionHydrated = true; this.maybeGameplayReady(connection); this.onChanged();
      const current = this.ownPosition();
      if (current !== null) this.subscribeRegion(connection, current, true);
    })).onError((context) => {
      if (!this.currentConnection(connection)) return;
      if (this.regionSubscription === nextCore) {
        this.pendingRegion = null; this.pendingRegionQueryCount = 0;
      }
      const detail = context.event?.message?.trim();
      this.error = detail === undefined || detail.length === 0
        ? 'region_subscription_failed'
        : `region_subscription_failed: ${detail}`;
      console.error('[orchard] Regional world subscription failed', context.event);
      this.recovery.fail(this.connectionGeneration, this.error);
    }).subscribe(coreQueries);
    this.regionSubscription = nextCore;
  }

  private unsubscribePair(pair: TopsideSubscriptionPair | null): void {
    if (pair === null) return;
    if (pair.core.isActive()) pair.core.unsubscribe();
    if (pair.auxiliary?.isActive()) pair.auxiliary.unsubscribe();
  }

  private clearTopsideStaticExpiryTimer(): void {
    if (this.topsideStaticExpiryTimer !== null) {
      window.clearTimeout(this.topsideStaticExpiryTimer);
      this.topsideStaticExpiryTimer = null;
    }
  }

  private syncTopsideQueryCounts(): void {
    this.activeRegionQueryCount =
      this.activeTopsideDynamicQueryCount + this.topsideStaticRetention.totalQueryCount();
    this.pendingRegionQueryCount =
      this.pendingTopsideDynamicQueryCount + this.pendingTopsideStaticQueryCount;
  }

  private scheduleTopsideStaticExpiry(): void {
    this.clearTopsideStaticExpiryTimer();
    const nextAt = this.topsideStaticRetention.nextExpiryAtMs();
    if (nextAt === null || this.connection === null) return;
    const connection = this.connection;
    const delayMs = Math.max(0, nextAt - Date.now());
    this.topsideStaticExpiryTimer = window.setTimeout(() => {
      this.topsideStaticExpiryTimer = null;
      if (!this.currentConnection(connection)) return;
      this.pruneExpiredTopsideStaticLeases();
    }, delayMs);
  }

  private pruneExpiredTopsideStaticLeases(nowMs = Date.now()): void {
    const evicted = this.topsideStaticRetention.pruneExpired(nowMs);
    if (evicted.length > 0) {
      for (const pair of evicted) this.unsubscribePair(pair);
      this.syncTopsideQueryCounts();
      this.onChanged();
    }
    this.scheduleTopsideStaticExpiry();
  }

  private clearNonTopsideRegionSubscriptions(): void {
    if (this.regionSubscription?.isActive()) this.regionSubscription.unsubscribe();
    if (this.regionAuxiliarySubscription?.isActive()) this.regionAuxiliarySubscription.unsubscribe();
    this.regionSubscription = null;
    this.regionAuxiliarySubscription = null;
    this.pendingRegion = null;
    if (this.cellarExcavationSubscription?.isActive()) this.cellarExcavationSubscription.unsubscribe();
    this.cellarExcavationSubscription = null;
    this.subscribedCellarSpaceId = null;
    this.pendingCellarSpaceId = null;
  }

  private clearTopsideSubscriptions(): void {
    this.clearTopsideStaticExpiryTimer();
    this.spyglassWindow.clear();
    for (const pair of this.topsideStaticRetention.clear()) this.unsubscribePair(pair);
    if (this.topsideDynamicSubscription?.isActive()) this.topsideDynamicSubscription.unsubscribe();
    if (this.topsideDynamicAuxiliarySubscription?.isActive()) this.topsideDynamicAuxiliarySubscription.unsubscribe();
    if (this.pendingTopsideDynamicHandle?.isActive()) this.pendingTopsideDynamicHandle.unsubscribe();
    if (this.pendingTopsideDynamicAuxiliaryHandle?.isActive()) this.pendingTopsideDynamicAuxiliaryHandle.unsubscribe();
    if (this.pendingTopsideStaticHandle?.isActive()) this.pendingTopsideStaticHandle.unsubscribe();
    if (this.pendingTopsideStaticAuxiliaryHandle?.isActive()) this.pendingTopsideStaticAuxiliaryHandle.unsubscribe();
    this.topsideDynamicSubscription = null;
    this.topsideDynamicAuxiliarySubscription = null;
    this.topsideDynamicWindow = null;
    this.topsideDynamicDefinitionKey = '';
    this.topsideDynamicIncludesWillowCart = false;
    this.pendingTopsideDynamicKey = null;
    this.pendingTopsideDynamicHandle = null;
    this.pendingTopsideDynamicAuxiliaryHandle = null;
    this.activeTopsideDynamicQueryCount = 0;
    this.pendingTopsideDynamicQueryCount = 0;
    this.topsideDynamicHydrated = false;
    this.pendingTopsideStaticKey = null;
    this.pendingTopsideStaticHandle = null;
    this.pendingTopsideStaticAuxiliaryHandle = null;
    this.pendingTopsideStaticQueryCount = 0;
    this.topsideStaticHydrated = false;
  }

  private subscribeTopsideRegion(
    connection: DbConnection,
    position: PlayerPosition,
    centerTiles: readonly [number, number],
    force: boolean,
  ): void {
    const nowMs = Date.now();
    this.pruneExpiredTopsideStaticLeases(nowMs);
    this.clearNonTopsideRegionSubscriptions();
    const definition = clientSpaceDefinition(
      this.content.state.registry,
      position.spaceId,
      undefined,
    );
    const worldSizeTiles = definition?.sizeTiles ?? SURVIVAL_WORLD_SIZE;
    const discoveryRadii = resourceDiscoveryRadii(runtimeResourcePerception(
      this.content.state.registry,
      Object.fromEntries([...this.skillNodes].map((row) => [row.nodeId, row.rank])),
    ));
    const staticDefinitionKey = spaceStreamingKey(definition);
    const dynamicDefinitionKey = `${staticDefinitionKey}:discovery:${discoveryRadii.ore}:${discoveryRadii.fishing}`;

    this.topsideStaticRetention.notePlayerTile(centerTiles[0], centerTiles[1], nowMs, worldSizeTiles);

    const activeStatic = this.topsideStaticRetention.active;
    const previousStaticCenter = activeStatic === null
      ? null
      : ([activeStatic.window.centerX, activeStatic.window.centerY] as const);
    const staticTeleport = isTopsideTeleport(previousStaticCenter, centerTiles);
    const needsStatic = this.pendingTopsideStaticKey === null && (
      activeStatic === null
      || staticTeleport
      || activeStatic.definitionKey !== staticDefinitionKey
      || (force && (previousStaticCenter === null
        || previousStaticCenter[0] !== centerTiles[0]
        || previousStaticCenter[1] !== centerTiles[1]))
      || outsideCenterDeadband(previousStaticCenter, centerTiles[0], centerTiles[1], TOPSIDE_STATIC_DEADBAND_TILES)
    );
    if (needsStatic) {
      this.startTopsideStaticSubscription(
        connection,
        position,
        centerTiles,
        staticDefinitionKey,
        worldSizeTiles,
        staticTeleport,
      );
    }

    const previousDynamicCenter = this.topsideDynamicWindow === null
      ? null
      : ([this.topsideDynamicWindow.centerX, this.topsideDynamicWindow.centerY] as const);
    const dynamicTeleport = isTopsideTeleport(previousDynamicCenter, centerTiles);
    const needsDynamic = this.pendingTopsideDynamicKey === null && (
      this.topsideDynamicSubscription === null
      || dynamicTeleport
      || this.topsideDynamicDefinitionKey !== dynamicDefinitionKey
      || (force && (previousDynamicCenter === null
        || previousDynamicCenter[0] !== centerTiles[0]
        || previousDynamicCenter[1] !== centerTiles[1]))
      || outsideCenterDeadband(previousDynamicCenter, centerTiles[0], centerTiles[1], TOPSIDE_DYNAMIC_DEADBAND_TILES)
    );
    if (needsDynamic) {
      const discoveryQueries = resourceDiscoveryQueries(
        position.spaceId,
        position.chunkX,
        position.chunkY,
        worldSizeTiles,
        discoveryRadii,
        TOPSIDE_DYNAMIC_DEADBAND_TILES,
        this.content.state.registry,
      );
      this.startTopsideDynamicSubscription(
        connection,
        position,
        centerTiles,
        dynamicDefinitionKey,
        worldSizeTiles,
        discoveryQueries,
      );
    }
    this.followSpyglass(connection);
  }

  private startTopsideStaticSubscription(
    connection: DbConnection,
    position: PlayerPosition,
    centerTiles: readonly [number, number],
    definitionKey: string,
    worldSizeTiles: number,
    teleport: boolean,
  ): void {
    const windowBounds = topsideStaticWindowBounds(centerTiles[0], centerTiles[1], worldSizeTiles);
    const staticKey = `static:${position.spaceId}:${windowBounds.centerX},${windowBounds.centerY}:${definitionKey}`;
    const built = buildTopsideStaticQueries(windowBounds, worldSizeTiles, position.spaceId);
    this.pendingTopsideStaticKey = staticKey;
    this.pendingTopsideStaticQueryCount = built.queryCount;
    this.syncTopsideQueryCounts();

    const nextAuxiliary = built.auxiliary.length === 0 ? null
      : connection.subscriptionBuilder().onError((context) => {
          if (!this.currentConnection(connection)) return;
          console.warn('[orchard] Regional metadata subscription failed; core world streaming remains active', context.event);
        }).subscribe(built.auxiliary);
    this.pendingTopsideStaticAuxiliaryHandle = nextAuxiliary;

    let nextCore: SubscriptionHandle | null = null;
    nextCore = connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => {
      if (!this.currentConnection(connection) || nextCore === null || this.pendingTopsideStaticHandle !== nextCore) {
        if (nextCore !== null) this.unsubscribePair({ core: nextCore, auxiliary: nextAuxiliary });
        return;
      }
      const appliedAtMs = Date.now();
      this.pendingTopsideStaticKey = null;
      this.pendingTopsideStaticHandle = null;
      this.pendingTopsideStaticAuxiliaryHandle = null;
      this.pendingTopsideStaticQueryCount = 0;

      const current = this.ownPosition();
      const playerTile = current !== null && current.spaceId === position.spaceId
        ? ([Math.floor(current.x / TILE_SIZE_FIXED), Math.floor(current.y / TILE_SIZE_FIXED)] as const)
        : centerTiles;
      const evicted = this.topsideStaticRetention.promoteActive(
        {
          window: windowBounds,
          definitionKey,
          queryCount: built.queryCount,
          handle: { core: nextCore, auxiliary: nextAuxiliary },
        },
        playerTile,
        appliedAtMs,
        teleport,
        worldSizeTiles,
      );
      for (const pair of evicted) this.unsubscribePair(pair);
      this.scheduleTopsideStaticExpiry();

      this.region = [position.chunkX, position.chunkY];
      this.subscribedSpaceId = position.spaceId;
      this.subscribedSpaceDefinitionKey = definitionKey;
      this.subscribedCenterTiles = centerTiles;
      this.topsideStaticHydrated = true;
      this.syncTopsideQueryCounts();
      this.handoverCount += 1;
      this.resourceRevisionValue += 1;
      if (this.topsideDynamicHydrated && this.topsideStaticHydrated) {
        this.initialRegionHydrated = true;
      }
      this.maybeGameplayReady(connection);
      this.onChanged();
      if (current !== null) this.subscribeRegion(connection, current);
    })).onError((context) => {
      if (!this.currentConnection(connection)) return;
      if (this.pendingTopsideStaticHandle === nextCore) {
        this.pendingTopsideStaticKey = null;
        this.pendingTopsideStaticHandle = null;
        this.pendingTopsideStaticAuxiliaryHandle = null;
        this.pendingTopsideStaticQueryCount = 0;
        this.syncTopsideQueryCounts();
      }
      const detail = context.event?.message?.trim();
      this.error = detail === undefined || detail.length === 0
        ? 'region_subscription_failed'
        : `region_subscription_failed: ${detail}`;
      console.error('[orchard] Regional world subscription failed', context.event);
      this.recovery.fail(this.connectionGeneration, this.error);
    }).subscribe(built.core);
    this.pendingTopsideStaticHandle = nextCore;
  }

  private startTopsideDynamicSubscription(
    connection: DbConnection,
    position: PlayerPosition,
    centerTiles: readonly [number, number],
    definitionKey: string,
    worldSizeTiles: number,
    discoveryQueries: readonly ReturnType<typeof tables.worldResource.where>[],
  ): void {
    const windowBounds = topsideDynamicWindowBounds(centerTiles[0], centerTiles[1], worldSizeTiles);
    const dynamicKey = `dynamic:${position.spaceId}:${windowBounds.centerX},${windowBounds.centerY}:${definitionKey}`;
    const built = buildTopsideDynamicQueries(windowBounds, discoveryQueries, position.spaceId);
    this.pendingTopsideDynamicKey = dynamicKey;
    this.pendingTopsideDynamicQueryCount = built.queryCount;
    this.syncTopsideQueryCounts();

    const nextAuxiliary = built.auxiliary.length === 0 ? null
      : connection.subscriptionBuilder().onError((context) => {
          if (!this.currentConnection(connection)) return;
          console.warn('[orchard] Regional metadata subscription failed; core world streaming remains active', context.event);
        }).subscribe(built.auxiliary);
    this.pendingTopsideDynamicAuxiliaryHandle = nextAuxiliary;

    const previousCore = this.topsideDynamicSubscription;
    const previousAuxiliary = this.topsideDynamicAuxiliarySubscription;
    let nextCore: SubscriptionHandle | null = null;
    nextCore = connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => {
      if (!this.currentConnection(connection) || nextCore === null || this.pendingTopsideDynamicHandle !== nextCore) {
        if (nextCore !== null) this.unsubscribePair({ core: nextCore, auxiliary: nextAuxiliary });
        return;
      }
      this.pendingTopsideDynamicKey = null;
      this.pendingTopsideDynamicHandle = null;
      this.pendingTopsideDynamicAuxiliaryHandle = null;
      this.pendingTopsideDynamicQueryCount = 0;

      this.topsideDynamicSubscription = nextCore;
      this.topsideDynamicAuxiliarySubscription = nextAuxiliary;
      this.topsideDynamicWindow = windowBounds;
      this.topsideDynamicDefinitionKey = definitionKey;
      this.topsideDynamicIncludesWillowCart = built.includesWillowCart;
      this.activeTopsideDynamicQueryCount = built.queryCount;
      this.region = [position.chunkX, position.chunkY];
      this.subscribedSpaceId = position.spaceId;
      this.subscribedCenterTiles = centerTiles;

      if (previousCore?.isActive()) previousCore.unsubscribe();
      if (previousAuxiliary?.isActive()) previousAuxiliary.unsubscribe();

      this.topsideDynamicHydrated = true;
      this.syncTopsideQueryCounts();
      this.handoverCount += 1;
      this.resourceRevisionValue += 1;
      if (this.topsideDynamicHydrated && this.topsideStaticHydrated) {
        this.initialRegionHydrated = true;
      }
      this.maybeGameplayReady(connection);
      this.onChanged();
      const current = this.ownPosition();
      if (current !== null) this.subscribeRegion(connection, current);
    })).onError((context) => {
      if (!this.currentConnection(connection)) return;
      if (this.pendingTopsideDynamicHandle === nextCore) {
        this.pendingTopsideDynamicKey = null;
        this.pendingTopsideDynamicHandle = null;
        this.pendingTopsideDynamicAuxiliaryHandle = null;
        this.pendingTopsideDynamicQueryCount = 0;
        this.syncTopsideQueryCounts();
      }
      const detail = context.event?.message?.trim();
      this.error = detail === undefined || detail.length === 0
        ? 'region_subscription_failed'
        : `region_subscription_failed: ${detail}`;
      console.error('[orchard] Regional world subscription failed', context.event);
      this.recovery.fail(this.connectionGeneration, this.error);
    }).subscribe(built.core);
    this.pendingTopsideDynamicHandle = nextCore;
  }

  /** Cellar excavation is space state, not viewport state. Keeping it in its
   * own subscription prevents a camera-region handover from retaining SDK rows
   * while the materialized collision store has been cleared. */
  private subscribeCellarExcavations(
    connection: DbConnection,
    spaceId: number,
    cellar: boolean,
  ): void {
    if (!cellar) {
      if (this.cellarExcavationSubscription?.isActive()) this.cellarExcavationSubscription.unsubscribe();
      this.cellarExcavationSubscription = null;
      this.subscribedCellarSpaceId = null;
      this.pendingCellarSpaceId = null;
      return;
    }
    if (this.subscribedCellarSpaceId === spaceId || this.pendingCellarSpaceId === spaceId) return;
    const previous = this.cellarExcavationSubscription;
    this.pendingCellarSpaceId = spaceId;
    // Authority derives collision from every persisted anchor in the cellar,
    // so subscribe by indexed space ownership rather than denormalized chunks.
    const query = tables.cellarExcavation.where((row) => row.spaceId.eq(spaceId));
    let next: SubscriptionHandle | null = null;
    next = connection.subscriptionBuilder().onApplied(() => this.incoming(connection, () => {
      if (!this.currentConnection(connection)) return;
      if (next === null || this.cellarExcavationSubscription !== next) return;
      this.hydrateCellarExcavations(connection, spaceId);
      this.subscribedCellarSpaceId = spaceId;
      this.pendingCellarSpaceId = null;
      if (previous?.isActive()) previous.unsubscribe();
      this.maybeGameplayReady(connection); this.onChanged();
    })).onError((context) => {
      if (!this.currentConnection(connection)) return;
      if (this.cellarExcavationSubscription === next) {
        this.pendingCellarSpaceId = null;
        const detail = context.event?.message?.trim();
        this.error = detail === undefined || detail.length === 0
          ? 'cellar_excavation_subscription_failed'
          : `cellar_excavation_subscription_failed: ${detail}`;
        this.recovery.fail(this.connectionGeneration, this.error);
      }
    }).subscribe([query]);
    this.cellarExcavationSubscription = next;
  }

  private incoming(connection: DbConnection, apply: () => void, eventId?: string): void {
    const guarded = (): void => {
      if (!this.currentConnection(connection)) return;
      try { apply(); } catch (error) {
        clientErrorReporter.capture('connection', error);
        this.recovery.fail(this.connectionGeneration, 'subscription_hydration_failed');
      }
    };
    if (eventId === undefined) this.latency.incoming(guarded);
    else this.latency.incomingGrouped(eventId, guarded);
  }

  private bindTableEvents(connection: DbConnection): void {
    const spatial = roomRows(connection);
    const incoming = (eventId: string, apply: () => void): void => {
      this.incoming(connection, () => {
        apply(); this.maybeGameplayReady(connection); this.onChanged();
      }, eventId);
    };
    connection.db.playerPublic.onInsert((context, row) => incoming(context.event.id, () => this.setProfile(row)));
    connection.db.playerPublic.onUpdate((context, _old, row) => incoming(context.event.id, () => this.setProfile(row)));
    connection.db.playerPublic.onDelete((context, row) => incoming(context.event.id, () => {
      const id = identityHex(row.identity);
      if (this.profiles.delete(id)) this.presenceRevisionValue += 1;
      // The own player never depends on its public profile being `online` (as in setPosition):
      // a lapsed presence lease (a hidden or frozen tab) drops the row from the online-profile
      // subscription, and removing the player here blanked the world until the next heartbeat (BUG-062).
      if (this.identity === null || !row.identity.isEqual(this.identity)) this.visiblePlayers.delete(id);
    }));
    connection.db.playerAppearance.onInsert((context, row) => incoming(context.event.id, () => this.appearances.set(identityHex(row.identity), row)));
    connection.db.playerAppearance.onUpdate((context, _old, row) => incoming(context.event.id, () => this.appearances.set(identityHex(row.identity), row)));
    connection.db.playerAppearance.onDelete((context, row) => incoming(context.event.id, () => this.appearances.delete(identityHex(row.identity))));
    connection.db.contentHead.onInsert(() => this.scheduleContentRefresh(connection));
    connection.db.contentHead.onUpdate(() => this.scheduleContentRefresh(connection));
    connection.db.contentHead.onDelete(() => this.scheduleContentRefresh(connection));
    connection.db.runtimeContentDefinitions.onInsert(() => this.scheduleContentRefresh(connection));
    connection.db.runtimeContentDefinitions.onDelete(() => this.scheduleContentRefresh(connection));
    connection.db.activeFishingCasts.onInsert((context, row) => incoming(context.event.id, () => this.fishingCasts.set(identityHex(row.identity), row)));
    connection.db.activeFishingCasts.onUpdate((context, _old, row) => incoming(context.event.id, () => this.fishingCasts.set(identityHex(row.identity), row)));
    connection.db.activeFishingCasts.onDelete((context, row) => incoming(context.event.id, () => this.fishingCasts.delete(identityHex(row.identity))));
    spatial.magicCast.onDelete((context, row) => incoming(context.event.id, () => this.passedMagicCasts.gone(row)));
    connection.db.worldClock.onInsert((context, row) => incoming(context.event.id, () => { this.clock = row; this.recovery.observedTraffic(this.connectionGeneration); }));
    connection.db.worldClock.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.clock = row; this.recovery.observedTraffic(this.connectionGeneration); }));
    connection.db.worldEnvironment.onInsert((context, row) => incoming(context.event.id, () => { this.readEnvironment(connection, row); }));
    connection.db.worldEnvironment.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.readEnvironment(connection, row); }));
    connection.db.calendarPace.onInsert((context) => incoming(context.event.id, () => { this.readEnvironment(connection); }));
    connection.db.calendarPace.onUpdate((context) => incoming(context.event.id, () => { this.readEnvironment(connection); }));
    spatial.worldCampfireState.onInsert((context, row) => incoming(context.event.id, () => this.campfires.set(row.id, row)));
    spatial.worldCampfireState.onUpdate((context, _old, row) => incoming(context.event.id, () => this.campfires.set(row.id, row)));
    spatial.worldCampfireState.onDelete((context, row) => incoming(context.event.id, () => this.campfires.delete(row.id)));
    connection.db.worldWind.onInsert((context, row) => incoming(context.event.id, () => { this.wind = row; }));
    connection.db.worldWind.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.wind = row; }));
    connection.db.spacePortal.onInsert((context, row) => incoming(context.event.id, () => this.portals.set(row.id, row)));
    connection.db.spacePortal.onUpdate((context, _old, row) => incoming(context.event.id, () => this.portals.set(row.id, row)));
    connection.db.spacePortal.onDelete((context, row) => incoming(context.event.id, () => this.portals.delete(row.id)));
    const refreshHome = (eventId: string, row: { spaceId: number }): void => resource(eventId, () => {
      const home = connection.db.ownCurrentHomestead.spaceId.find(row.spaceId)
        ?? connection.db.homestead.spaceId.find(row.spaceId);
      if (home === null) this.homesteads.delete(row.spaceId);
      else this.setHome(connection, home);
    });
    connection.db.homestead.onInsert((context, row) => refreshHome(context.event.id, row));
    connection.db.homestead.onUpdate((context, _old, row) => refreshHome(context.event.id, row));
    connection.db.homestead.onDelete((context, row) => refreshHome(context.event.id, row));
    connection.db.homesteadLayout.onInsert((context, row) => resource(context.event.id, () => this.homesteadLayouts.set(row.spaceId, row)));
    connection.db.homesteadLayout.onUpdate((context, _old, row) => resource(context.event.id, () => this.homesteadLayouts.set(row.spaceId, row)));
    connection.db.homesteadLayout.onDelete((context, row) => resource(context.event.id, () => this.homesteadLayouts.delete(row.spaceId)));
    connection.db.ownCurrentHomestead.onInsert((context, row) => resource(context.event.id, () => {
      this.setHome(connection, row);
      const position = this.ownPosition();
      if (position && row.residenceSpaceId === position.spaceId - 1) this.subscribeRegion(connection, position, true);
    }));
    connection.db.ownCurrentHomestead.onUpdate((context, _old, row) => refreshHome(context.event.id, row));
    connection.db.ownCurrentHomestead.onDelete((context, row) => refreshHome(context.event.id, row));
    connection.db.ownCellarCave.onInsert((context, row) => refreshHome(context.event.id, row));
    connection.db.ownCellarCave.onUpdate((context, _old, row) => refreshHome(context.event.id, row));
    connection.db.ownCellarCave.onDelete((context, row) => refreshHome(context.event.id, row));
    connection.db.cellarExcavation.onInsert((context, row) => resource(context.event.id, () => {
      this.cellarExcavations.set(row.id, row); this.cellarExcavationRevisionValue += 1;
    }));
    connection.db.cellarExcavation.onUpdate((context, _old, row) => resource(context.event.id, () => {
      this.cellarExcavations.set(row.id, row); this.cellarExcavationRevisionValue += 1;
    }));
    connection.db.cellarExcavation.onDelete((context, row) => resource(context.event.id, () => {
      this.cellarExcavations.delete(row.id); this.cellarExcavationRevisionValue += 1;
    }));
    connection.db.worldSurface.onInsert((context, row) => resource(context.event.id, () => this.surfaces.set(row.id, row)));
    connection.db.worldSurface.onUpdate((context, _old, row) => resource(context.event.id, () => this.surfaces.set(row.id, row)));
    connection.db.worldSurface.onDelete((context, row) => resource(context.event.id, () => this.surfaces.delete(row.id)));
    connection.db.worldWildlifeProfile.onInsert((context, row) => incoming(context.event.id, () => this.wildlifeProfiles.set(row.npcId, row)));
    connection.db.worldWildlifeProfile.onUpdate((context, _old, row) => incoming(context.event.id, () => this.wildlifeProfiles.set(row.npcId, row)));
    connection.db.worldWildlifeProfile.onDelete((context, row) => incoming(context.event.id, () => this.wildlifeProfiles.delete(row.npcId)));
    connection.db.enemyAttack.onInsert((context,row)=>incoming(context.event.id,()=>this.enemyAttacks.set(row.npcId,row)));
    connection.db.enemyAttack.onUpdate((context,_old,row)=>incoming(context.event.id,()=>this.enemyAttacks.set(row.npcId,row)));
    connection.db.enemyAttack.onDelete((context,row)=>incoming(context.event.id,()=>this.enemyAttacks.delete(row.npcId)));
    connection.db.enemyFight.onInsert((context, row) => incoming(context.event.id, () => this.enemyFights.set(row.npcId, row)));
    connection.db.enemyFight.onUpdate((context, _old, row) => incoming(context.event.id, () => this.enemyFights.set(row.npcId, row)));
    connection.db.enemyFight.onDelete((context, row) => incoming(context.event.id, () => this.enemyFights.delete(row.npcId)));
    connection.db.enemyPatch.onInsert((context, row) => incoming(context.event.id, () => this.enemyPatches.set(row.id, row)));
    connection.db.enemyPatch.onUpdate((context, _old, row) => incoming(context.event.id, () => this.enemyPatches.set(row.id, row)));
    connection.db.enemyPatch.onDelete((context, row) => incoming(context.event.id, () => this.enemyPatches.delete(row.id)));
    connection.db.outdoorEnemyProfile.onInsert((context,row)=>incoming(context.event.id,()=>this.outdoorEnemyProfiles.set(row.npcId,row)));
    connection.db.outdoorEnemyProfile.onUpdate((context,_old,row)=>incoming(context.event.id,()=>this.outdoorEnemyProfiles.set(row.npcId,row)));
    connection.db.outdoorEnemyProfile.onDelete((context,row)=>incoming(context.event.id,()=>this.outdoorEnemyProfiles.delete(row.npcId)));
    connection.db.ownOutdoorRewards.onInsert((context,row)=>incoming(context.event.id,()=>{this.outdoorRewards.set(row.id,row);this.outdoorRewardsRevision++;}));
    connection.db.ownOutdoorRewards.onUpdate((context,_old,row)=>incoming(context.event.id,()=>{this.outdoorRewards.set(row.id,row);this.outdoorRewardsRevision++;}));
    connection.db.ownOutdoorRewards.onDelete((context,row)=>incoming(context.event.id,()=>{this.outdoorRewards.delete(row.id);this.outdoorRewardsRevision++;}));
    connection.db.rogueEnemyProfile.onInsert((context, row) => incoming(context.event.id, () => this.rogueEnemyProfiles.set(row.npcId, row)));
    connection.db.rogueEnemyProfile.onUpdate((context, _old, row) => incoming(context.event.id, () => this.rogueEnemyProfiles.set(row.npcId, row)));
    connection.db.rogueEnemyProfile.onDelete((context, row) => incoming(context.event.id, () => this.rogueEnemyProfiles.delete(row.npcId)));
    connection.db.worldMerchant.onInsert((context, row) => incoming(context.event.id, () => this.merchants.set(row.npcId, row)));
    connection.db.worldMerchant.onUpdate((context, _old, row) => incoming(context.event.id, () => this.merchants.set(row.npcId, row)));
    connection.db.worldMerchant.onDelete((context, row) => incoming(context.event.id, () => this.merchants.delete(row.npcId)));
    connection.db.worldHive.onInsert((context, row) => incoming(context.event.id, () => this.hives.set(row.id, row)));
    connection.db.worldHive.onUpdate((context, _old, row) => incoming(context.event.id, () => this.hives.set(row.id, row)));
    connection.db.worldHive.onDelete((context, row) => incoming(context.event.id, () => this.hives.delete(row.id)));
    connection.db.worldSeed.onInsert((context, row) => incoming(context.event.id, () => { this.worldSeed = row; }));
    connection.db.worldSeed.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.worldSeed = row; }));
    const resource = (eventId: string, apply: () => void): void => incoming(eventId, () => { apply(); this.resourceRevisionValue += 1; });
    connection.db.worldResource.onInsert((context, row) => resource(context.event.id, () => this.resources.set(row.id, row)));
    connection.db.worldResource.onUpdate((context, _old, row) => resource(context.event.id, () => this.resources.set(row.id, row)));
    connection.db.worldResource.onDelete((context, row) => resource(context.event.id, () => this.resources.delete(row.id)));
    connection.db.worldSoil.onInsert((context, row) => incoming(context.event.id, () => this.soil.set(row.id, row)));
    connection.db.worldSoil.onUpdate((context, _old, row) => incoming(context.event.id, () => this.soil.set(row.id, row)));
    connection.db.worldSoil.onDelete((context, row) => incoming(context.event.id, () => this.soil.delete(row.id)));
    connection.db.worldCrop.onInsert((context, row) => incoming(context.event.id, () => this.crops.set(row.id, row)));
    connection.db.worldCrop.onUpdate((context, _old, row) => incoming(context.event.id, () => this.crops.set(row.id, row)));
    connection.db.worldCrop.onDelete((context, row) => incoming(context.event.id, () => this.crops.delete(row.id)));
    spatial.worldItem.onInsert((context, row) => incoming(context.event.id, () => this.worldItems.set(row.id, row)));
    spatial.worldItem.onUpdate((context, _old, row) => incoming(context.event.id, () => this.worldItems.set(row.id, row)));
    spatial.worldItem.onDelete((context, row) => incoming(context.event.id, () => this.worldItems.delete(row.id)));
    spatial.worldProjectile.onInsert((context, row) => incoming(context.event.id, () => this.setProjectile(row)));
    spatial.worldProjectile.onUpdate((context, _old, row) => incoming(context.event.id, () => this.setProjectile(row)));
    spatial.worldProjectile.onDelete((context, row) => incoming(context.event.id, () => {
      this.projectiles.delete(row.id);
      this.lastProjectileAuthorityTicks.delete(row.id);
      this.deletedProjectileIds.add(row.id);
    }));
    spatial.worldCombatTarget.onInsert((context, row) => resource(context.event.id, () => this.combatTargets.set(row.id, row)));
    spatial.worldCombatTarget.onUpdate((context, old, row) => incoming(context.event.id, () => {
      this.combatTargets.set(row.id, row);
      if (row.healthCenti < old.healthCenti) {
        this.combatTextCommits.push({
          targetKind: 'combat_target',
          targetId: row.id,
          amountCenti: old.healthCenti - row.healthCenti,
          critical: row.lastHitCritical,
          x: row.x,
          y: row.y,
        });
        if (this.combatTextCommits.length > 64) this.combatTextCommits.shift();
      }
      if (row.x !== old.x || row.y !== old.y || row.spaceId !== old.spaceId
        || row.carriedBy?.toHexString() !== old.carriedBy?.toHexString()) this.resourceRevisionValue += 1;
    }));
    spatial.worldCombatTarget.onDelete((context, row) => resource(context.event.id, () => this.combatTargets.delete(row.id)));
    connection.db.farmStair.onInsert((context) => resource(context.event.id, () => undefined));
    connection.db.farmStair.onDelete((context) => resource(context.event.id, () => undefined));
    spatial.worldPlaceable.onInsert((context, row) => resource(context.event.id, () => {
      if (isUnifiedChest(this.content.state.registry, row)) {
        this.chestPlaceableSources.set(row.id, row);
        this.chests.set(row.id, compatibilityChest(row));
      }
      else this.placeables.set(row.id, row);
    }));
    spatial.worldPlaceable.onUpdate((context, old, row) => resource(context.event.id, () => {
      if (isUnifiedChest(this.content.state.registry, row)) {
        this.placeables.delete(row.id);
        this.chestPlaceableSources.set(row.id, row);
        this.chests.set(row.id, compatibilityChest(row));
      } else {
        this.chestPlaceableSources.delete(row.id);
        this.placeables.set(row.id, row);
        if (isUnifiedChest(this.content.state.registry, old)) this.chests.delete(old.id);
      }
    }));
    spatial.worldPlaceable.onDelete((context, row) => resource(context.event.id, () => {
      if (isUnifiedChest(this.content.state.registry, row)) {
        this.chestPlaceableSources.delete(row.id);
        this.chests.delete(row.id);
      }
      else this.placeables.delete(row.id);
    }));
    const helm = (row: ShipHelmTableRow) => { if (row.boatId === this.helmSubscription?.boatId) this.helmRow = row; };
    connection.db.shipHelm.onInsert((context, row) => incoming(context.event.id, () => helm(row)));
    connection.db.shipHelm.onUpdate((context, _old, row) => incoming(context.event.id, () => helm(row)));
    spatial.worldNpc.onInsert((context, row) => incoming(context.event.id, () => this.setNpc(row)));
    spatial.worldNpc.onUpdate((context, old, row) => incoming(context.event.id, () => {
      this.setNpc(row);
      if (row.health < old.health) {
        this.combatTextCommits.push({
          targetKind: 'npc',
          targetId: row.id,
          amountCenti: (old.health - row.health) * 100,
          critical: row.lastHitCritical,
          x: row.x,
          y: row.y,
        });
        if (this.combatTextCommits.length > 64) this.combatTextCommits.shift();
      }
    }));
    spatial.worldNpc.onDelete((context, row) => incoming(context.event.id, () => {
      this.npcs.delete(row.id); this.deletedNpcIds.add(row.id);
    }));
    connection.db.ownSurvival.onInsert((context, row) => incoming(context.event.id, () => { this.survival = row; }));
    connection.db.ownSurvival.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.survival = row; }));
    connection.db.ownSurvival.onDelete((context) => incoming(context.event.id, () => { this.survival = null; }));
    connection.db.ownCookingJob.onInsert((context, row) => incoming(context.event.id, () => { this.cookingJob = row; }));
    connection.db.ownCookingJob.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.cookingJob = row; }));
    connection.db.ownCookingJob.onDelete((context) => incoming(context.event.id, () => { this.cookingJob = null; }));
    connection.db.ownFishingCast.onInsert((context, row) => incoming(context.event.id, () => { this.fishingCast = row; }));
    connection.db.ownFishingCast.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.fishingCast = row; }));
    connection.db.ownFishingCast.onDelete((context) => incoming(context.event.id, () => { this.fishingCast = null; }));
    connection.db.ownStats.onInsert((context, row) => incoming(context.event.id, () => { this.stats = row; }));
    connection.db.ownStats.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.stats = row; }));
    connection.db.ownStats.onDelete((context) => incoming(context.event.id, () => { this.stats = null; }));
    connection.db.ownWallet.onInsert((context, row) => incoming(context.event.id, () => { this.wallet = row; }));
    connection.db.ownWallet.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.wallet = row; }));
    connection.db.ownWallet.onDelete((context) => incoming(context.event.id, () => { this.wallet = null; }));
    connection.db.ownHomesteadUpgrades.onInsert((context, row) => incoming(context.event.id, () => this.homesteadUpgrades.set(row.id, row)));
    connection.db.ownHomesteadUpgrades.onUpdate((context, _old, row) => incoming(context.event.id, () => this.homesteadUpgrades.set(row.id, row)));
    connection.db.ownHomesteadUpgrades.onDelete((context, row) => incoming(context.event.id, () => this.homesteadUpgrades.delete(row.id)));
    connection.db.activeFarmUpgrades.onInsert((context, row) => incoming(context.event.id, () => this.activeFarmUpgrades.set(row.id, row)));
    connection.db.activeFarmUpgrades.onUpdate((context, _old, row) => incoming(context.event.id, () => this.activeFarmUpgrades.set(row.id, row)));
    connection.db.activeFarmUpgrades.onDelete((context, row) => incoming(context.event.id, () => this.activeFarmUpgrades.delete(row.id)));
    connection.db.ownHomesteadMembers.onInsert((context, row) => incoming(context.event.id, () => this.homesteadMembers.set(row.id, row)));
    connection.db.ownHomesteadMembers.onUpdate((context, _old, row) => incoming(context.event.id, () => this.homesteadMembers.set(row.id, row)));
    connection.db.ownHomesteadMembers.onDelete((context, row) => incoming(context.event.id, () => this.homesteadMembers.delete(row.id)));
    connection.db.ownTradeSession.onInsert((context, row) => incoming(context.event.id, () => { this.tradeSession = row; }));
    connection.db.ownTradeSession.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.tradeSession = row; }));
    connection.db.ownTradeSession.onDelete((context) => incoming(context.event.id, () => { this.tradeSession = null; this.tradeOffers.clear(); }));
    connection.db.ownTradeOffers.onInsert((context, row) => incoming(context.event.id, () => this.tradeOffers.set(row.id, row)));
    connection.db.ownTradeOffers.onUpdate((context, _old, row) => incoming(context.event.id, () => this.tradeOffers.set(row.id, row)));
    connection.db.ownTradeOffers.onDelete((context, row) => incoming(context.event.id, () => this.tradeOffers.delete(row.id)));
    for (const [table, store] of [[connection.db.ownShopHunger, this.shopHunger], [connection.db.ownShopSpared, this.shopSpared]] as const) {
      const rows = store as KeyedStore<string, ShopHunger | ShopSpared>;
      table.onInsert((context, row) => incoming(context.event.id, () => rows.set(row.id, row)));
      table.onUpdate((context, _old, row) => incoming(context.event.id, () => rows.set(row.id, row)));
      table.onDelete((context, row) => incoming(context.event.id, () => rows.delete(row.id)));
    }
    connection.db.ownEffects.onInsert((context, row) => incoming(context.event.id, () => this.effects.set(row.id, row)));
    connection.db.ownEffects.onUpdate((context, _old, row) => incoming(context.event.id, () => this.effects.set(row.id, row)));
    connection.db.ownEffects.onDelete((context, row) => incoming(context.event.id, () => this.effects.delete(row.id)));
    const setRogueRun = (row: RogueRun | null): void => {
      const previous = this.rogueRun;
      this.rogueRun = row;
      if (this.connection === null || this.identity === null) return;
      const position = this.positions.get(identityHex(this.identity));
      if (position !== undefined && rogueRunRequiresRegionRefresh(previous, row, position.spaceId)) {
        this.subscribeRegion(this.connection, position, true);
      }
    };
    connection.db.ownRogueRun.onInsert((context, row) => incoming(context.event.id, () => setRogueRun(row)));
    connection.db.ownRogueRun.onUpdate((context, _old, row) => incoming(context.event.id, () => setRogueRun(row)));
    connection.db.ownRogueRun.onDelete((context) => incoming(context.event.id, () => setRogueRun(null)));
    // The whole row is new after every change, and the old one may be taken away after the new one came: read what is there.
    const readDelveState = (): void => { this.delveState = [...connection.db.ownDelveState.iter()][0] ?? null; };
    connection.db.ownDelveState.onInsert((context) => incoming(context.event.id, readDelveState));
    connection.db.ownDelveState.onDelete((context) => incoming(context.event.id, readDelveState));
    connection.db.ownRogueRoomExits.onInsert((context, row) => incoming(context.event.id, () => this.rogueRoomExits.set(row.id, row)));
    connection.db.ownRogueRoomExits.onUpdate((context, _old, row) => incoming(context.event.id, () => this.rogueRoomExits.set(row.id, row)));
    connection.db.ownRogueRoomExits.onDelete((context, row) => incoming(context.event.id, () => this.rogueRoomExits.delete(row.id)));
    connection.db.ownRogueRewardOffers.onInsert((context, row) => incoming(context.event.id, () => this.rogueRewardOffers.set(row.id, row)));
    connection.db.ownRogueRewardOffers.onUpdate((context, _old, row) => incoming(context.event.id, () => this.rogueRewardOffers.set(row.id, row)));
    connection.db.ownRogueRewardOffers.onDelete((context, row) => incoming(context.event.id, () => this.rogueRewardOffers.delete(row.id)));
    connection.db.ownRogueRunUpgrades.onInsert((context, row) => incoming(context.event.id, () => this.rogueRunUpgrades.set(row.id, row)));
    connection.db.ownRogueRunUpgrades.onUpdate((context, _old, row) => incoming(context.event.id, () => this.rogueRunUpgrades.set(row.id, row)));
    connection.db.ownRogueRunUpgrades.onDelete((context, row) => incoming(context.event.id, () => this.rogueRunUpgrades.delete(row.id)));
    connection.db.ownDelveRecord.onInsert((context, row) => incoming(context.event.id, () => { this.delveRecord = row; }));
    connection.db.ownDelveRecord.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.delveRecord = row; }));
    connection.db.ownDelveRecord.onDelete((context, row) => incoming(context.event.id, () => { if (this.delveRecord?.runId === row.runId) this.delveRecord = null; }));
    connection.db.delveWins.onInsert((context, row) => incoming(context.event.id, () => this.delveWins.set(identityHex(row.identity), row.wins)));
    connection.db.delveWins.onUpdate((context, _old, row) => incoming(context.event.id, () => this.delveWins.set(identityHex(row.identity), row.wins)));
    connection.db.delveWins.onDelete((context, row) => incoming(context.event.id, () => this.delveWins.delete(identityHex(row.identity))));
    connection.db.ownCharacterProfile.onInsert((context, row) => incoming(context.event.id, () => { this.characterProfile = row; }));
    connection.db.ownCharacterProfile.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.characterProfile = row; }));
    connection.db.ownCharacterProfile.onDelete((context) => incoming(context.event.id, () => { this.characterProfile = null; }));
    connection.db.ownMembership.onInsert((context, row) => incoming(context.event.id, () => { this.membership = row; }));
    connection.db.ownMembership.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.membership = row; }));
    connection.db.ownMembership.onDelete((context) => incoming(context.event.id, () => { this.membership = null; }));
    connection.db.ownConnectionNotices.onInsert((context, row) => incoming(context.event.id, () => this.setConnectionNotice(connection, row)));
    connection.db.ownConnectionNotices.onUpdate((context, _old, row) => incoming(context.event.id, () => this.setConnectionNotice(connection, row)));
    connection.db.ownConnectionNotices.onDelete((context, row) => incoming(context.event.id, () => {
      if (row.connectionId.isEqual(connection.connectionId)) this.motd = null;
    }));
    connection.db.ownSessionChatNotices.onInsert((context, row) => incoming(context.event.id, () => {
      if (row.recipientConnectionId.isEqual(connection.connectionId)) this.sessionChatNotices.set(row.id, row);
    }));
    connection.db.ownSessionChatNotices.onUpdate((context, _old, row) => incoming(context.event.id, () => {
      if (row.recipientConnectionId.isEqual(connection.connectionId)) this.sessionChatNotices.set(row.id, row);
    }));
    connection.db.ownSessionChatNotices.onDelete((context, row) => incoming(context.event.id, () => {
      if (row.recipientConnectionId.isEqual(connection.connectionId)) this.sessionChatNotices.delete(row.id);
    }));
    connection.db.ownPlayerContainerCells.onInsert((context, row) => incoming(context.event.id, () => this.playerCells.set(row)));
    connection.db.ownPlayerContainerCells.onUpdate((context, _old, row) => incoming(context.event.id, () => this.playerCells.set(row)));
    connection.db.ownPlayerContainerCells.onDelete((context, row) => incoming(context.event.id, () => this.playerCells.delete(row)));
    connection.db.ownKnownRecipes.onInsert((context, row) => incoming(context.event.id, () => this.knownRecipes.set(row.recipeId, row)));
    connection.db.ownKnownRecipes.onUpdate((context, _old, row) => incoming(context.event.id, () => this.knownRecipes.set(row.recipeId, row)));
    connection.db.ownKnownRecipes.onDelete((context, row) => incoming(context.event.id, () => this.knownRecipes.delete(row.recipeId)));
    connection.db.ownInventoryCursor.onInsert((context, row) => incoming(context.event.id, () => {
      this.inventoryCursor = { itemKind: row.itemKind, quantity: row.quantity, durability: row.durability, lit: row.lit, ...contentsOf(row) };
    }));
    connection.db.ownInventoryCursor.onUpdate((context, _old, row) => incoming(context.event.id, () => {
      this.inventoryCursor = { itemKind: row.itemKind, quantity: row.quantity, durability: row.durability, lit: row.lit, ...contentsOf(row) };
    }));
    connection.db.ownInventoryCursor.onDelete((context) => incoming(context.event.id, () => { this.inventoryCursor = null; }));
    connection.db.ownActiveDialogue.onInsert((context, row) => incoming(context.event.id, () => { this.activeDialogue = row; }));
    connection.db.ownActiveDialogue.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.activeDialogue = row; }));
    connection.db.ownActiveDialogue.onDelete((context) => incoming(context.event.id, () => { this.activeDialogue = null; }));
    connection.db.ownPlayerQuests.onInsert((context, row) => incoming(context.event.id, () => this.quests.set(row.id, row)));
    connection.db.ownPlayerQuests.onUpdate((context, _old, row) => incoming(context.event.id, () => this.quests.set(row.id, row)));
    connection.db.ownPlayerQuests.onDelete((context, row) => incoming(context.event.id, () => this.quests.delete(row.id)));
    // These rows have no key, so a changed one comes as a new row and then an old one that goes. The list is read anew.
    const questBaselines = (id: string) => incoming(id, () => { this.questBaselines.clear(); for (const row of connection.db.ownPlayerQuestBaselines.iter()) this.questBaselines.set(row.id, row); });
    connection.db.ownPlayerQuestBaselines.onInsert((context) => questBaselines(context.event.id)); connection.db.ownPlayerQuestBaselines.onDelete((context) => questBaselines(context.event.id));
    // One row without a name of its own: a new page comes as one row that goes and one that comes.
    const questTalk = (id: string) => incoming(id, () => { this.questTalk = [...connection.db.ownQuestTalk.iter()][0] ?? null; });
    connection.db.ownQuestTalk.onInsert((context) => questTalk(context.event.id)); connection.db.ownQuestTalk.onDelete((context) => questTalk(context.event.id));
    // Nor have these: a list that is read anew when one of them changes. Mostly it is empty.
    const ownShown = (id: string) => incoming(id, () => { this.takeOwnShown(connection.db.ownShown.iter()); });
    connection.db.ownShown.onInsert((context) => ownShown(context.event.id)); connection.db.ownShown.onDelete((context) => ownShown(context.event.id));
    const ownScene = (id: string) => incoming(id, () => { this.ownScene = [...connection.db.ownScene.iter()][0] ?? null; });
    connection.db.ownScene.onInsert((context) => ownScene(context.event.id)); connection.db.ownScene.onDelete((context) => ownScene(context.event.id));
    const ownPrivatePlaces = (id: string) => incoming(id, () => this.refreshPrivatePlaces(connection));
    connection.db.ownPrivatePlaces.onInsert((context) => ownPrivatePlaces(context.event.id)); connection.db.ownPrivatePlaces.onDelete((context) => ownPrivatePlaces(context.event.id));
    const forest = (id: string) => incoming(id, () => { this.forest = [...connection.db.ownForestPaths.iter()][0]; });
    connection.db.ownForestPaths.onInsert(ctx => forest(ctx.event.id));
    connection.db.ownForestPaths.onDelete(ctx => forest(ctx.event.id));
    const ownRoomsSeen = (id: string) => incoming(id, () => { this.ownRoomsSeen = [...connection.db.ownRoomsSeen.iter()]; });
    connection.db.ownRoomsSeen.onInsert((context) => ownRoomsSeen(context.event.id)); connection.db.ownRoomsSeen.onDelete((context) => ownRoomsSeen(context.event.id));
    const ownSeaKnown = (id: string) => incoming(id, () => { this.ownSeaKnown = [...connection.db.ownSeaKnown.iter()]; });
    connection.db.ownSeaKnown.onInsert((context) => ownSeaKnown(context.event.id)); connection.db.ownSeaKnown.onDelete((context) => ownSeaKnown(context.event.id));
    const ownGuilds = (id: string) => incoming(id, () => { this.ownGuilds = [...connection.db.ownGuilds.iter()]; });
    connection.db.ownGuilds.onInsert((context) => ownGuilds(context.event.id)); connection.db.ownGuilds.onDelete((context) => ownGuilds(context.event.id));
    connection.db.ownPlayerQuestRuns.onInsert((context, row) => incoming(context.event.id, () => this.questRuns.set(row.id, row)));
    connection.db.ownPlayerQuestRuns.onUpdate((context, _old, row) => incoming(context.event.id, () => this.questRuns.set(row.id, row)));
    connection.db.ownPlayerQuestRuns.onDelete((context, row) => incoming(context.event.id, () => this.questRuns.delete(row.id)));
    connection.db.ownPlayerStatistics.onInsert((context, row) => incoming(context.event.id, () => this.playerStatistics.set(row.id, row)));
    connection.db.ownPlayerStatistics.onUpdate((context, _old, row) => incoming(context.event.id, () => this.playerStatistics.set(row.id, row)));
    connection.db.ownPlayerStatistics.onDelete((context, row) => incoming(context.event.id, () => this.playerStatistics.delete(row.id)));
    connection.db.ownPlayerStatisticMilestones.onInsert((context, row) => incoming(context.event.id, () => this.statisticMilestones.set(row.id, row)));
    connection.db.ownPlayerStatisticMilestones.onDelete((context, row) => incoming(context.event.id, () => this.statisticMilestones.delete(row.id)));
    connection.db.ownCombatState.onInsert((context,row)=>incoming(context.event.id,()=>{this.combatState=row;}));
    connection.db.ownCombatState.onUpdate((context,_old,row)=>incoming(context.event.id,()=>{this.combatState=row;}));
    connection.db.ownCombatState.onDelete(context=>incoming(context.event.id,()=>{this.combatState=null;}));
    connection.db.ownEquipmentPreferences.onInsert((context,row)=>incoming(context.event.id,()=>{this.equipmentSkillPriority=row.skillPriority;}));
    connection.db.ownEquipmentPreferences.onUpdate((context,_old,row)=>incoming(context.event.id,()=>{this.equipmentSkillPriority=row.skillPriority;}));
    connection.db.ownEquipmentPreferences.onDelete(context=>incoming(context.event.id,()=>{this.equipmentSkillPriority=[];}));
    connection.db.ownPlayerSkillTracks.onInsert((context, row) => incoming(context.event.id, () => this.skillTracks.set(row.id, row)));
    connection.db.ownPlayerSkillTracks.onUpdate((context, _old, row) => incoming(context.event.id, () => this.skillTracks.set(row.id, row)));
    connection.db.ownPlayerSkillTracks.onDelete((context, row) => incoming(context.event.id, () => this.skillTracks.delete(row.id)));
    connection.db.activeFarmSkillNodes.onInsert((context, row) => incoming(context.event.id, () => this.activeFarmSkillNodes.set(row.id, row)));
    connection.db.activeFarmSkillNodes.onUpdate((context, _old, row) => incoming(context.event.id, () => this.activeFarmSkillNodes.set(row.id, row)));
    connection.db.activeFarmSkillNodes.onDelete((context, row) => incoming(context.event.id, () => this.activeFarmSkillNodes.delete(row.id)));
    connection.db.ownPlayerSkillNodes.onInsert((context, row) => incoming(context.event.id, () => {
      this.skillNodes.set(row.id, row);
      const position = this.ownPosition();
      if (position !== null) this.subscribeRegion(connection, position, true);
    }));
    connection.db.ownPlayerSkillNodes.onUpdate((context, _old, row) => incoming(context.event.id, () => {
      this.skillNodes.set(row.id, row);
      const position = this.ownPosition();
      if (position !== null) this.subscribeRegion(connection, position, true);
    }));
    connection.db.ownPlayerSkillNodes.onDelete((context, row) => incoming(context.event.id, () => {
      this.skillNodes.delete(row.id);
      const position = this.ownPosition();
      if (position !== null) this.subscribeRegion(connection, position, true);
    }));
    connection.db.ownQuestWorldItems.onInsert((context, row) => incoming(context.event.id, () => this.questWorldItems.set(row.id, row)));
    connection.db.ownQuestWorldItems.onUpdate((context, _old, row) => incoming(context.event.id, () => this.questWorldItems.set(row.id, row)));
    connection.db.ownQuestWorldItems.onDelete((context, row) => incoming(context.event.id, () => this.questWorldItems.delete(row.id)));
    connection.db.ownPlayerThought.onInsert((context, row) => incoming(context.event.id, () => { this.thought = row; }));
    connection.db.ownPlayerThought.onUpdate((context, _old, row) => incoming(context.event.id, () => { this.thought = row; }));
    connection.db.ownPlayerThought.onDelete((context) => incoming(context.event.id, () => { this.thought = null; }));
    const stashActive=(row:{connectionId:{toHexString:()=>string}})=>{
      this.hearthStashOpen=row.connectionId.toHexString()===connection.connectionId?.toHexString();
    };
    connection.db.ownActiveHearthStash.onInsert((context,row)=>incoming(context.event.id,()=>stashActive(row)));
    connection.db.ownActiveHearthStash.onUpdate((context,_old,row)=>incoming(context.event.id,()=>stashActive(row)));
    connection.db.ownActiveHearthStash.onDelete(context=>incoming(context.event.id,()=>{this.hearthStashOpen=false;}));
    connection.db.ownShipHolds.onInsert((context, row) => incoming(context.event.id, () => this.shipHolds.set(row.boatId, row)));
    connection.db.ownShipHolds.onUpdate((context, _old, row) => incoming(context.event.id, () => this.shipHolds.set(row.boatId, row)));
    connection.db.ownShipHolds.onDelete((context, row) => incoming(context.event.id, () => {
      if (this.shipHolds.get(row.boatId)?.id === row.id) this.shipHolds.delete(row.boatId);
    }));
    connection.db.ownFilledContainerCells.onInsert((context, row) => incoming(context.event.id, () => this.filledCells.set(row)));
    connection.db.ownFilledContainerCells.onUpdate((context, _old, row) => incoming(context.event.id, () => this.filledCells.set(row)));
    connection.db.ownFilledContainerCells.onDelete((context, row) => incoming(context.event.id, () => this.filledCells.delete(row)));
    connection.db.ownBoardOrders.onInsert((context, row) => incoming(context.event.id, () => this.boardOrders.set(row.id, row)));
    connection.db.ownBoardOrders.onUpdate((context, _old, row) => incoming(context.event.id, () => this.boardOrders.set(row.id, row)));
    connection.db.ownBoardOrders.onDelete((context, row) => incoming(context.event.id, () => this.boardOrders.delete(row.id)));
    const keep = <Row, Key>(table: { onInsert(act: (context: EventContext, row: Row) => void): void; onUpdate?(act: (context: EventContext, old: Row, row: Row) => void): void; onDelete(act: (context: EventContext, row: Row) => void): void }, store: KeyedStore<Key, Row>, key: (row: Row) => Key): void => {
      table.onInsert((context, row) => incoming(context.event.id, () => store.set(key(row), row)));
      table.onUpdate?.((context, _old, row) => incoming(context.event.id, () => store.set(key(row), row)));
      table.onDelete((context, row) => incoming(context.event.id, () => store.delete(key(row))));
    };
    keep(connection.db.villageWork, this.villageWorks, (row: VillageWork) => row.id);
    keep(connection.db.villageThanks, this.villageThanks, (row: VillageThanksRow) => row.identity.toHexString());
    keep(connection.db.ownVillageGift, this.villageGift, () => 'own');
    keep(connection.db.ownParcels, this.parcels, (row: OwnParcel) => row.id);
    keep(connection.db.ownLetters, this.letters, (row: OwnLetter) => row.id);
    keep(connection.db.ownMailChoice, this.mailChoice, () => 'own');
    keep(connection.db.ownShutOut, this.shutOut, (row: ShutOutRow) => row.id);
    keep(connection.db.ownFishRecords, this.fishRecords, (row: FishRecord) => row.id);
    keep(connection.db.ownRest, this.rest, () => 'own');
    keep(connection.db.ownTreasureSpot, this.treasure, () => 'own');
    keep(connection.db.fishBest, this.fishBest, (row: FishBestCatch) => row.itemKind);
    keep(connection.db.ownFriends, this.friends, (row: OwnFriend) => row.id);
    keep(connection.db.ownParty, this.party, (row: OwnPartyMember) => row.identity.toHexString());
    keep(connection.db.ownPartyInvites, this.partyInvites, (row: OwnPartyInvite) => row.partyId);
    connection.db.ownVillageOrders.onInsert((context,row)=>incoming(context.event.id,()=>this.villageOrders.set(row.id,row)));
    connection.db.ownVillageOrders.onUpdate((context,_old,row)=>incoming(context.event.id,()=>this.villageOrders.set(row.id,row)));
    // Every order is written anew after a delivery, and the old row goes after the new one has come:
    // only the very row that is stored may go, or the merchant has no orders left until the next sign-in.
    connection.db.ownVillageOrders.onDelete((context,row)=>incoming(context.event.id,()=>{
      const stored=this.villageOrders.get(row.id);
      if(stored&&(Object.keys(row) as (keyof VillageOrderQuote)[]).every(key=>String(stored[key])===String(row[key])))this.villageOrders.delete(row.id);
    }));
    connection.db.ownActivePlaceable.onInsert((context, row) => incoming(context.event.id, () => this.placeableSession.setActive(row)));
    connection.db.ownActivePlaceable.onUpdate((context, _old, row) => incoming(context.event.id, () => this.placeableSession.setActive(row)));
    connection.db.ownActivePlaceable.onDelete((context, row) => incoming(context.event.id, () => this.placeableSession.deleteActive(row)));
    connection.db.ownOpenPlaceableContainerCells.onInsert((context, row) => incoming(context.event.id, () => this.placeableSession.setSlot(row)));
    connection.db.ownOpenPlaceableContainerCells.onUpdate((context, _old, row) => incoming(context.event.id, () => this.placeableSession.setSlot(row)));
    connection.db.ownOpenPlaceableContainerCells.onDelete((context, row) => incoming(context.event.id, () => this.placeableSession.deleteSlot(row)));
    connection.db.ownOpenStationFire.onInsert((context, row) => incoming(context.event.id, () => this.placeableSession.setStationFire(row)));
    connection.db.ownOpenStationFire.onUpdate((context, _old, row) => incoming(context.event.id, () => this.placeableSession.setStationFire(row)));
    connection.db.ownOpenStationFire.onDelete((context, row) => incoming(context.event.id, () => this.placeableSession.deleteStationFire(row)));
    connection.db.ownChatChannels.onInsert((context, row) => incoming(context.event.id, () => this.chatChannels.set(row.id, row)));
    connection.db.ownChatChannels.onUpdate((context, _old, row) => incoming(context.event.id, () => this.chatChannels.set(row.id, row)));
    connection.db.ownChatChannels.onDelete((context, row) => incoming(context.event.id, () => this.chatChannels.delete(row.id)));
    connection.db.visibleChatMessages.onInsert((context, row) => incoming(context.event.id, () => this.chatMessages.set(row.id, row)));
    connection.db.visibleChatMessages.onUpdate((context, _old, row) => incoming(context.event.id, () => this.chatMessages.set(row.id, row)));
    connection.db.visibleChatMessages.onDelete((context, row) => incoming(context.event.id, () => this.chatMessages.delete(row.id)));
    connection.db.visibleWorldSpeech.onInsert((context, row) => incoming(context.event.id, () => this.worldSpeech.set(row.id, row)));
    connection.db.visibleWorldSpeech.onUpdate((context, _old, row) => incoming(context.event.id, () => this.worldSpeech.set(row.id, row)));
    connection.db.visibleWorldSpeech.onDelete((context, row) => incoming(context.event.id, () => this.worldSpeech.delete(row.id)));
    connection.db.ownPlayerPrediction.onInsert((context, row) => incoming(context.event.id, () => this.setPredictionState(row)));
    connection.db.ownPlayerPrediction.onUpdate((context, _old, row) => incoming(context.event.id, () => this.setPredictionState(row)));
    connection.db.ownPlayerPrediction.onDelete((context) => incoming(context.event.id, () => { this.predictionState = null; }));
    spatial.playerJumpState.onInsert((context, row) => incoming(context.event.id, () => this.playerJumps.set(identityHex(row.identity), row)));
    spatial.playerJumpState.onUpdate((context, _old, row) => incoming(context.event.id, () => this.playerJumps.set(identityHex(row.identity), row)));
    spatial.playerJumpState.onDelete((context, row) => incoming(context.event.id, () => this.playerJumps.delete(identityHex(row.identity))));
    const looked = (id: string) => incoming(id, () => this.followSpyglass(connection));
    spatial.spyglassLook.onInsert(context => looked(context.event.id)); spatial.spyglassLook.onUpdate(context => looked(context.event.id));
    spatial.spyglassLook.onDelete(context => looked(context.event.id));
    spatial.playerPosition.onInsert((context, row) => incoming(context.event.id, () => this.setPosition(row)));
    spatial.playerPosition.onUpdate((context, _old, row) => incoming(context.event.id, () => this.setPosition(row)));
    spatial.playerPosition.onDelete((context, row) => incoming(context.event.id, () => {
      const id = identityHex(row.identity); this.positions.delete(id); this.visiblePlayers.delete(id); this.deletedPositionIds.add(id);
    }));
  }

  private setProfile(row: PlayerPublic): void {
    const id = identityHex(row.identity);
    this.profiles.set(id, row);
    this.presenceRevisionValue += 1;
    const position = this.positions.get(id);
    if (position !== undefined && position.spaceId === this.ownSpaceId) {
      this.visiblePlayers.set(id, position);
    } else this.visiblePlayers.delete(id);
  }
  private clearSpaceScopedCaches(destination?: number): void {
    // A room view can deliver an item, jump or another visitor before our own
    // position in the same transaction. Only discard rows from the previous space.
    const leave = <K, R extends { spaceId: number }>(rows: KeyedStore<K, R>) => {
      if (destination === undefined) { rows.clear(); return; }
      for (const [key, row] of rows.entries()) if (row.spaceId !== destination) rows.delete(key);
    };
    leave(this.positions); leave(this.visiblePlayers); leave(this.playerJumps); this.fishingCasts.clear(); this.passedMagicCasts.clear();
    this.resources.clear(); this.soil.clear(); this.crops.clear();
    leave(this.worldItems); leave(this.projectiles); leave(this.combatTargets); leave(this.campfires);
    leave(this.chests); leave(this.chestPlaceableSources); leave(this.placeables); this.surfaces.clear(); this.cellarExcavations.clear(); leave(this.npcs);
    this.wildlifeProfiles.clear(); this.outdoorEnemyProfiles.clear(); this.rogueEnemyProfiles.clear(); this.enemyAttacks.clear(); this.enemyFights.clear(); this.enemyPatches.clear(); this.hives.clear(); this.worldSpeech.clear();
    this.resourceRevisionValue += 1;
    this.cellarExcavationRevisionValue += 1;
  }
  private setPosition(row: PlayerPosition): void {
    const id = identityHex(row.identity);
    const ownRow = this.identity !== null && row.identity.isEqual(this.identity);
    if (ownRow && row.spaceId !== this.ownSpaceId) {
      this.ownSpaceId = row.spaceId;
      this.clearSpaceScopedCaches(row.spaceId);
      // A land and the island number their tiles alike: a window of the one is none of the other.
      this.clearTopsideSubscriptions();
    }
    this.positions.set(id, row);
    this.positionCommits.push(id, row);
    if ((ownRow || this.profiles.get(id) !== undefined) && row.spaceId === this.ownSpaceId) {
      this.visiblePlayers.set(id, row);
    } else this.visiblePlayers.delete(id);
    if (ownRow) {
      for (const player of this.positions) {
        const playerId = identityHex(player.identity);
        const ownPlayer = this.identity !== null && player.identity.isEqual(this.identity);
        if (player.spaceId === this.ownSpaceId && (ownPlayer || this.profiles.get(playerId) !== undefined)) {
          this.visiblePlayers.set(playerId, player);
        } else this.visiblePlayers.delete(playerId);
      }
      if (this.connection !== null) this.subscribeRegion(this.connection, row);
    }
  }
  private setPredictionState(row: PlayerPredictionState): void {
    this.predictionState = row;
    if (row.lastProcessedSequence > this.sequence) this.sequence = row.lastProcessedSequence;
    if (this.idleRefreshPending && row.lastProcessedSequence >= this.lastIdleSequence) {
      this.idleRefreshPending = false;
      this.inputRefreshAge = 0;
    }
    for (const [sequence, started] of this.sentAt) if (sequence <= row.lastProcessedSequence) {
      const sample = performance.now() - started;
      this.rttEmaMs = this.rttEmaMs === 0 ? sample : this.rttEmaMs * 0.8 + sample * 0.2;
      this.sentAt.delete(sequence);
    }
  }
  private setNpc(row: WorldNpc): void {
    this.npcs.set(row.id, row);
    this.npcCommits.push(row.id, row);
  }
  private setProjectile(row: WorldProjectile): void {
    const previous = this.projectiles.get(row.id);
    this.projectiles.set(row.id, row);
    if (previous !== undefined
      && previous.x === row.x && previous.y === row.y
      && previous.state === row.state
      && previous.velocityX === row.velocityX && previous.velocityY === row.velocityY) return;
    const observedTick = this.clock?.authorityTick ?? row.spawnedTick;
    const lastTick = this.lastProjectileAuthorityTicks.get(row.id);
    const authorityTick = lastTick !== undefined && observedTick <= lastTick
      ? lastTick + 1n
      : observedTick;
    this.lastProjectileAuthorityTicks.set(row.id, authorityTick);
    this.projectileCommits.push(row.id, { row, authorityTick });
  }
  private setConnectionNotice(connection: DbConnection, row: ConnectionNotice): void {
    const own = row.connectionId.isEqual(connection.connectionId);
    if (own && row.kind === CAMP_NOTICE && row.body === EDITOR_CAMP + this.identity?.toHexString()) return;
    if (row.kind === 'motd' && own) this.motd = row.body;
    // The account now plays on another device, or this connection may not enter the world: back to the camp.
    const elsewhere = !own && row.kind === 'motd' && this.accountSubject !== null && !isOwnConnection(row.connectionId.toHexString());
    if ((own && row.kind === CAMP_NOTICE || elsewhere) && !this.sentToCamp) { this.sentToCamp = true; this.onSentToCamp?.(); }
  }
  private hydrateGlobals(connection: DbConnection): void {
    this.incoming(connection, () => {
      if (!this.currentConnection(connection)) return;
      for (const row of connection.db.playerPublic.iter()) this.setProfile(row);
      for (const row of connection.db.playerAppearance.iter()) this.appearances.set(identityHex(row.identity), row);
      this.fishingCasts.clear(); this.passedMagicCasts.clear();
      this.clock = [...connection.db.worldClock.iter()][0] ?? null;
      this.readEnvironment(connection);
      this.wind = [...connection.db.worldWind.iter()][0] ?? null;
      this.worldSeed = [...connection.db.worldSeed.iter()][0] ?? null;
      this.globalsHydrated = true;
      this.refreshContent(connection);
      this.maybeGameplayReady(connection); this.onChanged();
    });
  }

  private scheduleContentRefresh(connection: DbConnection): void {
    if (!this.currentConnection(connection)) return;
    if (this.contentRefreshQueued) return;
    this.contentRefreshQueued = true;
    queueMicrotask(() => {
      if (!this.currentConnection(connection)) return;
      this.contentRefreshQueued = false;
      this.refreshContent(connection);
      this.maybeGameplayReady(connection); this.onChanged();
    });
  }

  /** The doors of found places stand among the others; the table of doors that everybody reads does not have them. */
  private refreshPrivatePlaces(connection: DbConnection): void {
    const before = this.content.privateDoors;
    this.content.setPrivatePlaces(connection.db.ownPrivatePlaces.iter());
    const now = this.content.privateDoors;
    for (const { id } of before) if (!now.some((door) => door.id === id)) this.portals.delete(id);
    for (const { id, kind, fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY } of now) this.portals.set(id, { id, kind, fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY });
  }
  private refreshContent(connection: DbConnection): void {
    this.contentTrial = null;
    const previousRegistry = this.content.state.registry;
    const head = connection.db.contentHead.packId.find('live') as ContentHead | null;
    if (this.contentRows !== 'here' && head !== null && this.content.needsRows(head)) { this.subscribeContentRows(connection); return; }
    const rows = this.contentRows === 'here' ? [...connection.db.runtimeContentDefinitions.iter()] as RuntimeContentDefinition[] : null;
    const priorWasContentError = this.error === 'content_engine_update_required'
      || this.error === 'content_registry_invalid';
    const state = this.content.update(head, rows);
    // Doors lead between places by name, and the places they lead from come with the content.
    this.refreshPrivatePlaces(connection);
    if (state.status === 'engine_update_required') this.error = 'content_engine_update_required';
    else if (state.status === 'invalid') this.error = 'content_registry_invalid';
    else if (priorWasContentError) this.error = null;
    if (state.status === 'ready' && state.registry !== previousRegistry) {
      const position = this.ownPosition();
      if (position !== null) this.subscribeRegion(connection, position, true);
    }
  }
  private setHome(connection: DbConnection, home: Homestead): void {
    const cave = connection.db.ownCellarCave.spaceId.find(home.spaceId);
    this.homesteads.set(home.spaceId, cave === null ? home : { ...home, caveSeed: cave.seed });
  }
  private hydrateCellarExcavations(connection: DbConnection, spaceId: number): void {
    this.cellarExcavations.clear();
    for (const row of connection.db.cellarExcavation.iter()) {
      if (row.spaceId === spaceId) this.cellarExcavations.set(row.id, row);
    }
    this.cellarExcavationRevisionValue += 1;
  }
  private hydrateSelf(connection: DbConnection): void {
    this.predictionState = [...connection.db.ownPlayerPrediction.iter()][0] ?? null;
    this.playerCells.clear(); for (const row of connection.db.ownPlayerContainerCells.iter()) this.playerCells.set(row);
    this.knownRecipes.clear(); for (const row of connection.db.ownKnownRecipes.iter()) this.knownRecipes.set(row.recipeId, row);
    const cursor = [...connection.db.ownInventoryCursor.iter()][0];
    this.inventoryCursor = cursor === undefined ? null : {
      itemKind: cursor.itemKind, quantity: cursor.quantity, durability: cursor.durability, lit: cursor.lit, ...contentsOf(cursor),
    };
    this.hearthStashOpen=[...connection.db.ownActiveHearthStash.iter()].some(row=>row.connectionId.toHexString()===connection.connectionId?.toHexString());
    this.shipHolds.clear();
    for (const row of connection.db.ownShipHolds.iter()) this.shipHolds.set(row.boatId, row);
    this.filledCells.clear(); for (const row of connection.db.ownFilledContainerCells.iter()) this.filledCells.set(row);
    this.boardOrders.clear(); for (const row of connection.db.ownBoardOrders.iter()) this.boardOrders.set(row.id, row);
    this.villageWorks.clear(); for (const row of connection.db.villageWork.iter()) this.villageWorks.set(row.id, row);
    this.villageThanks.clear(); for (const row of connection.db.villageThanks.iter()) this.villageThanks.set(row.identity.toHexString(), row);
    this.villageGift.clear(); for (const row of connection.db.ownVillageGift.iter()) this.villageGift.set('own', row);
    this.parcels.clear(); for (const row of connection.db.ownParcels.iter()) this.parcels.set(row.id, row);
    this.letters.clear(); for (const row of connection.db.ownLetters.iter()) this.letters.set(row.id, row);
    this.mailChoice.clear(); for (const row of connection.db.ownMailChoice.iter()) this.mailChoice.set('own', row);
    this.shutOut.clear(); for (const row of connection.db.ownShutOut.iter()) this.shutOut.set(row.id, row);
    this.fishRecords.clear(); for (const row of connection.db.ownFishRecords.iter()) this.fishRecords.set(row.id, row);
    this.treasure.clear(); for (const row of connection.db.ownTreasureSpot.iter()) this.treasure.set('own', row);
    this.rest.clear(); for (const row of connection.db.ownRest.iter()) this.rest.set('own', row);
    this.fishBest.clear(); for (const row of connection.db.fishBest.iter()) this.fishBest.set(row.itemKind, row);
    this.friends.clear(); for (const row of connection.db.ownFriends.iter()) this.friends.set(row.id, row);
    this.party.clear(); for (const row of connection.db.ownParty.iter()) this.party.set(row.identity.toHexString(), row);
    this.partyInvites.clear(); for (const row of connection.db.ownPartyInvites.iter()) this.partyInvites.set(row.partyId, row);
    this.villageOrders.clear();for(const row of connection.db.ownVillageOrders.iter())this.villageOrders.set(row.id,row);
    this.placeableSession.hydrate([...connection.db.ownActivePlaceable.iter()][0] ?? null, connection.db.ownOpenPlaceableContainerCells.iter(),
      [...connection.db.ownOpenStationFire.iter()][0] ?? null);
    for (const row of connection.db.ownChatChannels.iter()) this.chatChannels.set(row.id, row);
    for (const row of connection.db.visibleChatMessages.iter()) this.chatMessages.set(row.id, row);
    this.sessionChatNotices.clear();
    for (const row of connection.db.ownSessionChatNotices.iter()) {
      if (row.recipientConnectionId.isEqual(connection.connectionId)) this.sessionChatNotices.set(row.id, row);
    }
    for (const row of connection.db.visibleWorldSpeech.iter()) this.worldSpeech.set(row.id, row);
    this.motd = null;
    for (const row of connection.db.ownConnectionNotices.iter()) this.setConnectionNotice(connection, row);
    this.survival = [...connection.db.ownSurvival.iter()][0] ?? null;
    this.cookingJob = [...connection.db.ownCookingJob.iter()][0] ?? null;
    this.fishingCast = [...connection.db.ownFishingCast.iter()][0] ?? null;
    this.stats = [...connection.db.ownStats.iter()][0] ?? null;
    this.wallet = [...connection.db.ownWallet.iter()][0] ?? null;
    this.tradeSession = [...connection.db.ownTradeSession.iter()][0] ?? null;
    this.tradeOffers.clear(); for (const row of connection.db.ownTradeOffers.iter()) this.tradeOffers.set(row.id, row);
    this.refreshPrivatePlaces(connection);
    this.forest = [...connection.db.ownForestPaths.iter()][0];
    this.activeDialogue = [...connection.db.ownActiveDialogue.iter()][0] ?? null; this.questTalk = [...connection.db.ownQuestTalk.iter()][0] ?? null; this.takeOwnShown(connection.db.ownShown.iter()); this.ownScene = [...connection.db.ownScene.iter()][0] ?? null; this.ownRoomsSeen = [...connection.db.ownRoomsSeen.iter()]; this.ownSeaKnown = [...connection.db.ownSeaKnown.iter()]; this.ownGuilds = [...connection.db.ownGuilds.iter()];
    const currentHomestead = [...connection.db.ownCurrentHomestead.iter()][0];
    if (currentHomestead !== undefined) this.setHome(connection, currentHomestead);
    this.activeFarmUpgrades.clear(); this.homesteadUpgrades.clear();
    for (const row of connection.db.ownHomesteadUpgrades.iter()) this.homesteadUpgrades.set(row.id, row);
    for (const row of connection.db.activeFarmUpgrades.iter()) this.activeFarmUpgrades.set(row.id, row);
    this.homesteadMembers.clear();
    for (const row of connection.db.ownHomesteadMembers.iter()) this.homesteadMembers.set(row.id, row);
    this.quests.clear(); for (const row of connection.db.ownPlayerQuests.iter()) this.quests.set(row.id, row);
    this.questBaselines.clear(); for (const row of connection.db.ownPlayerQuestBaselines.iter()) this.questBaselines.set(row.id, row);
    this.questRuns.clear(); for (const row of connection.db.ownPlayerQuestRuns.iter()) this.questRuns.set(row.id, row);
    this.playerStatistics.clear(); for (const row of connection.db.ownPlayerStatistics.iter()) this.playerStatistics.set(row.id, row);
    this.statisticMilestones.clear(); for (const row of connection.db.ownPlayerStatisticMilestones.iter()) this.statisticMilestones.set(row.id, row);
    this.outdoorRewards.clear(); this.outdoorRewardsRevision++;for(const row of connection.db.ownOutdoorRewards.iter())this.outdoorRewards.set(row.id,row);
    this.combatState=[...connection.db.ownCombatState.iter()][0]??null;
    this.equipmentSkillPriority=[...connection.db.ownEquipmentPreferences.iter()][0]?.skillPriority??[];
    this.skillTracks.clear(); for (const row of connection.db.ownPlayerSkillTracks.iter()) this.skillTracks.set(row.id, row);
    this.activeFarmSkillNodes.clear(); for (const row of connection.db.activeFarmSkillNodes.iter()) this.activeFarmSkillNodes.set(row.id, row);
    this.skillNodes.clear(); for (const row of connection.db.ownPlayerSkillNodes.iter()) this.skillNodes.set(row.id, row);
    this.questWorldItems.clear(); for (const row of connection.db.ownQuestWorldItems.iter()) this.questWorldItems.set(row.id, row);
    this.thought = [...connection.db.ownPlayerThought.iter()][0] ?? null;
    this.shopHunger.clear(); for (const row of connection.db.ownShopHunger.iter()) this.shopHunger.set(row.id, row);
    this.shopSpared.clear(); for (const row of connection.db.ownShopSpared.iter()) this.shopSpared.set(row.id, row);
    this.effects.clear(); for (const row of connection.db.ownEffects.iter()) this.effects.set(row.id, row);
    this.rogueRun = [...connection.db.ownRogueRun.iter()][0] ?? null; this.delveState = [...connection.db.ownDelveState.iter()][0] ?? null;
    this.rogueRoomExits.clear(); for (const row of connection.db.ownRogueRoomExits.iter()) this.rogueRoomExits.set(row.id, row);
    this.rogueRewardOffers.clear(); for (const row of connection.db.ownRogueRewardOffers.iter()) this.rogueRewardOffers.set(row.id, row);
    this.rogueRunUpgrades.clear(); for (const row of connection.db.ownRogueRunUpgrades.iter()) this.rogueRunUpgrades.set(row.id, row);
    this.delveRecord = [...connection.db.ownDelveRecord.iter()][0] ?? null;
    this.delveWins.clear(); for (const row of connection.db.delveWins.iter()) this.delveWins.set(identityHex(row.identity), row.wins);
    this.characterProfile = [...connection.db.ownCharacterProfile.iter()][0] ?? null;
    this.membership = [...connection.db.ownMembership.iter()][0] ?? null;
    if (this.identity !== null) { const row = roomRows(connection).playerPosition.identity.find(this.identity); if (row !== null) this.setPosition(row); }
  }
}
