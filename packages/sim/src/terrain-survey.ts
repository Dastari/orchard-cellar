import { createTileWalker, groundWithoutWayOut, mapArrivals } from './map-change.js';
import { mapObjectCollisionObstacles } from './object-bounds.js';
import { collisionMapForCompiledMapDocument, compileMapDocument, type MapValidationIssue } from './map-compiler.js';
import { mapDocumentUsesSurvivalIslandBase } from './map-document.js';
import { resolvedMapBiomeAt, terrainDocumentForMapV3, type MapDocumentV3 } from './map-document-v3.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeResourceDefinition, runtimeSpacePortalPlans } from './content/runtime.js';
import { raisedTerrainProjectionRowsPerLevel } from './raised-terrain-autotile.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { generateSurvivalResources, legacySurfaceOreSlot, SURVIVAL_WORLD_SEED } from './survival-world.js';
import type { GeneratedSurvivalResource } from './survival-rules.js';
import { rampPlacementFindings, TERRAIN_ELEVATION_LIMIT, TERRAIN_WALL_STEPS, type TerrainTransition } from './terrain-elevation.js';
import { compiledMapElevationAt } from './terrain-plane-collision.js';
import { deckCharAt } from './map-decks.js';
import { terrainCliffTileSet } from './terrain-tilesets.js';

/**
 * Finds places of a map that no tile set can draw properly: stairs off a straight cliff, water its own banks close,
 * waterfalls without a drop, ledges and patches of ground too narrow for their edge pieces, grounds that meet without a border,
 * and things a player looks for that stand where a hill in front of them hides them.
 * Pure and by neighbourhood only, so the survey script, Studio's map check and a test on the live map share one set of rules.
 */
export const TERRAIN_FAULT_KINDS = [
  'stair_off_straight_cliff', 'trail_off_its_ledge', 'water_closed_by_banks', 'water_pinched', 'water_drop_without_fall', 'fall_without_cliff',
  'fall_off_river', 'cliff_too_thin', 'ground_too_thin', 'ground_border_missing', 'ground_on_cliff_rim', 'unseen_wall',
  'coast_too_thin', 'coast_too_regular', 'rock_off_its_ground', 'hidden_by_hill', 'no_way_out', 'wall_too_high',
] as const;
export type TerrainFaultKind = typeof TERRAIN_FAULT_KINDS[number];

/** Where a fault of this kind is mended: the map breaks a rule the art needs, or the art lacks the piece. */
export type TerrainFaultSource = 'map' | 'art';

export interface TerrainFault {
  readonly kind: TerrainFaultKind;
  readonly source: TerrainFaultSource;
  /** More about the fault: the stair rule that is broken, the level of the ledge, the two grounds that meet. */
  readonly detail: string;
  /** North-west tile of the place, for the way there. */
  readonly tileX: number;
  readonly tileY: number;
  /** Every tile of the place, by row. */
  readonly tiles: readonly (readonly [number, number])[];
}

export interface TerrainSurveyInput {
  readonly width: number;
  readonly height: number;
  readonly biomeAt: (tileX: number, tileY: number) => string;
  readonly elevationAt: (tileX: number, tileY: number) => number;
  readonly transitions: readonly TerrainTransition[];
  /** Ground the map closes to walkers by itself, whatever stands on it. */
  readonly blockedAt?: (tileX: number, tileY: number) => boolean;
  /** Rocks placed as objects, with the ground each one is drawn for. */
  readonly rocks?: readonly { readonly tileX: number; readonly tileY: number; readonly wet: boolean }[];
  /** Low things a player has to find, and what each is called. */
  readonly sought?: readonly { readonly tileX: number; readonly tileY: number; readonly what: string }[];
  /** How many rows further up a level of height is drawn. */
  readonly rowsPerLevel?: number;
  /** A waterfall placed as an object, by the tiles of its crest. */
  readonly fallObjectAt?: (tileX: number, tileY: number) => boolean;
}
export interface TerrainSurveyBox { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }

const FACTS: Readonly<Record<TerrainFaultKind, { readonly source: TerrainFaultSource; readonly message: string }>> = {
  stair_off_straight_cliff: { source: 'map', message: 'Stairs need a straight cliff edge with two clear cells on both sides' },
  trail_off_its_ledge: { source: 'map', message: 'A trail needs level ground before and behind each step, and room for two' },
  water_closed_by_banks: { source: 'map', message: 'Water less than two tiles wide shows only its banks' },
  water_pinched: { source: 'map', message: 'Water that meets over one tile is cut in two by its banks; let two tiles overlap' },
  water_drop_without_fall: { source: 'map', message: 'Water changes level without a waterfall' },
  fall_without_cliff: { source: 'map', message: 'A waterfall needs a cliff with a drop to the south' },
  fall_off_river: { source: 'map', message: 'A waterfall is as wide as the water above it and meets the water below' },
  cliff_too_thin: { source: 'map', message: 'High ground, and a gap in it, is at least two tiles wide' },
  ground_too_thin: { source: 'map', message: 'A patch of ground less than two tiles wide has no edge pieces' },
  ground_border_missing: { source: 'map', message: 'No tile joins these two grounds; keep two tiles of grass between them' },
  ground_on_cliff_rim: { source: 'map', message: 'The rim of a cliff is drawn in green grass; keep other ground a tile away from it' },
  coast_too_thin: { source: 'map', message: 'A tongue of sand or sea less than three tiles wide' },
  coast_too_regular: { source: 'map', message: 'A coast drawn with a ruler: let it bend' },
  rock_off_its_ground: { source: 'map', message: 'A sea rock belongs in the water, every other rock on land' },
  hidden_by_hill: { source: 'map', message: 'A hill in front of it covers it, only its top may show' },
  no_way_out: { source: 'map', message: 'Whoever climbs down here does not get out again: it needs a ramp, a trail or steps' },
  unseen_wall: { source: 'map', message: 'Open ground that nobody can walk on, with nothing to show for it' },
  wall_too_high: { source: 'map', message: `One sheer wall takes ${TERRAIN_WALL_STEPS.highest} steps at most; put a ledge in between` },
};
export const terrainFaultMessage = (fault: Pick<TerrainFault, 'kind' | 'detail'>): string =>
  `${MISSING_ART.has(fault.detail) ? 'No tile joins these two grounds yet' : NEEDS_SHORE.has(fault.detail) ? 'Bare desert has no waterline; put two tiles of desert shore between them' : FACTS[fault.kind].message} (${fault.detail.replaceAll('_', ' ')})`;

/** Biomes that are drawn as one ground, so a seam between them does not show. */
const GROUND: Readonly<Record<string, string>> = {
  plains: 'grass', meadow: 'grass', forest: 'grass', valley: 'grass', highland: 'grass', ridge: 'grass',
  savanna: 'dry_grass', oasis: 'dry_grass', desert: 'desert', desert_shore: 'desert', desert_ridge: 'desert',
  dirt_terrace: 'dirt', dirt_ridge: 'dirt', freshwater: 'fresh_water', waterfall: 'fresh_water', water: 'sea',
};
const groundOf = (biome: string): string => GROUND[biome] ?? biome;
/** Pairs that belong side by side and lack their tiles: two sands on one coast. */
const MISSING_ART: ReadonlySet<string> = new Set(['beach_and_desert']);
const NEEDS_SHORE: ReadonlySet<string> = new Set(['desert_and_sea', 'desert_and_oasis_water']);
/** The shore of the desert has a waterline towards the sea and the pool of an oasis. Bare desert has none, and neither has a river: its banks are grass. */
const hasWaterline = (biome: string, other: string): boolean => biome === 'desert_shore' && (other === 'water' || other === 'oasis_water');
/** Pairs the tile sets have no piece for. The banks of a river are grass, so anything else beside them shows a square edge.
 * Dirt has its edge towards grass and draws it around any other neighbour too, with square corners. */
const BORDERLESS: ReadonlySet<string> = new Set([
  'beach|desert', 'desert|sea', 'desert|oasis_water', 'desert|dirt', 'dirt|dry_grass', 'beach|dirt', 'beach|fresh_water', 'desert|fresh_water', 'dirt|fresh_water', 'dry_grass|fresh_water',
  'dry_grass|sea', 'grass|sea', 'dirt|sea', 'grass|oasis_water', 'dry_grass|oasis_water', 'beach|oasis_water',
]);
/** Grounds whose edges are drawn on their own cells and need two of them side by side. */
const EDGED: ReadonlySet<string> = new Set(['grass', 'dry_grass', 'beach', 'desert', 'dirt', 'sea', 'oasis_water']);

type Tile = readonly [number, number];
const AROUND = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** Grounds without a rim of their own: the cap of every cliff ends in green grass. */
const RIMLESS: ReadonlySet<string> = new Set(['dry_grass', 'desert', 'beach', 'dirt']);
/** Land that makes a natural coast. A quay or a paved square may be as straight as it likes. */
const SHORE: ReadonlySet<string> = new Set(['beach', 'desert', 'grass', 'dry_grass']);
/** The sides of a tile, clockwise, with the corner each starts and ends at. */
const SIDES = [[0, -1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 1], [0, 1, 1, 1, 0, 1], [-1, 0, 0, 1, 0, 0]] as const;
interface CoastSide { readonly x: number; readonly y: number; readonly end: string; readonly way: string }
const LONGEST_STRAIGHT = 15, MOST_EQUAL_STEPS = 5;
/** Walks along every coast and finds what no sea makes: long straight runs, and flights of steps that are all the same. */
function regularCoasts(sides: ReadonlyMap<string, readonly CoastSide[]>): { readonly detail: string; readonly tiles: readonly Tile[] }[] {
  const left = new Map([...sides].map(([start, list]) => [start, [...list]])), found: { detail: string; tiles: Tile[] }[] = [];
  const arrivals = new Set([...sides.values()].flat().map(({ end }) => end));
  // Coasts that leave the surveyed box first, from where they enter it; then the closed ones.
  for (const start of [...[...sides.keys()].filter(key => !arrivals.has(key)), ...sides.keys()]) {
    const runs: { way: string; tiles: Tile[] }[] = [];
    for (let at = start, side = left.get(at)?.shift(); side !== undefined; at = side.end, side = left.get(at)?.shift()) {
      const last = runs.at(-1); if (last?.way === side.way) last.tiles.push([side.x, side.y]); else runs.push({ way: side.way, tiles: [[side.x, side.y]] });
    }
    for (const { tiles } of runs) if (tiles.length > LONGEST_STRAIGHT) found.push({ detail: 'straight', tiles });
    for (let from = 0; from < runs.length;) {
      let to = from + 1; while (to + 1 < runs.length && runs[to + 1]!.way === runs[to - 1]!.way && runs[to + 1]!.tiles.length === runs[to - 1]!.tiles.length) to += 1;
      if (to - from + 1 > 2 * MOST_EQUAL_STEPS) { found.push({ detail: 'even steps', tiles: runs.slice(from, to + 1).flatMap(({ tiles }) => tiles) }); from = to; } else from += 1;
    }
  }
  return found.map(({ detail, tiles }) => ({ detail, tiles: [...new Map(tiles.map(tile => [`${tile[0]},${tile[1]}`, tile])).values()] }));
}
/** The most levels one hill rises above the ground beside it, pits included. */
const HIGHEST_HILL = 2 * TERRAIN_ELEVATION_LIMIT;
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;

/** True when the tile lies in a square of two by two tiles that all match. */
function inSquare(x: number, y: number, matches: (x: number, y: number) => boolean): boolean {
  return CORNERS.some(([left, top]) => CORNERS.every(([dx, dy]) => matches(x - left + dx, y - top + dy)));
}

/** Tiles that touch, corners included, make one place. */
function places(tiles: readonly Tile[]): Tile[][] {
  const left = new Map(tiles.map(tile => [`${tile[0]},${tile[1]}`, tile])), result: Tile[][] = [];
  for (const [key, tile] of left) {
    left.delete(key);
    const place = [tile];
    for (const [x, y] of place) for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const near = `${x + dx},${y + dy}`, next = left.get(near);
      if (next === undefined) continue;
      left.delete(near); place.push(next);
    }
    result.push(place.sort((a, b) => a[1] - b[1] || a[0] - b[0]));
  }
  return result;
}

/** High ground is drawn further up, over the rows behind it. A tile is hidden when higher ground to its south reaches up to it. */
function hiddenByHill(level: (x: number, y: number) => number, height: number, rowsPerLevel: number, x: number, y: number): boolean {
  if (rowsPerLevel <= 0) return false;
  const own = level(x, y);
  for (let south = 1; south <= HIGHEST_HILL * rowsPerLevel && y + south < height; south += 1) if ((level(x, y + south) - own) * rowsPerLevel >= south) return true;
  return false;
}

/** How many steps the ground falls from this tile to the lowest one beside it. */
const wallAt = (level: (x: number, y: number) => number, x: number, y: number): number => level(x, y) - Math.min(level(x - 1, y), level(x + 1, y), level(x, y - 1), level(x, y + 1));

export interface TerrainShowpiece {
  /** The most steps its wall falls at once. */
  readonly steps: number;
  /** North-west tile of the wall, and every tile along its edge. */
  readonly tileX: number; readonly tileY: number; readonly tiles: readonly (readonly [number, number])[];
}
/** The walls that are higher than a barrier needs to be, so that they stay rare. Nothing is wrong with them. */
export function terrainShowpieces({ width, height, elevationAt }: Pick<TerrainSurveyInput, 'width' | 'height' | 'elevationAt'>): readonly TerrainShowpiece[] {
  const level = (x: number, y: number) => elevationAt(Math.max(0, Math.min(width - 1, x)), Math.max(0, Math.min(height - 1, y))), edge: Tile[] = [];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const steps = wallAt(level, x, y); if (steps > TERRAIN_WALL_STEPS.barrier && steps <= TERRAIN_WALL_STEPS.highest) edge.push([x, y]); }
  return places(edge).map(tiles => ({ steps: Math.max(...tiles.map(([x, y]) => wallAt(level, x, y))), tileX: Math.min(...tiles.map(([x]) => x)), tileY: tiles[0]![1], tiles }));
}

export function surveyTerrain(input: TerrainSurveyInput, box: TerrainSurveyBox = { minX: 0, minY: 0, maxX: input.width - 1, maxY: input.height - 1 }): TerrainFault[] {
  const minX = Math.max(0, box.minX), minY = Math.max(0, box.minY), maxX = Math.min(input.width - 1, box.maxX), maxY = Math.min(input.height - 1, box.maxY);
  // Past the edge the map goes on as it ends, so its border is no fault.
  const inX = (x: number) => Math.max(0, Math.min(input.width - 1, x)), inY = (y: number) => Math.max(0, Math.min(input.height - 1, y));
  const biome = (x: number, y: number) => input.biomeAt(inX(x), inY(y)), level = (x: number, y: number) => input.elevationAt(inX(x), inY(y));
  const ground = (x: number, y: number) => groundOf(biome(x, y));
  const wet = (x: number, y: number) => { const own = ground(x, y); return own === 'fresh_water' || own === 'sea'; };
  const faults: TerrainFault[] = [];
  const add = (kind: TerrainFaultKind, detail: string, tiles: readonly Tile[]) => {
    for (const place of places(tiles)) faults.push({ kind, source: MISSING_ART.has(detail) ? 'art' : FACTS[kind].source, detail, tileX: Math.min(...place.map(([x]) => x)), tileY: place[0]![1], tiles: place });
  };
  const by = new Map<string, { readonly kind: TerrainFaultKind; readonly detail: string; readonly tiles: Tile[] }>();
  const mark = (kind: TerrainFaultKind, detail: string, x: number, y: number) => {
    const key = `${kind}|${detail}`, group = by.get(key) ?? { kind, detail, tiles: [] };
    group.tiles.push([x, y]); by.set(key, group);
  };

  for (const { issue, tileX, tileY, width } of rampPlacementFindings(input.transitions, input.elevationAt)) {
    if (tileX < minX || tileX > maxX || tileY < minY || tileY > maxY) continue;
    add(issue.startsWith('trail') ? 'trail_off_its_ledge' : 'stair_off_straight_cliff', issue, Array.from({ length: width }, (_, i) => [tileX + i, tileY] as const));
  }

  // A ramp one tile wide cuts a notch one tile wide, and the painter knows it.
  const notch = new Set(input.transitions.flatMap(({ look, lowerTileX, lowerTileY, upperTileX, upperTileY }) => look === 'ramp' ? [`${lowerTileX},${lowerTileY}`, `${upperTileX},${upperTileY}`] : []));
  const falls: Tile[] = [], coast = new Map<string, CoastSide[]>();
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
    const own = ground(x, y), high = level(x, y);
    if (own === 'fresh_water') {
      // A corner of four wet tiles is open water; one tile holds four such corners.
      const open = (dx: number, dy: number) => CORNERS.every(([i, j]) => wet(x - 1 + dx + i, y - 1 + dy + j));
      const nw = open(0, 0), ne = open(1, 0), sw = open(0, 1), se = open(1, 1);
      if (!nw && !ne && !sw && !se) mark('water_closed_by_banks', 'one tile wide', x, y);
      // Open water passes a tile from corner to corner only along a side, and a side only at an open end of it.
      else if ((nw && se && !ne && !sw) || (ne && sw && !nw && !se) || (wet(x, y + 1) && !sw && !se) || (wet(x + 1, y) && !ne && !se)) mark('water_pinched', 'one tile overlaps', x, y);
      if (biome(x, y) === 'waterfall') falls.push([x, y]);
      else if (ground(x, y + 1) === 'fresh_water' && biome(x, y + 1) !== 'waterfall' && level(x, y + 1) < high && input.fallObjectAt?.(x, y) !== true) mark('water_drop_without_fall', `level_${high}_to_${level(x, y + 1)}`, x, y);
      else if (ground(x + 1, y) === 'fresh_water' && level(x + 1, y) !== high) mark('water_drop_without_fall', 'sideways', x, y);
    } else if (EDGED.has(own) && !inSquare(x, y, (i, j) => ground(i, j) === own)
      // Fresh water draws the grass of its banks itself, so a strip of grass among banks is whole.
      && !(own === 'grass' && AROUND.every(([dx, dy]) => { const there = ground(x + dx, y + dy); return there === 'grass' || there === 'fresh_water'; }))) mark('ground_too_thin', own, x, y);
    // The old generator closed the highest desert as a ridge, and it is drawn as plain sand.
    if (EDGED.has(own) && own !== 'sea' && own !== 'oasis_water' && input.blockedAt?.(x, y) === true
      && [[0, -1], [-1, 0], [1, 0], [0, 1]].every(([dx, dy]) => level(x + dx!, y + dy!) === high)) mark('unseen_wall', own, x, y);
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
      const other = ground(x + dx, y + dy), pair = [own, other].sort().join('|');
      if (own !== other && BORDERLESS.has(pair) && !hasWaterline(biome(x, y), biome(x + dx, y + dy)) && !hasWaterline(biome(x + dx, y + dy), biome(x, y))) mark('ground_border_missing', pair.replace('|', '_and_'), x, y);
    }
    if (RIMLESS.has(own) && AROUND.some(([dx, dy]) => level(x + dx, y + dy) < high)) mark('ground_on_cliff_rim', own, x, y);
    // The coast: a run of three tiles or more both ways, on land and at sea.
    if (high === 0 && (own === 'sea' || SHORE.has(own))) {
      const sea = own === 'sea', other = (dx: number, dy: number) => { const there = ground(x + dx, y + dy); return sea ? SHORE.has(there) : there === 'sea'; };
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) if (other(-dx, -dy) && (other(dx, dy) || other(2 * dx, 2 * dy)) || other(dx, dy) && other(-2 * dx, -2 * dy)) { mark('coast_too_thin', own, x, y); break; }
      if (!sea) for (const [dx, dy, fromX, fromY, toX, toY] of SIDES) if (ground(x + dx, y + dy) === 'sea') {
        const start = `${x + fromX},${y + fromY}`, list = coast.get(start) ?? []; list.push({ x, y, end: `${x + toX},${y + toY}`, way: `${toX - fromX},${toY - fromY}` }); coast.set(start, list);
      }
    }
    const drop = wallAt(level, x, y);
    if (drop > TERRAIN_WALL_STEPS.highest) mark('wall_too_high', `${drop} steps`, x, y);
    for (let contour = high; contour > Math.min(level(x - 1, y), level(x + 1, y), level(x, y - 1), level(x, y + 1)); contour -= 1) {
      if (!inSquare(x, y, (i, j) => level(i, j) >= contour)) mark('cliff_too_thin', `ledge_of_level_${contour}`, x, y);
    }
    if (!notch.has(`${x},${y}`)) for (let contour = high + 1; contour <= Math.max(level(x - 1, y), level(x + 1, y), level(x, y - 1), level(x, y + 1)); contour += 1) {
      if (!inSquare(x, y, (i, j) => level(i, j) < contour)) mark('cliff_too_thin', `gap_in_level_${contour}`, x, y);
    }
  }
  for (const fall of places(falls)) {
    const top = fall[0]![1], bottom = fall.at(-1)![1], xs = fall.filter(([, y]) => y === top).map(([x]) => x), left = Math.min(...xs), right = Math.max(...xs);
    if (level(left, top - 1) <= level(left, bottom + 1)) add('fall_without_cliff', 'flat ground', fall);
    const columns = Array.from({ length: right - left + 1 }, (_, i) => left + i);
    const beside = fall.some(([x, y]) => [x - 1, x + 1].some(side => (side < left || side > right) && wet(side, y)));
    const issue = !columns.every(x => wet(x, top - 1)) || !columns.every(x => wet(x, bottom + 1)) ? 'does not meet the water' : wet(left - 1, top - 1) || wet(right + 1, top - 1) ? 'narrower than its river'
      : beside ? 'water beside the rocks' : null;
    if (issue !== null) add('fall_off_river', issue, fall);
  }
  for (const { detail, tiles } of regularCoasts(coast)) for (const [x, y] of tiles) mark('coast_too_regular', detail, x, y);
  for (const { tileX, tileY, wet: sea } of input.rocks ?? []) if (tileX >= minX && tileX <= maxX && tileY >= minY && tileY <= maxY && (wet(tileX, tileY) || ground(tileX, tileY) === 'oasis_water') !== sea) mark('rock_off_its_ground', sea ? 'sea rock on land' : 'rock in water', tileX, tileY);
  for (const { tileX, tileY, what } of input.sought ?? []) if (tileX >= minX && tileX <= maxX && tileY >= minY && tileY <= maxY && hiddenByHill(level, input.height, input.rowsPerLevel ?? 0, tileX, tileY)) mark('hidden_by_hill', what, tileX, tileY);
  for (const { kind, detail, tiles } of by.values()) add(kind, detail, tiles);
  return faults.sort((a, b) => TERRAIN_FAULT_KINDS.indexOf(a.kind) - TERRAIN_FAULT_KINDS.indexOf(b.kind) || a.tileY - b.tileY || a.tileX - b.tileX);
}

/** Waterfalls that stand on the map as objects, such as the one of Willowharbour: their pivot is the middle of the crest. */
const FALL_OBJECT = /waterfall/u;
const ROCK_OBJECT = /^(nature|scenery)_.*rock/u, SEA_ROCK_OBJECT = /searock|water_rock/u;

/** Objects a player goes to, by the name of their picture. Trees and houses are not here: they look over a hill. */
const SOUGHT_OBJECT = /(?:^|_)(chest|door|gate|sign|board|stairs?|ladder)(?:_|$)/u;

/** The wild trees and rocks of the island follow from its seed alone and take a second to work out, so the map check keeps them between two looks. */
let wild: { readonly seed: number; readonly registry: ContentRegistry; readonly resources: readonly GeneratedSurvivalResource[] } | null = null;
function wildResources(seed: number, registry: ContentRegistry): readonly GeneratedSurvivalResource[] {
  if (wild?.seed !== seed || wild.registry !== registry) wild = { seed, registry, resources: generateSurvivalResources(seed, registry) };
  return wild.resources;
}

/** What a player has to find on this map and is too low to look over a hill: stairs, marked places, chests, doors, signs, and with the
 * content also ways into other places, and rocks and herbs. Ore and fish are left out, because they come back at another place each time. */
function soughtOnMap(document: MapDocumentV3, transitions: readonly TerrainTransition[], registry?: ContentRegistry): NonNullable<TerrainSurveyInput['sought']> {
  const names = new Map(document.prefabs.flatMap(({ id, placements }) => { const what = SOUGHT_OBJECT.exec(placements[0]?.assetName ?? '')?.[1]; return what === undefined ? [] : [[id, what] as const]; }));
  const sought = [
    ...transitions.flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [{ tileX: lowerTileX, tileY: lowerTileY, what: 'stairs' }, { tileX: upperTileX, tileY: upperTileY, what: 'stairs' }]),
    ...document.anchors.filter(({ kind }) => kind !== 'label').map(({ tileX, tileY, kind }) => ({ tileX, tileY, what: kind })),
    ...document.objects.flatMap(({ prefabId, tileX, tileY, enabled }) => { const what = names.get(prefabId); return !enabled || what === undefined ? [] : [{ tileX, tileY, what }]; }),
  ];
  if (registry === undefined || !mapDocumentUsesSurvivalIslandBase(document)) return sought;
  for (const { fromSpaceId, fromTileX, fromTileY, toSpaceId, toTileX, toTileY } of runtimeSpacePortalPlans(registry)) {
    if (fromSpaceId === TOPSIDE_SPACE_ID) sought.push({ tileX: fromTileX, tileY: fromTileY, what: 'way in' });
    if (toSpaceId === TOPSIDE_SPACE_ID) sought.push({ tileX: toTileX, tileY: toTileY, what: 'way out' });
  }
  const gone = new Set(document.generatedSuppressions), moved = new Map((document.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  for (const resource of wildResources(document.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED, registry)) {
    const id = BigInt(resource.id), definition = runtimeResourceDefinition(registry, resource);
    if (gone.has(`resource-${id}`) || definition === null || ['resource.tree', 'resource.fishing'].some(tag => definition.tags.includes(tag))
      || legacySurfaceOreSlot({ id, kind: resource.kind, spaceId: TOPSIDE_SPACE_ID }, registry) !== null) continue;
    const { tileX, tileY } = moved.get(String(id)) ?? resource;
    sought.push({ tileX, tileY, what: definition.displayName.toLowerCase() });
  }
  return sought;
}

/** `registry`: the content the map is played with. With it the survey also knows the ways into other places and the wild rocks. */
export function surveyMapDocument(document: MapDocumentV3, box?: TerrainSurveyBox, registry?: ContentRegistry): TerrainFault[] {
  const compiled = compileMapDocument(terrainDocumentForMapV3(document)), faults = surveyTerrain(surveyInputOf(document, compiled, registry), box);
  // A way out may lie anywhere, so this is only asked of the whole map.
  return registry === undefined || box !== undefined ? faults : [...faults, ...placesWithoutWayOut(document, compiled, registry)];
}
/** Ground that a painted forest closes. A trunk may take a tile beside its own, so its neighbours count; without any tree in sight the ground is shut for nothing. */
function belowTrees({ cells }: MapDocumentV3, tileX: number, tileY: number): boolean {
  if (cells[`${tileX},${tileY}`]?.collisionReason !== 'forest') return false;
  return [[0, 0], ...AROUND].some(([dx, dy]) => cells[`${tileX + dx!},${tileY + dy!}`]?.parts?.some(({ slot, family }) => slot === 'forest' && family !== 'under') === true);
}
/** Down any wall one can climb, so every place below one needs a way up again. */
function placesWithoutWayOut(document: MapDocumentV3, compiled: ReturnType<typeof compileMapDocument>, registry: ContentRegistry): TerrainFault[] {
  const collision = collisionMapForCompiledMapDocument(compiled), walker = createTileWalker(collision, document.objects.flatMap(object => mapObjectCollisionObstacles(document, object)));
  return groundWithoutWayOut(collision, walker, mapArrivals(registry, TOPSIDE_SPACE_ID)).filter(({ entered }) => entered)
    .map(({ tiles, level }) => ({ kind: 'no_way_out', source: FACTS.no_way_out.source, detail: `level ${level}`, tileX: tiles[0]![0], tileY: tiles[0]![1], tiles }));
}

function surveyInputOf(document: MapDocumentV3, compiled: ReturnType<typeof compileMapDocument>, registry?: ContentRegistry): TerrainSurveyInput {
  const cliffs = compiled.tilesets?.tileSetFor(compiled.defaultCliffFamily) ?? terrainCliffTileSet(compiled.defaultCliffFamily);
  const falls = new Map(document.prefabs.filter(({ placements }) => placements.some(({ assetName }) => FALL_OBJECT.test(assetName))).map(({ id, placements }) => [id, placements[0]!]));
  const rocks = new Map(document.prefabs.flatMap(({ id, placements }) => { const name = placements[0]?.assetName ?? ''; return ROCK_OBJECT.test(name) ? [[id, SEA_ROCK_OBJECT.test(name)] as const] : []; }));
  const crests = new Set(document.objects.filter(({ prefabId, enabled }) => enabled && falls.has(prefabId)).flatMap(({ tileX, tileY }) => [-1, 0, 1].map(dx => `${tileX + dx},${tileY}`)));
  return {
    width: document.width, height: document.height, transitions: compiled.transitions,
    biomeAt: (x, y) => resolvedMapBiomeAt(document, x, y),
    elevationAt: (x, y) => compiledMapElevationAt(compiled, x, y),
    // The inside of a wall lies below the floor of a deck.
    blockedAt: (x, y) => compiled.blocked[y * document.width + x] === 1 && !belowTrees(document, x, y) && document.decks?.some(deck => deckCharAt(deck, x, y) !== ' ') !== true,
    rocks: document.objects.flatMap(({ prefabId, tileX, tileY, enabled }) => { const wet = rocks.get(prefabId); return !enabled || wet === undefined ? [] : [{ tileX, tileY, wet }]; }),
    fallObjectAt: (x, y) => crests.has(`${x},${y}`),
    sought: soughtOnMap(document, compiled.transitions, registry), rowsPerLevel: cliffs === null ? 0 : raisedTerrainProjectionRowsPerLevel(cliffs),
  };
}

/** The survey as warnings of Studio's map check, and its showpieces as a note. Stairs are left out: `validateMapDocument` already reports them. */
export function terrainFaultIssues(document: MapDocumentV3, registry?: ContentRegistry): readonly MapValidationIssue[] {
  const compiled = compileMapDocument(terrainDocumentForMapV3(document)), input = surveyInputOf(document, compiled, registry);
  const faults = [...surveyTerrain(input), ...registry === undefined ? [] : placesWithoutWayOut(document, compiled, registry)].filter(({ kind }) => kind !== 'stair_off_straight_cliff').map((fault): MapValidationIssue => ({
    severity: 'warning', code: `terrain_${fault.kind}_${fault.detail.replaceAll(' ', '_')}`, tileX: fault.tileX, tileY: fault.tileY,
    message: `${fault.tileX},${fault.tileY}: ${terrainFaultMessage(fault)}${fault.tiles.length > 1 ? `, ${fault.tiles.length} tiles` : ''}`,
  }));
  return [...faults, ...terrainShowpieces(input).map(({ steps, tileX, tileY, tiles }): MapValidationIssue => ({
    severity: 'info', code: 'terrain_showpiece', tileX, tileY,
    message: `${tileX},${tileY}: Showpiece: a sheer wall of ${steps} steps along ${tiles.length} tiles. Nothing to mend; ordinary hills take 1 to 2 steps, barriers up to ${TERRAIN_WALL_STEPS.barrier}`,
  }))];
}
