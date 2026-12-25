import { restedAfter, restedNumbers, spendRest, type ContentRegistry } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import type { WorldReducerContext } from './index.js';

/** The rest of a character who was away (`rested.ts` in `@orchard/sim`). A character without a row has none. */

type Database = Pick<WorldReducerContext['db'], 'player_rest' | 'player_skill_track'>;

/** The last connection of a character is gone: from now on it rests. Who only stands still in the world does not. */
export function goAway(db: Pick<Database, 'player_rest'>, identity: Identity, nowMicros: bigint): void {
  const row = db.player_rest.identity.find(identity);
  if (row === null) db.player_rest.insert({ identity, extraLeft: 0n, awaySinceMicros: nowMicros });
  else if (row.awaySinceMicros === 0n) db.player_rest.identity.update({ ...row, awaySinceMicros: nowMicros });
}

/** A character enters the world. Who left before there was any rest has no row; for them counts when they last did something. */
export function comeBackRested(db: Database, registry: ContentRegistry, identity: Identity, nowMicros: bigint,
  profile: { readonly online: boolean; readonly lastActiveAtMicros: bigint }): void {
  const row = db.player_rest.identity.find(identity), since = row !== null ? row.awaySinceMicros : profile.online ? 0n : profile.lastActiveAtMicros;
  if (since === 0n) return;
  const all = [...db.player_skill_track.by_identity.filter(identity)].reduce((sum, { experience }) => sum + experience, 0n);
  const next = { identity, extraLeft: restedAfter(restedNumbers(registry), row?.extraLeft ?? 0n, all, nowMicros - since), awaySinceMicros: 0n };
  if (row === null) db.player_rest.insert(next); else db.player_rest.identity.update(next);
}

/** What a piece of experience is worth for somebody who may be rested. */
export function withRest(db: Pick<Database, 'player_rest'>, registry: ContentRegistry, identity: Identity, amount: bigint): bigint {
  const row = db.player_rest.identity.find(identity); if (row === null || row.extraLeft <= 0n) return amount;
  const { extra, left } = spendRest(restedNumbers(registry), row.extraLeft, amount);
  if (left !== row.extraLeft) db.player_rest.identity.update({ ...row, extraLeft: left });
  return amount + extra;
}
