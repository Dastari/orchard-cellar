import { BASE_BACKPACK_CAPACITY } from './item-containers.js';
import { trainedSkillCapabilities } from './skill-effects.js';
import { SURVIVAL_WORLD_SIZE } from './survival-dimensions.js';
import type { ContentRegistry } from './content/registry.js';
import type { SkillNodeCapability } from './content/world-definition.js';

/** Explorer skills whose effect is a rule instead of a stat modifier. Trailblazer, Second Wind and Horizon Chaser are
 * plain `effectsPerRank` rows. */
export interface ExplorerSkillEffects {
  readonly keenSenses: number;
  readonly pathfinder: number;
  readonly nightEyes: number;
  readonly caveWhisperer: boolean;
  readonly fieldNotes: number;
  readonly deepPockets: number;
}

export function explorerSkillEffects(
  registry: ContentRegistry, ranks: Readonly<Record<string, number>>,
): ExplorerSkillEffects {
  const capabilities = trainedSkillCapabilities(registry, ranks);
  const rank = (key: SkillNodeCapability) => capabilities.get(key) ?? 0;
  return {
    keenSenses: rank('explorer_keen_senses'), pathfinder: rank('explorer_pathfinder'),
    nightEyes: rank('explorer_night_eyes'), caveWhisperer: rank('explorer_cave_whisperer') > 0,
    fieldNotes: rank('explorer_field_notes'), deepPockets: rank('explorer_deep_pockets'),
  };
}

/** Pathfinder: walking or running speed on foot, raised on worn ground. The world and the client's prediction both use it. */
export const PATHFINDER_PERCENT = 5;
export function pathfinderSpeedPermille(speedPermille: number, rank: number, biome: string | null | undefined): number {
  return rank > 0 && (biome === 'dirt_terrace' || biome === 'paving')
    ? Math.floor(speedPermille * (100 + rank * PATHFINDER_PERCENT) / 100) : speedPermille;
}

/** Deep Pockets: extra backpack slots on top of whatever bag is worn. */
export const DEEP_POCKETS_SLOTS = 2;
export function pocketedBagCapacity(bagCapacity: number, rank: number): number {
  return rank <= 0 ? bagCapacity : Math.max(BASE_BACKPACK_CAPACITY, bagCapacity) + rank * DEEP_POCKETS_SLOTS;
}

/** Night Eyes: closes part of the gap between the dark and full light, so daylight never changes. */
export const NIGHT_EYES_PERCENT = 12;
export function nightEyesLight<T extends { readonly r: number; readonly g: number; readonly b: number }>(light: T, rank: number): T {
  if (rank <= 0) return light;
  const lift = (value: number) => Math.round(value + (255 - value) * rank * NIGHT_EYES_PERCENT / 100);
  return { ...light, r: lift(light.r), g: lift(light.g), b: lift(light.b) };
}

export interface ExplorerEntrance {
  readonly tileX: number;
  readonly tileY: number;
  /** `underground` leads into a cave or cellar, `building` indoors, `outside` back into the open. */
  readonly leads: 'underground' | 'building' | 'outside';
}
interface LivePortal { readonly kind: string; readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number }

/** Homes, farms and cellars are made in play, so only the live row knows them; its kind says where it leads. */
function livePortalLeads(kind: string): ExplorerEntrance['leads'] | null {
  if (kind.startsWith('cellar_enter:')) return 'underground';
  if (kind.startsWith('residence_enter:') || kind.startsWith('homestead_enter:')) return 'building';
  return /^(?:cellar|residence|homestead)_exit:/u.test(kind) ? 'outside' : null;
}

/** Every way in or out of one space: the authored entrances, which the content already holds for the whole island, and
 * the live ones nearby. Nothing is asked of the server. */
export function spaceEntrances(
  registry: Pick<ContentRegistry, 'spaces'>, spaceId: number, live: Iterable<LivePortal>,
): readonly ExplorerEntrance[] {
  const found: ExplorerEntrance[] = [];
  for (const owner of registry.spaces.values()) {
    if (owner.retired === true) continue;
    for (const portal of owner.portals ?? []) {
      const from = registry.spaces.get(portal.fromSpace), to = registry.spaces.get(portal.toSpace);
      if (from?.spaceId !== spaceId || from.retired === true || to === undefined || to.retired === true) continue;
      found.push({ tileX: portal.fromTileX, tileY: portal.fromTileY,
        leads: to.environment === 'outdoor' ? 'outside' : to.environment === 'underground' ? 'underground' : 'building' });
    }
  }
  for (const portal of live) {
    const leads = portal.fromSpace === spaceId ? livePortalLeads(portal.kind) : null;
    if (leads !== null) found.push({ tileX: portal.fromTileX, tileY: portal.fromTileY, leads });
  }
  return found;
}

function tileDistance(entrance: ExplorerEntrance, tileX: number, tileY: number): number {
  return Math.hypot(entrance.tileX - tileX, entrance.tileY - tileY);
}

/** Keen Senses: entrances this close show on the minimap even through the fog. */
export const KEEN_SENSES_TILES = 20;
export function keenSensesEntrances(
  entrances: readonly ExplorerEntrance[], rank: number, tileX: number, tileY: number,
): readonly ExplorerEntrance[] {
  return rank <= 0 ? [] : entrances.filter(entrance => tileDistance(entrance, tileX, tileY) <= rank * KEEN_SENSES_TILES);
}

/** Cave Whisperer: outdoors the nearest cave or cellar, below ground or indoors the nearest way out. */
export const CAVE_WHISPERER_TILES = 200;
export const CAVE_WHISPERER_STILL_MS = 1_000;
export function caveWhispererTarget(
  entrances: readonly ExplorerEntrance[], trained: boolean, outdoors: boolean, tileX: number, tileY: number,
): ExplorerEntrance | null {
  if (!trained) return null;
  let nearest: ExplorerEntrance | null = null, nearestDistance = CAVE_WHISPERER_TILES;
  for (const entrance of entrances) {
    if (entrance.leads !== (outdoors ? 'underground' : 'outside')) continue;
    const distance = tileDistance(entrance, tileX, tileY);
    if (distance <= nearestDistance) { nearest = entrance; nearestDistance = distance; }
  }
  return nearest;
}

/** Discoveries: the island is a grid of 32 by 32 tile regions, and the first step into each earns Explorer experience.
 * One player's regions are one small bitmap. */
export const DISCOVERY_REGION_TILES = 32;
const DISCOVERY_COLUMNS = Math.ceil(SURVIVAL_WORLD_SIZE / DISCOVERY_REGION_TILES);
export const FIELD_NOTES_PERCENT = 20;
export function discoveryRegionAt(tileX: number, tileY: number): number | null {
  if (tileX < 0 || tileY < 0 || tileX >= SURVIVAL_WORLD_SIZE || tileY >= SURVIVAL_WORLD_SIZE) return null;
  return Math.floor(tileY / DISCOVERY_REGION_TILES) * DISCOVERY_COLUMNS + Math.floor(tileX / DISCOVERY_REGION_TILES);
}
/** The bitmap with the region added, or null when it was already there. */
export function discoverRegion(regions: Uint8Array | undefined, region: number): Uint8Array | null {
  const byte = region >> 3, bit = 1 << (region & 7);
  if (((regions?.[byte] ?? 0) & bit) !== 0) return null;
  const next = new Uint8Array(Math.ceil(DISCOVERY_COLUMNS ** 2 / 8));
  if (regions !== undefined) next.set(regions.subarray(0, next.length));
  next[byte] = next[byte]! | bit;
  return next;
}
/** Field Notes: discoveries are worth more. */
export function discoveryExperience(base: bigint, fieldNotesRank: number): bigint {
  return base * BigInt(100 + Math.max(0, fieldNotesRank) * FIELD_NOTES_PERCENT) / 100n;
}
