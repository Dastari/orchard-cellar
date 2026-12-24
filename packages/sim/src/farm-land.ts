/**
 * The land of a farm, made from the island (wiki: Roadmap/Farms From the Land).
 *
 * There is one island at two sizes. Every island tile is a block of 8 x 8 farm tiles, always the same one, whoever stands on it: farm tile (x, y) lies in
 * island tile (x / 8, y / 8), so farms side by side meet without a seam. Only distances grow. A cliff keeps its height, a tree its size, a stair becomes one
 * stair three tiles wide.
 *
 * A pure function of the island: no memory, no order, no chance. World and client get the same land. It reads the island through `FarmIsland`, so this file
 * needs no generator and no map document.
 */
import { farmLandRule, type FarmLandRule } from './farm-land-rules.js';
import { hash2, valueNoise } from './farm-land-noise.js';
import { TERRAIN_TRANSITION_DIRECTIONS, TRAIL_LONG, type TerrainTransition } from './terrain-elevation.js';

/** Farm tiles along one side of an island tile. Owner, 2026-12-24. */
export const FARM_BLOCK = 8;

export interface FarmIsland {
  /** Name of the land, see farm-land-rules. Outside the map: open sea. */
  readonly kind: (tileX: number, tileY: number) => string;
  readonly level: (tileX: number, tileY: number) => number;
  /** Which rock the cliffs here are of. */
  readonly cliff?: (tileX: number, tileY: number) => string;
  readonly stairs: readonly TerrainTransition[];
  /** The tree that grows here by nature, felled or not. Null where there is none. */
  readonly tree: (tileX: number, tileY: number) => string | null;
  /** Small things that lie here by nature, each with the number the block gets of it. */
  readonly things?: (tileX: number, tileY: number) => readonly { readonly kind: string; readonly count: number }[];
}

export interface FarmTree { readonly kind: string; readonly x: number; readonly y: number; readonly stage: 'mature' | 'young' | 'sapling' }
export interface FarmThing { readonly kind: string; readonly x: number; readonly y: number }
export interface FarmLand {
  /** First farm tile; tiles are counted over the whole island. */
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  /** Kinds that occur here; `ground` holds the number in this list. */
  readonly kinds: readonly string[]; readonly ground: Uint8Array;
  readonly levels: Int8Array;
  readonly cliffs: readonly string[]; readonly cliff: Uint8Array;
  readonly stairs: readonly TerrainTransition[];
  /** Row by row, so the number of a tree in this list is its name. */
  readonly trees: readonly FarmTree[];
  readonly things: readonly FarmThing[];
}

const B = FARM_BLOCK;
/** Tiles around the wanted ones that are worked out too. Every step below looks a few tiles further; together they stay under this. */
const LEVEL_ROOM = 14, STAIR_ROOM = 26, GROUND_ROOM = 14, MARGIN = LEVEL_ROOM + STAIR_ROOM + GROUND_ROOM;
/** No spot of a land, a level or a water is smaller than a square of this side. */
export const LAND_LEAST = 5;
const LEVEL_LEAST = 4, OVER_LEAST = 3;
const STAIR_WIDE = 3, STAIR_STRAIGHT = 2;
const DELTA = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] } as const;

/** Lines wander by up to this many island tiles, in long bends and in short ones. The place alone decides, so they go on at the neighbour. */
const LONG = { wave: 1.6 * B, by: .9 }, SHORT = { wave: .65 * B, by: .34 };
const wander = (x: number, y: number, seed: number): number => (valueNoise(x / LONG.wave, y / LONG.wave, seed) - .5) * LONG.by + (valueNoise(x / SHORT.wave, y / SHORT.wave, seed + 1) - .5) * SHORT.by;
/**
 * A bell that is 1 at 0 and about 1/e at `width`, by the square of the distance. Plain sums and products only: they give the same last digit in every browser
 * and in the world, which `Math.exp` does not promise.
 */
export const bell = (square: number, width: number): number => {
  const once = Math.max(0, 1 - square / (8 * width)), twice = once * once, four = twice * twice;
  return four * four;
};
/** How strongly an island tile counts, by the distance of its middle. Cliffs get round corners. */
const SOFT = .55;
/** A height with less than this share of its surroundings counts for more, or it would be smoothed away. A corner has .77. */
const LONE = .75;
/** Shores are rounder than cliffs: a river that runs aslant over the island must not show the steps of its tiles. */
export const SHORE = 1;
/** Lands keep a lone tile of the island as a spot of its own, and still get round corners: one sharp look at the tiles and one soft, half and half. */
export const PATCH = .3;

const distance = (dx: number, dy: number): number => Math.sqrt(dx * dx + dy * dy);
/** Where an island tile lies for a farm tile: at the tile, after wandering. */
export const placeOf = (x: number, y: number): readonly [number, number] => [(x + .5) / B + wander(x + .5, y + .5, 1), (y + .5) / B + wander(x + .5, y + .5, 3)];

/** A road keeps its width while the land round it grows. This much of it turns to land on each side, by half its width on the island. */
export const verge = (half: number): number => Math.min(.75, Math.max(0, half - .32));

const NONE = 0, WATER = 1, LAVA = 2, ROAD = 3, OVER = { water: WATER, lava: LAVA, road: ROAD } as const;
/** Island tiles that count for one farm tile: five by five round it. */
const AROUND = 25, REACH = 2;

/** The part of the island that a piece of farm land needs, read once. */
class Island {
  readonly names: string[] = []; readonly rules: FarmLandRule[] = [];
  readonly kind: Uint8Array; readonly level: Int16Array; readonly over: Uint8Array;
  /** One land on one height for two tiles round about, so there is nothing to weigh. */
  readonly #plain: Uint8Array;
  readonly #deep = new Map<number, number>(); readonly #whole = new Map<number, number>(); readonly #rock = new Map<number, number>();
  constructor(readonly source: FarmIsland, readonly x: number, readonly y: number, readonly width: number, readonly height: number) {
    const size = width * height, said = new Map<string, { readonly name: string; readonly rule: FarmLandRule }>(), kinds: string[] = [];
    this.kind = new Uint8Array(size); this.level = new Int16Array(size); this.over = new Uint8Array(size); this.#plain = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) {
      const tileX = x + i % width, tileY = y + Math.floor(i / width), kind = source.kind(tileX, tileY);
      kinds.push(kind);
      this.level[i] = source.level(tileX, tileY);
      if (said.has(kind)) continue;
      const rule = farmLandRule(kind), name = rule?.becomes ?? kind, becomes = farmLandRule(name);
      if (rule === null || becomes === null) throw new Error(`farm_land_without_rule:${name}:${tileX},${tileY}`);
      said.set(kind, { name, rule: becomes });
    }
    // By name, so that a number that settles a tie does not depend on the piece that was asked for.
    for (const { name, rule } of [...said.values()].sort((p, q) => p.name < q.name ? -1 : 1)) if (this.names.at(-1) !== name) { this.names.push(name); this.rules.push(rule); }
    const numbers = new Map([...said].map(([kind, { name }]) => [kind, this.names.indexOf(name)]));
    kinds.forEach((kind, i) => { const number = numbers.get(kind)!, { over } = this.rules[number]!; this.kind[i] = number; this.over[i] = over === undefined ? NONE : OVER[over]; });
    for (let j = REACH; j < height - REACH; j += 1) for (let i = REACH; i < width - REACH; i += 1) {
      const at = j * width + i;
      let plain = true;
      for (let k = 0; k < AROUND && plain; k += 1) { const other = at + (k % 5) - REACH + (Math.floor(k / 5) - REACH) * width; plain = this.kind[other] === this.kind[at] && this.level[other] === this.level[at]; }
      this.#plain[at] = plain ? 1 : 0;
    }
  }
  at(u: number, v: number): number { return (Math.floor(v) - this.y) * this.width + Math.floor(u) - this.x; }
  plain(at: number): boolean { return this.#plain[at] === 1; }
  /** The k-th of the tiles round `at`. */
  near(at: number, k: number): number { return at + (k % 5) - REACH + (Math.floor(k / 5) - REACH) * this.width; }
  weights(u: number, v: number, width: number, into: Float64Array): void {
    const a = Math.floor(u) - REACH + .5 - u, b = Math.floor(v) - REACH + .5 - v;
    let sum = 0;
    for (let k = 0; k < AROUND; k += 1) sum += into[k] = bell((a + k % 5) ** 2 + (b + Math.floor(k / 5)) ** 2, width);
    for (let k = 0; k < AROUND; k += 1) into[k]! /= sum;
  }
  /** How much of what lies about the middle of a tile is water (or lava) like its own. A brook has little of it, a lake is full. Other heights do not count: water runs right up to a cliff. */
  deep(at: number): number { return this.#share(this.#deep, this.over, at); }
  /** A tile that is alone in its land counts for more, or its neighbours would smooth it away. */
  alone(at: number): number { return Math.max(1, .65 / this.#share(this.#whole, this.kind, at)); }
  #share(known: Map<number, number>, of: Uint8Array, at: number): number {
    let deep = known.get(at);
    if (deep === undefined) {
      let own = 0, all = 0;
      for (let k = 0; k < AROUND; k += 1) {
        const other = this.near(at, k), weight = bell((k % 5 - REACH) ** 2 + (Math.floor(k / 5) - REACH) ** 2, SHORE);
        if (this.level[other] !== this.level[at]) continue;
        all += weight;
        if (of[other] === of[at]) own += weight;
      }
      known.set(at, deep = own / all);
    }
    return deep;
  }
  /** The same for a lone rock or hollow. Corners and ridges have enough of their own and stay as they are. */
  steep(at: number): number {
    let steep = this.#rock.get(at);
    if (steep === undefined) {
      let own = 0, all = 0;
      for (let k = 0; k < AROUND; k += 1) { const weight = bell((k % 5 - REACH) ** 2 + (Math.floor(k / 5) - REACH) ** 2, SOFT); all += weight; if (this.level[this.near(at, k)] === this.level[at]) own += weight; }
      const lack = LONE * all / own, cube = lack * lack * lack;
      this.#rock.set(at, steep = Math.max(1, cube * cube));
    }
    return steep;
  }
  /** Half the width of the road a tile belongs to: the point of the tile that lies deepest in it. */
  halfRoad(at: number): number {
    const u = this.x + at % this.width, v = this.y + Math.floor(at / this.width);
    return Math.max(...[[.5, .5], [0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => this.toVerge(u + dx!, v + dy!, 1.5)));
  }
  /** Distance from a point to the nearest tile that is no road, up to `most`. */
  toVerge(u: number, v: number, most: number): number {
    const reach = Math.ceil(most), a = Math.floor(u), b = Math.floor(v);
    let least = most;
    for (let y = b - reach; y <= b + reach; y += 1) for (let x = a - reach; x <= a + reach; x += 1) {
      if (this.over[(y - this.y) * this.width + x - this.x] !== ROAD) least = Math.min(least, distance(Math.max(0, x - u, u - x - 1), Math.max(0, y - v, v - y - 1)));
    }
    return least;
  }
}

/**
 * Takes away what is smaller than a square of `least` tiles: such tiles go to the spot beside them. Reaches `least` + 9 tiles.
 * `labels` has no meaning in itself; equal numbers belong together. Tiles of different heights never do.
 */
export function withoutCrumbs(labels: Uint8Array, width: number, height: number, least: number, heights?: Uint8Array): Uint8Array {
  const together = (i: number, j: number): boolean => heights === undefined || heights[i] === heights[j];
  const kept = new Uint8Array(labels.length), run = new Uint8Array(labels.length);
  // Side of the largest square of one kind that ends in each tile.
  for (let i = 0; i < labels.length; i += 1) {
    const x = i % width, own = labels[i]!;
    run[i] = x > 0 && i >= width && labels[i - 1] === own && labels[i - width] === own && labels[i - width - 1] === own && together(i, i - 1) && together(i, i - width) && together(i, i - width - 1) ? Math.min(least, 1 + Math.min(run[i - 1]!, run[i - width]!, run[i - width - 1]!)) : 1;
    if (run[i]! >= least) for (let j = 0; j < least; j += 1) kept.fill(1, i - j * width - least + 1, i - j * width + 1);
  }
  const out = labels.slice();
  for (let pass = 0; pass < 9; pass += 1) {
    const add: [number, number][] = [];
    for (let i = 0; i < out.length; i += 1) {
      if (kept[i] === 1) continue;
      const x = i % width, y = (i - x) / width;
      let best = -1, votes = 0;
      const seen = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1].filter(at => at >= 0 && kept[at] === 1 && together(i, at)).map(at => out[at]!);
      for (const label of seen) { const n = seen.filter(other => other === label).length; if (n > votes || (n === votes && label < best)) { best = label; votes = n; } }
      if (best >= 0) add.push([i, best]);
    }
    if (add.length === 0) break;
    for (const [i, label] of add) { out[i] = label; kept[i] = 1; }
  }
  return out;
}

/** The land of the farm tiles `x`..`x + width`, `y`..`y + height`, counted over the whole island. */
export function farmLand(source: FarmIsland, x: number, y: number, width: number, height: number): FarmLand {
  const X = x - MARGIN, Y = y - MARGIN, W = width + 2 * MARGIN, H = height + 2 * MARGIN, N = W * H, left = Math.floor(X / B) - 4, top = Math.floor(Y / B) - 4;
  const island = new Island(source, left, top, Math.ceil((X + W) / B) + 5 - left, Math.ceil((Y + H) / B) + 5 - top), { names, rules } = island;
  const us = new Float64Array(N), vs = new Float64Array(N), near = new Float64Array(AROUND), soft = new Float64Array(AROUND), tiles = new Int32Array(N);
  for (let i = 0; i < N; i += 1) { [us[i], vs[i]] = placeOf(X + i % W, Y + Math.floor(i / W)); tiles[i] = island.at(us[i]!, vs[i]!); }

  // Heights: the middle one of the island tiles round about, by weight.
  const LOW = 64;
  let levels: Uint8Array = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    const at = tiles[i]!;
    let least = island.level[at]!, most = least;
    if (!island.plain(at)) for (let k = 0; k < AROUND; k += 1) { const level = island.level[island.near(at, k)]!; least = Math.min(least, level); most = Math.max(most, level); }
    if (least < most) {
      island.weights(us[i]!, vs[i]!, SOFT, near);
      let all = 0;
      for (let k = 0; k < AROUND; k += 1) all += near[k]! *= island.steep(island.near(at, k));
      for (let sum = 0; ; least += 1) {
        for (let k = 0; k < AROUND; k += 1) if (island.level[island.near(at, k)] === least) sum += near[k]!;
        if (sum * 2 >= all || least === most) break;
      }
    }
    levels[i] = least + LOW;
  }
  levels = withoutCrumbs(levels, W, H, LEVEL_LEAST);
  const level = (fx: number, fy: number): number => fx < X || fy < Y || fx >= X + W || fy >= Y + H ? NaN : levels[(fy - Y) * W + fx - X]! - LOW;

  const stairs: TerrainTransition[] = [];
  for (const flight of flights(source.stairs)) {
    if (flight.x < left || flight.y < top || flight.x >= left + island.width || flight.y >= top + island.height) continue;
    const place = stairPlace(flight, level);
    if (place === null) continue;
    for (const { x: sx, y: sy, to } of place.ground) levels[(sy - Y) * W + sx - X] = to + LOW;
    stairs.push(...place.steps);
  }

  // What lies over the land: water, lava and roads. Numbers are those of the kinds, plus one; 0 is none.
  let overs: Uint8Array = new Uint8Array(N);
  const each = new Float64Array(names.length + 1);
  const heaviest = (): number => { let best = 0; for (let n = 1; n < each.length; n += 1) if (each[n]! > each[best]!) best = n; return best; };
  for (let i = 0; i < N; i += 1) {
    const at = tiles[i]!, own = levels[i]! - LOW;
    if (island.plain(at) && island.level[at] === own) { overs[i] = island.over[at] === NONE ? 0 : island.kind[at]! + 1; continue; }
    const groups = [0, 0, 0, 0];
    let all = 0;
    island.weights(us[i]!, vs[i]!, SHORE, near);
    for (let k = 0; k < AROUND; k += 1) { const other = island.near(at, k); if (island.level[other] === own) { groups[island.over[other]!]! += near[k]!; all += near[k]!; } }
    if (all === 0 || groups[NONE] === all) continue;
    const over = groups[WATER]! >= groups[LAVA]! && groups[WATER]! >= groups[ROAD]! ? WATER : groups[LAVA]! >= groups[ROAD]! ? LAVA : ROAD;
    let deep = 0, sea = 0;
    each.fill(0);
    for (let k = 0; k < AROUND; k += 1) {
      const other = island.near(at, k), number = island.kind[other]!;
      if (island.over[other] !== over || island.level[other] !== own) continue;
      each[number + 1]! += near[k]!;
      deep += (over === ROAD ? island.halfRoad(other) : island.deep(other)) * near[k]!;
      if (SEA.has(names[number]!)) sea += near[k]!;
    }
    const share = groups[over]!, part = share / all;
    // A river gives a strip of three tiles at most on each side to its banks, a brook hardly any; the sea keeps its shore.
    const open = over === ROAD ? part > .5 && island.toVerge(us[i]!, vs[i]!, 1) > verge(deep / share) : part > Math.min(.7 - .2 * sea / share, .75 * deep / share);
    if (open) overs[i] = heaviest();
  }
  overs = withoutCrumbs(overs, W, H, OVER_LEAST);
  // Nobody walks off a stair into the water.
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of stairs) for (const [sx, sy] of [[lowerTileX, lowerTileY], [upperTileX, upperTileY]] as const) {
    for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) { const px = sx + i - X, py = sy + j - Y; if (px >= 0 && py >= 0 && px < W && py < H) overs[py * W + px] = 0; }
  }

  // The land itself. It goes on under water and roads, so that no spot of it breaks in two there.
  let lands: Uint8Array = new Uint8Array(N);
  for (let i = 0; i < N; i += 1) {
    const at = tiles[i]!, own = levels[i]! - LOW;
    if (island.plain(at) && island.over[at] === NONE) { lands[i] = island.kind[at]! + 1; continue; }
    island.weights(us[i]!, vs[i]!, PATCH, near);
    island.weights(us[i]!, vs[i]!, SHORE, soft);
    each.fill(0);
    for (let k = 0; k < AROUND; k += 1) { const other = island.near(at, k); if (island.over[other] === NONE) each[island.kind[other]! + 1]! += (near[k]! + soft[k]!) * island.alone(other) * (island.level[other] === own ? 1 : 1e-6); }
    lands[i] = heaviest();
  }
  lands = withoutCrumbs(lands, W, H, LAND_LEAST, levels);

  const kinds: string[] = [], cliffs: string[] = [], ground = new Uint8Array(width * height), high = new Int8Array(width * height), cliff = new Uint8Array(width * height);
  const nameAt = (fx: number, fy: number): string => { const i = (fy - Y) * W + fx - X; return names[(overs[i]! || lands[i]!) - 1] ?? 'plains'; };
  const ruleOf = new Map(names.map((name, at) => [name, rules[at]!])), ruleAt = (fx: number, fy: number): FarmLandRule => ruleOf.get(nameAt(fx, fy)) ?? farmLandRule('plains')!;
  const put = (list: string[], name: string): number => { const at = list.indexOf(name); return at < 0 ? list.push(name) - 1 : at; };
  for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
    const at = j * width + i, inner = (j + MARGIN) * W + i + MARGIN;
    ground[at] = put(kinds, nameAt(x + i, y + j));
    high[at] = levels[inner]! - LOW;
    cliff[at] = put(cliffs, source.cliff?.(Math.floor(us[inner]!), Math.floor(vs[inner]!)) ?? '');
  }
  const inside = (fx: number, fy: number): boolean => fx >= x && fy >= y && fx < x + width && fy < y + height;
  const trees: FarmTree[] = [], things: FarmThing[] = [];
  const by = steps(stairs);
  for (let blockY = Math.floor(y / B); blockY * B < y + height; blockY += 1) for (let blockX = Math.floor(x / B); blockX * B < x + width; blockX += 1) {
    const free = (fx: number, fy: number): boolean => {
      const own = level(fx, fy);
      for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) if (level(fx + i, fy + j) !== own || ruleAt(fx + i, fy + j).over !== undefined || by.has(`${fx + i},${fy + j}`)) return false;
      return true;
    };
    const grown = blockTrees(source, blockX, blockY, (fx, fy) => free(fx, fy) ? ruleAt(fx, fy).trees : 'none');
    trees.push(...grown.filter(tree => inside(tree.x, tree.y)));
    things.push(...blockThings(source, blockX, blockY, ruleAt, grown, by, level).filter(thing => inside(thing.x, thing.y)));
  }
  const row = (p: { readonly x: number; readonly y: number }, q: { readonly x: number; readonly y: number }): number => p.y - q.y || p.x - q.x;
  return { x, y, width, height, kinds, ground, levels: high, cliffs, cliff, stairs: stairs.filter(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => inside(lowerTileX, lowerTileY) || inside(upperTileX, upperTileY)),
    trees: trees.sort(row), things: things.sort(row) };
}
/** The sea keeps its shore where the island has it. */
const SEA: ReadonlySet<string> = new Set(['water', 'water:sea']);

interface Flight {
  readonly contour: number;
  readonly kind: TerrainTransition['kind'];
  readonly direction: TerrainTransition['direction'];
  readonly look?: TerrainTransition['look'];
  readonly long?: TerrainTransition['long'];
  readonly x: number;
  readonly y: number;
  readonly wide: number;
}
/** Lanes side by side are one stair, whatever order the map names them in. */
function flights(stairs: readonly TerrainTransition[]): readonly Flight[] {
  const key = (s: TerrainTransition, by = 0): string => {
    const [dx] = DELTA[s.direction];
    return [s.contourLevel, s.kind, s.direction, s.look ?? '', s.long ?? '', s.lowerTileX + (dx === 0 ? by : 0), s.lowerTileY + (dx === 0 ? 0 : by)].join();
  };
  const all = new Set(stairs.map(stair => key(stair))), found: Flight[] = [];
  for (const stair of stairs) {
    if (all.has(key(stair, -1))) continue;
    let wide = 1;
    while (all.has(key(stair, wide))) wide += 1;
    found.push({
      contour: stair.contourLevel, kind: stair.kind, direction: stair.direction,
      ...(stair.look === undefined ? {} : { look: stair.look }),
      ...(stair.long === undefined ? {} : { long: stair.long }),
      x: stair.lowerTileX, y: stair.lowerTileY, wide,
    });
  }
  return found.sort((p, q) => p.contour - q.contour || p.y - q.y || p.x - q.x);
}

interface Placed { readonly steps: readonly TerrainTransition[]; readonly ground: readonly { readonly x: number; readonly y: number; readonly to: number }[] }
/**
 * One way up where the cliff runs straight nearest to the middle of its block: plain stairs and trails are three tiles wide, ladders and ropes one, and
 * natural ramps keep their narrow 1- or 2-tile width. The rule for stairs asks for two more tiles of straight cliff on each side and two rows of high ground
 * (or half `long` level tiles on each side of a trail); where the cliff bends, the few tiles that are missing are made straight.
 */
function stairPlace({ contour, kind, direction, look, long, x, y, wide }: Flight, level: (x: number, y: number) => number): Placed | null {
  const [dx, dy] = DELTA[direction], across = dx === 0 ? [1, 0] as const : [0, 1] as const;
  const broad = kind === 'ladder' || kind === 'rope' ? 1 : look === 'ramp' ? Math.min(2, Math.max(1, wide)) : STAIR_WIDE;
  const first = -Math.floor((broad - 1) / 2), last = first + broad - 1;
  const sideLow = first - STAIR_STRAIGHT, sideHigh = last + STAIR_STRAIGHT;
  const depth = look === 'trail' ? Math.max(2, (long ?? TRAIL_LONG) / 2) : 2;
  // Middle of the edge between the lower and the upper island tile, in farm tiles.
  const mx = dx === 0 ? Math.floor((x + wide / 2) * B) : (x + (dx > 0 ? 1 : 0)) * B - (dx > 0 ? 1 : 0), my = dy === 0 ? Math.floor((y + wide / 2) * B) : (y + (dy > 0 ? 1 : 0)) * B - (dy > 0 ? 1 : 0);
  let best: Placed | null = null, least = Infinity;
  for (let away = -B; away <= B; away += 1) for (let along = -6; along <= 6; along += 1) {
    const cx = mx + across[0] * along + dx * away, cy = my + across[1] * along + dy * away;
    const ground: { x: number; y: number; to: number }[] = [];
    let cost = Math.abs(along) * .11 + Math.abs(away) * .1;
    for (let s = sideLow; s <= sideHigh && cost < least; s += 1) for (let deep = -depth; deep < depth; deep += 1) {
      const fx = cx + across[0] * s - dx * deep, fy = cy + across[1] * s - dy * deep, to = deep < 0 ? contour : contour - 1, is = level(fx, fy);
      if (Number.isNaN(is)) return null;
      if (is !== to) { ground.push({ x: fx, y: fy, to }); cost += 1; }
    }
    if (cost >= least) continue;
    least = cost;
    best = { ground, steps: Array.from({ length: broad }, (_, n) => {
      const lowerTileX = cx + across[0] * (first + n), lowerTileY = cy + across[1] * (first + n);
      return {
        contourLevel: contour, kind, direction,
        ...(look === undefined ? {} : { look }),
        ...(long === undefined ? {} : { long }),
        lowerTileX, lowerTileY, upperTileX: lowerTileX + dx, upperTileY: lowerTileY + dy,
      };
    }) };
  }
  return best;
}
const steps = (stairs: readonly TerrainTransition[]): ReadonlySet<string> => new Set(stairs.flatMap(s => [`${s.lowerTileX},${s.lowerTileY}`, `${s.upperTileX},${s.upperTileY}`]));

/** Trees stand in a loose net of this many tiles, so no two share one. */
const NET = 2.7;
/**
 * Trees of one block. A tree of the island is a small group, a wood tile a piece of wood. Where the island has a tree there is always at least one,
 * or the farm would tell another story than the island.
 */
function blockTrees(source: FarmIsland, blockX: number, blockY: number, grows: (x: number, y: number) => FarmLandRule['trees']): FarmTree[] {
  const own = source.tree(blockX, blockY), about: { readonly kind: string; readonly x: number; readonly y: number }[] = [];
  for (let j = -3; j <= 3; j += 1) for (let i = -3; i <= 3; i += 1) { const kind = source.tree(blockX + i, blockY + j); if (kind !== null) about.push({ kind, x: blockX + i, y: blockY + j }); }
  if (about.length === 0) return [];
  const trees: FarmTree[] = [];
  let spare: { readonly tree: FarmTree; readonly luck: number } | null = null;
  const treeAt = (x: number, y: number, a: number, b: number): { readonly tree: FarmTree; readonly group: number } => {
    const [u, v] = placeOf(x, y);
    let group = 0, kind = own ?? about[0]!.kind, nearest = Infinity;
    for (const tree of about) {
      const far = distance(u - tree.x - .5, v - tree.y - .5), by = far + hash2(a + tree.x, b + tree.y, 24) * .7;
      if (far < 2.5) group += bell(far * far, .52);
      if (by < nearest) { nearest = by; kind = tree.kind; }
    }
    const age = hash2(a, b, 25);
    return { group, tree: { kind, x, y, stage: age < .13 ? 'young' : age < .17 ? 'sapling' : 'mature' } };
  };
  for (let b = Math.floor(blockY * B / NET) - 1; b * NET < (blockY + 1) * B; b += 1) for (let a = Math.floor(blockX * B / NET) - 1; a * NET < (blockX + 1) * B; a += 1) {
    const x = Math.floor((a + .2 + hash2(a, b, 21) * .6) * NET), y = Math.floor((b + .2 + hash2(a, b, 22) * .6) * NET);
    if (Math.floor(x / B) !== blockX || Math.floor(y / B) !== blockY) continue;
    const land = grows(x, y);
    if (land === 'none') continue;
    const luck = hash2(a, b, 23), { tree, group } = treeAt(x, y, a, b), chance = land === 'wood' ? .5 + Math.min(.44, group * .35) : Math.min(.86, group * .92 - .04);
    if (luck < chance) trees.push(tree);
    else if (own !== null && (spare === null || luck < spare.luck)) spare = { tree, luck };
  }
  if (trees.length > 0 || own === null) return trees;
  if (spare !== null) return [spare.tree];
  // Hardly any room, such as a tree on a narrow bank: the free tile nearest to the middle.
  let best: FarmTree | null = null, least = Infinity;
  for (let j = 0; j < B; j += 1) for (let i = 0; i < B; i += 1) {
    const x = blockX * B + i, y = blockY * B + j, far = (i - 3.5) ** 2 + (j - 3.5) ** 2 + hash2(x, y, 26);
    if (far < least && grows(x, y) !== 'none') { least = far; best = { kind: own, x, y, stage: 'mature' }; }
  }
  return best === null ? [] : [best];
}

function blockThings(source: FarmIsland, blockX: number, blockY: number, rule: (x: number, y: number) => FarmLandRule, trees: readonly FarmTree[], stairs: ReadonlySet<string>, level: (x: number, y: number) => number): FarmThing[] {
  const wanted = source.things?.(blockX, blockY) ?? [], taken = new Set(trees.map(({ x, y }) => `${x},${y}`)), found: FarmThing[] = [];
  const wet = rule(blockX * B + 4, blockY * B + 4).over === 'water';
  let n = 0;
  for (const { kind, count } of wanted) for (let i = 0; i < count; i += 1) for (let attempt = 0; attempt < 6; attempt += 1) {
    n += 1;
    const x = blockX * B + Math.floor(hash2(blockX * 31 + n, blockY, 41) * B), y = blockY * B + Math.floor(hash2(blockX, blockY * 31 + n, 42) * B), key = `${x},${y}`;
    // On a cliff's edge it would hang in the wall. What swims keeps to water, all else to land.
    if (taken.has(key) || stairs.has(key) || level(x, y + 1) !== level(x, y) || (rule(x, y).over === 'water') !== wet || rule(x, y).over === 'lava' || rule(x, y).over === 'road') continue;
    taken.add(key); found.push({ kind, x, y });
    break;
  }
  return found;
}

/** The name of the land under a farm tile. */
export const farmKindAt = (land: FarmLand, x: number, y: number): string => land.kinds[land.ground[(y - land.y) * land.width + x - land.x]!]!;
export const farmLevelAt = (land: FarmLand, x: number, y: number): number => land.levels[(y - land.y) * land.width + x - land.x]!;

/** Where a cliff ends below: the first tile of the low ground beside its edge, its height, and how many levels the cliff is high. */
export interface FarmCliffFoot { readonly x: number; readonly y: number; readonly level: number; readonly drop: number }
/**
 * The foot of the cliff that falls from this tile to `side`, or null where the ground does not fall there. It is the tile right beside the edge, on every side:
 * the rock itself takes no tiles. Ask for land one tile wider than the plot, because nothing is known of tiles outside `land`.
 */
export function farmCliffFoot(land: FarmLand, x: number, y: number, side: TerrainTransition['direction']): FarmCliffFoot | null {
  const [dx, dy] = DELTA[side], fx = x + dx, fy = y + dy;
  if (!holds(land, x, y) || !holds(land, fx, fy)) return null;
  const level = farmLevelAt(land, fx, fy), drop = farmLevelAt(land, x, y) - level;
  return drop > 0 ? { x: fx, y: fy, level, drop } : null;
}
/** The sides on which this tile is the edge of a cliff and the ground falls. None: not an edge. Two or more: a corner. */
export const farmEdgeSides = (land: FarmLand, x: number, y: number): readonly TerrainTransition['direction'][] => TERRAIN_TRANSITION_DIRECTIONS.filter(side => farmCliffFoot(land, x, y, side) !== null);
const holds = (land: FarmLand, x: number, y: number): boolean => x >= land.x && y >= land.y && x < land.x + land.width && y < land.y + land.height;
