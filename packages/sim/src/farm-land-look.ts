/**
 * How the land of a farm looks (wiki: Roadmap/Farms From the Land): which land a tile belongs to, its ground, water, rock and road, and the forest round it.
 * The map says it tile by tile, as Studio painted it, and a farm grows it to its own size with the lines its ground follows (farm-land.ts).
 *
 * Looks only: nothing here blocks anybody or decides what grows. The player's game works it out for the farm and for what lies beyond its line at once, so
 * the line shows nowhere, and it follows the island when somebody paints there. The world never asks for it.
 */
import { bell, FARM_BLOCK, LAND_LEAST, PATCH, placeOf, SHORE, verge, withoutCrumbs } from './farm-land.js';
import { FARM_PLOT, type FarmPlotPlace } from './farm-land-plots.js';
import { isRoadPart, type FarmChunkSource } from './farm-land-chunks.js';
import type { CellPart, CellPartSlot } from './map-cell-parts.js';
import { SURVIVAL_BIOMES } from './survival-biomes.js';
import { parseTerrainPicture, TERRAIN_PICTURE_RECORD, TERRAIN_PICTURE_SQUARE as SQUARE } from './terrain-pictures.js';
import { WORLD_CHUNK_HALO, WORLD_CHUNK_SIZE, WORLD_CHUNK_STRIDE, type WorldChunk } from './world-chunk.js';

/** The look of the island round a plot. */
export interface FarmIslandLook {
  readonly x: number; readonly y: number; readonly size: number;
  readonly kind: (tileX: number, tileY: number) => string;
  readonly level: (tileX: number, tileY: number) => number;
  readonly parts: (tileX: number, tileY: number) => readonly CellPart[];
  /** Whether the island here is painted by lands. That hangs on the whole island, so it is read from the pictures the map shows; null where it shows none. */
  readonly byLands: (tileX: number, tileY: number) => boolean | null;
  /** The same for fresh water: painted through and through, or moving. */
  readonly still: (tileX: number, tileY: number) => boolean | null;
}
/** What the painters are told about a farm besides its ground. By index, row by row. */
export interface FarmLook {
  readonly cellParts: ReadonlyMap<number, readonly CellPart[]>;
  /** The squares of 16 x 16 farm tiles that are painted by lands, as `x,y`. Missing where the map shows no pictures: then the tiles decide. */
  readonly landSquares?: ReadonlySet<string>;
  /** 1: water that is painted. 2: water that moves. 0: nobody knows. */
  readonly stillWater?: Uint8Array;
}

const TRAIL = 'path:trodden';
const WET: ReadonlySet<string> = new Set(['freshwater', 'waterfall', 'oasis_water']), SEA = 'water', ROAD = 'paving', FIRE = 'lava';
const NOTHING: readonly CellPart[] = [];

/** Null while a piece of the map is not there. */
export function farmLookFromChunks(source: FarmChunkSource, plot: FarmPlotPlace, reach: number): FarmIslandLook | null {
  const { manifest } = source, x0 = plot.tileX - reach, y0 = plot.tileY - reach, size = FARM_PLOT + 2 * reach, chunks = new Map<string, WorldChunk>(), parts = new Map<number, readonly CellPart[]>();
  /** Squares with a picture of their ground: 1 for the painter of today, 2 for the one of lands. */
  const painters = new Map<string, 1 | 2>(), solid = new Set<string>(), open = new Set<string>();
  const at = (x: number, y: number): number => (x < x0 || y < y0 || x >= x0 + size || y >= y0 + size ? -1 : (y - y0) * size + x - x0);
  for (let cy = Math.floor(y0 / WORLD_CHUNK_SIZE); cy * WORLD_CHUNK_SIZE < y0 + size; cy += 1) for (let cx = Math.floor(x0 / WORLD_CHUNK_SIZE); cx * WORLD_CHUNK_SIZE < x0 + size; cx += 1) {
    if (cx < 0 || cy < 0 || cx * WORLD_CHUNK_SIZE >= manifest.width || cy * WORLD_CHUNK_SIZE >= manifest.height) continue;
    const chunk = source.peekChunk(cx, cy);
    if (chunk === undefined) return null;
    chunks.set(`${cx},${cy}`, chunk);
    for (const [local, list] of Object.entries(chunk.cellParts ?? {})) {
      const i = at(cx * WORLD_CHUNK_SIZE + Number(local) % WORLD_CHUNK_SIZE, cy * WORLD_CHUNK_SIZE + Math.floor(Number(local) / WORLD_CHUNK_SIZE));
      if (i >= 0) parts.set(i, list as unknown as readonly CellPart[]);
    }
    for (const record of chunk.records) {
      if (record.kind !== TERRAIN_PICTURE_RECORD || record.tileX + SQUARE <= x0 || record.tileY + SQUARE <= y0 || record.tileX >= x0 + size || record.tileY >= y0 + size) continue;
      const picture = parseTerrainPicture(record);
      if (picture === null || (picture.painter !== 'ground' && picture.painter !== 'land')) continue;
      painters.set(`${picture.squareX},${picture.squareY}`, picture.painter === 'land' ? 2 : 1);
      if (picture.painter === 'land') for (const piece of picture.pieces) for (let y = 0; y < piece.h; y += 1) for (let x = 0; x < piece.w; x += 1) (piece.solid === true ? solid : open).add(`${record.tileX + piece.x + x},${record.tileY + piece.y + y}`);
    }
  }
  const read = (field: 'biomes' | 'elevations', x: number, y: number): number => {
    const cx = Math.floor(x / WORLD_CHUNK_SIZE), cy = Math.floor(y / WORLD_CHUNK_SIZE);
    return Number(chunks.get(`${cx},${cy}`)?.arrays[field]?.[(y - cy * WORLD_CHUNK_SIZE + WORLD_CHUNK_HALO) * WORLD_CHUNK_STRIDE + x - cx * WORLD_CHUNK_SIZE + WORLD_CHUNK_HALO] ?? 0);
  };
  const outside = (x: number, y: number): boolean => x < 0 || y < 0 || x >= manifest.width || y >= manifest.height, partsAt = (x: number, y: number): readonly CellPart[] => parts.get(at(x, y)) ?? NOTHING;
  return {
    x: x0, y: y0, size, parts: partsAt,
    kind: (x, y) => outside(x, y) ? SEA : partsAt(x, y).some(isRoadPart) ? ROAD : SURVIVAL_BIOMES[read('biomes', x, y)] ?? SEA,
    level: (x, y) => outside(x, y) ? 0 : read('elevations', x, y),
    byLands: (x, y) => { const painter = painters.get(`${Math.floor(x / SQUARE)},${Math.floor(y / SQUARE)}`); return painter === undefined ? null : painter === 2; },
    still: (x, y) => { const name = `${x},${y}`; return solid.has(name) ? true : open.has(name) || painters.get(`${Math.floor(x / SQUARE)},${Math.floor(y / SQUARE)}`) === 2 ? false : null; },
  };
}

/** Farm tiles round the wanted ones that take part, so that a spot at the edge is not cut to a crumb. */
const MARGIN = LAND_LEAST + 9, SIDE = 5, REACH = 2;

export interface FarmLookLand {
  /** First farm tile, counted over the whole island. */
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
  /** Kind and height of the farm's own tiles, counted in the same way. */
  readonly kind: (x: number, y: number) => string;
  readonly level: (x: number, y: number) => number;
  /** No tree of a forest has its foot here: the plot. */
  readonly clear: (x: number, y: number) => boolean;
}

export function farmLook(island: FarmIslandLook, { x, y, width, height, kind, level, clear }: FarmLookLand): FarmLook {
  const W = width + 2 * MARGIN, H = height + 2 * MARGIN, X = x - MARGIN, Y = y - MARGIN, { size } = island, tiles = size * size;
  const tileX = (i: number): number => island.x + i % size, tileY = (i: number): number => island.y + Math.floor(i / size);
  const kinds = Array.from({ length: tiles }, (_, i) => island.kind(tileX(i), tileY(i))), levels = Int16Array.from({ length: tiles }, (_, i) => island.level(tileX(i), tileY(i)));
  const wet = (what: string): boolean => WET.has(what), dry = (what: string): boolean => what !== SEA && what !== FIRE && !wet(what);
  const own = Array.from({ length: tiles }, (_, i) => island.parts(tileX(i), tileY(i))), found = new Map<number, CellPart[]>();
  /** The island tile a farm tile lies on, and where in it, worked out once. */
  let base: Int32Array | null = null;
  const us = new Float64Array(W * H), vs = new Float64Array(W * H);
  const places = (): Int32Array => {
    if (base !== null) return base;
    base = new Int32Array(W * H);
    for (let i = 0; i < base.length; i += 1) { [us[i], vs[i]] = placeOf(X + i % W, Y + Math.floor(i / W)); base[i] = (Math.floor(vs[i]!) - island.y) * size + Math.floor(us[i]!) - island.x; }
    return base;
  };
  /**
   * Which name each farm tile gets, from the names of the island tiles round it, by weight, as farm-land.ts weighs lands. -1: the tile has no say. 0: no name.
   * Names on another height hardly count. A tile that stands alone counts for more, or it would be smoothed away.
   */
  const grow = (names: Int16Array, most: number): Uint8Array | null => {
    if (!names.some(name => name > 0)) return null;
    const at = places(), out = new Uint8Array(W * H), sharp = new Float64Array(SIDE * SIDE), soft = new Float64Array(SIDE * SIDE), votes = new Float64Array(most + 1), alone = new Float64Array(tiles).fill(-1), plain = new Int8Array(tiles).fill(-1);
    const near = (i: number, k: number): number => i + (k % SIDE) - REACH + (Math.floor(k / SIDE) - REACH) * size;
    const isPlain = (i: number): boolean => { if (plain[i]! < 0) { let all = names[i]! >= 0; for (let k = 0; k < SIDE * SIDE && all; k += 1) all = names[near(i, k)] === names[i]; plain[i] = all ? 1 : 0; } return plain[i] === 1; };
    const lone = (i: number): number => {
      if (alone[i]! < 0) {
        let same = 0, all = 0;
        for (let k = 0; k < SIDE * SIDE; k += 1) { const other = near(i, k); if (other < 0 || other >= tiles || levels[other] !== levels[i]) continue; const weight = bell((k % SIDE - REACH) ** 2 + (Math.floor(k / SIDE) - REACH) ** 2, SHORE); all += weight; if (names[other] === names[i]) same += weight; }
        alone[i] = Math.max(1, .65 * all / same);
      }
      return alone[i]!;
    };
    for (let i = 0; i < out.length; i += 1) {
      const here = at[i]!;
      if (isPlain(here)) { out[i] = names[here]!; continue; }
      const fx = X + i % W, fy = Y + Math.floor(i / W), inside = fx >= x && fy >= y && fx < x + width && fy < y + height, high = inside ? level(fx, fy) : levels[here]!, a = Math.floor(us[i]!) - REACH + .5 - us[i]!, b = Math.floor(vs[i]!) - REACH + .5 - vs[i]!;
      let one = 0, two = 0;
      for (let k = 0; k < SIDE * SIDE; k += 1) { const far = (a + k % SIDE) ** 2 + (b + Math.floor(k / SIDE)) ** 2; one += sharp[k] = bell(far, PATCH); two += soft[k] = bell(far, SHORE); }
      votes.fill(0);
      for (let k = 0; k < SIDE * SIDE; k += 1) { const other = near(here, k), name = names[other]!; if (name >= 0) votes[name]! += (sharp[k]! / one + soft[k]! / two) * lone(other) * (levels[other] === high ? 1 : 1e-6); }
      let best = 0;
      for (let name = 1; name <= most; name += 1) if (votes[name]! > votes[best]!) best = name;
      out[i] = best;
    }
    return withoutCrumbs(out, W, H, LAND_LEAST);
  };
  const each = (grown: Uint8Array | null, wanted: (what: string, x: number, y: number) => boolean, put: (at: number, name: number) => void): void => {
    if (grown !== null) for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) { const name = grown[(j + MARGIN) * W + i + MARGIN]!; if (name > 0 && wanted(kind(x + i, y + j), x + i, y + j)) put(j * width + i, name); }
  };
  const add = (at: number, part: CellPart): void => { const list = found.get(at); if (list === undefined) found.set(at, [part]); else list.push(part); };
  /** One part of the tiles. `says`: the island tiles that have a say in it. `wanted`: the farm tiles that can carry it. */
  const slot = (is: (part: CellPart) => boolean, says: (i: number) => boolean, wanted: (what: string, x: number, y: number) => boolean): void => {
    const list: CellPart[] = [], names = Int16Array.from({ length: tiles }, (_, i) => {
      if (!says(i)) return -1;
      const part = own[i]!.find(is);
      if (part === undefined) return 0;
      let name = list.findIndex(other => other.slot === part.slot && other.family === part.family);
      if (name < 0) name = list.push({ slot: part.slot, ...(part.family === undefined ? {} : { family: part.family }) }) - 1;
      return name + 1;
    });
    each(grow(names, list.length), wanted, (at, name) => add(at, list[name - 1]!));
  };
  const named = (name: CellPartSlot) => ({ slot: which }: CellPart): boolean => which === name, used = new Set(own.flatMap(list => list.map(({ slot: which }) => which)));
  const kindAt = (i: number): string => kinds[i]!;
  /** Only tiles beside another height have a wall to show their rock on. */
  const steep = (i: number): boolean => { for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) { const other = i + b * size + a; if (other >= 0 && other < tiles && levels[other] !== levels[i]) return true; } return false; };
  const any = (what: string): boolean => what !== SEA, road = (what: string): boolean => what === ROAD;
  if (used.has('land')) slot(named('land'), i => any(kindAt(i)), any);
  if (used.has('belt')) slot(named('belt'), i => any(kindAt(i)), any);
  if (used.has('ground')) slot(named('ground'), i => dry(kindAt(i)), dry);
  if (used.has('kind_of_water')) slot(named('kind_of_water'), i => wet(kindAt(i)) || kindAt(i) === FIRE, what => wet(what) || what === FIRE);
  if (used.has('rock')) slot(named('rock'), steep, any);
  if (own.some(list => list.some(isRoadPart))) slot(isRoadPart, i => road(kindAt(i)), road);
  if (used.has('forest')) slot(named('forest'), i => dry(kindAt(i)) && !road(kindAt(i)), (what, fx, fy) => dry(what) && !road(what) && !clear(fx, fy));
  if (used.has(TRAIL)) {
    const trodden = own.map(list => list.some(named(TRAIL))), at = places(), half = new Float64Array(tiles).fill(-1);
    const toEdge = (u: number, v: number, most: number): number => {
      const reach = Math.ceil(most), a = Math.floor(u), b = Math.floor(v);
      let least = most;
      for (let q = b - reach; q <= b + reach; q += 1) for (let p = a - reach; p <= a + reach; p += 1) if (trodden[(q - island.y) * size + p - island.x] !== true) least = Math.min(least, Math.hypot(Math.max(0, p - u, u - p - 1), Math.max(0, q - v, v - q - 1)));
      return least;
    };
    for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
      const place = (j + MARGIN) * W + i + MARGIN, tile = at[place]!;
      if (trodden[tile] !== true || !dry(kind(x + i, y + j))) continue;
      // A trail keeps its width as a road does, while the land round it grows.
      if (half[tile]! < 0) half[tile] = Math.max(...[[.5, .5], [0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => toEdge(tileX(tile) + dx!, tileY(tile) + dy!, 1.5)));
      if (toEdge(us[place]!, vs[place]!, 1) > verge(half[tile]!)) add(j * width + i, { slot: TRAIL });
    }
  }

  // What hangs on the whole island, from the pictures it shows.
  const landSquares = new Set<string>();
  let shown = false;
  for (let squareY = 0; squareY * SQUARE < height; squareY += 1) for (let squareX = 0; squareX * SQUARE < width; squareX += 1) {
    const px = Math.floor((x + (squareX + .5) * SQUARE) / FARM_BLOCK), py = Math.floor((y + (squareY + .5) * SQUARE) / FARM_BLOCK);
    let painted = island.byLands(px, py);
    // Two islands never share a square, so the next square with a picture is of the same one, or open sea lies between.
    for (let b = -1; b <= 1 && painted === null; b += 1) for (let a = -1; a <= 1 && painted === null; a += 1) painted = island.byLands(px + a * SQUARE, py + b * SQUARE);
    if (painted !== null) shown = true;
    if (painted === true) landSquares.add(`${squareX},${squareY}`);
  }
  if (landSquares.size === 0) return { cellParts: found, ...(shown ? { landSquares } : {}) };
  const stillWater = new Uint8Array(width * height), says = Int16Array.from({ length: tiles }, (_, i) => { const still = wet(kindAt(i)) ? island.still(tileX(i), tileY(i)) : null; return still === null ? -1 : still ? 1 : 2; });
  each(grow(says, 2), wet, (at, name) => { stillWater[at] = name; });
  return { cellParts: found, landSquares, stillWater };
}
