/** Recipes that nobody can learn yet (BUG-262). The test beside `recipe-ways.ts` holds that this list only gets shorter:
 * a recipe that got a way leaves it, and a new recipe never comes in. They can still be made by whoever lays the pattern. */
export const RECIPES_WITHOUT_A_WAY: readonly string[] = [
  // No trade, common
  'aether_primer', 'anglers_notebook', 'bellows', 'candle', 'climbing_rope', 'compost', 'dough', 'field_map', 'flour', 'growers_notebook', 'hay',
  'rope', 'rye_flour', 'sea_chart', 'stone_foundation', 'timber_frame', 'unpack_brick_crate', 'unpack_flour_sack', 'unpack_plank_crate',
  // No trade, uncommon
  'farmhand_hut', 'fishing_smack', 'mail_cutter', 'shed', 'storm_sail', 'trading_ketch',
  // No trade, rare
  'blue_vase', 'crystal_decanter', 'greenhouse',
  // No trade, epic
  'furniture_trophy_antlers', 'furniture_trophy_crystal_lamp', 'furniture_trophy_gate_bell', 'furniture_trophy_parasol',
  'furniture_trophy_river_heart', 'furniture_trophy_storm_rod',
  // Leather, uncommon
  'red_ledger', 'spell_book',
  // Leather, rare
  'braided_whip',
  // Leather, epic
  'scaled_whip',
  // Tailoring, uncommon
  'field_basket', 'silk_thread',
  // Tailoring, epic
  'raven_robe', 'star_robe',
  // Woodwork, rare
  'painted_shield', 'serpent_staff',
  // Woodwork, epic
  'jewel_box', 'moon_silver_bow', 'moon_silver_staff', 'scaled_bow',
  // Jewels, uncommon
  'smoked_glass',
  // Jewels, epic
  'pearl_string', 'staff_star',
];
