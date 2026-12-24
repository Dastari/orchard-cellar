import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { PAINTED_CLIFF_FAMILIES } from '@orchard/sim/terrain/tileset-registry';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import type { TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import {
  GROUND_OF_BIOME, paintGroundSquare, SQUARE_TILES, TILE_PIXELS, wallSquareKey, type GroundSquareInput, type PaintedGround, type PackedSquare, type WallSquareInput, type WallStair,
} from '@orchard/terrain-painter';
import { paintBuiltSquare, type BuiltStair } from '@orchard/terrain-painter/built';

/**
 * Paints the land of a farm (wiki: Roadmap/Farms From the Land). The island comes as finished pictures, but a farm is different for every place and every stair
 * its owner builds, so the player's game paints it, in a worker (farm-paint.worker.ts). It tells the painters what Studio tells them of the island;
 * scripts/farm-paint.test.ts holds the two together. A farm has no trails and no quays, so nothing here asks for them.
 */
export type FarmPaintLand = Pick<TerrainArray, 'width' | 'height' | 'biomes' | 'elevations' | 'cliffFamilies' | 'cliffFamilyIds' | 'terrainTransitions'>;
export type FarmPaintLayer = 'ground' | 'wall';
export interface FarmPainting { readonly pieces: readonly TerrainPicturePiece[]; readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }

/** Lands with a look of their own, which these painters do not have. A square near one keeps its tiles. */
const OWN_LOOK: ReadonlySet<string> = new Set(['volcanic_ash', 'lava']), WET: ReadonlySet<string> = new Set(['freshwater', 'oasis_water']), ROCK: ReadonlySet<string> = new Set(PAINTED_CLIFF_FAMILIES);
const AROUND = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/** How far a square of ground and one of walls look. */
const NEAR = 5, REACH = 12, HIGHEST = 15;
const PIXELS = SQUARE_TILES * TILE_PIXELS;

/** Flights that belong together: lanes side by side are one stair, and flights one above the other too. The island's own stairs from the side are of stone. */
export function builtStairs(transitions: readonly TerrainTransition[]): readonly BuiltStair[] {
  const flights = transitions.filter(({ kind, direction, made }) => (kind === 'stairs' || kind === 'slope') && direction !== 'down' && (made !== undefined || direction !== 'up'));
  const name = (kind: string, climb: string, level: number, x: number, y: number): string => `${kind} ${climb} ${level} ${x} ${y}`;
  const of = ({ made = 'stone', direction }: TerrainTransition) => ({ kind: made, climb: direction as BuiltStair['climb'] });
  const byFoot = new Set(flights.map(flight => name(of(flight).kind, flight.direction, flight.contourLevel, flight.lowerTileX, flight.lowerTileY)));
  const tops = new Set(flights.map(flight => name(of(flight).kind, flight.direction, flight.contourLevel, flight.upperTileX, flight.upperTileY)));
  const lanes: BuiltStair[] = [];
  for (const flight of flights) {
    const { kind, climb } = of(flight), { contourLevel, lowerTileX: x, lowerTileY: y, upperTileX, upperTileY } = flight, dx = upperTileX - x, dy = upperTileY - y;
    if (tops.has(name(kind, climb, contourLevel - 1, x, y))) continue;
    let steps = 1;
    while (byFoot.has(name(kind, climb, contourLevel + steps, x + dx * steps, y + dy * steps))) steps += 1;
    lanes.push({ kind, climb, x, y, wide: 1, low: contourLevel - 1, steps });
  }
  const found: BuiltStair[] = [];
  for (const lane of lanes.sort((a, b) => a.low - b.low || (a.climb < b.climb ? -1 : a.climb > b.climb ? 1 : 0) || (a.climb === 'up' ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y))) {
    const at = found.findIndex(({ kind, climb, x, y, wide, low, steps }) => kind === lane.kind && climb === lane.climb && low === lane.low && steps === lane.steps && (climb === 'up' ? y === lane.y && x + wide === lane.x : x === lane.x && y + wide === lane.y));
    if (at < 0) found.push(lane); else found[at] = { ...found[at]!, wide: found[at]!.wide + 1 };
  }
  return found;
}

/** Paints single squares of one farm. Null where nothing is to paint, or where the land has a look of its own. */
export function farmPainter(land: FarmPaintLand): (layer: FarmPaintLayer, squareX: number, squareY: number) => FarmPainting | null {
  const { width, height } = land, at = (x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x);
  const biome = (x: number, y: number): string => { const i = at(x, y); return i < 0 ? 'water' : SURVIVAL_BIOMES[land.biomes[i]!] ?? 'water'; };
  const level = (x: number, y: number): number => { const i = at(x, y); return i < 0 ? 0 : land.elevations[i]!; };
  const flows = (x: number, y: number): boolean => WET.has(biome(x, y)) || biome(x, y) === 'waterfall';
  /** Water runs over the edge to the south here. */
  const crest = (x: number, y: number): boolean => flows(x, y) && flows(x, y + 1) && level(x, y) > level(x, y + 1);
  const onRim = (x: number, y: number): boolean => AROUND.some(([dx, dy]) => level(x + dx, y + dy) < level(x, y) && !WET.has(biome(x + dx, y + dy)));
  const kind = (x: number, y: number): string => {
    const own = biome(x, y);
    if (crest(x, y)) return GROUND_OF_BIOME[own === 'waterfall' ? 'freshwater' : own] ?? 'grass';
    return WET.has(own) && onRim(x, y) ? 'grass' : GROUND_OF_BIOME[own] ?? 'grass';
  };
  const quiet = (x: number, y: number): boolean => biome(x, y) === 'paving';
  const near = (x0: number, y0: number, room: number, is: (x: number, y: number) => boolean): boolean => {
    for (let y = y0 - room; y < y0 + SQUARE_TILES + room; y += 1) for (let x = x0 - room; x < x0 + SQUARE_TILES + room; x += 1) if (is(x, y)) return true;
    return false;
  };
  const ownLook = (x: number, y: number): boolean => OWN_LOOK.has(biome(x, y));
  const transitions = land.terrainTransitions ?? [], built = builtStairs(transitions);
  const stairs: readonly WallStair[] = transitions.filter(({ kind: sort, direction, made }) => (sort === 'stairs' || sort === 'slope') && direction === 'up' && made === undefined)
    .map(({ contourLevel, lowerTileX, lowerTileY }) => ({ level: contourLevel, x: lowerTileX, y: lowerTileY }));
  const falls: { x: number; y: number; w: number; from: number; to: number }[] = [];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const from = level(x, y);
    if (from <= 0 || !crest(x, y)) continue;
    const to = level(x, y + 1), beside = falls.at(-1);
    if (beside !== undefined && beside.y === y && beside.x + beside.w === x && beside.from === from && beside.to === to) beside.w += 1;
    else falls.push({ x, y, w: 1, from, to });
  }
  /** The ground of a square, painted once for itself and for the walls that take their colours from it. */
  const grounds = new Map<string, { readonly painted: PaintedGround | null; flat: Uint8ClampedArray | null | undefined }>();
  const groundOf = (squareX: number, squareY: number) => {
    const name = `${squareX},${squareY}`, known = grounds.get(name);
    if (known !== undefined) { grounds.delete(name); grounds.set(name, known); return known; }
    const input: GroundSquareInput = { x0: squareX * SQUARE_TILES, y0: squareY * SQUARE_TILES, kind, quiet, level }, made = { painted: paintGroundSquare(input), flat: undefined };
    grounds.set(name, made);
    if (grounds.size > 16) grounds.delete(grounds.keys().next().value!);
    return made;
  };
  const colours = (squareX: number, squareY: number): Uint8ClampedArray | null => {
    const known = groundOf(squareX, squareY);
    return known.flat === undefined ? known.flat = known.painted === null ? null : spread(known.painted) : known.flat;
  };
  /** Land is never see-through; water in the shade of a wall can be, a little. */
  let last: { readonly x: number; readonly y: number; readonly flat: Uint8ClampedArray | null } | null = null;
  const ground: NonNullable<WallSquareInput['ground']> = (mapX, mapY) => {
    const squareX = Math.floor(mapX / PIXELS), squareY = Math.floor(mapY / PIXELS);
    if (last === null || last.x !== squareX || last.y !== squareY) last = { x: squareX, y: squareY, flat: colours(squareX, squareY) };
    const { flat } = last;
    if (flat === null) return null;
    const from = ((mapY - squareY * PIXELS) * PIXELS + mapX - squareX * PIXELS) * 4;
    return flat[from + 3]! < 255 ? null : [flat[from]!, flat[from + 1]!, flat[from + 2]!];
  };
  const wall = (squareX: number, squareY: number): FarmPainting | null => {
    const x0 = squareX * SQUARE_TILES, y0 = squareY * SQUARE_TILES, end = SQUARE_TILES + REACH;
    for (let y = y0 - REACH; y < y0 + end + HIGHEST; y += 1) for (let x = x0 - REACH; x < x0 + end; x += 1) {
      const own = level(x, y);
      // High ground counts from further south, because it is drawn further north.
      if (y >= y0 + end && y - own >= y0 + end) continue;
      if (own < 0 || own > HIGHEST || ownLook(x, y) || (own > 0 && !ROCK.has(land.cliffFamilyIds?.[land.cliffFamilies![at(x, y)]! - 1] ?? ''))) return null;
    }
    const input: WallSquareInput = { x0, y0, level, kind: () => 'layers', soil: kind, stairs, falls, ground };
    if (wallSquareKey(input) === null) return null;
    const painted = paintBuiltSquare({ ...input, built });
    /** The painter names the height the water comes from. People in front of it stand on the one it falls to. */
    const downTo = (x: number, y: number, from: number): number => falls.find(fall => fall.from === from && x >= fall.x - 2 && x < fall.x + fall.w + 2 && y >= fall.y - from - 2 && y <= fall.y - fall.to + 5)?.to ?? from - 1;
    return painted && { ...painted, pieces: painted.pieces.map(piece => (piece.layer === 'fall' ? { ...piece, level: downTo(x0 + piece.x, y0 + piece.y, piece.level) + 1 } : piece)) };
  };
  return (layer, squareX, squareY) => layer === 'wall' ? wall(squareX, squareY)
    : near(squareX * SQUARE_TILES, squareY * SQUARE_TILES, NEAR, ownLook) ? null : groundOf(squareX, squareY).painted;
}

/** The packed tiles of a ground picture back in their places. */
function spread({ pieces, data }: PackedSquare): Uint8ClampedArray {
  const flat = new Uint8ClampedArray(PIXELS * PIXELS * 4);
  for (const { x, y, w, h, sheetX, sheetY } of pieces) for (let row = 0; row < h * TILE_PIXELS; row += 1) {
    const from = ((sheetY * TILE_PIXELS + row) * PIXELS + sheetX * TILE_PIXELS) * 4;
    flat.set(data.subarray(from, from + w * TILE_PIXELS * 4), ((y * TILE_PIXELS + row) * PIXELS + x * TILE_PIXELS) * 4);
  }
  return flat;
}
