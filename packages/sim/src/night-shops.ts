import type { NpcDefinitionId } from './content/npc-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { islandDoors, workHours } from './living/harbour.js';
import { areaIsOpen, areaOpensAt } from './private-areas.js';

/**
 * Something can always be bought, also at night (wiki: Roadmap/A Much Longer Day, section 3). A shop may stay open late, as the general store does. At the
 * others one knocks: the keeper gets up, lets in whoever knocked, and asks more. The inn is never closed, and there a bell on the counter calls them.
 */
export interface NightKeeper {
  readonly npcId: bigint;
  readonly definition: NpcDefinitionId;
  readonly name: string;
  readonly spaceId: number;
  readonly call: 'knock' | 'bell';
  readonly dearerPermille: number;
  readonly words: readonly string[];
  /** Their counter, where the bell stands. */
  readonly counter: { readonly tileX: number; readonly tileY: number };
  /** The tile before the door, for a knock from outside. */
  readonly door?: { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
  /** The areas that close the whole shop, and not only a bedroom in it. */
  readonly areas: readonly string[];
  readonly hours: { readonly from: number; readonly to: number };
}
/** Real seconds: to come in after a knock, to stay, and until the same one may call them again. */
export const NIGHT_COME_SECONDS = 60, NIGHT_STAY_SECONDS = 600, NIGHT_REST_SECONDS = 60;
/** Whoever is at the counter at closing time buys at the price of the day for so long. */
export const NIGHT_PRICE_GRACE_SECONDS = 60;

const known = new WeakMap<ContentRegistry, readonly NightKeeper[]>();
export function nightKeepers(registry: ContentRegistry): readonly NightKeeper[] {
  let keepers = known.get(registry);
  if (keepers === undefined) {
    keepers = [...registry.npcs.values()].flatMap((npc): readonly NightKeeper[] => {
      const night = npc.day?.night, space = [...registry.spaces.values()].find(one => one.spaceId === npc.home.spaceId && one.retired !== true);
      if (night?.call === undefined || npc.retired === true || space === undefined || npc.home.spaceId === 0) return [];
      const enter = islandDoors(registry, space.spaceId)?.enter, { from, to } = workHours(registry, npc);
      return [{
        npcId: BigInt(npc.runtimeId), definition: npc.id, name: npc.displayName, spaceId: space.spaceId, call: night.call, dearerPermille: night.dearerPermille ?? 0, words: night.words ?? [],
        counter: { tileX: npc.home.tileX, tileY: npc.home.tileY }, ...(enter === undefined ? {} : { door: { spaceId: 0, tileX: enter.fromTileX, tileY: enter.fromTileY } }), hours: { from, to },
        areas: [...registry.privateAreas.values()].filter(area => area.belongs.includes(npc.id) && area.places.some(place => 'space' in place && place.space === space.id && place.room === undefined && place.area === undefined)).map(({ id }) => id),
      }];
    });
    known.set(registry, keepers);
  }
  return keepers;
}
export const nightKeeperOf = (registry: ContentRegistry, npcId: bigint): NightKeeper | null => nightKeepers(registry).find(keeper => keeper.npcId === npcId) ?? null;
export const nightKeeperIn = (registry: ContentRegistry, spaceId: number): NightKeeper | null => nightKeepers(registry).find(keeper => keeper.spaceId === spaceId) ?? null;

/** Whether the shop is open by itself, so that nobody has to be called. */
export function nightShopIsOpen(registry: ContentRegistry, keeper: NightKeeper, hour: number): boolean {
  if (keeper.call === 'bell') return hour >= keeper.hours.from && hour < keeper.hours.to;
  return keeper.areas.length === 0 || keeper.areas.some(id => areaIsOpen(registry.privateAreas.get(id)!, hour));
}
/** The full hour at which it opens by itself. */
export function nightShopOpensAt(registry: ContentRegistry, keeper: NightKeeper): number | null {
  const area = keeper.areas.map(id => registry.privateAreas.get(id)!)[0]; return area === undefined ? null : areaOpensAt(area, 0);
}
/** What this person asks more now, in thousandths. It goes by the hour and not by who knocked: whoever slips in behind a customer pays the same. */
export function nightDearerPermille(registry: ContentRegistry, npcId: bigint, hour: number, hourBefore: number): number {
  const keeper = nightKeeperOf(registry, npcId);
  return keeper === null || nightShopIsOpen(registry, keeper, hour) || nightShopIsOpen(registry, keeper, hourBefore) ? 0 : keeper.dearerPermille;
}

/** `called`: may come in. `inside`: is served. `past`: the keeper went back to bed, and wants a moment before they are called again. */
export type NightStage = 'called' | 'inside' | 'past';
export interface NightGuest { readonly stage: NightStage; readonly sinceTick: bigint; readonly dueTick: bigint }
export interface NightNow { readonly tick: bigint; readonly rate: number; readonly inHouse: boolean; readonly open: boolean }
const guest = (stage: NightStage, tick: bigint, seconds: number, rate: number): NightGuest => ({ stage, sinceTick: tick, dueTick: tick + BigInt(Math.round(seconds * rate)) });
/** What a knock or the bell does. Null: they were called a moment ago and lie down again now. */
export function callKeeper(before: NightGuest | null, { tick, rate, inHouse }: Omit<NightNow, 'open'>): NightGuest | null {
  if (before?.stage === 'past' && tick < before.dueTick) return null;
  if (before !== null && before.stage !== 'past') return before;
  return inHouse ? guest('inside', tick, NIGHT_STAY_SECONDS, rate) : guest('called', tick, NIGHT_COME_SECONDS, rate);
}
export function stepNightGuest(before: NightGuest, { tick, rate, inHouse, open }: NightNow): NightGuest | null {
  // By day nobody has to be let in. Whoever has called a tired keeper to the counter is still served.
  if (open && before.stage !== 'inside') return null;
  if (before.stage === 'past') return tick >= before.dueTick ? null : before;
  if (before.stage === 'called' && inHouse) return guest('inside', tick, NIGHT_STAY_SECONDS, rate);
  // Whoever leaves has been served. They may knock again, and are heard at once.
  if (before.stage === 'inside' && !inHouse) return null;
  return tick >= before.dueTick ? guest('past', tick, NIGHT_REST_SECONDS, rate) : before;
}
/** The keeper is up for them, or on the way. */
export const nightServes = (row: Pick<NightGuest, 'stage'> | null): boolean => row !== null && row.stage !== 'past';
/** A shopkeeper who can be called sells nothing in their sleep. */
export const keeperAsleep = (registry: ContentRegistry, npc: { readonly id: bigint; readonly wanderDirection: string }): boolean => npc.wanderDirection === 'sleep' && nightKeeperOf(registry, npc.id) !== null;
