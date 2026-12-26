import { markCanvasRevision } from './webgl/hooks.js';
import { type ActorMotion, actorPose, BENCH_POSES, drawFigurePortrait, drawFigurePreview, type HoldState, riderPose, wardrobeArt, wardrobeFigures } from '@orchard/ui/wardrobe';
import { appearanceLook, drawPlayerFigure, type DrawnFigure, type FigureAppearance } from './player-figure.js';
export type { DrawnFigure } from './player-figure.js';
export { hearthResourceVisualAsset } from './hearth-resource-art.js';
import { loadHearthResourceArt, hearthResourceVisualAsset } from './hearth-resource-art.js';
import {LEGACY_LANDMARK_ASSET_NAMES} from './legacy-landmark-assets.js';
import { DELVE_GROUND_ASSET_NAMES } from './delve-ground.js';
import { litHousePicture } from './window-lights.js';
import { artSlot, defineLazyAsset, lazyAssetList, lazyAssetRecord, lazyContentArt } from './lazy-art.js';
import { lazyHearthResourceArt } from './hearth-resource-art.js';
import {authoredNpcArt} from './authored-npc-art.js';
import { portraitEdge, portraitFrame } from './portrait-frame.js';
import { afloatAnimation, groupFrame, hitFrame, livelyAnimation, quadrupedAnimation, workAnimation } from './actor-animation.js';
import { FOE_EFFECTS, type FoeMissileSprite } from './foe-missiles.js';
import { FOE_ACTORS, foePicture, type FoeMoment } from './foe-art.js';
import { saveSpriteTransform, restoreSpriteTransform } from './painter-context.js';
import { lazyTreeArt, TREE_ART_NAMES, treeArtName, VINE_ART, VINE_GRAPES } from './tree-art.js';
import { wetSkinsOf } from './wet-skins.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';
import { receiverColor } from './receiver-frame-source.js';
import type { RgbColor } from './lighting.js';
import { groundSpriteSource } from './ground-light-source.js';
import type { Direction, ContentRegistry, RuntimeCreaturePresentation, ResourceContentDefinition, MiningNodeClass, TreeGrowthStage, WildlifeSpecies } from '@orchard/sim';
import { actionToolFlipsForDirection, avatarAnimationForDirection, axeAnimationForDirection, characterActionAnimation, characterSheetFacing, idleAvatarAnimationForDirection, isCharacterActionKind } from '@orchard/sim/character-animation';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { runtimeCreaturePresentation } from '@orchard/sim/content/runtime';
import { itemDefinition } from '@orchard/sim/item-containers';
import { miningNodeArtVariant } from '@orchard/sim/mining';
import { HORSE_JUMP_DURATION_TICKS } from '@orchard/sim/npc';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { SURVIVAL_ORE_KINDS } from '@orchard/sim/survival-resource-catalog';
import { PAVING_FAMILIES } from '@orchard/sim/paving-ground';
import { TERRAIN_CLIFF_FAMILIES, TERRAIN_SURFACE_FAMILIES } from '@orchard/sim/terrain-tilesets';

export {
  actionToolFlipsForDirection,
  avatarAnimationForDirection,
  axeAnimationForDirection,
  idleAvatarAnimationForDirection,
} from '@orchard/sim/character-animation';
import {
  bakedShadowSelection,
  createGeneratedContentAssetRequests,
  loadGeneratedAsset,
  type GeneratedContentAssetLoader,
  type LoadedAsset,
} from '@orchard/ui';
import { cuteFantasyActor, loadCuteFantasyActor } from './cute-fantasy-actor-library.js';
import {
  PLAYER_RIG_CORE_ASSETS,
  PLAYER_RIG_HAIR_ASSETS,
  PLAYER_RIG_PANTS_ASSETS,
  PLAYER_RIG_SHIRT_ASSETS,
  PLAYER_RIG_SHOE_ASSETS,
} from './player-rig-assets.js';
import { cropShape } from "./crop-shape.js";
import { applyStonePalette } from "./stone-palette.js";
import {
  drawPixelText,
  loadPixelUi,
  measurePixelText,
  type PixelUi,
} from '@orchard/ui';
import { drawArt, selectAtlasFrame, type AtlasFrame, type AssetFrameSource } from '@orchard/ui';
import { loadGameplayUiSkin, type UiSkin } from '@orchard/ui';

/** The same cosmetic source extracted at matching locomotion, mount, and tool poses. */
interface CharacterPartArt {
  readonly standing: LoadedAsset;
  readonly mounted: LoadedAsset;
  readonly action: LoadedAsset;
}

interface PlayerRigArt {
  readonly base: CharacterPartArt;
  readonly hands: CharacterPartArt;
  readonly hair: Readonly<Record<string, CharacterPartArt>>;
  readonly shirts: Readonly<Record<string, CharacterPartArt>>;
  readonly pants: Readonly<Record<string, CharacterPartArt>>;
  readonly shoes: Readonly<Record<string, CharacterPartArt>>;
}

interface HeldLightArt {
  readonly idle: LoadedAsset;
  readonly running: LoadedAsset;
  readonly idleHands: LoadedAsset;
  readonly runningHands: LoadedAsset;
}

export type PlayerAppearanceVisual = FigureAppearance;

export const DEFAULT_PLAYER_APPEARANCE: PlayerAppearanceVisual = {
  hairKind: "hair_1_brown",
  shirtKind: "farmer_green",
  pantsKind: "farmer_white_brown",
  shoesKind: "brown",
};

export interface OverworldArt {
  readonly avatar: LoadedAsset;
  readonly avatarAxe: LoadedAsset;
  readonly horse: LoadedAsset;
  readonly mountedHorse: LoadedAsset;
  /** What a pedlar's horse carries, over a loose horse of any coat. */
  readonly horsePack: LoadedAsset;
  /** The dog that walks behind a shepherd. */
  readonly sheepdog: LoadedAsset;
  readonly wildlife: Readonly<Record<string, readonly LoadedAsset[]>>;
  readonly rogueEnemies: Readonly<Record<string, LoadedAsset>>;
  /** What our own monsters throw, and what it leaves where it lands (`foe-missiles.ts`). */
  readonly foeEffects?: Readonly<Record<string, LoadedAsset>>;
  readonly mountedHorses: readonly LoadedAsset[];
  readonly beeHive: LoadedAsset;
  readonly beeNest: LoadedAsset;
  readonly playerRig: PlayerRigArt;
  readonly merchantNpc: LoadedAsset;
  readonly farmerBobNpc: LoadedAsset;
  readonly fishermanFinNpc: LoadedAsset;
  readonly heldLights: Readonly<Record<"torch" | "lantern", HeldLightArt>>;
  readonly actionAssets: Readonly<Record<string, LoadedAsset>>;
  readonly hearthResources?: Readonly<Record<string, LoadedAsset>>;
  /** Every tree at every stage by sprite name. */
  readonly trees?: Readonly<Record<string, LoadedAsset>>;
  readonly oreNodes: Readonly<Record<string, LoadedAsset>>;
  readonly oreItems: Readonly<Record<string, LoadedAsset>>;
  readonly itemIcons: Readonly<Record<string, LoadedAsset>>;
  readonly crops: Readonly<Record<string, LoadedAsset>>;
  readonly cropTimer: LoadedAsset;
  readonly poiDecorations: Readonly<Record<string, LoadedAsset>>;
  readonly natureDecorations: Readonly<Record<string, readonly LoadedAsset[]>>;
  readonly oceanSurfaceDecorations: readonly LoadedAsset[];
  /** World ground-drop sprites by item kind (GROUND_DROP_PROP_ITEMS). */
  readonly groundItems: Readonly<Record<string, LoadedAsset>>;
  readonly rockStone: LoadedAsset;
  readonly woodFloor: LoadedAsset;
  readonly hearthTownhouseFloor: LoadedAsset;
  readonly hearthCheckerFloor: LoadedAsset;
  readonly hearthBluetileFloor: LoadedAsset;
  readonly hearthParquetFloor: LoadedAsset;
  readonly hearthPartitionWindow: LoadedAsset;
  readonly hearthDoorwayFrame: LoadedAsset;
  readonly hearthDoorwayJambLeft: LoadedAsset;
  readonly hearthDoorwayJambRight: LoadedAsset;

  readonly interiorWall: LoadedAsset;
  readonly hearthInteriorWall: LoadedAsset;
  readonly hearthInteriorFrame: LoadedAsset;
  readonly caveFloor: LoadedAsset;
  readonly caveFloor2: LoadedAsset;
  readonly caveFloorDecoration: LoadedAsset;
  readonly caveFloorMiddle: LoadedAsset;
  readonly caveWall: LoadedAsset;
  readonly rogueVolcanicFloor: LoadedAsset;
  readonly rogueVolcanicWall: LoadedAsset;
  readonly rogueVolcanicLava: LoadedAsset;
  readonly rogueDungeonFloor: LoadedAsset;
  readonly rogueDungeonWall: LoadedAsset;
  readonly rogueCaveDoorway: LoadedAsset;
  readonly hearthDescentDoor: LoadedAsset;
  readonly caveSupport: LoadedAsset;
  readonly grass: LoadedAsset;
  readonly stoneCliffInverseOverlay: LoadedAsset;
  readonly dirtTerrace: LoadedAsset;
  readonly dirtCliffEdge: LoadedAsset;
  readonly dirtCliffRamp: LoadedAsset;
  readonly farmland: LoadedAsset;
  readonly farmlandWet: LoadedAsset;
  readonly farmlandGrassInset: LoadedAsset;
  readonly grassTuft: LoadedAsset;
  readonly water: LoadedAsset;
  readonly freshwater: LoadedAsset;
  readonly freshwaterInset: LoadedAsset;
  readonly waterfall: LoadedAsset;
  readonly waterfallFlow: LoadedAsset;
  readonly waterRockFlow: LoadedAsset;
  readonly beach: LoadedAsset;
  readonly beachInset: LoadedAsset;
  readonly desert: LoadedAsset;
  readonly desertShore: LoadedAsset;
  readonly desertShoreInset: LoadedAsset;
  readonly desertGrass: LoadedAsset;
  readonly desertGrassEdge: LoadedAsset;
  readonly desertGrassInset: LoadedAsset;
  readonly savannaGrassInset: LoadedAsset;
  readonly cliff: LoadedAsset;
  /** Structural terrain sheets addressed by tileset registry asset id. */
  readonly terrainAssets: Readonly<Record<string, LoadedAsset>>;
  readonly iconAxe: LoadedAsset;
  readonly iconHoe: LoadedAsset;
  readonly iconPickaxe: LoadedAsset;
  readonly iconWateringCan: LoadedAsset;
  readonly iconBow: LoadedAsset;
  readonly iconShovel: LoadedAsset;
  readonly iconHammer: LoadedAsset;
  readonly iconSword: LoadedAsset;
  readonly itemArrow: LoadedAsset;
  readonly itemWood: LoadedAsset;
  readonly itemPlank: LoadedAsset;
  readonly itemStick: LoadedAsset;
  readonly itemStone: LoadedAsset;
  readonly itemTorch: LoadedAsset;
  readonly itemLantern: LoadedAsset;
  readonly itemOrchardTea: LoadedAsset;
  readonly chest: LoadedAsset;
  readonly archeryTarget: LoadedAsset;
  readonly missingItem: LoadedAsset;
  readonly rainStreak: LoadedAsset;
  readonly rainSplash: LoadedAsset;
  readonly cloudShadow: LoadedAsset;
  readonly windGust: LoadedAsset;
  readonly oakLeaf: LoadedAsset;
  readonly birchLeaf: LoadedAsset;
  readonly spruceLeaf: LoadedAsset;
  readonly waterRipples: LoadedAsset;
  readonly treeFruiting: LoadedAsset;
  readonly treeMature: LoadedAsset;
  readonly fruitTrees: Readonly<Record<string, LoadedAsset>>;
  /** One fruit as it hangs on the tree, by item kind; `groundItems` has the one on the ground. */
  readonly fruits: Readonly<Record<string, LoadedAsset>>;
  readonly treeOak: LoadedAsset;
  readonly treeBirch: LoadedAsset;
  readonly treeSpruce: LoadedAsset;
  readonly treeAcacia: LoadedAsset;
  readonly treePalm: LoadedAsset;
  readonly treeSapling: LoadedAsset;
  readonly treeYoung: LoadedAsset;
  readonly treeOakSapling: LoadedAsset;
  readonly treeOakYoung: LoadedAsset;
  readonly treeBirchSapling: LoadedAsset;
  readonly treeBirchYoung: LoadedAsset;
  readonly treeSpruceSapling: LoadedAsset;
  readonly treeSpruceYoung: LoadedAsset;
  readonly treeStumpSmall: LoadedAsset;
  readonly treeStumpMedium: LoadedAsset;
  readonly treeStump: LoadedAsset;
  readonly treeBirchStumpSmall: LoadedAsset;
  readonly treeBirchStumpMedium: LoadedAsset;
  readonly treeBirchStump: LoadedAsset;
  readonly treeSpruceStumpSmall: LoadedAsset;
  readonly treeSpruceStumpMedium: LoadedAsset;
  readonly treeSpruceStump: LoadedAsset;
  readonly treeFruitStumpSmall: LoadedAsset;
  readonly treeFruitStumpMedium: LoadedAsset;
  readonly treeFruitStump: LoadedAsset;
  readonly treeAcaciaStump: LoadedAsset;
  readonly treePalmStump: LoadedAsset;
  readonly cactus: LoadedAsset;
  readonly ui: PixelUi;
  readonly uiSkin: UiSkin;
}

async function loadCharacterPart(
  standingName: string,
  mountedName: string,
  actionName: string,
): Promise<CharacterPartArt> {
  const [standing, mounted, action] = await Promise.all([
    loadGeneratedAsset(standingName, "summer"),
    loadGeneratedAsset(mountedName, "summer"),
    loadGeneratedAsset(actionName, "summer"),
  ]);
  return { standing, mounted, action };
}

async function loadCharacterPartMap(
  entries: readonly (readonly [string, string, string, string])[],
): Promise<Readonly<Record<string, CharacterPartArt>>> {
  return Object.fromEntries(
    await Promise.all(
      entries.map(async ([kind, standing, mounted, action]) => [
        kind,
        await loadCharacterPart(standing, mounted, action),
      ]),
    ),
  ) as Readonly<Record<string, CharacterPartArt>>;
}

async function loadPlayerRig(): Promise<PlayerRigArt> {
  const [base, hands, hair, shirts, pants, shoes] = await Promise.all([
    loadCharacterPart(...PLAYER_RIG_CORE_ASSETS.base),
    loadCharacterPart(...PLAYER_RIG_CORE_ASSETS.hands),
    loadCharacterPartMap(PLAYER_RIG_HAIR_ASSETS),
    loadCharacterPartMap(PLAYER_RIG_SHIRT_ASSETS),
    loadCharacterPartMap(PLAYER_RIG_PANTS_ASSETS),
    loadCharacterPartMap(PLAYER_RIG_SHOE_ASSETS),
  ]);
  return { base, hands, hair, shirts, pants, shoes };
}

async function loadOreArt(
  prefix: "resource_cf_ore_" | "item_cf_",
  suffix: "" | "_ore",
): Promise<Readonly<Record<string, LoadedAsset>>> {
  const entries: Array<Promise<readonly [string, LoadedAsset]>> = [];
  for (const resourceKind of SURVIVAL_ORE_KINDS) {
    const oreKind = resourceKind.slice("ore_".length);
    if (prefix !== "resource_cf_ore_") {
      entries.push(loadGeneratedAsset(`${prefix}${oreKind}${suffix}`, "summer")
        .then((asset) => [`${oreKind}_ore`, asset] as const));
      continue;
    }
    for (const variant of ["mixed", "pure_large", "pure_medium", "pure_small", "pristine"] as const) {
      entries.push(loadGeneratedAsset(
        `${prefix}${oreKind}${variant === "mixed" ? "" : `_${variant}`}`,
        "summer",
      ).then((asset) => [`${resourceKind}:${variant}`, asset] as const));
    }
  }
  return Object.fromEntries(await Promise.all(entries));
}

async function loadNumberedWildlife(
  species: string,
  count: number,
): Promise<readonly LoadedAsset[]> {
  return await Promise.all(
    Array.from({ length: count }, (_, variant) =>
      loadGeneratedAsset(
        `wildlife_cf_${species}_${String(variant + 1).padStart(2, "0")}`,
        "summer",
      ),
    ),
  );
}

async function loadWildlifeArt(): Promise<
  Readonly<Record<string, readonly LoadedAsset[]>>
> {
  const entries: readonly (readonly [string, number])[] = [
    ["horse", 5],
    ["cow", 9],
    ["sheep", 9],
    ["pig", 16],
    ["chicken", 18],
    ["rooster", 1],
    ["duck", 5],
    ["goose", 6],
    ["swan", 3],
    ["frog", 6],
    ["mouse", 4],
    ["butterfly", 1],
    ["bee", 1],
    ["camel", 3],
    ["scarab", 4],
    ["vulture", 4],
    ["snail", 4],
  ];
  const loaded = await Promise.all(
    entries.map(
      async ([species, count]) =>
        [species, await loadNumberedWildlife(species, count)] as const,
    ),
  );
  for (const animation of [
    "idle",
    "look",
    "submerged",
    "dive",
    "emerge",
    "bubbles",
  ]) {
    loaded.push([
      `capybara_${animation}`,
      await Promise.all(
        Array.from({ length: 2 }, (_, variant) =>
          loadGeneratedAsset(
            `wildlife_cf_capybara_${String(variant + 1).padStart(2, "0")}_${animation}`,
            "summer",
          ),
        ),
      ),
    ]);
  }
  return Object.fromEntries(loaded);
}

async function loadRogueEnemyArt(): Promise<Readonly<Record<string, LoadedAsset>>> {
  const actors = [
    ['skeleton', 'enemy_cf_skeleton'],
    ['skeleton_bowman', 'enemy_cf_skeleton_bowman'],
    ['skeleton_mage', 'enemy_cf_skeleton_mage'],
    ['skeleton_swordman', 'enemy_cf_skeleton_swordman'],
    ['slime_small', 'enemy_cf_slime_small_blue'],
    ['slime_small_red', 'enemy_cf_slime_small_red'],
    ['slime_small_green', 'enemy_cf_slime_small_green'], ['slime_big_green', 'enemy_cf_slime_big_green'],
    ['slime_big', 'enemy_cf_slime_big_blue'],
    ['cowling', 'enemy_cf_cowling_01'],
    ['cowling_mage', 'enemy_cf_cowling_mage_01'],
    ['flying_skull', 'enemy_cf_flying_skull'],
    ...FOE_ACTORS,
  ] as const;
  return Object.fromEntries(await Promise.all(actors.map(async ([kind, actorId]) => [
    kind, await (actorId.startsWith('foe_') ? loadGeneratedAsset(actorId, 'summer') : loadCuteFantasyActor(actorId)),
  ] as const)));
}

async function loadNatureDecorationArt(): Promise<
  Readonly<Record<string, readonly LoadedAsset[]>>
> {
  const entries = NATURE_DECORATION_BANKS;
  return Object.fromEntries(
    await Promise.all(
      entries.map(async ([kind, assetKind, count]) => [
        kind,
        await Promise.all(
          Array.from({ length: count }, (_, variant) =>
            loadGeneratedAsset(
              `nature_cf_${assetKind}_${String(variant + 1).padStart(2, "0")}`,
              "summer",
            ),
          ),
        ),
      ]),
    ),
  );
}

async function loadTreeArt(): Promise<Readonly<Record<string, LoadedAsset>>> {
  return Object.fromEntries(await Promise.all(TREE_ART_NAMES.map(async name => [name, await loadGeneratedAsset(name, "summer")] as const)));
}

async function loadFruitTreeArt(): Promise<
  Readonly<Record<string, LoadedAsset>>
> {
  return Object.fromEntries(
    await Promise.all([
      ...FRUIT_TREE_KINDS.map(async (kind) => [
        `tree_${kind}`,
        await loadGeneratedAsset(`tree_cf_${kind}_fruiting`, "summer"),
      ] as const),
      ...VINE_ART.map(async (name) => [name, await loadGeneratedAsset(name, "summer")] as const),
    ]),
  );
}

const NATURE_DECORATION_BANKS: readonly (readonly [string, string, number])[] = [
  ["nature_grass", "grass", 3],
  ["nature_flower_grass", "flower_grass", 15],
  ["nature_flower", "flower", 5],
  ["nature_mushroom", "mushroom", 8],
  ["nature_rock", "rock", 14],
  ["nature_lily_pad", "lily_pad", 12],
  ["nature_water_flower", "water_flower", 12],
  ["nature_cattail", "cattail", 5],
  ["nature_water_grass", "water_grass", 2],
  ["nature_water_rock", "water_rock", 10],
  ["nature_fish_shadow", "fish_shadow", 1],
  ["nature_desert_grass", "desert_grass", 3],
  ["nature_desert_fern", "desert_fern", 1],
  ["nature_desert_bush", "desert_bush", 2],
  ["nature_desert_plant", "desert_plant", 3],
  ["nature_desert_rock", "desert_rock", 4],
];

/** Static world S6: the nature decoration banks as lazy assets (see `lazy-art.ts`). */
function lazyNatureDecorationArt(): Readonly<Record<string, readonly LoadedAsset[]>> {
  return Object.fromEntries(NATURE_DECORATION_BANKS.map(([kind, assetKind, count]) => [kind,
    lazyAssetList(Array.from({ length: count }, (_, variant) => `nature_cf_${assetKind}_${String(variant + 1).padStart(2, "0")}`))]));
}

const FRUIT_TREE_KINDS = ["apple", "pear", "peach", "cherry"] as const;

/** Resource ore node sprites by `ore_<kind>:<variant>` (what `loadOreArt("resource_cf_ore_", "")` loads). */
function oreNodeAssetNames(): Readonly<Record<string, string>> {
  const names: Record<string, string> = {};
  for (const resourceKind of SURVIVAL_ORE_KINDS) {
    const oreKind = resourceKind.slice("ore_".length);
    for (const variant of ["mixed", "pure_large", "pure_medium", "pure_small", "pristine"] as const) {
      names[`${resourceKind}:${variant}`] = `resource_cf_ore_${oreKind}${variant === "mixed" ? "" : `_${variant}`}`;
    }
  }
  return names;
}

/** Items whose inventory icon (content `icon.asset`) is a 16px UI icon but whose
 * ground drop keeps its small Kenmi prop sprite in the world (owner decision
 * 2026-09-26, wiki Roadmap/Item Slot Component). Landed arrows draw `itemArrow`. */
export const GROUND_DROP_PROP_ITEMS = ["apple", "pear", "peach", "cherry", "pebble", "arrow"] as const;

export interface OverworldContentArtRequests {
  item(itemKind: string): Promise<LoadedAsset | null>;
  crop(cropKind: string): Promise<LoadedAsset | null>;
}

/** Lazy active-registry art seam for semantic item/crop kinds. Both content
 * families share the asset-key cache, so intentionally reused artwork is
 * decoded once. Missing and retired definitions fail closed without issuing
 * an atlas request. */
export function createOverworldContentArtRequests(
  registry: Pick<ContentRegistry, 'items' | 'crops'>,
  loadAsset?: GeneratedContentAssetLoader,
): OverworldContentArtRequests {
  const assets = createGeneratedContentAssetRequests(loadAsset);
  return {
    async item(itemKind) {
      const definition = registry.items.get(`item:${itemKind}`);
      return definition === undefined || definition.retired === true
        ? null
        : await assets.request(definition.icon.asset);
    },
    async crop(cropKind) {
      const definition = registry.crops.get(`crop:${cropKind}`);
      return definition === undefined || definition.retired === true
        ? null
        : await assets.request(definition.asset);
    },
  };
}

async function loadItemIconArt(
  registry: Pick<ContentRegistry, 'items'>,
  contentArt: OverworldContentArtRequests,
): Promise<
  Readonly<Record<string, LoadedAsset>>
> {
  const registryEntries = await Promise.all(
    [...registry.items.values()]
      .filter(({ retired }) => retired !== true)
      .map(async (definition) => {
        const kind = definition.id.slice('item:'.length);
        const asset = await contentArt.item(kind);
        if (asset === null) throw new Error(`Active item artwork is unavailable: ${definition.id}`);
        return [kind, asset] as const;
      }),
  );
  const fenceVariants = await Promise.all(
    [
      ["fence_horizontal", "prop_cf_fence_horizontal"],
      ["fence_connected", "prop_cf_willow_boundary_wood_large_connected"],
      ["fence_vertical", "prop_cf_fence_vertical"],
      ["fence_corner", "prop_cf_fence_corner"],
      ["fence_left_end", "prop_cf_fence_left_end"],
    ].map(
      async ([kind, asset]) =>
        [kind!, await loadGeneratedAsset(asset!, "summer")] as const,
    ),
  );
  const questIcons = await Promise.all(
    [
      ['quest_offer', 'icon_cf_quest_offer'],
      ['quest_complete', 'icon_cf_quest_complete'], ['watch_ask', 'icon_watch_ask'], ['watch_alarm', 'icon_watch_alarm'], ['stolen_mark', 'icon_stolen_mark'],
      ...['iron', 'brass', 'steel'].flatMap(kind => ['shut', 'open'].map(state => [`wild_chest_${kind}_${state}`, `prop_wild_chest_${kind}_${state}`])),
      ...[0, 1, 2, 3].map(step => [`watch_eye_${step}`, `icon_watch_eye_${step}`]),
    ].map(async ([kind, asset]) => [kind!, await loadGeneratedAsset(asset!, 'summer')] as const),
  );
  return Object.fromEntries([...registryEntries, ...fenceVariants, ...questIcons]);
}

async function loadCropArt(
  registry: Pick<ContentRegistry, 'crops'>,
  contentArt: OverworldContentArtRequests,
): Promise<Readonly<Record<string, LoadedAsset>>> {
  return Object.fromEntries(await Promise.all(
    [...registry.crops.values()]
      .filter(({ retired }) => retired !== true)
      .map(async (definition) => {
        const kind = definition.id.slice('crop:'.length);
        const asset = await contentArt.crop(kind);
        if (asset === null) throw new Error(`Active crop artwork is unavailable: ${definition.id}`);
        return [kind, asset] as const;
      }),
  ));
}

const PRELOADED_TERRAIN_ASSET_IDS = [
  'tile_cf_stone_cliff_variants',
  'tile_cf_stone_cliff_inverse_overlay',
  'tile_cf_cave_wall',
  'tile_cf_waterfall',
] as const;

/** Unique terrain-registry assets which are not already owned by a named
 * runtime field in the main overworld batch. Kept pure so duplicate decoding
 * remains directly regression-testable. */
export function additionalTerrainAssetIds(): readonly string[] {
  const terrainAssetIds = new Set<string>(['tile_cf_hearth_pavement', 'tile_cf_cinder_escarpment', 'tile_cf_cliff_waterfall']);
  for (const family of Object.values(TERRAIN_CLIFF_FAMILIES)) {
    if (!family.available) continue;
    const tileSet = family.tileSet;
    for (const assetId of [
      tileSet.assetId,
      tileSet.insetAssetId,
      tileSet.rampAssetId,
      tileSet.waterfallAssetId,
      tileSet.stairAssetId,
      tileSet.ladderAssetId,
      tileSet.ledgeBank?.assetId,
    ]) if (assetId !== undefined) terrainAssetIds.add(assetId);
    if (tileSet.rampBank !== null) terrainAssetIds.add(tileSet.rampBank.assetId);
  }
  for (const family of Object.values(TERRAIN_SURFACE_FAMILIES)) {
    terrainAssetIds.add(family.assetId);
    terrainAssetIds.add(family.sheetAssetId);
    terrainAssetIds.add(family.ledgeBank.assetId);
    terrainAssetIds.add(family.rampBanks.wood.assetId);
    terrainAssetIds.add(family.rampBanks.stone.assetId);
  }
  for (const { assetId } of PAVING_FAMILIES) terrainAssetIds.add(assetId);
  for (const assetId of PRELOADED_TERRAIN_ASSET_IDS) terrainAssetIds.delete(assetId);
  return [...terrainAssetIds];
}

/** Route legacy kinds through the same source catalogue used by candidate export. */
function legacyLandmarkArt(existing:Readonly<Record<string,LoadedAsset>>):Readonly<Record<string,LoadedAsset>> {
  const assetsByName=new Map(Object.values(existing).map(asset=>[asset.name,asset]));
  const result={...existing};
  for(const [kind,name] of Object.entries(LEGACY_LANDMARK_ASSET_NAMES)) {
    const asset=assetsByName.get(name);
    if(!asset) throw new Error(`Legacy landmark asset missing: ${kind}/${name}`);
    result[kind]=asset;
  }
  return result;
}

/** Named terrain art fields and the asset each loads (also read by scripts/terrain-plan.ts). */
export const MAP_EDITOR_ASSET_NAMES = {
  horse: 'horse_cf_bramble',
  merchantNpc: 'npc_cf_bartender_bruno',
  farmerBobNpc: 'npc_cf_farmer_bob',
  fishermanFinNpc: 'npc_cf_fisherman_fin',
  chest: 'prop_cf_chest',
  archeryTarget: 'prop_cf_archery_target',
  rockStone: 'resource_cf_rock_stone',
  poiFlowersPink: LEGACY_LANDMARK_ASSET_NAMES.poi_flowers_pink,
  poiFlowersGold: LEGACY_LANDMARK_ASSET_NAMES.poi_flowers_gold,
  poiStump: LEGACY_LANDMARK_ASSET_NAMES.poi_stump,
  poiFallenLog: LEGACY_LANDMARK_ASSET_NAMES.poi_fallen_log,
  poiRockSmall: LEGACY_LANDMARK_ASSET_NAMES.poi_rock_small,
  campTent: LEGACY_LANDMARK_ASSET_NAMES.camp_tent,
  homesteadTentMarker: LEGACY_LANDMARK_ASSET_NAMES.homestead_tent_marker,
  homesteadTentLarge: LEGACY_LANDMARK_ASSET_NAMES.homestead_tent_large,
  campfire: LEGACY_LANDMARK_ASSET_NAMES.camp_campfire,
  campRoundStool: LEGACY_LANDMARK_ASSET_NAMES.camp_round_stool,
  campBench: LEGACY_LANDMARK_ASSET_NAMES.camp_bench,
  campStumpSeat: LEGACY_LANDMARK_ASSET_NAMES.camp_stump_seat,
  campChair: LEGACY_LANDMARK_ASSET_NAMES.camp_chair,
  campFishingRod: LEGACY_LANDMARK_ASSET_NAMES.camp_fishing_rod,
  campPond: LEGACY_LANDMARK_ASSET_NAMES.camp_pond,
  farmHouse: LEGACY_LANDMARK_ASSET_NAMES.farm_house,
  farmHayBale: LEGACY_LANDMARK_ASSET_NAMES.farm_hay_bale,
  farmHayStack: LEGACY_LANDMARK_ASSET_NAMES.farm_hay_stack,
  farmPottedFlowers: LEGACY_LANDMARK_ASSET_NAMES.farm_potted_flowers,
  farmGrave: LEGACY_LANDMARK_ASSET_NAMES.farm_grave,
  fishermanHut: LEGACY_LANDMARK_ASSET_NAMES.fisher_hut,
  fishingDock: LEGACY_LANDMARK_ASSET_NAMES.fisher_dock,
  trapdoor: LEGACY_LANDMARK_ASSET_NAMES.residence_trapdoor,
  cellarLadder: LEGACY_LANDMARK_ASSET_NAMES.cellar_ladder,
  interiorDoor: LEGACY_LANDMARK_ASSET_NAMES.residence_door,
  interiorBed: LEGACY_LANDMARK_ASSET_NAMES.residence_bed,
  interiorBookshelf: LEGACY_LANDMARK_ASSET_NAMES.residence_bookshelf,
  interiorTable: LEGACY_LANDMARK_ASSET_NAMES.marlow_tent_table,
  caveSupport: LEGACY_LANDMARK_ASSET_NAMES.cellar_support,
  woodFloor: 'tile_cf_wood_floor',
  hearthTownhouseFloor: 'tile_cf_hearth_townhouse_floor',
  hearthCheckerFloor: 'tile_cf_hearth_checker_floor',
  hearthBluetileFloor: 'tile_cf_hearth_bluetile_floor',
  hearthParquetFloor: 'tile_cf_hearth_parquet_floor',
  hearthPartitionWindow: 'prop_cf_hearth_partition_window',
  hearthDoorwayFrame: 'prop_cf_hearth_doorway_frame',
  hearthDoorwayJambLeft: 'prop_cf_hearth_doorway_jamb_left',
  hearthDoorwayJambRight: 'prop_cf_hearth_doorway_jamb_right',

  interiorWall: 'tile_cf_interior_wall',
  hearthInteriorWall: 'prop_cf_hearth_plaster_wall',
  hearthInteriorFrame: 'prop_cf_willow_wall_frame',
  caveFloor: 'tile_cf_cave_floor',
  caveFloor2: 'tile_cf_cave_floor_2',
  caveFloorDecoration: 'tile_cf_cave_floor_decoration',
  caveFloorMiddle: 'tile_cf_cave_floor_middle',
  caveWall: 'tile_cf_cave_wall',
  rogueVolcanicFloor: 'tile_cf_rogue_volcanic_floor',
  rogueVolcanicWall: 'tile_cf_rogue_volcanic_wall',
  rogueVolcanicLava: 'tile_cf_rogue_volcanic_lava',
  rogueDungeonFloor: 'tile_cf_rogue_dungeon_floor',
  rogueDungeonWall: 'tile_cf_rogue_dungeon_wall',
  rogueCaveDoorway: 'prop_cf_cave_doorway',
  hearthDescentDoor: 'prop_cf_dungeon_door_closed',
  grass: 'tile_cf_grass',
  stoneCliffInverseOverlay: 'tile_cf_stone_cliff_inverse_overlay',
  dirtTerrace: 'tile_cf_path',
  dirtCliffEdge: 'tile_cf_grass_dirt_cliff_edge',
  dirtCliffRamp: 'tile_cf_grass_dirt_cliff_ramp',
  farmland: 'tile_cf_farmland',
  farmlandWet: 'tile_cf_farmland_wet',
  farmlandGrassInset: 'tile_cf_farmland_grass_inset',
  grassTuft: 'tile_cf_grass_tuft',
  water: 'tile_cf_water',
  freshwater: 'tile_cf_freshwater',
  freshwaterInset: 'tile_cf_freshwater_inset',
  waterfall: 'tile_cf_waterfall',
  waterfallFlow: 'tile_cf_waterfall_flow',
  waterRockFlow: 'tile_cf_water_rock_flow',
  beach: 'tile_cf_beach',
  beachInset: 'tile_cf_beach_inset',
  desert: 'tile_cf_desert',
  desertShore: 'tile_cf_desert_shore',
  desertShoreInset: 'tile_cf_desert_shore_inset',
  desertGrass: 'tile_cf_desert_grass',
  desertGrassEdge: 'tile_cf_desert_grass_edge',
  desertGrassInset: 'tile_cf_desert_grass_inset',
  savannaGrassInset: 'tile_cf_savanna_grass_inset',
  cliff: 'tile_cf_stone_cliff_variants',
  waterRipples: 'tile_cf_water_ripples',
  treeFruiting: 'tree_cf_fruit_fruiting',
  treeMature: 'tree_cf_fruit_mature',
  treeOak: 'tree_cf_oak_mature',
  treeBirch: 'tree_cf_birch_mature',
  treeSpruce: 'tree_cf_spruce_mature',
  treeAcacia: 'tree_cf_acacia_mature',
  treePalm: 'tree_cf_palm_mature',
  cactus: 'resource_cf_cactus',
  missingItem: 'system_missing_asset',
  treeSapling: 'tree_cf_fruit_small',
  treeYoung: 'tree_cf_fruit_medium',
  treeOakSapling: 'tree_cf_oak_sapling',
  treeOakYoung: 'tree_cf_oak_young',
  treeBirchSapling: 'tree_cf_birch_sapling',
  treeBirchYoung: 'tree_cf_birch_young',
  treeSpruceSapling: 'tree_cf_spruce_sapling',
  treeSpruceYoung: 'tree_cf_spruce_young',
  treeStumpSmall: 'tree_cf_oak_stump_small',
  treeStumpMedium: 'tree_cf_oak_stump_medium',
  treeStump: 'tree_cf_oak_stump',
  treeBirchStumpSmall: 'tree_cf_birch_stump_small',
  treeBirchStumpMedium: 'tree_cf_birch_stump_medium',
  treeBirchStump: 'tree_cf_birch_stump',
  treeSpruceStumpSmall: 'tree_cf_spruce_stump_small',
  treeSpruceStumpMedium: 'tree_cf_spruce_stump_medium',
  treeSpruceStump: 'tree_cf_spruce_stump',
  treeFruitStumpSmall: 'tree_cf_fruit_stump_small',
  treeFruitStumpMedium: 'tree_cf_fruit_stump_medium',
  treeFruitStump: 'tree_cf_fruit_stump',
  treeAcaciaStump: 'tree_cf_acacia_stump',
  treePalmStump: 'tree_cf_palm_stump',
} as const;

/** Loads the terrain, objects and live actors used by the retained map renderer.
 * Live players need the modular rig (including held-light poses), and runtime
 * NPCs need wildlife/mount and enemy banks. Weather, combat tools and the
 * browser-SVG UiSkin icon set remain excluded; requests share the bounded queue. */
export async function loadMapEditorArt(
  ui: PixelUi,
  uiSkin: UiSkin,
  registry: Pick<ContentRegistry, 'items' | 'crops'> = bootstrapContentRegistry(),
): Promise<OverworldArt> {
  const contentArt = createOverworldContentArtRequests(registry);
  const [namedEntries, natureDecorations, oceanSurfaceDecorations, fruitTrees,
    itemIcons, crops, wildlife, oreNodes, registeredTerrainEntries,
    playerRig, rogueEnemies, heldLightEntries] = await Promise.all([
    Promise.all(Object.entries(MAP_EDITOR_ASSET_NAMES).map(async ([key, assetName]) => [
      key, await loadGeneratedAsset(assetName, 'summer'),
    ] as const)),
    loadNatureDecorationArt(),
    Promise.all([
      loadGeneratedAsset('nature_cf_ocean_surface_01', 'summer'),
      loadGeneratedAsset('nature_cf_ocean_surface_02', 'summer'),
    ]),
    loadFruitTreeArt(),
    loadItemIconArt(registry, contentArt),
    loadCropArt(registry, contentArt),
    loadWildlifeArt(),
    loadOreArt('resource_cf_ore_', ''),
    Promise.all(additionalTerrainAssetIds().map(async (assetId) => [
      assetId, await loadGeneratedAsset(assetId, 'summer'),
    ] as const)),
    loadPlayerRig(),
    loadRogueEnemyArt(),
    Promise.all((['torch', 'lantern'] as const).map(async (kind) => {
      const [idle, running, idleHands, runningHands] = await Promise.all([
        loadGeneratedAsset(`tool_cf_${kind}_idle`, 'summer'),
        loadGeneratedAsset(`tool_cf_${kind}_running`, 'summer'),
        loadGeneratedAsset(`hands_cf_${kind}_idle`, 'summer'),
        loadGeneratedAsset(`hands_cf_${kind}_running`, 'summer'),
      ]);
      return [kind, { idle, running, idleHands, runningHands }] as const;
    })),
  ]);
  const named = Object.fromEntries(namedEntries) as Record<keyof typeof MAP_EDITOR_ASSET_NAMES, LoadedAsset>;
  const art = {
    hearthResources: await loadHearthResourceArt(),
    trees: await loadTreeArt(),
    ...named,
    terrainAssets: {
      ...Object.fromEntries(registeredTerrainEntries),
      tile_cf_stone_cliff_variants: named.cliff,
      tile_cf_stone_cliff_inverse_overlay: named.stoneCliffInverseOverlay,
      tile_cf_cave_floor: named.caveFloor,
      tile_cf_cave_floor_2: named.caveFloor2,
      tile_cf_cave_floor_decoration: named.caveFloorDecoration,
      tile_cf_cave_floor_middle: named.caveFloorMiddle,
      tile_cf_cave_wall: named.caveWall,
      tile_cf_waterfall: named.waterfall,
    },
    wildlife,
    playerRig,
    rogueEnemies,
    heldLights: Object.fromEntries(heldLightEntries),
    natureDecorations,
    oceanSurfaceDecorations,
    fruitTrees,
    fruits: {},
    itemIcons,
    crops,
    oreNodes,
    poiDecorations: legacyLandmarkArt({
      poi_flowers_pink: named.poiFlowersPink,
      poi_flowers_gold: named.poiFlowersGold,
      poi_stump: named.poiStump,
      poi_fallen_log: named.poiFallenLog,
      poi_rock_small: named.poiRockSmall,
      camp_tent: named.campTent,
      homestead_tent_marker: named.homesteadTentMarker,
      homestead_tent_large: named.homesteadTentLarge,
      camp_campfire: named.campfire,
      camp_round_stool: named.campRoundStool,
      camp_bench: named.campBench,
      camp_stump_seat: named.campStumpSeat,
      camp_chair: named.campChair,
      camp_pond: named.campPond,
      camp_fishing_rod: named.campFishingRod,
      camp_rock: named.poiRockSmall,
      camp_flowers: named.poiFlowersPink,
      farm_house: named.farmHouse,
      farm_hay_bale: named.farmHayBale,
      farm_hay_stack: named.farmHayStack,
      farm_potted_flowers: named.farmPottedFlowers,
      farm_grave: named.farmGrave,
      fisher_hut: named.fishermanHut,
      fisher_dock: named.fishingDock,
      fisher_fixed_line: named.campFishingRod,
      farm_stump: named.poiStump,
      farm_fallen_log: named.poiFallenLog,
      residence_trapdoor: named.trapdoor,
      residence_door: named.interiorDoor,
      residence_bed: named.interiorBed,
      residence_bookshelf: named.interiorBookshelf,
      marlow_tent_table: named.interiorTable,
      cellar_ladder: named.cellarLadder,
      cellar_support: named.caveSupport,
    }),
    ui,
    uiSkin,
  };
  // Terrain, prefab, decoration and unmounted live-actor dependencies are
  // complete above. Keeping this adapter separate
  // avoids manufacturing hundreds of unused gameplay-art fields.
  return art as unknown as OverworldArt;
}

/** World art (static world S6): terrain, trees, props, buildings and resources. The game loads
 * these by need, from the packs the chunks around the player name (see `lazy-art.ts`), never at
 * startup. Field name to asset. */
export const WORLD_ART_ASSET_NAMES = {
  beeHive: 'prop_cf_bee_hive',
  beeNest: 'prop_cf_bee_nest',
  rockStone: 'resource_cf_rock_stone',
  woodFloor: 'tile_cf_wood_floor',
  hearthTownhouseFloor: 'tile_cf_hearth_townhouse_floor',
  hearthCheckerFloor: 'tile_cf_hearth_checker_floor',
  hearthBluetileFloor: 'tile_cf_hearth_bluetile_floor',
  hearthParquetFloor: 'tile_cf_hearth_parquet_floor',
  hearthPartitionWindow: 'prop_cf_hearth_partition_window',
  hearthDoorwayFrame: 'prop_cf_hearth_doorway_frame',
  hearthDoorwayJambLeft: 'prop_cf_hearth_doorway_jamb_left',
  hearthDoorwayJambRight: 'prop_cf_hearth_doorway_jamb_right',
  interiorWall: 'tile_cf_interior_wall',
  hearthInteriorWall: 'prop_cf_hearth_plaster_wall',
  hearthInteriorFrame: 'prop_cf_willow_wall_frame',
  caveFloor: 'tile_cf_cave_floor',
  caveFloor2: 'tile_cf_cave_floor_2',
  caveFloorDecoration: 'tile_cf_cave_floor_decoration',
  caveFloorMiddle: 'tile_cf_cave_floor_middle',
  caveWall: 'tile_cf_cave_wall',
  rogueVolcanicFloor: 'tile_cf_rogue_volcanic_floor',
  rogueVolcanicWall: 'tile_cf_rogue_volcanic_wall',
  rogueVolcanicLava: 'tile_cf_rogue_volcanic_lava',
  rogueDungeonFloor: 'tile_cf_rogue_dungeon_floor',
  rogueDungeonWall: 'tile_cf_rogue_dungeon_wall',
  rogueCaveDoorway: 'prop_cf_cave_doorway',
  hearthDescentDoor: 'prop_cf_dungeon_door_closed',
  caveSupport: LEGACY_LANDMARK_ASSET_NAMES.cellar_support,
  grass: 'tile_cf_grass',
  stoneCliffInverseOverlay: 'tile_cf_stone_cliff_inverse_overlay',
  dirtTerrace: 'tile_cf_path',
  dirtCliffEdge: 'tile_cf_grass_dirt_cliff_edge',
  dirtCliffRamp: 'tile_cf_grass_dirt_cliff_ramp',
  farmland: 'tile_cf_farmland',
  farmlandWet: 'tile_cf_farmland_wet',
  farmlandGrassInset: 'tile_cf_farmland_grass_inset',
  grassTuft: 'tile_cf_grass_tuft',
  water: 'tile_cf_water',
  freshwater: 'tile_cf_freshwater',
  freshwaterInset: 'tile_cf_freshwater_inset',
  waterfall: 'tile_cf_waterfall',
  waterfallFlow: 'tile_cf_waterfall_flow',
  waterRockFlow: 'tile_cf_water_rock_flow',
  beach: 'tile_cf_beach',
  beachInset: 'tile_cf_beach_inset',
  desert: 'tile_cf_desert',
  desertShore: 'tile_cf_desert_shore',
  desertShoreInset: 'tile_cf_desert_shore_inset',
  desertGrass: 'tile_cf_desert_grass',
  desertGrassEdge: 'tile_cf_desert_grass_edge',
  desertGrassInset: 'tile_cf_desert_grass_inset',
  savannaGrassInset: 'tile_cf_savanna_grass_inset',
  cliff: 'tile_cf_stone_cliff_variants',
  chest: 'prop_cf_chest',
  archeryTarget: 'prop_cf_archery_target',
  waterRipples: 'tile_cf_water_ripples',
  treeFruiting: 'tree_cf_fruit_fruiting',
  treeMature: 'tree_cf_fruit_mature',
  treeOak: 'tree_cf_oak_mature',
  treeBirch: 'tree_cf_birch_mature',
  treeSpruce: 'tree_cf_spruce_mature',
  treeAcacia: 'tree_cf_acacia_mature',
  treePalm: 'tree_cf_palm_mature',
  treeSapling: 'tree_cf_fruit_small',
  treeYoung: 'tree_cf_fruit_medium',
  treeOakSapling: 'tree_cf_oak_sapling',
  treeOakYoung: 'tree_cf_oak_young',
  treeBirchSapling: 'tree_cf_birch_sapling',
  treeBirchYoung: 'tree_cf_birch_young',
  treeSpruceSapling: 'tree_cf_spruce_sapling',
  treeSpruceYoung: 'tree_cf_spruce_young',
  treeStumpSmall: 'tree_cf_oak_stump_small',
  treeStumpMedium: 'tree_cf_oak_stump_medium',
  treeStump: 'tree_cf_oak_stump',
  treeBirchStumpSmall: 'tree_cf_birch_stump_small',
  treeBirchStumpMedium: 'tree_cf_birch_stump_medium',
  treeBirchStump: 'tree_cf_birch_stump',
  treeSpruceStumpSmall: 'tree_cf_spruce_stump_small',
  treeSpruceStumpMedium: 'tree_cf_spruce_stump_medium',
  treeSpruceStump: 'tree_cf_spruce_stump',
  treeFruitStumpSmall: 'tree_cf_fruit_stump_small',
  treeFruitStumpMedium: 'tree_cf_fruit_stump_medium',
  treeFruitStump: 'tree_cf_fruit_stump',
  treeAcaciaStump: 'tree_cf_acacia_stump',
  treePalmStump: 'tree_cf_palm_stump',
  cactus: 'resource_cf_cactus',
} as const satisfies Partial<Record<keyof OverworldArt, string>>;

/** Terrain registry assets, the named terrain fields they alias, and legacy landmark kinds. */
function lazyTerrainAssets(): Readonly<Record<string, LoadedAsset>> {
  return lazyAssetRecord({
    ...Object.fromEntries(additionalTerrainAssetIds().map(assetId => [assetId, assetId])),
    ...Object.fromEntries(PRELOADED_TERRAIN_ASSET_IDS.map(assetId => [assetId, assetId])),
    tile_cf_cave_floor: 'tile_cf_cave_floor',
    tile_cf_cave_floor_2: 'tile_cf_cave_floor_2',
    tile_cf_cave_floor_decoration: 'tile_cf_cave_floor_decoration',
    tile_cf_cave_floor_middle: 'tile_cf_cave_floor_middle',
    ...Object.fromEntries(DELVE_GROUND_ASSET_NAMES.map(name => [name, name])),
  });
}

/** Gameplay art other than the world (static world S6): loaded the first time it is needed. */
export const GAMEPLAY_ART_ASSET_NAMES = {
  avatar: 'avatar_cf_farmer',
  avatarAxe: 'avatar_cf_farmer_axe',
  horse: 'horse_cf_bramble',
  mountedHorse: 'horse_cf_bramble_mounted',
  horsePack: 'horse_pack',
  sheepdog: 'sheepdog',
  merchantNpc: 'npc_cf_bartender_bruno',
  farmerBobNpc: 'npc_cf_farmer_bob',
  fishermanFinNpc: 'npc_cf_fisherman_fin',
  itemStone: 'item_cf_stone',
  iconAxe: 'icon_tool_wood_axe',
  iconHoe: 'icon_tool_wood_hoe',
  iconPickaxe: 'icon_tool_wood_pickaxe',
  iconWateringCan: 'icon_cf_watering_can',
  iconBow: 'icon_cf_bow',
  iconShovel: 'icon_tool_wood_shovel',
  iconHammer: 'icon_cf_hammer',
  iconSword: 'icon_cf_sword',
  itemArrow: 'item_cf_arrow',
  itemWood: 'item_cf_wood',
  itemPlank: 'item_cf_plank',
  itemStick: 'item_cf_stick',
  itemTorch: 'item_cf_torch',
  itemLantern: 'item_cf_lantern',
  itemOrchardTea: 'icon_cf_effect_orchard_tea',
  rainStreak: 'effect_cf_rain_streak',
  rainSplash: 'effect_cf_rain_splash',
  cloudShadow: 'effect_cf_cloud_shadow',
  windGust: 'effect_cf_wind_gust',
  oakLeaf: 'effect_cf_leaf_oak',
  birchLeaf: 'effect_cf_leaf_birch',
  spruceLeaf: 'effect_cf_leaf_spruce',
  cropTimer: 'ui_cf_crop_timer',
} as const satisfies Partial<Record<keyof OverworldArt, string>>;

/** Swing, cast and water sheets by character action (what the player's tool draws). */
export const ACTION_TOOL_ASSET_NAMES = {
  swing_axe: 'tool_cf_iron_axe_action',
  swing_sword: 'tool_cf_iron_sword_action',
  swing_pickaxe: 'tool_cf_iron_pickaxe_action',
  swing_hoe: 'tool_cf_iron_hoe_action',
  water: 'tool_cf_watering_can_action',
  ranged_weapon: 'tool_cf_wooden_bow_action',
  fish_cast: 'tool_cf_wooden_fishing_rod_action',
  fish_reel: 'tool_cf_wooden_fishing_rod_action',
} as const;

const WILDLIFE_BANKS: readonly (readonly [string, number])[] = [
  ["horse", 5], ["cow", 9], ["sheep", 9], ["pig", 16], ["chicken", 18], ["rooster", 1], ["duck", 5], ["goose", 6],
  ["swan", 3], ["frog", 6], ["mouse", 4], ["butterfly", 1], ["bee", 1], ["camel", 3], ["scarab", 4], ["vulture", 4], ["snail", 4],
];

/** Young and shorn animals of the farms; each coat of the shop's animals has one sheet of a family. */
const FARM_ANIMAL_BANKS: readonly (readonly [string, number])[] = [
  ["farm_sheep_young", 2], ["farm_sheep_shorn", 2], ["farm_sheep_half", 2], ["farm_cow_young", 4], ["farm_chicken_young", 1],
];

function lazyWildlifeArt(): Readonly<Record<string, readonly LoadedAsset[]>> {
  const numbered = (prefix: string, count: number, suffix = ''): readonly LoadedAsset[] =>
    lazyAssetList(Array.from({ length: count }, (_, variant) => `${prefix}${String(variant + 1).padStart(2, "0")}${suffix}`));
  return Object.fromEntries([
    ...WILDLIFE_BANKS.map(([species, count]) => [species, numbered(`wildlife_cf_${species}_`, count)] as const),
    ...FARM_ANIMAL_BANKS.map(([family, count]) => [family, numbered(`${family}_`, count)] as const),
    ...["idle", "look", "submerged", "dive", "emerge", "bubbles"].map(animation =>
      [`capybara_${animation}`, numbered('wildlife_cf_capybara_', 2, `_${animation}`)] as const),
  ]);
}

function lazyCharacterPart(standing: string, mounted: string, action: string): CharacterPartArt {
  const part = {} as CharacterPartArt;
  defineLazyAsset(part, 'standing', standing);
  defineLazyAsset(part, 'mounted', mounted);
  defineLazyAsset(part, 'action', action);
  return Object.freeze(part);
}

function lazyCharacterPartMap(entries: readonly (readonly [string, string, string, string])[]): Readonly<Record<string, CharacterPartArt>> {
  return Object.freeze(Object.fromEntries(entries.map(([kind, standing, mounted, action]) =>
    [kind, lazyCharacterPart(standing, mounted, action)])));
}

function lazyHeldLight(kind: 'torch' | 'lantern'): HeldLightArt {
  const light = {} as HeldLightArt;
  defineLazyAsset(light, 'idle', `tool_cf_${kind}_idle`);
  defineLazyAsset(light, 'running', `tool_cf_${kind}_running`);
  defineLazyAsset(light, 'idleHands', `hands_cf_${kind}_idle`);
  defineLazyAsset(light, 'runningHands', `hands_cf_${kind}_running`);
  return Object.freeze(light);
}

/** Every body an enemy of the Delve or of a camp may have: a kind that is not here is not drawn. */
export const ROGUE_ENEMY_ACTORS = [
  ['skeleton', 'enemy_cf_skeleton'], ['skeleton_bowman', 'enemy_cf_skeleton_bowman'], ['skeleton_mage', 'enemy_cf_skeleton_mage'],
  ['skeleton_swordman', 'enemy_cf_skeleton_swordman'], ['slime_small', 'enemy_cf_slime_small_blue'], ['slime_small_red', 'enemy_cf_slime_small_red'],
  ['slime_small_green', 'enemy_cf_slime_small_green'], ['slime_big_green', 'enemy_cf_slime_big_green'],
    ['slime_big', 'enemy_cf_slime_big_blue'], ['cowling', 'enemy_cf_cowling_01'], ['cowling_mage', 'enemy_cf_cowling_mage_01'],
  ['flying_skull', 'enemy_cf_flying_skull'], ...FOE_ACTORS,
] as const;

/** Item icons and crop sprites by runtime kind, named by the content registry (static world S6:
 * each loads when first drawn; `renameLazyContentArt` follows live content changes). */
export function contentArtNames(registry: Pick<ContentRegistry, 'items' | 'crops'>): { readonly items: Record<string, string>; readonly crops: Record<string, string> } {
  const items: Record<string, string> = {};
  for (const definition of registry.items.values()) {
    if (definition.retired !== true) items[definition.id.slice('item:'.length)] = definition.icon.asset;
  }
  for (const [kind, asset] of [
    ["fence_horizontal", "prop_cf_fence_horizontal"], ["fence_connected", "prop_cf_willow_boundary_wood_large_connected"],
    ["fence_vertical", "prop_cf_fence_vertical"], ["fence_corner", "prop_cf_fence_corner"], ["fence_left_end", "prop_cf_fence_left_end"],
    ['quest_offer', 'icon_cf_quest_offer'], ['quest_complete', 'icon_cf_quest_complete'],
    ['watch_ask', 'icon_watch_ask'], ['watch_alarm', 'icon_watch_alarm'], ['stolen_mark', 'icon_stolen_mark'],
    ['wild_chest_iron_shut', 'prop_wild_chest_iron_shut'], ['wild_chest_iron_open', 'prop_wild_chest_iron_open'], ['wild_chest_brass_shut', 'prop_wild_chest_brass_shut'], ['wild_chest_brass_open', 'prop_wild_chest_brass_open'], ['wild_chest_steel_shut', 'prop_wild_chest_steel_shut'], ['wild_chest_steel_open', 'prop_wild_chest_steel_open'],
    ['watch_eye_0', 'icon_watch_eye_0'], ['watch_eye_1', 'icon_watch_eye_1'], ['watch_eye_2', 'icon_watch_eye_2'], ['watch_eye_3', 'icon_watch_eye_3'],
  ] as const) items[kind] = asset;
  const crops: Record<string, string> = {};
  for (const definition of registry.crops.values()) {
    if (definition.retired !== true) crops[definition.id.slice('crop:'.length)] = definition.asset;
  }
  return { items, crops };
}

type LazyGameplayArtKey = keyof typeof GAMEPLAY_ART_ASSET_NAMES | 'wildlife' | 'rogueEnemies' | 'mountedHorses' | 'heldLights'
  | 'actionAssets' | 'hearthResources' | 'oreItems' | 'itemIcons' | 'crops' | 'groundItems';

/** Adds the lazily loaded gameplay art (static world S6). */
export function withLazyGameplayArt(eager: Omit<OverworldArt, LazyWorldArtKey | LazyGameplayArtKey>,
  registry: Pick<ContentRegistry, 'items' | 'crops'>): Omit<OverworldArt, LazyWorldArtKey> {
  const content = contentArtNames(registry);
  const art = {
    ...eager,
    wildlife: lazyWildlifeArt(),
    rogueEnemies: lazyAssetRecord(Object.fromEntries(ROGUE_ENEMY_ACTORS.map(([kind, actorId]) => {
      if (actorId.startsWith('foe_')) return [kind, actorId];
      const entry = cuteFantasyActor(actorId);
      if (entry === undefined) throw new Error(`Unknown Cute Fantasy actor: ${actorId}`);
      return [kind, entry.asset];
    }))),
    foeEffects: lazyAssetRecord(Object.fromEntries(FOE_EFFECTS.map(name => [name, name]))),
    mountedHorses: lazyAssetList(Array.from({ length: 5 }, (_, variant) => `wildlife_cf_horse_mounted_${String(variant + 1).padStart(2, "0")}`)),
    heldLights: Object.freeze({ torch: lazyHeldLight('torch'), lantern: lazyHeldLight('lantern') }),
    actionAssets: lazyAssetRecord(ACTION_TOOL_ASSET_NAMES),
    hearthResources: lazyHearthResourceArt(),
    oreItems: lazyAssetRecord(Object.fromEntries(SURVIVAL_ORE_KINDS.map(resourceKind => {
      const oreKind = resourceKind.slice("ore_".length);
      return [`${oreKind}_ore`, `item_cf_${oreKind}_ore`];
    }))),
    itemIcons: lazyContentArt(content.items),
    crops: lazyContentArt(content.crops),
    groundItems: lazyAssetRecord(Object.fromEntries(GROUND_DROP_PROP_ITEMS.map(kind => [kind,
      (FRUIT_TREE_KINDS as readonly string[]).includes(kind) ? `fruit_cf_${kind}_fallen` : `item_cf_${kind}`]))),
  };
  for (const [key, name] of Object.entries(GAMEPLAY_ART_ASSET_NAMES)) defineLazyAsset(art, key, name);
  return art as unknown as Omit<OverworldArt, LazyWorldArtKey>;
}

type LazyWorldArtKey = keyof typeof WORLD_ART_ASSET_NAMES | 'terrainAssets' | 'poiDecorations' | 'natureDecorations'
  | 'oceanSurfaceDecorations' | 'fruitTrees' | 'fruits' | 'trees' | 'oreNodes';

/** Adds the lazily loaded world art to the eagerly loaded rest. */
export function withLazyWorldArt(eager: Omit<OverworldArt, LazyWorldArtKey>): OverworldArt {
  // Added to the same object: a copy (`...eager`) would read every lazy picture once, now, and keep its empty stand-in for ever.
  const art = Object.assign(eager, {
    terrainAssets: lazyTerrainAssets(),
    poiDecorations: lazyAssetRecord({ ...LEGACY_LANDMARK_ASSET_NAMES, fisher_fixed_line: LEGACY_LANDMARK_ASSET_NAMES.camp_fishing_rod }),
    natureDecorations: lazyNatureDecorationArt(),
    oceanSurfaceDecorations: lazyAssetList(['nature_cf_ocean_surface_01', 'nature_cf_ocean_surface_02']),
    fruitTrees: lazyAssetRecord(Object.fromEntries([...FRUIT_TREE_KINDS.map(kind => [`tree_${kind}`, `tree_cf_${kind}_fruiting`]), ...VINE_ART.map(name => [name, name])])),
    fruits: lazyAssetRecord(Object.fromEntries([...FRUIT_TREE_KINDS, 'date', ...VINE_GRAPES].map(kind => [kind, `fruit_cf_${kind}`]))),
    trees: lazyTreeArt(),
    oreNodes: lazyAssetRecord(oreNodeAssetNames()),
  });
  for (const [key, name] of Object.entries(WORLD_ART_ASSET_NAMES)) defineLazyAsset(art, key, name);
  return art as unknown as OverworldArt;
}

export async function loadOverworldArt(
  registry: Pick<ContentRegistry, 'items' | 'crops' | 'skillTrees'> = bootstrapContentRegistry(),
): Promise<OverworldArt> {
  // Static world S6: only the UI, the player's body and the missing-item icon load at startup.
  // Everything else is lazy (see `lazy-art.ts`): world art from the chunks' packs, and the rest
  // (outfits, tools, creatures, NPCs, items, crops, weather) the first time it is needed.
  const [base, hands, missingItem, ui, uiSkin] = await Promise.all([
    loadCharacterPart(...PLAYER_RIG_CORE_ASSETS.base),
    loadCharacterPart(...PLAYER_RIG_CORE_ASSETS.hands),
    loadGeneratedAsset("system_missing_asset", "summer"),
    loadPixelUi(),
    loadGameplayUiSkin(registry),
  ]);
  const art: Omit<OverworldArt, LazyWorldArtKey | LazyGameplayArtKey> = {
    playerRig: {
      base, hands,
      hair: lazyCharacterPartMap(PLAYER_RIG_HAIR_ASSETS),
      shirts: lazyCharacterPartMap(PLAYER_RIG_SHIRT_ASSETS),
      pants: lazyCharacterPartMap(PLAYER_RIG_PANTS_ASSETS),
      shoes: lazyCharacterPartMap(PLAYER_RIG_SHOE_ASSETS),
    },
    missingItem,
    ui,
    uiSkin,
  };
  return withLazyWorldArt(withLazyGameplayArt(art, registry));
}

export function isOverworldRoad(tileX: number, tileY: number): boolean {
  const vertical =
    tileX > 0 && tileX < 79 && (tileX % 16 === 15 || tileX % 16 === 0);
  const horizontal =
    tileY > 0 && tileY < 79 && (tileY % 16 === 15 || tileY % 16 === 0);
  return vertical || horizontal;
}

function frame(
  asset: LoadedAsset,
  animation = "base",
  index = 0,
): AtlasFrame | null {
  return selectAtlasFrame(asset.metadata, animation, index);
}

export type AvatarPalette = "normal" | "stone";

const stoneFrameCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();

/**
 * Builds a small native-resolution stone sprite once, rather than relying on
 * CanvasRenderingContext2D.filter support in the per-frame render loop.
 */
function stoneFrame(source: AssetFrameSource): HTMLCanvasElement {
  const imageKey = source.image as object;
  let imageFrames = stoneFrameCache.get(imageKey);
  if (imageFrames === undefined) {
    imageFrames = new Map();
    stoneFrameCache.set(imageKey, imageFrames);
  }
  const key = `${source.x}:${source.y}:${source.width}:${source.height}`;
  const cached = imageFrames.get(key);
  if (cached !== undefined) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const stoneContext = canvas.getContext("2d", { willReadFrequently: true });
  if (stoneContext !== null) {
    stoneContext.imageSmoothingEnabled = false;
    stoneContext.drawImage(
      source.image,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      source.width,
      source.height,
    );
    try {
      const pixels = stoneContext.getImageData(0, 0, source.width, source.height);
      applyStonePalette(pixels.data, source.width, source.height);
      stoneContext.putImageData(pixels, 0, 0);
    } catch {
      // Same-origin generated atlases are readable. Keep a visible stone
      // fallback if a browser nevertheless protects the canvas pixel buffer.
      stoneContext.globalCompositeOperation = "source-atop";
      stoneContext.fillStyle = "rgba(116, 125, 130, 0.82)";
      stoneContext.fillRect(0, 0, source.width, source.height);
      stoneContext.globalCompositeOperation = "source-over";
    }
  }
  markCanvasRevision(canvas); imageFrames.set(key, canvas);
  return canvas;
}

function stoneFrameSource(source: AssetFrameSource): AssetFrameSource {
  return { image: stoneFrame(source), x: 0, y: 0, width: source.width, height: source.height };
}

export function drawAnchored(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  flipX = false,
  dimmed = false,
  palette: AvatarPalette = "normal",
  maximumSourceRows?: number,
): void {
  const selected = frame(asset, animation, frameIndex);
  if (selected === null) return;
  const original = worldAssetFrameSource(context, asset, selected, palette === 'stone' ? stoneFrameSource : undefined);
  if (original === null) return;
  const source = groundSpriteSource(context, original, worldX - asset.anchor[0], worldY - asset.anchor[1]);
  const sourceHeight = Math.max(0, Math.min(source.height, maximumSourceRows ?? source.height));
  if (sourceHeight === 0) return;
  const sourceImage = source.image;
  const sourceX = source.x;
  const sourceY = source.y;
  const anchorX = flipX ? source.width - 1 - asset.anchor[0] : asset.anchor[0];
  // Quantize world and camera separately. Besides sharing the ground's pixel
  // phase, this keeps half-pixel ties stable when cameraX/Y is a rounded pixel
  // divided by a non-power-of-two world-pass scale (for example 3 or 6).
  const x = Math.round((worldX - anchorX) * zoom) - Math.round(cameraX * zoom);
  const y = Math.round((worldY - asset.anchor[1]) * zoom) - Math.round(cameraY * zoom);
  const previousAlpha = dimmed ? context.globalAlpha : 1;
  const previousFilter = dimmed ? context.filter : '';
  const savedTransform = saveSpriteTransform(context, flipX);
  if (dimmed) {
    context.filter = "brightness(42%) saturate(55%)";
    context.globalAlpha *= 0.88;
  }
  if (flipX) {
    context.translate(x + source.width * zoom, 0);
    context.scale(-1, 1);
    context.drawImage(
      sourceImage,
      sourceX,
      sourceY,
      source.width,
      sourceHeight,
      0,
      y,
      source.width * zoom,
      sourceHeight * zoom,
    );
  } else {
    context.drawImage(
      sourceImage,
      sourceX,
      sourceY,
      source.width,
      sourceHeight,
      x,
      y,
      source.width * zoom,
      sourceHeight * zoom,
    );
  }
  if (dimmed) { context.globalAlpha = previousAlpha; context.filter = previousFilter; }
  restoreSpriteTransform(context, savedTransform);
}

export const POND_SHIMMER_FRAME_COUNT = 8;
const POND_SHIMMER_TICKS_PER_FRAME = 8;
const pondShimmerFrameCache = new WeakMap<LoadedAsset, readonly HTMLCanvasElement[]>();

/** The authored pond is opaque grass plus two blue water colours. This colour
 * test prevents a reflection overlay from brightening the surrounding grass,
 * bank, rocks, or transparent atlas padding. */
export function isPondWaterPixel(red: number, green: number, blue: number, alpha = 255): boolean {
  return alpha >= 128 && blue >= 120 && green >= 70 && blue - green >= 35 && green - red >= 45;
}

export function pondShimmerFrameAtTick(renderTick: number): number {
  const frame = Math.floor(Math.max(0, renderTick) / POND_SHIMMER_TICKS_PER_FRAME);
  return frame % POND_SHIMMER_FRAME_COUNT;
}

function pondShimmerFrames(asset: LoadedAsset): readonly HTMLCanvasElement[] {
  const cached = pondShimmerFrameCache.get(asset);
  if (cached !== undefined) return cached;
  const source = frame(asset, "base", 0);
  if (source === null) {
    pondShimmerFrameCache.set(asset, []);
    return [];
  }
  try {
    const sourceCanvas = document.createElement("canvas");
    sourceCanvas.width = source.width;
    sourceCanvas.height = source.height;
    const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
    if (sourceContext === null) return [];
    sourceContext.drawImage(
      asset.image,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      source.width,
      source.height,
    );
    const sourcePixels = sourceContext.getImageData(0, 0, source.width, source.height).data;
    const shimmerFrames: HTMLCanvasElement[] = [];
    for (let phase = 0; phase < POND_SHIMMER_FRAME_COUNT; phase += 1) {
      const shimmerCanvas = document.createElement("canvas");
      shimmerCanvas.width = source.width;
      shimmerCanvas.height = source.height;
      const shimmerContext = shimmerCanvas.getContext("2d");
      if (shimmerContext === null) continue;
      const shimmer = shimmerContext.createImageData(source.width, source.height);
      for (let y = 0; y < source.height; y += 1) {
        for (let x = 0; x < source.width; x += 1) {
          const pixel = (y * source.width + x) * 4;
          if (!isPondWaterPixel(
            sourcePixels[pixel] ?? 0,
            sourcePixels[pixel + 1] ?? 0,
            sourcePixels[pixel + 2] ?? 0,
            sourcePixels[pixel + 3] ?? 0,
          )) continue;
          // Short horizontal dashes drift slowly across alternating rows. The
          // source-over alpha is intentionally restrained; the shared lightmap
          // multiplies this overlay later, so it cannot glow in unlit water.
          const rippleRow = (y + phase) % POND_SHIMMER_FRAME_COUNT;
          const rippleSegment = (x + Math.floor(y / 2) * 3 + phase * 2) % 13;
          if (rippleRow !== 0 || rippleSegment >= 5) continue;
          shimmer.data[pixel] = 174;
          shimmer.data[pixel + 1] = 229;
          shimmer.data[pixel + 2] = 255;
          shimmer.data[pixel + 3] = rippleSegment === 2 ? 76 : 52;
        }
      }
      shimmerContext.putImageData(shimmer, 0, 0);
      markCanvasRevision(shimmerCanvas); shimmerFrames.push(shimmerCanvas);
    }
    pondShimmerFrameCache.set(asset, shimmerFrames);
    return shimmerFrames;
  } catch {
    // Generated atlases are same-origin. If a host protects canvas reads,
    // retain the normal pond rather than falling back to an unmasked glow.
    pondShimmerFrameCache.set(asset, []);
    return [];
  }
}

function drawAnchoredPondShimmer(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  shimmerFrame: number,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  const frames = pondShimmerFrames(asset);
  const shimmer = frames[shimmerFrame % Math.max(1, frames.length)];
  if (shimmer === undefined) return;
  const x = Math.round((worldX - cameraX - asset.anchor[0]) * zoom);
  const y = Math.round((worldY - cameraY - asset.anchor[1]) * zoom);
  const source = groundSpriteSource(context, { image: shimmer, x: 0, y: 0, width: shimmer.width, height: shimmer.height },
    worldX - asset.anchor[0], worldY - asset.anchor[1]);
  context.drawImage(source.image, source.x, source.y, source.width, source.height, x, y, source.width * zoom, source.height * zoom);
}

function drawAnchoredBand(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  startRow: number,
  endRow: number,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  flipX = false,
  palette: AvatarPalette = "normal",
): void {
  const selected = frame(asset, animation, frameIndex);
  if (selected === null) return;
  const source = worldAssetFrameSource(context, asset, selected, palette === 'stone' ? stoneFrameSource : undefined);
  if (source === null) return;
  const sourceImage = source.image;
  const sourceX = source.x;
  const sourceY = source.y;
  const start = Math.max(0, Math.min(source.height, Math.floor(startRow)));
  const end = Math.max(start, Math.min(source.height, Math.floor(endRow)));
  if (start === end) return;
  const anchorX = flipX ? source.width - 1 - asset.anchor[0] : asset.anchor[0];
  const x = Math.round((worldX - anchorX) * zoom) - Math.round(cameraX * zoom);
  const y = Math.round((worldY - asset.anchor[1] + start) * zoom) - Math.round(cameraY * zoom);
  const height = end - start;
  const savedTransform = saveSpriteTransform(context, flipX);
  if (flipX) {
    context.translate(x + source.width * zoom, 0);
    context.scale(-1, 1);
    context.drawImage(
      sourceImage,
      sourceX,
      sourceY + start,
      source.width,
      height,
      0,
      y,
      source.width * zoom,
      height * zoom,
    );
  } else {
    context.drawImage(
      sourceImage,
      sourceX,
      sourceY + start,
      source.width,
      height,
      x,
      y,
      source.width * zoom,
      height * zoom,
    );
  }
  restoreSpriteTransform(context, savedTransform);
}

function drawAnchoredTreeSway(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  swayX: number,
  swayY: number,
  /** The shape that grows on this tile (`treeVariantFrame`). */
  shape = "base",
): void {
  const selected = frame(asset, shape, 0) ?? frame(asset, "base", 0);
  if (selected === null) return;
  const source = worldAssetFrameSource(context, asset, selected);
  if (source === null) return;
  if (swayX === 0 && swayY === 0) {
    drawAnchored(
      context,
      asset,
      shape,
      0,
      worldX,
      worldY,
      cameraX,
      cameraY,
      zoom,
    );
    return;
  }
  const destinationX = Math.round((worldX - cameraX - asset.anchor[0]) * zoom);
  const destinationY = Math.round((worldY - cameraY - asset.anchor[1]) * zoom);
  const pivotX = Math.round((worldX - cameraX) * zoom);
  const pivotY = Math.round((worldY - cameraY) * zoom);
  const horizontalShear = -swayX / Math.max(1, asset.anchor[1]);
  const verticalScale = 1 - swayY / Math.max(1, asset.anchor[1]);
  const savedTransform = saveSpriteTransform(context, true);
  context.translate(pivotX, pivotY);
  // One foot-anchored draw bends the crown while keeping every translucent pixel
  // single-composited. This avoids the dark seams produced by overlapping bands.
  context.transform(1, 0, horizontalShear, verticalScale, 0, 0);
  context.translate(-pivotX, -pivotY);
  context.drawImage(
    source.image,
    source.x,
    source.y,
    source.width,
    source.height,
    destinationX,
    destinationY,
    source.width * zoom,
    source.height * zoom,
  );
  restoreSpriteTransform(context, savedTransform);
}

function drawAnchoredScaled(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  assetScale: number,
): void {
  const selected = frame(asset, "base", 0);
  if (selected === null) return;
  const source = worldAssetFrameSource(context, asset, selected);
  if (source === null) return;
  const destinationWidth = source.width * zoom * assetScale;
  const destinationHeight = source.height * zoom * assetScale;
  const destinationX = Math.round(
    (worldX - cameraX) * zoom - asset.anchor[0] * zoom * assetScale,
  );
  const destinationY = Math.round(
    (worldY - cameraY) * zoom - asset.anchor[1] * zoom * assetScale,
  );
  context.drawImage(
    source.image,
    source.x,
    source.y,
    source.width,
    source.height,
    destinationX,
    destinationY,
    destinationWidth,
    destinationHeight,
  );
}

export function drawUiAsset(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  x: number,
  y: number,
  scale = 1,
): void {
  const source = frame(asset);
  if (source === null) return;
  context.drawImage(
    asset.image,
    source.x,
    source.y,
    source.width,
    source.height,
    Math.round(x),
    Math.round(y),
    source.width * scale,
    source.height * scale,
  );
}

export function drawUiAssetFrame(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  frameIndex: number,
  x: number,
  y: number,
  scale = 1,
): void {
  const source = frame(asset, 'base', frameIndex);
  if (source === null) return;
  context.drawImage(
    asset.image,
    source.x,
    source.y,
    source.width,
    source.height,
    Math.round(x),
    Math.round(y),
    source.width * scale,
    source.height * scale,
  );
}

export function drawOverworldCrop(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  cropKind: string,
  stage: number,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  const asset = art.crops[cropKind] ?? art.missingItem;
  drawAnchored(
    context,
    asset,
    cropShape(asset, x, y),
    Math.max(0, Math.min(3, Math.floor(stage))),
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
}

export { sortWorldDepthItems as sortWorldDrawItems } from "./renderer.js";

export type AuthoredResourceVisualState =
  | 'mature' | 'fruitless' | 'small' | 'medium' | 'depleted' | 'depleted_small' | 'depleted_medium';

export interface AuthoredResourceVisual {
  readonly asset: LoadedAsset;
  readonly scale: number;
}

function authoredResourceAsset(art: OverworldArt, asset: string): LoadedAsset {
  // Nature decoration families are variant lists. An authored resource such as
  // the fishing pool names the family, not a single atlas entry, so its first
  // variant is the canonical sprite; without this the pool drew the "?" tile.
  const dynamic = hearthResourceVisualAsset(art, asset) ?? art.trees?.[asset]
    ?? art.fruitTrees[asset] ?? art.poiDecorations[asset] ?? art.natureDecorations[asset]?.[0];
  if (dynamic !== undefined) return dynamic;
  switch (asset) {
    case 'loose_stone': return art.rockStone;
    case 'cactus': return art.cactus;
    case 'tree_oak': return art.treeOak;
    case 'tree_birch': return art.treeBirch;
    case 'tree_spruce': return art.treeSpruce;
    case 'tree_acacia': return art.treeAcacia;
    case 'tree_palm': return art.treePalm;
    case 'tree_cf_fruit_mature': return art.treeMature;
    case 'tree_sapling': return art.treeSapling;
    case 'tree_young': return art.treeYoung;
    case 'tree_oak_sapling': return art.treeOakSapling;
    case 'tree_oak_young': return art.treeOakYoung;
    case 'tree_birch_sapling': return art.treeBirchSapling;
    case 'tree_birch_young': return art.treeBirchYoung;
    case 'tree_spruce_sapling': return art.treeSpruceSapling;
    case 'tree_spruce_young': return art.treeSpruceYoung;
    case 'tree_stump_small': return art.treeStumpSmall;
    case 'tree_stump_medium': return art.treeStumpMedium;
    case 'tree_stump': return art.treeStump;
    case 'tree_birch_stump_small': return art.treeBirchStumpSmall;
    case 'tree_birch_stump_medium': return art.treeBirchStumpMedium;
    case 'tree_birch_stump': return art.treeBirchStump;
    case 'tree_spruce_stump_small': return art.treeSpruceStumpSmall;
    case 'tree_spruce_stump_medium': return art.treeSpruceStumpMedium;
    case 'tree_spruce_stump': return art.treeSpruceStump;
    case 'tree_fruit_stump_small': return art.treeFruitStumpSmall;
    case 'tree_fruit_stump_medium': return art.treeFruitStumpMedium;
    case 'tree_fruit_stump': return art.treeFruitStump;
    case 'tree_acacia_stump': return art.treeAcaciaStump;
    case 'tree_palm_stump': return art.treePalmStump;
    default: return art.missingItem;
  }
}

/** Resolves authored asset/state metadata without consulting the durable
 * runtime kind. Ore-atlas variant selection remains an intrinsic algorithm. */
export function authoredResourceVisual(
  art: OverworldArt,
  visual: ResourceContentDefinition['visual'],
  state: AuthoredResourceVisualState = 'mature',
  nodeClass: MiningNodeClass = 'mixed',
  richness = 1,
): AuthoredResourceVisual | null {
  let selected: readonly [string, number] | undefined;
  if (state === 'mature' || state === 'fruitless') {
    // A picked fruit tree is the same tree without its fruit.
    if (state === 'fruitless' && visual.kind === 'tree'
      && ['tree_apple', 'tree_pear', 'tree_peach', 'tree_cherry'].includes(visual.asset)) {
      return { asset: art.trees?.[treeArtName(visual.asset, 'big')] ?? art.treeMature, scale: 1 };
    }
    const variant = visual.kind === 'ore' && visual.variant !== 'fixed'
      ? miningNodeArtVariant(nodeClass, richness) : null;
    return {
      asset: variant === null ? authoredResourceAsset(art, visual.asset)
        : art.oreNodes[`${visual.asset}:${variant}`]
          ?? art.oreNodes[`${visual.asset}:mixed`] ?? art.missingItem,
      scale: 1,
    };
  }
  else if (state === 'small') selected = visual.states?.small;
  else if (state === 'medium') selected = visual.states?.medium;
  else if (state === 'depleted_small') selected = visual.states?.depletedSmall ?? visual.states?.depleted;
  else if (state === 'depleted_medium') selected = visual.states?.depletedMedium ?? visual.states?.depleted;
  else selected = visual.states?.depleted;
  if (selected === undefined) return null;
  return { asset: authoredResourceAsset(art, selected[0]), scale: selected[1] / 1_000 };
}

export function drawAuthoredResourceVisual(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  visual: ResourceContentDefinition['visual'],
  state: AuthoredResourceVisualState,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  nodeClass: MiningNodeClass = 'mixed',
  richness = 1,
  animationFrame = 0,
  swayX = 0,
  swayY = 0,
  treeShape?: string,
): void {
  const resolved = authoredResourceVisual(art, visual, state, nodeClass, richness);
  if (resolved === null) return;
  if (visual.kind === 'tree' && resolved.scale === 1) {
    drawAnchoredTreeSway(context, resolved.asset, x, y, cameraX, cameraY, zoom, swayX, swayY, treeShape);
    return;
  }
  if (resolved.scale === 1) {
    // Fish use the animated nature sheet, which has no static base frame.
    const animation = visual.kind === 'fish' && frame(resolved.asset, 'sway') !== null ? 'sway' : 'base';
    drawAnchored(context, resolved.asset, animation, animationFrame, x, y, cameraX, cameraY, zoom);
    return;
  }
  drawAnchoredScaled(context, resolved.asset, x, y, cameraX, cameraY, zoom, resolved.scale);
}

export function drawOverworldTree(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  fruiting: boolean,
  cameraX: number,
  cameraY: number,
  zoom: number,
  kind = "tree",
  swayX = 0,
  swayY = 0,
): void {
  if (kind === 'tree_ashwood') {
    const asset = hearthResourceVisualAsset(art, kind);
    if (asset) drawAnchoredTreeSway(context, asset, x, y, cameraX, cameraY, zoom, swayX, swayY);
    return;
  }
  if (kind === "cactus") {
    drawAnchored(
      context,
      art.cactus,
      "base",
      0,
      x,
      y + 4,
      cameraX,
      cameraY,
      zoom,
    );
    return;
  }
  const tree =
    art.fruitTrees[kind] ??
    (fruiting
      ? art.treeFruiting
      : kind === "tree_oak"
        ? art.treeOak
        : kind === "tree_birch"
          ? art.treeBirch
          : kind === "tree_spruce"
            ? art.treeSpruce
            : kind === "tree_acacia"
              ? art.treeAcacia
              : kind === "tree_palm"
                ? art.treePalm
                : art.treeMature);
  drawAnchoredTreeSway(
    context,
    tree,
    x,
    y + 4,
    cameraX,
    cameraY,
    zoom,
    swayX,
    swayY,
  );
}

/** Shared artwork selection for drawing and optical geometry. */
export function stumpVisual(art: OverworldArt, kind: string, stage: TreeGrowthStage): { asset: LoadedAsset; scale: number } {
  return { asset: art.trees?.[treeArtName(kind, stage, true)] ?? art.missingItem, scale: 1 };
}

export function drawOverworldStump(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  kind = "tree",
  stage: TreeGrowthStage = "big",
): void {
  const visual = stumpVisual(art, kind, stage);
  drawAnchoredScaled(context, visual.asset, x, y, cameraX, cameraY, zoom, visual.scale);
}

export function treeRegrowthVisual(art: OverworldArt, kind: string, stage: Exclude<TreeGrowthStage, 'big'>): { asset: LoadedAsset; scale: number } {
  return { asset: art.trees?.[treeArtName(kind, stage)] ?? art.missingItem, scale: 1 };
}

export function drawOverworldTreeRegrowth(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  kind: string,
  stage: Exclude<TreeGrowthStage, "big">,
): void {
  const visual = treeRegrowthVisual(art, kind, stage);
  drawAnchoredScaled(context, visual.asset, x, y, cameraX, cameraY, zoom, visual.scale);
}

export function drawOverworldOreNode(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  kind: string,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  nodeClass: MiningNodeClass = "mixed",
  richness = 1,
): void {
  if (kind === 'rock_basalt' || kind === 'ore_cinder' || kind === 'ore_emberglass') {
    const asset = hearthResourceVisualAsset(art, kind);
    if (asset) drawAnchored(context, asset, 'base', 0, x, y, cameraX, cameraY, zoom);
    return;
  }
  const variant = miningNodeArtVariant(nodeClass, richness);
  drawAnchored(
    context,
    art.oreNodes[`${kind}:${variant}`] ?? art.oreNodes[`${kind}:mixed`] ?? art.missingItem,
    "base",
    0,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
}

export function drawOverworldRock(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  drawAnchored(context, art.rockStone, "base", 0, x, y, cameraX, cameraY, zoom);
}

/** Vegetation holds its authored rest frame in calm weather. Fish keep
 * swimming and water around rocks keeps flowing independently of the wind. */
export function natureDecorationFrame(
  kind: string,
  renderTick: number,
  animationOffset: number,
  windStrength: number,
): number {
  const animatedFrame = Math.floor((renderTick + animationOffset) / 5);
  if (kind === "camp_campfire") return animatedFrame;
  if (kind === "nature_fish_shadow" || kind === "nature_water_rock")
    return animatedFrame;
  return kind.startsWith("nature_") && windStrength < 0.3 ? 0 : animatedFrame;
}

/** Returns the painter-sort line for a POI sprite's authored ground anchor.
 * A tent becomes foreground at the top of its walkable entrance row rather
 * than at the sprite's bottom edge, matching its authoritative collision. */
export function overworldPoiDecorationDepthY(
  kind: string,
  anchorY: number,
): number {
  if (
    kind === "camp_tent" ||
    kind === "homestead_tent_marker" ||
    kind === "homestead_tent_large"
  ) {
    return anchorY - 16;
  }
  if (kind === "camp_pond") return anchorY - 48;
  // The dock is a ground plane beneath actors walking along its upper row.
  if (kind === 'fisher_dock') return anchorY - 16;
  return anchorY;
}

/** The tip of the shoreline rod, mirrored, from its ground anchor: where its line begins. */
export const FIXED_LINE_TIP = [7, -24] as const;

export function drawOverworldPoiDecoration(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  kind: string,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  variant = 0,
  frameIndex = 0,
  lit = true,
  waterShimmerFrame: number | null = null,
  /** The hour of the clock: a house with an `on` drawing shows its lit windows in the evening. */
  hour = 12,
): void {
  if (kind === 'farm_fence' || kind === 'farm_gate') {
    drawOverworldPlaceable(
      context,
      art,
      kind === 'farm_gate' ? 'fence_gate' : 'fence',
      kind === 'farm_gate',
      variant,
      frameIndex,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      lit,
    );
    return;
  }
  if (kind.startsWith('farm_crop_')) {
    drawOverworldCrop(context, art, kind.slice('farm_crop_'.length), 3, x, y, cameraX, cameraY, zoom);
    return;
  }
  if (kind === 'farm_tree_oak') {
    drawOverworldTree(context, art, x, y, false, cameraX, cameraY, zoom, 'tree_oak');
    return;
  }
  if (kind === 'farm_cow') {
    drawOverworldWildlife(
      context,
      art,
      'cow',
      variant,
      Math.floor(frameIndex / 40) % 2 === 0 ? 'graze' : 'rest',
      x,
      y,
      variant % 2 === 0 ? 'left' : 'right',
      false,
      frameIndex,
      cameraX,
      cameraY,
      zoom,
    );
    return;
  }
  if (kind === 'farm_flowers') {
    const variants = art.natureDecorations.nature_flower;
    if (variants !== undefined && variants.length > 0) {
      const asset = variants[variant % variants.length]!;
      drawAnchored(context, asset, 'sway', frameIndex, x, y, cameraX, cameraY, zoom);
      return;
    }
  }
  if (kind === 'farm_potted_flowers') {
    const asset = art.poiDecorations[kind];
    if (asset !== undefined) {
      drawAnchored(context, asset, 'sway', frameIndex, x, y, cameraX, cameraY, zoom);
      return;
    }
  }
  if (kind === 'fisher_fixed_line') {
    const asset = art.poiDecorations[kind] ?? art.missingItem;
    const screenX = (x - cameraX) * zoom;
    const screenY = (y - cameraY) * zoom;
    const previousStroke = context.strokeStyle, previousWidth = context.lineWidth, previousFill = context.fillStyle;
    const savedTransform = saveSpriteTransform(context, false);
    context.strokeStyle = '#d9e7df';
    context.lineWidth = Math.max(1, zoom / 2);
    context.beginPath();
    context.moveTo(Math.round(screenX + FIXED_LINE_TIP[0] * zoom), Math.round(screenY + FIXED_LINE_TIP[1] * zoom));
    context.quadraticCurveTo(screenX + 18 * zoom, screenY - 6 * zoom, Math.round(screenX + 40 * zoom), Math.round(screenY - 4 * zoom));
    context.stroke();
    context.fillStyle = '#ea323c';
    context.fillRect(
      Math.round(screenX + 39 * zoom),
      Math.round(screenY - 5 * zoom),
      Math.max(1, Math.round(2 * zoom)),
      Math.max(1, Math.round(2 * zoom)),
    );
    context.strokeStyle = previousStroke; context.lineWidth = previousWidth; context.fillStyle = previousFill;
    restoreSpriteTransform(context, savedTransform);
    // The camp prop is authored with its tip on the upper-left. Shoreline
    // lines cast east into this lake, so mirror the support around its ground
    // anchor and join the generated line to the now upper-right rod tip. In
    // `cast` nothing hangs from the tip, because the line goes out from it.
    drawAnchored(context, asset, 'cast', 0, x, y, cameraX, cameraY, zoom, true);
    return;
  }
  const nature = art.natureDecorations[kind];
  if (nature !== undefined && nature.length > 0) {
    const asset = nature[variant % nature.length]!;
    const animation = frame(asset, "sway") === null ? "base" : "sway";
    drawAnchored(
      context,
      asset,
      animation,
      animation === "sway" ? frameIndex : 0,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
    );
    return;
  }
  const asset = art.poiDecorations[kind] ?? art.missingItem;
  drawAnchored(
    context,
    asset,
    kind === "camp_campfire" ? (lit ? "burn" : "off") : litHousePicture(asset.name, hour) ?? "base",
    kind === "camp_campfire" && lit ? frameIndex : 0,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
  if (kind === "camp_pond" && waterShimmerFrame !== null) {
    drawAnchoredPondShimmer(
      context,
      asset,
      waterShimmerFrame,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
    );
  }
}

export function drawOverworldItem(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  itemKind: string,
  x: number,
  y: number,
  arcHeight: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  lit = true,
): void {
  drawAnchored(
    context,
    art.oreItems[itemKind] ??
      art.groundItems[itemKind] ??
      art.itemIcons[itemKind] ??
      art.missingItem,
    "base",
    0,
    x,
    y - arcHeight,
    cameraX,
    cameraY,
    zoom,
    false,
    !lit,
  );
}

/** How large the picture of an item hangs in a tree that has no picture of a hanging fruit yet. */
const HANGING_ITEM_SCALE = 0.45;
/** One fruit on a tree; x and y are where its stalk is fixed. */
export function drawHangingFruit(
  context: CanvasRenderingContext2D, art: OverworldArt, itemKind: string, x: number, y: number,
  cameraX: number, cameraY: number, zoom: number,
): void {
  const fruit = art.fruits[itemKind];
  if (fruit !== undefined) { drawAnchored(context, fruit, 'ripe', 0, x, y, cameraX, cameraY, zoom); return; }
  const asset = art.groundItems[itemKind] ?? art.itemIcons[itemKind] ?? art.missingItem;
  drawAnchoredScaled(context, asset, x, y + asset.anchor[1] * HANGING_ITEM_SCALE, cameraX, cameraY, zoom, HANGING_ITEM_SCALE);
}

export function drawOverworldPlaceable(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  kind: string,
  open: boolean,
  fenceMask: number,
  frameIndex: number,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  lit = true,
  contentsOverlay?: string,
): void {
  if(kind==='fence'){
    drawAnchored(context,art.itemIcons.fence_connected??art.missingItem,'base',fenceMask&15,x,y,cameraX,cameraY,zoom);
    return;
  }
  const asset=art.itemIcons[kind];
  const animation =
    kind === "campfire" || kind === "cooking_fire" || kind === "camp_cooking_fire"
      ? lit
        ? "burn"
        : "off"
      : kind === "fence_gate"
        ? open
          ? "open"
          : "closed"
        : kind === "barrel"
          ? open
            ? "open"
            : "closed"
        : kind === "furnace"
          ? lit
            ? "burn"
            : "off"
        : (itemDefinition(kind)?.iconAnimation ?? "base");
  const resolvedAsset = asset ?? art.missingItem;
  const visualScale = overworldPlaceableVisualScale(kind);
  if (visualScale === 1) {
    drawAnchored(
      context,
      resolvedAsset,
      animation,
      lit ? frameIndex : 0,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
    );
  } else {
    drawAnchoredScaled(
      context,
      resolvedAsset,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      visualScale,
    );
  }
  if (contentsOverlay !== undefined && resolvedAsset.name === 'prop_basket_press') {
    drawAnchored(context, resolvedAsset, contentsOverlay, 0, x, y, cameraX, cameraY, zoom);
  }
}

/** Draw a verified, content-authored object sprite with the same world anchor
 * convention as legacy placeables. Returning false lets the caller preserve
 * the compiled visual when an authored animation is unavailable. */
export function drawAuthoredOverworldObject(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  assetScale = 1,
  contentsOverlay?: string,
  receivesGlobal = true,
): boolean {
  const selected = frame(asset, animation, frameIndex);
  if (selected === null) return false;
  const source = worldAssetFrameSource(context, asset, selected, undefined, receivesGlobal);
  if (source === null) return false;
  const destinationWidth = source.width * zoom * assetScale;
  const destinationHeight = source.height * zoom * assetScale;
  const destinationX = Math.round(
    (x - cameraX) * zoom - asset.anchor[0] * zoom * assetScale,
  );
  const destinationY = Math.round(
    (y - cameraY) * zoom - asset.anchor[1] * zoom * assetScale,
  );
  context.drawImage(
    source.image,
    source.x,
    source.y,
    source.width,
    source.height,
    destinationX,
    destinationY,
    destinationWidth,
    destinationHeight,
  );
  wetSkinsOf(context)?.draw(context, asset, selected, destinationX, destinationY, zoom * assetScale, Math.floor(x) * 911 + Math.floor(y) * 13);
  const selectedOverlay = contentsOverlay === undefined || asset.name !== 'prop_basket_press'
    ? null : frame(asset, contentsOverlay, 0);
  const overlay = selectedOverlay === null ? null : worldAssetFrameSource(context, asset, selectedOverlay);
  if (overlay !== null) {
    context.drawImage(
      overlay.image, overlay.x, overlay.y, overlay.width, overlay.height,
      destinationX, destinationY,
      overlay.width * zoom * assetScale, overlay.height * zoom * assetScale,
    );
  }
  return true;
}

/** Placeable source sprites use their native world-pixel footprint. The
 * dedicated workbench is 32px wide, matching its two-tile collision. */
export function overworldPlaceableVisualScale(kind: string): number {
  void kind; // Preserve the public kind-based API; all current sprites are native scale.
  return 1;
}

/** Multiply a literal hex fill by the active dynamic receiver light so
 * procedural strips match lit sprites in both Canvas 2D and WebGL. */
export function litHexColor(hex: string, light: RgbColor | undefined): string {
  if (light === undefined || (light.r === 255 && light.g === 255 && light.b === 255)) return hex;
  const value = parseInt(hex.slice(1), 16);
  const r = Math.round(((value >> 16) & 255) * light.r / 255);
  const g = Math.round(((value >> 8) & 255) * light.g / 255);
  const b = Math.round((value & 255) * light.b / 255);
  return `rgb(${r},${g},${b})`;
}

/** A tiny palette-matched arrow is rotated around its shaft so aiming is not
 * artificially limited to the character sheet's eight directional poses. */
/** The stone of a sling: round, so it has no direction. */
export function drawOverworldStone(
  context: CanvasRenderingContext2D, x: number, y: number, cameraX: number, cameraY: number, zoom: number,
): void {
  const light = receiverColor(context);
  const previousFillStyle = context.fillStyle, left = Math.round((x - cameraX) * zoom), top = Math.round((y - cameraY) * zoom);
  const block = (color: string, dx: number, dy: number, width: number, height: number): void => {
    context.fillStyle = litHexColor(color, light); context.fillRect(left + dx * zoom, top + dy * zoom, width * zoom, height * zoom);
  };
  block('#2c1b26', -1, -2, 3, 5); block('#2c1b26', -2, -1, 5, 3);
  block('#8b9bb4', -1, -1, 3, 3); block('#c0cbdc', -1, -1, 2, 1); block('#5a6988', 0, 1, 2, 1);
  context.fillStyle = previousFillStyle;
}

export function drawOverworldArrow(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  velocityX: number,
  velocityY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  hit: boolean,
  emissive = false,
): void {
  const light = emissive ? undefined : receiverColor(context);
  const screenX = Math.round((x - cameraX) * zoom);
  const screenY = Math.round((y - cameraY) * zoom);
  const previousFillStyle = context.fillStyle;
  const savedTransform = saveSpriteTransform(context, true);
  context.translate(screenX, screenY);
  context.scale(zoom, zoom);
  context.rotate(Math.atan2(velocityY, velocityX));
  // Keep the shaft visible on black basalt and bright lava, including the
  // first shot while the lazy arrow atlas is still loading.
  context.fillStyle = litHexColor("#2c1b26", light);
  context.fillRect(-8, -1, 15, 3);
  const selected = frame(art.itemArrow);
  const source = selected === null ? null : worldAssetFrameSource(context, art.itemArrow, selected, undefined, !emissive);
  if (source !== null)
    context.drawImage(
      source.image,
      source.x,
      source.y,
      source.width,
      source.height,
      -art.itemArrow.anchor[0],
      -art.itemArrow.anchor[1],
      source.width,
      source.height,
    );
  context.fillStyle = litHexColor("#fff0b2", light);
  context.fillRect(-7, 0, 10, 1);
  context.fillRect(-8, -2, 2, 1);
  context.fillRect(-8, 2, 2, 1);
  context.fillStyle = litHexColor("#f78c48", light);
  context.fillRect(-7, -1, 3, 1);
  context.fillRect(-7, 1, 3, 1);
  context.fillStyle = litHexColor("#fff9df", light);
  context.fillRect(3, -1, 2, 3);
  context.fillRect(5, 0, 2, 1);
  if (hit) {
    context.fillStyle = litHexColor("#f4dfb5", light);
    context.fillRect(7, -2, 1, 1);
    context.fillRect(8, 0, 1, 1);
    context.fillRect(7, 2, 1, 1);
  }
  context.fillStyle = previousFillStyle;
  restoreSpriteTransform(context, savedTransform);
}

export function drawOverworldChest(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  frameIndex = 0,
): void {
  drawAnchored(
    context,
    art.chest,
    "chest",
    frameIndex,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
}

export function drawOverworldArcheryTarget(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  drawAnchored(
    context,
    art.archeryTarget,
    "base",
    0,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
}

/** Item UI and ground-drop art share the canonical item registry key. */
export function overworldItemIconKey(itemKind: string): string {
  return itemDefinition(itemKind)?.iconKey ?? "system_missing_asset";
}

/** How a person carries themselves and the thing they have selected; nothing said = upright, with the thing at rest. */
export interface ActorHolding { readonly sleeping?: boolean; readonly hold?: HoldState; /** The bow is still being drawn. */ readonly drawing?: boolean; /** Both hands on a wall or a rope. */ readonly climbing?: boolean; /** The low walk. */ readonly low?: boolean; /** The blow they are in. */ readonly blow?: { readonly kind: string; readonly frame: number } }
function figureAction(visual: ActionVisual, frame: number, holding: ActorHolding): NonNullable<ActorMotion["action"]> {
  return { kind: visual.animation.slice(0, visual.animation.lastIndexOf("_")), frame, ...(holding.drawing ? { drawing: true } : {}) };
}
/** A standing, walking or working player. With the wardrobe's sheets here it draws those and says where the hand is;
 * until then it draws the clothes of the atlas. */
export function drawOverworldAvatar(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  locomotionFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  actionFrame: number | null,
  actionVisual: ActionVisual | null = null,
  appearance: PlayerAppearanceVisual = DEFAULT_PLAYER_APPEARANCE,
  heldItemKind = "empty",
  heldLightAnimationFrame = 0,
  heldLightLit = true,
  palette: AvatarPalette = "normal",
  /** They cast a spell, and no other work is in hand. */
  cast: ActorMotion["cast"] = null,
  holding: ActorHolding = {},
): DrawnFigure | undefined {

  const place = { x, y, cameraX, cameraY, zoom }, stone = palette === "stone";
  const flipped = actionToolFlipsForDirection(facing), acting = actionFrame !== null && actionVisual !== null;
  // Whoever works at a bench has put down what they carried.
  const { held, ...bare } = appearanceLook(appearance, heldItemKind, heldLightLit), atBench = acting && BENCH_POSES[figureAction(actionVisual, 0, holding).kind] !== undefined;
  const look = holding.sleeping || atBench || held === undefined ? bare : { ...bare, held };
  const pose = actorPose(look, { facing, moving, ...(holding.sleeping && { task: "lie" as const }), frame: moving || acting || holding.blow !== undefined ? locomotionFrame : heldLightAnimationFrame, flame: heldLightAnimationFrame, cast,
    hold: holding.hold ?? "rest", climbing: holding.climbing ?? false, low: holding.low ?? false, action: holding.blow ?? (acting ? figureAction(actionVisual, actionFrame, holding) : null) }, wardrobeArt.wardrobe);
  const figure = drawPlayerFigure(context, look, pose, flipped, place, { stone, ...(acting && actionVisual.drawTool !== false ? { drawTool: () => drawAnchored(
    context, actionVisual.asset, actionVisual.toolAnimation, actionFrame, x, y, cameraX, cameraY, zoom, flipped, false, palette) } : {}) });
  if (figure !== undefined) return figure;
  const heldLight =
    heldItemKind === "torch" || heldItemKind === "lantern"
      ? art.heldLights[heldItemKind]
      : null;
  const animation =
    heldLight === null
      ? avatarAnimationForDirection(facing)
      : heldLightAnimationForDirection(facing, true);
  const frameIndex = moving ? locomotionFrame : 0;
  const flip =
    facing === "left" || facing === "upLeft" || facing === "downLeft";
  if (actionFrame === null || actionVisual === null) {
    const modularAnimation =
      heldLight === null
        ? moving
          ? animation
          : idleAvatarAnimationForDirection(facing)
        : heldLightAnimationForDirection(facing, moving);
    const lightAsset =
      heldLight === null ? null : moving ? heldLight.running : heldLight.idle;
    const lightHands =
      heldLight === null
        ? null
        : moving
          ? heldLight.runningHands
          : heldLight.idleHands;
    // Locomotion chooses the torch/lantern pose, but flame animation remains
    // on its continuous cosmetic clock. Coupling it to distance-stepped walk
    // frames makes the flame strobe whenever the player starts moving.
    const lightFrames = heldLightFrameIndices(
      moving,
      frameIndex,
      heldLightAnimationFrame,
    );
    const drawHeldLight = (): void => {
      if (lightAsset !== null)
        drawAnchored(
          context,
          lightAsset,
          modularAnimation,
          lightFrames.light,
          x,
          y,
          cameraX,
          cameraY,
          zoom,
          flip,
          !heldLightLit,
          palette,
        );
    };
    if (facing === "up") drawHeldLight();
    const layers = playerLayersForAppearance(
      art,
      appearance,
      false,
      heldLight !== null,
      lightHands,
    );
    for (const [index, layer] of layers.entries()) {
      // For forward/side poses the prop sits above the body but below its
      // dedicated gripping hands. Up-facing props remain behind the body.
      if (index === 4 && facing !== "up") drawHeldLight();
      drawAnchored(
        context,
        layer,
        modularAnimation,
        layer === lightHands ? lightFrames.hands : frameIndex,
        x,
        y,
        cameraX,
        cameraY,
        zoom,
        flip,
        false,
        palette,
      );
    }
    return undefined;
  }
  const walkingBow =
    moving && actionVisual.animation.startsWith("ranged_weapon_");
  const actionY = walkingBow ? y + bowLocomotionBobOffset(locomotionFrame) : y;
  const toolAnimation = actionVisual.toolAnimation;
  const drawTool = (): void => {
    if (actionVisual.drawTool === false) return;
    drawAnchored(
      context,
      actionVisual.asset,
      toolAnimation,
      actionFrame,
      x,
      actionY,
      cameraX,
      cameraY,
      zoom,
      actionToolFlipsForDirection(facing),
      false,
      palette,
    );
  };
  if (facing === "up") drawTool();
  if (walkingBow) {
    const locomotionLayers = playerLayersForAppearance(art, appearance, false);
    const actionLayers = playerLayersForAppearance(
      art,
      appearance,
      false,
      true,
    );
    drawAnchoredBand(
      context,
      locomotionLayers[0]!,
      animation,
      locomotionFrame,
      BOW_LOCOMOTION_SPLIT_ROW,
      40,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
      palette,
    );
    drawAnchoredBand(
      context,
      actionLayers[0]!,
      actionVisual.animation,
      actionFrame,
      0,
      BOW_LOCOMOTION_SPLIT_ROW,
      x,
      actionY,
      cameraX,
      cameraY,
      zoom,
      flip,
      palette,
    );
    drawAnchored(
      context,
      locomotionLayers[1]!,
      animation,
      locomotionFrame,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
      false,
      palette,
    );
    drawAnchored(
      context,
      actionLayers[2]!,
      actionVisual.animation,
      actionFrame,
      x,
      actionY,
      cameraX,
      cameraY,
      zoom,
      flip,
      false,
      palette,
    );
    drawAnchored(
      context,
      locomotionLayers[3]!,
      animation,
      locomotionFrame,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
      false,
      palette,
    );
    for (const layer of actionLayers.slice(4)) {
      drawAnchored(
        context,
        layer,
        actionVisual.animation,
        actionFrame,
        x,
        actionY,
        cameraX,
        cameraY,
        zoom,
        flip,
        false,
        palette,
      );
    }
  } else {
    for (const layer of playerLayersForAppearance(
      art,
      appearance,
      false,
      true,
    )) {
      drawAnchored(
        context,
        layer,
        actionVisual.animation,
        actionFrame,
        x,
        actionY,
        cameraX,
        cameraY,
        zoom,
        flip,
        false,
        palette,
      );
    }
  }
  if (facing !== "up") drawTool();
  return undefined;
}

/** The shared humanoid rig's neutral shoes end at row 31 (39-pixel anchor);
 * Fin uses the same eight-pixel offset in his larger fishing frame. Baked
 * shadow rows and transparent padding are not the ground contact. */
export function humanoidShadowContactY(worldAnchorY: number): number { return worldAnchorY - 8; }

/** The group and the picture of a person. Their work comes before anything else they could do at their place. */
function personVisual(
  asset: LoadedAsset, preferred: string, activity: string, moving: boolean, facing: 'up' | 'down' | 'right',
  animationFrame: number, fishingCycle: boolean,
): { readonly animation: string; readonly frameIndex: number } {
  const work = workAnimation(asset, activity, moving, facing);
  const animation = work ?? availableAnimation(asset, preferred);
  // A cast is counted from the tick it began, and its painter keeps the time.
  if (fishingCycle && activity.startsWith('fish')) {
    return { animation, frameIndex: activity === 'fish' || activity === 'fish_wait' ? 1 : animationFrame };
  }
  return { animation, frameIndex: groupFrame(asset, animation, animationFrame) };
}

export function drawOverworldMerchant(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  npcKind = 'merchant',
  activity = 'idle',
  fishingCycle = npcKind === 'fisherman_fin',
): void {
  const farmerWorkPhase = npcKind === 'farmer_bob' && !moving
    ? Math.floor(animationFrame / 48) % 5
    : -1;
  const vertical = facing === 'up' || facing === 'upLeft' || facing === 'upRight'
    ? 'up'
    : facing === 'down' || facing === 'downLeft' || facing === 'downRight'
      ? 'down'
      : 'right';
  const fishermanAnimation = fishingCycle && !moving
    ? activity === 'fish' || activity === 'fish_cast' || activity === 'fish_wait'
      ? `cast_${vertical}`
      : activity === 'fish_reel'
        ? `reel_${vertical}`
        : null
    : null;
  const animation = fishermanAnimation
    ?? (farmerWorkPhase === 2
    ? `chop_${vertical}`
    : farmerWorkPhase === 4
      ? `water_${vertical}`
      : moving
        ? avatarAnimationForDirection(facing)
        : idleAvatarAnimationForDirection(facing));
  const flip =
    facing === "left" || facing === "upLeft" || facing === "downLeft";
  const asset = authoredNpcArt(art, npcKind) ?? (npcKind === 'fisherman_fin' ? art.fishermanFinNpc
      : npcKind === 'farmer_bob' ? art.farmerBobNpc : npcKind === 'merchant' ? art.merchantNpc : art.missingItem);
  const shown = personVisual(asset, animation, activity, moving, vertical, animationFrame, fishingCycle);
  drawAnchored(
    context,
    asset,
    shown.animation,
    shown.frameIndex,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
    flip,
  );
}

/** Somebody in bed whose strip has a picture for it (`sleep_down`: the head only, down to the chin), drawn with the feet
 * of the figure at (x, y). False for a strip without one. Off their bed they keep standing: a head alone lies on no floor. */
export function drawOverworldSleeper(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  npcKind: string,
  x: number,
  y: number,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): boolean {
  const asset = authoredNpcArt(art, npcKind);
  if (asset?.metadata.animations.sleep_down === undefined) return false;
  drawAnchored(context, asset, 'sleep_down', groupFrame(asset, 'sleep_down', animationFrame), x, y, cameraX, cameraY, zoom);
  return true;
}

export function merchantWorldBounds(
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  npcKind = 'merchant',
  activity = 'idle',
  fishingCycle = npcKind === 'fisherman_fin',
): WorldVisualBounds | null {
  const vertical = facing === 'up' || facing === 'upLeft' || facing === 'upRight'
    ? 'up'
    : facing === 'down' || facing === 'downLeft' || facing === 'downRight'
      ? 'down'
      : 'right';
  const animation = fishingCycle && !moving
    ? activity === 'fish' || activity === 'fish_cast' || activity === 'fish_wait'
      ? `cast_${vertical}`
      : activity === 'fish_reel'
        ? `reel_${vertical}`
        : idleAvatarAnimationForDirection(facing)
    : moving ? avatarAnimationForDirection(facing) : idleAvatarAnimationForDirection(facing);
  const flip =
    facing === "left" || facing === "upLeft" || facing === "downLeft";
  const asset = authoredNpcArt(art, npcKind) ?? (npcKind === 'fisherman_fin' ? art.fishermanFinNpc
      : npcKind === 'farmer_bob' ? art.farmerBobNpc : npcKind === 'merchant' ? art.merchantNpc : art.missingItem);
  const shown = personVisual(asset, animation, activity, moving, vertical, animationFrame, fishingCycle);
  return anchoredVisualBounds(
    asset,
    shown.animation,
    shown.frameIndex,
    x,
    y,
    flip,
  );
}

export const BOW_LOCOMOTION_SPLIT_ROW = 28;

export function bowLocomotionBobOffset(frameIndex: number): number {
  const frame = ((Math.floor(frameIndex) % 6) + 6) % 6;
  return frame % 3;
}

export function playerLayersForAppearance(
  art: OverworldArt,
  appearance: PlayerAppearanceVisual,
  mounted: boolean,
  action = false,
  handsOverride: LoadedAsset | null = null,
): readonly LoadedAsset[] {
  const pose = action ? "action" : mounted ? "mounted" : "standing";
  const fallback = DEFAULT_PLAYER_APPEARANCE;
  const hair =
    art.playerRig.hair[appearance.hairKind] ??
    art.playerRig.hair[fallback.hairKind];
  const shirt =
    art.playerRig.shirts[appearance.shirtKind] ??
    art.playerRig.shirts[fallback.shirtKind];
  const pants =
    art.playerRig.pants[appearance.pantsKind] ??
    art.playerRig.pants[fallback.pantsKind];
  const shoes =
    art.playerRig.shoes[appearance.shoesKind] ??
    art.playerRig.shoes[fallback.shoesKind];
  return [
    art.playerRig.base[pose],
    pants![pose],
    shirt![pose],
    shoes![pose],
    handsOverride ?? art.playerRig.hands[pose],
    hair![pose],
  ];
}

export function heldLightAnimationForDirection(
  facing: Direction,
  moving: boolean,
):
  | "hold_idle_up"
  | "hold_idle_right"
  | "hold_idle_down"
  | "hold_walk_up"
  | "hold_walk_right"
  | "hold_walk_down" {
  const motion = moving ? "hold_walk" : "hold_idle";
  if (facing === "up") return `${motion}_up`;
  if (facing === "down") return `${motion}_down`;
  return `${motion}_right`;
}

export function heldLightFrameIndices(
  moving: boolean,
  locomotionFrame: number,
  flameFrame: number,
): { readonly light: number; readonly hands: number } {
  return { light: flameFrame, hands: moving ? locomotionFrame : 0 };
}

/** Draws the same modular appearance used in-world into the authored HUD
 * portrait well. Cropping the standing down pose preserves hair, skin and
 * clothing without maintaining a second set of avatar thumbnails. */
export function drawPlayerHeadPortrait(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  appearance: PlayerAppearanceVisual,
  destination: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): void {
  if (drawFigurePortrait(context, wardrobeFigures, appearanceLook(appearance), destination)) return;
  context.imageSmoothingEnabled = false;
  const portraitSize = Math.max(
    1,
    Math.min(destination.width, destination.height),
  );
  const portraitX = Math.round(
    destination.x + (destination.width - portraitSize) / 2,
  );
  const portraitY = Math.round(
    destination.y + (destination.height - portraitSize) / 2,
  );
  for (const layer of playerLayersForAppearance(art, appearance, false)) {
    const frame = selectAtlasFrame(layer.metadata, "idle_down", 0);
    if (frame === null) continue;
    const cropWidth = Math.min(16, frame.width);
    const cropHeight = Math.min(16, frame.height);
    const cropX =
      frame.x + Math.max(0, Math.floor((frame.width - cropWidth) / 2) - 1);
    const cropY =
      frame.y + Math.min(Math.max(0, frame.height - cropHeight), 12);
    context.drawImage(
      layer.image,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      portraitX,
      portraitY,
      portraitSize,
      portraitSize,
    );
  }
}

/** Full modular avatar preview used by the character sheet. It deliberately
 * consumes the same authored layer stack and idle animations as the world
 * renderer so customization never maintains a second paper-doll asset path. */
export function drawPlayerPaperDoll(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  appearance: PlayerAppearanceVisual,
  facing: Direction,
  destination: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): void {
  if (drawFigurePreview(context, wardrobeFigures, appearanceLook(appearance), facing, destination)) return;
  const animation = idleAvatarAnimationForDirection(facing);
  const layers = playerLayersForAppearance(art, appearance, false);
  const reference = selectAtlasFrame(layers[0]!.metadata, animation, 0);
  if (reference === null) return;
  const scale = Math.max(1, Math.floor(Math.min(
    destination.width / reference.width,
    destination.height / reference.height,
  )));
  const width = reference.width * scale;
  const height = reference.height * scale;
  const x = Math.round(destination.x + (destination.width - width) / 2);
  const y = Math.round(destination.y + destination.height - height);
  const flip = facing === 'left';
  context.save();
  context.imageSmoothingEnabled = false;
  if (flip) {
    context.translate(x + width, 0);
    context.scale(-1, 1);
  }
  for (const layer of layers) {
    const frame = selectAtlasFrame(layer.metadata, animation, 0);
    if (frame === null) continue;
    context.drawImage(
      layer.image,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      flip ? 0 : x,
      y,
      width,
      height,
    );
  }
  context.restore();
}

const npcPortraitBounds = new Map<string, AtlasFrame>();

/** The part of a frame that has something in it: people stand small in large frames. */
export function opaquePortraitFrame(
  asset: LoadedAsset,
  frame: AtlasFrame,
): AtlasFrame {
  const key = `${asset.assetId}:${frame.x}:${frame.y}:${frame.width}:${frame.height}`;
  const cached = npcPortraitBounds.get(key);
  if (cached !== undefined) return cached;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) return frame;
    context.drawImage(
      asset.image,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      0,
      0,
      frame.width,
      frame.height,
    );
    const pixels = context.getImageData(0, 0, frame.width, frame.height).data;
    let left = frame.width;
    let right = -1;
    let top = frame.height;
    let bottom = -1;
    for (let y = 0; y < frame.height; y += 1)
      for (let x = 0; x < frame.width; x += 1) {
        if ((pixels[(y * frame.width + x) * 4 + 3] ?? 0) === 0) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    if (right < left || bottom < top) return frame;
    const cropped = {
      x: frame.x + left,
      y: frame.y + top,
      width: right - left + 1,
      height: bottom - top + 1,
      durationTicks: frame.durationTicks,
    };
    npcPortraitBounds.set(key, cropped);
    return cropped;
  } catch {
    return frame;
  }
}

export interface WorldVisualBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Resolves the visible pixels of an anchored atlas frame back into world
 * coordinates. This keeps selection brackets attached to padded and airborne
 * sprites instead of assuming every creature fills a box above its feet. */
function anchoredVisualBounds(
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  worldX: number,
  worldY: number,
  flipX: boolean,
): WorldVisualBounds | null {
  const source = frame(asset, animation, frameIndex);
  if (source === null) return null;
  const visible = opaquePortraitFrame(asset, source);
  const localLeft = visible.x - source.x;
  const localTop = visible.y - source.y;
  const anchorX = flipX ? source.width - 1 - asset.anchor[0] : asset.anchor[0];
  const frameLeft = worldX - anchorX;
  const left = flipX
    ? frameLeft + source.width - localLeft - visible.width
    : frameLeft + localLeft;
  return {
    left,
    top: worldY - asset.anchor[1] + localTop,
    right: left + visible.width,
    bottom: worldY - asset.anchor[1] + localTop + visible.height,
  };
}

/** Keep full silhouettes in target cards. Conversation portraits use the
 * upper part of the opaque actor, including hair and hats. */
export function drawNpcPortrait(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  npc: {
    readonly npcKind: string;
    readonly species?: string;
    readonly variant: number;
  },
  destination: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  framing: 'full' | 'head' = 'full',
): void {
  const wildlifePresentation = npc.species === undefined
    ? null : runtimeCreaturePresentation(bootstrapContentRegistry(), npc.species);
  const speciesKey = wildlifePresentation === null ? undefined
    : wildlifePresentation.visualCycle === 'capybara_water'
      ? `${wildlifePresentation.assetFamily}_idle` : wildlifePresentation.assetFamily;
  const variants =
    speciesKey === undefined ? undefined : art.wildlife[speciesKey];
  const rogueEnemy = art.rogueEnemies[npc.npcKind];
  const authored = authoredNpcArt(art, npc.npcKind);
  const asset = authored ?? (
    npc.npcKind === "merchant" || npc.npcKind === 'farmer_bob' || npc.npcKind === 'fisherman_fin'
      ? npc.npcKind === 'fisherman_fin' ? art.fishermanFinNpc
        : npc.npcKind === 'farmer_bob' ? art.farmerBobNpc : art.merchantNpc
      : (rogueEnemy ?? variants?.[npc.variant % Math.max(1, variants.length)] ??
        (npc.npcKind === 'sea_serpent' ? artSlot('sea_serpent_head').loaded : undefined) ?? art.missingItem));
  const preferred = authored !== undefined || npc.npcKind === "merchant" || npc.npcKind === 'farmer_bob'
    || npc.npcKind === 'fisherman_fin' || rogueEnemy !== undefined
    ? "idle_down" : npc.npcKind === 'sea_serpent' ? 'rear_se' : "idle_side";
  const animation = availableAnimation(asset, preferred);
  const selectedFrame = selectAtlasFrame(asset.metadata, animation, 0);
  if (selectedFrame === null) return;
  const visible = opaquePortraitFrame(asset, selectedFrame);
  const frame = portraitFrame(npc.npcKind, selectedFrame, visible, framing);
  const edge = portraitEdge(npc.npcKind);
  const availableWidth = Math.max(1, destination.width - edge);
  const availableHeight = Math.max(1, destination.height - edge);
  const scale = Math.min(
    availableWidth / frame.width,
    availableHeight / frame.height,
  );
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  const x = Math.round(destination.x + (destination.width - width) / 2);
  const y = Math.round(destination.y + (destination.height - height) / 2);
  context.imageSmoothingEnabled = false;
  // The fine copy of the picture, as everything else in the world.
  drawArt(
    context,
    asset.image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    x,
    y,
    width,
    height,
  );
}

export function horseFrameForDirection(
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  mounted: boolean,
): number {
  const side =
    facing === "left" ||
    facing === "right" ||
    facing === "upLeft" ||
    facing === "upRight" ||
    facing === "downLeft" ||
    facing === "downRight";
  const directionOffset = mounted
    ? facing === "up"
      ? 4
      : side
        ? 2
        : 0
    : facing === "up"
      ? 4
      : side
        ? 0
        : 2;
  if (!moving) return directionOffset + (animationFrame % 2);
  const walkOffset = mounted
    ? facing === "up"
      ? 18
      : side
        ? 12
        : 6
    : facing === "up"
      ? 18
      : side
        ? 6
        : 12;
  return walkOffset + (animationFrame % 6);
}

/** The standalone animal sheet is authored facing left, while the mounted
 * player sheet is authored facing right. Keep their mirroring independent. */
export function horseFlipsForDirection(
  facing: Direction,
  mounted: boolean,
): boolean {
  const facesLeft =
    facing === "left" || facing === "upLeft" || facing === "downLeft";
  const facesRight =
    facing === "right" || facing === "upRight" || facing === "downRight";
  return mounted ? facesLeft : facesRight;
}

function wildlifeDirection(facing: Direction): "up" | "down" | "side" {
  if (facing === "up") return "up";
  if (facing === "down") return "down";
  return "side";
}

/** Selects an engine animation adapter from authored presentation metadata.
 * Species identifiers are deliberately absent so renamed definitions retain
 * their art and motion semantics. */
export function authoredWildlifeAnimationName(
  presentation: RuntimeCreaturePresentation,
  facing: Direction,
  moving: boolean,
  activity: string,
): string {
  if (activity === 'eat_hay') activity = 'graze';
  const direction = wildlifeDirection(facing);
  switch (presentation.animationProfile) {
    case 'waterfowl':
      // Despite its name the row `swim_side` shows the bird asleep on the water, with its letters.
      return activity === 'sleep' ? 'swim_side' : moving ? 'paddle_swim' : 'idle_swim';
    case 'goose':
      return activity === 'sleep' ? 'sleep_side' : moving ? 'walk_side' : 'idle_side';
    case 'frog': return moving ? 'hop_side' : 'idle_side';
    case 'flutter': return 'flutter';
    case 'bee': return 'fly_side';
    case 'vulture':
      if (activity === 'sleep') return 'sleep_side';
      if (activity === 'rest') return 'idle_side';
      return moving ? `fly_${direction}` : 'idle_side';
    case 'scarab': return moving ? 'walk_side' : 'idle_side';
    case 'fowl':
      if (activity === 'sleep') return 'sleep_side';
      if (activity === 'graze') return 'forage_side';
      return moving ? 'walk_side' : 'idle_side';
    case 'mouse':
      return activity === 'graze' ? 'forage_side' : moving ? 'walk_side' : 'idle_side';
    case 'camel':
      if (activity === 'sleep') return 'sleep_side';
      if (activity === 'rest') return 'rest_side';
      if (activity === 'graze') return 'action_1_side';
      return moving ? 'walk_side' : 'idle_side';
    case 'snail': return `${moving ? 'walk' : 'idle'}_${direction}`;
    case 'quadruped':
      if (activity === 'sleep') return 'sleep_side';
      if (activity === 'rest') return 'rest_side';
      if (activity === 'graze') return `action_${direction}`;
      return `${moving ? 'walk' : 'idle'}_${direction}`;
    case 'base': return 'base';
  }
}

export function authoredWildlifeFlipsForDirection(
  presentation: RuntimeCreaturePresentation,
  facing: Direction,
): boolean {
  const facesLeft = facing === 'left' || facing === 'upLeft' || facing === 'downLeft';
  const facesRight = facing === 'right' || facing === 'upRight' || facing === 'downRight';
  return presentation.authoredSideFacing === 'right' ? facesLeft : facesRight;
}

export function wildlifeAnimationName(
  species: WildlifeSpecies,
  facing: Direction,
  moving: boolean,
  activity: string,
): string {
  const presentation = runtimeCreaturePresentation(bootstrapContentRegistry(), species);
  return presentation === null
    ? 'idle_side' : authoredWildlifeAnimationName(presentation, facing, moving, activity);
}

/** Most authored side-facing wildlife looks left. Vultures are the exception:
 * their source flight row looks right, so their horizontal mirroring is the
 * inverse of the livestock sheets. */
export function wildlifeFlipsForDirection(
  species: WildlifeSpecies,
  facing: Direction,
): boolean {
  const presentation = runtimeCreaturePresentation(bootstrapContentRegistry(), species);
  return presentation === null ? false : authoredWildlifeFlipsForDirection(presentation, facing);
}

export type CapybaraVisual =
  "idle" | "look" | "submerged" | "dive" | "emerge" | "bubbles";

/** Deterministic cosmetic cycle for the pack's separately-authored water strips. */
export function capybaraVisualAtFrame(
  frameIndex: number,
  inWater: boolean,
): CapybaraVisual {
  if (!inWater) return frameIndex % 96 < 24 ? "look" : "idle";
  const phase = ((frameIndex % 160) + 160) % 160;
  if (phase < 48) return "idle";
  if (phase < 64) return "look";
  if (phase < 76) return "dive";
  if (phase < 116) return "bubbles";
  if (phase < 132) return "emerge";
  return "submerged";
}

function availableAnimation(asset: LoadedAsset, preferred: string): string {
  if (asset.metadata.animations[preferred] !== undefined) return preferred;
  return Object.keys(asset.metadata.animations)[0] ?? preferred;
}

interface WildlifeVisual {
  readonly asset: LoadedAsset;
  readonly animation: string;
  readonly frameIndex: number;
  readonly flip: boolean;
}

function resolveAuthoredWildlifeVisual(
  art: OverworldArt,
  presentation: RuntimeCreaturePresentation,
  variant: number,
  activity: string,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  inWater: boolean,
  hitAgeMs = Number.POSITIVE_INFINITY,
): WildlifeVisual {
  const assetKey = presentation.visualCycle === 'capybara_water'
    ? `${presentation.assetFamily}_${capybaraVisualAtFrame(animationFrame + variant * 17, inWater)}`
    : presentation.assetFamily;
  const variants = art.wildlife[assetKey] ?? [];
  const asset = variants[variant % Math.max(1, variants.length)] ?? art.missingItem;
  const flip = authoredWildlifeFlipsForDirection(presentation, facing);
  const hit = hitFrame(asset, wildlifeDirection(facing), hitAgeMs);
  if (hit !== null) return { asset, ...hit, flip };
  const preferred = afloatAnimation(asset, authoredWildlifeAnimationName(presentation, facing, moving, activity), activity, moving, inWater);
  const lively = livelyAnimation(asset, preferred, activity, moving, wildlifeDirection(facing), facing.startsWith('up'));
  if (lively !== null) return { asset, animation: lively, frameIndex: groupFrame(asset, lively, animationFrame), flip };
  const animation = availableAnimation(asset, presentation.animationProfile === 'quadruped'
    ? quadrupedAnimation(asset, preferred, wildlifeDirection(facing)) : preferred);
  return {
    asset,
    animation,
    frameIndex: presentation.staticActivities.includes(activity) ? 0 : groupFrame(asset, animation, animationFrame),
    flip,
  };
}

export function authoredWildlifeShadowBody(
  art: OverworldArt, presentation: RuntimeCreaturePresentation, variant: number,
  facing: Direction, moving: boolean, activity: string, inWater = false,
): ActorShadowBody | undefined {
  const visual = resolveAuthoredWildlifeVisual(
    art, presentation, variant, 'idle', facing, false, 0, inWater,
  );
  const airborne = presentation.shadow === 'airborne'
    || (presentation.shadow === 'airborne_while_moving' && moving
      && activity !== 'rest' && activity !== 'sleep');
  return authoredActorShadowBody(visual.asset, visual.animation, airborne);
}

export function authoredWildlifeWorldBounds(
  art: OverworldArt, presentation: RuntimeCreaturePresentation, variant: number,
  activity: string, x: number, y: number, facing: Direction, moving: boolean,
  animationFrame: number, inWater = false,
): WorldVisualBounds | null {
  const visual = resolveAuthoredWildlifeVisual(
    art, presentation, variant, activity, facing, moving, animationFrame, inWater,
  );
  return anchoredVisualBounds(
    visual.asset, visual.animation, visual.frameIndex, x, y, visual.flip,
  );
}

export function drawAuthoredOverworldWildlife(
  context: CanvasRenderingContext2D, art: OverworldArt,
  presentation: RuntimeCreaturePresentation, variant: number, activity: string,
  x: number, y: number, facing: Direction, moving: boolean, animationFrame: number,
  cameraX: number, cameraY: number, zoom: number, inWater = false,
  /** How long ago it was hit. */
  hitAgeMs = Number.POSITIVE_INFINITY,
): void {
  const visual = resolveAuthoredWildlifeVisual(
    art, presentation, variant, activity, facing, moving, animationFrame, inWater, hitAgeMs,
  );
  drawAnchored(
    context, visual.asset, visual.animation, visual.frameIndex,
    x, y, cameraX, cameraY, zoom, visual.flip,
  );
}

function resolveWildlifeVisual(
  art: OverworldArt,
  species: WildlifeSpecies,
  variant: number,
  activity: string,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  inWater: boolean,
): WildlifeVisual {
  const presentation = runtimeCreaturePresentation(bootstrapContentRegistry(), species);
  if (presentation !== null) return resolveAuthoredWildlifeVisual(
    art, presentation, variant, activity, facing, moving, animationFrame, inWater,
  );
  const animation = availableAnimation(art.missingItem, 'idle_side');
  return { asset: art.missingItem, animation, frameIndex: 0, flip: false };
}

export interface ActorShadowBody {
  readonly offsetY: number;
  readonly heightPixels: number;
  readonly halfWidth: number;
  readonly contact: boolean;
}

/** Offline body bounds avoid runtime readbacks. A neutral pose gives one stable
 * ground contact through walking, grazing and hit-hop animation. */
export function authoredActorShadowBody(asset: LoadedAsset, animation: string, airborne = false): ActorShadowBody | undefined {
  const selected = frame(asset, animation, 0);
  const bounds = selected === null ? undefined : bakedShadowSelection(asset, selected)?.bodyBounds;
  if (bounds === undefined || bounds === null) return undefined;
  return {
    offsetY: airborne ? 0 : bounds[3] - asset.anchor[1],
    heightPixels: Math.max(2, bounds[3] - bounds[1]),
    halfWidth: Math.max(2, Math.min(12, (bounds[2] - bounds[0]) / 3)),
    contact: !airborne,
  };
}

export function wildlifeShadowBody(art: OverworldArt, species: WildlifeSpecies, variant: number,
  facing: Direction, moving: boolean, activity: string, inWater = false): ActorShadowBody | undefined {
  const presentation = runtimeCreaturePresentation(bootstrapContentRegistry(), species);
  return presentation === null ? undefined : authoredWildlifeShadowBody(
    art, presentation, variant, facing, moving, activity, inWater,
  );
}

export function horseShadowBody(art: OverworldArt, variant: number, facing: Direction, mounted = false): ActorShadowBody | undefined {
  const asset = mounted ? art.mountedHorses[variant % art.mountedHorses.length] ?? art.mountedHorse
    : art.wildlife.horse?.[variant % (art.wildlife.horse?.length ?? 1)] ?? art.horse;
  return authoredActorShadowBody(asset, mounted ? 'mount'
    : availableAnimation(asset, wildlifeAnimationName('horse', facing, false, 'idle')));
}

export function rogueEnemyShadowBody(art: OverworldArt, kind: string, facing: Direction): ActorShadowBody | undefined {
  const visual = rogueEnemyVisual(art, kind, 'idle', facing, false, 0);
  return visual === null ? undefined : authoredActorShadowBody(visual.asset, visual.animation, kind === 'flying_skull');
}

export function wildlifeWorldBounds(
  art: OverworldArt,
  species: WildlifeSpecies,
  variant: number,
  activity: string,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  inWater = false,
): WorldVisualBounds | null {
  const visual = resolveWildlifeVisual(
    art,
    species,
    variant,
    activity,
    facing,
    moving,
    animationFrame,
    inWater,
  );
  return anchoredVisualBounds(
    visual.asset,
    visual.animation,
    visual.frameIndex,
    x,
    y,
    visual.flip,
  );
}

export function drawOverworldWildlife(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  species: WildlifeSpecies,
  variant: number,
  activity: string,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  inWater = false,
): void {
  const visual = resolveWildlifeVisual(
    art,
    species,
    variant,
    activity,
    facing,
    moving,
    animationFrame,
    inWater,
  );
  drawAnchored(
    context,
    visual.asset,
    visual.animation,
    visual.frameIndex,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
    visual.flip,
  );
}

function rogueEnemyVisual(
  art: OverworldArt,
  kind: string,
  activity: string,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  moment?: FoeMoment,
): { readonly asset: LoadedAsset; readonly animation: string; readonly frameIndex: number; readonly flip: boolean } | null {
  const asset = art.rogueEnemies[kind];
  if (asset === undefined) return null;
  const cardinal = facing.includes('up') ? 'up' : facing.includes('down') ? 'down' : 'right';
  const foe = moment === undefined ? null : foePicture(asset, activity, cardinal, moving, animationFrame, moment);
  if (foe !== null) return { asset, ...foe, flip: facing.includes('left') };
  const directional = asset.metadata.animations[`idle_${cardinal}`] !== undefined;
  const defeated = activity === 'defeated';
  const attacking = activity === 'attack';
  const casting = attacking && asset.metadata.animations[`cast_${cardinal}`] !== undefined;
  const preferred = defeated ? 'defeat'
    : casting ? `cast_${cardinal}`
      : attacking ? `attack_${cardinal}`
        : moving ? (directional ? `walk_${cardinal}` : 'move')
          : directional ? `idle_${cardinal}` : 'idle';
  const animation = availableAnimation(asset, preferred);
  const frameIndex = groupFrame(asset, animation, animationFrame);
  return {
    asset,
    animation,
    // An enemy falls once and stays down: its body can lie there until the camp comes back.
    frameIndex: defeated ? Math.min(frameIndex, Math.max(0, asset.metadata.animations[animation]!.length - 1)) : frameIndex,
    flip: facing.includes('left'),
  };
}

export function rogueEnemyWorldBounds(
  art: OverworldArt,
  kind: string,
  activity: string,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  moment?: FoeMoment,
): WorldVisualBounds | null {
  const visual = rogueEnemyVisual(art, kind, activity, facing, moving, animationFrame, moment);
  return visual === null ? null : anchoredVisualBounds(
    visual.asset, visual.animation, visual.frameIndex, x, y, visual.flip,
  );
}

export function drawOverworldRogueEnemy(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  kind: string,
  activity: string,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  hitFlash: boolean,
  moment?: FoeMoment,
): void {
  const visual = rogueEnemyVisual(art, kind, activity, facing, moving, animationFrame, moment);
  if (visual === null) return;
  const previousFilter = hitFlash ? context.filter : '';
  const savedTransform = saveSpriteTransform(context, false);
  if (hitFlash) context.filter = 'brightness(210%) saturate(40%)';
  drawAnchored(
    context, visual.asset, visual.animation, visual.frameIndex,
    x, y, cameraX, cameraY, zoom, visual.flip,
  );
  if (hitFlash) context.filter = previousFilter;
  restoreSpriteTransform(context, savedTransform);
}

/** A stone, a web, a seed in flight, or what is left of it on the ground. Its shadow stays on the ground below. */
export function drawFoeMissile(context: CanvasRenderingContext2D, art: OverworldArt, missile: FoeMissileSprite, cameraX: number, cameraY: number, zoom: number): void {
  const asset = art.foeEffects?.[missile.name], frames = asset?.metadata.animations[missile.animation];
  if (asset === undefined || frames === undefined) return;
  const meta = asset.metadata.animationMeta?.[missile.animation], count = Math.floor(missile.seconds * (meta?.fps ?? 12));
  if (missile.high > 0) {
    context.fillStyle = 'rgba(0,0,0,0.3)'; context.beginPath();
    context.ellipse((missile.x - cameraX) * zoom, (missile.y - cameraY) * zoom, 4 * zoom, 2 * zoom, 0, 0, Math.PI * 2); context.fill();
  }
  drawAnchored(context, asset, missile.animation, meta?.loop === false ? Math.min(count, frames.length - 1) : count % frames.length,
    missile.x, missile.y - missile.high, cameraX, cameraY, zoom);
}

export function drawOverworldHive(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  kind: string,
  variant: number,
  x: number,
  y: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  drawAnchored(
    context,
    kind === "nest" ? art.beeNest : art.beeHive,
    "base",
    variant,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
  );
}

export interface HorseJumpPose {
  readonly x: number;
  readonly y: number;
  readonly footY: number;
  readonly progress: number;
}

/** Reconstructs the replicated mounted leap from authority ticks. */
export function horseJumpPose(
  fromX: number | undefined,
  fromY: number | undefined,
  toX: number,
  toY: number,
  untilTick: bigint | undefined,
  renderTick: number,
): HorseJumpPose | null {
  if (fromX === undefined || fromY === undefined || untilTick === undefined)
    return null;
  const endTick = Number(untilTick);
  if (renderTick > endTick) return null;
  const startTick = endTick - HORSE_JUMP_DURATION_TICKS;
  const progress = Math.max(
    0,
    Math.min(1, (renderTick - startTick) / HORSE_JUMP_DURATION_TICKS),
  );
  const x = fromX + (toX - fromX) * progress;
  const footY = fromY + (toY - fromY) * progress;
  const arc =
    progress === 0 || progress === 1
      ? 0
      : Math.sin(progress * Math.PI) * 18 * FIXED_UNITS_PER_PIXEL;
  return { x, y: footY - arc, footY, progress };
}

export function drawOverworldHorse(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  mounted: boolean,
  appearance: PlayerAppearanceVisual = DEFAULT_PLAYER_APPEARANCE,
  variant = 0,
  activity = "idle",
  holding: ActorHolding = {},
  /** Draws what lies on the horse, under the rider. */
  harness?: () => void,
): void {
  const flip = horseFlipsForDirection(facing, mounted);
  const frameIndex = horseFrameForDirection(
    facing,
    moving,
    animationFrame,
    mounted,
  );
  const horse = mounted
    ? (art.mountedHorses[variant % art.mountedHorses.length] ??
      art.mountedHorse)
    : (art.wildlife.horse?.[variant % (art.wildlife.horse?.length ?? 1)] ??
      art.horse);
  if (mounted)
    drawAnchored(
      context,
      horse,
      "mount",
      frameIndex,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
    );
  else {
    const animation = availableAnimation(
      horse,
      wildlifeAnimationName("horse", facing, moving, activity),
    );
    const authoredFrame =
      !moving && activity !== "graze" && activity !== "sleep"
        ? 0
        : animationFrame;
    drawAnchored(
      context,
      horse,
      animation,
      authoredFrame,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
    );
  }
  if (!mounted) return;
  harness?.();
  const look = appearanceLook(appearance);
  if (drawPlayerFigure(context, look, riderPose(look, { facing, ...holding }, frameIndex, wardrobeArt.wardrobe), flip, { x, y, cameraX, cameraY, zoom })) return;
  for (const layer of playerLayersForAppearance(art, appearance, true)) {
    drawAnchored(
      context,
      layer,
      "mount",
      frameIndex,
      x,
      y,
      cameraX,
      cameraY,
      zoom,
      flip,
    );
  }
}

/** The load on a horse that stands or walks beside its owner; drawn right after it, with the same clock. */
export function drawHorsePack(context: CanvasRenderingContext2D, art: OverworldArt, x: number, y: number, facing: Direction, moving: boolean, animationFrame: number, cameraX: number, cameraY: number, zoom: number): void {
  drawAnchored(context, art.horsePack, `${moving ? "walk" : "idle"}_${wildlifeDirection(facing)}`, moving ? animationFrame : 0, x, y, cameraX, cameraY, zoom, horseFlipsForDirection(facing, false));
}

/** A dog at somebody's heel. */
export function drawSheepdog(context: CanvasRenderingContext2D, art: OverworldArt, x: number, y: number, facing: Direction, act: 'idle' | 'walk' | 'lie', clock: number, cameraX: number, cameraY: number, zoom: number): void {
  const animation = `${act}_${facing.startsWith('up') ? 'up' : facing.startsWith('down') ? 'down' : 'right'}`;
  drawAnchored(context, art.sheepdog, animation, groupFrame(art.sheepdog, animation, clock), x, y, cameraX, cameraY, zoom, facing.includes('eft'));
}

export function horseWorldBounds(
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  variant = 0,
  activity = "idle",
): WorldVisualBounds | null {
  const horse =
    art.wildlife.horse?.[variant % (art.wildlife.horse?.length ?? 1)] ??
    art.horse;
  const animation = availableAnimation(
    horse,
    wildlifeAnimationName("horse", facing, moving, activity),
  );
  const authoredFrame =
    !moving && activity !== "graze" && activity !== "sleep"
      ? 0
      : animationFrame;
  return anchoredVisualBounds(
    horse,
    animation,
    authoredFrame,
    x,
    y,
    horseFlipsForDirection(facing, false),
  );
}

export function boatCardinalFacing(facing: Direction): 'up' | 'down' | 'left' | 'right' {
  if (facing === 'up' || facing === 'down') return facing;
  return facing === 'left' || facing === 'upLeft' || facing === 'downLeft' ? 'left' : 'right';
}

/** The picture of the boat for each of the eight ways it steers. */
const BOAT_WAYS: Readonly<Record<Direction, string>> = {
  right: 'right', left: 'left', up: 'up', down: 'down',
  downRight: 'down_right', downLeft: 'down_left', upRight: 'up_right', upLeft: 'up_left',
};

/** The group of a boat's picture: the whole boat, or one of the two parts round whoever sits in it. */
export function boatPictureGroup(facing: Direction, part: 'whole' | 'behind' | 'before', moving: boolean): string {
  const way = BOAT_WAYS[facing];
  if (part === 'whole') return way === 'right' ? 'base' : way;
  return `${part === 'before' ? 'front_' : ''}${moving ? 'row' : 'rest'}_${way}`;
}

export interface BoatRiderOffset {
  readonly x: number;
  readonly y: number;
}

/** One calm stroke of the oars: how high the boat rides in each of its pictures. */
const BOAT_STROKE_BOB = [0, 0, 1, 1, 1, 0] as const;

/** How long a picture of the stroke stays. A stroke takes a bit more than two seconds, so at the pace of a rowing boat
 * the water passes about as fast as the blades push it. */
const BOAT_STROKE_FRAMES = 3;

/** Which picture of the stroke an animation frame shows. */
export function boatStroke(animationFrame: number): number {
  const strokes = BOAT_STROKE_BOB.length, picture = Math.floor(animationFrame / BOAT_STROKE_FRAMES) % strokes;
  return (picture + strokes) % strokes;
}

export function boatTravelBob(moving: boolean, animationFrame: number): number {
  return moving ? BOAT_STROKE_BOB[boatStroke(animationFrame)]! : 0;
}

export function boatFlipsForDirection(facing: Direction): boolean {
  return boatCardinalFacing(facing) === 'left';
}

/** Direct north/south views expose the horse-rider sheet's spread legs.
 * Preserve the upper-body layers while cropping the base at the waist and
 * omitting the pants and shoes that belong below it. */
export function boatRiderLayerMaximumRows(
  boatFacing: Direction,
  action: boolean,
  layerIndex: number,
): number | undefined {
  const cardinal = boatCardinalFacing(boatFacing);
  if (cardinal !== 'up' && cardinal !== 'down') return undefined;
  if (layerIndex === 0) return action ? 28 : 18;
  if (layerIndex === 1 || layerIndex === 3) return 0;
  return undefined;
}

/** Where the rider's feet anchor lies from the middle of the boat, so that they sit on the middle thwart and
 * ride up with the hull. Facing left is the mirrored picture. On the slant the thwart lies a little nearer when the bow
 * points at us, and a little farther when it points away. */
export function boatRiderOffset(
  facing: Direction,
  moving = false,
  animationFrame = 0,
): BoatRiderOffset {
  const cardinal = boatCardinalFacing(facing);
  const bob = boatTravelBob(moving, animationFrame);
  if (cardinal === 'down') return { x: 0, y: 14 - bob };
  if (cardinal === 'up') return { x: 0, y: 18 - bob };
  const seat = facing === 'downRight' || facing === 'downLeft' ? 13 : facing === 'upRight' || facing === 'upLeft' ? 15 : 14;
  return { x: cardinal === 'left' ? 1 : -1, y: seat - bob };
}

/** The boat comes whole while nobody sits in it. With somebody in it, it comes in two parts: the hull behind them,
 * and its near side with the near oar, which is drawn after them. */
function drawBoatPart(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  part: 'whole' | 'behind' | 'before',
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
): void {
  const boat = art.itemIcons.boat ?? art.missingItem;
  const cardinal = boatCardinalFacing(facing);
  const authored = frame(boat, boatPictureGroup(facing, part, moving), part !== 'whole' && moving ? boatStroke(animationFrame) : 0);
  // Placeholder art has one picture: the east one, mirrored or turned.
  const selected = authored ?? (part === 'before' ? null : frame(boat, 'base', 0));
  if (selected === null) return;
  const source = worldAssetFrameSource(context, boat, selected);
  if (source === null) return;
  const angle = authored !== null ? 0
    : cardinal === 'down' ? Math.PI / 2
    : cardinal === 'up' ? -Math.PI / 2
    : 0;
  const flipX = authored === null && boatFlipsForDirection(facing);
  const screenX = Math.round(x * zoom) - Math.round(cameraX * zoom);
  const screenY = Math.round(y * zoom) - Math.round(cameraY * zoom);
  const previousImageSmoothingEnabled = context.imageSmoothingEnabled;
  const savedTransform = saveSpriteTransform(context, true);
  context.translate(screenX, screenY);
  context.scale(flipX ? -zoom : zoom, zoom);
  context.rotate(angle);
  context.imageSmoothingEnabled = false;
  context.drawImage(
    source.image, source.x, source.y, source.width, source.height,
    -source.width / 2, -source.height / 2, source.width, source.height,
  );
  context.imageSmoothingEnabled = previousImageSmoothingEnabled;
  restoreSpriteTransform(context, savedTransform);
}

export function drawOverworldBoat(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  facing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  mounted = false,
  appearance: PlayerAppearanceVisual = DEFAULT_PLAYER_APPEARANCE,
  riderFacing: Direction = facing,
  holding: ActorHolding = {},
): void {
  const part = (name: 'whole' | 'behind' | 'before'): void => drawBoatPart(
    context, art, x, y, facing, name, moving, animationFrame, cameraX, cameraY, zoom,
  );
  if (!mounted) { part('whole'); return; }
  part('behind');
  // The boat has its own movement. Keep the rider in one seated pose so horse
  // idle/walk frames cannot animate independently.
  const riderFrame = horseFrameForDirection(riderFacing, false, 0, true);
  const flip = horseFlipsForDirection(riderFacing, true);
  const riderOffset = boatRiderOffset(facing, moving, animationFrame), waist = boatRiderLayerMaximumRows(facing, false, 0), look = appearanceLook(appearance);
  if (!drawPlayerFigure(context, look, { ...riderPose(look, { facing: riderFacing, ...holding }, riderFrame, wardrobeArt.wardrobe), ...(waist === undefined ? {} : { waist }) }, flip,
    { x: x + riderOffset.x, y: y + riderOffset.y, cameraX, cameraY, zoom })) {
    for (const [layerIndex, layer] of playerLayersForAppearance(art, appearance, true).entries()) {
      const maximumSourceRows = boatRiderLayerMaximumRows(facing, false, layerIndex);
      drawAnchored(
        context, layer, 'mount', riderFrame,
        x + riderOffset.x, y + riderOffset.y,
        cameraX, cameraY, zoom, flip, false, 'normal', maximumSourceRows,
      );
    }
  }
  part('before');
}

export function drawOverworldBoatMountedAction(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  boatFacing: Direction,
  riderFacing: Direction,
  moving: boolean,
  animationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  actionFrame: number,
  actionVisual: ActionVisual,
  appearance: PlayerAppearanceVisual = DEFAULT_PLAYER_APPEARANCE,
  holding: ActorHolding = {},
): void {
  const part = (name: 'behind' | 'before'): void => drawBoatPart(
    context, art, x, y, boatFacing, name, moving, animationFrame, cameraX, cameraY, zoom,
  );
  part('behind');
  const riderOffset = boatRiderOffset(boatFacing, moving, animationFrame);
  const riderX = x + riderOffset.x;
  const actionY = y + riderOffset.y + MOUNTED_ACTION_Y_OFFSET;
  const riderFlip = riderFacing === 'left' || riderFacing === 'upLeft' || riderFacing === 'downLeft';
  const drawTool = (): void => {
    if (actionVisual.drawTool === false) return;
    drawAnchored(
      context, actionVisual.asset, actionVisual.toolAnimation, actionFrame,
      riderX, actionY, cameraX, cameraY, zoom, actionToolFlipsForDirection(riderFacing),
    );
  };
  const waist = boatRiderLayerMaximumRows(boatFacing, false, 0), look = appearanceLook(appearance);
  const pose = riderPose(look, { facing: riderFacing, action: figureAction(actionVisual, actionFrame, holding) }, horseFrameForDirection(riderFacing, false, 0, true), wardrobeArt.wardrobe);
  if (drawPlayerFigure(context, look, { ...pose, ...(waist === undefined ? {} : { waist }) }, riderFlip,
    { x: riderX, y: y + riderOffset.y, cameraX, cameraY, zoom }, { drawTool })) { part('before'); return; }
  if (riderFacing === 'up') drawTool();
  for (const [layerIndex, layer] of playerLayersForAppearance(art, appearance, false, true).entries()) {
    const maximumSourceRows = boatRiderLayerMaximumRows(boatFacing, true, layerIndex);
    drawAnchored(
      context, layer, actionVisual.animation, actionFrame,
      riderX, actionY, cameraX, cameraY, zoom, riderFlip, false, 'normal', maximumSourceRows,
    );
  }
  if (riderFacing !== 'up') drawTool();
  part('before');
}

export const MOUNTED_ACTION_Y_OFFSET = -10;

/** Draws the horse in its travel direction and a mounted action pose in the
 * rider's independent aim direction. The source action sheet is aligned ten
 * pixels lower than the authored rider sheet, hence the explicit seat offset. */
export function drawOverworldMountedAction(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  x: number,
  y: number,
  horseFacing: Direction,
  riderFacing: Direction,
  moving: boolean,
  horseAnimationFrame: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  actionFrame: number,
  actionVisual: ActionVisual,
  appearance: PlayerAppearanceVisual = DEFAULT_PLAYER_APPEARANCE,
  horseVariant = 0,
  holding: ActorHolding = {},
): void {
  const horseFlip = horseFlipsForDirection(horseFacing, true);
  const horseFrame = horseFrameForDirection(
    horseFacing,
    moving,
    horseAnimationFrame,
    true,
  );
  const horse =
    art.mountedHorses[horseVariant % art.mountedHorses.length] ??
    art.mountedHorse;
  drawAnchored(
    context,
    horse,
    "mount",
    horseFrame,
    x,
    y,
    cameraX,
    cameraY,
    zoom,
    horseFlip,
  );

  const actionY = y + MOUNTED_ACTION_Y_OFFSET;
  const riderFlip =
    riderFacing === "left" ||
    riderFacing === "upLeft" ||
    riderFacing === "downLeft";
  const drawTool = (): void => {
    if (actionVisual.drawTool === false) return;
    drawAnchored(
      context,
      actionVisual.asset,
      actionVisual.toolAnimation,
      actionFrame,
      x,
      actionY,
      cameraX,
      cameraY,
      zoom,
      actionToolFlipsForDirection(riderFacing),
    );
  };
  const look = appearanceLook(appearance), seat = horseFrameForDirection(riderFacing, moving, horseAnimationFrame, true);
  const pose = riderPose(look, { facing: riderFacing, action: figureAction(actionVisual, actionFrame, holding) }, seat, wardrobeArt.wardrobe);
  if (drawPlayerFigure(context, look, pose, riderFlip, { x, y, cameraX, cameraY, zoom }, { drawTool })) return;
  if (riderFacing === "up") drawTool();
  for (const layer of playerLayersForAppearance(art, appearance, false, true)) {
    drawAnchored(
      context,
      layer,
      actionVisual.animation,
      actionFrame,
      x,
      actionY,
      cameraX,
      cameraY,
      zoom,
      riderFlip,
    );
  }
  if (riderFacing !== "up") drawTool();
}

export function drawOverworldNameplate(
  context: CanvasRenderingContext2D,
  art: OverworldArt,
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  zoom: number,
  name: string,
): void {
  const label = name.slice(0, 20);
  const width = measurePixelText(label) + 4;
  const height = 9;
  const screenX = Math.round((worldX - cameraX) * zoom);
  const screenY = Math.round((worldY - cameraY - 42) * zoom);
  context.save();
  context.translate(screenX, screenY);
  context.scale(zoom, zoom);
  context.fillStyle = "#14221acc";
  context.fillRect(Math.round(-width / 2), 0, width, height);
  drawPixelText(context, art.ui, label, 0, 1, {
    align: "center",
    color: "#f2e3c2",
  });
  context.restore();
}

/** Resolve the semantic `<kind>_<facing>` contract, retaining the purchased
 * farmer sheet's legacy axe group names as an explicit compatibility path. */
export interface ActionVisual {
  readonly asset: LoadedAsset;
  /** Matching semantic pose from every modular character layer. */
  readonly animation: string;
  readonly toolAnimation: string;
  /** Body-only actions such as jumping have no extra held-tool pass. */
  readonly drawTool?: boolean;
}

export function actionVisualForDirection(
  art: OverworldArt,
  actionKind: string,
  facing: Direction,
  authoredAsset?: LoadedAsset | null,
): ActionVisual | null {
  if (BENCH_POSES[actionKind] !== undefined) {
    // Work at a bench has no tool of its own: the bench shows it. The older figure keeps its arms still.
    const animation = `${actionKind}_${characterSheetFacing(facing)}`;
    return { asset: art.playerRig.base.action, animation, toolAnimation: animation, drawTool: false };
  }
  const bodyOnly = actionKind === 'jump' || actionKind === 'sitting' || authoredAsset === null;
  const asset = bodyOnly
    ? art.playerRig.base.action
    : authoredAsset === undefined ? art.actionAssets[actionKind] : authoredAsset;
  if (asset == null || !isCharacterActionKind(actionKind)) return null;
  const semantic = characterActionAnimation(actionKind, facing);
  if (bodyOnly) {
    return asset.metadata.animations[semantic] === undefined
      ? null
      : { asset, animation: semantic, toolAnimation: semantic, drawTool: false };
  }
  if (actionKind === "swing_axe") {
    const toolAnimation = axeAnimationForDirection(facing);
    return asset.metadata.animations[toolAnimation] === undefined
      ? null
      : { asset, animation: semantic, toolAnimation };
  }
  if (asset.metadata.animations[semantic] !== undefined) {
    return { asset, animation: semantic, toolAnimation: semantic };
  }
  return null;
}

/** Closed until the explicit admission to a Delve succeeds. */
export function drawHearthDescentDoor(context:CanvasRenderingContext2D,art:OverworldArt,
  x:number,y:number,cameraX:number,cameraY:number,zoom:number):void{
  drawAnchored(context,art.hearthDescentDoor,'base',0,x,y,cameraX,cameraY,zoom);
}

/** Southern lobby exit is a recessed front-facing cave opening, not a rotated run door. */
export function drawHearthOutsideDoor(context:CanvasRenderingContext2D,art:OverworldArt,
  x:number,y:number,cameraX:number,cameraY:number,zoom:number):void{
  drawAnchored(context,art.rogueCaveDoorway,'base',2,x,y,cameraX,cameraY,zoom);
}

