import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseBalanceDefinition } from './content/definitions.js';
import { itemFitsParcel, planParcel } from './parcels.js';
import { villageBoards } from './village-board.js';

const registry = bootstrapContentRegistry(), board = villageBoards(registry)[0]!, post = board.fields.post!;
const plan = (change: Partial<Parameters<typeof planParcel>[0]> = {}) => planParcel({ post, friends: true, waiting: 0, balanceBronze: 5_000n, nowMicros: 7n, ...change });

describe('parcels', () => {
  it('cost their postage and need their minutes', () => {
    expect(plan()).toEqual({ ok: true, nextBalanceBronze: 5_000n - BigInt(post.postageBronze), arrivesMicros: 7n + BigInt(post.travelMinutes) * 60_000_000n });
    expect(plan({ balanceBronze: BigInt(post.postageBronze) })).toMatchObject({ ok: true, nextBalanceBronze: 0n });
  });
  it('go to friends only, and nobody fills the post with them', () => {
    expect(plan({ friends: false })).toEqual({ ok: false, code: 'parcel_only_to_friends' });
    expect(plan({ waiting: post.mostWaiting - 1 })).toMatchObject({ ok: true });
    expect(plan({ waiting: post.mostWaiting })).toEqual({ ok: false, code: 'parcels_most_waiting' });
    expect(plan({ balanceBronze: BigInt(post.postageBronze) - 1n })).toEqual({ ok: false, code: 'insufficient_funds' });
  });
  it('hold what may change hands, and nothing else', () => {
    expect(['leek', 'iron_bar', 'wood'].map((kind) => itemFitsParcel(registry, kind))).toEqual([true, true, true]);
    const tagged = (tag: string) => [...registry.items.values()].find((item) => item.retired !== true && item.tags.includes(tag))?.id.slice('item:'.length);
    for (const tag of ['item.quest_unique', 'spell.chapter']) { const kind = tagged(tag); if (kind !== undefined) expect([tag, itemFitsParcel(registry, kind)]).toEqual([tag, false]); }
    for (const tag of ['container.backpack', 'magic.marked_stone']) { const kind = tagged(tag); expect(kind).toBeDefined(); expect([tag, itemFitsParcel(registry, kind!)]).toEqual([tag, false]); }
    expect(itemFitsParcel(registry, 'no_such_thing')).toBe(false);
  });
  it('have numbers that make sense, and a board may do without them', () => {
    const parse = (value: unknown) => parseBalanceDefinition({ ...board, fields: { ...board.fields, post: value } });
    expect(() => parse(post)).not.toThrow(); expect(() => parse(undefined)).not.toThrow();
    for (const wrong of [{ ...post, postageBronze: -1 }, { ...post, mostWaiting: 0 }, { ...post, travelMinutes: 1.5 }, { ...post, more: 1 }, 5]) expect(() => parse(wrong)).toThrow();
  });
});
