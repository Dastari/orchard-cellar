/**
 * Which squares of a map get a painted ground, and what the painter is told about them (wiki: Roadmap/Cliffs). The map says what lies on each tile;
 * the picture follows from that alone, so the same map always gives the same pictures and a change reaches only the squares that read the changed tile.
 */
import { landIsWritten } from '@orchard/sim/land-paint';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { pavingFamilyOf } from '@orchard/sim/paving-ground';
import { TERRAIN_PICTURE_SQUARE, type TerrainPicture, type TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import type { TerrainArray } from '../terrain-array.js';
import { emberLand, type EmberLand } from './ember-land.js';
import type { LandsOfMap } from '@orchard/terrain-painter/map-lands';
import { landTiles } from './land-tiles.js';
import { GROUND_KINDS, GROUND_OF_BIOME, GROUND_PAINTER_VERSION, GROUND_WAYS, TILE_PIXELS, LAND_PAINTER_VERSION, groundSquareKey, landSquareKey, paintGroundSquare, paintLandSquare, type GroundSquareInput, type LandSquareInput, type PaintedGround } from '@orchard/terrain-painter';

export const GROUND_PAINTER = 'ground', LAND_PAINTER = 'land';
const GROUND_PAINTERS: ReadonlySet<string> = new Set([GROUND_PAINTER, LAND_PAINTER]);
/** Heights are green as long as they stand on today's cliffs: their rims bring a strip of that green with them. A tile that names its ground gets that one. */
const GREEN: ReadonlySet<string> = new Set(['highland', 'ridge']);
/** Earth is part of the picture; every other path is laid on top of it. */
const EARTH: ReadonlySet<string> = new Set(['dirt_terrace', 'dirt_ridge']);
/** Land that the painter of ash and fire draws. */
const EMBER: ReadonlySet<string> = new Set(['volcanic_ash', 'lava', 'black_beach']);
const WET: ReadonlySet<string> = new Set(['freshwater', 'oasis_water']);
const AROUND = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const KINDS: ReadonlySet<string> = new Set(GROUND_KINDS);
/** This near the sea a quay or a pier stands in the water. */
const QUAY = 2;
/** The part of a tile that carries a trodden trail. Its family says nothing: the colours come from the ground below. */
export const TRAIL_SLOT = 'path:trodden';
/** The parts that carry a way of basalt and ash. */
const WAY_OF: ReadonlyMap<string, string> = new Map(GROUND_WAYS.map(name => [`path:${name}`, name]));

export interface GroundSquare { readonly squareX: number; readonly squareY: number; readonly key: string; readonly input: GroundSquareInput; /** On an island with painted lands: what their painter is told instead. */ readonly lands?: LandSquareInput }
const versionOf = ({ lands }: Pick<GroundSquare, 'lands'>): number => (lands === undefined ? GROUND_PAINTER_VERSION : LAND_PAINTER_VERSION);

/** What a square's picture depends on. */
export type GroundTerrain = Pick<TerrainArray, 'width' | 'height' | 'originX' | 'originY' | 'biomes' | 'elevations' | 'dirtTerraces' | 'authoredFarmland' | 'cellParts' | 'cliffStamps'> & Pick<LandsOfMap, 'landSquares' | 'stillWater'>;

/** What the painters are told about single tiles. */
export interface GroundTiles {
  readonly kind: (x: number, y: number) => string;
  /** Something lies on it: no flowers and stones there. */
  readonly quiet: (x: number, y: number) => boolean;
  readonly level: (x: number, y: number) => number;
  /** A trodden trail runs over it, whatever its ground is. */
  readonly trail: (x: number, y: number) => boolean;
  /** The way of basalt and ash that lies on it. */
  readonly way: (x: number, y: number) => string | null;
  /** Water runs over the edge to the south here, down to water. Only told on a map with painted cliffs. */
  readonly crest: (x: number, y: number) => boolean;
  /** Land of ash and fire with the sea round it, if the map has any. */
  readonly ember: EmberLand | null;
}
/** `cliffs`: the walls of this map are painted too, so high ground gets its own colour. */
export function groundTiles(terrain: GroundTerrain, cliffs: boolean): GroundTiles & { readonly biome: (x: number, y: number) => string } {
  const { width, height } = terrain, left = terrain.originX ?? 0, top = terrain.originY ?? 0;
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;
  const biome = (x: number, y: number): string => { const i = at(x, y); return i < 0 ? 'water' : SURVIVAL_BIOMES[terrain.biomes[i]!] ?? 'water'; };
  const heightOf = (x: number, y: number): number => { const i = at(x, y); return i < 0 ? 0 : terrain.elevations[i]!; };
  // Ash that somebody painted as a land is drawn by the painter of lands.
  const ember = emberLand({ left, top, width, height, biome: (x, y) => { const own = biome(x, y); return EMBER.has(own) && landIsWritten(terrain.cellParts?.get(at(x, y))) ? 'plains' : own; }, level: heightOf });
  const level = (x: number, y: number): number => cliffs && (ember?.lowSea(x, y) === true || ember?.lowSand(x, y) === true) ? -1 : heightOf(x, y);
  /** Beside a drop to dry land. The ground of such a tile shows a little beyond the drawn wall, where water would hang in the air. */
  const onRim = (x: number, y: number): boolean => {
    const own = level(x, y);
    return AROUND.some(([dx, dy]) => level(x + dx, y + dy) < own && !WET.has(biome(x + dx, y + dy)));
  };
  /**
   * What lies under quay stones and pier planks at the sea: the sea itself, so that no beach is drawn round a wall or a jetty, and beside dry land the
   * ground of that land. Null for all other tiles.
   */
  const underQuay = (x: number, y: number): string | null => {
    const i = at(x, y);
    if (i < 0 || biome(x, y) !== 'paving' || !(pavingFamilyOf(terrain.cellParts?.get(i))?.meetsSea ?? true)) return null;
    let sea = false;
    for (let dy = -QUAY; dy <= QUAY && !sea; dy += 1) for (let dx = -QUAY; dx <= QUAY && !sea; dx += 1) sea = biome(x + dx, y + dy) === 'water';
    if (!sea) return null;
    const dry = AROUND.map(([dx, dy]) => biome(x + dx, y + dy)).find(land => land !== 'paving' && land !== 'water' && !WET.has(land));
    return dry === undefined ? 'sea' : landOf(dry);
  };
  /** Water that runs on below planks: the map keeps it as a part of the paving tile. Null for all other tiles. */
  const underPlanks = (x: number, y: number): string | null => {
    const i = at(x, y);
    if (i < 0 || biome(x, y) !== 'paving' || !terrain.cellParts?.get(i)?.some(({ slot }) => slot === 'water')) return null;
    // Under a wide bridge the middle rows see no open water beside them, only a tile or two further on.
    const wet = [1, 2, 3].flatMap(far => AROUND.map(([dx, dy]) => biome(x + dx * far, y + dy * far))).find(land => WET.has(land) || land === 'water');
    return wet === undefined ? null : GROUND_OF_BIOME[wet] ?? null;
  };
  const flows = (x: number, y: number): boolean => WET.has(biome(x, y)) || biome(x, y) === 'waterfall';
  const crest = (x: number, y: number): boolean => cliffs && level(x, y) > level(x, y + 1)
    && (ember?.molten(x, y) === true ? ember.molten(x, y + 1) || ember.lowSea(x, y + 1) : flows(x, y) && flows(x, y + 1));
  const landOf = (land: string): string => (!cliffs && GREEN.has(land) ? 'grass' : GROUND_OF_BIOME[land] ?? 'grass');
  const kind = (x: number, y: number): string => {
    const i = at(x, y), chosen = i < 0 ? undefined : terrain.cellParts?.get(i)?.find(({ slot }) => slot === 'ground')?.family;
    if (chosen !== undefined && KINDS.has(chosen)) return chosen;
    const land = biome(x, y);
    // Under paving and planks on this land lies ash, or the lava a bridge crosses.
    if (land !== 'water' && ember?.near(x, y) === true && (EMBER.has(land) || land === 'paving')) return ember.ground(x, y);
    if (crest(x, y)) return GROUND_OF_BIOME[land === 'waterfall' ? 'freshwater' : land] ?? 'grass';
    if (WET.has(land) && onRim(x, y)) return 'grass';
    // Paving is laid on top of the picture; under it, and round its edge, lies the grass of the place.
    return underPlanks(x, y) ?? underQuay(x, y) ?? landOf(land);
  };
  const quiet = (x: number, y: number): boolean => {
    const i = at(x, y);
    return i >= 0 && (((terrain.dirtTerraces[i] ?? 0) !== 0 && !EARTH.has(biome(x, y))) || (terrain.authoredFarmland?.[i] ?? 0) !== 0 || biome(x, y) === 'paving' || pavingFamilyOf(terrain.cellParts?.get(i)) !== null);
  };
  const trail = (x: number, y: number): boolean => { const i = at(x, y); return i >= 0 && (terrain.cellParts?.get(i)?.some(({ slot }) => slot === TRAIL_SLOT) ?? false); };
  const way = (x: number, y: number): string | null => {
    const i = at(x, y), laid = i < 0 ? undefined : terrain.cellParts?.get(i)?.find(({ slot }) => WAY_OF.has(slot)), land = biome(x, y);
    // Nobody walks on water or on fire. A bridge lies on ash that has lava on both sides.
    return laid === undefined || land === 'lava' || land === 'water' || land === 'waterfall' || WET.has(land) ? null : WAY_OF.get(laid.slot)!;
  };
  return { kind, quiet, level, trail, way, crest, biome, ember };
}

/** Reads single squares of a terrain. Null where no picture is needed: open sea. */
export function groundSquareReader(terrain: GroundTerrain, cliffs = false, tiles = groundTiles(terrain, cliffs)): (squareX: number, squareY: number) => GroundSquare | null {
  const { kind, quiet, level, trail, way } = tiles, lands = landTiles(terrain, tiles);
  return (squareX, squareY) => {
    const x0 = squareX * TERRAIN_PICTURE_SQUARE, y0 = squareY * TERRAIN_PICTURE_SQUARE;
    const input: GroundSquareInput = { x0, y0, kind, quiet, level, trail, way };
    if (lands?.here(squareX, squareY)) { const own = lands.input(x0, y0), key = landSquareKey(own); return key === null ? null : { squareX, squareY, key, input, lands: own }; }
    const key = groundSquareKey(input);
    return key === null ? null : { squareX, squareY, key, input };
  };
}

/** Every square of the terrain that gets a picture, row by row. */
export function groundSquares(terrain: GroundTerrain, cliffs = false): readonly GroundSquare[] {
  const read = groundSquareReader(terrain, cliffs), left = terrain.originX ?? 0, top = terrain.originY ?? 0, found: GroundSquare[] = [];
  for (let squareY = Math.floor(top / TERRAIN_PICTURE_SQUARE); squareY * TERRAIN_PICTURE_SQUARE < top + terrain.height; squareY += 1) {
    for (let squareX = Math.floor(left / TERRAIN_PICTURE_SQUARE); squareX * TERRAIN_PICTURE_SQUARE < left + terrain.width; squareX += 1) {
      const square = read(squareX, squareY);
      if (square !== null) found.push(square);
    }
  }
  return found;
}

export function paintGround({ input, lands }: GroundSquare): PaintedGround {
  const painted = lands === undefined ? paintGroundSquare(input) : paintLandSquare(lands);
  if (painted === null) throw new Error('ground_square_empty');
  return painted;
}

/** The record of a painted square, once its picture has a name. */
export const groundPicture = ({ squareX, squareY, key, lands }: GroundSquare, { pieces }: Pick<PaintedGround, 'pieces'>, ...images: readonly TerrainPictureImage[]): TerrainPicture =>
  ({ squareX, squareY, painter: lands === undefined ? GROUND_PAINTER : LAND_PAINTER, version: versionOf({ lands }), key, density: TILE_PIXELS, images, pieces });

export interface SquarePlace { readonly squareX: number; readonly squareY: number }
export interface PictureFit {
  /** The pictures that show the map as it is. */
  readonly pictures: readonly TerrainPicture[];
  /** Squares among them whose picture an older painter made of the same map. It stays until somebody paints them again. */
  readonly older: readonly SquarePlace[];
  /** Squares that are no longer, or not yet, painted as the map says. They show tiles until somebody paints them. Empty for a map without any picture. */
  readonly stale: readonly SquarePlace[];
}

/** Which of the painted squares still fit the terrain. A picture is known by its key, which names everything the painter read: a wrong one cannot slip through. */
export function fitGroundPictures(terrain: GroundTerrain, painted: Iterable<TerrainPicture>, cliffs = false): PictureFit {
  const ground = [...painted].filter(({ painter }) => GROUND_PAINTERS.has(painter)), known = new Map(ground.map(picture => [picture.key, picture]));
  const pictures: TerrainPicture[] = [], older: SquarePlace[] = [], stale: SquarePlace[] = [];
  if (ground.length === 0) return { pictures, older, stale };
  for (const { squareX, squareY, key, input, lands } of groundSquares(terrain, cliffs)) {
    const painter = lands === undefined ? GROUND_PAINTER : LAND_PAINTER, keyBy = (version: number): string | null => (lands === undefined ? groundSquareKey(input, version) : landSquareKey(lands, version));
    const now = known.get(key), picture = now ?? ground.find(old => old.squareX === squareX && old.squareY === squareY && old.painter === painter && old.version !== versionOf({ lands }) && keyBy(old.version) === old.key);
    if (picture === undefined) { stale.push({ squareX, squareY }); continue; }
    pictures.push(picture);
    if (now === undefined) older.push({ squareX, squareY });
  }
  return { pictures, older, stale };
}
