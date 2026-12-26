import {
  areaNotice, areaOpensTo, closedDoor, nightKeeperIn, nightServes, nightShopIsOpen, TILE_SIZE_FIXED,
  type ContentRegistry, type NightKeeper, type NightStage, type Vec2Fixed, type Welcome,
} from '@orchard/sim';
import { aboutRealTime, realTicksUntilHour, type CalendarLead } from '@orchard/sim/calendar-pace';
import type { NightShopView } from '@orchard/world-bindings/types';
import type { WorldInteraction } from './world-interactions.js';

/** Shops at night on this screen: the knock at a closed door, the bell of the inn, and how long it takes until a shop opens by itself. */
export interface NightView {
  readonly registry: ContentRegistry; readonly spaceId: number; /** Of the game day. */ readonly hour: number; readonly tick: bigint; readonly lead: CalendarLead;
  readonly position: Vec2Fixed | null; /** Their own knock, as the world keeps it. */ readonly own: NightShopView | undefined; readonly welcome: Welcome;
  readonly npc: (id: bigint) => { readonly spaceId: number; readonly wanderDirection: string; readonly displayName: string } | undefined;
}
interface Door { readonly toSpace: number }
export const NIGHT_FAILURES: readonly (readonly [string, string])[] = [
  ['shop_is_open', 'The shop is open. Walk in'], ['shop_nobody_home', 'Nobody answers'], ['shop_out_of_reach', 'Step closer'],
  ['shop_keeper_tired', 'They have just lain down again. Give them a minute'], ['npc_asleep', 'They are asleep. Knock at the door, and they get up'],
];
const servedBy = (view: NightView, keeper: NightKeeper): boolean => view.own !== undefined && view.own.npcId === keeper.npcId && nightServes({ stage: view.own.stage as NightStage });

/** Whom a knock at this door calls. Null: it is open, nobody can be called there, or they have heard it already. */
export function knockAt(view: NightView, { toSpace }: Door): NightKeeper | null {
  const keeper = nightKeeperIn(view.registry, toSpace), area = closedDoor(view.registry, toSpace, view.hour, view.welcome);
  // Whoever is on the closed list of a house is not let in by day either, so nobody gets up for them.
  return keeper === null || keeper.call !== 'knock' || servedBy(view, keeper) || area === null || view.welcome.blocked?.has(area.id) === true ? null : keeper;
}
/** Who is getting up for this player behind the door. It stands beside the key, for the line under it is about keeping out. */
export function comesToDoor(view: NightView, { toSpace }: Door): string | null {
  const keeper = nightKeeperIn(view.registry, toSpace); return keeper !== null && servedBy(view, keeper) ? `${keeper.name} is getting up. Come in` : null;
}
/** What stands under the prompt of a closed door: when it opens, and how long that is for the player. */
export function nightDoorNote(view: NightView, { toSpace }: Door): string | null {
  const area = closedDoor(view.registry, toSpace, view.hour, view.welcome); if (area === null) return null;
  const opens = areaOpensTo(area, view.hour, view.welcome), notice = areaNotice(area, opens);
  return opens === null ? notice : `${notice}, in ${aboutRealTime(Number(realTicksUntilHour(view.lead, view.tick, opens)) / 1_200)}`;
}
/** The bell on the counter of the inn, and a word at the counter of a shop in which one may be although it is closed. */
export function counterCalls(view: NightView, call: (keeper: NightKeeper) => void): readonly WorldInteraction<never>[] {
  const keeper = view.position === null ? null : nightKeeperIn(view.registry, view.spaceId); if (keeper === null || servedBy(view, keeper)) return [];
  const npc = view.npc(keeper.npcId), open = nightShopIsOpen(view.registry, keeper, view.hour);
  // By day one only has to call whoever has fallen asleep behind an open door.
  if (open ? npc?.wanderDirection !== 'sleep' : npc?.wanderDirection === 'working') return [];
  if (!open && keeper.call === 'knock' && !view.welcome.everywhere && view.welcome.newcomer !== true && !keeper.areas.some(area => view.welcome.areas.has(area) && view.welcome.blocked?.has(area) !== true)) return [];
  return [{ kind: 'night-shop', stableId: `night-shop:${keeper.npcId}`, x: (keeper.counter.tileX + .5) * TILE_SIZE_FIXED, y: (keeper.counter.tileY + 1) * TILE_SIZE_FIXED, reachFixed: 3 * TILE_SIZE_FIXED,
    prompt: keeper.call === 'bell' ? '[E] Ring the bell' : `[E] Call ${keeper.name}`, activate: () => { call(keeper); } }];
}
