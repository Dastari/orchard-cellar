import { townKey } from '@orchard/sim/living/towns';
import type { WorldReducerContext } from './index.js';
import { publicPlayerDialogueCue } from './resident-projection.js';
import {
  recordPlayerDialogueEvent,
  residentDialogueCue,
  type PlayerDialogueEvent,
  type RoutineStateLike,
} from './resident-social.js';

type WithoutActor<T> = T extends PlayerDialogueEvent ? Omit<T, 'playerId' | 'tick'> : never;

/** Called only after the interaction or transaction has been admitted. The
 * scheduler owns migration and creation. Never create a routine for a merchant. */
export function rememberInteraction(
  ctx: WorldReducerContext,
  calendar: bigint,
  event: WithoutActor<PlayerDialogueEvent>,
): string {
  const { npcId } = event;
  const routines = ctx.db.town_routine.key;
  const find = (town: string) => routines.find(townKey(town, 'resident', String(npcId)));
  let row = find('willowharbour');
  if (!row) {
    const additional = ctx.db.active_town.slot.find(0);
    if (additional?.enabled) row = find(additional.town);
  }
  if (!row || row.npcId !== npcId) return '';

  const state = JSON.parse(row.state) as RoutineStateLike;
  const playerId = ctx.sender.toHexString();
  // Speak from the memory before this conversation. Opening the panel must
  // neither invent a previous meeting nor obscure a completed delivery.
  let line = '';
  if (event.kind === 'dialogue_open') {
    const cue = publicPlayerDialogueCue(residentDialogueCue(state, { playerId }));
    line = cue.memoryCue ?? cue.greeting;
  }
  const result = recordPlayerDialogueEvent(state, {
    ...event,
    playerId,
    tick: Number(calendar),
  });
  if (result.recorded) routines.update({ ...row, state: JSON.stringify(state) });
  return line;
}
