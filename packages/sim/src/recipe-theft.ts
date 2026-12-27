/** Each surface has one paper every third real day. Qualities alternate on that surface. */
export const TOWN_PATTERNS: Readonly<Record<string, { day: number; period: number; recipes: readonly string[] }>> = {
  paper_stable_uncommon: { day: 0, period: 6, recipes: [
    'archer_gloves', 'dance_shoes', 'fat_purse', 'fur_mitts', 'lace_boots',
    'quiver_bolts', 'ranger_boots', 'ranger_leggings', 'red_ledger', 'satchel',
    'snow_boots', 'spell_book', 'travellers_pack', 'tricorn',
  ] },
  paper_stable_rare: { day: 3, period: 6, recipes: [
    'braided_whip', 'fur_parka', 'wolf_pelt',
  ] },
  paper_store_rare: { day: 1, period: 9, recipes: [
    'barn', 'silo',
  ] },
  paper_store_common: { day: 4, period: 9, recipes: [
    'beehive', 'farm_sign', 'fence_gate', 'furniture_square_canopy_bed',
    'furniture_square_long_dining_table', 'furniture_square_tart_counter',
    'furniture_store_baskets', 'furniture_store_long_goods', 'furniture_store_shelf_dry',
    'furniture_yard_flowers', 'furniture_yard_hay', 'furniture_yard_tomatoes',
  ] },
  paper_store_uncommon: { day: 7, period: 9, recipes: [
    'coop', 'shed',
  ] },
  paper_joiner_uncommon: { day: 2, period: 9, recipes: [
    'boat', 'bow_horn', 'dray_frame', 'fishing_smack', 'orchard_sloop',
    'oval_portrait', 'pedlar_cart_frame', 'staff_ringed', 'trading_ketch',
  ] },
  paper_joiner_rare: { day: 5, period: 9, recipes: [
    'bow_vine', 'mantel_clock', 'painted_shield', 'rider_bow', 'serpent_staff',
    'staff_brazier', 'staff_winged',
  ] },
  paper_joiner_common: { day: 8, period: 9, recipes: [
    'furniture_camp_bed', 'furniture_camp_cupboard', 'furniture_camp_pole',
    'furniture_camp_writing_table', 'furniture_joiner_chair_making', 'furniture_joiner_timber_rack',
    'furniture_ropewalk_bobbins', 'furniture_ropewalk_counter', 'furniture_ropewalk_knot_board',
    'furniture_ropewalk_trestle', 'furniture_wood_lodge_basket', 'furniture_wood_lodge_bows',
    'furniture_wood_lodge_hearth', 'furniture_wood_lodge_long_table',
    'furniture_wood_lodge_pelt_rug', 'furniture_wood_lodge_snowshoes',
    'furniture_wood_lodge_stool_pale', 'furniture_wood_lodge_table_lamp',
    'furniture_wood_lodge_trunk', 'furniture_wood_lodge_workbench',
  ] },
  paper_forge_rare: { day: 0, period: 6, recipes: [
    'bulwark_boots', 'bulwark_helm', 'crystal_gauntlets', 'crystal_helm',
    'dune_hauberk', 'fang_daggers', 'flamberge', 'silver_knife_belt',
    'war_bill', 'winged_mace',
  ] },
  paper_forge_common: { day: 3, period: 6, recipes: [
    'furniture_smithy_anvil', 'furniture_smithy_forge', 'furniture_smithy_tool_wall',
  ] },
  paper_archive_rare: { day: 1, period: 9, recipes: [
    'crown', 'gold_goblet', 'hearth_harvest_pendant', 'orb_moon', 'silver_branch_light',
    'staff_crystal', 'wand_star', 'watch',
  ] },
  paper_archive_common: { day: 4, period: 9, recipes: [
    'furniture_school_bridge_table', 'furniture_school_height_marks',
    'furniture_school_master_writing_table', 'furniture_school_pupil_writing_table',
    'furniture_school_stool',
  ] },
  paper_archive_uncommon: { day: 7, period: 9, recipes: [
    'orb_ember', 'smoked_glass', 'wand_crystal',
  ] },
  paper_cloth_rare: { day: 2, period: 6, recipes: [
    'crystal_mantle', 'feast_dress', 'long_robe', 'raven_boots', 'raven_gloves',
    'raven_wraps', 'star_hat', 'star_slippers',
  ] },
  paper_cloth_uncommon: { day: 5, period: 6, recipes: [
    'feast_shawl', 'field_basket', 'greatcoat', 'knit_jumper', 'lace_gloves',
    'long_scarf', 'sand_cloak', 'sirwal', 'summer_dress', 'wizard_hat',
  ] },
  paper_plans_common: { day: 0, period: 3, recipes: [
    'furniture_loom_counter', 'furniture_loom_upholstery', 'furniture_rustic_bed',
    'furniture_rustic_chair', 'furniture_rustic_chair_right', 'furniture_rustic_climbing_ivy',
    'furniture_rustic_dining_table', 'furniture_rustic_guitar', 'furniture_rustic_hearth',
    'furniture_rustic_kitchen_counter', 'furniture_rustic_low_sideboard',
    'furniture_rustic_pan_rack', 'furniture_rustic_potted_cactus', 'furniture_rustic_potted_snake_plant',
    'furniture_rustic_round_clock', 'furniture_rustic_stool', 'furniture_rustic_table_cheese',
    'furniture_rustic_table_mug', 'furniture_rustic_writing_table', 'furniture_townhouse_bed',
    'furniture_townhouse_cabinet', 'furniture_townhouse_floor_lamp', 'furniture_townhouse_green_armchair_left',
    'furniture_townhouse_green_loveseat', 'furniture_townhouse_green_stool',
    'furniture_townhouse_longcase_clock', 'furniture_townhouse_patterned_rug',
    'furniture_townhouse_potted_salvia', 'furniture_townhouse_red_armchair_left',
    'furniture_townhouse_red_counter', 'furniture_townhouse_red_rug',
    'furniture_townhouse_side_table', 'furniture_townhouse_table_candle',
    'furniture_townhouse_table_pot', 'furniture_townhouse_towel_rail',
    'furniture_townhouse_washstand',
  ] },
  paper_kitchen_common: { day: 1, period: 3, recipes: [
    'furniture_bakery_flour_chute', 'furniture_bakery_paper_gulls', 'furniture_bakery_window',
    'furniture_inn_bed', 'furniture_inn_clock', 'furniture_inn_hearth',
    'furniture_inn_willow_lantern', 'orchard_tea', 'valerian_tea',
  ] },
  paper_home_common: { day: 2, period: 6, recipes: [
    'furniture_cottage_berth_shells_bed', 'furniture_cottage_graft_bench',
    'furniture_cottage_net_frame', 'furniture_farm_bed', 'furniture_farm_churns',
    'furniture_farm_dining_table', 'furniture_farm_pegs', 'furniture_home_berry_bed',
    'furniture_home_gull_bed', 'furniture_home_leaf_double_right_bed',
    'furniture_home_star_double_right_bed', 'furniture_home_waves_double_right_bed',
    'furniture_river_herb_beam', 'furniture_river_packed_bag', 'furniture_river_tea_dining_table',
    'furniture_shore_dining_table', 'furniture_shore_oilskin', 'furniture_shore_stool',
    'furniture_tide_dinghy_bed', 'furniture_tide_gull_window', 'furniture_tide_thwart_bench',
    'garden_bench_side', 'garden_low_wall', 'garden_rose_arch_red', 'garden_urn',
    'hedge', 'old_stone_wall',
  ] },
  paper_home_uncommon: { day: 5, period: 6, recipes: [
    'sleeping_cloth',
  ] },
};

export function paperPresent(id: string, day: number): boolean {
  const pool = TOWN_PATTERNS[id];
  return !pool || day % pool.period === pool.day;
}
