import { table, t } from 'spacetimedb/server';
import { noiseReach, noiseStands, type LureTurn, type NoiseKind, type PlacedNoise } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** The list of noises: a door, a shout, a hook on a wall. A row stands for a quarter of a second and is gone. Private: nobody is told what others make of it. */
export const world_noise = table({ name: 'world_noise', indexes: [{ accessor: 'by_maker', algorithm: 'btree', columns: ['maker'] }] }, {
  id: t.u64().primaryKey().autoInc(), maker: t.identity(), spaceId: t.u16(), x: t.i32(), y: t.i32(),
  /** In fixed units, as on a dry day. */ reach: t.u32(),
  madeTick: t.u64(),
  /** Something thrown on purpose: 1 draws whoever hears it, 2 only turns the head, 3 gives away where it came from. 0 is any other noise. */
  lure: t.u8().default(0), fromX: t.i32().default(0), fromY: t.i32().default(0),
  /** Heard at the chest even when the one striking is outside the camp. */ wildLock: t.bool().default(false),
});
export interface StandingNoise extends PlacedNoise { readonly madeTick: bigint; readonly wildLock: boolean; readonly maker: Context['sender']; readonly lure: number; readonly fromX: number; readonly fromY: number }
type Db = Pick<Context['db'], 'world_noise'>;

/** Somebody makes a noise at a place. The same one again only lasts longer, so nobody can fill the list with one door. */
export function makeNoise(db: Db, maker: Context['sender'], place: { readonly spaceId: number; readonly x: number; readonly y: number }, kind: NoiseKind, tick: bigint): void {
  makeNoiseOf(db, maker, place, noiseReach(kind), tick);
}
/** The same for a noise whose reach stands in the content. */
export function makeNoiseOf(db: Db, maker: Context['sender'], place: { readonly spaceId: number; readonly x: number; readonly y: number }, reach: number, tick: bigint, wildLock = false): void {
  const { spaceId } = place, x = Math.round(place.x), y = Math.round(place.y);
  for (const row of db.world_noise.by_maker.filter(maker)) if (row.lure === 0 && row.wildLock === wildLock && row.spaceId === spaceId && row.x === x && row.y === y) {
    db.world_noise.id.update({ ...row, reach: Math.max(reach, row.reach), madeTick: tick });
    return;
  }
  db.world_noise.insert({ id: 0n, maker, spaceId, x, y, reach, madeTick: tick, wildLock, lure: 0, fromX: x, fromY: y });
}
/** Something thrown lands with a clack. */
export function makeLureNoise(db: Db, noise: { readonly maker: Context['sender']; readonly spaceId: number; readonly x: number; readonly y: number; readonly reach: number; readonly fromX: number; readonly fromY: number }, turn: LureTurn, tick: bigint): void {
  const { maker, spaceId, x, y, reach, fromX, fromY } = noise;
  db.world_noise.insert({ id: 0n, maker, spaceId, x, y, reach, madeTick: tick, wildLock: false, lure: turn, fromX, fromY });
}
/** The noises of this tick. Those that are over leave the list. */
export function noisesNow(db: Db, tick: bigint): readonly StandingNoise[] {
  const standing: StandingNoise[] = [];
  for (const row of [...db.world_noise.iter()]) if (noiseStands(row.madeTick, tick)) standing.push(row); else if (tick > row.madeTick) db.world_noise.id.delete(row.id);
  return standing;
}
