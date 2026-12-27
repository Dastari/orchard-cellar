import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { feedBed, offerTonic, tonicExtra } from './alchemy-goods.js';

describe('the goods of the farm', () => {
  it('gives one extra on three actual gatherings, once in a rolling day per animal', () => {
    const rows = new Map<bigint, { npcId: bigint; left: number; nextMicros: bigint }>();
    const save = (value: NonNullable<ReturnType<typeof rows.get>>) => rows.set(value.npcId, value);
    const timestamp = { microsSinceUnixEpoch: 10n };
    const ctx = { timestamp, db: { animal_tonic: { npcId: { find: (id: bigint) => rows.get(id) ?? null, update: save }, insert: save } } } as unknown as WorldReducerContext;
    offerTonic(ctx, 1n);
    expect(tonicExtra(ctx, 2n)).toBe(0);
    expect([1, 2, 3, 4].map(() => tonicExtra(ctx, 1n))).toEqual([1, 1, 1, 0]);
    timestamp.microsSinceUnixEpoch += 86_399_999_999n;
    expect(() => offerTonic(ctx, 1n)).toThrow('tonic_already_given');
    timestamp.microsSinceUnixEpoch++;
    offerTonic(ctx, 1n);
    expect(tonicExtra(ctx, 1n)).toBe(1);
    timestamp.microsSinceUnixEpoch += 86_400_000_000n;
    expect(() => offerTonic(ctx, 1n)).toThrow('tonic_already_given');
  });
  it('checks each tile separately and keeps the flask when the bed is empty', () => {
    const update = vi.fn();
    const ctx = { db: { world_crop: { id: { update } }, world_resource: { by_chunk: { filter: () => [] } } } } as unknown as WorldReducerContext;
    const feed = (empty: boolean) => feedBed(ctx, bootstrapContentRegistry(), 7, 10, 10, 100n, {
      chunk: () => 0, canFeedTree: () => false, crop(x, y) {
        if (empty) throw new Error('not_tilled');
        if (x === 9) throw new Error('homestead_owner_required');
        if (x === 11 && y === 11) throw new Error('crop_already_mature');
        return { x, y } as never;
      },
    });
    feed(false);
    expect(update).toHaveBeenCalledTimes(5);
    expect(() => feed(true)).toThrow('nothing_to_feed');
  });
});
