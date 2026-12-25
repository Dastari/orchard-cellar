/** The pictures that the weather needs and that take too long to work out inside a frame: the wet ground of one square with the places of its puddles,
 * wet roofs, the puddles themselves and the shadows of clouds. Only numbers go in and out, so a worker can run it (client: weather-paint.worker.ts).
 * The look is the one the owner chose on 26 December 2026 (wiki: Roadmap/Rain and Cloud Shadows). All sizes are art pixels, 32 to a tile. */

export const weatherHash = (a: number, b: number, salt: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + salt, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; h = Math.imul(h, 0x297a2d39);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
const eased = (t: number): number => t * t * (3 - 2 * t);
export const weatherNoise = (x: number, y: number, salt: number): number => {
  const X = Math.floor(x), Y = Math.floor(y), u = eased(x - X), v = eased(y - Y);
  return (weatherHash(X, Y, salt) * (1 - u) + weatherHash(X + 1, Y, salt) * u) * (1 - v) + (weatherHash(X, Y + 1, salt) * (1 - u) + weatherHash(X + 1, Y + 1, salt) * u) * v;
};

/* ---- the wet ground of one square ---- */
/** What a tile is to the rain. `Dry`: nothing gets wet there (the ground below a high deck, outside the map). */
export const enum WetTile { Dry = 0, Soft = 1, Hard = 2, Water = 3, /** Lava. It stays dry, and the ash round it does not. */ Fire = 4 }
export const WET_SQUARE = 16;
/** Tiles of one square with one more all round. */
export const WET_RING = WET_SQUARE + 2;
/** What the rain lays over a meadow and over a bare path (the lighter and the darker patches on it), and over rock in such land. */
export const WET_SOFT = [40, 52, 66, 38] as const, WET_HARD = [26, 20, 30, 62] as const;
export interface WetGroundOrder {
  /** The square as it is painted, `size` pixels wide and high. */
  readonly pixels: Uint8ClampedArray; readonly size: number;
  readonly squareX: number; readonly squareY: number;
  /** `WET_RING` by `WET_RING` tiles. */
  readonly tiles: Uint8Array;
  /** 1 where a puddle may lie: `WET_SQUARE` by `WET_SQUARE` tiles. */
  readonly open: Uint8Array;
}
/** `x`, `y`: the middle, in art pixels of the world. `rank`: 0 is the first puddle to come and the last to go. */
export interface Puddle { readonly x: number; readonly y: number; readonly shape: number; readonly rank: number }
export interface WetGround { readonly pixels: Uint8ClampedArray; readonly puddles: readonly Puddle[] }

export const PUDDLE_WIDTH = 76, PUDDLE_HEIGHT = 34, PUDDLE_SHAPES = 6, PUDDLE_SIZES = 5;
/** Puddles stay this far from the edge of a path, and this far from each other. */
const SHORE = 13, APART_X = 90, APART_Y = 54, PUDDLES_IN_SQUARE = 3;
/** All of a puddle lies on the path: these places round its middle as well. */
const SHORES = [[-29, 0], [29, 0], [-20, -9], [20, -9], [-20, 9], [20, 9], [0, -13], [0, 13]] as const;
const DEEP = 40;

type Mean = readonly [number, number, number];
/** The colour of each kind of ground, tile by tile where a tile and all its neighbours are of one kind. */
function meansOf({ pixels, size, tiles }: WetGroundOrder): (tileX: number, tileY: number, kind: number) => Mean | null {
  const tile = size / WET_SQUARE, own = new Map<number, Mean>(), sums = new Map<number, [number, number, number, number]>(), rough = new Map<number, [number, number, number, number]>();
  for (let ty = 0; ty < WET_SQUARE; ty += 1) for (let tx = 0; tx < WET_SQUARE; tx += 1) {
    const kind = tiles[(ty + 1) * WET_RING + tx + 1]!;
    if (kind === WetTile.Dry) continue;
    let pure = true;
    for (let y = 0; y < 3 && pure; y += 1) for (let x = 0; x < 3; x += 1) if (tiles[(ty + y) * WET_RING + tx + x] !== kind) { pure = false; break; }
    // Every third pixel, and of a tile at an edge only its middle.
    let r = 0, g = 0, b = 0, n = 0; const from = pure ? 1 : tile * .3, to = tile - from;
    for (let y = Math.floor(from); y < to; y += 3) for (let x = Math.floor(from); x < to; x += 3) { const i = ((ty * tile + y) * size + tx * tile + x) * 4; r += pixels[i]!; g += pixels[i + 1]!; b += pixels[i + 2]!; n += 1; }
    if (pure) own.set(ty * WET_SQUARE + tx, [r / n, g / n, b / n]);
    const into = pure ? sums : rough, sum = into.get(kind) ?? [0, 0, 0, 0];
    into.set(kind, [sum[0] + r, sum[1] + g, sum[2] + b, sum[3] + n]);
  }
  return (tileX, tileY, kind) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.max(0, tileY - 2); y <= Math.min(WET_SQUARE - 1, tileY + 2); y += 1) for (let x = Math.max(0, tileX - 2); x <= Math.min(WET_SQUARE - 1, tileX + 2); x += 1) {
      if (tiles[(y + 1) * WET_RING + x + 1] !== kind) continue;
      const mean = own.get(y * WET_SQUARE + x); if (mean !== undefined) { r += mean[0]; g += mean[1]; b += mean[2]; n += 1; }
    }
    if (n > 0) return [r / n, g / n, b / n];
    const sum = sums.get(kind) ?? rough.get(kind);
    return sum === undefined ? null : [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]];
  };
}

/** Which kind each pixel is. Paths and banks are painted with an edge of their own, so where kinds meet the colour decides. */
function kindsOf(order: WetGroundOrder): Uint8Array {
  const { pixels, size, tiles } = order, tile = size / WET_SQUARE, kinds = new Uint8Array(size * size), meanOf = meansOf(order), mixed: [number, number][] = [];
  for (let ty = 0; ty < WET_SQUARE; ty += 1) for (let tx = 0; tx < WET_SQUARE; tx += 1) {
    const kind = tiles[(ty + 1) * WET_RING + tx + 1]!, near = new Set<number>([kind]);
    if (kind === WetTile.Dry) continue;
    for (let y = 0; y < 3; y += 1) for (let x = 0; x < 3; x += 1) near.add(tiles[(ty + y) * WET_RING + tx + x]!);
    near.delete(WetTile.Dry);
    const known = near.size === 1 ? [] : [...near].flatMap(one => { const mean = meanOf(tx, ty, one); return mean === null ? [] : [[one, mean] as const]; });
    if (known.length < 2) { for (let y = 0; y < tile; y += 1) kinds.fill(kind, (ty * tile + y) * size + tx * tile, (ty * tile + y) * size + (tx + 1) * tile); continue; }
    mixed.push([tx, ty]);
    for (let y = ty * tile; y < (ty + 1) * tile; y += 1) for (let x = tx * tile; x < (tx + 1) * tile; x += 1) {
      const i = y * size + x, r = pixels[i * 4]!, g = pixels[i * 4 + 1]!, b = pixels[i * 4 + 2]!, sum = r + g + b + 30;
      let best = kind, least = Infinity;
      for (const [one, [mr, mg, mb]] of known) {
        // The mixture of the colours tells more than how light they are: every ground has dark specks.
        const other = mr + mg + mb + 30, far = (r / sum - mr / other) ** 2 * 9 + (g / sum - mg / other) ** 2 * 9 + (b / sum - mb / other) ** 2 * 9 + ((sum - other) / 765) ** 2 * .35;
        if (far < least) { least = far; best = one; }
      }
      kinds[i] = best;
    }
  }
  // A blade on the path or a stone in the grass belongs to what lies round it.
  const reach = Math.max(1, Math.round(size / 256)), before = kinds.slice();
  for (const [tx, ty] of mixed) for (let y = ty * tile; y < (ty + 1) * tile; y += 1) for (let x = tx * tile; x < (tx + 1) * tile; x += 1) {
    let soft = 0, hard = 0, water = 0, fire = 0;
    for (let v = Math.max(0, y - reach); v <= Math.min(size - 1, y + reach); v += 1) for (let u = Math.max(0, x - reach); u <= Math.min(size - 1, x + reach); u += 1) {
      const kind = before[v * size + u]; if (kind === WetTile.Soft) soft += 1; else if (kind === WetTile.Hard) hard += 1; else if (kind === WetTile.Water) water += 1; else if (kind === WetTile.Fire) fire += 1;
    }
    kinds[y * size + x] = fire > soft && fire > hard ? WetTile.Fire : water > soft && water > hard ? WetTile.Water : hard > soft ? WetTile.Hard : WetTile.Soft;
  }
  return kinds;
}

/** How many art pixels each pixel of a path is away from its edge, at most `DEEP`. What lies beyond this square counts as more of the same. */
function depthsOf(kinds: Uint8Array, size: number, unit: number): Uint8Array {
  const far = new Uint8Array(size * size), last = size - 1, at = (x: number, y: number): number => far[y * size + x]!;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (kinds[y * size + x] === WetTile.Hard)
    far[y * size + x] = x === 0 || y === 0 ? DEEP : Math.min(DEEP, unit + Math.min(at(x - 1, y), at(x, y - 1), at(x - 1, y - 1)));
  for (let y = last; y >= 0; y -= 1) for (let x = last; x >= 0; x -= 1) if (far[y * size + x]! > 0 && x < last && y < last)
    far[y * size + x] = Math.min(at(x, y), unit + Math.min(at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)));
  return far;
}

/** Lava and embers; the ash that a tile of lava also shows gets as wet as the ash beside it. */
const glows = (pixels: Uint8ClampedArray, at: number): boolean => pixels[at]! > 120 && pixels[at]! > pixels[at + 2]! * 2.2;

export function paintWetGround(order: WetGroundOrder): WetGround {
  const { size, squareX, squareY, open, pixels } = order, [softR, softG, softB, softA] = WET_SOFT, [hardR, hardG, hardB] = WET_HARD, unit = WET_SQUARE * 32 / size, kinds = kindsOf(order), far = depthsOf(kinds, size, unit), out = new Uint8ClampedArray(size * size * 4);
  const left = squareX * WET_SQUARE * 32, top = squareY * WET_SQUARE * 32;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const i = y * size + x, kind = kinds[i], to = i * 4;
    if (kind === WetTile.Soft) { out[to] = softR; out[to + 1] = softG; out[to + 2] = softB; out[to + 3] = softA; continue; }
    if (kind !== WetTile.Hard && (kind !== WetTile.Fire || glows(pixels, to))) continue;
    const wx = left + x * unit, wy = top + y * unit, depth = far[i]!, up = Math.round(5 / unit);
    // The edge of a wet path shines on the side the light comes from.
    if (depth >= 3 && depth <= 4 && (x < up || y < up || kinds[i - up * size - up] !== WetTile.Hard) && weatherNoise(wx / 11, wy / 11, 3) > .56) { out[to] = 196; out[to + 1] = 214; out[to + 2] = 222; out[to + 3] = 74; continue; }
    out[to] = hardR; out[to + 1] = hardG; out[to + 2] = hardB; out[to + 3] = weatherNoise(wx / 46, wy / 30, 9) > .52 ? 78 : 50;
  }
  const puddles: Puddle[] = [], full = WET_SQUARE * 32, halfWide = PUDDLE_WIDTH / 2, halfHigh = PUDDLE_HEIGHT / 2;
  const depth = (x: number, y: number): number => far[Math.floor(y / unit) * size + Math.floor(x / unit)]!;
  for (let n = 0; n < 160 && puddles.length < PUDDLES_IN_SQUARE; n += 1) {
    // A puddle lies in one square as a whole.
    const x = Math.floor(halfWide + weatherHash(n * 2, squareX, 77 + squareY * 131) * (full - PUDDLE_WIDTH)), y = Math.floor(halfHigh + weatherHash(n * 2 + 1, squareX, 77 + squareY * 131) * (full - PUDDLE_HEIGHT));
    if (depth(x, y) < SHORE || SHORES.some(([dx, dy]) => depth(x + dx, y + dy) < 3) || puddles.some(p => Math.abs(p.x - left - x) < APART_X && Math.abs(p.y - top - y) < APART_Y)) continue;
    let free = true;
    for (let ty = Math.floor((y - halfHigh) / 32); ty <= Math.floor((y + halfHigh - 1) / 32) && free; ty += 1) for (let tx = Math.floor((x - halfWide) / 32); tx <= Math.floor((x + halfWide - 1) / 32); tx += 1) if (open[ty * WET_SQUARE + tx] !== 1) { free = false; break; }
    if (free) puddles.push({ x: left + x, y: top + y, shape: Math.floor(weatherHash(x + left, y + top, 5) * PUDDLE_SHAPES), rank: weatherHash(x + left, y + top, 6) });
  }
  return { pixels: out, puddles };
}

/* ---- the puddles: six shapes that grow in five steps, with the grey of the sky in them ---- */
export interface Painted { readonly width: number; readonly height: number; readonly pixels: Uint8ClampedArray }
const LIP = [56, 33, 31], WATER = [93, 109, 124], SKY = [138, 155, 166], SHINE = [219, 230, 230];
export function paintPuddles(): Painted {
  const width = PUDDLE_WIDTH * PUDDLE_SHAPES, height = PUDDLE_HEIGHT * PUDDLE_SIZES, pixels = new Uint8ClampedArray(width * height * 4);
  for (let shape = 0; shape < PUDDLE_SHAPES; shape += 1) for (let grown = 0; grown < PUDDLE_SIZES; grown += 1) {
    const reach = .34 + grown * .165, inside = (x: number, y: number): boolean => {
      const u = (x - PUDDLE_WIDTH / 2) / (PUDDLE_WIDTH / 2 - 3), v = (y - PUDDLE_HEIGHT / 2) / (PUDDLE_HEIGHT / 2 - 3), bend = weatherNoise(x / 13 + shape * 19, y / 8, 23 + shape) * .8;
      return u * u * (1 + (shape % 3) * .35) + v * v + bend * 1.05 < reach * reach + .2;
    };
    for (let y = 0; y < PUDDLE_HEIGHT; y += 1) for (let x = 0; x < PUDDLE_WIDTH; x += 1) {
      if (!inside(x, y)) continue;
      const colour = !inside(x, y - 1) || !inside(x - 1, y) ? LIP : !inside(x, y - 3) ? WATER : weatherNoise(x / 9 + shape, y / 1.6, 61) > .74 ? SHINE : weatherNoise(x / 15, y / 5 + shape * 3, 8) > .55 ? SKY : WATER;
      const to = ((grown * PUDDLE_HEIGHT + y) * width + shape * PUDDLE_WIDTH + x) * 4;
      pixels[to] = colour[0]!; pixels[to + 1] = colour[1]!; pixels[to + 2] = colour[2]!; pixels[to + 3] = 255;
    }
  }
  return { width, height, pixels };
}
/** How far a puddle has grown: 0 to 4, or -1 while there is none. */
export function puddleSize({ rank }: Pick<Puddle, 'rank'>, pools: number): number {
  const begun = rank * .9, grown = (pools - begun) / .15;
  return pools <= 0 || grown < 0 ? -1 : Math.min(PUDDLE_SIZES - 1, Math.floor(grown * PUDDLE_SIZES));
}

/* ---- wet roofs ---- */
/** A part of a picture that is roof, in native pixels: left, top, width, height. A few on each roof are enough; its colours tell the rest. */
export type RoofSpot = readonly [number, number, number, number];
export interface HouseRoof { readonly spots: readonly RoofSpot[]; /** The roof ends at the edges of these. */ readonly within?: readonly RoofSpot[] | undefined }
export interface HouseRoofOrder extends HouseRoof { /** Canvas pixels for each native one. */ readonly density: number }
export interface RoofOrder extends HouseRoofOrder { readonly pixels: Uint8ClampedArray; readonly width: number; readonly height: number }
/** `landing`: places on the roof where drops can be seen to land, x and y in turn, in native pixels of the picture. There is one for every 60 pixels of roof. */
export interface WetRoof extends Painted { readonly landing: readonly number[] }
export const ROOF_LANDINGS = 400, ROOF_FOR_LANDING = 60;
export const WET_ROOF_COLOUR = WET_HARD;

export function paintWetRoof({ pixels, width, height, density, spots, within }: RoofOrder): WetRoof {
  const colourAt = (i: number): number => pixels[i * 4]! << 16 | pixels[i * 4 + 1]! << 8 | pixels[i * 4 + 2]!, counts = new Map<number, number>(), queue: number[] = [];
  let sampled = 0;
  for (const [x, y, w, h] of spots) for (let v = y * density; v < Math.min(height, (y + h) * density); v += 1) for (let u = x * density; u < Math.min(width, (x + w) * density); u += 1) {
    const i = v * width + u; if (pixels[i * 4 + 3]! < 200) continue;
    counts.set(colourAt(i), (counts.get(colourAt(i)) ?? 0) + 1); sampled += 1; queue.push(i);
  }
  // Sums over a box: how much of what lies round a pixel has a colour of the roof.
  const wide = width + 1, roof = new Int32Array(wide * (height + 1)), solid = new Int32Array(wide * (height + 1));
  for (let y = 0; y < height; y += 1) { let a = 0, b = 0; for (let x = 0; x < width; x += 1) {
    const i = y * width + x; if (pixels[i * 4 + 3]! >= 200) { b += 1; if ((counts.get(colourAt(i)) ?? 0) > sampled * .002) a += 1; }
    roof[(y + 1) * wide + x + 1] = roof[y * wide + x + 1]! + a; solid[(y + 1) * wide + x + 1] = solid[y * wide + x + 1]! + b;
  } }
  const reach = 2 * density, sum = (of: Int32Array, x: number, y: number): number => {
    const l = Math.max(0, x - reach), t = Math.max(0, y - reach), r = Math.min(width, x + reach + 1), b = Math.min(height, y + reach + 1);
    return of[b * wide + r]! - of[t * wide + r]! - of[b * wide + l]! + of[t * wide + l]!;
  };
  const inside = (x: number, y: number): boolean => within === undefined || within.some(([l, t, w, h]) => x >= l * density && x < (l + w) * density && y >= t * density && y < (t + h) * density);
  const is = (i: number): boolean => pixels[i * 4 + 3]! >= 200 && inside(i % width, Math.floor(i / width)) && sum(roof, i % width, Math.floor(i / width)) >= sum(solid, i % width, Math.floor(i / width)) * .74;
  // What hangs together with one of the spots.
  const seen = new Uint8Array(width * height), landing: number[] = [], out = new Uint8ClampedArray(width * height * 4), found: number[] = [];
  for (const i of queue) seen[i] = 1;
  while (queue.length > 0) {
    const i = queue.pop()!, x = i % width; found.push(i);
    [out[i * 4], out[i * 4 + 1], out[i * 4 + 2], out[i * 4 + 3]] = WET_ROOF_COLOUR;
    for (const next of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (next >= 0 && next < seen.length && seen[next] === 0) { seen[next] = 1; if (is(next)) queue.push(next); }
  }
  for (let n = 0, count = Math.min(ROOF_LANDINGS, Math.floor(found.length / (ROOF_FOR_LANDING * density * density))); n < count; n += 1) { const i = found[Math.floor(weatherHash(n, width, 19) * found.length)]!; landing.push((i % width) / density, Math.floor(i / width) / density); }
  return { width, height, pixels: out, landing };
}

/* ---- the shadow of a cloud: large, and darker to the middle in three steps ---- */
export const CLOUD_WIDTH = 980, CLOUD_HEIGHT = 560, CLOUD_KINDS = 3;
export function paintCloud(kind: number): Painted {
  const pixels = new Uint8ClampedArray(CLOUD_WIDTH * CLOUD_HEIGHT * 4), lobes = Array.from({ length: 7 }, (_, n) => {
    const r = 95 + 62 * weatherHash(kind, n, 33), wide = r * 1.9 + 24, tall = r * 1.225 + 24;
    // The whole cloud lies inside its picture, or its shadow would have a straight edge.
    return { x: wide + (CLOUD_WIDTH - 2 * wide) * weatherHash(kind, n, 31), y: tall + (CLOUD_HEIGHT - 2 * tall) * weatherHash(kind, n, 32), r };
  });
  for (let y = 0; y < CLOUD_HEIGHT; y += 1) for (let x = 0; x < CLOUD_WIDTH; x += 1) {
    let dark = 0;
    for (const lobe of lobes) { const near = 1 - (((x - lobe.x) / 1.55) ** 2 + (y - lobe.y) ** 2) / (lobe.r * lobe.r * 1.5); if (near > 0) dark += near * near; }
    if (dark > .02) dark += (weatherNoise(x / 34, y / 24, 50 + kind) - .5) * .34 + (weatherNoise(x / 11, y / 8, 60 + kind) - .5) * .16;
    pixels[(y * CLOUD_WIDTH + x) * 4 + 3] = (dark > .74 ? 3 : dark > .46 ? 2 : dark > .22 ? 1 : 0) * 85;
  }
  return { width: CLOUD_WIDTH, height: CLOUD_HEIGHT, pixels };
}
