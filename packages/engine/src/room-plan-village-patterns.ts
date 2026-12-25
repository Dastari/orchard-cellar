import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { HOME_RAMPS } from './home-room-patterns.js';
import { hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** Walls, floors and steps of the houses of a village: panelling, stone black with soot, boards. Colours of the Art Bible. */
const { timber, oldwood } = HOME_RAMPS;
const limewash = ramp('54404a 86706c b59d8a d8c5a8 efe1c4 fbf3de fffdf2');

const { sagecloth, oxblood, harbour } = HOME_RAMPS;
const honeystone = ramp('2a1c2a 4d3a42 75605d 9c8779 c1ae95 e0d1b3 f6ecd2'), panes = ramp('24424c 3f6a70 6d9b9a 9cc4ba c6e2d2 e8f6e8'), leafage = ramp('16302c 24493a 3c6a45 5f8f50 90b565 c4d98c'),
  goldleaf = ramp('2a1420 54281f 84471f b06f28 d49a3c edc463 fbe8a0');

/** Panels to the height of a chair back, a rail with a groove, plaster between posts above it. `paint` is what the panels have, `smoke` how dark the plaster became. */
const wainscot = ({ paint, smoke, frieze }: { readonly paint: Ramp; readonly smoke: number; readonly frieze?: Ramp }): WallPattern => ({ u, v, height }) => {
  const down = height - v, shade = down < 6 ? -0.12 : 0;
  if (v < 0.5) return tone(paint, 0.05);
  if (down < 3.4) return tone(timber, down < 0.6 ? 0.2 : down < 1.4 ? 0.72 : 0.5);
  const post = mod(u + 3, 48);
  if (post < 6 && v > 21) return tone(timber, post < 0.6 || post > 5.4 ? 0.14 : (post < 1.8 ? 0.62 : 0.48) - (noise(v * 0.16 + 9, post * 1.4, 5) > 0.68 ? 0.12 : 0) + shade);
  if (v >= 21 && v < 24) return tone(paint, v > 23 ? 0.8 : v > 21.8 ? 0.58 : 0.16);
  if (v < 3) return tone(paint, v > 2.4 ? 0.66 : 0.36);
  if (v < 21) {
    const panel = mod(u + 3, 12), edge = Math.min(panel, 12 - panel, v - 3, 21 - v);
    if (edge < 1.4) return tone(paint, 0.5 + (panel < 0.7 ? 0.14 : 0));
    if (edge < 2) return tone(paint, panel < 6 && v > 4 ? 0.12 : 0.26);
    if (edge < 2.8) return tone(paint, v > 17 || panel < 3.4 ? 0.3 : 0.6);
    return tone(paint, 0.42 - (noise(u * 0.7, v * 0.12, 6) > 0.66 ? 0.12 : 0));
  }
  if (v < 24.6) return tone(limewash, 0.3);
  // A band of small leaves under the beam, put on with a stencil.
  if (frieze !== undefined && down > 6 && down < 14) {
    if (down < 7 || down > 13) return tone(frieze, 0.5);
    const leaf = mod(u, 9) - 4.5, up = down - 10;
    if (Math.abs(leaf) + Math.abs(up) * 1.6 < 2.6) return tone(frieze, Math.abs(up) < 0.4 ? 0.36 : 0.62);
    if (Math.abs(Math.abs(leaf) - 4.5) < 0.6 && Math.abs(up) < 1.2) return tone(goldleaf, 0.68);
  }
  const broad = noise(u / 22 + 40, v / 16, 7), dark = down < 12 ? 0.1 : 0;
  return tone(limewash, smoke + (broad > 0.62 ? 0.1 : broad < 0.34 ? -0.1 : 0) - dark + shade);
};
/** Thick field stone, black with soot towards the roof, with an oak beam to hang things from. */
const smithyStone: WallPattern = ({ u, v, height }) => {
  const down = height - v, soot = (down < 26 ? (26 - down) * 0.011 : 0) + (noise(u / 18 + 6, v / 14, 71) > 0.6 ? 0.08 : 0);
  if (v < 0.5) return tone(honeystone, 0.04);
  if (down < 4) return tone(timber, down < 0.6 ? 0.16 : down < 1.6 ? 0.62 : 0.42);
  if (down < 5) return tone(honeystone, 0.1);
  const row = Math.floor(v / 6), up = mod(v, 6), along = u + 400 + hash(row, 72) * 40, wide = 11 + hash(row, 73) * 4, stone = Math.floor(along / wide), side = mod(along, wide);
  if (up < 0.6 || side < 0.6) return tone(honeystone, 0.2 - soot * 0.4);
  const face = hash(stone, row, 74);
  return tone(honeystone, 0.48 + (face - 0.5) * 0.2 + (up > 5.2 || side < 1.4 ? 0.12 : 0) - (up < 1.4 ? 0.08 : 0) - soot);
};
/** Upright pine boards with a batten over every joint; knots, and a rail for hanging. */
const joinerBoards: WallPattern = ({ u, v, height }) => {
  const down = height - v, shade = down < 6 ? -0.12 : 0;
  if (v < 0.5) return tone(oldwood, 0.05);
  if (down < 3.4) return tone(timber, down < 0.6 ? 0.2 : down < 1.4 ? 0.72 : 0.5);
  if (v < 4) return tone(timber, v > 3.2 ? 0.7 : 0.4);
  const board = Math.floor((u + 400) / 10), side = mod(u + 400, 10);
  if (side < 2) return tone(oldwood, (side < 0.5 ? 0.24 : side < 1.2 ? 0.86 : 0.64) + shade);
  if (side < 2.6) return tone(oldwood, 0.36 + shade);
  const knot = Math.hypot(side - 6, (v - 8 - hash(board, 81) * 34) * 0.6);
  if (knot < 1.1) return tone(oldwood, 0.3);
  return tone(oldwood, 0.68 + (hash(board, 82) - 0.5) * 0.12 - (noise(side * 1.3 + board * 5, v * 0.1, 83) > 0.66 ? 0.12 : 0) - (knot < 2 ? 0.1 : 0) + shade);
};
/** A glasshouse by daylight: painted ribs on a low wall of field stone, old panes, and the hedge outside. The night of the room makes the panes dark. */
const greenhouseGlass: WallPattern = (at) => {
  const { u, v, height } = at, down = height - v;
  if (v < 13) return v > 11.4 ? tone(honeystone, v > 12.4 ? 0.86 : 0.6) : smithyStone({ ...at, height: 60 });
  if (down < 3.4) return tone(sagecloth, down < 0.6 ? 0.16 : down < 1.4 ? 0.78 : 0.52);
  const rib = mod(u + 800, 20), bar = mod(v - 13, 15);
  if (rib < 2.4) return tone(sagecloth, rib < 0.5 ? 0.16 : rib < 1.4 ? 0.84 : 0.56);
  if (bar < 1.4) return tone(sagecloth, bar < 0.5 ? 0.24 : 0.74);
  const pane = Math.floor((u + 800) / 20) * 7 + Math.floor((v - 13) / 15), hedge = 24 + noise(u * 0.09, 3, 91) * 16 + noise(u * 0.4, 5, 92) * 4;
  if (mod(u * 0.8 + v + hash(pane, 93) * 9, 26) < 1.8) return tone(panes, 0.95);
  if (v < hedge) return tone(leafage, 0.42 + (noise(u * 0.45, v * 0.45, 94) > 0.55 ? 0.16 : 0) + (v > hedge - 1.6 ? 0.14 : 0));
  return tone(panes, 0.62 + (v - 30) * 0.007 + (hash(pane, 95) - 0.5) * 0.1);
};
export const VILLAGE_WALLS = {
  inn_wainscot: wainscot({ paint: timber, smoke: 0.56 }), smithy_stone: smithyStone, store_panels: wainscot({ paint: sagecloth, smoke: 0.66 }),
  joiner_boards: joinerBoards, loom_panels: wainscot({ paint: oxblood, smoke: 0.7, frieze: harbour }), greenhouse_glass: greenhouseGlass,
} as const satisfies Partial<Record<RoomWall, WallPattern>>;

const underWall = (foot: number): number => (foot < 4 ? 0.16 : 0);
/** Wide oak boards, waxed and walked smooth. */
const innBoards: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 9), q = mod(y, 9), along = x + hash(row, 51) * 90, board = Math.floor(along / 78), end = mod(along, 78);
  if (q < 0.5 || end < 0.5) return tone(oldwood, 0.2 - underWall(foot));
  if (q > 3.6 && q < 4.6 && (Math.abs(end - 2.6) < 0.6 || Math.abs(end - 75.6) < 0.6)) return tone(oldwood, 0.24);
  return tone(oldwood, 0.45 + (hash(board, row, 52) - 0.5) * 0.12 + (q < 1 ? 0.12 : 0) - (noise(along * 0.09, q * 1.2 + row * 5, 53) > 0.74 ? 0.11 : 0) - underWall(foot));
};
/** Dark setts, laid in rows and rounded by boots. Cinders lie between them. */
const smithySetts: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 7), up = mod(y, 7), along = x + (row % 2) * 5 + hash(row, 91) * 3, side = mod(along, 10), sett = Math.floor(along / 10), round = Math.min(side, 10 - side) + Math.min(up, 7 - up);
  if (round < 1.4 || up < 0.6 || side < 0.6) return tone(honeystone, (noise(x * 0.9, y * 0.9, 92) > 0.8 ? 0.3 : 0.14) - underWall(foot) * 0.5);
  return tone(honeystone, 0.4 + (hash(sett, row, 93) - 0.5) * 0.14 + (up < 1.8 ? 0.1 : up > 5.6 ? -0.08 : 0) - underWall(foot));
};
export const VILLAGE_FLOORS = { inn_boards: innBoards, smithy_setts: smithySetts } as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

type LongInlay = (left: number, top: number, right: number, bottom: number) => InlayPattern;
/** A few wide steps of oak across a passage: each has a worn, light edge and its shade on the next. */
const oakSteps: LongInlay = (left, top, right, bottom) => {
  const w = right - left, h = bottom - top, across = w >= h, long = across ? w : h, count = Math.max(2, Math.round(long / 7)), tread = long / count;
  return (x, y) => {
    const u = across ? x - left : y - top, v = across ? y - top : x - left;
    if (u < 0 || u > long || v < 0 || v > (across ? h : w)) return null;
    const step = mod(u, tread), index = Math.floor(u / tread);
    if (step < 0.5) return tone(timber, 0.06);
    if (step < 1.6) return tone(timber, 0.84);
    if (step > tread - 1.6) return tone(timber, 0.24);
    return tone(timber, 0.58 - Math.abs(index - (count - 1) / 2) * 0.03 - (noise(v * 0.12 + index * 7, step, 61) > 0.7 ? 0.12 : 0));
  };
};
export const VILLAGE_INLAYS = { oak_steps: oakSteps } as const satisfies Partial<Record<RoomLongInlay, LongInlay>>;
/** What their cut walls and posts are made of. */
export const villageTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look === 'smithy_stone' || look === 'smithy_setts' ? honeystone : look in VILLAGE_WALLS || look in VILLAGE_FLOORS ? timber : undefined);
