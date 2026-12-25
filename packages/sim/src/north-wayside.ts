/** The small things by the ways of the South Shore, the Tall Wood and the High Moor (wiki: Roadmap/Northern Lands, "What stands there"). Each stands once or twice in a land, never in a row.
 * One gives a name and a place and gets the piece, as in `north-set.ts`; this file knows no map. */
import type { NorthPiece, NorthPlace } from './north-set.js';

export type WaysideLand = 'shore' | 'wood' | 'moor';
/** `looks`: drawings to choose from. `flat`: it lies on the ground and is walked over. `moves`: its pictures are a loop. `half`: its middle is the border between its own tile and the next one to the east.
 * `water`: it floats. `lit`: it has a second picture for the night. */
interface Wayside { readonly land: WaysideLand; readonly looks?: number; readonly flat?: true; readonly moves?: true; readonly half?: true; readonly water?: true; readonly lit?: true }
const shore = (more: Omit<Wayside, 'land'> = {}): Wayside => ({ land: 'shore', ...more }), wood = (more: Omit<Wayside, 'land'> = {}): Wayside => ({ land: 'wood', ...more }), moor = (more: Omit<Wayside, 'land'> = {}): Wayside => ({ land: 'moor', ...more });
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
} as const satisfies Readonly<Record<string, Wayside>>;
export type WaysideName = keyof typeof WAYSIDE;
export const WAYSIDE_NAMES = Object.keys(WAYSIDE) as readonly WaysideName[];

/** The piece for a name. `look` chooses among the drawings of those that have some. */
export function waysidePiece(name: WaysideName, { tileX, tileY }: NorthPlace, look = 0): NorthPiece {
  const thing: Wayside = WAYSIDE[name], looks = thing.looks ?? 1;
  if (!Number.isInteger(look) || look < 0 || look >= looks) throw new RangeError(`${name} has ${looks} drawings, not number ${look}`);
  return { asset: `prop_north_wayside_${name}`, visual: thing.moves ? { kind: 'animation', name: 'base' } : { kind: 'variant', name: 'base', frameIndex: look }, tileX, tileY, layer: thing.flat ? 'ground' : 'objects', solid: thing.flat !== true };
}
