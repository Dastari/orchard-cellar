import { table, t } from 'spacetimedb/server';
import type { ContentRegistry } from '@orchard/sim';
import { drawStream, STREAM_PAPER, streamDrawn, streamMark, streamPart, streamSailed, waterPiece, waterSeen } from '@orchard/sim/sea-chart';
import { seaOf } from '@orchard/sim/sea-streams';
import type { WorldReducerContext as Context } from './index.js';

/**
 * What a character has sailed (wiki Roadmap/Instruments, Sea Chart; rules in packages/sim/src/sea-chart.ts): one row for each square of water and each wind
 * stream. The sea is remembered whether or not they own a chart, so one that is bought later shows it.
 */
export const player_sea_known = table(
  { name: 'player_sea_known', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), spaceId: t.u16(), mark: t.string(), bits: t.u64() },
);
export const ownSeaKnownRow = t.object('OwnSeaKnownRecord', { spaceId: t.u16(), mark: t.string(), bits: t.u64() });

type Identity = Context['sender'];
type Place = { readonly spaceId: number; readonly x: number; readonly y: number };
export interface SeaServices {
  readonly carried: (ctx: Context, identity: Identity) => ReadonlyMap<string, number>;
  readonly spend: (ctx: Context, itemKind: string, quantity: number, identity: Identity) => void;
}
const rowId = (identity: Identity, spaceId: number, mark: string): string => JSON.stringify([identity.toHexString(), spaceId, mark]);
function learn(ctx: Context, identity: Identity, spaceId: number, mark: string, bits: bigint): bigint {
  const id = rowId(identity, spaceId, mark), row = ctx.db.player_sea_known.id.find(id), next = (row?.bits ?? 0n) | bits;
  if (row === null) ctx.db.player_sea_known.insert({ id, identity, spaceId, mark, bits: next });
  else if (next !== row.bits) ctx.db.player_sea_known.id.update({ ...row, bits: next });
  return next;
}

/** A boat came to another tile. Whoever has sailed the whole of a stream draws it as soon as they have ink and parchment, which that uses up. */
export function rememberSea(ctx: Context, services: SeaServices, registry: ContentRegistry, identity: Identity, from: Place, to: Omit<Place, 'spaceId'>): void {
  const { spaceId } = from, sea = seaOf(registry, spaceId);
  if (sea === null) return;
  const before = waterPiece(from), piece = waterPiece(to);
  // The first piece of a voyage counts too, though the boat was already in it.
  if (before[0] !== piece[0] || before[1] !== piece[1] || ctx.db.player_sea_known.id.find(rowId(identity, spaceId, waterSeen(piece)[0]!.mark)) === null) {
    for (const { mark, bits } of waterSeen(piece)) learn(ctx, identity, spaceId, mark, bits);
  }
  const stream = sea.streamAt(to)?.stream;
  if (stream === undefined || stream.printed === true) return;
  const mark = streamMark(stream.id), bits = learn(ctx, identity, spaceId, mark, 1n << BigInt(streamPart(stream, to)));
  if (!streamSailed(bits) || streamDrawn(bits)) return;
  const carried = services.carried(ctx, identity);
  if (STREAM_PAPER.some(([kind, count]) => (carried.get(kind) ?? 0) < count)) return;
  for (const [kind, count] of STREAM_PAPER) services.spend(ctx, kind, count, identity);
  learn(ctx, identity, spaceId, mark, drawStream(bits));
}

export const ownSeaKnownRows = (ctx: Pick<Context, 'db' | 'sender'>): { spaceId: number; mark: string; bits: bigint }[] =>
  [...ctx.db.player_sea_known.by_identity.filter(ctx.sender)].map(({ spaceId, mark, bits }) => ({ spaceId, mark, bits }));
