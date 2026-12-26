import { table, t } from 'spacetimedb/server';
import { localStanding, realDay, standingRules, standingWord, type ContentRegistry, type LocalDeed } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

export const local_standing = table({ name: 'local_standing' }, {
  identity: t.identity().primaryKey(),
  entries: t.array(t.object('PlaceMemory', { holder: t.string(), day: t.u32(), earned: t.u32(), score: t.i32(), last: t.option(t.string()) })),
});

type Identity = Context['sender'];
type Reader = { sender: Identity; db: { local_standing: { identity: Pick<Context['db']['local_standing']['identity'], 'find'> } } };

/** A missing row also serves as the one-time import flag for the old work board. */
function workBefore(ctx: Context, identity: Identity, town: string): number {
  const snapshot = ctx.db.inn_supply.town.find(town)?.snapshot;
  if (!snapshot) return 0;
  const state = JSON.parse(snapshot) as { reputation?: Record<string, number> };
  return state.reputation?.[identity.toHexString()] ?? 0;
}

export function rememberLocal(ctx: Context, registry: ContentRegistry, identity: Identity, deed?: LocalDeed, localHolder?: string): void {
  const before = ctx.db.local_standing.identity.find(identity);
  const day = realDay(ctx.timestamp.microsSinceUnixEpoch);
  if (!deed && before && before.entries.every(entry => entry.day === day)) return;
  const rules = standingRules(registry);
  if (!rules.length) return;
  const entries = rules.map(rule => {
    const old = before?.entries.find(entry => entry.holder === rule.holder);
    const imported = !before && rule.workTown ? { holder: rule.holder, day, earned: 0, score: workBefore(ctx, identity, rule.workTown) } : undefined;
    const next = localStanding(rule, day, old ?? imported, localHolder === undefined || localHolder === rule.holder ? deed : undefined);
    return { ...next, last: next.last };
  });
  for (const old of before?.entries ?? []) if (!entries.some(entry => entry.holder === old.holder)) entries.push(old.day < day ? { ...old, day, earned: 0 } : old);
  if (!before) ctx.db.local_standing.insert({ identity, entries });
  else ctx.db.local_standing.identity.update({ identity, entries });
}

export function ownStandingRows(ctx: Reader, registry: ContentRegistry) {
  const entries = ctx.db.local_standing.identity.find(ctx.sender)?.entries;
  return standingRules(registry).map(rule => {
    const entry = entries?.find(one => one.holder === rule.holder);
    return { holder: rule.holder, word: standingWord(rule, entry?.score ?? 0), last: entry?.last ?? '' };
  });
}
