/** Where every skill stands on its painted road (approved 2026-12-23, art px: 1 = half a logical pixel at UI scale 2).
 * `columns` are the strips of the levels: [level, from x, to x]. `at` is the middle of a plate and the side of its name (above `t` or below `b`).
 * `bend` says how a link curves: 0 even, 1 turns early, 2 late, 3 at both ends, 4 in the middle. A skill that has no place here still shows: see
 * `placeSkillRoad`. `roads.test.ts` proves that nothing touches and that every link is in the skill data. */
export interface SkillRoadPlaces {
  readonly track: string; readonly lanes: readonly string[]; /** The painted land, when it is not the road's own. */ readonly land?: string;
  /** The strips stand for spans of levels: a skill stands in the strip that begins at or before its own. */ readonly spans?: true; readonly small: boolean; readonly width: number; readonly height: number;
  readonly columns: readonly (readonly [level: number, from: number, to: number])[];
  readonly at: Readonly<Record<string, readonly [x: number, y: number, side: 't' | 'b']>>;
  readonly bend: Readonly<Record<string, 0 | 1 | 2 | 3 | 4>>;
}
export const SKILL_ROAD_PLACES = {
  combat: { track: 'combat', lanes: ['bow', 'blade', 'guard'], small: false, width: 1180, height: 410,
    columns: [[1, 124, 232], [3, 232, 384], [4, 384, 489], [5, 489, 617], [6, 617, 723], [9, 723, 850], [10, 850, 1015], [15, 1015, 1180]],
    at: {
      combat_root: [61, 206, 't'], archery_basics: [140, 325, 'b'], blade_training: [134, 101, 't'], battle_conditioning: [200, 220, 'b'],
      steady_draw: [290, 350, 'b'], critical_eye: [412, 317, 'b'], quick_recovery: [366, 147, 't'], power_swing: [515, 88, 't'], weapon_arts: [321, 275, 't'],
      shield_discipline: [521, 242, 't'], battle_hardened: [689, 162, 'b'], piercing_shot: [832, 353, 't'], multishot: [995, 214, 'b'],
      blade_dancer: [862, 108, 'b'], perfect_volley: [1116, 325, 'b'], hunters_stride: [602, 278, 'b'], soft_step: [263, 172, 't'],
    },
    bend: {
      'archery_basics|combat_root': 2, 'blade_training|combat_root': 2, 'battle_conditioning|combat_root': 3,
      'archery_basics|steady_draw': 2, 'archery_basics|critical_eye': 1, 'blade_training|quick_recovery': 2,
      'blade_training|power_swing': 1, 'battle_conditioning|shield_discipline': 4, 'battle_conditioning|battle_hardened': 1, 'battle_conditioning|weapon_arts': 0,
      'piercing_shot|steady_draw': 2, 'critical_eye|multishot': 2, 'blade_dancer|power_swing': 3, 'battle_hardened|blade_dancer': 0,
      'multishot|perfect_volley': 2, 'critical_eye|hunters_stride': 2, 'battle_conditioning|soft_step': 2,
    } },
  elements: { track: 'magic', lanes: ['fire', 'storm', 'rain'], land: 'magic', spans: true, small: true, width: 1180, height: 410,
    columns: [[1, 100, 204], [3, 204, 420], [7, 420, 622], [12, 622, 806], [16, 806, 906], [20, 906, 1006], [24, 1006, 1180]],
    at: {
      magic_root: [54, 206, 'b'], magic_fire_mastery: [150, 64, 'b'], magic_fire_refund: [252, 64, 'b'], magic_fire_kindle: [356, 120, 'b'],
      magic_fire_tempo: [470, 64, 'b'], magic_fire_recovery: [676, 64, 'b'], magic_storm_spark: [500, 158, 'b'],
      magic_storm_focused_mind: [584, 158, 'b'], magic_rain_mastery: [150, 252, 'b'], magic_rain_refund: [252, 252, 'b'],
      magic_rain_tempo: [470, 252, 'b'], magic_rain_recovery: [676, 252, 'b'], magic_rain_green_hands: [956, 252, 'b'],
      magic_rain_quicken: [356, 346, 'b'], magic_rain_frost_shard: [500, 346, 'b'], magic_rain_root_snare: [712, 346, 'b'],
      magic_fire_flame_burst: [856, 64, 'b'], magic_fire_flame_wall: [1134, 74, 'b'], magic_fire_ember_storm: [1044, 108, 'b'],
      magic_storm_thunderclap: [856, 158, 'b'], magic_storm_chain_lightning: [956, 158, 'b'], magic_storm_thunderhead: [1130, 218, 'b'],
      magic_storm_charge: [766, 117, 't'], magic_rain_harvest_moon: [1112, 342, 't'], magic_rain_ice_path: [872, 346, 'b'],
    },
    bend: { 'magic_root|magic_storm_spark': 2 } },
  lightways: { track: 'magic', lanes: ['wisp', 'ways'], land: 'magic', spans: true, small: true, width: 1180, height: 410,
    columns: [[1, 110, 230], [3, 230, 450], [6, 450, 670], [12, 670, 900], [20, 900, 1050], [30, 1050, 1180]],
    at: {
      magic_root: [56, 206, 'b'], magic_wisp_mastery: [170, 76, 'b'], magic_wisp_refund: [280, 76, 'b'], magic_wisp_tempo: [540, 76, 'b'],
      magic_wisp_recovery: [730, 76, 'b'], magic_wisp_mend: [350, 190, 'b'], magic_wisp_deep_well: [420, 190, 'b'], magic_wisp_ward: [600, 190, 'b'], magic_wisp_daybreak: [970, 190, 'b'],
      magic_ways_hearth: [490, 316, 'b'], magic_ways_mark: [740, 246, 'b'], magic_ways_blink: [840, 316, 'b'], magic_ways_portal: [1110, 316, 'b'],
    },
    bend: {} },
  fields: { track: 'farming', lanes: ['farming'], small: true, width: 1180, height: 410,
    columns: [[1, 112, 259], [3, 259, 406], [4, 406, 555], [5, 555, 705], [6, 705, 854], [10, 854, 1003], [15, 1003, 1180]],
    at: {
      farming_root: [56, 205, 'b'], green_thumb: [227, 356, 'b'], tender_hand: [227, 152, 'b'], farmcraft: [173, 70, 't'],
      seed_saver: [306, 315, 't'], bountiful_harvest: [477, 354, 'b'], soil_whisperer: [534, 176, 'b'], grafting: [845, 120, 'b'],
      barreling: [624, 72, 't'], sprinkler_engineering: [874, 282, 'b'], greenhouse_charter: [974, 98, 'b'], master_grower: [995, 221, 't'],
      harvest_festival: [1103, 235, 'b'], orchard_seed_saver: [334, 201, 'b'],
    },
    bend: {
      'farmcraft|farming_root': 4, 'green_thumb|seed_saver': 4, 'green_thumb|orchard_seed_saver': 1, 'farmcraft|tender_hand': 4,
      'barreling|farmcraft': 4, 'bountiful_harvest|sprinkler_engineering': 4, 'master_grower|soil_whisperer': 4,
      'grafting|greenhouse_charter': 4, 'barreling|greenhouse_charter': 4, 'harvest_festival|sprinkler_engineering': 4,
      'greenhouse_charter|harvest_festival': 2, 'harvest_festival|master_grower': 1,
    } },
  woods: { track: 'farming', lanes: ['woodcutting', 'fishing'], small: false, width: 1180, height: 410,
    columns: [[1, 124, 364], [4, 364, 603], [6, 603, 871], [9, 871, 1180]],
    at: {
      farming_root: [62, 205, 'b'], fishing_endurance: [277, 204, 'b'], seasoned_angler: [568, 221, 't'], master_angler: [1077, 208, 't'],
      woodcutting_endurance: [211, 117, 't'], timber_sense: [465, 109, 'b'], master_forester: [938, 128, 't'],
      fishing_mapping: [648, 271, 'b'],
    },
    bend: {
      'farming_root|woodcutting_endurance': 4, 'fishing_mapping|seasoned_angler': 2, 'timber_sense|woodcutting_endurance': 3,
      'master_forester|timber_sense': 2,
    } },
  animals: { track: 'farming', lanes: ['animal_husbandry'], small: false, width: 1180, height: 410,
    columns: [[1, 124, 296], [4, 296, 496], [5, 496, 696], [8, 696, 938], [12, 938, 1180]],
    at: {
      farming_root: [62, 205, 'b'], animal_bond: [264, 199, 't'], stable_hand: [450, 163, 't'], animal_friend: [863, 162, 't'],
      herd_keeper: [1005, 164, 'b'], beekeeping: [559, 241, 'b'], hive_keeper: [763, 240, 'b'],
    },
    bend: {} },
  mine: { track: 'farming', lanes: ['mining'], small: false, width: 1180, height: 410,
    columns: [[1, 124, 284], [5, 284, 443], [6, 443, 603], [9, 603, 791], [10, 791, 950], [12, 950, 1180]],
    at: {
      farming_root: [62, 205, 'b'], mining_endurance: [198, 168, 't'], prospector: [398, 162, 't'], efficient_strikes: [556, 215, 't'],
      ore_dressing: [480, 279, 'b'], rockhound: [629, 338, 'b'], mother_lode: [1030, 267, 'b'], ore_sense: [507, 123, 't'],
      deep_ore_sense: [705, 138, 't'], ore_identification: [859, 91, 'b'], ore_mapping: [1053, 121, 'b'],
    },
    bend: {
      'farming_root|mining_endurance': 1, 'efficient_strikes|prospector': 3, 'ore_dressing|prospector': 4, 'ore_sense|prospector': 2,
      'efficient_strikes|mother_lode': 2, 'ore_dressing|rockhound': 2, 'mother_lode|rockhound': 3, 'ore_identification|ore_mapping': 3,
    } },
  way: { track: 'explorer', lanes: ['way'], small: true, width: 1180, height: 410,
    columns: [[1, 112, 260], [3, 260, 407], [4, 407, 555], [5, 555, 705], [7, 705, 853], [8, 853, 1002], [10, 1002, 1180]],
    at: {
      explorer_root: [56, 205, 'b'], trailblazer: [240, 121, 'b'], measured_stride: [137, 356, 'b'], keen_senses: [189, 247, 't'],
      pathfinder: [335, 187, 'b'], surefooted: [545, 68, 'b'], cliff_climber: [842, 77, 't'], second_wind: [391, 371, 't'],
      night_eyes: [304, 317, 't'], cave_whisperer: [625, 310, 't'], field_notes: [514, 247, 't'], steeplechase: [920, 123, 't'],
      horizon_chaser: [1045, 344, 'b'], cartographer: [1125, 222, 't'], deep_pockets: [994, 173, 'b'],
      horsemanship: [1038, 72, 't'],
    },
    bend: {
      'explorer_root|measured_stride': 2, 'pathfinder|trailblazer': 4, 'surefooted|trailblazer': 2, 'measured_stride|second_wind': 1,
      'field_notes|keen_senses': 2, 'horizon_chaser|pathfinder': 2, 'cliff_climber|steeplechase': 3, 'horizon_chaser|second_wind': 1,
      'cave_whisperer|night_eyes': 2, 'cartographer|cave_whisperer': 2, 'deep_pockets|field_notes': 2, 'deep_pockets|steeplechase': 1,
      'cartographer|horizon_chaser': 1,
    } },
  sailing: { track: 'explorer', lanes: ['sailing'], small: false, width: 1180, height: 410,
    columns: [[4, 124, 233], [6, 233, 343], [8, 343, 480], [10, 480, 589], [12, 589, 726], [15, 726, 864], [18, 864, 1001], [24, 1001, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], sail_legs: [176, 111, 't'], sail_trim: [333, 101, 't'], sail_caulker: [300, 199, 'b'],
      sail_pilot: [438, 352, 't'], sail_stowage: [432, 208, 'b'], sail_lantern: [556, 338, 'b'], sail_headwind: [614, 121, 't'],
      sail_paddle: [854, 198, 't'], sail_storm: [742, 97, 'b'], sail_deep: [969, 311, 't'], sail_captain: [1087, 141, 't'],
    },
    bend: {
      'explorer_root|sail_legs': 2, 'sail_legs|sail_trim': 4, 'sail_caulker|sail_legs': 1, 'sail_legs|sail_pilot': 1,
      'sail_headwind|sail_trim': 1, 'sail_deep|sail_lantern': 2, 'sail_headwind|sail_storm': 1, 'sail_deep|sail_paddle': 1,
      'sail_captain|sail_storm': 4, 'sail_captain|sail_deep': 2,
    } },
  smithing: { track: 'explorer', lanes: ['smithing'], land: 'way', small: false, width: 1180, height: 410,
    columns: [[1, 124, 290], [5, 290, 440], [10, 440, 610], [15, 610, 770], [20, 770, 940], [30, 940, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], smith_forgehand: [207, 205, 'b'], smith_alloying: [365, 120, 't'], smith_nailsmith: [365, 300, 'b'],
      smith_weaponsmith: [525, 92, 't'], smith_armoursmith: [525, 205, 'b'], smith_thrifty_forge: [690, 310, 'b'], smith_tempering: [855, 140, 't'],
      smith_masterwork: [1060, 205, 'b'],
    },
    bend: {
    } },
  leather: { track: 'explorer', lanes: ['leather'], land: 'way', small: false, width: 1180, height: 410,
    columns: [[1, 124, 300], [5, 300, 470], [8, 470, 640], [12, 640, 810], [15, 810, 985], [25, 985, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], leather_tanner: [212, 205, 'b'], leather_supple_hides: [385, 104, 't'], leather_patterns: [555, 300, 'b'],
      leather_sure_stitch: [725, 112, 't'], leather_quiver_satchel: [897, 316, 'b'], leather_nothing_wasted: [1082, 205, 'b'],
    },
    bend: {
      'explorer_root|leather_tanner': 4, 'leather_supple_hides|leather_tanner': 2, 'leather_patterns|leather_tanner': 1, 'leather_supple_hides|leather_sure_stitch': 4,
      'leather_patterns|leather_sure_stitch': 2, 'leather_patterns|leather_quiver_satchel': 4, 'leather_nothing_wasted|leather_sure_stitch': 1, 'leather_nothing_wasted|leather_quiver_satchel': 1,
    } },
  tailor: { track: 'explorer', lanes: ['tailor'], land: 'way', small: false, width: 1180, height: 410,
    columns: [[1, 124, 300], [5, 300, 470], [8, 470, 640], [12, 640, 810], [20, 810, 985], [35, 985, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], tailor_spinner: [212, 205, 'b'], tailor_weaver: [385, 104, 't'], tailor_careful_cut: [555, 300, 'b'],
      tailor_nimble_fingers: [725, 205, 'b'], tailor_silkcraft: [897, 104, 't'], tailor_fine_strings: [897, 316, 'b'], tailor_master_weaver: [1082, 180, 'b'],
    },
    bend: {
    } },
  wood: { track: 'explorer', lanes: ['wood'], land: 'way', small: false, width: 1180, height: 410,
    columns: [[1, 124, 300], [5, 300, 470], [10, 470, 640], [12, 640, 810], [15, 810, 985], [25, 985, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], wood_carpenter: [212, 205, 'b'], wood_bowyer: [385, 110, 't'], wood_joinery: [555, 296, 'b'],
      wood_builder: [725, 296, 'b'], wood_staffwright: [897, 118, 't'], wood_fine_grain: [1082, 205, 'b'],
    },
    bend: {
    } },
  jewel: { track: 'explorer', lanes: ['jewel'], land: 'way', small: false, width: 1180, height: 410,
    columns: [[1, 124, 300], [5, 300, 470], [8, 470, 640], [12, 640, 810], [15, 810, 985], [30, 985, 1180]],
    at: {
      explorer_root: [62, 205, 'b'], jewel_lapidary: [212, 205, 'b'], jewel_wirework: [385, 104, 't'], jewel_settings: [555, 300, 'b'],
      jewel_goldsmith: [725, 150, 't'], jewel_sharp_eye: [897, 316, 'b'], jewel_brilliant_cut: [1082, 180, 'b'],
    },
    bend: {
    } },
  industry: { track: 'industry', lanes: ['works', 'rail', 'power', 'fire', 'liquids'], small: true, width: 1180, height: 410,
    columns: [[1, 112, 260], [4, 260, 380], [7, 380, 499], [10, 499, 617], [12, 617, 737], [15, 737, 885], [18, 885, 1032], [22, 1032, 1180]],
    at: {
      industry_root: [56, 205, 'b'], ind_belt: [137, 76, 't'], ind_crank: [145, 152, 'b'], ind_wind: [204, 258, 'b'],
      ind_stoker: [130, 354, 'b'], ind_eye: [266, 142, 't'], ind_bellows: [353, 355, 'b'], ind_cooper: [344, 186, 'b'],
      ind_flow: [392, 64, 'b'], ind_oil: [471, 150, 't'], ind_steam: [476, 283, 't'], ind_pour: [574, 340, 'b'],
      ind_joints: [563, 235, 't'], ind_gears: [638, 146, 't'], ind_timetable: [712, 75, 't'], ind_pattern: [858, 74, 't'],
      ind_foundry: [792, 345, 'b'], ind_night: [1018, 332, 't'], ind_still: [915, 189, 'b'], ind_engineer: [1114, 80, 'b'],
    },
    bend: {
      'ind_wind|industry_root': 1, 'ind_stoker|industry_root': 4, 'ind_belt|ind_flow': 4, 'ind_crank|ind_eye': 2, 'ind_steam|ind_wind': 3,
      'ind_cooper|ind_wind': 3, 'ind_bellows|ind_stoker': 2, 'ind_eye|ind_oil': 4, 'ind_bellows|ind_pour': 4, 'ind_cooper|ind_joints': 2,
      'ind_flow|ind_timetable': 2, 'ind_gears|ind_oil': 2, 'ind_night|ind_steam': 4, 'ind_pattern|ind_timetable': 4,
      'ind_engineer|ind_pattern': 1,
    } },
} as const satisfies Readonly<Record<string, SkillRoadPlaces>>;
export type SkillRoadId = keyof typeof SKILL_ROAD_PLACES;
