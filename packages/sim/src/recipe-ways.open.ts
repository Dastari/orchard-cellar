/** Recipes that nobody can learn yet (BUG-262). The test beside `recipe-ways.ts` holds that this list only gets shorter:
 * a recipe that got a way leaves it, and a new recipe never comes in. They can still be made by whoever lays the pattern. */
export const RECIPES_WITHOUT_A_WAY: readonly string[] = [
  'crystal_decanter',
  'greenhouse',
  'furniture_trophy_antlers',
  'furniture_trophy_crystal_lamp',
  'furniture_trophy_gate_bell',
  'furniture_trophy_parasol',
  'furniture_trophy_river_heart',
  'furniture_trophy_storm_rod',
  'scaled_whip',
  'raven_robe',
  'star_robe',
  'jewel_box',
  'moon_silver_bow',
  'moon_silver_staff',
  'scaled_bow',
  'pearl_string',
  'staff_star',
];
