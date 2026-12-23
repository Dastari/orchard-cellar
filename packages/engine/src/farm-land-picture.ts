/**
 * The small picture of a farm's land, as the deed shows it: ground, water, cliffs, stairs and trees, seen as the game shows them. Pure pixel work without a
 * canvas, so the game, the tests and the review pictures share it.
 */
import { FARM_BLOCK, farmLevelAt, type FarmLand } from '@orchard/sim/farm-land';
import { FARM_PLOT, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { layMiniature, type MiniaturePicture } from './farm-miniature-pixels.js';

type Rgb = readonly [number, number, number];
/** Middle, light and dark tone of a land. */
type Tones = readonly [Rgb, Rgb, Rgb];
const rgb = (hex: string): Rgb => { const n = parseInt(hex, 16); return [n >> 16, n >> 8 & 255, n & 255]; };
const tones = (text: string): Tones => { const [middle, light, dark] = text.split(' '); return [rgb(middle!), rgb(light!), rgb(dark!)]; };
/** Colours of the terrain painter, taken from its own pictures. A land needs a row here; a test holds this list against the table of lands. */
const GROUNDS: Readonly<Record<string, Tones>> = Object.fromEntries(Object.entries({
  grass: '3c9246 4aa14a 348545', shade: '348143 3c8c46 2e7642', sunny: '549442 63a349 4a8640', lush: '359e50 47af55 2b8f4f', heath: '7e973c 8ea646 718838',
  dry: '7d8743 90954c 6a783b', lawn: '2f7242 327743 2a6a41', dirt: 'b47c50 c38d5d a56e48', cave: '3c324f 473b59 312d48', forest: '307342 3d8047 2a6740',
  beach: 'eec17c f2c884 e7b774', snow: 'd2deeb eaf1f8 beccdc', thinsnow: 'a6b1c5 c4d2e5 8d92a5', frozen: '887d82 9c9598 716770',
  ice: '9dd2de c4e8ec 79bbcf', darkice: '326b8b 6aa7be 194162', thinice: '73b2c9 d0ecef 4289ab',
  peat: '4f423e 625449 413637', mud: '645442 816f55 4a4437', bogmoss: '496845 5a754d 37563d', reedland: '486239 5e753e 395336',
  leaffloor: '6b4f33 766e40 55392c', redearth: 'ac5636 c46e44 97452d', jmoss: '25824f 369454 186b4b',
  shroom: '64579d 786aaf 574b8e', threads: 'b4a7c7 dcd4e6 9686ae', spore: '8a4887 af65a0 6e3673',
  desert: 'eeb978 f2c283 eab472', dunes: 'f4c98b fde0ab ebb370', gravel: 'dda162 e6ae6f c88855', clay: 'ca8d65 daa377 af7455',
  ash: '3e3648 4a4153 352e3f', cinder: '302f44 404056 1f1e30', blacksand: '24212f 2d2a39 1f1c2a', lavarock: '372c3b 745148 131221', sulphur: 'a99556 bcaa6d 948045',
  paleturf: '3f6f68 4b7b70 376461', deepturf: '284f56 2e585d 23464f', strands: '455c72 50687f 394e64', silvermoss: '64897f 74978a 587d76',
  moonsand: 'aabbca bdccd8 93a5b9', glass: '25335b 2a3a64 212e52', glassheart: '1f1d3f 252248 1a1838',
  mire: '292931 303038 1f1f27', sedge: '474b44 4f5348 3c413d', hump: '5b5c4f 676756 54564a', deadfloor: '33363a 393d3f 2c3034',
}).map(([name, text]) => [name, tones(text)]));
const WATERS: Readonly<Record<string, Tones>> = Object.fromEntries(Object.entries({
  sea: '0f86d2 3aa6e4 0b74bd', fresh: '1b7fc4 45a0d8 156cab', cold: '173d5d 46687c 12304c', hole: '13293f 46687c 0a1e34', bog: '33543a 709251 1d3c31', lagoon: '188d9e 4fb8bd 127786',
  glow: '2a2170 5a4bb0 20195a', oasis: '2c9c94 5fc0b0 23857e', clear: '1a4d5d 41808c 143e4c', hot: '1a5a62 4f9a98 13474e', still: '0a0a1a 23233c 070713', boghole: '080a0f 1d2129 05060a',
  lava: 'e0702c ffc85e a83c24',
}).map(([name, text]) => [name, tones(text)]));
const ROAD = tones('9a8f86 b3a99e 7d736c');
/** Which ground of the painter a biome of the map is drawn with. */
const BIOMES: Readonly<Record<string, string>> = {
  water: 'water:sea', oasis_water: 'water:oasis', freshwater: 'water:fresh', waterfall: 'water:fresh', lava: 'water:lava', beach: 'beach', coastal_cliff: 'beach', desert_shore: 'dunes',
  plains: 'grass', meadow: 'grass', forest: 'forest', highland: 'heath', ridge: 'heath', valley: 'lush', oasis: 'dry', savanna: 'dry', desert: 'desert', desert_ridge: 'desert',
  dirt_terrace: 'dirt', dirt_ridge: 'dirt', volcanic_ash: 'ash',
};
/** The tones of a land, or null when the list above lacks it. */
export function farmLandTones(kind: string): Tones | null {
  if (kind === 'paving' || kind.startsWith('path:')) return ROAD;
  const known = BIOMES[kind] ?? kind, water = known.startsWith('water:'), list = water ? WATERS : GROUNDS, name = known.slice(known.indexOf(':') + 1);
  return Object.hasOwn(list, name) ? list[name]! : null;
}
/** Rock takes its colour from the land it carries: most lands stand on warm brown rock, snow on blue, ash on black. */
const ROCKS: readonly (readonly [RegExp, Tones])[] = ([
  [/snow|frozen|ice/u, '889eb8 d8e6f0 41567a'], [/ash|cinder|blacksand|lavarock|sulphur/u, '454458 7e7d8d 1e1d2e'],
  [/shroom|threads|spore/u, '76659c b7a8d3 3c2f5f'], [/peat|mud|bogmoss|reedland|leaffloor|jmoss/u, '435146 808a6d 20282a'], [/./u, '9c6249 cf9a72 5f2f2e'],
] as const).map(([land, text]) => [land, tones(text)]);
const rockOf = (kind: string): Tones => ROCKS.find(([land]) => land.test(kind))![1];

/** Picture pixels of a farm tile, and the `cell` with which its trees are shrunk: miniature trees are drawn far larger than true, and here they need it less. */
export const FARM_LAND_CELL = 6, FARM_LAND_TREE_CELL = 4;
const TILES = FARM_PLOT * FARM_BLOCK, TREE_ROOM = 5 * FARM_LAND_CELL;
export interface FarmLandTree { readonly picture: MiniaturePicture; /** Farm tile. */ readonly x: number; readonly y: number }
export interface FarmLandPicture { readonly width: number; readonly height: number; /** Rows above the land, for what stands or rises at its back. */ readonly head: number; readonly rgba: Uint8ClampedArray }

const speck = (x: number, y: number): number => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/** The first of four whose name has the largest share. */
function heaviest(names: Int8Array | Uint8Array, share: Float64Array): number {
  let best = 0, most = -1;
  for (let n = 0; n < 4; n += 1) {
    let sum = 0;
    for (let k = 0; k < 4; k += 1) if (names[k] === names[n]) sum += share[k]!;
    if (sum > most + 1e-9) { most = sum; best = n; }
  }
  return best;
}

/**
 * Paints the land of a plot. Every pixel has a height and a land of its own, from the four tiles round it, so banks and cliffs have round corners. A height lifts
 * the ground by a tile, as in the game, and the rock shows below it. `land` should reach a tile further than the plot.
 */
export function paintFarmLand(land: FarmLand, plot: FarmPlotPlace, trees: readonly FarmLandTree[] = []): FarmLandPicture {
  const C = FARM_LAND_CELL, left = plot.tileX * FARM_BLOCK, top = plot.tileY * FARM_BLOCK, W = TILES * C, N = W + 2; // one pixel more on each side, to look at
  const tileX = (x: number): number => Math.min(Math.max(x, land.x), land.x + land.width - 1), tileY = (y: number): number => Math.min(Math.max(y, land.y), land.y + land.height - 1);
  const levels = new Int8Array(N * N), kinds = new Uint8Array(N * N);
  const own = new Int8Array(4), lies = new Uint8Array(4), share = new Float64Array(4);
  let low = 127, high = -128;
  for (let v = 0; v < N; v += 1) for (let u = 0; u < N; u += 1) {
    const x = (u - .5) / C - .5, y = (v - .5) / C - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = v * N + u;
    for (let n = 0; n < 4; n += 1) {
      const tx = tileX(left + x0 + n % 2), ty = tileY(top + y0 + (n >> 1)), i = (ty - land.y) * land.width + tx - land.x;
      own[n] = land.levels[i]!; lies[n] = land.ground[i]!; share[n] = (n % 2 === 0 ? 1 - fx : fx) * (n < 2 ? 1 - fy : fy);
    }
    // The height with the largest share of the four, then the land with the largest share on that height.
    const level = own[heaviest(own, share)]!;
    for (let n = 0; n < 4; n += 1) if (own[n] !== level) share[n] = 0;
    levels[at] = level; kinds[at] = lies[heaviest(lies, share)]!;
    low = Math.min(low, level); high = Math.max(high, level);
  }
  const looks = land.kinds.map(kind => ({ shades: farmLandTones(kind) ?? GROUNDS['grass']!, rock: rockOf(kind), over: farmLandRule(kind)?.over }));
  const head = TREE_ROOM + (high - low) * C, height = head + W, rgba = new Uint8ClampedArray(W * height * 4);
  const put = (x: number, y: number, colour: Rgb, light: number): void => {
    if (y < 0 || y >= height) return;
    const o = (y * W + x) * 4;
    for (let c = 0; c < 3; c += 1) rgba[o + c] = colour[c]! * light;
    rgba[o + 3] = 255;
  };
  const climbs = new Set<number>(), walks = new Set<number>(), tileAt = (x: number, y: number): number => (y - top) * 4096 + x - left;
  for (const { direction, lowerTileX, lowerTileY, upperTileX, upperTileY } of land.stairs) {
    if (direction === 'up') climbs.add(tileAt(upperTileX, upperTileY));
    else for (const tile of [tileAt(lowerTileX, lowerTileY), tileAt(upperTileX, upperTileY)]) walks.add(tile);
  }
  // Tiles with nothing but their own land and height round them need no look at the neighbours of each pixel.
  const plain = new Uint8Array(TILES * TILES).fill(1);
  for (let i = 0; i < TILES * TILES; i += 1) for (let n = 0; n < 9 && plain[i] === 1; n += 1) {
    const x = left + i % TILES, y = top + Math.floor(i / TILES), at = (y - land.y) * land.width + x - land.x, other = (tileY(y + Math.floor(n / 3) - 1) - land.y) * land.width + tileX(x + n % 3 - 1) - land.x;
    if (land.ground[at] !== land.ground[other] || land.levels[at] !== land.levels[other]) plain[i] = 0;
  }
  const standing = [...trees].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let v = 0, next = 0; v < W; v += 1) {
    for (let u = 0; u < W; u += 1) {
      const at = (v + 1) * N + u + 1, own = levels[at]!, { shades, rock, over } = looks[kinds[at]!]!, flows = over === 'water' || over === 'lava', y = head + v - (own - low) * C;
      const lies = (du: number, dv: number): number => { const a = Math.min(N - 1, Math.max(0, u + 1 + du)), b = Math.min(N - 1, Math.max(0, v + 1 + dv)); return b * N + a; };
      const rise = (du: number, dv: number): number => levels[lies(du, dv)]! - own, bank = (du: number, dv: number): boolean => flows && rise(du, dv) === 0 && looks[kinds[lies(du, dv)]!]!.over !== over;
      const tile = Math.floor(v / C) * 4096 + Math.floor(u / C), luck = speck(left * C + u >> 1, top * C + v), fine = speck(left * C + u, top * C + v);
      let colour = shades[flows ? 0 : luck < .1 ? 1 : luck > .9 ? 2 : 0], light = 1;
      if (flows && (top * C + v) % 7 === 3 && speck(left * C + u >> 2, top * C + v) < .18) colour = shades[1];
      if (plain[Math.floor(v / C) * TILES + Math.floor(u / C)] === 1) { put(u, y, colour, light); continue; }
      if (bank(0, -1) || bank(0, -2)) { colour = shades[2]; light = bank(0, -1) ? .82 : 1; }
      else if (bank(0, 1) || bank(1, 0) || bank(-1, 0)) colour = shades[1];
      // The rim of a cliff catches the light, the ground at its foot lies in its shade.
      if (rise(0, 1) < 0 || rise(1, 0) < 0 || rise(-1, 0) < 0 || rise(0, -1) < 0) light = 1.2;
      else if (rise(-1, 0) > 0 || rise(-2, 0) > 0 || rise(1, 0) > 0) light = .7;
      if (walks.has(tile)) { colour = rock[u % 3 === 0 ? 2 : 1]; light = 1; }
      put(u, y, colour, light);
      const drop = -rise(0, 1) * C;
      if (drop <= 0) continue;
      const climb = climbs.has(tile), falls = over === 'water' && looks[kinds[lies(0, 1)]!]!.over === 'water', side = rise(1, 0) < 0 || rise(-1, 0) < 0;
      for (let j = 0; j < drop; j += 1) {
        const crack = speck(u >> 1, (v * 31 + j) >> 2);
        if (climb) put(u, y + 1 + j, rock[1], j % 3 === 2 ? .55 : 1.1 - .1 * (j % 3));
        else if (falls) put(u, y + 1 + j, shades[speck(u, j >> 3) < .4 ? 1 : 0], j === 0 || j > drop - 3 ? 1.5 : 1.12);
        else put(u, y + 1 + j, rock[j === 0 ? 1 : j >= drop - 1 || crack > .84 || side ? 2 : crack < .14 || fine < .05 ? 1 : 0], 1 - .22 * j / drop);
      }
    }
    if ((v + 1) % C !== 0) continue;
    for (; next < standing.length && (standing[next]!.y - top + 1) * C <= v + 1; next += 1) {
      const { picture, x, y } = standing[next]!;
      if (x >= left && x < left + TILES && y >= top) layMiniature(rgba, W, height, picture, (x - left) * C + (C >> 1), head + v + 1 - (farmLevelAt(land, x, y) - low) * C);
    }
  }
  // Rows at the back in which nothing stands are cut off, in pairs, because the interface shows two of these pixels as one.
  let empty = 0;
  while (empty < head && rgba[empty * W * 4 + 3] === 0 && rgba.subarray(empty * W * 4, (empty + 1) * W * 4).every(value => value === 0)) empty += 1;
  empty -= empty % 2;
  return { width: W, height: height - empty, head: head - empty, rgba: rgba.slice(empty * W * 4) };
}
