import { table, t } from 'spacetimedb/server';
import { noiseReach, noiseStands, type NoiseKind, type PlacedNoise } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** The list of noises: a door, a shout, a hook on a wall. A row stands for a quarter of a second and is gone. Private: nobody is told what others make of it. */
export const world_noise = table({ name: 'world_noise', indexes: [{ accessor: 'by_maker', algorithm: 'btree', columns: ['maker'] }] }, {
  id: t.u64().primaryKey().autoInc(), maker: t.identity(), spaceId: t.u16(), x: t.i32(), y: t.i32(),
  /** In fixed units, as on a dry day. */ reach: t.u32(),
  madeTick: t.u64(),
});
export interface StandingNoise extends PlacedNoise { readonly maker: Context['sender']; readonly madeTick: bigint }
type Db = Pick<Context['db'], 'world_noise'>;

/** Somebody makes a noise at a place. The same one again only lasts longer, so nobody can fill the list with one door. */
export function makeNoise(db: Db, maker: Context['sender'], place: { readonly spaceId: number; readonly x: number; readonly y: number }, kind: NoiseKind, tick: bigint): void {
  const { spaceId } = place, x = Math.round(place.x), y = Math.round(place.y), reach = noiseReach(kind);
  for (const row of db.world_noise.by_maker.filter(maker)) if (row.spaceId === spaceId && row.x === x && row.y === y) {
    db.world_noise.id.update({ ...row, reach: Math.max(reach, row.reach), madeTick: tick });
    return;
  }
  db.world_noise.insert({ id: 0n, maker, spaceId, x, y, reach, madeTick: tick });
}
/** The noises of this tick. Those that are over leave the list. */
export function noisesNow(db: Db, tick: bigint): readonly StandingNoise[] {
  const standing: StandingNoise[] = [];
  for (const row of [...db.world_noise.iter()]) if (noiseStands(row.madeTick, tick)) standing.push(row); else if (tick > row.madeTick) db.world_noise.id.delete(row.id);
  return standing;
}
