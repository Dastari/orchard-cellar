/** The pieces of the high lands (wiki: Art/Art Bible/High Lands): crossings of any length, white water, ice on a shore, closed rows along a cliff, and what stands
 * alone. This file says which picture stands on which tile; the map stores them as ordinary objects, like the bridges (bridge-set.ts). It knows no map.
 *
 * Everything is walked over, through or round: no crossing here ever shuts anybody out. */

/** `ground` lies under feet, `objects` stands and sorts by its foot line. */
export interface NorthPiece {
  readonly asset: string;
  /** A named state, one picture of a list, or a group that moves by itself. */
  readonly visual: { readonly kind: 'variant' | 'state'; readonly name: string; readonly frameIndex: number } | { readonly kind: 'animation'; readonly name: string };
  readonly tileX: number; readonly tileY: number;
  readonly layer: 'ground' | 'objects';
  /** Its foot stops people. Where exactly, content/object-bounds.json says. */
  readonly solid: boolean;
}
export interface NorthPlace { readonly tileX: number; readonly tileY: number }

const still = (asset: string, frameIndex: number, tileX: number, tileY: number, layer: NorthPiece['layer'] = 'objects', solid = false, name = 'base'): NorthPiece => ({ asset, visual: { kind: 'variant', name, frameIndex }, tileX, tileY, layer, solid });
const moving = (asset: string, name: string, tileX: number, tileY: number, layer: NorthPiece['layer'] = 'objects', solid = false): NorthPiece => ({ asset, visual: { kind: 'animation', name }, tileX, tileY, layer, solid });
const length = (value: number, least: number, what: string): void => { if (!Number.isInteger(value) || value < least) throw new RangeError(`${what} is at least ${least} long`); };

// ---------------------------------------------------------------- rope bridge
/** Two people pass each other on it, so its way is always two tiles wide. */
export const ROPE_BRIDGE_WIDTH = 2;
/** How deep the hand rope hangs at both ends of tile `at` of a bridge over `span` tiles: 0 at the posts, 2 in the middle. The name of the piece. */
export const ropeShape = (span: number, at: number): string => `s${Math.min(at, span - at, 2)}${Math.min(at + 1, span - at - 1, 2)}`;
/** A rope bridge. `tileX`, `tileY` is the first tile over the gorge, in its north row or west column; the posts stand on the last tile of firm ground at both ends. */
export function ropeBridgePieces({ along, tileX, tileY, span }: NorthPlace & { /** It runs from north to south. */ readonly along: boolean; readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a rope bridge');
  const pieces: NorthPiece[] = [];
  for (let at = 0; at < span; at += 1) for (let side = 0; side < ROPE_BRIDGE_WIDTH; side += 1) {
    pieces.push(still('prop_north_rope_deck', (along ? 16 : 0) + side * 8 + (at * 5 + 3) % 8, along ? tileX + side : tileX + at, along ? tileY + at : tileY + side, 'ground'));
  }
  if (along) {
    for (const [end, y] of [['north', tileY - 1], ['south', tileY + span]] as const) pieces.push(moving(`prop_north_rope_post_${end}`, 'w', tileX - 1, y, 'objects', true), moving(`prop_north_rope_post_${end}`, 'e', tileX + 2, y, 'objects', true));
    for (let at = 0; at < span; at += 1) pieces.push(moving('prop_north_rope_west', ropeShape(span, at), tileX, tileY + at), moving('prop_north_rope_east', ropeShape(span, at), tileX + 1, tileY + at));
    return pieces;
  }
  for (const [row, y] of [['far', tileY - 1], ['near', tileY + 1]] as const) {
    pieces.push(moving(`prop_north_rope_post_${row}`, 'w', tileX - 1, y, 'objects', true), moving(`prop_north_rope_post_${row}`, 'e', tileX + span, y, 'objects', true));
    for (let at = 0; at < span; at += 1) pieces.push(moving(`prop_north_rope_${row}`, ropeShape(span, at), tileX + at, y));
  }
  return pieces;
}

// ---------------------------------------------------------------- log, ferry, broken bridge, snow walls, flags, aqueduct
/** A felled giant from bank to bank, west to east, one tile of way with a rope to hold on to. `tileX` is the first tile of water. */
export function logBridgePieces({ tileX, tileY, span }: NorthPlace & { readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a log');
  const pieces = [still('prop_north_log_root', 0, tileX - 1, tileY, 'ground'), still('prop_north_log_crown', 0, tileX + span, tileY, 'ground')];
  for (let at = 0; at < span; at += 1) {
    pieces.push(still('prop_north_log', at % 4, tileX + at, tileY, 'ground'));
    pieces.push(moving('prop_north_log_line', at === span - 1 ? at % 2 === 0 ? 'end' : 'endhang' : at % 2 === 0 ? 'stick' : 'hang', tileX + at, tileY - 1));
  }
  return pieces;
}
/** How far the landings reach out over the water, and how long the boat is. */
export const FERRY_LANDING = 2, FERRY_LONG = 4;
/** A ferry on its rope over a river from west to east, two tiles deep. `tileX` is the first tile of water, `at` where the west end of the boat lies, in tiles from there. */
export function ferryPieces({ tileX, tileY, span, at }: NorthPlace & { readonly span: number; readonly at: number }): readonly NorthPiece[] {
  length(span, FERRY_LANDING * 2 + FERRY_LONG, 'the water under a ferry');
  if (!Number.isInteger(at) || at < FERRY_LANDING || at > span - FERRY_LANDING - FERRY_LONG) throw new RangeError('the ferry lies between its landings');
  const pieces: NorthPiece[] = [], east = tileX + span - 1;
  for (const middle of [tileX, east]) pieces.push(still('prop_north_landing', 0, middle, tileY + 1, 'ground'));
  pieces.push(still('prop_north_ferry_post', 0, tileX, tileY, 'objects', true), still('prop_north_ferry_post', 1, east, tileY, 'objects', true));
  for (let step = 1; step < span - 1; step += 1) if (step < at || step >= at + FERRY_LONG) pieces.push(moving('prop_north_ferry_rope', 'base', tileX + step, tileY));
  const boat = tileX + at + FERRY_LONG / 2 - 1;
  pieces.push(moving('prop_north_ferry_back', 'base', boat, tileY), moving('prop_north_ferry_front', 'base', boat, tileY + 1));
  return pieces;
}
/** The arch of the long bridge that fell. People cross it in every state; mended it is only wider and quicker. */
export const BROKEN_ARCH = ['broken', 'mending', 'whole'] as const;
export type BrokenArch = typeof BROKEN_ARCH[number];
/** It stands where an arch of three stands in a stone bridge of the place `fell` from west to east. `tileX` is its first tile, `tileY` the north row of a way of two or three. */
export function brokenArchPieces({ tileX, tileY, state, width = 2 }: NorthPlace & { readonly state: BrokenArch; readonly width?: 2 | 3 }): readonly NorthPiece[] {
  const frame = BROKEN_ARCH.indexOf(state), middle = tileX + 1;
  return [still(`prop_north_broken_deck${width === 3 ? '_wide' : ''}`, frame, middle, tileY, 'ground'), still('prop_north_broken_back', frame, middle, tileY - 1, 'objects', true), still('prop_north_broken_front', frame, middle, tileY + width, 'objects', true),
    ...(state === 'broken' ? [moving('prop_north_rubble', 'base', middle, tileY + width + 1)] : [])];
}
/** A wall of cut snow, one tile deep (west to east) or one tile wide (north to south), from its first tile. `cut` is the side of the road beside a wall that runs north. */
export function snowWallPieces({ along, tileX, tileY, long, cut = 'east' }: NorthPlace & { readonly along: boolean; readonly long: number; readonly cut?: 'east' | 'west' }): readonly NorthPiece[] {
  length(long, 2, 'a wall of snow');
  const set = along ? `prop_north_snow_side_${cut === 'east' ? 'west' : 'east'}` : 'prop_north_snow_wall';
  return Array.from({ length: long }, (_, at) => {
    const end = at === 0 ? 0 : at === long - 1 ? 1 : null, x = along ? tileX : tileX + at, y = along ? tileY + at : tileY;
    // From north to south the drawing counts from the south end.
    return end === null ? still(set, along ? 3 - (at - 1) % 4 : (at - 1) % 4, x, y, 'objects', true) : still(`${set}_end`, end, x, y, 'objects', true);
  });
}
/** Lengths of a line of flags, from pole to pole. */
export const FLAG_LINES = [2, 3, 4, 6] as const;
export function flagLinePieces({ tileX, tileY, long, snow = false }: NorthPlace & { readonly long: typeof FLAG_LINES[number]; readonly snow?: boolean }): readonly NorthPiece[] {
  if (!FLAG_LINES.includes(long)) throw new RangeError('no line of flags is that long');
  const pole = `prop_north_flag_pole${snow ? '_snow' : ''}`;
  return [still(pole, 0, tileX, tileY, 'objects', true), still(pole, 0, tileX + long, tileY, 'objects', true), ...Array.from({ length: long }, (_, at) => moving('prop_north_flags', `n${long}i${at}`, tileX + at, tileY))];
}
/** The arches of a ruined aqueduct, three tiles each: two feet and a way through. */
export const AQUEDUCT_ARCHES = ['left', 'whole', 'broken', 'right'] as const;
export const aqueductPieces = ({ tileX, tileY, arches, snow = false }: NorthPlace & { readonly arches: readonly typeof AQUEDUCT_ARCHES[number][]; readonly snow?: boolean }): readonly NorthPiece[] =>
  arches.map((arch, at) => still(`prop_north_aqueduct${snow ? '_snow' : ''}`, AQUEDUCT_ARCHES.indexOf(arch), tileX + at * 3 + 1, tileY, 'objects', true));

// ---------------------------------------------------------------- zip line, rope ladder, trestle, balloon
/** Pixels over the ground at which the rope leaves its upper post and arrives at the lower one. */
export const ZIP_HIGH = 36, ZIP_LOW = 32;
/** How far the rope may fall within one tile, in pixels. The posts bring the first and the last tile of rope along. */
export const ZIP_FALLS = [0, 4, 8, 12, 16] as const;
/** The fall of each tile of a rope that comes down `all` pixels over `tiles` tiles: steep first, then flatter, never steeper than the drawings. */
export function zipFalls(all: number, tiles: number): readonly number[] {
  if (!Number.isInteger(tiles) || tiles < 1 || all % 4 !== 0 || all < 0 || all > tiles * 16) throw new RangeError('a rope falls at most one tile for each tile it is long');
  const falls: number[] = []; let owed = 0, sum = 0;
  for (let at = 0; at < tiles; at += 1) { const want = all / tiles * (tiles > 1 ? 1.5 - at / (tiles - 1) : 1) + owed, fall = Math.max(0, Math.min(16, Math.round(want / 4) * 4)); falls.push(fall); owed = want - fall; sum += fall; }
  falls.sort((one, two) => two - one);
  while (sum !== all) { const more = sum < all, at = more ? falls.findIndex(fall => fall < 16) : falls.findLastIndex(fall => fall > 0); falls[at]! += more ? 4 : -4; sum += more ? 4 : -4; falls.sort((one, two) => two - one); }
  return falls;
}
export interface ZipEnd extends NorthPlace { readonly elevation: number }
/** A rope from a high place to a low one, to the west or to the east. Its tiles are counted as one sees them: a place on height 4 is drawn four rows further north. All pieces but the upper post belong to the height of the lower one. */
export function zipLinePieces(high: ZipEnd, low: ZipEnd): { readonly high: NorthPiece; readonly low: readonly NorthPiece[] } {
  const east = low.tileX > high.tileX, step = east ? 1 : -1, tiles = Math.abs(low.tileX - high.tileX) - 3; if (tiles < 1) throw new RangeError('the posts of a zip line stand too near');
  // Rows as the ground of the lower place has them.
  const row = high.tileY - (high.elevation - low.elevation); let top = (row + 1) * 16 - ZIP_HIGH;
  const pieces: NorthPiece[] = [still('prop_north_zip_foot', east ? 0 : 1, low.tileX, low.tileY, 'objects', true), still('prop_north_straw', 0, low.tileX - step * 2, low.tileY, 'ground')];
  zipFalls((low.tileY + 1) * 16 - ZIP_LOW - top, tiles).forEach((fall, at) => {
    const foot = Math.ceil(top / 16); pieces.push(moving('prop_north_zip_rope', `${east ? 'e' : 'w'}${fall}h${foot * 16 - top}`, high.tileX + step * (at + 2), foot - 1)); top += fall;
  });
  return { high: moving('prop_north_zip_head', east ? 'e' : 'w', high.tileX, high.tileY, 'objects', true), low: pieces };
}
/** A rope ladder on a wall of `steps` storeys. `tileX`, `tileY` is the tile at the foot of the wall; `top` belongs to the height above. */
export function ladderPieces({ tileX, tileY, steps }: NorthPlace & { readonly steps: number }): { readonly top: NorthPiece; readonly wall: readonly NorthPiece[] } {
  length(steps, 1, 'a rope ladder');
  return { top: still('prop_north_ladder_top', 0, tileX, tileY - 1), wall: Array.from({ length: steps }, (_, at) => moving(at === 0 ? 'prop_north_ladder_end' : 'prop_north_ladder', 'base', tileX, tileY - 1 - at)) };
}
/** Trestles below a track that runs from west to east over a gorge, two to four storeys deep. The track itself is that of the railway. */
export function trestlePieces({ tileX, tileY, span, steps }: NorthPlace & { readonly span: number; readonly steps: 2 | 3 | 4 }): readonly NorthPiece[] {
  length(span, 1, 'a trestle'); if (![2, 3, 4].includes(steps)) throw new RangeError('a trestle is two to four storeys high');
  return Array.from({ length: span }, (_, at) => still(`prop_north_trestle_${steps}`, at % 2 === 0 ? 1 : 0, tileX + at, tileY));
}
/** Boards beside a track, one tile deep, of any length. */
export const haltStagePieces = ({ tileX, tileY, long }: NorthPlace & { readonly long: number }): readonly NorthPiece[] => { length(long, 2, 'the stage of a halt'); return Array.from({ length: long }, (_, at) => still('prop_north_halt_stage', at === 0 ? 0 : at === long - 1 ? 1 : 2 + at % 2, tileX + at, tileY, 'ground')); };
export const BALLOON_COLOURS = ['red', 'blue', 'gold'] as const;
/** A balloon at rest on its landing place, six tiles wide and four deep, held by four ropes. The balloon hangs over the border of `tileX` and the next tile. */
export function balloonPlacePieces({ tileX, tileY, colour, snow = false }: NorthPlace & { readonly colour: typeof BALLOON_COLOURS[number]; readonly snow?: boolean }): readonly NorthPiece[] {
  return [still(`prop_north_balloon_place${snow ? '_snow' : ''}`, 0, tileX, tileY + 1, 'ground'), still('prop_north_balloon_shadow', 0, tileX, tileY, 'ground'), moving(`prop_north_balloon_${colour}`, 'base', tileX, tileY, 'objects', true), still('prop_north_balloon_front', 0, tileX, tileY),
    ...[-1, 0].flatMap(row => [still('prop_north_tether', 0, tileX - 2, tileY + row, 'objects', true), still('prop_north_tether', 1, tileX + 2, tileY + row, 'objects', true)])];
}

// ---------------------------------------------------------------- landing places for boats
/** Hewn from the rock of a cove, cut into a shelf of ice, or boards on posts over black sand. */
export const LANDING_LOOKS = ['rock', 'ice', 'black'] as const;
export type LandingLook = typeof LANDING_LOOKS[number];
/** One tile of a landing place, or null. Its edge falls to the water on every side where water begins. */
export function landingPieceAt(look: LandingLook, landing: NorthTiles, water: NorthTiles, tileX: number, tileY: number): NorthPiece | null {
  if (!landing(tileX, tileY)) return null;
  const mask = SIDES.reduce((sum, [x, y], side) => !landing(tileX + x, tileY + y) && water(tileX + x, tileY + y) ? sum | 1 << side : sum, 0);
  return still(`prop_north_landing_${look}`, mask * 2 + ((tileX + tileY) & 1), tileX, tileY, 'ground');
}
/** Steps down to the boats in the south edge, and the small waves before it. */
export const landingStepsPiece = (look: LandingLook, { tileX, tileY }: NorthPlace): NorthPiece => still('prop_north_landing_steps', LANDING_LOOKS.indexOf(look), tileX, tileY, 'ground');
export const landingSurfPiece = ({ tileX, tileY }: NorthPlace): NorthPiece => moving('prop_north_landing_surf', 'base', tileX, tileY, 'ground');

// ---------------------------------------------------------------- what is painted over tiles
export type NorthTiles = (tileX: number, tileY: number) => boolean;
const part = (value: number): number => ((value % 4) + 4) % 4;
/** White water on one tile of a river that runs south or east, or null where there is none. The pattern repeats after four tiles; its edge fades where calm water or land begins. */
export function rapidsPieceAt(white: NorthTiles, flow: 'south' | 'east', tileX: number, tileY: number): NorthPiece | null {
  if (!white(tileX, tileY)) return null;
  const south = flow === 'south', at = (across: number, down: number): boolean => (south ? white(tileX + across, tileY + down) : white(tileX + down, tileY - across));
  const left = at(-1, 0), right = at(1, 0), first = at(0, -1), last = at(0, 1), set = `prop_north_rapids_${south ? 's' : 'e'}_`;
  return moving(!left && !right ? `${set}o` : `${set}${!left ? 'l' : !right ? 'r' : 'm'}${!first ? 'a' : !last ? 'z' : 'm'}`, `p${part(tileY) * 4 + part(tileX)}`, tileX, tileY, 'ground');
}
/** The four sides, then the corners where only the tile across is land. */
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const, CORNERS = [[1, -1, 3], [1, 1, 6], [-1, 1, 12], [-1, -1, 9]] as const;
/** What stands along the water, each once, in the order of its drawings: a corner is only drawn where neither side next to it is land. */
export const ICE_EDGES: readonly number[] = Array.from({ length: 256 }, (_, mask) => mask).filter(mask => mask > 0 && CORNERS.every(([, , sides], corner) => (mask & 16 << corner) === 0 || (mask & sides) === 0));
/** Ice along the shore on one tile of water, or null in open water and on land. */
export function iceEdgePieceAt(water: NorthTiles, tileX: number, tileY: number): NorthPiece | null {
  if (!water(tileX, tileY)) return null;
  let mask = 0; SIDES.forEach(([x, y], side) => { if (!water(tileX + x, tileY + y)) mask |= 1 << side; });
  CORNERS.forEach(([x, y, sides], corner) => { if ((mask & sides) === 0 && !water(tileX + x, tileY + y)) mask |= 16 << corner; });
  return mask === 0 ? null : still('prop_north_ice_edge', ICE_EDGES.indexOf(mask) * 2 + ((tileX + tileY) & 1), tileX, tileY, 'ground');
}
/** The looks of high borders. */
export const NORTH_LOOKS = ['moor', 'snow', 'dark', 'jungle'] as const;
export type NorthLook = typeof NORTH_LOOKS[number];
/** One of the eight drawings of a closed row along a cliff: always the same one for the same tile, and never twice the same side by side. */
const rowDrawing = (tileX: number, tileY: number): number => (((tileX * 3 + tileY * 5 + (tileX >> 3) * 2) % 8) + 8) % 8;
/** Stones and thorns that close the edge above a cliff: a whole row of them lets nobody climb or jump. */
export const brinkPieceAt = (look: NorthLook, { tileX, tileY }: NorthPlace): NorthPiece => still(`prop_north_brink_${look}`, rowDrawing(tileX, tileY), tileX, tileY, 'objects', true);
/** Scree and fallen blocks that close the foot below it. */
export const screePieceAt = (look: NorthLook, { tileX, tileY }: NorthPlace): NorthPiece => still(`prop_north_scree_${look}`, rowDrawing(tileX, tileY), tileX, tileY, 'objects', true);

// ---------------------------------------------------------------- closed rows inside a land
/** What closes a bend of a land. Every tile of the row has its own piece, so a row has any width, any direction and any shape. */
export const ROW_LOOKS = ['log', 'root', 'thorn', 'heather', 'bones', 'hut', 'crystal', 'silver', 'curtain', 'stalk', 'iron', 'glass', 'ice', 'reed', 'cane', 'dune'] as const;
/** These two know their neighbours: a dry stone wall with turf inside, and a ditch of black water. */
export const JOINED_ROW_LOOKS = ['wall', 'ditch'] as const;
export type RowLook = typeof ROW_LOOKS[number] | typeof JOINED_ROW_LOOKS[number];
/** The joints of a thin wall, in the order of their pictures: north 1, east 2, south 4, west 8. */
const JOINTS = [7, 11, 13, 14, 15];
/** The piece for one tile of a closed row, or null outside of it. `shut` says which tiles the row has. Low at its edge, high inside; never the same twice side by side. */
export function rowPieceAt(look: RowLook, shut: NorthTiles, tileX: number, tileY: number): NorthPiece | null {
  if (!shut(tileX, tileY)) return null;
  const mask = SIDES.reduce((sum, [x, y], side) => shut(tileX + x, tileY + y) ? sum | 1 << side : sum, 0);
  // Where three or four arms of a wall of one tile meet there is no inside for turf: such joints are stone all over.
  const joint = look === 'wall' ? JOINTS.indexOf(mask) : -1;
  if (joint >= 0 && !CORNERS.some(([x, y]) => shut(tileX + x, tileY + y) && shut(tileX + x, tileY) && shut(tileX, tileY + y))) return still('prop_north_row_wall', 32 + joint * 2 + ((tileX + tileY) & 1), tileX, tileY, 'objects', true);
  if (look === 'wall' || look === 'ditch') return still(`prop_north_row_${look}`, mask * 2 + ((tileX + tileY) & 1), tileX, tileY, look === 'ditch' ? 'ground' : 'objects', true);
  return still(`prop_north_row_${look}`, (mask === 15 ? 4 : 0) + ((tileX + (tileY & 1) * 2 + (tileX >> 3)) & 3), tileX, tileY, 'objects', true);
}

// ---------------------------------------------------------------- stones and steps in the water
export const STEPPING_STONES = 5;
/** One stone in every tile of a way through flat water, from west to east or from north to south. No two alike follow each other. */
export function steppingStonePieces({ along, tileX, tileY, span }: NorthPlace & { readonly along: boolean; readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a row of stones'); const start = (tileX * 2 + tileY) % STEPPING_STONES + STEPPING_STONES;
  return Array.from({ length: span }, (_, at) => moving('prop_north_stepping_stone', `k${(start + at * 3) % STEPPING_STONES}`, along ? tileX : tileX + at, along ? tileY + at : tileY, 'ground'));
}
/** Broad old steps with a hand of water over them, for walkers from north to south. */
export function wetStepPieces({ tileX, tileY, wide, long }: NorthPlace & { readonly wide: number; readonly long: number }): readonly NorthPiece[] {
  length(wide, 2, 'the side of drowned steps'); length(long, 1, 'a flight of drowned steps');
  return Array.from({ length: wide * long }, (_, at) => { const x = at % wide, y = Math.floor(at / wide); return moving('prop_north_wet_step', `${x === 0 ? 'l' : x === wide - 1 ? 'r' : 'm'}${(x * 3 + y) % 4}`, tileX + x, tileY + y, 'ground'); });
}

// ---------------------------------------------------------------- lift, baskets
/** Storeys a lift needs at the least: its cage alone is three high. */
export const LIFT_LEAST = 2;
/** The cage and its own ropes cover so many rows; on a wall of two storeys hangs one with shorter ropes. */
const LIFT_CAGE = 3;
/** A lift on a wall of `steps` storeys, its cage at rest below. `tileX`, `tileY` is the tile at the foot of the wall; `top` belongs to the height above. The cage has a front, so that somebody can stand in it. */
export function liftPieces({ tileX, tileY, steps, rides = false }: NorthPlace & { readonly steps: number; /** A passage moves the cage, the weight and the ropes here; the map has only the head. */ readonly rides?: boolean }): { readonly top: NorthPiece; readonly wall: readonly NorthPiece[] } {
  length(steps, LIFT_LEAST, 'a lift'); const cage = steps < LIFT_CAGE ? 'prop_north_lift_cage_low' : 'prop_north_lift_cage';
  return { top: moving('prop_north_lift_head', 'base', tileX, tileY - 1, 'objects', true), wall: rides ? [] : [moving('prop_north_lift_weight', 'base', tileX + 2, tileY - steps + 1), ...Array.from({ length: Math.max(0, steps - LIFT_CAGE) }, (_, at) => moving('prop_north_lift_rope', 'base', tileX, tileY - steps + at)),
    moving(cage, 'base', tileX, tileY - 1), moving(`${cage}_front`, 'base', tileX, tileY - 1)] };
}
/** Baskets on a level rope between two places of the same height. `tileX` is the western post, `at` how many tiles east of it the basket hangs; without it the map has no basket, for a passage moves it. */
export function basketLinePieces({ tileX, tileY, span, at }: NorthPlace & { readonly span: number; readonly at?: number }): readonly NorthPiece[] {
  length(span, 4, 'a line for baskets'); if (at !== undefined && (!Number.isInteger(at) || at < 2 || at > span - 2)) throw new RangeError('the basket hangs between the posts');
  const top = 16 - ZIP_HIGH, foot = Math.ceil(top / 16);
  return [moving('prop_north_zip_head', 'e', tileX, tileY, 'objects', true), moving('prop_north_zip_head', 'w', tileX + span, tileY, 'objects', true), ...Array.from({ length: span - 3 }, (_, tile) => moving('prop_north_zip_rope', `e0h${foot * 16 - top}`, tileX + tile + 2, tileY + foot - 1)),
    ...(at === undefined ? [] : [moving('prop_north_basket', 'base', tileX + at, tileY), moving('prop_north_basket_front', 'base', tileX + at, tileY)])];
}
/** The same from north to south: `tileY` is the northern post, `at` how many tiles south of it the basket hangs. */
export function basketLineDownPieces({ tileX, tileY, span, at }: NorthPlace & { readonly span: number; readonly at?: number }): readonly NorthPiece[] {
  length(span, 4, 'a line for baskets'); if (at !== undefined && (!Number.isInteger(at) || at < 2 || at > span - 2)) throw new RangeError('the basket hangs between the posts');
  return [moving('prop_north_basket_post', 'base', tileX, tileY, 'objects', true), moving('prop_north_basket_post', 'base', tileX, tileY + span, 'objects', true), ...Array.from({ length: span }, (_, tile) => moving('prop_north_basket_rope', 'base', tileX, tileY + tile + 1)),
    ...(at === undefined ? [] : [moving('prop_north_basket', 'base', tileX, tileY + at), moving('prop_north_basket_front', 'base', tileX, tileY + at)])];
}

// ---------------------------------------------------------------- the lines on which one rides
/** What a passage of the sea content needs to know of such a line: the craft, its corners with the height of the ground at each, and the tiles where one gets in and out. */
export interface RideLine { readonly craft: 'basket' | 'cage' | 'slide'; readonly look: string; readonly places: number; readonly line: readonly (readonly [number, number])[]; readonly high: readonly number[]; readonly ends: readonly [readonly [number, number], readonly [number, number]]; readonly oneWay?: true }
/** The ride of `liftPieces` with `rides`: from the foot of the wall up to its edge. `elevation` is the height of the ground at the foot. Its upper end is the tile of the head, so that whoever stands above the edge is nearer to it than to the foot. */
export function liftRide({ tileX, tileY, steps, elevation }: ZipEnd & { readonly steps: number }): RideLine {
  length(steps, LIFT_LEAST, 'a lift'); return { craft: 'cage', look: steps < LIFT_CAGE ? 'low' : 'plain', places: 3, line: [[tileX, tileY], [tileX, tileY]], high: [elevation, elevation + steps], ends: [[tileX, tileY], [tileX, tileY - 1]] };
}
/** The ride of `basketLinePieces` or, with `down`, of `basketLineDownPieces`: from post to post, one tile clear of each. */
export function basketRide({ tileX, tileY, span, elevation, down = false }: ZipEnd & { readonly span: number; readonly down?: boolean }): RideLine {
  length(span, 4, 'a line for baskets'); const at = (tiles: number): readonly [number, number] => down ? [tileX, tileY + tiles] : [tileX + tiles, tileY];
  return { craft: 'basket', look: 'plain', places: 2, line: [at(2), at(span - 2)], high: [elevation, elevation], ends: [at(1), at(span - 1)] };
}
/** The ride of `zipLinePieces`: along its rope, from the upper post to the straw before the lower one. */
export function zipRide(high: ZipEnd, low: ZipEnd): RideLine {
  zipLinePieces(high, low); const step = low.tileX > high.tileX ? 1 : -1;
  return { craft: 'slide', look: 'plain', places: 1, line: [[high.tileX + step * 2, high.tileY], [low.tileX - step * 2, low.tileY]], high: [high.elevation, low.elevation], ends: [[high.tileX + step, high.tileY], [low.tileX - step * 2, low.tileY]], oneWay: true };
}

// ---------------------------------------------------------------- over hot rock, over a gorge
/** Basalt that is still warm at its edge, or black glass. */
export const CAUSEWAY_LOOKS = ['hot', 'glass'] as const;
/** One tile of a causeway, or null: it may be painted in any shape. An edge falls to what flows wherever the causeway ends and `flow` begins. */
export function causewayPieceAt(look: typeof CAUSEWAY_LOOKS[number], way: NorthTiles, flow: NorthTiles, tileX: number, tileY: number): NorthPiece | null {
  if (!way(tileX, tileY)) return null;
  const mask = SIDES.reduce((sum, [x, y], side) => !way(tileX + x, tileY + y) && flow(tileX + x, tileY + y) ? sum | 1 << side : sum, 0);
  return still(`prop_north_causeway_${look}`, mask * 4 + ((tileX * 3 + tileY * 5) % 4 + 4) % 4, tileX, tileY, 'ground');
}
/** The stalk of a fallen giant cap over a gorge, one tile wide, from west to east. `tileX` is the first tile over the gorge. One steps on at its foot and off beside the cap. */
export function stalkBridgePieces({ tileX, tileY, span }: NorthPlace & { readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a fallen stalk');
  return [still('prop_north_stalk_foot', 0, tileX - 1, tileY, 'ground'), ...Array.from({ length: span + 1 }, (_, at) => still('prop_north_stalk', at % 4, tileX + at, tileY, 'ground')), still('prop_north_stalk_cap', 0, tileX + span + 1, tileY, 'objects', true)];
}
export const LIGHT_BRIDGE_WIDTH = 3;
/** A bridge of light over a gorge, three tiles wide, from west to east, with a fork that sounds at each end. `tileX`, `tileY` is the first tile over the gorge in its north row. */
export function lightBridgePieces({ tileX, tileY, span }: NorthPlace & { readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a bridge of light');
  return [...(['far', 'mid', 'near'] as const).flatMap((row, side) => Array.from({ length: span }, (_, at) => moving('prop_north_light_deck', `${row}${at % 4}`, tileX + at, tileY + side, 'ground'))),
    moving('prop_north_fork', 'on', tileX - 2, tileY - 1, 'objects', true), moving('prop_north_fork', 'on', tileX + span + 1, tileY - 1, 'objects', true)];
}
/** The same from north to south. `tileX`, `tileY` is the first tile over the gorge in its west column; one fork stands west of the north end, one east of the south end. */
export function lightBridgeDownPieces({ tileX, tileY, span }: NorthPlace & { readonly span: number }): readonly NorthPiece[] {
  length(span, 1, 'a bridge of light');
  return [...(['far', 'mid', 'near'] as const).flatMap((row, side) => Array.from({ length: span }, (_, at) => moving('prop_north_light_deck_down', `${row}${at % 4}`, tileX + side, tileY + at, 'ground'))),
    moving('prop_north_fork', 'on', tileX - 2, tileY - 1, 'objects', true), moving('prop_north_fork', 'on', tileX + 4, tileY + span, 'objects', true)];
}
