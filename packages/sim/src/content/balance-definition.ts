export type BalanceDefinitionId = `balance:${string}`;
export type BalanceUnit = 'count' | 'bronze' | 'tiles';
export type SupportCapCapability = 'itemsPerMutation' | 'mutationsPerHour'
  | 'teleportDistanceTiles' | 'skillPointsPerMutation' | 'statDeltaPerMutation'
  | 'walletDeltaBronzePerMutation';

interface BalanceDefinitionBase {
  readonly id: BalanceDefinitionId;
  readonly kind: 'balance';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: BalanceDefinitionId;
  readonly group: string;
  readonly description: string;
}

export interface ScalarBalanceContentDefinition extends BalanceDefinitionBase {
  readonly value: number;
  readonly unit: BalanceUnit;
  /** Stable runtime meaning; independent of this definition's authoring ID. */
  readonly supportCap?: SupportCapCapability;
}

export type CharacterCombatBalanceTuple = readonly [
  baseAttribute: number,
  minimumAttribute: number,
  maximumAttribute: number,
  basisPoints: number,
  centiUnitsPerDisplayUnit: number,
  healthCentiPerStrength: number,
  manaCentiPerIntelligence: number,
  vigourCentiPerConstitution: number,
  healthRegenCentiPerSecond: number,
  manaRegenCentiPerWisdom: number,
  vigourRegenCentiPerConstitution: number,
  regenSweepTicks: number,
  bowBaseDamageCenti: number,
  swordBaseDamageCenti: number,
  combatMinimumDamageCenti: number,
  archeryTargetMaxHealthCenti: number,
  archeryTargetRegenCentiPerSecond: number,
  archeryTargetRegenIntervalTicks: number,
];

export interface CharacterCombatBalanceFields {
  /** Default value for each character attribute; minimum ≤ base ≤ maximum. Unit: count. Range: 1..9007199254740991. */
  readonly baseAttribute: number;
  /** Lower clamp for resolved attributes. Unit: count. Range: 1..9007199254740991. */
  readonly minimumAttribute: number;
  /** Upper clamp for resolved attributes. Unit: count. Range: 1..9007199254740991. */
  readonly maximumAttribute: number;
  /** Denominator for percentage modifiers (10000 means 100%). Unit: basis points. Range: 1..9007199254740991. */
  readonly basisPoints: number;
  /** Number of stored centi-units shown as one health, mana or vigour unit. Unit: count. Range: 1..9007199254740991. */
  readonly centiUnitsPerDisplayUnit: number;
  /** Health centi per strength. Unit: centi-units. Range: 1..9007199254740991. */
  readonly healthCentiPerStrength: number;
  /** Mana centi per intelligence. Unit: centi-units. Range: 1..9007199254740991. */
  readonly manaCentiPerIntelligence: number;
  /** Vigour centi per constitution. Unit: centi-units. Range: 1..9007199254740991. */
  readonly vigourCentiPerConstitution: number;
  /** Health regen centi per second. Unit: centi-units. Range: 1..9007199254740991. */
  readonly healthRegenCentiPerSecond: number;
  /** Mana regen centi per wisdom. Unit: centi-units. Range: 1..9007199254740991. */
  readonly manaRegenCentiPerWisdom: number;
  /** Vigour regen centi per constitution. Unit: centi-units. Range: 1..9007199254740991. */
  readonly vigourRegenCentiPerConstitution: number;
  /** Authority ticks between character regeneration sweeps. Unit: ticks. Range: 1..9007199254740991. */
  readonly regenSweepTicks: number;
  /** Bow base damage centi. Unit: centi-units. Range: 1..9007199254740991. */
  readonly bowBaseDamageCenti: number;
  /** Sword base damage centi. Unit: centi-units. Range: 1..9007199254740991. */
  readonly swordBaseDamageCenti: number;
  /** Combat minimum damage centi. Unit: centi-units. Range: 1..9007199254740991. */
  readonly combatMinimumDamageCenti: number;
  /** Archery target max health centi. Unit: centi-units. Range: 1..9007199254740991. */
  readonly archeryTargetMaxHealthCenti: number;
  /** Archery target regen centi per second. Unit: centi-units. Range: 1..9007199254740991. */
  readonly archeryTargetRegenCentiPerSecond: number;
  /** Archery target regen interval ticks. Unit: ticks. Range: 1..9007199254740991. */
  readonly archeryTargetRegenIntervalTicks: number;
}

export interface CharacterCombatBalanceContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'character_combat';
  readonly fields: CharacterCombatBalanceFields;
}

export type WorldPolicyBalanceTuple = readonly [
  fiberTillDropPercent: number,
  craftingStationReachTiles: number,
  itemDespawnTicks: number,
  survivalSpawnSearchRadiusTiles: number,
  proceduralWorldChunkTiles: number,
  proceduralWorldExtentTiles: number,
  proceduralSpawnPregenRadiusChunks: number,
  proceduralGenerationLookaheadChunks: number,
  survivalTerrainMaxElevation: number,
  survivalTerrainContourInsetTiles: number,
  survivalTerrainMinimumSummitTiles: number,
];

export interface WorldPolicyBalanceFields {
  /** Fiber till drop percent. Unit: percent. Range: 1..100. */
  readonly fiberTillDropPercent: number;
  /** Crafting station reach tiles. Unit: tiles. Range: 1..64. */
  readonly craftingStationReachTiles: number;
  /** Item despawn ticks. Unit: ticks. Range: 1..10000000. */
  readonly itemDespawnTicks: number;
  /** Survival spawn search radius tiles. Unit: tiles. Range: 1..32000. */
  readonly survivalSpawnSearchRadiusTiles: number;
  /** Procedural world chunk tiles. Unit: tiles. Range: 1..1024. */
  readonly proceduralWorldChunkTiles: number;
  /** World extent in tiles; must be divisible by chunk size. Unit: tiles. Range: 1..1000000. */
  readonly proceduralWorldExtentTiles: number;
  /** Procedural spawn pregen radius chunks. Unit: chunks. Range: 1..1024. */
  readonly proceduralSpawnPregenRadiusChunks: number;
  /** Lookahead radius; cannot exceed spawn pregeneration radius. Unit: chunks. Range: 1..1024. */
  readonly proceduralGenerationLookaheadChunks: number;
  /** Survival terrain max elevation. Unit: count. Range: 1..255. */
  readonly survivalTerrainMaxElevation: number;
  /** Survival terrain contour inset tiles. Unit: tiles. Range: 1..255. */
  readonly survivalTerrainContourInsetTiles: number;
  /** Survival terrain minimum summit tiles. Unit: tiles. Range: 1..1000000. */
  readonly survivalTerrainMinimumSummitTiles: number;
}

export interface WorldPolicyBalanceContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'world_policy';
  readonly fields: WorldPolicyBalanceFields;
}

export type ResidenceConstructionBalanceTuple = readonly [
  recipeVersion: number,
  wood: `item:${string}`,
  stone: `item:${string}`,
  copper: `item:${string}`,
  rusticWood: number,
  townhouseWood: number,
  townhouseStone: number,
  wallWood: number,
  wallStone: number,
  doorwayWood: number,
  windowWood: number,
  windowCopper: number,
];

export interface ResidenceConstructionBalanceFields {
  /** Saved recipe identity; create a new version when changing historical construction costs. Unit: count. Range: 1..65535. */
  readonly recipeVersion: number;
  /** Active item definition used for Wood construction costs. Unit: item reference. */
  readonly wood: `item:${string}`;
  /** Active item definition used for Stone construction costs. Unit: item reference. */
  readonly stone: `item:${string}`;
  /** Active item definition used for Copper construction costs. Unit: item reference. */
  readonly copper: `item:${string}`;
  /** Rustic wood. Unit: count. Range: 1..8192. */
  readonly rusticWood: number;
  /** Townhouse wood. Unit: count. Range: 1..8192. */
  readonly townhouseWood: number;
  /** Townhouse stone. Unit: count. Range: 1..8192. */
  readonly townhouseStone: number;
  /** Wall wood. Unit: count. Range: 1..8192. */
  readonly wallWood: number;
  /** Wall stone. Unit: count. Range: 1..8192. */
  readonly wallStone: number;
  /** Doorway wood. Unit: count. Range: 1..8192. */
  readonly doorwayWood: number;
  /** Window wood. Unit: count. Range: 1..8192. */
  readonly windowWood: number;
  /** Window copper. Unit: count. Range: 1..8192. */
  readonly windowCopper: number;
}

export interface ResidenceConstructionBalanceContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'residence_construction';
  readonly fields: ResidenceConstructionBalanceFields;
}

export interface ShopAppetiteFields {
  /** Goods with one of these tags belong to the group. Empty: all goods that no other row names. */
  readonly tags: readonly string[];
  /** True: all goods of the group fill the shops together. False: each item on its own. */
  readonly together: boolean;
  /** What fills a shop: the number of items, or their bronze at the full price. */
  readonly countBy: 'items' | 'bronze';
  /** How much is sold before the price falls to the next percent, by Vintage rank of the seller. One number holds for every rank. */
  readonly step: readonly number[];
  /** What is paid in the first, second and third step, in percent of the full price. */
  readonly percents: readonly number[];
  /** What every further item pays, in percent of the full price. */
  readonly restPercent: number;
  /** The shops are hungry again so many real hours after the first sale. */
  readonly hours: number;
  /** An item whose stock from before this rule is counted once for each account and always sells at the full price. */
  readonly sparedItem?: `item:${string}`;
}

export interface ShopWishFields {
  /** Who asks for it. */
  readonly npc: `npc:${string}`;
  /** One of these is asked for at a time, in this order and then from the start again. Every player sees the same one. */
  readonly choices: readonly { readonly name?: string; readonly items: readonly `item:${string}`[] }[];
  /** How many real days one choice stays: 1 changes at midnight UTC, 7 on Monday. */
  readonly days: number;
  /** How many each player can bring in that time. */
  readonly limit: number;
  /** What is paid, in percent of the full price. */
  readonly percent: number;
}

/** Goods one villager pays extra for. They never fill the shops. */
export interface ShopWishContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'shop_wish';
  readonly fields: ShopWishFields;
}

export interface BoardOrderChoice {
  readonly item: `item:${string}`;
  /** What one player brings for one order. */
  readonly quantity: number;
  /** Paid on top of the goods. */
  readonly bonusBronze: number;
}

export interface BoardListFields {
  /** Names the list in stored rows; never change it. */
  readonly id: string;
  /** Who takes the goods. */
  readonly npc: `npc:${string}`;
  /** Why the village asks, one line for the board. */
  readonly reason: string;
  /** How many real days one order hangs: 1 changes at midnight UTC, 7 on Monday. */
  readonly days: number;
  /** How many orders of this list hang at the same time. */
  readonly posted: number;
  /** What the goods pay in percent of their price in the shops, with a full store and with an empty one. */
  readonly leastPercent: number;
  readonly mostPercent: number;
  /** So many orders fill the store of the village. */
  readonly fullOrders: number;
  /** So many orders the village uses up until the board changes. */
  readonly usedOrders: number;
  readonly choices: readonly BoardOrderChoice[];
}

export interface BoardGiftFields {
  /** Names the wish in stored rows; never change it. */
  readonly id: string;
  readonly name: string;
  /** One line for the board. */
  readonly reason: string;
  readonly costBronze: number;
  /** What then stands in the village, for good. */
  readonly things: readonly { readonly object: `object:${string}`; readonly tileX: number; readonly tileY: number }[];
}

export interface BoardPostFields {
  readonly postageBronze: number;
  readonly travelMinutes: number;
  /** How many parcels of one player may be in the post at the same time. */
  readonly mostWaiting: number;
}
export interface BoardThanksFields { readonly title: string; readonly givenBronze: number }

export interface VillageBoardFields {
  /** Where the board stands and from how far it can be read. */
  readonly space: `space:${string}`;
  readonly tileX: number;
  readonly tileY: number;
  readonly reachTiles: number;
  readonly lists: readonly BoardListFields[];
  /** What the village wishes for, one after the other, paid by all together. */
  readonly gifts: readonly BoardGiftFields[];
  /** Titles for what an account has given in all, the smallest first. */
  readonly thanks: readonly BoardThanksFields[];
  readonly leastGiftBronze: number;
  /** Parcels between friends are left and taken here. */
  readonly post?: BoardPostFields;
}

/** The notice board of a village: orders of the day and of the week for what its store is short of. */
export interface VillageBoardContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'village_board';
  readonly fields: VillageBoardFields;
}

export interface MailLetterFields {
  /** Names the letter in the code that sends it; never change it. */
  readonly id: string;
  /** Who writes: somebody of the world, or a guild. */
  readonly from: `npc:${string}` | `guild:${string}`;
  readonly title: string;
  /** Plain words. Gaps like {goods} are filled by who sends it. */
  readonly text: string;
}
export interface MailFields {
  /** A letter costs this and is there after so many minutes. */
  readonly stampBronze: number;
  readonly minutes: number;
  /** Express costs this on top, for a letter and for a parcel. */
  readonly expressBronze: number;
  readonly expressMinutes: number;
  /** How many letters one player may send in a day of the world outside. */
  readonly mostPerDay: number;
  /** How many letters of one player may wait unread at the same person. */
  readonly mostUnread: number;
  /** How many letters one player keeps. */
  readonly mostKept: number;
  readonly mostCharacters: number;
  readonly reachTiles: number;
  /** The post boxes the world puts up itself. */
  readonly boxes: readonly { readonly object: `object:${string}`; readonly space: `space:${string}`; readonly tileX: number; readonly tileY: number }[];
  /** What the people of the world write. */
  readonly letters: readonly MailLetterFields[];
}

/** Letters and mailboxes. One row at most. */
export interface MailContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'mail';
  readonly fields: MailFields;
}

export interface ShopAppetiteContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'shop_appetite';
  readonly fields: ShopAppetiteFields;
}

export interface FarmStarsFields {
  /** Items with one of these tags can have stars. */
  readonly tags: readonly string[];
  /** The points for the first to the fifth star. */
  readonly steps: readonly number[];
  /** The most points a field crop gets for each thing. Together 100. */
  readonly crop: { readonly soil: number; readonly season: number; readonly water: number; readonly ripe: number; readonly food: number; readonly skill: number };
  /** The most points the fruit of a tree or a vine gets for each thing. Together 100. */
  readonly tree: { readonly soil: number; readonly season: number; readonly food: number; readonly prune: number; readonly skill: number };
  /** The most points the grapes of a vine get for each thing. Together 100. */
  readonly vine: { readonly soil: number; readonly slope: number; readonly season: number; readonly food: number; readonly prune: number; readonly skill: number };
  /** How many years, with the one it was done in, a cut keeps its worth. */
  readonly pruneYears: number;
  /** The most stars that goods from a press can have. Feet are gentler and lose none. */
  readonly pressMostStars: number;
  /** The Farming level that gives all points for skill. */
  readonly fullSkillLevel: number;
  /** How long a crop may be dry without losing points. */
  readonly dryGraceTicks: number;
  /** How long a ripe crop keeps its points. */
  readonly ripeTicks: number;
  /** How long compost feeds a tree. */
  readonly treeFoodTicks: number;
  /** The season and the kinds of land each fruit likes best. */
  readonly loves: readonly { readonly item: `item:${string}`; readonly season: 'spring' | 'summer' | 'autumn' | 'winter'; readonly lands: readonly string[] }[];
  /** How many stars fruit with no, one, two ... five stars adds to those a bottle has from the cask. */
  readonly fruitStarsInBottle: readonly number[];
  /** What shops pay for one to five stars, in percent of the plain price. The first row that fits counts. */
  readonly prices: readonly { readonly tags: readonly string[]; readonly percents: readonly number[] }[];
  /** How much one to five stars fill, in percent of a plain one. */
  readonly hungerPercents: readonly number[];
  /** What a dish or drink with one to five stars does. */
  readonly effects: readonly { readonly item: `item:${string}`; readonly stars: readonly `effect:${string}`[] }[];
}

/** Stars for fruit, dishes and wine. One row at most. */
export interface FarmStarsContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'farm_stars';
  readonly fields: FarmStarsFields;
}

/** How the animals of a farm live (`livestock.ts`). What each kind gives stands on its creature row. */
export interface FarmLivestockFields {
  /** Care is counted from 0 to 100. A new animal starts here, and it never falls below the least. */
  readonly startCare: number; readonly leastCare: number;
  /** How far food alone brings it, without a hand that strokes it. */
  readonly contentCare: number;
  /** From here on it gives more. */
  readonly plentyCare: number;
  /** What one day adds or takes: a full belly, an empty one, a hand, no hand. */
  readonly careFed: number; readonly careHungry: number; readonly careStroked: number; readonly careForgotten: number;
  /** How many of the hundred points for stars come from the farmer's level. */
  readonly skillPoints: number;
  /** How many days at most are made up for after an absence. */
  readonly catchUpDays: number;
  /** The most animals on one farm, however many barns stand there. */
  readonly mostAnimals: number;
  /** Hours of the day at which they come out and go in. */
  readonly outAtHour: number; readonly inAtHour: number;
  readonly roamTiles: number; readonly speedFixed: number;
  /** How far bees fly, what each flower and each sort of flower adds to their pace, and the limit. */
  readonly bees: { readonly reachTiles: number; readonly percentEach: number; readonly percentSort: number; readonly mostPercent: number };
}

/** Who may come onto a farm (wiki Roadmap/Opening a Farm). One row at most. */
export interface FarmVisitsFields {
  /** The way of a new farm: only those who work there, their friends as well, or everybody. */
  readonly firstWay: 'mine' | 'friends' | 'everybody';
  /** Strangers may ask at a closed farm. */
  readonly knocking: boolean;
  /** An owner hears the knock wherever they are, and not only on the farm. */
  readonly heardEverywhere: boolean;
  /** How long a knock waits for its answer, how long one is let in for, and how long `not today` lasts. */
  readonly heardTicks: number; readonly visitTicks: number; readonly refusedTicks: number;
}
export interface FarmVisitsContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'farm_visits';
  readonly fields: FarmVisitsFields;
}
/** The union of the farmers: dues, and what members have for them (wiki Roadmap/Guilds/Farmers' Union). One row at most. */
export interface FarmersUnionFields {
  readonly guild: `guild:${string}`;
  /** Real days that one payment is good for, how many payments ahead are possible, and what each rank pays. */
  readonly duesDays: number; readonly mostPeriods: number; readonly duesByRank: readonly number[];
  /** Real days before the end in which a member is reminded, and after it in which nothing changes yet. */
  readonly remindDays: number; readonly graceDays: number;
  /** What members pay less for these goods at a vendor of the union, and get more for those, by rank. */
  readonly discountPercent: number; readonly discountTags: readonly string[];
  readonly bonusByRank: readonly number[]; readonly bonusTags: readonly string[];
  /** The people who belong to the union. */
  readonly vendors: readonly `npc:${string}`[];
  /** How many goods make a delivery, and the standing it gives. */
  readonly dutyGoods: number; readonly dutyStanding: number;
}
export interface FarmersUnionContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'farmers_union';
  readonly fields: FarmersUnionFields;
}
/** Stalls that members of a guild rent to sell their goods (wiki Roadmap/Guilds/Farmers' Union). One row at most. */
export interface MarketStallsFields {
  /** Whose members may rent, and how far from its tile a stall is served. */
  readonly guild: `guild:${string}`; readonly space: `space:${string}`; readonly reachTiles: number;
  /** Bronze for each real day, and how many days ahead can be paid. */
  readonly rentBronze: number; readonly mostDays: number;
  /** How many stacks lie on one stall, and the most that may be asked for one piece. */
  readonly mostGoods: number; readonly mostPriceBronze: number;
  readonly stalls: readonly { readonly id: string; readonly name: string; readonly tileX: number; readonly tileY: number }[];
}
export interface MarketStallsContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'market_stalls';
  readonly fields: MarketStallsFields;
}
/** Hired hands of a farm (wiki Roadmap/Farm Helpers and Vineyards). */
export interface FarmhandsFields {
  /** Bronze for each hour of the day in which a hand works, and the most days that can be paid ahead. */
  readonly wagePerHour: number; readonly mostDays: number;
  readonly fromHour: number; readonly untilHour: number;
  readonly mostHands: number;
  /** How far from the hut a hand works, and how near to it a chest must stand. */
  readonly workTiles: number; readonly chestTiles: number;
  readonly speedFixed: number;
  /** How long one piece of work takes, how long between two looks round, and when a way is given up. */
  readonly workTicks: number; readonly lookTicks: number; readonly lostTicks: number;
  /** How many of one sort fit into the basket. */
  readonly basket: number;
  /** The best goods a hand can bring in: a hired hand never makes the finest. */
  readonly mostStars: number;
}
export interface FarmhandsContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'farmhands';
  readonly fields: FarmhandsFields;
}
export interface FarmLivestockContentDefinition extends BalanceDefinitionBase {
  readonly profile: 'farm_livestock';
  readonly fields: FarmLivestockFields;
}

export type BalanceContentDefinition = ScalarBalanceContentDefinition
  | FarmLivestockContentDefinition
  | FarmhandsContentDefinition
  | FarmVisitsContentDefinition
  | FarmersUnionContentDefinition
  | MarketStallsContentDefinition
  | FarmStarsContentDefinition
  | ShopAppetiteContentDefinition
  | ShopWishContentDefinition
  | VillageBoardContentDefinition
  | MailContentDefinition
  | CharacterCombatBalanceContentDefinition
  | WorldPolicyBalanceContentDefinition
  | ResidenceConstructionBalanceContentDefinition;
