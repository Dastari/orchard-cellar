/**
 * The land of a farm as its deed shows it: a surveyor's drawing in ink with thin washes, seen from straight above. Pure pixel work without a canvas, so the
 * game, the tests and the review pictures share it.
 */
import { FARM_BLOCK, type FarmLand } from '@orchard/sim/farm-land';
import { FARM_PLOT, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmLandRule } from '@orchard/sim/farm-land-rules';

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
  ash: '3e3648 4a4153 352e3f', cinder: '302f44 404056 1f1e30', blacksand: '24212f 2d2a39 1f1c2a', blackbeach: '2c2a38 3b3947 1e1c29', lavarock: '372c3b 745148 131221', sulphur: 'a99556 bcaa6d 948045',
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
  dirt_terrace: 'dirt', dirt_ridge: 'dirt', volcanic_ash: 'ash', black_beach: 'blackbeach',
};
/** The tones of a land, or null when the list above lacks it. */
export function farmLandTones(kind: string): Tones | null {
  if (kind === 'paving' || kind.startsWith('path:')) return ROAD;
  const known = BIOMES[kind] ?? kind, water = known.startsWith('water:'), list = water ? WATERS : GROUNDS, name = known.slice(known.indexOf(':') + 1);
  return Object.hasOwn(list, name) ? list[name]! : null;
}

const TILES = FARM_PLOT * FARM_BLOCK;
const INK = rgb('4a2c2c'), LINE = rgb('7d5340'), TUFT = rgb('b98d64'), PAPER = rgb('f3dfb4'), STEP = rgb('f7e8c8');
const mix = (from: Rgb, to: Rgb, part: number): Rgb => [0, 1, 2].map(c => Math.round(from[c]! + (to[c]! - from[c]!) * part)) as unknown as Rgb;
const chance = (x: number, y: number): number => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const cloud = (x: number, y: number): number => {
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (chance(a, b) * (1 - s) + chance(a + 1, b) * s) * (1 - t) + (chance(a, b + 1) * (1 - s) + chance(a + 1, b + 1) * s) * t;
};

/** Trees in ink. o: line, g: wash, s: wash in the shade. The small ones are for a drawing of half the size. */
type Shape = 'leaf' | 'pine' | 'palm' | 'cactus';
const GLYPHS: Readonly<Record<Shape, readonly [large: readonly string[], small: readonly string[]]>> = {
  leaf: [['..ooooo..', '.oggggso.', 'ogggggsso', 'ogggggsso', 'oggsggsso', '.ogggsso.', '..ooooo..', '....o....', '....o....'], ['.ooo.', 'ogggo', 'oggso', '.ooo.', '..o..']],
  pine: [['....o....', '...ogo...', '...ogo...', '..oggso..', '..oggso..', '.ogggsso.', '.oggssso.', 'ogggsssso', 'ooooooooo', '....o....'], ['..o..', '.ogo.', '.ogo.', 'ogsso', '..o..']],
  palm: [['.ooo.ooo.', 'oggsogsso', 'ogo.o.oso', '.o..o..o.', '....o....', '...o.....', '...o.....'], ['.o.o.', 'ogogo', '..o..', '..o..']],
  cactus: [['...oo....', '.o.gso.o.', '.o.gso.o.', '.oogsooo.', '...gso...', '...gso...', '...ooo...'], ['.o...', 'oo.o.', '.ooo.', '.o...']],
};
const WASHES: Readonly<Record<Shape | 'birch', Rgb>> = { leaf: rgb('9fb46c'), pine: rgb('7fa483'), palm: rgb('a9b866'), cactus: rgb('a3b56e'), birch: rgb('dcae5c') };
const shapeOf = (kind: string): Shape => /spruce|pine/u.test(kind) ? 'pine' : kind.includes('palm') ? 'palm' : kind.includes('cactus') ? 'cactus' : 'leaf';

export interface FarmLandSurvey { readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray }
/** Pixels of a farm tile in the large and in the small drawing. */
export const FARM_SURVEY_LARGE = 6, FARM_SURVEY_SMALL = 3;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const, ROUND = [...SIDES, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** Further than this from an edge, a pixel does not ask how far. */
const FAR = 14;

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
/** The height and the land under every pixel, from the four tiles round it, so banks and cliffs have round corners. One pixel more on each side, to look at. */
function fields(land: FarmLand, left: number, top: number, cell: number, side: number): { readonly levels: Int8Array; readonly kinds: Uint8Array } {
  const levels = new Int8Array(side * side), kinds = new Uint8Array(side * side), own = new Int8Array(4), lies = new Uint8Array(4), share = new Float64Array(4);
  for (let v = 0; v < side; v += 1) for (let u = 0; u < side; u += 1) {
    const x = (u - .5) / cell - .5, y = (v - .5) / cell - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    for (let n = 0; n < 4; n += 1) {
      const tx = Math.min(Math.max(left + x0 + n % 2, land.x), land.x + land.width - 1), ty = Math.min(Math.max(top + y0 + (n >> 1), land.y), land.y + land.height - 1), i = (ty - land.y) * land.width + tx - land.x;
      own[n] = land.levels[i]!; lies[n] = land.ground[i]!; share[n] = (n % 2 === 0 ? 1 - fx : fx) * (n < 2 ? 1 - fy : fy);
    }
    // The height with the largest share of the four, then the land with the largest share on that height.
    const level = own[heaviest(own, share)]!;
    for (let n = 0; n < 4; n += 1) if (own[n] !== level) share[n] = 0;
    levels[v * side + u] = level; kinds[v * side + u] = lies[heaviest(lies, share)]!;
  }
  return { levels, kinds };
}
/** Straight flights: neighbouring stairs of one side and height are one. Left, top, right and bottom in pixels. */
function flightsOf(land: FarmLand, left: number, top: number, cell: number): readonly { readonly box: readonly [number, number, number, number]; readonly down: boolean }[] {
  const found = new Map<string, { box: [number, number, number, number]; down: boolean }>();
  for (const { direction, lowerTileX, lowerTileY, upperTileX, upperTileY, contourLevel } of land.stairs) {
    const down = direction === 'up' || direction === 'down', key = `${direction}/${down ? lowerTileY : lowerTileX}/${contourLevel}`, u = (Math.min(lowerTileX, upperTileX) - left) * cell, v = (Math.min(lowerTileY, upperTileY) - top) * cell;
    const box: [number, number, number, number] = [u, v, u + (down ? cell : 2 * cell), v + (down ? 2 * cell : cell)], flight = found.get(key);
    // Two flights of one row with ground between them stay two.
    if (flight !== undefined && box[0] <= flight.box[2] && box[2] >= flight.box[0] && box[1] <= flight.box[3] && box[3] >= flight.box[1]) flight.box = [Math.min(box[0], flight.box[0]), Math.min(box[1], flight.box[1]), Math.max(box[2], flight.box[2]), Math.max(box[3], flight.box[3])];
    else found.set(flight === undefined ? key : `${key}/${u}/${v}`, { box, down });
  }
  return [...found.values()];
}

/** Draws the land of a plot. `land` should reach a tile further than the plot. */
export function surveyFarmLand(land: FarmLand, plot: FarmPlotPlace, cell: number = FARM_SURVEY_LARGE): FarmLandSurvey {
  const left = plot.tileX * FARM_BLOCK, top = plot.tileY * FARM_BLOCK, W = TILES * cell, N = W + 2, rgba = new Uint8ClampedArray(W * W * 4), { levels, kinds } = fields(land, left, top, cell, N);
  const over = land.kinds.map(kind => farmLandRule(kind)?.over), washes = land.kinds.map(kind => (farmLandTones(kind) ?? GROUNDS['grass']!)[0]);
  const at = (u: number, v: number): number => Math.min(N - 1, Math.max(0, v + 1)) * N + Math.min(N - 1, Math.max(0, u + 1)), level = (u: number, v: number): number => levels[at(u, v)]!;
  const flows = (a: number): string | null => { const what = over[kinds[a]!]; return what === 'water' || what === 'lava' ? what : null; };
  const inside = (u: number, v: number): boolean => u >= 0 && v >= 0 && u < W && v < W;
  const put = (u: number, v: number, colour: Rgb): void => { if (!inside(u, v)) return; const o = (v * W + u) * 4; rgba[o] = colour[0]; rgba[o + 1] = colour[1]; rgba[o + 2] = colour[2]; rgba[o + 3] = 255; };
  const wash = (u: number, v: number, colour: Rgb, part: number): void => { if (!inside(u, v)) return; const o = (v * W + u) * 4; put(u, v, mix([rgba[o]!, rgba[o + 1]!, rgba[o + 2]!], colour, part)); };
  /** How far each pixel lies from an edge, up to `FAR`. */
  const distance = (edge: (a: number, b: number) => boolean): Uint8Array => {
    const far = new Uint8Array(W * W).fill(99), queue: number[] = [];
    for (let v = 0; v < W; v += 1) for (let u = 0; u < W; u += 1) if (SIDES.some(([x, y]) => edge(at(u, v), at(u + x, v + y)))) { far[v * W + u] = 0; queue.push(v * W + u); }
    for (let i = 0; i < queue.length; i += 1) {
      const p = queue[i]!, u = p % W, v = Math.floor(p / W), next = far[p]! + 1;
      if (next > FAR) continue;
      for (const [x, y] of ROUND) if (inside(u + x, v + y) && far[(v + y) * W + u + x]! > next) { far[(v + y) * W + u + x] = next; queue.push((v + y) * W + u + x); }
    }
    return far;
  };
  const shore = distance((a, b) => flows(a) !== flows(b)), border = distance((a, b) => kinds[a] !== kinds[b]);
  for (let v = 0; v < W; v += 1) for (let u = 0; u < W; u += 1) {
    const a = at(u, v), p = v * W + u, wet = flows(a) !== null, x = left * cell + u, y = top * cell + v, tide = cloud(x / 40, y / 40) * .8 + cloud(x / 9, y / 9) * .2, rim = border[p]!;
    // A wash is strongest where it dried, at its rim, and uneven in the middle.
    let colour = mix(PAPER, washes[kinds[a]!]!, (wet ? .4 : .27) + (tide > .6 ? .05 : tide < .38 ? -.05 : 0) + (rim < 2 ? .12 : rim < 4 ? .05 : 0));
    if (wet) {
      // Lines that follow the shore, each one looser than the last.
      const far = shore[p]!, luck = chance(x >> 2, y >> 2);
      if (far === 0) colour = INK;
      else if (far === 3) colour = mix(colour, INK, .42);
      else if (far === 7 && luck < .72) colour = mix(colour, INK, .3);
      else if (far === 12 && luck < .4) colour = mix(colour, INK, .22);
    } else if (rim === 0 && (u + v) % 5 < 2 && SIDES.every(([i, j]) => flows(at(u + i, v + j)) === null) && level(u + 1, v) === levels[a] && level(u, v + 1) === levels[a]) colour = LINE;
    put(u, v, colour);
  }
  // Tufts of grass here and there.
  for (let j = 2; j < W - 4; j += 9) for (let i = 3; i < W - 6; i += 11) {
    const u = i + Math.floor(chance(i + left, j + top) * 8), v = j + Math.floor(chance(j + left, i + top) * 7), a = at(u, v);
    if (u > W - 6 || v > W - 3 || chance(u + left, v + top) > .3 || flows(a) !== null || border[v * W + u]! < 5 || level(u, v + 6) !== levels[a] || level(u, v - 6) !== levels[a]) continue;
    for (const [x, y] of [[0, 0], [1, 1], [2, 1], [3, 0]] as const) put(u + x, v + y, TUFT);
  }
  const flights = flightsOf(land, left, top, cell), stair = new Uint8Array(W * W);
  for (const { box: [a, b, c, d] } of flights) for (let v = b; v < d; v += 1) for (let u = a; u < c; u += 1) if (inside(u, v)) stair[v * W + u] = 1;
  // Cliffs: a strong line at the rim, and strokes that run down from it and thin out.
  const rim: (readonly [number, number])[] = [];
  for (let u = 0; u < W; u += 1) for (let v = 0; v < W; v += 1) {
    const own = level(u, v);
    if (stair[v * W + u] === 1 || !SIDES.some(([x, y]) => level(u + x, v + y) < own)) continue;
    put(u, v, INK); rim.push([u, v]);
    if (level(u, v + 1) < own) put(u, v - 1, mix(INK, PAPER, .25));
  }
  const strokes: (readonly [number, number])[] = [];
  for (const [u, v] of rim) {
    if (strokes.some(([a, b]) => Math.abs(a - u) + Math.abs(b - v) < 3)) continue;
    strokes.push([u, v]);
    let right = 0, down = 0;
    for (let j = -5; j <= 5; j += 1) for (let i = -5; i <= 5; i += 1) if (level(u + i, v + j) < level(u, v)) { right += i; down += j; }
    const length = Math.hypot(right, down);
    if (length === 0) continue;
    right /= length; down /= length;
    const drop = Math.min(3, level(u, v) - level(Math.round(u + right * 4), Math.round(v + down * 4))), long = Math.max(2, Math.round(((strokes.length % 2 === 0 ? 4 : 7) + Math.max(0, drop - 1) * 3) * cell / FARM_SURVEY_LARGE));
    for (let i = 1; i <= long; i += 1) {
      const a = Math.round(u + right * i), b = Math.round(v + down * i);
      if (!inside(a, b) || stair[b * W + a] === 1 || level(a, b) >= level(u, v)) break;
      wash(a, b, INK, i < long * .55 ? 1 : .55);
    }
  }
  for (const { box: [a, b, c, d], down } of flights) for (let v = b; v < d; v += 1) for (let u = a; u < c; u += 1) {
    const side = down ? u === a || u === c - 1 : v === b || v === d - 1, step = down ? (v - b) % 3 === 0 || v === d - 1 : (u - a) % 3 === 0 || u === c - 1;
    put(u, v, side || step ? INK : STEP);
  }
  const small = cell < FARM_SURVEY_LARGE ? 1 : 0;
  for (const { kind, stage, x, y } of [...land.trees].sort((p, q) => p.y - q.y || p.x - q.x)) {
    if (x < left || y < top || x >= left + TILES || y >= top + TILES) continue;
    const glyph = GLYPHS[shapeOf(kind)][small], paint = WASHES[kind.includes('birch') ? 'birch' : shapeOf(kind)], u = (x - left) * cell + (cell >> 1) - (glyph[0]!.length >> 1), v = (y - top + 1) * cell - glyph.length;
    glyph.forEach((row, j) => { for (let i = 0; i < row.length; i += 1) {
      // A young tree has no top and no wide sides yet.
      if (row[i] === '.' || (stage !== 'mature' && small === 0 && (j < 2 || i < 1 || i > row.length - 2))) continue;
      put(u + i, v + j, row[i] === 'o' ? (j < glyph.length - 2 ? mix(INK, paint, .18) : INK) : row[i] === 'g' ? mix(PAPER, paint, .75) : mix(paint, INK, .22));
    } });
  }
  return { width: W, height: W, rgba };
}
