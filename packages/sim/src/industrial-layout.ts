import { homesteadRoleAtLeast, type HomesteadEffectiveRole } from './homestead-access.js';
import {
  CELLAR_ENTRY_TILE,
  CELLAR_EXIT_TILE,
  CELLAR_SIZE_TILES,
  HOMESTEAD_ENTRY_TILE,
  HOMESTEAD_EXIT_TILE,
  cellarPlayableTile,
  homesteadPlayableTile,
  homesteadTentFootprint,
  homesteadTentTile,
  instanceSpaceDefinitionFor,
  isFarmLand,
  type InstanceSpaceRow,
} from './spaces.js';
import { cellarCave, farmCaveCellAt, CAVE_ROCK } from './cave-systems.js';
import { cellarExcavationAnchorsAffectingTile } from './cellar-excavation.js';

export type Side = 'north' | 'east' | 'south' | 'west';
export type SiteTile = { spaceId: number; tileX: number; tileY: number };
export type SiteBlock = 'permission' | 'outside' | 'entrance' | 'rock' | 'occupied' | 'terrain';

export interface EstateSite {
  /** Resolve these from the current player and estate, never from a build command. */
  home: InstanceSpaceRow;
  spaceId: number;
  role: HomesteadEffectiveRole | null;
  buildAllowed: boolean;
  excavated(x: number, y: number): boolean;
  obstruction(tile: SiteTile): 'occupied' | 'terrain' | null;
}

const at = (x: number, y: number, p: Pick<SiteTile, 'tileX' | 'tileY'>) => x === p.tileX && y === p.tileY;

/** Shared by placement previews and authority checks for every cell of a footprint.
 * Supply current build rights, excavation rows and collision from the same snapshot. */
export function estateSiteCheck(site: EstateSite): (cell: SiteTile) => SiteBlock | null {
  const space = instanceSpaceDefinitionFor(site.spaceId, site.home), door = homesteadTentTile(site.home), tent = homesteadTentFootprint(door.tileX, door.tileY, true), gate = !isFarmLand(site.home);
  const cave = cellarCave(space?.caveSeed);
  return (cell) => {
    if (
      !site.buildAllowed ||
      !homesteadRoleAtLeast(site.role, 'builder') ||
      !space ||
      space.spaceId === 0 ||
      cell.spaceId !== space.spaceId
    )
      return 'permission';
    const { tileX: x, tileY: y } = cell;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return 'outside';
    if (space.generator === 'homestead') {
      if (!homesteadPlayableTile(x, y, space.sizeTiles)) return 'outside';
      if (
        (gate && (at(x, y, HOMESTEAD_ENTRY_TILE) || at(x, y, HOMESTEAD_EXIT_TILE))) ||
        (x >= tent.minX && x <= tent.maxX && y >= tent.minY && y <= tent.maxY) ||
        (x === door.tileX && (y === door.tileY || y === door.tileY + 1))
      )
        return 'entrance';
    } else if (space.generator === 'cellar') {
      if (x < 0 || x >= CELLAR_SIZE_TILES || y < 0 || y >= CELLAR_SIZE_TILES) return 'outside';
      if (at(x, y, CELLAR_ENTRY_TILE) || at(x, y, CELLAR_EXIT_TILE)) return 'entrance';
      if (
        !cellarPlayableTile(x, y) && (cave === undefined || farmCaveCellAt(cave, x, y) === CAVE_ROCK) &&
        !cellarExcavationAnchorsAffectingTile(x, y, CELLAR_SIZE_TILES, CELLAR_SIZE_TILES).some((p) =>
          site.excavated(p.tileX, p.tileY),
        )
      )
        return 'rock';
    } else return 'permission';
    return site.obstruction(cell);
  };
}

export interface RunPiece extends SiteTile {
  /** Both ports face outwards. Material travels from input to output. */
  input: Side;
  output: Side;
  shape: 'corner' | 'straight';
}
export interface RunRequest {
  start: SiteTile;
  end: SiteTile;
  firstAxis: 'x' | 'y';
  /** Optional ports toward an existing neighbour or machine. */
  input?: Side;
  output?: Side;
}
/** The most machines of one workshop. `scripts/measure-works.ts` says what that many cost. */
export const workshopLimit = 200;
export type BeltRun = Pick<RunRequest, 'start' | 'end' | 'firstAxis'> & { op: 'belts' };

export type RunPlan =
  | { ok: true; pieces: RunPiece[]; straight: number; corners: number }
  | { ok: false; reason: SiteBlock | 'invalid' | 'turn'; tile: SiteTile };

const reverse = { north: 'south', south: 'north', east: 'west', west: 'east' } as const;
const axis = (side: Side) => (side === 'north' || side === 'south' ? 'y' : 'x');

/** Plan the exact drag the player chose. Never reroute on confirmation when a
 * cell becomes blocked. Swap firstAxis in the preview to choose the other bend. */
export function planRun(request: RunRequest, check: (cell: SiteTile) => SiteBlock | null): RunPlan {
  const { start, end, firstAxis, input, output } = request;
  const dx = end.tileX - start.tileX;
  const dy = end.tileY - start.tileY;
  const invalid = { ok: false, reason: 'invalid', tile: start } as const;
  if (
    start.spaceId !== end.spaceId ||
    !Number.isInteger(start.spaceId) ||
    start.spaceId < 0 ||
    start.spaceId > 65535 ||
    ![start.tileX, start.tileY, end.tileX, end.tileY].every(Number.isSafeInteger) ||
    (firstAxis !== 'x' && firstAxis !== 'y') ||
    (input !== undefined && !Object.hasOwn(reverse, input)) ||
    (output !== undefined && !Object.hasOwn(reverse, output))
  )
    return invalid;
  const steps = Math.abs(dx) + Math.abs(dy);
  // A single leg can span the entire mine. Reject corrupt endpoints before iterating.
  if (Math.abs(dx) >= CELLAR_SIZE_TILES || Math.abs(dy) >= CELLAR_SIZE_TILES) return invalid;
  const firstLength = Math.abs(firstAxis === 'x' ? dx : dy);
  const pieces: RunPiece[] = [];
  let corners = 0;
  let x = start.tileX;
  let y = start.tileY;
  let incoming = input;
  for (let i = 0; i <= steps; i++) {
    const tile = { spaceId: start.spaceId, tileX: x, tileY: y };
    const reason = check(tile);
    if (reason) return { ok: false, reason, tile };
    const alongX = i < firstLength === (firstAxis === 'x');
    const direction: Side = alongX ? (dx > 0 ? 'east' : 'west') : dy > 0 ? 'south' : 'north';
    const outgoing: Side = i < steps ? direction : (output ?? (incoming ? reverse[incoming] : 'east'));
    const entry: Side = incoming ?? reverse[outgoing];
    if (entry === outgoing) return { ok: false, reason: 'turn', tile };
    const shape = axis(entry) === axis(outgoing) ? 'straight' : 'corner';
    if (shape === 'corner') corners++;
    pieces.push({ ...tile, input: entry, output: outgoing, shape });
    incoming = reverse[outgoing];
    if (alongX) x += Math.sign(dx);
    else y += Math.sign(dy);
  }
  return { ok: true, pieces, straight: pieces.length - corners, corners };
}
