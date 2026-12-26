/** Recipes that nobody can learn yet (BUG-262). The test beside `recipe-ways.ts` holds that this list only gets shorter:
 * a recipe that got a way leaves it, and a new recipe never comes in. They can still be made by whoever lays the pattern. */
export const RECIPES_WITHOUT_A_WAY: readonly string[] = [
  // No trade, common
  'aether_primer', 'anglers_notebook', 'anvil', 'apprentice_bookbinders_press', 'beehive', 'bellows', 'bookbinders_bench', 'bow', 'bread_oven',
  'candle', 'cauldron', 'climbing_rope', 'compost', 'crucible', 'crusher', 'crystal_bed', 'dough', 'dye_vats', 'farm_sign', 'field_map',
  'fleshing_beam', 'flour', 'forge_hearth', 'growers_notebook', 'hand_loom', 'hay', 'jewellers_bench', 'joiners_bench', 'mixing_tub', 'ore_mortar',
  'pruning_shears', 'quench_trough', 'quern', 'rope', 'rye_flour', 'saddlers_bench', 'sawbench', 'sawmill', 'sea_chart', 'sheep_shears', 'sieve',
  'spinning_wheel', 'steam_box', 'stone_foundation', 'stone_sword', 'sword', 'tailors_table', 'tanning_vat', 'timber_frame', 'treadle_lathe',
  'unpack_apple_crate', 'unpack_brick_crate', 'unpack_flour_sack', 'unpack_plank_crate', 'valerian_tea', 'wisp_scroll', 'wooden_sword',
  // No trade, uncommon
  'broad_rudder', 'coop', 'farmhand_hut', 'fishing_smack', 'mail_cutter', 'memory_stone', 'orchard_sloop', 'shed', 'storm_sail', 'trading_ketch',
  // No trade, rare
  'barn', 'blue_vase', 'crystal_decanter', 'greenhouse', 'silo',
  // No trade, epic
  'furniture_trophy_antlers', 'furniture_trophy_crystal_lamp', 'furniture_trophy_gate_bell', 'furniture_trophy_parasol',
  'furniture_trophy_river_heart', 'furniture_trophy_storm_rod',
  // Leather, uncommon
  'archer_gloves', 'curled_boots', 'dance_shoes', 'fat_purse', 'fur_hood', 'fur_mitts', 'hide_trousers', 'lace_boots', 'oil_gloves', 'quiver_bolts',
  'ranger_boots', 'ranger_hood', 'ranger_leggings', 'red_ledger', 'reed_pack', 'riding_boots', 'satchel', 'snow_boots', 'spell_book', 'swamp_waders',
  'tool_belt', 'travellers_pack', 'tricorn', 'wader_boots',
  // Leather, rare
  'braided_whip', 'fur_parka', 'ranger_coat', 'wolf_pelt',
  // Leather, epic
  'scaled_whip',
  // Tailoring, uncommon
  'feast_shawl', 'felt_hat', 'field_basket', 'greatcoat', 'hooded_cloak', 'knit_jumper', 'knit_mittens', 'lace_gloves', 'layered_skirt',
  'long_scarf', 'plumed_beret', 'sand_cloak', 'shawl_blouse', 'silk_thread', 'sirwal', 'souwester', 'summer_dress', 'sun_bonnet', 'wizard_hat',
  // Tailoring, rare
  'crystal_mantle', 'feast_coat', 'feast_dress', 'leaf_cloak', 'long_robe', 'oilskin_coat', 'raven_boots', 'raven_cape', 'raven_gloves',
  'raven_hood', 'raven_wraps', 'star_gloves', 'star_hat', 'star_mantle', 'star_slippers', 'star_trousers',
  // Tailoring, epic
  'raven_robe', 'star_robe', 'war_cape',
  // Woodwork, uncommon
  'bow_horn', 'crossbow_heavy', 'dray_frame', 'farm_cart_frame', 'oval_portrait', 'pedlar_cart_frame', 'ship_in_a_bottle', 'staff_ringed',
  // Woodwork, rare
  'bow_vine', 'long_yew_bow', 'mantel_clock', 'painted_shield', 'rider_bow', 'serpent_staff', 'small_sea_painting', 'staff_brazier', 'staff_storm',
  'staff_winged',
  // Woodwork, epic
  'jewel_box', 'moon_silver_bow', 'moon_silver_staff', 'scaled_bow',
  // Jewels, uncommon
  'furniture_delve_amber_lamp', 'orb_ember', 'smoked_glass', 'staff_orb', 'wand_crystal', 'wand_ember',
  // Jewels, rare
  'orb_moon', 'orb_storm', 'staff_crystal', 'wand_moon', 'wand_star',
  // Jewels, epic
  'pearl_string', 'staff_star',
];
