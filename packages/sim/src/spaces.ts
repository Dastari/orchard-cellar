import { BOOTSTRAP_COMPILED_CONTENT } from './content/bootstrap-projection.js';
import { TILE_SIZE_FIXED } from './state.js';
import { PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { SURVIVAL_CHUNK_TILES } from './survival-dimensions.js';
import type { TerrainTransition } from './terrain-elevation.js';
import type { DelveTheme } from './delve-themes.js';

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export type SpaceGenerator = 'island' | 'mine' | 'homestead' | 'residence' | 'marlow_tent' | 'cellar' | 'delve_lobby' | 'village_interior' | 'room_plan' | 'roguelike' | 'debug_flat' | 'land';
export type SpaceEnvironment = 'outdoor' | 'indoor' | 'underground';

export interface SpaceRunEntrance {
  readonly id: string;
  readonly kind: 'roguelike';
  readonly tileX: number;
  readonly tileY: number;
  readonly reachTiles: number;
  /** The ground its first floor lies in, for a door that stands in a land of its own. Without it the run draws one, or a chart chooses. */
  readonly theme?: DelveTheme;
}

export interface SpaceDefinition {
  /** Stable unsigned 16-bit coordinate-world identifier. Space zero is topside forever. */
  readonly spaceId: number;
  readonly name: string;
  readonly sizeTiles: number;
  readonly generator: SpaceGenerator;
  /** Controls effects that belong to the sky rather than to the space itself. */
  readonly environment: SpaceEnvironment;
  readonly ambient: 'clock' | RgbColor;
  readonly weather: boolean;
  readonly audioBed: 'estate' | 'cave' | 'homestead' | 'debug';
  /** Debug spaces remain reachable only through owner-authorized reducers. */
  readonly ownerOnly?: boolean;
  readonly runEntrances?: readonly SpaceRunEntrance[];
  /** Only on cellars founded with a natural cave. */
  readonly caveSeed?: number;
  readonly residenceExpansionRank?: number;
  readonly residenceArchitectureJson?: string;
  readonly homesteadSite?: { readonly worldTileX: number; readonly worldTileY: number };
  /** Where the door of the house is, on the exterior of a farm. */
  readonly homesteadTent?: { readonly tileX: number; readonly tileY: number };
  readonly rogueRoom?: {
    readonly seed: number;
    readonly roomNumber: number;
    readonly roomKind: string;
    readonly theme: string;
    /** What was moved, opened and dug in the room (delve-marks.ts). Without it the room is one of the older kind. */
    readonly marks?: string;
  };
}

/** Minimal structural contract intentionally satisfied by future homestead rows. */
export interface InstanceSpaceRow {
  readonly spaceId: number;
  readonly sizeTier?: number | undefined;
  readonly instanceKind?: string | undefined;
  readonly seed?: number | undefined;
  readonly roomNumber?: number | undefined;
  readonly roomKind?: string | undefined;
  readonly theme?: string | undefined;
  readonly marks?: string | undefined;
  readonly ownerName?: string | undefined;
  readonly residenceSpaceId?: number | undefined;
  readonly caveSeed?: number | undefined;
  readonly residenceExpansionRank?: number | undefined;
  readonly residenceArchitectureJson?: string | undefined;
  readonly overworldTileX?: number | undefined;
  readonly overworldTileY?: number | undefined;
  readonly homeTileX?: number | undefined;
  readonly homeTileY?: number | undefined;
}

/** The light no torch adds to, in every kind of Delve: dim, but one sees what walks there and what the floor does. */
const DELVE_AMBIENT: Readonly<Record<string, SpaceDefinition['ambient']>> = {
  cave: { r: 128, g: 134, b: 150 }, volcanic: { r: 196, g: 124, b: 100 }, dungeon: { r: 116, g: 120, b: 158 }, roots: { r: 122, g: 138, b: 112 }, ice: { r: 116, g: 136, b: 164 }, drowned: { r: 104, g: 142, b: 148 }, caps: { r: 134, g: 122, b: 158 }, sands: { r: 146, g: 130, b: 106 },
};

export const TOPSIDE_SPACE_ID = 0;
export const MARLOW_TENT_SPACE_ID = 65_533;
export const DEBUG_SPACE_ID = 65_534;
export const FIRST_HOMESTEAD_SPACE_ID = 10_000;
export const HOMESTEAD_SIZE_TILES = 32;
export const HOMESTEAD_TERRAIN_SIZE_TILES = 128;
export const HOMESTEAD_PLOT_MIN_TILE = 48;
export const HOMESTEAD_PLOT_MAX_TILE = HOMESTEAD_PLOT_MIN_TILE + HOMESTEAD_SIZE_TILES - 1;
export const HOMESTEAD_TENT_TILE = { tileX: 64, tileY: 55 } as const;
export const HOMESTEAD_ENTRY_TILE = { tileX: 64, tileY: 77 } as const;
export const HOMESTEAD_EXIT_TILE = { tileX: 64, tileY: 78 } as const;
export const HOMESTEAD_GATE_TILE = { tileX: 64, tileY: 79 } as const;
export const RESIDENCE_SIZE_TILES = 16;
export const RESIDENCE_ENTRY_TILE = { tileX: 8, tileY: 11 } as const;
export const RESIDENCE_EXIT_TILE = { tileX: 8, tileY: 12 } as const;
export const RESIDENCE_TRAPDOOR_TILE = { tileX: 11, tileY: 7 } as const;
export const RESIDENCE_BED_TILE = { tileX: 5, tileY: 6 } as const;
export const RESIDENCE_BOOKSHELF_TILE = { tileX: 10, tileY: 5 } as const;
export const MARLOW_TENT_BOOKSHELF_TILE = { tileX: 7, tileY: 5 } as const;

/** The cellar is one 1024×1024-tile underground field. The initial rooms
 * occupy only its centre; progression controls how much rock may be dug. */
export const CELLAR_SIZE_TILES = 1_024;
/** The ladder chamber's floor begins on row 498. The wall ladder's foot-anchored
 * sprite covers the two wall-face rows and that first floor row, so its bottom
 * rung sits on `CELLAR_EXIT_TILE` and the tile directly below it is where the
 * player arrives from the trapdoor and stands to climb back up. */
export const CELLAR_ENTRY_TILE = { tileX: 512, tileY: 499 } as const;
export const CELLAR_EXIT_TILE = { tileX: 512, tileY: 498 } as const;
export type HomesteadBoundaryKind = 'fence' | 'gate';

/** A farm on the land of the island (wiki: Roadmap/Farms From the Land) has this `sizeTier`. Its space holds five by five plots, the first one in the middle,
 * so that it can grow on every side. Its house stands where the land has room for it, and it has no fence and no gate: one leaves over the line. */
export const FARM_LAND_TIER = 4;
export const FARM_SPACE_SIZE_TILES = 208;
export const FARM_SPACE_FIRST_TILE = 80;
export const FARM_SPACE_PLOT_TILES = 40;
const HOMESTEAD_SIZE_TIERS = [HOMESTEAD_TERRAIN_SIZE_TILES, 144, 160, 176, FARM_SPACE_SIZE_TILES] as const;
export const isFarmLand = (home: { readonly sizeTier?: number | undefined }): boolean => home.sizeTier === FARM_LAND_TIER;
/** The tile of the door of a farm's house. Farms from before the land of the island all have it at the same place. */
export const homesteadTentTile = (home: { readonly homeTileX?: number | undefined; readonly homeTileY?: number | undefined }): { readonly tileX: number; readonly tileY: number } =>
  home.homeTileX && home.homeTileY ? { tileX: home.homeTileX, tileY: home.homeTileY } : HOMESTEAD_TENT_TILE;

export const SPACES: readonly SpaceDefinition[] = BOOTSTRAP_COMPILED_CONTENT.spaces;

/** Whether the ground of a space is a chunk publication: the island, and every land beside it (wiki: Architecture/Large Lands). */
export const hasPublishedGround = (space: { readonly spaceId: number; readonly generator?: string | undefined }): boolean => space.spaceId === TOPSIDE_SPACE_ID || space.generator === 'land';

const STATIC_SPACES = new Map(SPACES.map((space) => [space.spaceId, space] as const));

function validSpaceId(spaceId: number): boolean {
  return Number.isInteger(spaceId) && spaceId >= 0 && spaceId <= 0xffff;
}

/** Resolves static worlds and dynamically registered instance rows through one contract. */
export function spaceDefinitionFor(
  spaceId: number,
  instanceRow?: InstanceSpaceRow | null,
): SpaceDefinition | undefined {
  if (!validSpaceId(spaceId)) return undefined;
  const staticDefinition = STATIC_SPACES.get(spaceId);
  if (staticDefinition !== undefined) return staticDefinition;
  return instanceSpaceDefinitionFor(spaceId, instanceRow);
}

/** Resolves only persisted instance rows. Live-content authority uses this
 * after consulting its revision-bound registry so a removed static definition
 * cannot silently fall back to the bootstrap pack. */
export function instanceSpaceDefinitionFor(
  spaceId: number,
  instanceRow?: InstanceSpaceRow | null,
): SpaceDefinition | undefined {
  if (!validSpaceId(spaceId)) return undefined;
  if (instanceRow === undefined || instanceRow === null) return undefined;
  if (instanceRow.spaceId === spaceId && instanceRow.instanceKind === 'roguelike') {
    const seed = instanceRow.seed;
    const roomNumber = instanceRow.roomNumber;
    const roomKind = instanceRow.roomKind;
    const theme = instanceRow.theme;
    if (seed === undefined || roomNumber === undefined || roomKind === undefined || theme === undefined) return undefined;
    return {
      spaceId,
      name: `delve_${spaceId}`,
      sizeTiles: 32,
      generator: 'roguelike',
      environment: 'underground',
      ambient: DELVE_AMBIENT[theme] ?? DELVE_AMBIENT['cave']!,
      weather: false,
      audioBed: 'cave',
      rogueRoom: { seed, roomNumber, roomKind, theme, ...(instanceRow.marks === undefined ? {} : { marks: instanceRow.marks }) },
    };
  }
  const residenceSpaceId = instanceRow.residenceSpaceId;
  const isExterior = instanceRow.spaceId === spaceId;
  const isResidence = residenceSpaceId === spaceId;
  const isCellar = residenceSpaceId !== undefined && residenceSpaceId + 1 === spaceId;
  if (!isExterior && !isResidence && !isCellar) return undefined;
  const sizeTiles = isExterior ? HOMESTEAD_SIZE_TIERS[instanceRow.sizeTier ?? 0]
    : isResidence ? residenceEnvelopeSize(instanceRow.residenceExpansionRank) : CELLAR_SIZE_TILES;
  if (sizeTiles === undefined || sizeTiles % SURVIVAL_CHUNK_TILES !== 0) return undefined;
  const ownerName = instanceRow.ownerName?.trim();
  const caveSeed = isCellar ? instanceRow.caveSeed : undefined;
  return {
    spaceId,
    name: ownerName
      ? `${ownerName}'s_${isExterior ? 'farm' : isResidence ? 'home' : 'cellar'}`
      : `${isExterior ? 'homestead' : isResidence ? 'residence' : 'cellar'}_${spaceId}`,
    sizeTiles,
    generator: isExterior ? 'homestead' : isResidence ? 'residence' : 'cellar',
    environment: isExterior ? 'outdoor' : isResidence ? 'indoor' : 'underground',
    ambient: isExterior ? 'clock' : isResidence ? { r: 188, g: 154, b: 118 }
      : caveSeed ? { r: 21, g: 23, b: 34 } : { r: 100, g: 76, b: 68 },
    ...(caveSeed ? { caveSeed } : {}),
    weather: isExterior,
    audioBed: isCellar ? 'cave' : 'homestead',
    ...(isResidence?{residenceExpansionRank:validResidenceExpansionRank(instanceRow.residenceExpansionRank),
      ...(instanceRow.residenceArchitectureJson===undefined?{}:{residenceArchitectureJson:instanceRow.residenceArchitectureJson})}:{}),
    ...(isExterior ? { homesteadTent: homesteadTentTile(instanceRow) } : {}),
    ...(!isExterior || instanceRow.overworldTileX === undefined || instanceRow.overworldTileY === undefined ? {} : {
      homesteadSite: { worldTileX: instanceRow.overworldTileX, worldTileY: instanceRow.overworldTileY },
    }),
  };
}

export function instanceSpaceRowFor<T extends InstanceSpaceRow>(
  spaceId: number,
  rows: Iterable<T>,
): T | undefined {
  for (const row of rows) {
    if (row.spaceId === spaceId || row.residenceSpaceId === spaceId
      || (row.residenceSpaceId !== undefined && row.residenceSpaceId + 1 === spaceId)) return row;
  }
  return undefined;
}

export function validResidenceExpansionRank(rank: number | undefined): 0 | 1 | 2 {
  return rank === 1 || rank === 2 ? rank : 0;
}
export function residenceEnvelopeSize(rank: number | undefined): number {
  return validResidenceExpansionRank(rank) === 0 ? RESIDENCE_SIZE_TILES : 32;
}
/** Keep both connector mouths and halls free of construction and furniture. */
export function residenceReservedTiles(expansionRank = 0): readonly {tileX: number; tileY: number}[] {
  const tiles: {tileX: number; tileY: number}[] = [RESIDENCE_ENTRY_TILE, RESIDENCE_EXIT_TILE, RESIDENCE_TRAPDOOR_TILE,
    {tileX: RESIDENCE_TRAPDOOR_TILE.tileX, tileY: RESIDENCE_TRAPDOOR_TILE.tileY + 1}];
  const rank = validResidenceExpansionRank(expansionRank);
  if (rank >= 1) for (let y = 8; y <= 10; y++) for (let x = 12; x <= 16; x++) tiles.push({tileX: x, tileY: y});
  if (rank === 2) for (let y = 12; y <= 16; y++) for (let x = 20; x <= 22; x++) tiles.push({tileX: x, tileY: y});
  return tiles;
}
/** Monotonic purchased envelope; old room and portals never move. */
export function residencePlayableTile(tileX: number, tileY: number, expansionRank = 0): boolean {
  if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) return false;
  const rank = validResidenceExpansionRank(expansionRank);
  if (tileX >= 3 && tileX <= 12 && tileY >= 3 && tileY <= 12) return true;
  if (rank >= 1 && ((tileX >= 16 && tileX <= 25 && tileY >= 3 && tileY <= 12)
    || (tileX >= 13 && tileX <= 15 && tileY >= 8 && tileY <= 10))) return true;
  return rank === 2 && ((tileX >= 16 && tileX <= 25 && tileY >= 16 && tileY <= 25)
    || (tileX >= 20 && tileX <= 22 && tileY >= 13 && tileY <= 15));
}

/** Weather falls only on open-air spaces. The per-space admin flag can close
 * the sky over one of them without changing its authored definition. */
export function spaceReceivesRain(
  space: Pick<SpaceDefinition, 'environment' | 'weather'>,
  adminWeather?: boolean,
): boolean {
  return space.environment === 'outdoor' && (adminWeather ?? space.weather);
}

export interface CaveExcavationGrid {
  readonly width: number;
  readonly height: number;
  /** One means hollow/walkable; zero means untouched solid rock. */
  readonly dug: Uint8Array;
}

function starterCellarMask(rock: 0 | 1): Uint8Array {
  const width = CELLAR_SIZE_TILES;
  const height = CELLAR_SIZE_TILES;
  const mask = new Uint8Array(width * height).fill(rock);
  const carve = (minX: number, minY: number, maxX: number, maxY: number): void => {
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) mask[y * width + x] = 1 - rock;
    }
  };
  // A grid-first Dungeon Keeper-style layout: rooms and connecting corridors
  // only mark excavation. Rendering derives every floor/wall/corner afterward.
  // Every rectangle is aligned to the 2x2 macro-cell grid (even first cell,
  // even size), so the starter cave shares the excavation invariant: no rock
  // or floor feature is ever one cell thick, and no boundary run is odd.
  const offset = (CELLAR_SIZE_TILES - 32) / 2;
  carve(10 + offset, 2 + offset, 21 + offset, 9 + offset);   // ladder chamber
  carve(8 + offset, 8 + offset, 23 + offset, 17 + offset);   // central hall
  carve(2 + offset, 12 + offset, 11 + offset, 21 + offset);  // western room
  carve(20 + offset, 14 + offset, 29 + offset, 25 + offset); // eastern room
  carve(10 + offset, 18 + offset, 21 + offset, 27 + offset); // southern cellar
  return mask;
}

export function generateStarterCellarExcavation(): CaveExcavationGrid {
  return { width: CELLAR_SIZE_TILES, height: CELLAR_SIZE_TILES, dug: starterCellarMask(0) };
}

/** A fresh collision mask, so opening a cave never changes the starter rooms. */
export function starterCellarRock(): Uint8Array {
  return starterCellarMask(1);
}

const STARTER_CELLAR_EXCAVATION = generateStarterCellarExcavation();

/** The authoritative residence/cellar portal and authored wall ladder own the
 * crossing. Do not also generate the terrain-family `ladder` frame here:
 * Cave_Floor_Ladder.png is a circular floor manhole, not the wall ladder used
 * by this room. */
export function starterCellarTerrainTransitions(): readonly TerrainTransition[] {
  return [];
}

/** The cellar crossing is a wall ladder, not a floor hatch. The generic
 * three-by-three portal box reached a tile to either side and diagonally
 * behind, so it shadowed chests, crops and furniture parked beside the ladder
 * and answered every prompt with CLIMB UP. A ladder is climbed from the one
 * tile in front of its base, facing it — nothing else is in reach. */
export function cellarLadderPortal(kind: string): boolean {
  return kind.startsWith('cellar_exit:');
}

/** One physical reach contract for the ladder prompt and portal authority.
 * The ladder's bottom rung stands on `fromTileY` against the north wall while
 * players arrive on `fromTileY + 1`, so walking up until the wall stops the
 * foot box puts the feet on `fromTileY`. Either tile in that column reaches the
 * rungs when facing straight north; diagonal or side facings do not. */
export function cellarLadderApproachClear(
  position: { readonly x: number; readonly y: number; readonly facing: string },
  portal: { readonly fromTileX: number; readonly fromTileY: number },
): boolean {
  if (position.facing !== 'up') return false;
  const tileX = Math.floor(position.x / TILE_SIZE_FIXED);
  const feetTileY = Math.floor((position.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED);
  return tileX === portal.fromTileX
    && (feetTileY === portal.fromTileY || feetTileY === portal.fromTileY + 1);
}

/** Collision and presentation share this single excavation mask. */
export function cellarPlayableTile(tileX: number, tileY: number): boolean {
  return tileX >= 0 && tileY >= 0
    && tileX < STARTER_CELLAR_EXCAVATION.width && tileY < STARTER_CELLAR_EXCAVATION.height
    && STARTER_CELLAR_EXCAVATION.dug[tileY * STARTER_CELLAR_EXCAVATION.width + tileX] === 1;
}

export function homesteadPathTiles(sizeTiles = HOMESTEAD_SIZE_TILES): readonly { readonly tileX: number; readonly tileY: number }[] {
  const tiles: { tileX: number; tileY: number }[] = [];
  if (sizeTiles === FARM_SPACE_SIZE_TILES) return tiles;
  for (let tileY = HOMESTEAD_PLOT_MAX_TILE - 3; tileY <= HOMESTEAD_PLOT_MAX_TILE; tileY += 1) {
    for (let tileX = HOMESTEAD_EXIT_TILE.tileX - 1; tileX <= HOMESTEAD_EXIT_TILE.tileX + 1; tileX += 1) {
      tiles.push({ tileX, tileY });
    }
  }
  return tiles;
}

export interface HomesteadPlotBounds {
  readonly minimumX: number;
  readonly maximumX: number;
  readonly minimumY: number;
  readonly maximumY: number;
}

/** Land tiers grow north and equally east/west while keeping the established
 * southern gate, entry path, residence and every player-authored coordinate
 * fixed. The coordinate world's extra margin is scenery, not buildable land.
 * The bounds themselves carry the fence; on a farm on the land of the island they are the first tiles over the line. */
export function homesteadPlotBounds(
  sizeTiles = HOMESTEAD_TERRAIN_SIZE_TILES,
): HomesteadPlotBounds {
  if (sizeTiles === FARM_SPACE_SIZE_TILES) {
    const first = FARM_SPACE_FIRST_TILE - 1, last = FARM_SPACE_FIRST_TILE + FARM_SPACE_PLOT_TILES;
    return { minimumX: first, maximumX: last, minimumY: first, maximumY: last };
  }
  const expansion = Math.max(0, sizeTiles - HOMESTEAD_TERRAIN_SIZE_TILES);
  const halfSideExpansion = Math.floor(expansion / 2);
  return {
    minimumX: HOMESTEAD_PLOT_MIN_TILE - halfSideExpansion,
    maximumX: HOMESTEAD_PLOT_MAX_TILE + halfSideExpansion,
    minimumY: HOMESTEAD_PLOT_MIN_TILE - expansion,
    maximumY: HOMESTEAD_PLOT_MAX_TILE,
  };
}

/** Generated one tile inside the immutable terrain edge so the complete
 * wooden boundary remains visible. The open southern gate is the portal. */
export function homesteadBoundaryTiles(
  sizeTiles = HOMESTEAD_TERRAIN_SIZE_TILES,
): readonly { readonly tileX: number; readonly tileY: number; readonly kind: HomesteadBoundaryKind }[] {
  if (sizeTiles === FARM_SPACE_SIZE_TILES) return [];
  const bounds = homesteadPlotBounds(sizeTiles);
  const rows: { tileX: number; tileY: number; kind: HomesteadBoundaryKind }[] = [];
  for (let tileX = bounds.minimumX; tileX <= bounds.maximumX; tileX += 1) {
    rows.push({ tileX, tileY: bounds.minimumY, kind: 'fence' });
    rows.push({ tileX, tileY: bounds.maximumY, kind: tileX === HOMESTEAD_GATE_TILE.tileX ? 'gate' : 'fence' });
  }
  for (let tileY = bounds.minimumY + 1; tileY < bounds.maximumY; tileY += 1) {
    rows.push({ tileX: bounds.minimumX, tileY, kind: 'fence' });
    rows.push({ tileX: bounds.maximumX, tileY, kind: 'fence' });
  }
  return rows;
}

export function homesteadPlayableTile(
  tileX: number,
  tileY: number,
  sizeTiles = HOMESTEAD_TERRAIN_SIZE_TILES,
): boolean {
  const bounds = homesteadPlotBounds(sizeTiles);
  return tileX > bounds.minimumX && tileX < bounds.maximumX
    && tileY > bounds.minimumY && tileY < bounds.maximumY;
}

export function homesteadPortalName(kind: string): string | null {
  if (!kind.startsWith('homestead_enter:')) return null;
  const name = kind.slice('homestead_enter:'.length).trim();
  return name.length === 0 ? null : name;
}

export function homesteadTentFootprint(
  anchorX: number,
  anchorY: number,
  large: boolean,
): { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } {
  return large
    ? { minX: anchorX - 2, minY: anchorY - 5, maxX: anchorX + 2, maxY: anchorY - 1 }
    : { minX: anchorX - 1, minY: anchorY - 2, maxX: anchorX + 1, maxY: anchorY - 1 };
}

/** The deed target is the tent's southern anchor. Its preview and authority
 * reserve the complete compact tent plus the grass-blended entrance row. */
export function homesteadMarkerPlacementTiles(
  anchorX: number,
  anchorY: number,
): readonly { readonly tileX: number; readonly tileY: number }[] {
  const tiles: { tileX: number; tileY: number }[] = [];
  for (let tileY = anchorY - 2; tileY <= anchorY + 1; tileY += 1) {
    for (let tileX = anchorX - 1; tileX <= anchorX + 1; tileX += 1) tiles.push({ tileX, tileY });
  }
  return tiles;
}

export interface HomesteadPortalEndpoint {
  readonly id: number;
  readonly fromSpace: number;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toSpace: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

/** Keep one walkable tile around both thresholds and return landings.
 * A one-way arrival need not have a corresponding topside departure. */
export function homesteadBlocksPortal(
  portals: Iterable<HomesteadPortalEndpoint>,
  footprint: readonly { tileX: number; tileY: number }[],
  anchorX: number,
  anchorY: number,
  movingSpace?: number,
): boolean {
  const nearSite = (x: number, y: number) =>
    (Math.abs(x - anchorX) <= 1 && Math.abs(y - (anchorY + 2)) <= 1)
    || footprint.some(tile => Math.abs(x - tile.tileX) <= 1 && Math.abs(y - tile.tileY) <= 1);
  for (const portal of portals) {
    // Relocation replaces precisely these two endpoints in the same transaction.
    if (movingSpace !== undefined && (portal.id === movingSpace * 2 || portal.id === movingSpace * 2 + 1)) continue;
    if (portal.fromSpace === TOPSIDE_SPACE_ID && nearSite(portal.fromTileX, portal.fromTileY)) return true;
    if (portal.toSpace === TOPSIDE_SPACE_ID && nearSite(portal.toTileX, portal.toTileY)) return true;
  }
  return false;
}
