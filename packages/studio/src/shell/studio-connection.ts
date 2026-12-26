import { developerModeEnabled } from '../../../sim/src/developer-mode.js';
import { settledAppearance, type StoredPlayerAppearance } from '@orchard/sim/appearance';
import type { TownAction } from '../tools/living-world/activation.js';
import { localProfilesEnabled, oidcConfigured, readOidcSession } from '@orchard/auth';
import { DbConnection, tables, type SubscriptionHandle } from '@orchard/world-bindings';
import type { Identity } from 'spacetimedb';
import type { StudioEnvironment } from './session.js';
import type { StudioLiveRows } from './outliners.js';
import { landIsWritten, TILE_SIZE_FIXED, type MapDocumentV3 } from '@orchard/sim';
import type { MapChangeRowTables } from '@orchard/engine';
import type {
  ContentDefinition,
  ContentEditorGrant,
  ContentHead,
  ContentRevision,
  SpellTrailSecret,
  SupportGrant,
} from '@orchard/world-bindings/types';
import type { AdminObjectsApi } from '../admin/objects-api.js';
import type { AdminApi } from '../admin/api.js';
import { fetchStudioSpaceRegistry, StudioLiveAdminServices, StudioLiveAdminWorldService } from '../admin/live-services.js';
import type { AdminWorldApi } from '../admin/world-api.js';
import type { MembershipApi } from '../tools/membership/model.js';
import type { ObserveApi } from '../tools/observe/model.js';
import type { MissingContainerRemedyApi } from '../tools/playbooks/model.js';
import type { WorldPlaytestAdapter } from '../admin/world-playtest-api.js';
import { StudioLiveWorldPlaytestAdapter } from '../admin/live-world-playtest.js';
import { StudioQuestLetters } from '../tools/narrative/letters.js';
import { resolveStudioEffectiveRole, resolveStudioScopes, type StudioScope, type StudioRole } from './access.js';
import {
  StudioConnectionRefreshScheduler,
  studioDynamicRowsEqual,
  type StudioConnectionRefreshBatch,
  type StudioConnectionRefreshKind,
} from './studio-connection-refresh.js';
import { publishLiveMapWithChunks, type LiveMapPublicationProgress } from '../world-chunks/publication.js';
import { mapRefusalWords } from '../world-chunks/refusal-words.js';
import { studioChunkBlobReader, studioChunkPublicationPort, studioTerrainPictureReader } from '../world-chunks/studio-port.js';
import { chunkPublicationCarriesMap, loadChunkMapHead, type ChunkMapHead, type ChunkMapLoadProgress } from '../world-chunks/map-head.js';
import {
  StudioMapRegionHandover,
  type StudioMapChunkBounds,
  type StudioMapViewport,
} from './studio-map-region.js';

const DEFAULT_DATABASE = 'orchard-cellar-world';
const LIVE_MAP_ID = 'live-island';
/** The authoring map is the complete public overworld. Interior and homestead
 * spaces are separate maps and must not feed this canvas or its live outliner. */
export const STUDIO_LIVE_ISLAND_SPACE_ID = 0;

/** Seven high-volume tables share the generated (space, chunkX, chunkY) index.
 * A single rectangular query per table keeps query count constant as the
 * camera pans or zooms. */
export function studioSpaceSpatialQueries(spaceId: number, bounds: StudioMapChunkBounds) {
  if (!Number.isInteger(spaceId) || spaceId < 0 || spaceId > 65_535) throw new Error('invalid_space_id');
  return Object.freeze([
    tables.worldPlaceable.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldCombatTarget.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldResource.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldSurface.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldNpc.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldWildlifeProfile.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
    tables.worldCrop.where((row) => row.spaceId.eq(spaceId))
      .where((row) => row.chunkX.gte(bounds.minimumX)).where((row) => row.chunkX.lte(bounds.maximumX))
      .where((row) => row.chunkY.gte(bounds.minimumY)).where((row) => row.chunkY.lte(bounds.maximumY)),
  ]);
}

export function studioLiveIslandSpatialQueries(bounds: StudioMapChunkBounds) {
  return studioSpaceSpatialQueries(STUDIO_LIVE_ISLAND_SPACE_ID, bounds);
}

/** The stable read-only metadata subscription owned by Studio. Camera-bounded
 * spatial rows use a separate make-before-break subscription. Keeping this
 * construction exported makes its bandwidth boundary directly testable without
 * opening a socket or relying on a deployed database. */
export function studioInitialSubscriptionQueries() {
  return Object.freeze([
    tables.ownMembership,
    tables.ownAdminMutationPreviews,
    tables.ownConnectionNotices,
    tables.spaceAdminFlag,
    tables.spacePortal,
    tables.worldEnvironment,
    tables.worldWind,
    // Static world S7b-4: the topside chunk publication, the map head Studio reads.
    tables.worldChunkShadow.where((row) => row.spaceId.eq(BigInt(STUDIO_LIVE_ISLAND_SPACE_ID))),
    tables.homestead,
    tables.playerPosition,
    tables.playerPublic,
    tables.playerAppearance,
    tables.contentHead.where((row) => row.packId.eq('live')),
    tables.contentDefinition,
    tables.ownContentRevisions,
    tables.studioSpellTrailSecrets,
    tables.ownContentEditorGrant,
    tables.ownSupportGrant,
    tables.ownStudioScopeGrants,
  ]);
}

export function studioEnvironmentHost(environment: Exclude<StudioEnvironment, 'sandbox'>): string {
  if (environment === 'local') return import.meta.env['VITE_SPACETIMEDB_LOCAL_URI']
    ?? import.meta.env['VITE_SPACETIMEDB_URI'] ?? location.origin;
  return import.meta.env['VITE_SPACETIMEDB_PRODUCTION_URI']
    ?? import.meta.env['VITE_SPACETIMEDB_URI']
    ?? (location.hostname === 'cellar.dastari.net' ? location.origin : 'https://cellar.dastari.net');
}

export interface StudioConnectionView {
  readonly developerMode?: boolean;
  readonly connected: boolean;
  readonly synchronizing: boolean;
  readonly identity: string | null;
  readonly role: StudioRole | null;
  readonly scopes?: readonly StudioScope[];
  readonly explicitScopes?: readonly StudioScope[];
  readonly contentRevision: bigint | null;
  readonly contentHead?: ContentHead | null;
  readonly contentDefinitions?: readonly Pick<ContentDefinition, 'id' | 'kind' | 'slug' | 'json'>[];
  readonly contentRevisions?: readonly ContentRevision[];
  readonly spellTrailSecrets?: readonly SpellTrailSecret[];
  readonly contentEditorGrant?: ContentEditorGrant | null;
  readonly supportGrant?: SupportGrant | null;
  readonly mapRevision: number | null;
  /** Map delivery failures are independent of verified content and connection failures. */
  readonly mapError?: string | null;
  readonly mapLoadProgress?: (ChunkMapLoadProgress & { readonly attempt: number }) | null;
  readonly mapDocument: StudioMapHead | null;
  /** S7c: the editable head comes only from the verified chunk publication. */
  readonly mapHeadSource?: 'chunks' | null;
  readonly publishingMap: boolean;
  /** Static world S7b-3: where a topside publication with its chunks is (null when none is running). */
  readonly mapPublishProgress?: LiveMapPublicationProgress | null;
  readonly worldMutating: boolean;
  readonly error: string | null;
  readonly rows: StudioLiveRows;
}

export interface StudioMapHead {
  readonly mapId: string;
  readonly revision: number;
  readonly contentHash: string;
  readonly documentJson: string;
  /** Squares that players see as finished pictures; missing means none. */
  readonly painted?: ChunkMapHead['painted'];
  /** Plants that the island grows by itself. */
  readonly plants?: ChunkMapHead['plants'];
  readonly forest?: ChunkMapHead['forest'];
}

export interface StudioPreviousMap {
  readonly id: string; readonly revision: number; readonly at: number; readonly by: string; readonly words: string;
  /** `ready`: the world puts it back by itself. `rebuild`: Studio has to lay it out again. `gone`: nothing of it is kept. */
  readonly state: 'ready' | 'rebuild' | 'gone';
}
export interface StudioPreviousMaps { readonly live: number; readonly maps: readonly StudioPreviousMap[]; readonly more: boolean }

export interface StudioLiveAdapter {
  setDeveloperMode?(enabled: boolean): Promise<void>;
  /** Who somebody is, for the list of what went live. Null: not known, or not yet. */
  nameOf?(identity: string): string | null;
  /** Embedded hosts keep drafts on the borrowed connection instead of in browser storage. */
  readonly contentDrafts?: import('../tools/items/contracts.js').ItemsDraftPersistenceAdapter;
  view(): StudioConnectionView;
  connect(): void;
  disconnect(): void;
  /** Supplies the visible live-map camera. Connected adapters use this only to
   * bound read-only subscriptions; it never changes authoritative world state. */
  setMapViewport?(viewport: StudioMapViewport): void;
  spaceRegistry?(): Promise<readonly import('@orchard/sim').SpaceRegistryEntry[]>;
  /** Asks the world once what stands on the main map, from every table: the world refuses a map that harms any of it. */
  thingsOnTheIsland?(): Promise<MapChangeRowTables>;
  /** The bytes of a picture of the live map, such as a painted forest. */
  terrainPicture?(hash: string): Promise<Uint8Array>;
  /** The maps that were live before, newest first. */
  previousMaps?(limit: number): Promise<StudioPreviousMaps>;
  /** One of them, as the document it was. */
  previousMapDocument?(id: string): Promise<string>;
  /** The world puts one of them back by itself; the map that is live now stays in the list. */
  bringBackMap?(id: string, expectedRevision: number): Promise<void>;
  /** A few words about the map that has just gone live. */
  nameMap?(revision: number, words: string): Promise<void>;
  /** Plays a scene as it lies on the desk, in the running game, only for whoever asks. Only Studio inside the game can. */
  tryScene?(scene: string, path: readonly number[]): Promise<void>;
  /** Optional until final generated W4 bindings land. Connected U4 tools fail
   * closed when a live adapter does not implement this boundary. */
  readonly adminObjects?: AdminObjectsApi;
  readonly adminApi?: AdminApi;
  readonly membershipApi?: MembershipApi;
  readonly observeApi?: ObserveApi;
  readonly missingContainerRemedyApi?: MissingContainerRemedyApi;
  /** Final live-service seam for W5 World Control. Anonymous construction and
   * connected adapters without generated W5 bindings remain fail-closed. */
  readonly adminWorld?: AdminWorldApi;
  readonly worldPlaytest?: WorldPlaytestAdapter;
  readTownActivation?(): Promise<string>;
  setTownActivation?(action: TownAction): Promise<void>;
  stageTown?(target: string, raw: string): Promise<void>;
  readStagedTown?(target: string): Promise<string>;
  publishMap?(document: MapDocumentV3, documentJson: string, expectedRevision: number, newLooks?: readonly string[]): Promise<void>;
  moveHomestead?(spaceId: number, tileX: number, tileY: number): Promise<void>;
  publishContentChangeSet?(request: {
    readonly packId: string; readonly expectedRevision: bigint;
    readonly clientMutationId: string; readonly upserts: string;
    readonly deletes: string; readonly note: string;
  }): Promise<void>;
  restoreContentRevision?(request: {
    readonly revision: bigint; readonly expectedRevision: bigint;
    readonly clientMutationId: string; readonly note: string;
  }): Promise<void>;
  upsertSpellTrailSecret?(request: { readonly trailId: string; readonly secretJson: string }): Promise<void>;
  deleteSpellTrailSecret?(request: { readonly trailId: string }): Promise<void>;
}

const EMPTY_ROWS: StudioLiveRows = Object.freeze({
  placeables: Object.freeze([]), chests: Object.freeze([]),
  combatTargets: Object.freeze([]), resources: Object.freeze([]), surfaces: Object.freeze([]),
  npcs: Object.freeze([]), homesteads: Object.freeze([]), players: Object.freeze([]),
});

interface IdentityProjection {
  toHexString(): string;
}

interface IterableProjectionTable<Row> {
  iter(): Iterable<Row>;
}

interface PlaceableProjectionSource {
  readonly id: bigint; readonly kind: string; readonly tileX: number; readonly tileY: number;
  readonly spaceId: number; readonly facing: string; readonly open: boolean; readonly lit: boolean;
  readonly carriedBy?: unknown; readonly definitionId: string;
  /** Hex identity of the placer; the module's own identity marks world rows. */
  readonly placedBy?: IdentityProjection;
  readonly stateJson: string;
  readonly smeltStartTick?: bigint; readonly processStartTick?: bigint;
  readonly barrelSealedTick?: bigint; readonly cookStartTick?: bigint;
}

function isProjectedJsonValue(value: unknown, depth = 0): boolean {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (depth >= 8) return false;
  if (Array.isArray(value)) return value.length <= 1_024
    && value.every((entry) => isProjectedJsonValue(entry, depth + 1));
  return typeof value === 'object' && value !== null
    && Object.keys(value).length <= 1_024
    && Object.values(value).every((entry) => isProjectedJsonValue(entry, depth + 1));
}

function projectedPlaceableState(row: PlaceableProjectionSource) {
  let authored: unknown;
  try { authored = JSON.parse(row.stateJson) as unknown; } catch { authored = {}; }
  const state = typeof authored === 'object' && authored !== null && !Array.isArray(authored)
    && isProjectedJsonValue(authored) ? authored : {};
  return Object.freeze({ ...state, open: row.open, lit: row.lit, facing: row.facing });
}

interface CombatTargetProjectionSource {
  readonly id: bigint; readonly kind: string; readonly x: number; readonly y: number;
  readonly spaceId: number; readonly carriedBy?: unknown;
  readonly definitionId?: string;
  readonly healthCenti: number; readonly maxHealthCenti: number;
}

interface ResourceProjectionSource {
  readonly definitionId?: string;
  readonly id: bigint; readonly kind: string; readonly tileX: number; readonly tileY: number;
  readonly spaceId: number; readonly health: number; readonly depleted: boolean;
  readonly growthStage: number; readonly miningClass: string; readonly richness: number;
  readonly maximumRichness: number;
}

interface SurfaceProjectionSource {
  readonly id: bigint; readonly kind: string; readonly tileX: number; readonly tileY: number;
  readonly spaceId: number;
}

interface NpcProjectionSource {
  readonly id: bigint; readonly kind: string; readonly displayName: string;
  readonly definitionId?: string;
  readonly x: number; readonly y: number; readonly homeX: number; readonly homeY: number;
  readonly rider?: IdentityProjection; readonly facing: string; readonly moving: boolean;
  readonly wanderDirection: string; readonly health: number; readonly spaceId: number;
}

interface WildlifeProjectionSource {
  readonly npcId: bigint; readonly species: string; readonly variant: number;
}

interface PlayerPositionProjectionSource {
  readonly identity: IdentityProjection; readonly spaceId: number;
  readonly x: number; readonly y: number; readonly facing: string; readonly moving: boolean;
  readonly equippedKind: string;
}

interface PlayerPublicProjectionSource {
  readonly identity: IdentityProjection; readonly displayName: string; readonly online: boolean;
}

type PlayerAppearanceProjectionSource = StoredPlayerAppearance & { readonly identity: IdentityProjection };

interface HomesteadProjectionSource {
  readonly spaceId: number; readonly owner: IdentityProjection; readonly ownerName: string;
  readonly overworldTileX: number; readonly overworldTileY: number;
  readonly sizeTier: number; readonly accessMode: string;
}

export interface StudioRowsProjectionSource {
  readonly worldPlaceable: IterableProjectionTable<PlaceableProjectionSource>;
  readonly worldCombatTarget: IterableProjectionTable<CombatTargetProjectionSource>;
  readonly worldResource: IterableProjectionTable<ResourceProjectionSource>;
  readonly worldSurface: IterableProjectionTable<SurfaceProjectionSource>;
  readonly worldNpc: IterableProjectionTable<NpcProjectionSource>;
  readonly worldWildlifeProfile: IterableProjectionTable<WildlifeProjectionSource>;
  readonly playerPosition: IterableProjectionTable<PlayerPositionProjectionSource>;
  readonly playerPublic: IterableProjectionTable<PlayerPublicProjectionSource>;
  readonly playerAppearance: IterableProjectionTable<PlayerAppearanceProjectionSource>;
  readonly homestead: IterableProjectionTable<HomesteadProjectionSource>;
}

export const STUDIO_ROWS_PROJECTION_TABLES = [
  'placeables', 'combat_targets', 'resources', 'surfaces', 'npcs',
  'wildlife_profiles', 'player_positions', 'player_profiles', 'player_appearances', 'homesteads',
] as const;
export type StudioRowsProjectionTable = typeof STUDIO_ROWS_PROJECTION_TABLES[number];
export type StudioRowsProjectionScanCounts = Readonly<Record<StudioRowsProjectionTable, number>>;

function sameProjectedRows<Row>(
  left: readonly Row[],
  right: readonly Row[],
  same: (left: Row, right: Row) => boolean,
): boolean {
  return left === right || (left.length === right.length
    && left.every((row, index) => right[index] !== undefined && same(row, right[index]!)));
}

const samePlaceable = (left: StudioLiveRows['placeables'][number], right: StudioLiveRows['placeables'][number]): boolean => (
  left.id === right.id && left.spaceId === right.spaceId && left.kind === right.kind
  && left.definitionId === right.definitionId && JSON.stringify(left.state) === JSON.stringify(right.state)
  && left.ownerIdentity === right.ownerIdentity
  && left.tileX === right.tileX && left.tileY === right.tileY && left.facing === right.facing
  && left.open === right.open && left.lit === right.lit
  && left.smeltStartTick === right.smeltStartTick && left.processStartTick === right.processStartTick
  && left.barrelSealedTick === right.barrelSealedTick && left.cookStartTick === right.cookStartTick
);

const sameChest = (left: NonNullable<StudioLiveRows['chests']>[number], right: NonNullable<StudioLiveRows['chests']>[number]): boolean => (
  left.id === right.id && left.spaceId === right.spaceId && left.tileX === right.tileX
  && left.tileY === right.tileY && left.open === right.open && left.facing === right.facing
  && left.definitionId === right.definitionId && JSON.stringify(left.state) === JSON.stringify(right.state)
  && left.ownerIdentity === right.ownerIdentity
);

const sameCombatTarget = (
  left: NonNullable<StudioLiveRows['combatTargets']>[number],
  right: NonNullable<StudioLiveRows['combatTargets']>[number],
): boolean => left.id === right.id && left.spaceId === right.spaceId && left.kind === right.kind
  && left.definitionId === right.definitionId
  && left.tileX === right.tileX && left.tileY === right.tileY
  && left.healthCenti === right.healthCenti && left.maxHealthCenti === right.maxHealthCenti;

const sameResource = (
  left: NonNullable<StudioLiveRows['resources']>[number],
  right: NonNullable<StudioLiveRows['resources']>[number],
): boolean => left.id === right.id && left.spaceId === right.spaceId && left.kind === right.kind
  && left.definitionId === right.definitionId
  && left.tileX === right.tileX && left.tileY === right.tileY && left.health === right.health
  && left.depleted === right.depleted && left.growthStage === right.growthStage
  && left.miningClass === right.miningClass && left.richness === right.richness
  && left.maximumRichness === right.maximumRichness;

const sameSurface = (
  left: NonNullable<StudioLiveRows['surfaces']>[number],
  right: NonNullable<StudioLiveRows['surfaces']>[number],
): boolean => left.id === right.id && left.spaceId === right.spaceId && left.kind === right.kind
  && left.tileX === right.tileX && left.tileY === right.tileY;

const sameHomestead = (
  left: StudioLiveRows['homesteads'][number],
  right: StudioLiveRows['homesteads'][number],
): boolean => left.spaceId === right.spaceId && left.owner.toHexString() === right.owner.toHexString()
  && left.ownerName === right.ownerName && left.tileX === right.tileX && left.tileY === right.tileY
  && left.sizeTier === right.sizeTier && left.accessMode === right.accessMode;

/** Per-table retained projection. A callback marks only the source table that
 * changed; dependent player/NPC arrays are rebuilt without walking unrelated
 * world collections. Equal semantic projections retain their array and rows
 * object identities, allowing the shell to skip a repaint. */
export class StudioRowsProjection {
  #rows: StudioLiveRows = EMPTY_ROWS;
  readonly #dirty = new Set<StudioRowsProjectionTable>(STUDIO_ROWS_PROJECTION_TABLES);
  readonly #scanCounts = Object.fromEntries(
    STUDIO_ROWS_PROJECTION_TABLES.map((table) => [table, 0]),
  ) as Record<StudioRowsProjectionTable, number>;
  #playerProfiles = new Map<string, PlayerPublicProjectionSource>();
  #playerAppearances = new Map<string, PlayerAppearanceProjectionSource>();
  #wildlifeProfiles = new Map<bigint, WildlifeProjectionSource>();

  rows(): StudioLiveRows { return this.#rows; }

  scanCounts(): StudioRowsProjectionScanCounts {
    return Object.freeze({ ...this.#scanCounts });
  }

  mark(table: StudioRowsProjectionTable): void {
    this.#dirty.add(table);
    if (table === 'wildlife_profiles') this.#dirty.add('npcs');
    if (table === 'player_profiles' || table === 'player_appearances') {
      this.#dirty.add('player_positions');
    }
  }

  markAll(): void {
    for (const table of STUDIO_ROWS_PROJECTION_TABLES) this.#dirty.add(table);
  }

  reset(): void {
    this.#rows = EMPTY_ROWS;
    this.#playerProfiles.clear();
    this.#playerAppearances.clear();
    this.#wildlifeProfiles.clear();
    this.#dirty.clear();
    this.markAll();
  }

  refresh(source: StudioRowsProjectionSource): boolean {
    if (this.#dirty.size === 0) return false;
    const dirty = new Set(this.#dirty);
    this.#dirty.clear();
    const scan = <Row>(table: StudioRowsProjectionTable, rows: IterableProjectionTable<Row>): readonly Row[] => {
      this.#scanCounts[table] += 1;
      return [...rows.iter()];
    };

    if (dirty.has('player_profiles')) {
      this.#playerProfiles = new Map(scan('player_profiles', source.playerPublic)
        .map((row) => [row.identity.toHexString(), row] as const));
    }
    if (dirty.has('player_appearances')) {
      this.#playerAppearances = new Map(scan('player_appearances', source.playerAppearance)
        .map((row) => [row.identity.toHexString(), row] as const));
    }
    if (dirty.has('wildlife_profiles')) {
      this.#wildlifeProfiles = new Map(scan('wildlife_profiles', source.worldWildlifeProfile)
        .map((row) => [row.npcId, row] as const));
    }

    let placeables = this.#rows.placeables;
    let chests = this.#rows.chests ?? [];
    let combatTargets = this.#rows.combatTargets ?? [];
    let resources = this.#rows.resources ?? [];
    let surfaces = this.#rows.surfaces ?? [];
    let npcs = this.#rows.npcs;
    let homesteads = this.#rows.homesteads;
    let players = this.#rows.players;
    let changed = false;

    if (dirty.has('placeables')) {
      const rows = scan('placeables', source.worldPlaceable).filter((row) => row.carriedBy === undefined);
      const nextPlaceables = Object.freeze(rows.filter((row) => row.definitionId !== 'object:chest'
        && row.kind !== 'chest').map((row) => ({
        id: row.id, spaceId: row.spaceId, kind: row.kind, tileX: row.tileX, tileY: row.tileY,
        definitionId: row.definitionId,
        ...(row.placedBy === undefined ? {} : { ownerIdentity: row.placedBy.toHexString() }),
        state: projectedPlaceableState(row), facing: row.facing, open: row.open, lit: row.lit,
        smeltStartTick: row.smeltStartTick, processStartTick: row.processStartTick,
        barrelSealedTick: row.barrelSealedTick, cookStartTick: row.cookStartTick,
      })));
      const nextChests = Object.freeze(rows.filter((row) => row.definitionId === 'object:chest'
        || row.kind === 'chest').map((row) => ({
        id: row.id, spaceId: row.spaceId, tileX: row.tileX, tileY: row.tileY,
        definitionId: row.definitionId, state: projectedPlaceableState(row),
        ...(row.placedBy === undefined ? {} : { ownerIdentity: row.placedBy.toHexString() }),
        open: row.open, facing: row.facing,
      })));
      if (!sameProjectedRows(placeables, nextPlaceables, samePlaceable)) {
        placeables = nextPlaceables;
        changed = true;
      }
      if (!sameProjectedRows(chests, nextChests, sameChest)) {
        chests = nextChests;
        changed = true;
      }
    }

    if (dirty.has('combat_targets')) {
      const next = Object.freeze(scan('combat_targets', source.worldCombatTarget)
        .filter((row) => row.carriedBy === undefined).map((row) => ({
          id: row.id, spaceId: row.spaceId, kind: row.kind, definitionId: row.definitionId ?? '',
          tileX: Math.floor(row.x / TILE_SIZE_FIXED), tileY: Math.floor(row.y / TILE_SIZE_FIXED),
          healthCenti: row.healthCenti, maxHealthCenti: row.maxHealthCenti,
        })));
      if (!sameProjectedRows(combatTargets, next, sameCombatTarget)) {
        combatTargets = next;
        changed = true;
      }
    }

    if (dirty.has('resources')) {
      const next = Object.freeze(scan('resources', source.worldResource).map((row) => ({
        id: row.id, spaceId: row.spaceId, kind: row.kind, tileX: row.tileX, tileY: row.tileY,
        definitionId: row.definitionId,
        health: row.health, depleted: row.depleted, growthStage: row.growthStage,
        miningClass: row.miningClass, richness: row.richness, maximumRichness: row.maximumRichness,
      })));
      if (!sameProjectedRows(resources, next, sameResource)) {
        resources = next;
        changed = true;
      }
    }

    if (dirty.has('surfaces')) {
      const next = Object.freeze(scan('surfaces', source.worldSurface).map((row) => ({
        id: row.id, spaceId: row.spaceId, kind: row.kind, tileX: row.tileX, tileY: row.tileY,
      })));
      if (!sameProjectedRows(surfaces, next, sameSurface)) {
        surfaces = next;
        changed = true;
      }
    }

    if (dirty.has('homesteads')) {
      const next = Object.freeze(scan('homesteads', source.homestead).map((row) => ({
        spaceId: row.spaceId, owner: row.owner, ownerName: row.ownerName,
        tileX: row.overworldTileX, tileY: row.overworldTileY,
        sizeTier: row.sizeTier, accessMode: row.accessMode,
      })));
      if (!sameProjectedRows(homesteads, next, sameHomestead)) {
        homesteads = next;
        changed = true;
      }
    }

    if (dirty.has('npcs')) {
      const next = Object.freeze(scan('npcs', source.worldNpc).map((row) => ({
        id: row.id, spaceId: row.spaceId, kind: row.kind, definitionId: row.definitionId,
        displayName: row.displayName,
        x: row.x, y: row.y, homeX: row.homeX, homeY: row.homeY,
        riderIdentity: row.rider?.toHexString(), facing: row.facing, moving: row.moving,
        wanderDirection: row.wanderDirection, health: row.health,
        species: this.#wildlifeProfiles.get(row.id)?.species,
        variant: this.#wildlifeProfiles.get(row.id)?.variant,
      })));
      if (!studioDynamicRowsEqual({ npcs, players }, { npcs: next, players })) {
        npcs = next;
        changed = true;
      }
    }

    if (dirty.has('player_positions')) {
      const next = Object.freeze(scan('player_positions', source.playerPosition).map((row) => {
        const identity = row.identity.toHexString();
        const profile = this.#playerProfiles.get(identity);
        const appearance = this.#playerAppearances.get(identity);
        return {
          identity: row.identity, spaceId: row.spaceId,
          displayName: profile?.displayName, online: profile?.online,
          x: row.x, y: row.y, facing: row.facing, moving: row.moving,
          equippedKind: row.equippedKind,
          ...(appearance === undefined ? {} : { appearance: settledAppearance(appearance) }),
        };
      }));
      if (!studioDynamicRowsEqual({ npcs, players }, { npcs, players: next })) {
        players = next;
        changed = true;
      }
    }

    if (changed) this.#rows = Object.freeze({
      placeables, chests, combatTargets, resources, surfaces, npcs, homesteads, players,
    });
    return changed;
  }
}

/** One explicitly-created connection for the entire Studio shell. Tools only
 * consume the structural view and never open their own subscriptions. */
export class StudioConnection implements StudioLiveAdapter {
  #connection: DbConnection | null = null;
  #subscription: SubscriptionHandle | null = null;
  #mapRegion: StudioMapRegionHandover<SubscriptionHandle> | null = null;
  #mapViewport: StudioMapViewport | null = null;
  #subscriptionReady = false;
  #connectionGeneration = 0;
  #connected = false;
  #synchronizing = false;
  #identity: Identity | null = null;
  #role: StudioRole | null = null;
  #scopes: readonly StudioScope[] = [];
  #explicitScopes: readonly StudioScope[] = [];
  #mapRevision: number | null = null;
  #mapDocument: StudioMapHead | null = null;
  #contentHead: ContentHead | null = null;
  /** As the world sent them. `view` shows them with the words of the quests put back. */
  #contentDefinitions: readonly ContentDefinition[] = Object.freeze([]);
  #openedContent: { readonly head: ContentHead | null; readonly rows: readonly ContentDefinition[] } = { head: null, rows: this.#contentDefinitions };
  readonly #questLetters = new StudioQuestLetters(async (seals) => this.#connection?.procedures.readQuestLetters({ seals }) ?? [], () => { this.openContent(); this.onChanged(); });
  #contentRevisions: readonly ContentRevision[] = Object.freeze([]);
  #spellTrailSecrets: readonly SpellTrailSecret[] = Object.freeze([]);
  #contentEditorGrant: ContentEditorGrant | null = null;
  #supportGrant: SupportGrant | null = null;
  #publishingMap = false;
  #chunkMapHead: ChunkMapHead | null = null;
  #verifiedChunkBlobs = new Map<string, Uint8Array>();
  #mapHeadError: string | null = null;
  #mapRegionError: string | null = null;
  #mapLoadProgress: StudioConnectionView['mapLoadProgress'] = null;
  #chunkMapHeadKey: string | null = null;
  #chunkMapHeadRetry: ReturnType<typeof setTimeout> | null = null;
  #chunkMapHeadAttempt = 0;
  #chunkMapHeadLoadAbort: AbortController | null = null;
  #mapHeadSource: 'chunks' | null = null;
  #mapPublishProgress: LiveMapPublicationProgress | null = null;
  #worldMutating = false;
  #error: string | null = null;
  #rows: StudioLiveRows = EMPTY_ROWS;
  readonly #rowsProjection = new StudioRowsProjection();
  readonly #refreshScheduler: StudioConnectionRefreshScheduler;
  readonly #adminServices = new StudioLiveAdminServices(() => this.#connected ? this.#connection : null);
  readonly #adminWorldService = new StudioLiveAdminWorldService(
    () => this.#connected ? this.#connection : null, this.#adminServices,
  );
  readonly #worldPlaytestService = new StudioLiveWorldPlaytestAdapter(
    () => this.#connected ? this.#connection : null,
  );

  get adminObjects(): AdminObjectsApi { return this.#adminServices; }
  get adminApi(): AdminApi { return this.#adminServices; }
  get membershipApi(): MembershipApi { return this.#adminServices; }
  get observeApi(): ObserveApi { return this.#adminServices; }
  get missingContainerRemedyApi(): MissingContainerRemedyApi { return this.#adminServices; }
  get adminWorld(): AdminWorldApi { return this.#adminWorldService; }
  get worldPlaytest(): WorldPlaytestAdapter { return this.#worldPlaytestService; }

  constructor(
    private readonly environment: Exclude<StudioEnvironment, 'sandbox'>,
    private readonly onChanged: () => void,
    private readonly host = studioEnvironmentHost(environment),
    private readonly database = import.meta.env['VITE_SPACETIMEDB_DATABASE'] ?? DEFAULT_DATABASE,
  ) {
    this.#refreshScheduler = new StudioConnectionRefreshScheduler(
      (batch) => this.flushScheduledRefresh(batch),
    );
  }

  view(): StudioConnectionView {
    return Object.freeze({
      developerMode: this.#role === 'owner' && developerModeEnabled(this.#connection?.db.spaceAdminFlag.spaceId.find(0)?.flagsJson),
      connected: this.#connected, synchronizing: this.#synchronizing,
      identity: this.#identity?.toHexString() ?? null, role: this.#role, scopes: this.#scopes, explicitScopes: this.#explicitScopes,
      contentRevision: this.#contentHead?.revision ?? null,
      contentHead: this.#openedContent.head,
      contentDefinitions: this.#openedContent.rows,
      contentRevisions: this.#contentRevisions,
      spellTrailSecrets: this.#spellTrailSecrets,
      contentEditorGrant: this.#contentEditorGrant,
      supportGrant: this.#supportGrant,
      mapRevision: this.#mapRevision,
      mapError: this.#mapHeadError ?? this.#mapRegionError,
      mapLoadProgress: this.#mapLoadProgress,
      mapDocument: this.#mapDocument,
      mapHeadSource: this.#mapHeadSource,
      publishingMap: this.#publishingMap,
      mapPublishProgress: this.#mapPublishProgress,
      worldMutating: this.#worldMutating,
      error: this.#error,
      rows: this.#rows,
    });
  }

  async spaceRegistry() {
    if (this.#connection === null || !this.#connected) throw new Error('not_connected');
    return fetchStudioSpaceRegistry(this.#connection);
  }

  /** Everything on the island that somebody would miss, from every table of the world, without a word about whose it is. */
  async thingsOnTheIsland(): Promise<MapChangeRowTables> { return JSON.parse(await this.#live().procedures.thingsOnTheIsland({})) as MapChangeRowTables; }

  async terrainPicture(hash: string): Promise<Uint8Array> { return studioTerrainPictureReader(this.#live())(hash); }

  #live(): DbConnection {
    if (this.#connection === null || !this.#connected) throw new Error('not_connected');
    return this.#connection;
  }

  async previousMaps(limit: number): Promise<StudioPreviousMaps> { return JSON.parse(await this.#live().procedures.previousLiveMaps({ limit })) as StudioPreviousMaps; }
  async previousMapDocument(id: string): Promise<string> { return this.#live().procedures.previousLiveMapDocument({ revisionId: BigInt(id) }); }
  async bringBackMap(id: string, expectedRevision: number): Promise<void> {
    try { await this.#live().procedures.bringBackLiveMapInSteps({ revisionId: BigInt(id), expectedRevision, clientMutationId: crypto.randomUUID() }); }
    catch (error: unknown) { throw new Error(mapRefusalWords(error instanceof Error ? error.message : String(error)), { cause: error }); }
  }
  async nameMap(revision: number, words: string): Promise<void> { await this.#live().reducers.nameLiveMap({ revision, words }); }

  setMapViewport(viewport: StudioMapViewport): void {
    if (!Number.isInteger(viewport.spaceId) || viewport.spaceId < 0 || viewport.spaceId > 65_535) throw new Error('invalid_space_id');
    this.#mapViewport = Object.freeze({ ...viewport });
    if (this.#subscriptionReady) this.#mapRegion?.request(this.#mapViewport);
  }

  connect(): void {
    if (this.#connection !== null) return;
    const generation = ++this.#connectionGeneration;
    const oidc = readOidcSession();
    if (this.environment === 'production' && oidc === null) throw new Error('authentication_required');
    if (this.environment === 'local' && oidc === null && !localProfilesEnabled) {
      throw new Error(oidcConfigured ? 'authentication_required' : 'account_login_not_configured');
    }
    const tokenKey = `orchard:world:${this.host}:${this.database}:studio:token`;
    const localToken = this.environment === 'local' && localProfilesEnabled
      ? localStorage.getItem(tokenKey) ?? undefined : undefined;
    const savedToken = oidc?.idToken ?? localToken;
    this.#synchronizing = true;
    this.#error = null;
    this.onChanged();
    this.#connection = DbConnection.builder()
      .withUri(this.host)
      .withDatabaseName(this.database)
      .withToken(savedToken)
      .onConnect((connection, identity, token) => {
        if (generation !== this.#connectionGeneration) {
          connection.disconnect();
          return;
        }
        if (this.environment === 'local' && localProfilesEnabled && oidc === null && savedToken === undefined) {
          localStorage.setItem(tokenKey, token);
        }
        this.#connected = true;
        this.#identity = identity;
        this.bind(connection);
        this.#mapRegion = new StudioMapRegionHandover<SubscriptionHandle>(
          (plan, onApplied, onError) => connection.subscriptionBuilder()
            .onApplied(onApplied)
            .onError(onError)
            .subscribe([...studioSpaceSpatialQueries(plan.spaceId, plan.subscription)]),
          () => {
            if (generation !== this.#connectionGeneration || connection !== this.#connection) return;
            this.#rowsProjection.markAll();
            const changed = this.refreshRows(connection);
            this.#refreshScheduler.noteRowsRefresh();
            const recovered = this.#mapRegionError !== null;
            this.#mapRegionError = null;
            if (changed || recovered) this.onChanged();
          },
          () => {
            if (generation !== this.#connectionGeneration || connection !== this.#connection) return;
            this.#mapRegionError = 'The map region could not load. Try moving to another region.';
            this.onChanged();
          },
        );
        this.#subscription = connection.subscriptionBuilder()
          .onApplied(() => {
            if (generation !== this.#connectionGeneration || connection !== this.#connection) return;
            this.#refreshScheduler.cancel();
            this.refreshControl(connection);
            this.#rowsProjection.markAll();
            this.refreshRows(connection);
            this.#refreshScheduler.noteRowsRefresh();
            this.#subscriptionReady = true;
            this.#synchronizing = false;
            if (this.#mapViewport !== null) this.#mapRegion?.request(this.#mapViewport, true);
            this.onChanged();
          })
          .onError(() => {
            if (generation !== this.#connectionGeneration || connection !== this.#connection) return;
            this.#error = 'studio_subscription_failed';
            this.#synchronizing = false;
            this.onChanged();
          })
          .subscribe([...studioInitialSubscriptionQueries()]);
        this.onChanged();
      })
      .onConnectError((_context, error) => {
        if (generation === this.#connectionGeneration) this.reset(error.message);
      })
      .onDisconnect((_context, error) => {
        if (generation === this.#connectionGeneration) this.reset(error?.message ?? 'disconnected');
      })
      .build();
  }

  disconnect(): void {
    this.#connectionGeneration += 1;
    this.#mapRegion?.dispose();
    this.#mapRegion = null;
    if (this.#subscription?.isActive()) this.#subscription.unsubscribe();
    this.#subscription = null;
    const connection = this.#connection;
    this.#connection = null;
    connection?.disconnect();
    this.reset(null);
  }

  async setDeveloperMode(enabled: boolean): Promise<void> {
    if (!this.#connected || !this.#connection || this.#role !== 'owner') throw new Error('owner_required');
    await this.#connection.callReducer('set_developer_mode', Uint8Array.of(enabled ? 1 : 0));
  }

  async publishMap(
    document: MapDocumentV3,
    documentJson: string,
    expectedRevision: number,
    newLooks: readonly string[] = [],
  ): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (!this.#scopes.includes('map') || (this.#role !== 'owner' && this.#role !== 'admin' && !this.#explicitScopes.includes('map'))) {
      throw new Error('map_publish_role_required');
    }
    if (this.#publishingMap) throw new Error('publish_in_progress');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 0xffff_ffff) {
      throw new Error('invalid_map_base_revision');
    }
    this.#publishingMap = true;
    this.#error = null;
    this.onChanged();
    try {
      if (document.id !== LIVE_MAP_ID) throw new Error('map_space_not_supported');
      const head = this.#mapDocument;
      if (head === null || head.mapId !== LIVE_MAP_ID || head.revision !== expectedRevision) throw new Error('live_map_head_unavailable');
      const contentRows = this.#contentHead === null ? null
        : this.#contentDefinitions.map(({ id, kind, slug, json }) => ({ id, kind, slug, json }));
      const port = studioChunkPublicationPort(connection);
      const repaint = newLooks.length > 0 || Object.values(document.cells).some(cell => landIsWritten(cell.parts));
      await publishLiveMapWithChunks({ head, deltaJson: documentJson, expectedRevision, clientMutationId: crypto.randomUUID(), contentRows, newLooks, repaint },
        { ...port, stagePictures: async pictures => connection.reducers.stageTerrainPictures({ pictures }) }, (progress) => { this.#mapPublishProgress = progress; this.onChanged(); });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('island_new_look_not_confirmed:')) throw error;
      this.#error = mapRefusalWords(error instanceof Error ? error.message : String(error));
      throw new Error(this.#error, { cause: error });
    } finally {
      this.#publishingMap = false;
      this.#mapPublishProgress = null;
      this.onChanged();
    }
  }

  async moveHomestead(spaceId: number, tileX: number, tileY: number): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (this.#role !== 'owner' && this.#role !== 'admin') throw new Error('owner_or_admin_required');
    if (this.#worldMutating) throw new Error('world_mutation_in_progress');
    this.#worldMutating = true;
    this.#error = null;
    this.onChanged();
    try {
      await connection.reducers.adminMoveHomestead({ spaceId, tileX, tileY });
    } catch (error: unknown) {
      this.#error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.#worldMutating = false;
      this.onChanged();
    }
  }

  #townConnection(): DbConnection {
    if (!this.#connected || !this.#connection) throw new Error('not_connected');
    if (!this.#scopes.includes('actors') || !this.#scopes.includes('items_economy'))
      throw new Error('studio_town_scope_required');
    return this.#connection;
  }

  async readTownActivation(): Promise<string> {
    if (this.#role !== 'owner' && this.#role !== 'admin') throw new Error('town_operator_required');
    return this.#townConnection().procedures.readTownActivation({});
  }

  async setTownActivation(action: TownAction): Promise<void> {
    if (this.#role !== 'owner' && this.#role !== 'admin') throw new Error('town_operator_required');
    await this.#townConnection().reducers.setTownActivation(action);
  }

  async stageTown(target: string, raw: string): Promise<void> {
    await this.#townConnection().reducers.stageTown({ target, raw });
  }

  async readStagedTown(target: string): Promise<string> {
    return this.#townConnection().procedures.readStagedTown({ target });
  }

  async publishContentChangeSet(request: {
    readonly packId: string; readonly expectedRevision: bigint;
    readonly clientMutationId: string; readonly upserts: string;
    readonly deletes: string; readonly note: string;
  }): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (!this.#scopes.some(scope => !scope.startsWith('operate.') && scope !== 'observe')) {
      throw new Error('content_editor_required');
    }
    await connection.reducers.publishContentChangeSet(request);
  }

  async restoreContentRevision(request: {
    readonly revision: bigint; readonly expectedRevision: bigint;
    readonly clientMutationId: string; readonly note: string;
  }): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (!this.#scopes.some(scope => !scope.startsWith('operate.') && scope !== 'observe')) {
      throw new Error('content_editor_required');
    }
    await connection.reducers.restoreContentRevision(request);
  }

  async upsertSpellTrailSecret(request: { readonly trailId: string; readonly secretJson: string }): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (!this.#scopes.includes('world_rules')) throw new Error('studio_scope_required:world_rules');
    await connection.reducers.upsertSpellTrailSecret(request);
  }

  async deleteSpellTrailSecret(request: { readonly trailId: string }): Promise<void> {
    const connection = this.#connection;
    if (!this.#connected || connection === null) throw new Error('not_connected');
    if (!this.#scopes.includes('world_rules')) throw new Error('studio_scope_required:world_rules');
    await connection.reducers.deleteSpellTrailSecret(request);
  }

  private bind(connection: DbConnection): void {
    const refresh = (kind: StudioConnectionRefreshKind): (() => void) => () => {
      if (connection !== this.#connection || this.#synchronizing) return;
      this.#refreshScheduler.mark(kind);
    };
    for (const table of [
      connection.db.ownMembership, connection.db.worldChunkShadow, connection.db.spaceAdminFlag,
      connection.db.contentHead, connection.db.contentDefinition,
      connection.db.ownContentRevisions, connection.db.studioSpellTrailSecrets, connection.db.ownContentEditorGrant,
      connection.db.ownSupportGrant,
      connection.db.ownStudioScopeGrants,
    ]) {
      const listener = refresh('control');
      table.onInsert(listener);
      table.onUpdate(listener);
      table.onDelete(listener);
    }
    for (const [table, projection] of [
      [connection.db.homestead, 'homesteads'],
      [connection.db.worldPlaceable, 'placeables'],
      [connection.db.worldCombatTarget, 'combat_targets'],
      [connection.db.worldResource, 'resources'],
      [connection.db.worldSurface, 'surfaces'],
      [connection.db.worldWildlifeProfile, 'wildlife_profiles'],
      [connection.db.playerPublic, 'player_profiles'],
      [connection.db.playerAppearance, 'player_appearances'],
    ] as const) {
      const listener = (): void => {
        if (connection !== this.#connection || this.#synchronizing) return;
        this.#rowsProjection.mark(projection);
        this.#refreshScheduler.mark('structural_rows');
      };
      table.onInsert(listener);
      table.onUpdate(listener);
      table.onDelete(listener);
    }
    for (const [table, projection] of [
      [connection.db.worldNpc, 'npcs'],
      [connection.db.playerPosition, 'player_positions'],
    ] as const) {
      const listener = (): void => {
        if (connection !== this.#connection || this.#synchronizing) return;
        this.#rowsProjection.mark(projection);
        this.#refreshScheduler.mark('live_rows');
      };
      table.onInsert(listener);
      table.onUpdate(listener);
      table.onDelete(listener);
    }
  }

  private flushScheduledRefresh(batch: StudioConnectionRefreshBatch): void {
    const connection = this.#connection;
    if (connection === null || !this.#connected || this.#synchronizing) return;
    let changed = batch.control;
    if (batch.control) this.refreshControl(connection);
    if (batch.rowScope === 'all') {
      changed = this.refreshRows(connection) || changed;
    } else if (batch.rowScope === 'dynamic') {
      changed = this.refreshRows(connection) || changed;
    }
    if (changed) this.onChanged();
  }

  private refreshControl(connection: DbConnection): void {
    const membership = [...connection.db.ownMembership.iter()][0] ?? null;
    this.#contentEditorGrant = [...connection.db.ownContentEditorGrant.iter()][0] ?? null;
    this.#supportGrant = [...connection.db.ownSupportGrant.iter()][0] ?? null;
    const overrides = [...connection.db.ownStudioScopeGrants.iter()];
    this.#scopes = resolveStudioScopes(membership, this.#contentEditorGrant, this.#supportGrant, overrides);
    this.#explicitScopes = this.#scopes.filter(scope => overrides.some(row => row.scope === scope && row.revokedAt === undefined));
    this.#role = this.#scopes.length === 0 ? null
      : resolveStudioEffectiveRole(membership, this.#contentEditorGrant, this.#supportGrant) ?? 'content_editor';
    this.syncChunkMapHead(connection);
    this.selectMapHead();
    this.#contentHead = connection.db.contentHead.packId.find('live');
    this.#contentDefinitions = Object.freeze([...connection.db.contentDefinition.iter()]
      .sort((left, right) => left.id.localeCompare(right.id)));
    this.openContent();
    this.#contentRevisions = Object.freeze([...connection.db.ownContentRevisions.iter()]
      .sort((left, right) => left.revision < right.revision ? 1 : left.revision > right.revision ? -1 : 0));
    this.#spellTrailSecrets = Object.freeze([...connection.db.studioSpellTrailSecrets.iter()]
      .sort((left, right) => left.trailId.localeCompare(right.trailId)));
  }

  private openContent(): void { this.#openedContent = this.#questLetters.open(this.#contentHead, this.#contentDefinitions); }

  /** Chunk-only head. A changed publication clears stale editable state before any async read. */
  private syncChunkMapHead(connection: DbConnection): void {
    const shadow = connection.db.worldChunkShadow.spaceId.find(BigInt(STUDIO_LIVE_ISLAND_SPACE_ID));
    const key = shadow === null || shadow === undefined || !chunkPublicationCarriesMap(shadow.manifestJson)
      ? null : `${shadow.revision}:${shadow.contentHash}`;
    if (key === this.#chunkMapHeadKey) {
      if (key === null) this.#mapHeadError = 'The published map is unavailable.';
      return;
    }
    if (this.#chunkMapHeadRetry !== null) clearTimeout(this.#chunkMapHeadRetry);
    this.#chunkMapHeadRetry = null;
    this.#chunkMapHeadLoadAbort?.abort();
    this.#chunkMapHeadLoadAbort = null;
    this.#chunkMapHeadAttempt = 0;
    this.#verifiedChunkBlobs = new Map();
    this.#mapHeadError = null;
    this.#mapLoadProgress = null;
    this.#chunkMapHeadKey = key;
    this.#chunkMapHead = null;
    this.selectMapHead();
    if (key === null || shadow === null || shadow === undefined) {
      this.#mapHeadError = 'The published map is unavailable.';
      return;
    }
    this.loadChunkMapHead(connection, key, shadow.manifestJson);
  }

  private loadChunkMapHead(connection: DbConnection, key: string, manifestJson: string): void {
    this.#chunkMapHeadAttempt += 1;
    this.#chunkMapHeadLoadAbort = new AbortController();
    const attempt = this.#chunkMapHeadAttempt;
    loadChunkMapHead(LIVE_MAP_ID, manifestJson, studioChunkBlobReader(connection), 8, this.#chunkMapHeadLoadAbort.signal, {
      verifiedBlobs: this.#verifiedChunkBlobs,
      onProgress: (progress) => {
        if (connection !== this.#connection || this.#chunkMapHeadKey !== key) return;
        this.#mapLoadProgress = Object.freeze({ ...progress, attempt });
        this.onChanged();
      },
    }).then((head) => {
      if (connection !== this.#connection || this.#chunkMapHeadKey !== key) return;
      this.#chunkMapHead = Object.freeze(head);
      // The verified editable document now owns the head; retry buffers are no longer needed.
      this.#verifiedChunkBlobs = new Map();
      this.#mapHeadError = null;
      this.#mapLoadProgress = null;
      this.selectMapHead();
      this.onChanged();
    }, () => {
      if (connection !== this.#connection || this.#chunkMapHeadKey !== key) return;
      this.#mapHeadError = 'The published map could not load. Retrying…';
      this.onChanged();
      // Bounded exponential delay, one retry in flight. Keep retrying the same head after transient failures.
      const delay = Math.min(30_000, 1_000 * 2 ** Math.min(this.#chunkMapHeadAttempt - 1, 5));
      this.#chunkMapHeadRetry = setTimeout(() => {
        this.#chunkMapHeadRetry = null;
        if (connection === this.#connection && this.#chunkMapHeadKey === key) this.loadChunkMapHead(connection, key, manifestJson);
      }, delay);
    });
  }

  private selectMapHead(): void {
    this.#mapDocument = this.#chunkMapHead;
    this.#mapRevision = this.#chunkMapHead?.revision ?? null;
    this.#mapHeadSource = this.#chunkMapHead === null ? null : 'chunks';
  }

  private refreshRows(connection: DbConnection): boolean {
    const changed = this.#rowsProjection.refresh({
      worldPlaceable: connection.db.worldPlaceable,
      worldCombatTarget: connection.db.worldCombatTarget,
      worldResource: connection.db.worldResource,
      worldSurface: connection.db.worldSurface,
      worldNpc: connection.db.worldNpc,
      worldWildlifeProfile: connection.db.worldWildlifeProfile,
      playerPosition: connection.db.playerPosition,
      playerPublic: connection.db.playerPublic,
      playerAppearance: connection.db.playerAppearance,
      homestead: connection.db.homestead,
    });
    if (changed) this.#rows = this.#rowsProjection.rows();
    return changed;
  }

  private reset(error: string | null): void {
    this.#refreshScheduler.cancel();
    this.#mapRegion?.dispose();
    this.#mapRegion = null;
    this.#subscriptionReady = false;
    this.#connection = null;
    this.#subscription = null;
    this.#connected = false;
    this.#synchronizing = false;
    this.#identity = null;
    this.#role = null;
    this.#scopes = [];
    this.#explicitScopes = [];
    this.#mapRevision = null;
    this.#mapDocument = null;
    this.#chunkMapHead = null;
    this.#chunkMapHeadKey = null;
    this.#verifiedChunkBlobs = new Map();
    this.#mapHeadError = null;
    this.#mapRegionError = null;
    this.#mapLoadProgress = null;
    if (this.#chunkMapHeadRetry !== null) clearTimeout(this.#chunkMapHeadRetry);
    this.#chunkMapHeadRetry = null;
    this.#chunkMapHeadLoadAbort?.abort();
    this.#chunkMapHeadLoadAbort = null;
    this.#chunkMapHeadAttempt = 0;
    this.#mapHeadSource = null;
    this.#contentHead = null;
    this.#contentDefinitions = Object.freeze([]);
    this.#questLetters.forget();
    this.openContent();
    this.#contentRevisions = Object.freeze([]);
    this.#spellTrailSecrets = Object.freeze([]);
    this.#contentEditorGrant = null;
    this.#supportGrant = null;
    this.#publishingMap = false;
    this.#mapPublishProgress = null;
    this.#worldMutating = false;
    this.#rowsProjection.reset();
    this.#rows = EMPTY_ROWS;
    this.#error = error;
    this.onChanged();
  }
}
