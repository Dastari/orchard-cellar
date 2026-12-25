/** The pieces of the high lands (wiki: Art/Art Bible/High Lands): crossings of any length, white water, ice on a shore, closed rows along a cliff, and what stands
 * alone. This file says which picture stands on which tile; the map stores them as ordinary objects, like the bridges (bridge-set.ts). It knows no map.
 *
 * Everything is walked over, through or round: no crossing here ever shuts anybody out. */

/** `ground` lies under feet, `objects` stands and sorts by its foot line. */
export interface NorthPiece {
  readonly asset: string;
  /** One picture of a list, or a group that moves by itself. */
  readonly visual: { readonly kind: 'variant'; readonly name: string; readonly frameIndex: number } | { readonly kind: 'animation'; readonly name: string };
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
/** It stands where an arch of three stands in a stone bridge of the place `fell` from west to east. `tileX` is its first tile, `tileY` the north row of a way of two. */
export function brokenArchPieces({ tileX, tileY, state }: NorthPlace & { readonly state: BrokenArch }): readonly NorthPiece[] {
  const frame = BROKEN_ARCH.indexOf(state), middle = tileX + 1;
  return [still('prop_north_broken_deck', frame, middle, tileY, 'ground'), still('prop_north_broken_back', frame, middle, tileY - 1, 'objects', true), still('prop_north_broken_front', frame, middle, tileY + 2, 'objects', true),
    ...(state === 'broken' ? [moving('prop_north_rubble', 'base', middle, tileY + 3)] : [])];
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
/** One of the four drawings: always the same one for the same tile, and never twice the same side by side. */
const drawing = (tileX: number, tileY: number): number => part(tileX * 3 + tileY * 2 + (tileX >> 2) * 2);
/** Stones and thorns that close the edge above a cliff: a whole row of them lets nobody climb or jump. */
export const brinkPieceAt = (look: NorthLook, { tileX, tileY }: NorthPlace): NorthPiece => still(`prop_north_brink_${look}`, drawing(tileX, tileY), tileX, tileY, 'objects', true);
/** Scree and fallen blocks that close the foot below it. */
export const screePieceAt = (look: NorthLook, { tileX, tileY }: NorthPlace): NorthPiece => still(`prop_north_scree_${look}`, drawing(tileX, tileY), tileX, tileY, 'objects', true);
