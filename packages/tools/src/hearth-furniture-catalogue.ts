/** Reviewed base catalogue from the Astra furniture catalogue review (wiki: History/Hearth Harbour and Embers).
 * Native crop/placement review is separate; this table supplies names, economy and
 * the shaped crafting pattern (owner request 2026-09-24: logical Minecraft-style
 * shapes, one item per cell) read with HEARTH_FURNITURE_PATTERN_LEGEND. */
export const HEARTH_FURNITURE_PATTERN_LEGEND: Readonly<Record<string, string>> = {
  P: 'plank', S: 'stick', F: 'fiber', T: 'stone', i: 'iron_piece', c: 'copper_piece', U: 'sunflower',
  // Materials foundation (Craft-D2): processed inputs give the townhouse set a real tier.
  G: 'glass_pane', B: 'brick', K: 'compost', C: 'cooking_fire', L: 'linen_cloth', Y: 'wool_cloth', R: 'yarn',
  // Cosy interiors (2026-12-22): what a pot, a table setting or a clock is really made of.
  N: 'cactus', A: 'clay', g: 'grape', r: 'red_pepper', n: 'ink', a: 'apple', k: 'cabbage', W: 'wood', w: 'wheat', h: 'parchment', f: 'feather', x: 'beeswax', s: 'string',
};
export const HEARTH_FURNITURE_CATALOGUE = [
  {
    "suffix": "rustic_stool",
    "displayName": "Timber stool",
    "style": "rustic",
    "pattern": ["PP", "SS"],
    "priceBronze": 80
  },
  {
    "suffix": "rustic_chair",
    "displayName": "Ladder chair",
    "style": "rustic",
    "pattern": ["P..", "PPP", "S.S"],
    "priceBronze": 100
  },
  {
    "suffix": "rustic_bench",
    "displayName": "Timber bench",
    "style": "rustic",
    "pattern": ["PPP", "S.S"],
    "priceBronze": 190
  },
  {
    "suffix": "townhouse_chair",
    "displayName": "Cushioned chair",
    "style": "townhouse",
    "pattern": ["P..", "LLL", "S.S"],
    "priceBronze": 130
  },
  {
    "suffix": "townhouse_loveseat",
    "displayName": "Blue loveseat",
    "style": "townhouse",
    "pattern": ["YYY", "PPP", "P.P"],
    "priceBronze": 290
  },
  {
    "suffix": "townhouse_armchair",
    "displayName": "Hearth armchair",
    "style": "townhouse",
    "pattern": ["P.P", "YYY", "P.P"],
    "priceBronze": 200
  },
  {
    "suffix": "rustic_dining_table",
    "displayName": "Timber dining table",
    "style": "rustic",
    "pattern": ["PPP", "PPP", "S.S"],
    "priceBronze": 220
  },
  {
    "suffix": "rustic_writing_table",
    "displayName": "Writing table",
    "style": "rustic",
    "pattern": ["PPP", "P.S"],
    "priceBronze": 150
  },
  {
    "suffix": "townhouse_dining_table",
    "displayName": "Linen dining table",
    "style": "townhouse",
    "pattern": ["LLL", "PPP", "S.S"],
    "priceBronze": 260
  },
  {
    "suffix": "townhouse_side_table",
    "displayName": "Side table",
    "style": "townhouse",
    "pattern": ["PPP", ".S."],
    "priceBronze": 90
  },
  {
    "suffix": "rustic_bed",
    "displayName": "Single timber bed",
    "style": "rustic",
    "pattern": ["FFF", "PPP"],
    "priceBronze": 280
  },
  {
    "suffix": "townhouse_bed",
    "displayName": "Blue double bed",
    "style": "townhouse",
    "pattern": ["YYY", "FFF", "PPP"],
    "priceBronze": 460
  },
  {
    "suffix": "rustic_chest",
    "displayName": "Timber chest",
    "style": "rustic",
    "pattern": ["PiP", "P.P", "PPP"],
    "priceBronze": 210
  },
  {
    "suffix": "townhouse_wardrobe",
    "displayName": "Tall wardrobe",
    "style": "townhouse",
    "pattern": ["PPP", "iPi", "PPP"],
    "priceBronze": 350
  },
  {
    "suffix": "rustic_bookshelf",
    "displayName": "Narrow bookshelf",
    "style": "rustic",
    "pattern": ["PPP", "SSS", "PPP"],
    "priceBronze": 170
  },
  {
    "suffix": "rustic_cupboard",
    "displayName": "Timber cupboard",
    "style": "rustic",
    "pattern": ["PPP", "PiP", "PPP"],
    "priceBronze": 250
  },
  {
    "suffix": "townhouse_bookcase",
    "displayName": "Wide bookcase",
    "style": "townhouse",
    "pattern": ["PPP", "SPS", "PPP"],
    "priceBronze": 270
  },
  {
    "suffix": "townhouse_cabinet",
    "displayName": "Townhouse cabinet",
    "style": "townhouse",
    "pattern": ["PiP", "PPP", "PiP"],
    "priceBronze": 290
  },
  {
    "suffix": "rustic_woven_rug",
    "displayName": "Woven rug",
    "style": "rustic",
    "pattern": ["FFF", "FFF"],
    "priceBronze": 100
  },
  {
    "suffix": "rustic_runner",
    "displayName": "Hall runner",
    "style": "rustic",
    "pattern": ["FFF"],
    "priceBronze": 110
  },
  {
    "suffix": "townhouse_round_rug",
    "displayName": "Round blue rug",
    "style": "townhouse",
    "pattern": [".R.", "RRR", ".R."],
    "priceBronze": 160
  },
  {
    "suffix": "townhouse_patterned_rug",
    "displayName": "Burgundy rug",
    "style": "townhouse",
    "pattern": ["RRR", "RLR", "RRR"],
    "priceBronze": 240
  },
  {
    "suffix": "rustic_standing_lamp",
    "displayName": "Timber standing lamp",
    "style": "rustic",
    "pattern": [".G.", ".c.", ".S."],
    "priceBronze": 140
  },
  {
    "suffix": "townhouse_floor_lamp",
    "displayName": "Blue floor lamp",
    "style": "townhouse",
    "pattern": ["LGL", ".c.", ".S."],
    "priceBronze": 190
  },
  {
    "suffix": "townhouse_table_lamp",
    "displayName": "Small table lamp",
    "style": "townhouse",
    "pattern": [".G.", ".c.", ".P."],
    "priceBronze": 100
  },
  {
    "suffix": "rustic_hearth",
    "displayName": "Stone hearth",
    "style": "rustic",
    "pattern": ["TTT", "T.T", "TiT"],
    "priceBronze": 460
  },
  {
    "suffix": "rustic_cooking_range",
    "displayName": "Cooking range",
    "style": "rustic",
    "pattern": ["iii", "iCi", "TTT"],
    "priceBronze": 360
  },
  {
    "suffix": "townhouse_washstand",
    "displayName": "Cabinet washstand",
    "style": "townhouse",
    "pattern": [".c.", "TBT", "PPP"],
    "priceBronze": 270
  },
  {
    "suffix": "townhouse_bath",
    "displayName": "Enamel bath",
    "style": "townhouse",
    "pattern": ["ici", "G.G", "iii"],
    "priceBronze": 420
  },
  {
    "suffix": "rustic_potted_fern",
    "displayName": "Potted fern",
    "style": "rustic",
    "pattern": [".U.", "TFT", ".T."],
    "priceBronze": 90
  },
  {
    "suffix": "townhouse_flower_planter",
    "displayName": "Flower planter",
    "style": "townhouse",
    "pattern": ["U.U", "BKB"],
    "priceBronze": 170
  },
  {
    "suffix": "townhouse_wall_mirror",
    "displayName": "Wall mirror",
    "style": "townhouse",
    "pattern": ["PPP", "PGP", "PPP"],
    "priceBronze": 210
  },
  { "suffix": "rustic_potted_cactus", "displayName": "Potted Cactus", "style": "rustic", "pattern": [".N.", "TAT", ".T."], "priceBronze": 90 },
  { "suffix": "rustic_potted_snake_plant", "displayName": "Potted Snake Plant", "style": "rustic", "pattern": ["F.F", "TAT", ".T."], "priceBronze": 90 },
  { "suffix": "rustic_climbing_ivy", "displayName": "Trailing Ivy", "style": "rustic", "pattern": ["FFF", "TAT", ".T."], "priceBronze": 100 },
  { "suffix": "rustic_potted_sunflower", "displayName": "Potted Sunflowers", "style": "rustic", "pattern": ["U.U", "TAT", ".T."], "priceBronze": 110 },
  { "suffix": "rustic_potted_lavender", "displayName": "Potted Lavender", "style": "rustic", "pattern": [".g.", "TAT", ".T."], "priceBronze": 110 },
  { "suffix": "townhouse_potted_salvia", "displayName": "Potted Salvia", "style": "townhouse", "pattern": [".r.", "BAB", ".B."], "priceBronze": 120 },
  { "suffix": "townhouse_potted_bluebells", "displayName": "Potted Bluebells", "style": "townhouse", "pattern": ["nUn", "BAB", ".B."], "priceBronze": 130 },
  { "suffix": "townhouse_monstera", "displayName": "Potted Monstera", "style": "townhouse", "pattern": ["FKF", "BAB", ".B."], "priceBronze": 150 },
  { "suffix": "rustic_heather_tub", "displayName": "Tub of Heather", "style": "rustic", "pattern": ["g.g", "PAP", "PPP"], "priceBronze": 140 },
  { "suffix": "rustic_rose_tub", "displayName": "Tub of Roses", "style": "rustic", "pattern": ["r.r", "PAP", "PPP"], "priceBronze": 140 },
  { "suffix": "rustic_table_fern", "displayName": "Small Table Fern", "style": "rustic", "pattern": ["FUF", ".T."], "priceBronze": 70 },
  { "suffix": "rustic_table_lily", "displayName": "Small Table Lily", "style": "rustic", "pattern": [".U.", ".T."], "priceBronze": 70 },
  { "suffix": "rustic_kitchen_counter", "displayName": "Kitchen Counter", "style": "rustic", "pattern": ["PPP", "PSP", "PPP"], "priceBronze": 130 },
  { "suffix": "townhouse_red_counter", "displayName": "Red Kitchen Counter", "style": "townhouse", "pattern": ["BBB", "PSP", "PPP"], "priceBronze": 160 },
  { "suffix": "townhouse_teal_counter", "displayName": "Teal Kitchen Counter", "style": "townhouse", "pattern": ["TTT", "PSP", "PPP"], "priceBronze": 160 },
  { "suffix": "rustic_kitchen_sink", "displayName": "Kitchen Sink", "style": "rustic", "pattern": [".c.", "iii", "P.P"], "priceBronze": 200 },
  { "suffix": "townhouse_icebox", "displayName": "Icebox", "style": "townhouse", "pattern": ["iGi", "iii", "iGi"], "priceBronze": 320 },
  { "suffix": "townhouse_range_hood", "displayName": "Range Hood", "style": "townhouse", "pattern": [".i.", ".i.", "iii"], "priceBronze": 180 },
  { "suffix": "rustic_pan_rack", "displayName": "Hanging Pan Rack", "style": "rustic", "pattern": ["PPP", "i.S"], "priceBronze": 120 },
  { "suffix": "rustic_oven_cloths", "displayName": "Oven Cloths", "style": "rustic", "pattern": ["PPP", "L.L"], "priceBronze": 70 },
  { "suffix": "rustic_apple_barrel", "displayName": "Barrel of Apples", "style": "rustic", "pattern": ["aaa", "PiP", "PPP"], "priceBronze": 130 },
  { "suffix": "rustic_herb_barrel", "displayName": "Barrel of Greens", "style": "rustic", "pattern": ["kkk", "PiP", "PPP"], "priceBronze": 130 },
  { "suffix": "rustic_cider_keg", "displayName": "Cider Keg", "style": "rustic", "pattern": ["PiP", "PcP", "PiP"], "priceBronze": 180 },
  { "suffix": "rustic_firewood", "displayName": "Stacked Firewood", "style": "rustic", "pattern": [".W.", "WWW"], "priceBronze": 40 },
  { "suffix": "rustic_table_bread", "displayName": "Fresh Loaf", "style": "rustic", "pattern": ["wwP"], "priceBronze": 40 },
  { "suffix": "rustic_table_cheese", "displayName": "Wedge of Cheese", "style": "rustic", "pattern": ["UwP"], "priceBronze": 50 },
  { "suffix": "rustic_table_mug", "displayName": "Wooden Mug", "style": "rustic", "pattern": ["P.S", "PPS", "..."], "priceBronze": 40 },
  { "suffix": "townhouse_table_plate", "displayName": "China Plate", "style": "townhouse", "pattern": ["A.A", ".A."], "priceBronze": 50 },
  { "suffix": "townhouse_table_pot", "displayName": "Red Cooking Pot", "style": "townhouse", "pattern": ["i.i", "iii"], "priceBronze": 90 },
  { "suffix": "rustic_table_book", "displayName": "Open Book", "style": "rustic", "pattern": ["hf"], "priceBronze": 60 },
  { "suffix": "townhouse_table_books", "displayName": "Blue Book", "style": "townhouse", "pattern": ["hL"], "priceBronze": 60 },
  { "suffix": "townhouse_table_candle", "displayName": "Red Candle", "style": "townhouse", "pattern": [".x.", ".c."], "priceBronze": 70 },
  { "suffix": "rustic_table_tonic", "displayName": "Blue Tonic Bottle", "style": "rustic", "pattern": [".S.", "GnG"], "priceBronze": 60 },
  { "suffix": "townhouse_toilet", "displayName": "Water Closet", "style": "townhouse", "pattern": [".c.", "A.A", "AAA"], "priceBronze": 260 },
  { "suffix": "townhouse_standing_mirror", "displayName": "Standing Mirror", "style": "townhouse", "pattern": ["iGi", "iGi", "S.S"], "priceBronze": 190 },
  { "suffix": "townhouse_towel_rail", "displayName": "Towel Rail", "style": "townhouse", "pattern": ["SSS", "L.L"], "priceBronze": 60 },
  { "suffix": "townhouse_longcase_clock", "displayName": "Grandfather Clock", "style": "townhouse", "pattern": ["PGP", "PcP", "PPP"], "priceBronze": 380 },
  { "suffix": "rustic_round_clock", "displayName": "Wall Clock", "style": "rustic", "pattern": ["PPP", "PcP", "PPP"], "priceBronze": 160 },
  { "suffix": "rustic_landscape", "displayName": "Landscape Painting", "style": "rustic", "pattern": ["SSS", "LnL", "SSS"], "priceBronze": 140 },
  { "suffix": "rustic_nightstand", "displayName": "Nightstand", "style": "rustic", "pattern": ["PPP", "S.S", "S.S"], "priceBronze": 110 },
  { "suffix": "rustic_low_sideboard", "displayName": "Low Sideboard", "style": "rustic", "pattern": ["PPP", "PPP", "P.P"], "priceBronze": 180 },
  { "suffix": "townhouse_piano", "displayName": "Upright Piano", "style": "townhouse", "pattern": ["PPP", "iAi", "PPP"], "priceBronze": 780 },
  { "suffix": "rustic_guitar", "displayName": "Guitar on a Stand", "style": "rustic", "pattern": [".P.", ".s.", "PPP"], "priceBronze": 220 },
  { "suffix": "rustic_parlour_stove", "displayName": "Pot-Belly Stove", "style": "rustic", "pattern": [".i.", "iCi", "i.i"], "priceBronze": 340 },
  { "suffix": "townhouse_red_armchair", "displayName": "Red Armchair", "style": "townhouse", "pattern": ["P.P", "YrY", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_red_armchair_right", "displayName": "Red Armchair (Facing Right)", "style": "townhouse", "pattern": ["PYr", "PY.", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_red_armchair_left", "displayName": "Red Armchair (Facing Left)", "style": "townhouse", "pattern": ["rYP", ".YP", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_red_loveseat", "displayName": "Red Loveseat", "style": "townhouse", "pattern": ["YrY", "PPP", "P.P"], "priceBronze": 300 },
  { "suffix": "townhouse_green_armchair", "displayName": "Green Armchair", "style": "townhouse", "pattern": ["P.P", "YkY", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_green_armchair_right", "displayName": "Green Armchair (Facing Right)", "style": "townhouse", "pattern": ["PYk", "PY.", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_green_armchair_left", "displayName": "Green Armchair (Facing Left)", "style": "townhouse", "pattern": ["kYP", ".YP", "P.P"], "priceBronze": 210 },
  { "suffix": "townhouse_green_loveseat", "displayName": "Green Loveseat", "style": "townhouse", "pattern": ["YkY", "PPP", "P.P"], "priceBronze": 300 },
  { "suffix": "townhouse_green_stool", "displayName": "Green Padded Stool", "style": "townhouse", "pattern": ["YkY", "S.S"], "priceBronze": 110 },
  { "suffix": "rustic_chair_right", "displayName": "Ladder Chair (Facing Right)", "style": "rustic", "pattern": ["P..", "PPS", "S.S"], "priceBronze": 100 },
  { "suffix": "rustic_chair_left", "displayName": "Ladder Chair (Facing Left)", "style": "rustic", "pattern": ["..P", "SPP", "S.S"], "priceBronze": 100 },
  { "suffix": "rustic_chair_back", "displayName": "Ladder Chair (Facing Away)", "style": "rustic", "pattern": ["PPP", "S.S", "P.."], "priceBronze": 100 },
  { "suffix": "rustic_pink_bed", "displayName": "Rose Single Bed", "style": "rustic", "pattern": ["rYF", "PPP"], "priceBronze": 300 },
  { "suffix": "townhouse_red_bed", "displayName": "Red Double Bed", "style": "townhouse", "pattern": ["YrY", "FFF", "PPP"], "priceBronze": 480 },
  { "suffix": "townhouse_green_bed", "displayName": "Green Double Bed", "style": "townhouse", "pattern": ["YkY", "FFF", "PPP"], "priceBronze": 480 },
  { "suffix": "townhouse_green_tea_table", "displayName": "Green Cloth Table", "style": "townhouse", "pattern": ["LkL", "PPP", "S.S"], "priceBronze": 170 },
  { "suffix": "townhouse_red_tea_table", "displayName": "Red Cloth Table", "style": "townhouse", "pattern": ["LrL", "PPP", "S.S"], "priceBronze": 170 },
  { "suffix": "townhouse_green_rug", "displayName": "Green Rug", "style": "townhouse", "pattern": ["RRR", "RkR", "RRR"], "priceBronze": 240 },
  { "suffix": "townhouse_blue_rug", "displayName": "Blue Rug", "style": "townhouse", "pattern": ["RRR", "RnR", "RRR"], "priceBronze": 240 },
  { "suffix": "townhouse_red_rug", "displayName": "Red Rug", "style": "townhouse", "pattern": ["RRR", "RrR", "RRR"], "priceBronze": 240 },
  { "suffix": "townhouse_green_round_rug", "displayName": "Round Green Rug", "style": "townhouse", "pattern": [".R.", "RkR", ".R."], "priceBronze": 160 },
  { "suffix": "townhouse_red_round_rug", "displayName": "Round Red Rug", "style": "townhouse", "pattern": [".R.", "RrR", ".R."], "priceBronze": 160 },
  { "suffix": "rustic_flower_pot", "displayName": "Pot of Meadow Flowers", "style": "rustic", "pattern": [".r.", "TAT", ".T."], "priceBronze": 80 },
  { "suffix": "rustic_hay_bale", "displayName": "Hay Bale", "style": "rustic", "pattern": ["www", "wFw", "..."], "priceBronze": 60 },
  { "suffix": "rustic_hay_stack", "displayName": "Hay Stack", "style": "rustic", "pattern": ["www", "wFw", "www"], "priceBronze": 100 }
] as const;

/** The shaped recipe grid for a catalogue entry: rows of `item:` ids or null. */
export function hearthFurniturePattern(entry: { readonly suffix: string; readonly pattern: readonly string[] }): (`item:${string}` | null)[][] {
  return entry.pattern.map((row) => [...row].map((cell) => {
    if (cell === '.') return null;
    const material = HEARTH_FURNITURE_PATTERN_LEGEND[cell];
    if (material === undefined) throw new Error(`unknown_furniture_pattern_symbol:${entry.suffix}:${cell}`);
    return `item:${material}` as const;
  }));
}
