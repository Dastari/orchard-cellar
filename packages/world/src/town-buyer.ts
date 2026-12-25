import { onWatch, type ContentRegistry, type TownLawDefinition } from '@orchard/sim';
import { chunkAt } from './world-rules.js';
import { besideBed, present, site } from './resident-route.js';
import { freshGuard, gameHour, go, placeOf, type Guard, type Npc, type TownTick } from './town-law.js';
import type { WorldReducerContext as Context } from './index.js';

/** So many ways that were shut, and whoever is late simply is there. */
const LATE_AFTER_MISSES = 3;
/** While nobody is in the town, a look once a second is enough. */
const LOOK_TICKS = 20n;

/** One tick of whoever buys at night: on their place in their hours, and in between asleep on their own bed. */
export function stepBuyer(ctx: Context, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, id: bigint, seen: boolean): void {
  const { buyer } = law, { tick } = env;
  if (buyer.rest === undefined || (!seen && tick % LOOK_TICKS !== 0n)) return;
  const npc = ctx.db.world_npc.id.find(id), person = registry.npcs.get(buyer.npc), bed = placeOf(registry, buyer.rest);
  if (npc === null || person === undefined || bed === null || npc.health === 0) return;
  const open = onWatch(gameHour(env.calendarTick), buyer), post = site(person.home.spaceId, person.home.tileX, person.home.tileY), goal = open ? post : bed;
  const write = (next: Npc): void => { env.write({ ...next, chunkX: chunkAt(next.x), chunkY: chunkAt(next.y), authorityTick: tick }); };
  const arrive = (): void => write({ ...npc, ...goal, moving: false, facing: open ? person.facing : 'down', wanderDirection: open ? 'standing' : 'sleep' });
  if (present(npc, goal)) { if (npc.moving || (npc.wanderDirection === 'sleep') === open) arrive(); return; }
  // Nobody sees them go.
  if (!seen) { arrive(); return; }
  const map = env.ground(bed.spaceId, buyer.npc), beside = map === null ? bed : besideBed(map, bed);
  if (!open && present(npc, beside)) { arrive(); return; }
  if (open && present(npc, bed) && !present(bed, beside)) { write({ ...npc, ...beside, moving: true, wanderDirection: 'walking' }); return; }
  const before = ctx.db.town_guard.npcId.find(id), state: Guard = { ...(before ?? freshGuard(id)) };
  const moved = go(env, registry, { npc: buyer.npc, round: [] }, npc, state, open ? post : beside, law.chase.walkPermille, true);
  if (moved === null && state.misses >= LATE_AFTER_MISSES) { arrive(); Object.assign(state, freshGuard(id)); }
  else if (moved !== null) write(moved);
  else if (npc.moving) write({ ...npc, moving: false, wanderDirection: 'standing' });
  if (before === null) ctx.db.town_guard.insert(state); else ctx.db.town_guard.npcId.update(state);
}
