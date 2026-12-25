/** The small things by the ways of the northern lands (wiki: Roadmap/Northern Lands, "What stands there"). Each stands once or twice in a land, never in a row.
 * One gives a name and a place and gets the piece, as in `north-set.ts`; this file knows no map. */
import type { NorthPiece, NorthPlace } from './north-set.js';

/** The land a thing was drawn for. What two lands name is drawn once and has a drawing for each. */
export type WaysideLand = 'shore' | 'wood' | 'moor' | 'swamp' | 'desert' | 'jungle' | 'mushroom' | 'fire' | 'snow' | 'pale' | 'dead';
/** `looks`: drawings to choose from. `flat`: it lies on the ground and is walked over. `moves`: its pictures are a loop. `half`: its middle is the border between its own tile and the next one to the east.
 * `water`: it floats. `lit`: it has a second picture for the night. */
interface Wayside { readonly land: WaysideLand; readonly looks?: number; readonly flat?: true; readonly moves?: true; readonly half?: true; readonly water?: true; readonly lit?: true }
const of = (land: WaysideLand) => (more: Omit<Wayside, 'land'> = {}): Wayside => ({ land, ...more });
const shore = of('shore'), wood = of('wood'), moor = of('moor'), swamp = of('swamp'), desert = of('desert'), jungle = of('jungle'), mushroom = of('mushroom'), fire = of('fire'), snow = of('snow'), pale = of('pale'), dead = of('dead');
const choice = (looks: number) => ({ looks }), flat = { flat: true } as const, moves = { moves: true } as const;
export const WAYSIDE = {
  net_rack: shore(), lame_cart: shore(), lost_wheel: shore(flat), calf_bell: shore(), milestone: shore(choice(2)), cup_well: shore(), scarecrow: shore(choice(2)), punt: shore({ ...moves, water: true }), tailings: shore(choice(2)),
  /** 0 points west, 1 east. */
  hand_post: shore(choice(2)),
  log_trough: shore(choice(2)), mill_rock: shore(), ribbon_thorn: shore(moves), dew_pond: shore(), field_gate: shore(), field_gate_open: shore(), herd_stone: shore(), wool_fence: shore(), signal_mast: shore(moves),
  /** Ten tiles wide and five high: for a slope or a wide green place. */
  chalk_beast: shore({ ...flat, half: true }),
  stone_seat: shore(), whale_arch: shore(), rock_pool: shore({ ...flat, looks: 3 }), heron: shore(), tar_barrel: shore(), tar_barrels: shore(), drain_mouth: shore(), ore_wash: shore(moves), rod_bundles: shore(), rod_stack: shore(),
  owl_post: shore(), bone_seat: shore(), turf_pile: shore(), fox_stone: shore(), ship_ribs: shore(),
  /** Prints: 0 from west to east, 1 from north to south, 2 aslant. */
  prints_boot: shore({ ...flat, looks: 3 }), prints_soot: wood({ ...flat, looks: 3 }), prints_hoof: moor({ ...flat, looks: 3 }), prints_pig: wood({ ...flat, looks: 3 }),
  grown_boards: wood(), beam_sledge: wood(), saw_line: wood(), horn_post: wood(), plank_bench: wood(), rope_stump: wood(), level_post: wood(), mill_stone: wood(), axe_log: wood(), glove_stick: wood(), stone_stack: wood(),
  bent_tree: wood(), jam_shelf: wood(), bark_shelter: wood(), painted_door: wood(), hum_stone: wood(), giant_print: wood(flat), spring: wood(), black_ring: wood(flat), peg: wood({ ...flat, looks: 2 }),
  plank_seat: moor(), sorted_stones: moor({ ...flat, looks: 2 }), face_stone: moor(), wash_line: moor(moves), bound_stone: moor(), wheel_lean: moor(), stick_row: moor(), mended_basket: moor(), wool_thorn: moor(), moved_stone: moor(),
  long_feather: moor({ ...flat, looks: 2 }), glitter_heap: moor(), wheel_hut: moor({ lit: true }), split_rock: moor(),
  /** Two tiles each, they join: 0 and 1 whole, 2 without its second post. `edge_rail_gone` is what is left where one fell. */
  edge_rail: moor(choice(3)), edge_rail_gone: moor(),
  knotted_post: swamp(), eel_line: swamp(), earth_boat: swamp(), chalk_board: swamp(),
  /** 0 rush seat, 1 painted, 2 of pale wood (Pale Wood). */
  lone_chair: swamp({ looks: 3 }),
  sunk_barrow: swamp(),
  /** What people leave beside the way. */
  left_tool: swamp({ looks: 2 }),
  bog_oak: swamp(),
  /** 0 blue, 1 of pale wood (Pale Wood), 2 black with an old frame (Dead North). */
  lone_door: swamp({ looks: 3 }),
  umbrella: swamp(), hat_nest: swamp(), keel_bed: swamp(),
  /** 0 for the bogs, 1 of pale wood (Pale Wood), 2 of iron (Fire Flank). */
  sign_post: swamp({ looks: 3 }),
  waders: swamp(),
  /** Four stones; none of them says who. */
  old_grave: swamp({ looks: 4 }),
  letter_box: swamp(),
  /** 0 on a post, 1 on a cross bar. */
  hung_coat: swamp({ looks: 2 }),
  dry_well: desert(), label_trench: desert({ flat: true }), camel_skull: desert(), hand_wall: desert(), bell_tree: desert(),
  /** Each on its little cloth. */
  loved_pot: desert({ looks: 3 }),
  flamingo: desert({ looks: 3 }), sand_anchor: desert(),
  /** 0 for the dry land, 1 for the bogs. */
  hammock: desert({ looks: 2 }),
  saddle_post: desert(), buried_chest: desert({ looks: 2 }), digger_flag: desert({ looks: 4 }), bolt_glass: desert({ looks: 3 }), sun_dial: desert({ looks: 2 }), lamp_heap: desert(), sand_mirror: desert({ flat: true }), telescope: desert({ looks: 2 }),
  crumb_table: desert(), sitting_rock: desert(),
  root_harp: jungle(), bean_cloth: jungle({ flat: true }), frog_sign: jungle(),
  /** 0 on a branch, 1 grey ones on an iron rail (Fire Flank). */
  towel_line: jungle({ looks: 2 }),
  clay_glove: jungle(), moss_snail: jungle(), grown_bench: jungle(), glass_bells: jungle(), clay_pipe: jungle({ moves: true }), toll_bar: jungle(), paper_heap: jungle(),
  /** 0 mossy stone, 1 of pale wood (Pale Wood). One walks through. */
  lone_gate: jungle({ looks: 2 }),
  cheese_door: mushroom(), sound_jar: mushroom(), jar_cart: mushroom(), moss_bed: mushroom(), tied_shoe: mushroom(), cocoon: mushroom(), parasol: mushroom(), silk_line: mushroom(),
  /** 0 as high as a chair, 1 as tall as a man (Pale Wood). */
  tuning_fork: mushroom({ looks: 2 }),
  cap_scale: mushroom(), cork_stack: mushroom(), rim_lantern: mushroom({ lit: true }), ear_trumpet: mushroom(),
  vine_ring: fire(), copper_tent: fire(), iron_rods: fire(),
  hammer_heap: fire(), stopped_clock: fire(), warm_bench: fire({ lit: true }), covered_skull: fire(), hood_hooks: fire(),
  /** 0 whole, 1 in two halves. */
  anvil: fire({ looks: 2 }),
  tiny_forge: fire({ lit: true }), name_wall: fire(), burnt_tree: fire({ lit: true }), iron_mat: fire({ flat: true }),
  /** 0 small, 1 high. */
  slag_tower: fire({ looks: 2 }),
  warm_slag: fire({ lit: true }),
  /** A ring, a key, a spoon, a horse shoe: laid one after another they make a path. */
  mould_step: fire({ flat: true, looks: 4 }),
  weather_cock: snow({ moves: true }), warn_sign: snow(),
  soup_pot: snow({ moves: true }), snow_man: snow(), hat_drift: snow(), frozen_net: snow(), wheel_post: snow(), lid_hole: snow(), ice_sledge: snow(), ice_ribs: snow(),
  ice_hut: snow({ lit: true }), hung_glove: snow({ moves: true }),
  /** By night only one of the two burns. */
  twin_lamps: pale({ lit: true }),
  string_map: pale(), pair_boots: pale(), dent_bench: pale(), warm_table: pale(), moon_table: pale(),
  /** One walks through. */
  bell_arch: pale({ moves: true }),
  moon_lantern: pale({ lit: true }), stone_ear: pale(),
  half_boat: pale(),
  mud_window: dead({ flat: true, lit: true }), mud_bell: dead(),
  clapper_row: dead({ moves: true }), boat_board: dead(), ribbon_bar: dead({ moves: true }), mud_house: dead({ lit: true }),
  /** One walks through. */
  bone_gate: dead(),
  end_bench: dead(), under_ice_boat: dead({ flat: true }), play_board: dead(),
} as const satisfies Readonly<Record<string, Wayside>>;
export type WaysideName = keyof typeof WAYSIDE;
export const WAYSIDE_NAMES = Object.keys(WAYSIDE) as readonly WaysideName[];

/** The piece for a name. `look` chooses among the drawings of those that have some. */
export function waysidePiece(name: WaysideName, { tileX, tileY }: NorthPlace, look = 0): NorthPiece {
  const thing: Wayside = WAYSIDE[name], looks = thing.looks ?? 1;
  if (!Number.isInteger(look) || look < 0 || look >= looks) throw new RangeError(`${name} has ${looks} drawings, not number ${look}`);
  return { asset: `prop_north_wayside_${name}`, visual: thing.moves ? { kind: 'animation', name: 'base' } : { kind: 'variant', name: 'base', frameIndex: look }, tileX, tileY, layer: thing.flat ? 'ground' : 'objects', solid: thing.flat !== true };
}
