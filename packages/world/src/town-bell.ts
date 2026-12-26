import { TOWN_ALARM } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Rings the alarm of the town bell for everybody in Willowharbour. This is the one call for it: whoever decides that the watch rings calls it, and may call it
 * as often as they like, since between two alarms there are three minutes. True if it rings now. Only the world calls it, never a player.
 *
 * The line of speech stays until the bell may ring again, so nothing else has to remember when that is. It is spoken by the world itself:
 * everybody can read whose name stands in it, and the bell does not say whom the watch looks for.
 */
export function ringTownAlarm(ctx: Pick<Context, 'db' | 'databaseIdentity'>, tick: bigint): boolean {
  for (const rung of [...ctx.db.world_speech.by_space.filter(TOWN_ALARM.spaceId)]) {
    if (rung.expiresTick > tick) return false;
    ctx.db.world_speech.id.delete(rung.id);
  }
  ctx.db.world_speech.insert({ id: 0n, speaker: ctx.databaseIdentity, speakerNpcId: undefined, speakerDisplayName: '', kind: TOWN_ALARM.speech, body: TOWN_ALARM.words,
    x: 0, y: 0, createdTick: tick, expiresTick: tick + BigInt(TOWN_ALARM.quietTicks), spaceId: TOWN_ALARM.spaceId });
  return true;
}
