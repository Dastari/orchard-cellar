import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import type { TerrainPicture, TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { groundPicture, groundSquareReader, groundTiles, paintGround } from '@orchard/engine/map-painting/ground-pictures';
import { paintSea, seaPicture, seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { groundSheet, groundSheets, wallPainter, wallPicture, wallSquareReader, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { withOutline, woodPicture, woodRoofs, woodSquareReader, woodTiles } from '@orchard/engine/map-painting/wood-pictures';
import type { LandsOfMap } from '@orchard/terrain-painter/map-lands';
import { builtSquareKey, paintBuiltSquare, type BuiltStair } from '@orchard/terrain-painter/built';
import { paintWoodRoof, paintWoodSquare, type WoodPicture, type WoodSet } from '@orchard/terrain-painter/wood';

/**
 * Paints the land of a farm (wiki: Roadmap/Farms From the Land). The island comes as finished pictures, but a farm is different for every place and every stair
 * its owner builds, so the player's game paints it, in a worker (farm-paint.worker.ts). What the painters are told about a map is read by the same code that
 * Studio and the publisher use for the island, so the land goes on beyond the line as it is there. Only the stairs of farmers are a farm's own.
 */
export type FarmPaintLand = Pick<WallTerrain, 'width' | 'height' | 'biomes' | 'elevations' | 'cliffFamilies' | 'cliffFamilyIds' | 'terrainTransitions' | 'cellParts' | 'dirtTerraces'> & Pick<LandsOfMap, 'landSquares' | 'stillWater'>;
/** Ground and sea by map tiles; walls and forest by the grid of the screen, on which height l lies l rows further north. */
export type FarmPaintLayer = 'ground' | 'wall' | 'sea' | 'wood';
/** Paints single squares of one farm. */
export interface FarmPainter {
  /** Null where nothing is to paint. Forest needs the trees that `treesMissing` names. */
  paint(layer: FarmPaintLayer, squareX: number, squareY: number): FarmPainting | null;
  /** Everything that decides how a square looks, as a name: same name, same picture, on whichever farm. Null where there is nothing to paint; near a wall that
   * does not reach into the square there is a name for nothing. */
  name(layer: FarmPaintLayer, squareX: number, squareY: number): string | null;
  /** The squares whose ground the walls of a square take their colours from, and whose ground is not known here yet. */
  groundsMissing(squareX: number, squareY: number): readonly (readonly [squareX: number, squareY: number])[];
  /** Takes in a ground somebody else has painted. */
  know(squareX: number, squareY: number, painting: FarmPainting): void;
  /** Kinds of trees that stand here and are not known yet. */
  treesMissing(): readonly string[];
  plant(kind: string, trees: WoodSet): void;
  /** The closed roof of a kind of forest, which all squares share. Its trees have to be known. */
  roof(kind: string): FarmSheet;
}
export interface FarmSheet { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray; readonly glowOf?: number; readonly outline?: string }
/** `sheets`: the pictures its pieces are cut from, in their order. A forest names its roofs only. */
export interface FarmPainting extends Pick<TerrainPicture, 'painter' | 'pieces' | 'fps'> { readonly sheets: readonly (FarmSheet | { readonly roof: string })[] }

const AROUND = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
/** Goes up when a farm tells the painters something else of the same land. Their own versions are part of a name already. */
const READER_VERSION = 3;
/** Grounds one painter keeps: a square and those around it. */
const GROUNDS = 9;

/** Flights that belong together: lanes side by side are one stair, and flights one above the other too. The island's own stairs from the side are of stone; natural side trails belong to the wall painter. */
export function builtStairs(transitions: readonly TerrainTransition[]): readonly BuiltStair[] {
  const flights = transitions.filter(({ kind, direction, look, made }) => (kind === 'stairs' || kind === 'slope') && direction !== 'down' && (made !== undefined || (direction !== 'up' && look !== 'trail')));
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

const noName = ({ width, height }: Pick<FarmSheet, 'width' | 'height'>): TerrainPictureImage => ({ hash: '', byteLength: 0, width, height });
const outlined = (picture: WoodPicture): FarmSheet => { const { outline } = withOutline(noName(picture), picture); return { width: picture.width, height: picture.height, data: picture.data, ...(outline === undefined ? {} : { outline }) }; };
const painting = ({ painter, pieces, fps }: TerrainPicture, sheets: FarmPainting['sheets']): FarmPainting => ({ painter, pieces, ...(fps === undefined ? {} : { fps }), sheets });
type Lit = Pick<FarmSheet, 'width' | 'height' | 'data'> & { readonly glow?: Uint8ClampedArray };
/** The picture, and the one of the light in it when something in it shines. */
const lit = ({ width, height, data, glow }: Lit): readonly FarmSheet[] => [{ width, height, data }, ...(glow === undefined ? [] : [{ width, height, data: glow, glowOf: 0 }])];

export function farmPainter(land: FarmPaintLand): FarmPainter {
  const tiles = groundTiles(land, true), readGround = groundSquareReader(land, true, tiles), built = builtStairs(land.terrainTransitions ?? []);
  // Stairs that `built` holds are painted over the walls; the wall painter knows those that lead north (including ramps) and natural side trails.
  const island: WallTerrain = { ...land, terrainTransitions: (land.terrainTransitions ?? []).filter(({ direction, look, made }) => made === undefined && (direction === 'up' || look === 'trail')) };
  const readWall = wallSquareReader(island, tiles), wholeGrounds = groundSheets(island, tiles), forest = woodTiles(land), readWood = woodSquareReader(land, forest);
  let readSea: ReturnType<typeof seaSquareReader> | null = null;
  /** The ground of a square, painted once for itself and for the walls that take their colours from it. */
  const grounds = new Map<string, { readonly painted: FarmPainting | null; flat?: Uint8ClampedArray | null }>();
  const keep = (name: string, painted: FarmPainting | null) => {
    const made = { painted };
    grounds.set(name, made);
    if (grounds.size > GROUNDS) grounds.delete(grounds.keys().next().value!);
    return made as { readonly painted: FarmPainting | null; flat?: Uint8ClampedArray | null };
  };
  const groundOf = (squareX: number, squareY: number) => {
    const name = `${squareX},${squareY}`, known = grounds.get(name);
    if (known !== undefined) { grounds.delete(name); grounds.set(name, known); return known; }
    const square = readGround(squareX, squareY), painted = square && paintGround(square);
    return keep(name, painted && painting(groundPicture(square!, painted, noName(painted)), lit(painted)));
  };
  /** Over the low sea of the land of fire the picture of the ground leaves its edge to the cliff, so there the walls have grounds of their own. */
  const shared = tiles.ember === null;
  const walls = wallPainter(island, tiles, (squareX, squareY) => {
    if (!shared) return wholeGrounds(squareX, squareY);
    const known = groundOf(squareX, squareY);
    if (known.flat === undefined) known.flat = known.painted === null ? null : groundSheet({ pieces: known.painted.pieces, data: (known.painted.sheets[0] as FarmSheet).data });
    return known.flat;
  }, input => paintBuiltSquare({ ...input, builtStairs: built }));
  const groundNames = new Map<string, string | null>();
  const groundName = (squareX: number, squareY: number): string | null => {
    const place = `${squareX},${squareY}`;
    if (!groundNames.has(place)) { const square = readGround(squareX, squareY); groundNames.set(place, square && `${square.lands === undefined ? 'ground' : 'land'}-${READER_VERSION}-${square.key}`); }
    return groundNames.get(place)!;
  };
  const sea = (squareX: number, squareY: number) => (readSea ??= seaSquareReader(land, true, tiles))(squareX, squareY);
  const kinds = [...new Set(forest.tiles.map(([x, y]) => forest.wood(x, y)!))].sort(), sets: Record<string, WoodSet> = {}, roofs: Record<string, WoodPicture> = {};
  const around = (squareX: number, squareY: number): readonly (readonly [number, number])[] => AROUND.map(([dx, dy]) => [squareX + dx, squareY + dy]);
  return {
    paint(layer, squareX, squareY) {
      if (layer === 'ground') return groundOf(squareX, squareY).painted;
      if (layer === 'wall') {
        const square = readWall(squareX, squareY), painted = square && walls(square);
        return painted && painting(wallPicture(square!, painted, noName(painted)), lit(painted));
      }
      if (layer === 'sea') {
        const square = sea(squareX, squareY), painted = square && paintSea(square);
        if (!painted) return null;
        const sheets = [painted.sea, ...(painted.shore === null ? [] : [painted.shore])].map(({ width, height, data }): FarmSheet => ({ width, height, data }));
        return painting(seaPicture(square!, painted, sheets.map(noName)), sheets);
      }
      const square = readWood(squareX, squareY), painted = square && paintWoodSquare(square.input, sets, roofs);
      if (!painted) return null;
      const own = painted.height === 0 ? null : outlined(painted), used = woodRoofs(painted), picture = woodPicture(square!, painted, own && noName(own), Object.fromEntries(used.map(kind => [kind, noName(roofs[kind]!)])));
      return picture && painting(picture, [...(own === null ? [] : [own]), ...used.map(roof => ({ roof }))]);
    },
    name(layer, squareX, squareY) {
      if (layer === 'ground') return groundName(squareX, squareY);
      if (layer === 'wall') {
        const square = readWall(squareX, squareY);
        return square && ['wall', READER_VERSION, square.key, ...(built.length === 0 ? [] : [builtSquareKey({ ...square.input, builtStairs: built })]), ...around(squareX, squareY).map(([x, y]) => groundName(x, y) ?? 0)].join('-');
      }
      const square = layer === 'sea' ? sea(squareX, squareY) : readWood(squareX, squareY);
      return square && `${layer}-${READER_VERSION}-${square.key}`;
    },
    groundsMissing: (squareX, squareY) => shared ? around(squareX, squareY).filter(([x, y]) => !grounds.has(`${x},${y}`)) : [],
    know: (squareX, squareY, known) => { keep(`${squareX},${squareY}`, known); },
    treesMissing: () => kinds.filter(kind => sets[kind] === undefined),
    plant: (kind, trees) => { sets[kind] = trees; roofs[kind] = paintWoodRoof(trees); },
    roof: kind => outlined(roofs[kind]!),
  };
}
