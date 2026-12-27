import type { ContentRegistry } from './content/registry.js';
import { placeAreas } from './content/place-definition.js';
import { TILE_SIZE_FIXED } from './state.js';

/** These benches formerly taught their best work to everyone. Keep it for existing makers. */
export const FORMER_BENCH_RECIPES = [
  'bulwark_boots',
  'bulwark_fists',
  'bulwark_helm',
  'bulwark_legs',
  'bulwark_plate',
  'cinder_crossbow',
  'cinder_great_sword',
  'cinder_hammer',
  'cinder_mace',
  'crown',
  'crystal_cuirass',
  'crystal_gauntlets',
  'crystal_greaves',
  'crystal_helm',
  'crystal_sabatons',
  'dune_hauberk',
  'fang_daggers',
  'feathered_spear',
  'flamberge',
  'gold_goblet',
  'house_signet',
  'ram_hammer',
  'ruby_ring',
  'sapphire_brooch',
  'scaled_axe',
  'scaled_buckler',
  'scaled_halberd',
  'silver_branch_light',
  'silver_buckler',
  'silver_knife_belt',
  'silver_teapot',
  'storm_glass_daggers',
  'storm_glass_knife_belt',
  'storm_glass_rapier',
  'storm_glass_spear',
  'storm_glass_sword',
  'war_bill',
  'watch',
  'winged_axe',
  'winged_mace',
];

/** A skill teaches these patterns permanently on the first rank. */
export const SKILL_PATTERNS: Readonly<Record<string, readonly string[]>> = {
  sail_trim: ['broad_rudder', 'storm_sail'],
  leather_patterns: ['braided_whip', 'ranger_coat'],
  tailor_silkcraft: ['crystal_mantle', 'long_robe'],
  jewel_goldsmith: ['gold_goblet', 'house_signet'],
  wood_bowyer: ['bow_vine', 'long_yew_bow'],
  wood_joinery: ['mantel_clock', 'painted_shield'],
  wood_staffwright: ['serpent_staff', 'staff_ringed'],
  smith_weaponsmith: ['flamberge', 'ram_hammer'],
  smith_armoursmith: ['bulwark_boots', 'bulwark_fists'],
  greenhouse_charter: ['greenhouse'],
  herd_keeper: ['barn', 'silo'],
  ind_cooper: ['fermentation_cask', 'fruit_press'],
};

export const TROPHIES: Readonly<Record<string, string>> = {
  rime_stag: 'furniture_trophy_antlers', crystal_wyrm: 'furniture_trophy_crystal_lamp',
  walking_ruin: 'furniture_trophy_gate_bell', parasol_queen: 'furniture_trophy_parasol',
  river_giant: 'furniture_trophy_river_heart', storm_bird: 'furniture_trophy_storm_rod',
};

export const CARRIERS: Readonly<Record<string, readonly string[]>> = {
  road: ['road_archer', 'road_smoker', 'road_spearhand', 'road_swordhand', 'road_captain'],
  wreck: ['wreck_crossbow', 'wreck_cutlass', 'wreck_hookhand', 'wreck_mender', 'wreck_mistress'],
  fire: ['cowling_pyromancer', 'ember_cowling'],
  dead: ['rogue_skeleton', 'bandaged_dead', 'shade', 'frost_shambler'],
};

export const DELVE_NAMES: Readonly<Record<string, string>> = {
  caps: 'the caps', cave: 'the cave', drowned: 'the drowned halls', dungeon: 'the dungeon',
  ice: 'the ice', roots: 'the roots', sands: 'the sands', volcanic: 'the fire',
};

export const LANDMARK_PATTERNS: Readonly<Record<string, string>> = {
  shore_wreck: 'small_sea_painting',
  shore_tower: 'silver_knife_belt',
  shore_beacon_cove: 'staff_brazier',
  shore_reed_lake: 'feathered_spear',
  shore_hazel: 'bow_vine',
  shore_boar_downs: 'ram_hammer',
  shore_edge: 'dune_hauberk',
  shore_tin_downs: 'war_bill',
  wood_hollow: 'star_mantle',
  wood_needle_lake: 'star_robe',
  wood_pits: 'cinder_shield',
  wood_span: 'leaf_cloak',
  wood_antler: 'ranger_coat',
  wood_roots: 'long_yew_bow',
  wood_ford: 'scaled_great_axe',
  moor_ring: 'orb_moon',
  moor_tarn: 'moon_silver_bow',
  moor_crags: 'silver_buckler',
  moor_eyrie: 'winged_axe',
  moor_barrows: 'moon_silver_dagger',
  moor_heather: 'raven_cape',
  half_buried_stone: 'scaled_whip',
  moss_stone: 'serpent_staff',
};

export type FindTime = 'night' | 'after rain' | 'any';
interface Landmark {
  readonly spaceId: number; readonly x: number; readonly y: number;
  readonly recipe: string; readonly name: string; readonly when: FindTime;
}
const landmarks = new WeakMap<ContentRegistry, readonly Landmark[]>();
/** Only places and spaces loaded together can offer a drawing or appear in a hint. */
export function drawingPlaces(registry: ContentRegistry): readonly Landmark[] {
  const cached = landmarks.get(registry);
  if (cached) return cached;
  const area = placeAreas(registry), places = Object.entries(LANDMARK_PATTERNS).flatMap(([key, recipe]): Landmark[] => {
    const id = 'place:' + key, place = registry.places.get(id), at = area(id);
    if (!place || place.retired || !at || registry.spaces.get(place.space)?.retired) return [];
    return [{ ...at, recipe, name: place.name, when: key === 'moor_crags' ? 'after rain' : ['wood_needle_lake', 'moor_tarn'].includes(key) ? 'night' : 'any' }];
  });
  landmarks.set(registry, places);
  return places;
}

/** The mark of a place is a walkable tile, even when the whole wood has its name. */
export function drawingNearby(registry: ContentRegistry, at: { spaceId: number; x: number; y: number }) {
  return drawingPlaces(registry).find(({ spaceId, x, y }) => spaceId === at.spaceId && (x - at.x) ** 2 + (y - at.y) ** 2 <= (2 * TILE_SIZE_FIXED) ** 2);
}

/** A test arena or an enemy definition alone is no place to earn a trophy. */
export function trophyEncounters(registry: ContentRegistry, enemy: string) {
  const north = registry.spaces.get('space:northern_lands');
  if (!north || north.retired) return [];
  return [...registry.encounters.values()].filter(camp => !camp.retired && camp.spaceId === north.spaceId
    && camp.members.some(member => member.enemy === 'enemy:' + enemy));
}
