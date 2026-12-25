import { TILE_SIZE_FIXED } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** Closer than this it only stepped aside. */
export const DRIVEN_OFF_TILES = 5;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
/**
 * Who drove off an animal whose flight is over. It is alive and well away from where its flight began; one that still
 * sees its hunter goes on fleeing and is counted when that is over. Null: nobody.
 */
export function drivenOffBy(npc: Pick<Npc, 'health' | 'x' | 'y' | 'panicUntilTick' | 'panicSource' | 'panicSourceX' | 'panicSourceY'>, tick: bigint): Context['sender'] | null {
  if (npc.health <= 0 || npc.panicUntilTick === undefined || npc.panicUntilTick > tick || npc.panicSource === undefined) return null;
  return (npc.x - npc.panicSourceX) ** 2 + (npc.y - npc.panicSourceY) ** 2 >= (DRIVEN_OFF_TILES * TILE_SIZE_FIXED) ** 2 ? npc.panicSource : null;
}
