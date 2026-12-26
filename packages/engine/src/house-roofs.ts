/** Where the roofs are in the pictures of houses that are drawn as one, in native pixels: left, top, width, height. A few places on each roof are
 * enough: what has the same colours and hangs together with them is roof too (`paintWetRoof`). `within` keeps that from running on into a wall
 * of the same stone. Houses built of tiles (sim: house-set.ts) need no list, their roof tiles say it by their name. Glass houses have no roof
 * that gets dark. After a house is redrawn, look at it in the rain. */
import type { HouseRoof } from './weather-paint.js';

export const HOUSE_ROOFS: Readonly<Record<string, HouseRoof>> = {
  building_ashguard_hall: { spots: [[16, 116, 38, 14], [80, 76, 12, 20], [118, 86, 10, 20]], within: [[0, 100, 62, 38], [58, 56, 92, 62]] },
  building_cf_barn: { spots: [[30, 38, 18, 8], [84, 40, 16, 10], [20, 51, 10, 18]] },
  building_cf_coop: { spots: [[14, 51, 14, 28], [52, 51, 12, 28]] },
  building_cf_farmhand_hut: { spots: [[8, 41, 10, 14], [48, 41, 9, 14]] },
  building_cf_farmhouse: { spots: [[26, 58, 18, 28], [72, 58, 18, 40]] },
  building_cf_fisherman_hut: { spots: [[16, 32, 14, 34], [62, 32, 22, 30]] },
  building_cf_hearth_barn: { spots: [[20, 36, 10, 20], [100, 36, 10, 20], [40, 26, 14, 6]] },
  building_cf_hearth_carpenter: { spots: [[16, 30, 40, 28], [102, 40, 16, 18]] },
  building_cf_hearth_furnisher: { spots: [[16, 14, 58, 30]] },
  building_cf_hearth_garden_cottage: { spots: [[20, 36, 12, 26], [70, 40, 10, 22]] },
  building_cf_hearth_general_store: { spots: [[18, 36, 14, 20], [82, 26, 46, 30]] },
  building_cf_hearth_guild: { spots: [[18, 26, 40, 28], [112, 36, 12, 20]] },
  building_cf_hearth_inn: { spots: [[16, 26, 40, 28], [128, 26, 44, 28], [66, 26, 12, 16]] },
  building_cf_hearth_orchard_cottage: { spots: [[16, 18, 56, 32]] },
  building_cf_hearth_smith: { spots: [[22, 38, 12, 20], [78, 28, 44, 30]] },
  building_cf_shed: { spots: [[16, 34, 12, 20], [68, 34, 12, 20]] },
  building_cf_silo: { spots: [[12, 10, 24, 10]] },
  building_cf_windmill: { spots: [[18, 20, 8, 18], [40, 20, 8, 18]] },
  building_country_house: { spots: [[56, 34, 60, 40], [164, 34, 50, 50], [6, 54, 14, 18], [258, 54, 14, 18]] },
  building_country_house_rose: { spots: [[56, 34, 60, 40], [164, 34, 50, 50], [6, 54, 14, 18], [258, 54, 14, 18]] },
  building_farmers_union_hall: { spots: [[14, 40, 40, 36], [114, 40, 40, 36]] },
  building_old_stone_gatehouse: { spots: [[12, 60, 24, 56], [58, 70, 20, 50]] },
  building_star_tower: { spots: [[156, 80, 12, 46], [180, 80, 12, 46], [32, 266, 14, 22], [62, 266, 14, 22], [100, 280, 22, 16], [226, 280, 24, 10]], within: [[147, 20, 50, 75], [140, 95, 64, 36], [121, 131, 102, 30], [0, 190, 352, 150]] },
  building_village_farmhouse: { spots: [[18, 42, 12, 26], [64, 44, 12, 24]] },
  building_village_river_cottage: { spots: [[16, 16, 56, 34]] },
  building_village_river_hut: { spots: [[16, 34, 16, 26], [60, 38, 18, 24]] },
  building_willow_pole_hut: { spots: [[8, 40, 9, 12], [31, 40, 10, 12], [20, 17, 8, 12]] },
  building_willow_archive: { spots: [[36, 92, 9, 10], [83, 70, 8, 18], [6, 122, 24, 28], [102, 50, 14, 14], [57, 148, 6, 5]] },
  building_willow_bakery: { spots: [[10, 34, 20, 12], [86, 38, 14, 30]], within: [[0, 30, 95, 60]] },
  building_willow_coal_shed: { spots: [[12, 12, 68, 30]] },
  building_willow_fisher_house: { spots: [[8, 28, 30, 40], [72, 28, 14, 36]] },
  building_willow_inn: { spots: [[6, 42, 34, 30], [152, 42, 48, 28], [76, 28, 8, 14], [120, 28, 8, 14]] },
  building_willow_lighthouse: { spots: [[10, 140, 44, 24], [70, 22, 22, 10], [102, 144, 14, 8], [110, 168, 13, 10]] },
  building_willow_net_shed: { spots: [[16, 28, 12, 16], [54, 28, 12, 16]] },
  building_willow_provisions: { spots: [[16, 46, 6, 14], [86, 60, 40, 24], [60, 42, 8, 14]] },
  building_willow_river: { spots: [[48, 58, 36, 20], [16, 64, 10, 14]] },
  building_willow_ropewalk: { spots: [[72, 66, 130, 18], [16, 38, 6, 12], [44, 36, 8, 16]] },
  building_willow_school: { spots: [[32, 12, 18, 10], [14, 70, 6, 14], [74, 76, 44, 26], [50, 62, 8, 14]] },
  building_willow_smithy: { spots: [[8, 72, 6, 14], [68, 66, 64, 22], [48, 60, 8, 18]], within: [[0, 0, 50, 102], [50, 58, 94, 37]] },
  building_willow_square: { spots: [[12, 40, 8, 8], [26, 20, 8, 6], [66, 40, 3, 8]] },
  building_willow_tide: { spots: [[24, 31, 60, 14], [8, 48, 34, 12], [66, 50, 24, 16], [14, 58, 30, 4], [47, 48, 12, 5]], within: [[0, 25, 22, 37], [22, 25, 40, 40], [62, 25, 32, 44]] },
  building_willow_workshop: { spots: [[8, 40, 44, 30], [92, 54, 10, 16]] },
  building_wood_lodge: { spots: [[8, 42, 34, 36], [84, 42, 56, 36]] },
};

/** Houses in one picture with no roof that gets darker, and why. A new `building_` picture stands here or above, or its test fails. */
export const HOUSES_WITHOUT_WET_ROOF: Readonly<Record<string, string>> = {
  building_cf_cinder_tower: 'an open tower top, no roof',
  building_cf_greenhouse: 'a roof of glass',
  building_cf_hearth_greenhouse: 'a roof of glass',
  building_sunken_court: 'open to the sky; it lies in the ground',
  building_willow_brick_stack: 'a chimney',
  building_wood_lodge_lookout: 'a platform in a tree, no roof',
};
