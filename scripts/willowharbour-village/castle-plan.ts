/**
 * The castle in the north of Willowharbour, tile by tile (wiki: Roadmap/Guilds/The Castle, version A): its ground, walls, houses, yards and gardens.
 * Everything stands on the map as pieces of the fortress set, so any of it can be painted anew in Studio. Pure: reads and writes nothing.
 */
import type { HousePartName, HousePitch, HouseEdge } from '../../packages/sim/src/house-set.js';
import type { PlacedThing, Tile } from '../small-place.js';
import { noise } from '../main-island/coast.js';

type Box = readonly [left: number, top: number, right: number, bottom: number];
const within = (x: number, y: number, [left, top, right, bottom]: Box): boolean => x >= left && x <= right && y >= top && y <= bottom;
const row = (y: number, from: number, to: number): Tile[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y]);
const column = (x: number, from: number, to: number): Tile[] => Array.from({ length: to - from + 1 }, (_, i) => [x, from + i]);
const field = ([left, top, right, bottom]: Box): Tile[] => Array.from({ length: bottom - top + 1 }, (_, i) => row(top + i, left, right)).flat();

export const CASTLE_FRAME = { minX: 82, minY: 326, maxX: 200, maxY: 380 } as const;

// ------------------------------------------------------------------ ground
/** Last row of the lower and of the upper step of the hill, for each column. */
const lowerEnd = (x: number): number => x <= 117 ? 364 : x <= 123 ? 362 : x <= 157 ? 359 : 363;
const upperEnd = (x: number): number => x <= 121 ? 346 : 344;
export const CASTLE_WEST = 89, CASTLE_EAST = 187;
const onUpper = (x: number, y: number): boolean => x >= 95 && x <= 156 && y >= 335 && y <= upperEnd(x);
const onLower = (x: number, y: number): boolean => x >= CASTLE_WEST && x <= CASTLE_EAST && y >= (x < 92 ? 339 : 336) && y <= lowerEnd(x) || within(x, y, [CASTLE_EAST + 1, 337, 193, 341]);
/** Height of the ground, or null where it stays as it is: the hill goes on behind the eastern wall. */
export const castleLevel = (x: number, y: number): number | null => onUpper(x, y) ? 2 : onLower(x, y) ? 1 : x > CASTLE_EAST || y > 368 || x < 84 ? null : 0;

/** The rim of each step, where the rock begins and nobody stands. */
export const castleRims = (): Tile[] => [[145, 360], [146, 360], [149, 360], [150, 360], ...field([CASTLE_FRAME.minX, CASTLE_FRAME.minY, CASTLE_FRAME.maxX, CASTLE_FRAME.maxY]).filter(([x, y]) => [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([a, b]) => (castleLevel(x + a!, y + b!) ?? 9) < (castleLevel(x, y) ?? 0)))];

const COAST: readonly Tile[] = [[84, 343], [87, 337], [92, 333], [100, 332], [108, 330], [118, 333], [127, 329], [138, 331], [147, 328], [156, 332], [166, 329], [176, 332], [184, 330], [192, 334], [194, 338]];
const coastAt = (x: number): number => { for (let i = 1; i < COAST.length; i += 1) { const [a, b] = COAST[i - 1]!, [c, d] = COAST[i]!; if (x <= c) return b + (d - b) * Math.max(0, x - a) / (c - a); } return COAST.at(-1)![1]; };
/** The shore wavers, but no tongue of land or sea is narrower than four tiles. */
const waver = (x: number): number => Math.round(coastAt(x) + 1.6 * noise(x, 7, 5, 3)), four = [0, 1, 2, 3];
const land = (x: number): number => Math.min(...four.map(i => Math.max(...four.map(j => waver(x - i + j))))), shoreAt = (x: number): number => Math.max(...four.map(i => Math.min(...four.map(j => land(x - i + j)))));
/** The northern shore moves out, so that the castle has a foot and a strip of beach behind it. */
export const isNewLand = (x: number, y: number): boolean => x >= 84 && x <= 193 && y < (x > 189 ? 342 : 346) && y >= shoreAt(x) || westShore(x, y);
/** The western foot of the hill gets a strip of beach as well. */
const westShore = (x: number, y: number): boolean => x < 102 && (oval(x, y, 87.4, 360.6, 3.7 + 0.8 * noise(x, y, 4, 5), 7.2) || oval(x, y, 91.4, 366.4, 7, 4.2) && (x < 96 || y < 367) || within(x, y, [84, 361, 90, 367]));

/** The lake before the court, with the road through it. The neck and the fall below it are those of today. */
export const isLake = (x: number, y: number): boolean => {
  if (within(x, y, [139, 356, 141, 359])) return true;
  if (x > 142 || y > 356 || y < 353) return false;
  return oval(x, y, 135.4, 355, 7.4 + 0.8 * noise(x, y, 5, 12), 2.5 + 0.3 * noise(x, y, 5, 13)) || within(x, y, [136, 354, 142, 356]);
};
export const NECK: Box = [139, 356, 141, 359];

const oval = (x: number, y: number, middleX: number, middleY: number, wide: number, deep: number): boolean => ((x + 0.5 - middleX) / wide) ** 2 + ((y + 0.5 - middleY) / deep) ** 2 < 1;
export type CastleWay = 'village_worn' | 'village_setts' | 'village_yard' | 'village_mown';
/** What the ground is laid with. */
export function castleWay(x: number, y: number): CastleWay | null {
  // Upper terrace, and the yard before the left wing.
  if (within(x, y, [125, 342, 155, 344]) || within(x, y, [98, 345, 115, 346])) return 'village_worn';
  // The great court.
  if (within(x, y, [123, 345, 158, 349])) return 'village_worn';
  // From the gate over the lake to the court, and the ways to both sides.
  if (within(x, y, [146, 350, 149, 359]) || within(x, y, [95, 347, 122, 348]) || within(x, y, [159, 347, 184, 348])) return 'village_setts';
  // The road to the town, up to the brick street.
  if (within(x, y, [147, 360, 149, 361]) || within(x, y, [147, 362, 150, 363]) || within(x, y, [148, 364, 150, 378])) return 'village_setts';
  // Garden: a cross of ways round the fountain, and a way along the small houses.
  if (within(x, y, [172, 349, 174, 354]) || within(x, y, [167, 352, 179, 353]) || oval(x, y, 173.5, 353, 3.6, 2.6) || within(x, y, [159, 349, 161, 350]) || within(x, y, [160, 351, 161, 361]) || within(x, y, [160, 359, 184, 361])) return 'village_setts';
  if (within(x, y, [167, 350, 179, 354])) return 'village_mown';
  // Training ground: sand for horses and fighters, with the ring in its middle.
  if (oval(x, y, 104.5, 356.6, 11.6 + 0.6 * noise(x, y, 5, 21), 5.4 + 0.3 * noise(x, y, 5, 22))) return 'village_yard';
  return null;
}
/** Way up from the court to the great door, from the training ground to the left wing, and from the court to the stair of the wall over the sea. */
export const CASTLE_STAIRS: readonly { readonly from: number; readonly to: number; readonly lower: number; readonly level: number }[] = [
  { from: 136, to: 140, lower: 345, level: 2 }, { from: 104, to: 106, lower: 347, level: 2 }, { from: 151, to: 152, lower: 345, level: 2 },
];
/** The way up to the gate: a ramp for horses and carts, as wide as the arch, in place of the stair of today. */
export const GATE_STAIR = { from: 146, to: 149, lower: 360 } as const, GATE_RAMP = { from: 147, to: 148, lower: 361 } as const, GATE_LANDING: Box = [145, 360, 150, 360];
/** The trail of 0.110 up the end of the hill: the shore it came from is now part of the castle ground. */
export const OLD_TRAIL: Tile = [155, 345];

// ------------------------------------------------------------------ walls
const F = 'prop_fortress_';
interface Joined { readonly art: string; readonly tiles: readonly Tile[]; /** People do not bump into it. */ readonly open?: true }
export const CASTLE_WALLS: readonly Joined[] = [
  // The wall over the sea: a way on top, with a stair at its eastern end. In the west the houses stand too near for one.
  { art: `${F}walk`, tiles: row(337, 97, 153) },
  { art: `${F}wall`, tiles: [...row(338, 160, 184), ...row(364, 93, 114), ...row(362, 118, 122), [117, 363], [117, 362], ...column(123, 360, 362), ...row(359, 123, 134), ...column(158, 360, 361), ...row(363, 160, 184)] },
  // The two long sides, as wide as the wall over the gate, from tower to tower.
  { art: `${F}walk`, tiles: [...field([90, 346, 91, 362]), ...field([186, 341, 187, 361])] },
  // The front by the gate: a way on top that goes on over the gate, and comes down beside the small houses.
  { art: `${F}walk`, tiles: [...row(359, 142, 145), ...row(359, 150, 157)] },
  // Terraces over the covered ways between the houses.
  { art: `${F}walk`, tiles: field([115, 339, 124, 340]) }, { art: `${F}walk_span`, tiles: field([115, 341, 124, 342]), open: true },
  { art: `${F}walk`, tiles: field([157, 341, 162, 342]) }, { art: `${F}walk_span`, tiles: field([157, 343, 162, 344]), open: true },
];
/**
 * Where people walk on the walls (wiki: Architecture/Decks): the floor behind the front row of the wall, its teeth, and the stairs. A rope goes over
 * teeth one tile deep and not over two (Decisions/World-D8). So `over` hangs one more row in the air before the teeth, where nobody walks below it on
 * land: only the stretch of the gate wall between its eastern tower and the corner is left for whoever climbs.
 */
export interface CastleDeck {
  readonly id: string; readonly height: number; readonly floor: readonly Tile[]; /** Floor without teeth, at the head of a stair. */ readonly open: readonly Tile[]; readonly teeth: readonly Tile[]; readonly over: readonly Tile[]; readonly stairs: readonly Box[];
  /** Floor over a way for people below; everywhere else the ground below is the inside of the wall. */ readonly hollow?: Box;
}
export const CASTLE_DECKS: readonly CastleDeck[] = [
  { id: 'castle-gate-wall', height: 4, floor: [...row(358, 142, 157), ...field([156, 353, 157, 357])], open: field([158, 353, 159, 354]), teeth: row(359, 142, 157), over: [[142, 360], ...row(360, 146, 149)], stairs: [[158, 355, 159, 357]], hollow: [146, 358, 149, 360] },
  { id: 'castle-sea-wall', height: 5, floor: row(336, 97, 155), open: [[154, 337], [155, 337]], teeth: row(337, 97, 153),
    over: [...field([97, 334, 155, 335]), ...field([95, 334, 96, 337]), ...field([156, 334, 157, 337])], stairs: [[154, 338, 155, 340]] },
];
/** The walks on the walls belong to the guards, from the first step of the stair; who may be there says `private-areas.json`. */
export const CASTLE_WALKS: readonly { readonly id: string; readonly name: string }[] = [{ id: 'castle-gate-wall', name: 'The wall over the gate' }, { id: 'castle-sea-wall', name: 'The wall over the sea' }];
/** Where an intruder with a rope gets up: the last tile of the ground before the wall. */
export const CASTLE_CLIMB: readonly Tile[] = row(360, 153, 157);
/** Ivy on the wall there, to be seen from the road. */
export const CASTLE_IVY: readonly Tile[] = [[154, 359], [156, 359]];
/** Terraces that are scenery until a door of the upper floor leads out to them. */
export const WALKABLE_LATER: readonly { readonly what: string; readonly boxes: readonly Box[] }[] = [
  { what: 'the terrace on the left covered way', boxes: [[115, 339, 124, 342]] }, { what: 'the terrace on the right covered way', boxes: [[157, 341, 162, 344]] },
];

// ------------------------------------------------------------------ houses
export interface CastleHouse { readonly box: Box; readonly storeys: number; readonly pitch: HousePitch; readonly edge: HouseEdge }
export const CASTLE_HOUSES: readonly CastleHouse[] = [
  // The main house: hall, keep, living rooms, chapel.
  { box: [126, 339, 134, 341], storeys: 2, pitch: 'steep', edge: 'eaves' }, { box: [142, 339, 149, 341], storeys: 3, pitch: 'normal', edge: 'eaves' },
  { box: [135, 339, 141, 342], storeys: 4, pitch: 'normal', edge: 'tower' }, { box: [149, 339, 153, 342], storeys: 2, pitch: 'normal', edge: 'wing' },
  // The left wing, with its watch tower.
  { box: [97, 341, 111, 343], storeys: 2, pitch: 'normal', edge: 'eaves' }, { box: [104, 341, 106, 344], storeys: 2, pitch: 'normal', edge: 'wing' }, { box: [112, 340, 114, 343], storeys: 4, pitch: 'normal', edge: 'tower' },
  // The right wing.
  { box: [163, 342, 177, 344], storeys: 2, pitch: 'normal', edge: 'eaves' }, { box: [169, 342, 171, 345], storeys: 2, pitch: 'normal', edge: 'wing' },
  // The stable.
  { box: [117, 355, 125, 357], storeys: 1, pitch: 'normal', edge: 'eaves' }, { box: [120, 355, 122, 358], storeys: 1, pitch: 'steep', edge: 'wing' },
  // By the gate, on the side of the court: the way up to the rooms over it, where its keepers live.
  { box: [152, 351, 154, 352], storeys: 1, pitch: 'steep', edge: 'gable' },
  // Five small houses, one storey each and none straight before another, so that nothing behind them is hidden.
  { box: [162, 352, 165, 353], storeys: 1, pitch: 'normal', edge: 'gable' }, { box: [181, 352, 184, 353], storeys: 1, pitch: 'normal', edge: 'gable' },
  { box: [166, 357, 169, 358], storeys: 1, pitch: 'normal', edge: 'gable' }, { box: [171, 357, 174, 358], storeys: 1, pitch: 'normal', edge: 'gable' }, { box: [176, 357, 179, 358], storeys: 1, pitch: 'normal', edge: 'gable' },
];
export interface CastlePart { readonly name: HousePartName; /** Tiles from the left edge of the map; halves are fine. */ readonly x: number; readonly y: number; readonly state?: Readonly<Record<string, string | number>> }
const part = (name: HousePartName, x: number, y: number, state?: Readonly<Record<string, string | number>>): CastlePart => ({ name, x, y, ...(state === undefined ? {} : { state }) });
const windows = (xs: readonly number[], y: number, storeys: readonly number[], lit: (i: number, storey: number) => string = () => 'dark', kind = 'whole'): CastlePart[] => storeys.flatMap(storey => xs.map((x, i) => part('window', x, y, { kind, storey, light: lit(i, storey) })));
export const CASTLE_PARTS: readonly CastlePart[] = [
  // Hall: four tall windows between buttresses.
  ...[128.5, 130.2, 131.9, 133.6].map((x, i) => part('tall', x, 341, { light: i === 2 ? 'faint' : 'lit' })), ...[129.35, 131.05, 132.75].map(x => part('buttress', x, 341, { kind: '2 storeys' })),
  part('dormer', 130, 341, { kind: 'small', light: 'faint' }), part('dormer', 133, 341, { kind: 'small' }), part('chimney', 129, 339, { kind: '2 pots', raise: 10 }),
  // Keep.
  part('steps', 138, 342, { kind: 'broad' }), part('door', 138, 342), part('lamp', 137, 342), part('lamp', 139, 342), part('lamp', 138, 342, { raise: 20 }), part('wide', 138, 342, { storey: 2, raise: 12, light: 'lit' }),
  ...windows([137, 139], 342, [4], i => i === 1 ? 'lit' : 'dark'), part('slit', 138, 342, { storey: 3, raise: 14 }), part('chimney', 136, 339, { kind: '2 pots', raise: -6 }),
  // Living rooms.
  ...windows([143, 144.4, 145.8, 147.2], 341, [1, 2], (i, storey) => (i + storey) % 3 === 0 ? 'lit' : (i + storey) % 3 === 1 ? 'faint' : 'dark'), ...windows([143, 144.4, 145.8, 147.2], 341, [3], i => i === 1 ? 'lit' : 'dark', 'short'),
  part('dormer', 143.7, 341, { kind: 'large', light: 'faint' }), part('dormer', 146.5, 341, { kind: 'small' }), part('chimney', 143, 339, { kind: '4 pots' }), part('chimney', 146, 339, { kind: '3 pots' }),
  // Chapel.
  part('tall', 151, 342, { light: 'lit' }), part('slim', 149.9, 342, { raise: 10, light: 'lit' }), part('slim', 152.1, 342, { raise: 10, light: 'lit' }), part('attic', 151, 342, { raise: -30 }), part('ivy', 153, 342, { kind: '1 storey, leaning right' }),
  // Left wing.
  part('steps', 105, 344, { kind: 'broad' }), part('door', 105, 344), part('sign', 105, 344), part('lamp', 104, 344), part('lamp', 106, 344), part('lamp', 105, 344, { raise: 20 }), ...windows([99.2, 101, 102.6, 108, 109.6], 343, [1, 2], (i, storey) => storey === 1 ? 'lit' : i % 2 === 0 ? 'faint' : 'dark'),
  part('dormer', 101, 343, { kind: 'small' }), part('dormer', 109, 343, { kind: 'small', light: 'faint' }), part('chimney', 100, 341, { kind: '3 pots' }), part('chimney', 110, 341, { kind: '2 pots' }),
  part('slit', 113, 343), part('slit', 113, 343, { storey: 2 }), part('window', 113, 343, { kind: 'whole', storey: 4, light: 'bright' }), part('ivy', 97, 343, { kind: '1 storey, leaning left' }),
  // Right wing: closed, but two people sleep under its roof.
  part('door', 170, 345), part('attic', 170, 345), ...windows([164, 166, 168, 172, 174, 176], 344, [1, 2]), part('dormer', 166, 344, { kind: 'small' }), part('dormer', 174, 344, { kind: 'small', light: 'lit' }), part('chimney', 164, 342, { kind: '2 pots' }), part('chimney', 176, 342, { kind: '3 pots' }), part('ivy', 163.4, 344, { kind: '3 storeys, leaning right' }), part('ivy', 173.4, 344, { kind: '1 storey, leaning left' }),
  // Stable.
  part('door', 121, 358), part('lamp', 120, 358), part('window', 118.4, 357, { kind: 'short', light: 'lit' }), part('window', 123.6, 357, { kind: 'short' }), part('chimney', 124.4, 355, { kind: '1 pot', raise: -34 }),
  // The house at the gate.
  part('door', 153, 352), part('lamp', 154, 352), part('window', 152, 352, { kind: 'short', light: 'lit' }), part('chimney', 153.8, 352, { kind: '1 pot', raise: -26 }),
  // Small houses.
  part('door', 163, 353), part('lamp', 162, 353), part('window', 164.4, 353, { kind: 'short', light: 'lit' }), part('dormer', 164, 353, { kind: 'small', light: 'faint' }), part('chimney', 164.6, 353, { kind: '2 pots', raise: -30 }),
  part('door', 183, 353), part('window', 181.6, 353, { kind: 'short', light: 'lit' }), part('dormer', 182, 353, { kind: 'small' }), part('chimney', 181.4, 353, { kind: '1 pot', raise: -30 }), part('ivy', 184, 353, { kind: '1 storey, leaning right' }),
  part('door', 167, 358), part('window', 168.4, 358, { kind: 'short', light: 'lit' }), part('dormer', 167, 358, { kind: 'small' }), part('chimney', 168.6, 358, { kind: '2 pots', raise: -30 }),
  part('door', 173, 358), part('lamp', 174, 358), part('window', 171.6, 358, { kind: 'short', light: 'faint' }), part('chimney', 171.4, 358, { kind: '2 pots', raise: -30 }),
  part('door', 177, 358), part('window', 178.4, 358, { kind: 'short' }), part('dormer', 178, 358, { kind: 'small', light: 'faint' }), part('chimney', 176.4, 358, { kind: '1 pot', raise: -30 }), part('ivy', 179, 358, { kind: '1 storey, leaning right' }),
];

// ------------------------------------------------------------------ single things
const at = (art: string, x: number, y: number, more: Partial<PlacedThing> = {}): PlacedThing => ({ art, at: [x, y], ...more }), lamp = (x: number, y: number) => at('prop_willow_street_lamp', x, y);
export const CASTLE_THINGS: readonly PlacedThing[] = [
  // Towers, from the north-west round to the north-east.
  at(`${F}tower_cone`, 96, 338), at(`${F}tower_round`, 157, 338), at(`${F}tower_cone`, 91, 345), at(`${F}tower_wide`, 91, 364), at(`${F}tower_cone`, 116, 364), at(`${F}tower_cone`, 136, 359),
  at(`${F}tower_round`, 158, 363), at(`${F}tower_cone`, 186, 363), at(`${F}tower_wide`, 186, 340),
  // The main house and the wings.
  at(`${F}tower_cone`, 126, 342), at(`${F}tower_slim`, 135, 343), at(`${F}tower_slim`, 141, 343), at(`${F}tower_slim`, 97, 344), at(`${F}tower_round`, 178, 345),
  ...[116, 118, 120, 122, 124].map(x => at(`${F}arcade`, x, 342)), ...[158, 160, 162].map(x => at(`${F}arcade`, x, 344)),
  // The right wing is closed: boards before its windows, and a scaffold at the end where it is being mended.
  ...[164, 166, 168, 172, 174, 176].flatMap(x => [at(`${F}wall_shutters`, x, 344), at(`${F}wall_shutters_high`, x, 344)]), at(`${F}scaffold`, 175, 345),
  // The gate and the gate over the water.
  at(`${F}walk_gate`, 148, 359), at(`${F}tower_cone`, 144, 360), at(`${F}tower_round`, 151, 360), at(`${F}gate_water`, 140, 358),
  // Light at the two great doors, up on the terrace.
  lamp(134, 344), lamp(142, 344), lamp(102, 346), lamp(108, 346),
  // The great court.
  lamp(138, 350), lamp(125, 348), lamp(133, 346), lamp(143, 346), lamp(155, 348), lamp(145, 351), lamp(150, 351), at('prop_cf_hearth_well', 127, 348), at('prop_garden_bench', 131, 346), at('prop_garden_bench', 146, 346), at('prop_garden_urn', 129, 346), at('prop_garden_urn', 148, 346),
  // Training ground: a ring of low posts, open on four sides, targets, straw men, and what riders and climbers need.
  ...([[102, 353], [103, 353], [106, 353], [107, 353], [100, 354], [109, 354], [99, 355], [110, 355], [99, 357], [110, 357], [100, 358], [109, 358], [102, 359], [103, 359], [106, 359], [107, 359]] as const).map(([x, y]) => at(`${F}low_post`, x, y)),
  at('prop_castle_archery_target', 95, 350), at('prop_castle_archery_target', 97, 350), at('prop_castle_archery_target', 99, 350), at('prop_ashguard_straw_man_1', 110, 350), at('prop_ashguard_straw_man_2', 112, 350), at('prop_ashguard_straw_man_1', 114, 350),
  at('prop_castle_climbing_wall', 119, 351), at('prop_castle_rope_frame', 119, 354), at('prop_castle_balance_beam', 113, 354), at('prop_castle_weave_posts', 96, 358), at('prop_castle_riding_jump_red', 114, 358), at('prop_castle_riding_jump_blue', 96, 355), at('prop_ashguard_arms_rack', 93, 350),
  at('prop_ashguard_brazier', 103, 349, { moves: true }), at('prop_ashguard_brazier', 107, 349, { moves: true }), at('prop_ashguard_yard_bench', 116, 350),
  at('prop_hay_rack', 124, 359), at('prop_yard_hay', 115, 361), at('prop_cf_farm_hay_bale', 118, 359), lamp(101, 350), lamp(119, 350),
  // The garden by the small houses.
  at('prop_garden_fountain_jug', 173, 352), ...[[168, 350], [178, 350], [168, 354], [178, 354]].map(([x, y]) => at('prop_garden_yew_cone', x!, y!)), ...[[171, 350], [175, 350], [170, 354], [176, 354]].map(([x, y]) => at('prop_garden_yew_ball', x!, y!)),
  ...[[169, 351], [171, 351]].map(([x, y]) => at('prop_garden_rose_bush_red', x!, y!)), ...[[175, 351], [177, 351]].map(([x, y]) => at('prop_garden_rose_bush_white', x!, y!)), ...[[169, 354], [177, 354]].map(([x, y], i) => at(i === 0 ? 'prop_garden_rose_bush_white' : 'prop_garden_rose_bush_red', x!, y!)),
  at('prop_garden_bench', 170, 349), at('prop_garden_bench', 176, 349), at('prop_cf_hearth_well', 163, 357), lamp(166, 354), lamp(180, 354), lamp(170, 358), lamp(175, 358),
];
/** Trees inside the walls. They are drawn by the map, and nobody fells them. */
export const CASTLE_TREES: readonly { readonly art: string; readonly at: Tile }[] = [
  { art: 'tree_cf_birch_young', at: [131, 350] }, { art: 'tree_cf_oak_young', at: [151, 356] }, { art: 'tree_cf_birch_mature', at: [183, 357] }, { art: 'tree_cf_oak_mature', at: [160, 341] }, { art: 'tree_cf_oak_young', at: [93, 361] },
];

// ------------------------------------------------------------------ doors and goals
/** Doors: the open tile before each, and the next one, where people come out. */
export const CASTLE_DOOR: Tile = [138, 343], CASTLE_DOORSTEP: Tile = [138, 344], WING_DOOR: Tile = [105, 345], WING_DOORSTEP: Tile = [105, 346], GATE_DOOR: Tile = [153, 353], GATE_DOORSTEP: Tile = [153, 354], LOFT_DOOR: Tile = [170, 346], LOFT_DOORSTEP: Tile = [170, 347];
export const CASTLE_GOALS: readonly { readonly at: Tile; readonly what: string }[] = [
  { at: [147, 366], what: 'the road to the town' }, { at: [147, 359], what: 'in the gate' }, { at: [147, 353], what: 'the road through the lake' }, { at: [138, 347], what: 'the middle of the great court' },
  { at: CASTLE_DOOR, what: 'the great door' }, { at: CASTLE_DOORSTEP, what: 'the head of the great stair' }, { at: [120, 341], what: 'in the left covered way' }, { at: [120, 344], what: 'before the left covered way' },
  { at: WING_DOOR, what: 'the door of the left wing' }, { at: WING_DOORSTEP, what: 'the head of the stair to the left wing' }, { at: [104, 357], what: 'in the training ring' }, { at: [97, 353], what: 'before the targets' }, { at: [94, 358], what: 'on the riding track' }, { at: [121, 360], what: 'before the stable' },
  { at: [160, 344], what: 'in the right covered way' }, { at: LOFT_DOOR, what: 'the door of the right wing' }, { at: LOFT_DOORSTEP, what: 'before the right wing' }, { at: [170, 353], what: 'the garden' }, { at: [163, 354], what: 'the first small house' }, { at: [183, 354], what: 'the second small house' }, { at: [167, 359], what: 'the third small house' }, { at: [173, 359], what: 'the fourth small house' }, { at: [177, 359], what: 'the fifth small house' },
  { at: [110, 339], what: 'behind the left wing' }, { at: [170, 340], what: 'behind the right wing' }, { at: [130, 338], what: 'behind the main house' }, { at: GATE_DOOR, what: 'the door of the house at the gate' }, { at: GATE_DOORSTEP, what: 'before the house at the gate' }, { at: [140, 333], what: 'the shore behind the castle' }, { at: [154, 342], what: 'the foot of the stair to the wall over the sea' }, { at: [158, 359], what: 'the foot of the stair to the wall at the gate' },
];
