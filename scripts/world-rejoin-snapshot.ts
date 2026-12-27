import { createHash } from 'node:crypto';
import {
  compareDurableWorldSnapshots,
  DURABLE_WORLD_SNAPSHOT_VERSION,
  type DurableWorldSnapshot,
  type WorldStateParityIssue,
} from '../packages/tools/src/world-state-parity.js';
import { legacyGlobalSlotToCell } from '../packages/sim/src/container-addressing.js';

export const WORLD_REJOIN_SNAPSHOT_VERSION = 2 as const;

export const RETIRED_CHEST_ACCESSORS = Object.freeze([
  'worldChest',
  'ownActiveChest',
  'ownOpenChestSlots',
] as const);

export const OBSERVER_EFFECT_STATISTICS = Object.freeze([
  'connections_opened',
  'world_entries',
  'time_played',
] as const);

/** These rows are deliberately not continuity evidence: connecting creates or
 * clears them, or they represent an in-flight/session-only UI interaction. An entry tagged `introducedWith` names a
 * view that release added; a snapshot captured before it (by the previous release's tooling) lacks exactly those. */
export const PRE_LIVING_REJOIN_EXCLUSIONS = Object.freeze([
  { accessor: 'activeFarmSkillNodes', reason: 'derived estate presentation; durable personal ranks are covered by ownPlayerSkillNodes' },
  { accessor: 'activeFarmUpgrades', reason: 'derived estate presentation; durable owned upgrades are covered by ownHomesteadUpgrades' },
  { accessor: 'connectionPresenceV2', reason: 'transport presence lease; connecting necessarily replaces it' },
  { accessor: 'playerPublic.online/lastActiveAtMicros', reason: 'presence projection fields changed by the read-only reconnect act' },
  { accessor: 'contentHead.updatedAt', reason: 'first-connect bootstrap seed uses the independent host wall clock' },
  { accessor: 'ownStats.regenTick', reason: 'regeneration scheduler cursor advances with world time while all stat values and remainders remain exact' },
  { accessor: 'ownConnectionNotices', reason: 'ephemeral per-connection inbox' },
  { accessor: 'ownSessionChatNotices', reason: 'ephemeral per-connection chat inbox' },
  { accessor: 'ownPlayerPrediction', reason: 'movement acknowledgement/session sequencing' },
  { accessor: 'ownFishingCast', reason: 'in-flight action canceled or settled across disconnect' },
  { accessor: 'ownTradeSession', reason: 'in-flight player session canceled on disconnect' },
  { accessor: 'ownTradeOffers', reason: 'rows owned by the excluded in-flight trade session' },
  { accessor: 'ownActiveDialogue', reason: 'session UI selection' },
  { accessor: 'ownActiveHearthStash', reason: 'connection-bound stash UI session; contents are preserved through ownHearthStashSlots' },
  { accessor: 'ownCombatState', reason: 'connection-bound dodge/block action and recovery timing; durable health and stamina remain in ownStats' },
  { accessor: 'worldChest', reason: 'temporary legacy mirror; durable container state is proven through generic placeables' },
  { accessor: 'ownActiveChest', reason: 'legacy in-flight container UI session' },
  { accessor: 'ownOpenChestSlots', reason: 'legacy in-flight container UI session' },
  { accessor: 'ownActivePlaceable', reason: 'in-flight container UI session' },
  { accessor: 'ownOpenPlaceableSlots', reason: 'in-flight container UI session; durable owned slots use ownPlacedPlaceableSlots' },
  { accessor: 'ownOpenPlaceableContainerCells', reason: 'in-flight container UI session (container cells); durable owned cells use ownPlacedPlaceableContainerCells', introducedWith: 'container_cells' },
  { accessor: 'visibleWorldSpeech', reason: 'short-lived presentation event' },
  { accessor: 'observer statistics', reason: 'connections_opened, world_entries, and time_played are changed by the read-only reconnect act itself' },
] as const);

/** The exclusion list a snapshot captured before the container-cell release carries: the pre-Living World list without the
 * entries introduced with it, in the same order and byte-identical otherwise. */
export const PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS = Object.freeze(
  PRE_LIVING_REJOIN_EXCLUSIONS.filter((exclusion) => !('introducedWith' in exclusion)),
);

export const PRE_INDUSTRY_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_LIVING_REJOIN_EXCLUSIONS,
  { accessor: 'ownInnBoard', reason: 'shared town notice and revision can change with other players; personal wallet and inventory remain exact' },
] as const);

export const PRE_STATION_FIRE_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_INDUSTRY_REJOIN_EXCLUSIONS,
  { accessor: 'activeRailway', reason: 'viewer-specific moving trains and seats change on disconnect and during travel' },
  { accessor: 'ownWorkshop', reason: 'current-space machine state advances on occupied ticks, including automatic processing and freight' },
] as const);

export const PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_STATION_FIRE_REJOIN_EXCLUSIONS,
  { accessor: 'ownOpenStationFire', reason: 'in-flight station UI session; the fire of the open furnace or campfire moves with the clock' },
] as const);

export const PRE_QUEST_TALK_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS,
  { accessor: 'visitedWorkshop', reason: "somebody else's workshop where the viewer is; its owner and its machines change it at any time" },
  { accessor: 'visitedMachine', reason: "the running machines of somebody else's workshop near the viewer" },
] as const);

export const PRE_OWN_SHOWN_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_QUEST_TALK_REJOIN_EXCLUSIONS,
  { accessor: 'ownQuestTalk', reason: 'what the person spoken with says; follows ownActiveDialogue' },
] as const);

export const PRE_OWN_SCENE_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_OWN_SHOWN_REJOIN_EXCLUSIONS,
  { accessor: 'ownShown', reason: 'derived from the content and ownPlayerQuestRuns, which is covered exactly' },
] as const);

export const PRE_GRIMOIRE_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_OWN_SCENE_REJOIN_EXCLUSIONS,
  { accessor: 'ownScene', reason: 'the step of a scene that plays for a moment; a scene waits for its player and goes on by itself' },
] as const);

export const PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_GRIMOIRE_REJOIN_EXCLUSIONS,
  { accessor: 'ownNearbySpellPages', reason: 'derived spatial view of unclaimed spell page glints within reach of the character position' },
] as const);

/** The world before the crossing north knew the same list. */
export const PRE_CROSSING_REJOIN_EXCLUSIONS = PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS;

export const PRE_FRIENDS_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS,
  { accessor: 'ownBoardOrders', reason: 'orders of a village, which change with the day and with what others bring; wallet and inventory remain exact' },
] as const);

export const PRE_VILLAGE_GIFTS_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_FRIENDS_REJOIN_EXCLUSIONS,
  { accessor: 'ownPartyInvites', reason: 'invitations that end by themselves after two minutes' },
] as const);

export const PRE_FISH_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_VILLAGE_GIFTS_REJOIN_EXCLUSIONS,
  { accessor: 'villageWork', reason: 'what everybody has given for a wish of a village; others can add to it at any time, and ownVillageGift remains exact' },
  { accessor: 'villageThanks', reason: 'names and titles of those who gave most; follows the gifts of others too' },
  { accessor: 'seaDrift', reason: 'goods and wrecks afloat come and sink by the clock and belong to nobody' },
  { accessor: 'seaHunt', reason: 'a hunt at sea lasts for minutes and ends without its helmsman; damage to the ship is in its own row' },
  { accessor: 'passageRider', reason: 'a place aboard a ferry or a friend\'s ship; the timetable and the ship move it, playerPosition is covered exactly' },
  { accessor: 'ownFarmVisits', reason: 'who knocked at a farm or may look round today; every row ends by itself, and the way in of a farm is covered by ownCurrentHomestead' },
] as const);

/** The list of 0.111, before the law of the town and the runs of the Delve. */
export const PRE_TOWN_LAW_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_FISH_REJOIN_EXCLUSIONS,
  { accessor: 'fishBest', reason: 'the heaviest fish of everybody; others can catch a heavier one at any time, and ownFishRecords remains exact' },
  { accessor: 'ownFarmhands', reason: 'hired hands work on, spend their wage by the hour and fill their basket; the wallet and the chests remain exact' },
  { accessor: 'ownRest', reason: 'the extra experience that waits for somebody who was away; it grows with every hour out of the world' },
] as const);

/** The list of 0.113, before things were thrown. */
export const PRE_THROWING_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_TOWN_LAW_REJOIN_EXCLUSIONS,
  { accessor: 'ownDelveState', reason: 'the run one is in: its rooms, waves and finds go on with the clock and with friends; what is brought home is in the inventory and in ownDelveRecord' },
  { accessor: 'ownTownLock', reason: 'the lock somebody works at just now; letting go or leaving ends it, and what came out of it is covered by ownTownLaw' },
  { accessor: 'ownPrivateAreas', reason: 'where somebody is welcome and whether they stand where they should not be, worked out anew from the hour, the place and their quests' },
  { accessor: 'ownNightShop', reason: 'the shopkeeper somebody has just called out of bed; leaving the game ends it, and one knocks again' },
] as const);

export const PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_THROWING_REJOIN_EXCLUSIONS,
  { accessor: 'nearDarts', reason: 'nearby darts in flight disappear on landing and carry no character information' },
  { accessor: 'nearLures', reason: 'pebbles that fly or lie near by; each is forgotten a minute after it landed' },
  { accessor: 'ownLockCrack', reason: 'the cracks in a chest somebody strikes at; they count for a minute, and what came out of it is in the inventory and in ownTownLaw' },
] as const);

export const PRE_PRIVATE_PLACES_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS,
  { accessor: 'ownUntoldRecipes', reason: 'the goods of recipes in ownKnownRecipes, which is covered exactly; a release can change them' },
] as const);

export const PRE_SHOP_SHELF_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_PRIVATE_PLACES_REJOIN_EXCLUSIONS,
  { accessor: 'ownPrivatePlaces', reason: 'derived room plans can change with a release and are verified separately by the publisher' },
  ...[
    'roomPlayerPosition', 'roomPlayerJumpState', 'roomWorldItem',
    'roomWorldProjectile', 'roomWorldPlaceable', 'roomWorldChest',
    'roomWorldCombatTarget', 'roomWorldNpc', 'roomMagicCast',
    'roomSpellState', 'roomTravelCast', 'roomTravelPassage',
    'roomSpyglassLook', 'roomClimbingRope', 'roomWorldCampfireState',
  ].map(accessor => ({ accessor, reason: 'current room visibility follows the active connection and its position' })),
] as const);

export const WORLD_REJOIN_EXCLUSIONS = Object.freeze([
  ...PRE_SHOP_SHELF_REJOIN_EXCLUSIONS,
  { accessor: 'ownShopShelf', reason: 'the furniture for sale at the shop one is talking to; it is kept by the shop and shown again with the next talk' },
] as const);

const knownExclusions = [
  WORLD_REJOIN_EXCLUSIONS, PRE_SHOP_SHELF_REJOIN_EXCLUSIONS, PRE_PRIVATE_PLACES_REJOIN_EXCLUSIONS, PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS, PRE_THROWING_REJOIN_EXCLUSIONS, PRE_TOWN_LAW_REJOIN_EXCLUSIONS, PRE_FISH_REJOIN_EXCLUSIONS, PRE_VILLAGE_GIFTS_REJOIN_EXCLUSIONS, PRE_FRIENDS_REJOIN_EXCLUSIONS, PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS, PRE_GRIMOIRE_REJOIN_EXCLUSIONS, PRE_OWN_SCENE_REJOIN_EXCLUSIONS, PRE_OWN_SHOWN_REJOIN_EXCLUSIONS, PRE_QUEST_TALK_REJOIN_EXCLUSIONS, PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS, PRE_STATION_FIRE_REJOIN_EXCLUSIONS, PRE_INDUSTRY_REJOIN_EXCLUSIONS, PRE_LIVING_REJOIN_EXCLUSIONS, PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS, PRE_TOWN_LAW_REJOIN_EXCLUSIONS,
] as const;

/** Accept only exact lists emitted by current or previous release tooling. */
function acceptedRejoinExclusions(exclusions: unknown): boolean {
  const serialized = JSON.stringify(exclusions);
  return knownExclusions.some(list => serialized === JSON.stringify(list));
}

export type RejoinCoverageCategory =
  | 'inventory' | 'equipment' | 'profile' | 'economy' | 'survival'
  | 'progression' | 'homestead' | 'position' | 'spawn' | 'containers'
  | 'world_session' | 'social' | 'world_revision';

export interface RejoinTableCoverage {
  readonly accessor: string;
  readonly categories: readonly RejoinCoverageCategory[];
  readonly cardinality: 'exactly_one' | 'at_least_one' | 'zero_or_more';
  readonly identityScoped: boolean;
  readonly identityField?: 'identity' | 'owner' | 'placedBy';
  readonly query: 'identity' | 'caller_view';
  /** Earlier saved snapshots may lack these views. Fresh captures always require them. */
  readonly introducedWith?: 'container_cells' | 'ship_holds' | 'freight' | 'farm_life' | 'spell_bar' | 'delve_record' | 'travel' | 'trades' | 'hot_work' | 'bench_work' | 'alchemy' | 'quest_stages' | 'spell_ingredients' | 'filled_containers' | 'shop_hunger' | 'forest_paths' | 'rooms_seen' | 'sea_known' | 'ship_outfit' | 'guilds' | 'grimoire' | 'friends' | 'village_gifts' | 'parcels' | 'mail' | 'fish_records' | 'treasure_maps' | 'market_stalls' | 'town_law' | 'local_standing' | 'farm_cave' | 'island_camp';
}

/** Mirrors the durable portion of OverworldConnection.subscribeSelf plus its
 * identity-filtered public profile/appearance and the overflow/spawn views
 * required by the continuity invariant. The additive `ownPlayerSpawn` view is
 * caller-private; missing or stale deployed bindings still fail closed. */
export const REQUIRED_REJOIN_TABLES: readonly RejoinTableCoverage[] = Object.freeze([
  { accessor: 'liveMapDocument', categories: ['world_revision'], cardinality: 'exactly_one', identityScoped: false, query: 'caller_view' },
  { accessor: 'contentHead', categories: ['world_revision'], cardinality: 'exactly_one', identityScoped: false, query: 'caller_view' },
  { accessor: 'spaceAdminFlag', categories: ['world_revision'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'playerPublic', categories: ['profile'], cardinality: 'exactly_one', identityScoped: true, query: 'identity' },
  { accessor: 'playerAppearance', categories: ['profile'], cardinality: 'exactly_one', identityScoped: true, query: 'identity' },
  { accessor: 'playerPosition', categories: ['position'], cardinality: 'exactly_one', identityScoped: true, query: 'identity' },
  { accessor: 'worldPlaceable', categories: ['containers'], cardinality: 'zero_or_more', identityScoped: true, identityField: 'placedBy', query: 'identity' },
  { accessor: 'ownPlacedPlaceableSlots', categories: ['containers'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownPlacedPlaceableContainerCells', categories: ['containers'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'container_cells' },
  { accessor: 'ownPlacedPlaceableDamage', categories: ['containers'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownPlayerSpawn', categories: ['spawn'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownSurvival', categories: ['survival'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownCookingJob', categories: ['survival'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownStats', categories: ['survival'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownWallet', categories: ['economy'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownShopHunger', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'shop_hunger' },
  { accessor: 'ownShopSpared', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'shop_hunger' },
  { accessor: 'ownEffects', categories: ['survival', 'progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownRogueRun', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownRogueRoomExits', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownRogueRewardOffers', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownRogueRunUpgrades', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  // Frozen since the container-cell move (a character created after it has no legacy rows); still compared exactly.
  { accessor: 'ownInventorySlots', categories: ['inventory', 'equipment'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerContainerCells', categories: ['inventory', 'equipment', 'containers'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'container_cells' },
  { accessor: 'ownInventoryCursor', categories: ['inventory'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownInventoryOverflow', categories: ['inventory'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownShipment', categories: ['inventory', 'economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'freight' },
  { accessor: 'ownShipHolds', categories: ['inventory', 'containers'], cardinality: 'zero_or_more', identityScoped: true, identityField: 'owner', query: 'caller_view', introducedWith: 'ship_holds' },
  // Parts of a ship are bought and used up; everybody sees them, so nobody's own view narrows the table.
  { accessor: 'shipOutfit', categories: ['inventory', 'containers'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'ship_outfit' },
  { accessor: 'ownFilledContainerCells', categories: ['inventory', 'containers'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'filled_containers' },
  { accessor: 'ownHearthStashSlots', categories: ['containers', 'inventory'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownEquipmentPreferences', categories: ['equipment'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownOutdoorRewards', categories: ['inventory', 'progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownVillageOrders', categories: ['economy', 'progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownKnownRecipes', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownAnimalFriends', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'farm_life' },
  { accessor: 'ownAnimalProduce', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'farm_life' },
  { accessor: 'ownPlayerIndustry', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'trades' },
  { accessor: 'ownHotWork', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'hot_work' },
  { accessor: 'ownBenchWork', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'bench_work' },
  { accessor: 'ownAlchemy', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'alchemy' },
  { accessor: 'ownPlayerQuests', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerQuestBaselines', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerQuestRuns', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'quest_stages' },
  { accessor: 'ownRoomsSeen', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'rooms_seen' },
  { accessor: 'ownForestPaths', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'forest_paths' },
  { accessor: 'ownSeaKnown', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'sea_known' },
  { accessor: 'ownGuilds', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'guilds' },
  { accessor: 'ownPlayerStatistics', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerStatisticMilestones', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerSkillTracks', categories: ['progression'], cardinality: 'at_least_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownSpells', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'spell_bar' },
  { accessor: 'ownSpellCasts', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'spell_ingredients' },
  { accessor: 'ownGrimoire', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'grimoire' },
  { accessor: 'ownBookbindingJobs', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'grimoire' },
  { accessor: 'ownDelveRecord', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'delve_record' },
  { accessor: 'delveWins', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'identity', introducedWith: 'delve_record' },
  { accessor: 'ownTravel', categories: ['progression'], cardinality: 'exactly_one', identityScoped: false, query: 'caller_view', introducedWith: 'travel' },
  { accessor: 'ownPlayerSkillNodes', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownQuestWorldItems', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownPlayerThought', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownCharacterProfile', categories: ['profile'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownMembership', categories: ['profile'], cardinality: 'exactly_one', identityScoped: true, query: 'caller_view' },
  { accessor: 'ownIslandCamp', categories: ['homestead'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'island_camp' },
  { accessor: 'ownCampHistory', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'island_camp' },
  { accessor: 'ownCellarCave', categories: ['homestead'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'farm_cave' },
  { accessor: 'ownCurrentHomestead', categories: ['homestead'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownHomesteadUpgrades', categories: ['homestead'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownHomesteadMembers', categories: ['homestead'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
  { accessor: 'ownFriends', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'friends' },
  { accessor: 'ownParty', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'friends' },
  { accessor: 'ownVillageGift', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'village_gifts' },
  { accessor: 'ownParcels', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'parcels' },
  // A stall somebody has paid for and the goods laid out there: everybody sees them, the check compares one's own.
  { accessor: 'marketStall', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: true, identityField: 'owner', query: 'identity', introducedWith: 'market_stalls' },
  { accessor: 'marketGood', categories: ['inventory', 'economy'], cardinality: 'zero_or_more', identityScoped: true, identityField: 'owner', query: 'identity', introducedWith: 'market_stalls' },
  { accessor: 'ownMarketTill', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: true, identityField: 'owner', query: 'caller_view', introducedWith: 'market_stalls' },
  { accessor: 'ownLetters', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'mail' },
  { accessor: 'ownMailChoice', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'mail' },
  { accessor: 'ownShutOut', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'mail' },
  { accessor: 'ownFishRecords', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'fish_records' },
  { accessor: 'ownTreasureSpot', categories: ['progression'], cardinality: 'zero_or_more', identityScoped: true, query: 'caller_view', introducedWith: 'treasure_maps' },
  // What lies under the coat, what was taken and sold today, and what the town remembers. See IN_FLIGHT_TOWN_FIELDS.
  { accessor: 'ownLocalStanding', categories: ['economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'local_standing' },
  { accessor: 'ownTownLaw', categories: ['inventory', 'economy'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view', introducedWith: 'town_law' },
  { accessor: 'ownChatChannels', categories: ['social'], cardinality: 'at_least_one', identityScoped: false, query: 'caller_view' },
  { accessor: 'visibleChatMessages', categories: ['social'], cardinality: 'zero_or_more', identityScoped: false, query: 'caller_view' },
]);

export interface WorldRejoinIdentitySnapshot {
  readonly label: string;
  readonly identity: string;
  readonly tables: Readonly<Record<string, readonly unknown[]>>;
}

export interface WorldRejoinSnapshot {
  readonly formatVersion: typeof WORLD_REJOIN_SNAPSHOT_VERSION;
  readonly database: string;
  readonly capturedAt: string;
  readonly exclusions: typeof knownExclusions[number];
  readonly identities: readonly WorldRejoinIdentitySnapshot[];
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function identityHex(value: unknown): string | null {
  const source = record(value);
  const method = source?.['toHexString'];
  if (typeof method !== 'function') return null;
  const result = Reflect.apply(method, value, []) as unknown;
  return typeof result === 'string' ? result : null;
}

const CREDENTIAL_FIELD = /^(?:token|accessToken|refreshToken|idToken|authorization)$/i;

export function assertNoCredentialMaterial(value: unknown): void {
  if (Array.isArray(value)) {
    for (const child of value) assertNoCredentialMaterial(child);
    return;
  }
  const source = record(value);
  if (source === null) return;
  for (const [key, child] of Object.entries(source)) {
    if (CREDENTIAL_FIELD.test(key)) throw new Error(`credential_material_in_snapshot:${key}`);
    assertNoCredentialMaterial(child);
  }
}

export function normalizeRejoinValue(value: unknown): unknown {
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  if (value instanceof Uint8Array) return { $bytes: Buffer.from(value).toString('hex') };
  if (Array.isArray(value)) return value.map(normalizeRejoinValue);
  const identity = identityHex(value);
  if (identity !== null) return { $identity: identity };
  const source = record(value);
  if (source === null) return value;
  const timestamp = source['microsSinceUnixEpoch'];
  if (typeof timestamp === 'bigint') return { $timestampMicros: timestamp.toString() };
  return Object.fromEntries(Object.entries(source)
    .filter(([, child]) => child !== undefined && typeof child !== 'function')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => [key, normalizeRejoinValue(child)]));
}

/** Preserve exact map continuity when the public document retires: compare its SHA-256 and every audit pin. */
export function mapHeadContinuityRows(rows: readonly unknown[]): readonly unknown[] {
  return rows.map(row => {
    const source = record(row);
    if (source === null || typeof source['documentJson'] !== 'string') return row;
    const { documentJson, ...metadata } = source;
    return { ...metadata, documentHash: createHash('sha256').update(documentJson).digest('hex') };
  });
}

/** What hands and guards are doing at this moment. Leaving the game ends it, and then a guard remembers the face (`soughtUntil`). Trust is worked out. */
const IN_FLIGHT_TOWN_FIELDS: ReadonlySet<string> = new Set(['handGood', 'handStage', 'handSinceTick', 'handDueTick', 'soughtStage', 'soughtDueTick', 'guard', 'soughtUntil', 'trust']);
/** The lasting part of the row. Whoever has only just reached for something has none: their row ends with that. */
function lastingTownRows(rows: readonly unknown[]): readonly unknown[] {
  return rows.map(row => Object.fromEntries(Object.entries(record(row) ?? {}).filter(([key]) => !IN_FLIGHT_TOWN_FIELDS.has(key))))
    .filter(row => Object.values(row).some(value => Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? value !== '' : Number(value) !== 0));
}

function normalizedRows(accessor: string, rows: readonly unknown[]): readonly unknown[] {
  if (accessor === 'liveMapDocument') rows = mapHeadContinuityRows(rows);
  if (accessor === 'ownTownLaw') rows = lastingTownRows(rows);
  // Observer-effect counters (and the milestones they cross) move because the release's own reconnects count as
  // connections and world entries; a milestone such as world_entries 500 can be crossed mid-release.
  const filtered = accessor !== 'ownPlayerStatistics' && accessor !== 'ownPlayerStatisticMilestones' ? rows : rows.filter((row) => {
    const kind = record(row)?.['statisticKind'];
    return typeof kind !== 'string' || !(OBSERVER_EFFECT_STATISTICS as readonly string[]).includes(kind);
  });
  const withoutPresenceFields = accessor !== 'playerPublic' && accessor !== 'ownFriends' && accessor !== 'ownParty' ? filtered : filtered.map((row) => {
    const source = record(row);
    if (source === null) return row;
    return Object.fromEntries(Object.entries(source).filter(([key]) => (
      key !== 'online' && key !== 'lastActiveAtMicros'
    )));
  });
  // Coming back aboard a ship gives its hold a number, and nothing else changes: its goods are still in the row.
  const withoutHoldNumber = accessor !== 'ownShipHolds' ? withoutPresenceFields : withoutPresenceFields.map((row) => {
    return Object.fromEntries(Object.entries(record(row) ?? {}).filter(([key]) => key !== 'container'));
  });
  // A legacy database has no content head until the transitional module's
  // first authenticated connection. The isolated restore and production seed
  // identical content at different wall-clock instants, so that one timestamp
  // is not continuity evidence. Keep every semantic field (including revision,
  // hashes, mutation id, definition count, engine version, and updatedBy) exact.
  const withoutBootstrapTimestamp = accessor !== 'contentHead' ? withoutHoldNumber
    : withoutHoldNumber.map((row) => {
      const source = record(row);
      if (source === null) return row;
      return Object.fromEntries(Object.entries(source).filter(([key]) => key !== 'updatedAt'));
    });
  // `regenTick` is a scheduler cursor advanced by the authority clock even when
  // a fully regenerated player is idle. Attribute/resource values, fractional
  // remainders, and `lastSwingTick` remain exact continuity evidence.
  const withoutRegenCursor = accessor !== 'ownStats' ? withoutBootstrapTimestamp
    : withoutBootstrapTimestamp.map((row) => {
      const source = record(row);
      if (source === null) return row;
      return Object.fromEntries(Object.entries(source).filter(([key]) => key !== 'regenTick'));
    });
  return Object.freeze(withoutRegenCursor.map(normalizeRejoinValue).sort((left, right) => (
    JSON.stringify(left).localeCompare(JSON.stringify(right))
  )));
}

export function assertRejoinTableCoverage(
  availableAccessors: ReadonlySet<string>,
  options: { readonly allowIntroduced?: boolean } = {},
): void {
  const missing = REQUIRED_REJOIN_TABLES
    .filter(({ introducedWith }) => options.allowIntroduced !== true || introducedWith === undefined)
    .map(({ accessor }) => accessor)
    .filter((accessor) => !availableAccessors.has(accessor));
  if (missing.length > 0) throw new Error(`required_table_missing:${missing.join(',')}`);
}

/** Retirement releases must use the v2 continuity surface, where durable chest
 * ownership/content/damage is represented only by generic placeables. */
export function assertGenericOnlyRejoinContract(): void {
  const required = new Set(REQUIRED_REJOIN_TABLES.map(({ accessor }) => accessor));
  const legacy = RETIRED_CHEST_ACCESSORS.filter((accessor) => required.has(accessor));
  if (WORLD_REJOIN_SNAPSHOT_VERSION !== 2 || legacy.length > 0
    || !required.has('worldPlaceable') || !required.has('ownPlacedPlaceableSlots')
    || !required.has('ownPlacedPlaceableDamage')) {
    throw new Error(`world_rejoin_generic_only_contract_invalid:${legacy.join(',')}`);
  }
}

export function normalizeRejoinTables(
  rawTables: Readonly<Record<string, readonly unknown[]>>,
  expectedIdentity: string,
): Readonly<Record<string, readonly unknown[]>> {
  const available = new Set(Object.keys(rawTables));
  assertRejoinTableCoverage(available);
  const normalized: Record<string, readonly unknown[]> = {};
  for (const coverage of REQUIRED_REJOIN_TABLES) {
    const rows = rawTables[coverage.accessor]!;
    if (coverage.cardinality === 'exactly_one' && rows.length !== 1) {
      throw new Error(`required_row_count:${coverage.accessor}:expected_1:actual_${rows.length}`);
    }
    if (coverage.cardinality === 'at_least_one' && rows.length < 1) {
      throw new Error(`required_row_missing:${coverage.accessor}`);
    }
    if (coverage.identityScoped) {
      for (const row of rows) {
        const value = record(row)?.[coverage.identityField ?? 'identity'];
        const hex = typeof value === 'string' ? value : identityHex(value);
        if (hex !== expectedIdentity) throw new Error(`identity_scope_mismatch:${coverage.accessor}`);
      }
    }
    normalized[coverage.accessor] = normalizedRows(coverage.accessor, rows);
  }
  return Object.freeze(normalized);
}

export function parseWorldRejoinSnapshot(value: unknown): WorldRejoinSnapshot {
  assertNoCredentialMaterial(value);
  const source = record(value);
  if (source?.['formatVersion'] !== WORLD_REJOIN_SNAPSHOT_VERSION
    || typeof source['database'] !== 'string'
    || typeof source['capturedAt'] !== 'string'
    || !acceptedRejoinExclusions(source['exclusions'])
    || !Array.isArray(source['identities'])) throw new Error('invalid_world_rejoin_snapshot');
  const identities = source['identities'];
  if (identities.length === 0) throw new Error('world_rejoin_snapshot_has_no_identities');
  const labels = new Set<string>();
  const identityValues = new Set<string>();
  for (const entry of identities) {
    const identity = record(entry);
    if (typeof identity?.['label'] !== 'string' || typeof identity['identity'] !== 'string'
      || record(identity['tables']) === null) throw new Error('invalid_world_rejoin_identity_snapshot');
    if (!/^[A-Za-z0-9._-]+$/.test(identity['label'])
      || labels.has(identity['label']) || identityValues.has(identity['identity'])) {
      throw new Error('invalid_world_rejoin_identity_snapshot');
    }
    labels.add(identity['label']);
    identityValues.add(identity['identity']);
    const snapshotTables = identity['tables'] as Record<string, unknown>;
    // Only saved snapshots may predate the container-cell or ship-hold views.
    assertRejoinTableCoverage(new Set(Object.keys(snapshotTables)), { allowIntroduced: true });
    for (const coverage of REQUIRED_REJOIN_TABLES) {
      const rows = snapshotTables[coverage.accessor];
      if (rows === undefined && coverage.introducedWith !== undefined) continue;
      if (!Array.isArray(rows)) throw new Error(`invalid_world_rejoin_snapshot_table:${coverage.accessor}`);
      if (coverage.cardinality === 'exactly_one' && rows.length !== 1) {
        throw new Error(`required_row_count:${coverage.accessor}:expected_1:actual_${rows.length}`);
      }
      if (coverage.cardinality === 'at_least_one' && rows.length < 1) {
        throw new Error(`required_row_missing:${coverage.accessor}`);
      }
    }
  }
  return value as WorldRejoinSnapshot;
}

function field(row: unknown, key: string): unknown {
  return record(row)?.[key];
}

function occupied(row: unknown): boolean {
  const quantity = field(row, 'quantity');
  return field(row, 'itemKind') !== 'empty' && typeof quantity === 'number' && quantity > 0;
}

function custodyEntry(row: unknown, address: Record<string, unknown>): Record<string, unknown> {
  return { ...address, itemKind: field(row, 'itemKind'), quantity: field(row, 'quantity'),
    durability: field(row, 'durability'), lit: field(row, 'lit'), contents: field(row, 'contents') };
}

function sortedCustody(entries: readonly Record<string, unknown>[]): readonly unknown[] {
  return Object.freeze(entries.map(normalizeRejoinValue)
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))));
}

/**
 * Item custody in container-cell terms, derived from whichever views a snapshot has: the container-cell views when
 * present, otherwise the legacy dense views (inventory slots by the frozen legacy layout, stash slots as the `stash`
 * container, placeable slots by index). Vacant legacy rows hold no item and are not custody.
 */
export function derivedCustodyTables(tables: Readonly<Record<string, readonly unknown[]>>): Readonly<Record<string, readonly unknown[]>> {
  const player = tables['ownPlayerContainerCells'] !== undefined
    ? tables['ownPlayerContainerCells'].filter(occupied).map((row) => custodyEntry(row, {
      container: field(row, 'container'), index: field(row, 'index'),
    }))
    : [
      ...(tables['ownInventorySlots'] ?? []).filter(occupied).map((row) => {
        const slot = field(row, 'slot');
        const cell = typeof slot === 'number' ? legacyGlobalSlotToCell(slot) : null;
        return custodyEntry(row, cell === null ? { container: 'legacy', index: slot } : { container: cell.container, index: cell.index });
      }),
      ...(tables['ownHearthStashSlots'] ?? []).filter(occupied).map((row) => custodyEntry(row, {
        container: 'stash', index: field(row, 'slot'),
      })),
    ];
  const placeables = tables['ownPlacedPlaceableContainerCells'] !== undefined
    ? tables['ownPlacedPlaceableContainerCells'].filter(occupied).map((row) => custodyEntry(row, {
      placeableId: field(row, 'placeableId'), index: field(row, 'index'),
    }))
    : (tables['ownPlacedPlaceableSlots'] ?? []).filter(occupied).map((row) => custodyEntry(row, {
      placeableId: field(row, 'placeableId'), index: field(row, 'slot'),
    }));
  return Object.freeze({
    'derived:playerContainerCustody': sortedCustody(player),
    'derived:placedPlaceableCustody': sortedCustody(placeables),
  });
}

export function compareWorldRejoinSnapshots(
  before: WorldRejoinSnapshot,
  after: WorldRejoinSnapshot,
): readonly WorldStateParityIssue[] {
  const beforeLabels = before.identities.map(({ label }) => label).sort();
  const afterLabels = after.identities.map(({ label }) => label).sort();
  if (JSON.stringify(beforeLabels) !== JSON.stringify(afterLabels)) {
    throw new Error('credential_labels_changed');
  }
  const emptyFreightUpgrades = new Set<string>();
  const emptyHoldUpgrades = new Set<string>();
  for (const expected of before.identities) {
    const actual = after.identities.find(({ label }) => label === expected.label)!;
    if (actual.identity !== expected.identity) throw new Error(`identity_drift:${expected.label}`);
    if (expected.tables['ownShipment'] === undefined && actual.tables['ownShipment']?.length === 0)
      emptyFreightUpgrades.add(expected.label);
    // Reconnecting aboard a legacy boat can create an empty hold. A new loaded hold must still fail parity.
    if (expected.tables['ownShipHolds'] === undefined && actual.tables['ownShipHolds']?.every(row => {
      const cells = field(row, 'cells');
      return Array.isArray(cells) && cells.length === 0;
    })) emptyHoldUpgrades.add(expected.label);
  }
  // Views introduced with the container cells or the farm skills are compared raw only when both snapshots have them; the derived
  // custody tables always compare, so a capture before the move and one after it still prove every item kept.
  // Nobody has woken a lodestone before the release that sets them up.
  // The spell rows are made from the old spell book at the first login, and the count of Delve wins from its receipt, so
  // they too compare only against themselves. So does the count of old bottles that shops still take at the full price.
  const cellViews = new Set(REQUIRED_REJOIN_TABLES.flatMap(({ accessor, introducedWith }) => (
    introducedWith === 'container_cells' || introducedWith === 'farm_life' || introducedWith === 'spell_bar'
      || introducedWith === 'delve_record' || introducedWith === 'travel' || introducedWith === 'trades' || introducedWith === 'hot_work' || introducedWith === 'bench_work' || introducedWith === 'alchemy' || introducedWith === 'quest_stages'
      || introducedWith === 'spell_ingredients' || introducedWith === 'filled_containers' || introducedWith === 'shop_hunger' || introducedWith === 'forest_paths' || introducedWith === 'rooms_seen' || introducedWith === 'sea_known' || introducedWith === 'ship_outfit' || introducedWith === 'guilds' || introducedWith === 'grimoire' || introducedWith === 'friends' || introducedWith === 'village_gifts' || introducedWith === 'parcels' || introducedWith === 'mail' || introducedWith === 'fish_records' || introducedWith === 'treasure_maps' || introducedWith === 'market_stalls' || introducedWith === 'town_law' || introducedWith === 'local_standing' || introducedWith === 'farm_cave' || introducedWith === 'island_camp' ? [accessor] : [])));
  function comparable(table: string, label: string): boolean {
    if (table === 'ownShipment') return !emptyFreightUpgrades.has(label);
    if (table === 'ownShipHolds') return !emptyHoldUpgrades.has(label);
    return !cellViews.has(table) || [before, after].every((snapshot) =>
      snapshot.identities.find(row => row.label === label)?.tables[table] !== undefined);
  }
  function parity(snapshot: WorldRejoinSnapshot): DurableWorldSnapshot {
    return {
      formatVersion: DURABLE_WORLD_SNAPSHOT_VERSION,
      database: snapshot.database,
      capturedAt: snapshot.capturedAt,
      tables: Object.fromEntries(snapshot.identities.flatMap((identity) => [
        ...Object.entries(identity.tables).filter(([table]) => comparable(table, identity.label))
          .map(([table, rows]) => [`${identity.label}:${table}`, table === 'liveMapDocument' ? mapHeadContinuityRows(rows) : rows] as const),
        ...Object.entries(derivedCustodyTables(identity.tables)).map(([table, rows]) => [`${identity.label}:${table}`, rows] as const),
      ])),
    };
  }
  return compareDurableWorldSnapshots(parity(before), parity(after));
}
