/**
 * Plans natural ways up a hill (wiki: Decisions/World-D2): which heights of the map change and which steps are added. Pure and for any map and
 * any kind of land; what the ground looks like stays as it is. Studio, the land painter in the game and generators use the same plans.
 */
import {
  TERRAIN_WAY_LOOKS, TRAIL_LONG, TRAIL_LONGS, rampBankIssue, type RampPlacementIssue, type TerrainTransition,
} from './terrain-elevation.js';

export interface WayTile { readonly tileX: number; readonly tileY: number }
export interface WayPlan {
  /** Only tiles whose height changes. */
  readonly cells: readonly (WayTile & { readonly elevation: number })[];
  readonly transitions: readonly TerrainTransition[];
}
/** What is in the way. `trail_too_short`: the way is `needs` tiles too short for the height it has to climb. */
export type WayRefusal =
  | { readonly refused: 'no_cliff' | 'width' | RampPlacementIssue | 'trail_not_connected' | 'trail_crosses_itself' | 'trail_goes_down' | 'off_the_map' }
  | { readonly refused: 'trail_too_short'; readonly needs: number };
export interface WayMap {
  readonly width: number; readonly height: number;
  readonly elevationAt: (tileX: number, tileY: number) => number;
}

const inside = ({ width, height }: WayMap, x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;

/** A ramp straight up the front, from the tile before the cliff. Over several steps it is cut into the hill, one row of the map for each step. */
export function planRamp(map: WayMap, foot: WayTile, width = 1): WayPlan | WayRefusal {
  const { tileX, tileY } = foot, low = map.elevationAt(tileX, tileY), steps = map.elevationAt(tileX, tileY - 1) - low, { narrowest, widest } = TERRAIN_WAY_LOOKS.ramp;
  if (!Number.isInteger(width) || width < narrowest || width > widest) return { refused: 'width' };
  if (!inside(map, tileX, tileY) || !inside(map, tileX + width - 1, tileY - Math.max(1, steps))) return { refused: 'off_the_map' };
  if (steps < 1) return { refused: 'no_cliff' };
  const issue = rampBankIssue({ kind: 'slope', look: 'ramp', contourLevel: low + 1, lowerTileY: tileY, left: tileX, right: tileX + width - 1, steps }, map.elevationAt);
  if (issue !== null) return { refused: issue };
  const cells: { tileX: number; tileY: number; elevation: number }[] = [], transitions: TerrainTransition[] = [];
  for (let up = 1; up <= steps; up += 1) for (let x = tileX; x < tileX + width; x += 1) {
    if (map.elevationAt(x, tileY - up) !== low + up) cells.push({ tileX: x, tileY: tileY - up, elevation: low + up });
    transitions.push({ contourLevel: low + up, kind: 'slope', direction: 'up', look: 'ramp', lowerTileX: x, lowerTileY: tileY - up + 1, upperTileX: x, upperTileY: tileY - up });
  }
  return { cells, transitions };
}

/**
 * A trail along `line`, tile after tile from the foot to the top: the row nearest to us of a ledge `width` tiles deep. It climbs from the
 * height of its first tile to the height of its last one, only where it runs sideways, as evenly as its length allows. What stood in front of
 * it is cut down to the ledge below, so that the wall between two ledges is sheer and nothing hides the way.
 */
export function planTrail(map: WayMap, line: readonly WayTile[], { width = 3, long = TRAIL_LONG }: { readonly width?: number; readonly long?: number } = {}): WayPlan | WayRefusal {
  const { narrowest, widest } = TERRAIN_WAY_LOOKS.trail, first = line[0], last = line.at(-1);
  if (!Number.isInteger(width) || width < narrowest || width > widest || !TRAIL_LONGS.includes(long)) return { refused: 'width' };
  if (first === undefined || last === undefined || line.some(({ tileX, tileY }) => !inside(map, tileX, tileY) || !inside(map, tileX, tileY - width + 1))) return { refused: 'off_the_map' };
  if (line.some((tile, at) => at > 0 && Math.abs(tile.tileX - line[at - 1]!.tileX) + Math.abs(tile.tileY - line[at - 1]!.tileY) !== 1)) return { refused: 'trail_not_connected' };
  const from = map.elevationAt(first.tileX, first.tileY), steps = map.elevationAt(last.tileX, last.tileY) - from;
  if (steps < 0) return { refused: 'trail_goes_down' };
  if (steps === 0) return { refused: 'no_cliff' };

  // Places for a step: between two tiles of a straight stretch, with half of `long` before it and half behind it. The corners stay level,
  // or the feet would hop where the way turns.
  const places: number[] = [], half = long / 2;
  for (let start = 0; start < line.length - 1;) {
    const ahead = line[start + 1]!.tileX - line[start]!.tileX;
    let end = start + 1;
    while (end + 1 < line.length && ahead !== 0 && line[end + 1]!.tileX - line[end]!.tileX === ahead) end += 1;
    if (ahead !== 0) for (let at = start + half; at + half < end; at += long) places.push(at);
    start = end;
  }
  if (places.length < steps) return { refused: 'trail_too_short', needs: (steps - places.length) * long };
  const chosen = new Set(Array.from({ length: steps }, (_, step) => places[Math.floor((step + .5) * places.length / steps)]!));

  const key = (x: number, y: number): string => `${x},${y}`, own = new Map<string, number>(), rises: { x: number; ahead: number; y: number; level: number }[] = [];
  let level = from;
  for (const [at, { tileX, tileY }] of line.entries()) {
    for (let deep = 0; deep < width; deep += 1) {
      const known = own.get(key(tileX, tileY - deep));
      if (known !== undefined && known !== level) return { refused: 'trail_crosses_itself' };
      own.set(key(tileX, tileY - deep), level);
    }
    if (chosen.has(at)) { rises.push({ x: tileX, ahead: line[at + 1]!.tileX - tileX, y: tileY, level: level + 1 }); level += 1; }
  }
  // Column by column from the front: what stands higher than the ledge before it, and is no ledge itself, comes down.
  const columns = new Map<number, number[]>();
  for (const place of own.keys()) { const [x, y] = place.split(',').map(Number) as [number, number]; columns.set(x, [...(columns.get(x) ?? []), y]); }
  const next = new Map(own);
  for (const [x, rows] of columns) {
    const front = Math.max(...rows), back = Math.min(...rows);
    let floor = from;
    for (let y = front + 1; inside(map, x, y) && map.elevationAt(x, y) > from; y += 1) next.set(key(x, y), from);
    for (let y = front; y >= back; y -= 1) {
      const ledge = own.get(key(x, y));
      if (ledge === undefined) next.set(key(x, y), Math.min(floor, map.elevationAt(x, y)));
      else if (ledge < floor) return { refused: 'trail_crosses_itself' };
      else floor = ledge;
    }
  }
  const heightAt = (x: number, y: number): number => next.get(key(x, y)) ?? map.elevationAt(x, y);
  // A step crosses the whole ledge, back to the foot of the next wall.
  const transitions = rises.flatMap(({ x, ahead, y, level: contourLevel }) => {
    const lanes: TerrainTransition[] = [];
    for (let row = y; heightAt(x, row) === contourLevel - 1 && heightAt(x + ahead, row) === contourLevel; row -= 1) {
      lanes.push({ contourLevel, kind: 'slope', direction: ahead > 0 ? 'right' : 'left', look: 'trail', ...(long === TRAIL_LONG ? {} : { long }), lowerTileX: x, lowerTileY: row, upperTileX: x + ahead, upperTileY: row });
    }
    return lanes;
  });
  const cells = [...next].flatMap(([place, elevation]) => {
    const [tileX, tileY] = place.split(',').map(Number) as [number, number];
    return map.elevationAt(tileX, tileY) === elevation ? [] : [{ tileX, tileY, elevation }];
  }).sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
  return { cells, transitions };
}

/** A line for `planTrail` that winds up between two columns: to and fro, each stretch one ledge further back, until it has room for `steps`. */
export function windingLine(foot: WayTile, { steps, across, width = 3, long = TRAIL_LONG }: { readonly steps: number; readonly across: number; readonly width?: number; readonly long?: number }): WayTile[] {
  const perStretch = Math.max(1, Math.floor((Math.abs(across) - 1) / long)), line: WayTile[] = [{ ...foot }];
  let { tileX, tileY } = foot, ahead = Math.sign(across) || 1;
  const go = (dx: number, dy: number, tiles: number): void => { for (let i = 0; i < tiles; i += 1) { tileX += dx; tileY += dy; line.push({ tileX, tileY }); } };
  for (let left = steps; left > 0; left -= perStretch) {
    go(ahead, 0, Math.max(Math.abs(across), long + 1));
    go(0, -1, width);
    ahead = -ahead;
  }
  return line;
}
