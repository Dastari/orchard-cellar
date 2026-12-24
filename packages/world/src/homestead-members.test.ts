import type { Identity } from 'spacetimedb';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { homesteadMembersFor } from './homestead-members.js';

const who = (name: string) => name as unknown as Identity;
const [ann, ben, cat, dan] = ['ann', 'ben', 'cat', 'dan'].map(who) as [Identity, Identity, Identity, Identity];
/** Ann and Ben each have a farm; Ben also builds for Ann, Cat has no farm and works for both, Dan knows nobody. */
const farms = new Map<Identity, number>([[ann, 10001], [ben, 10002]]);
const rows = ([[10001, ben, 'builder'], [10001, cat, 'worker'], [10002, cat, 'guest']] as const).map(([spaceId, guest, role]) => ({ id: `${spaceId}:${guest as unknown as string}`, spaceId, guest, role }));
/** Cat plays a second character. */
const played = (account: Identity) => account === cat ? who('cat the second') : account;
const seenBy = (account: Identity) => homesteadMembersFor(farms.get(account) ?? null, spaceId => rows.filter(row => row.spaceId === spaceId),
  rows.filter(row => row.guest === account), played).map(({ spaceId, guest, role }) => [spaceId, guest, role]);

describe('who sees which roles', () => {
  it('shows an owner the helpers of the farm by the character they play', () => {
    expect(seenBy(ann)).toEqual([[10001, 'ben', 'builder'], [10001, 'cat the second', 'worker']]);
  });
  it('shows a helper with a farm the own helpers and the own role elsewhere, not the other helpers there', () => {
    expect(seenBy(ben)).toEqual([[10002, 'cat the second', 'guest'], [10001, 'ben', 'builder']]);
  });
  it('shows a helper without a farm only the own roles, by account', () => {
    expect(seenBy(cat)).toEqual([[10001, 'cat', 'worker'], [10002, 'cat', 'guest']]);
  });
  it('shows a stranger nothing, and sends no row twice', () => {
    expect(seenBy(dan)).toEqual([]);
    expect(homesteadMembersFor(10001, () => rows.slice(0, 1), rows.slice(0, 1), played)).toHaveLength(1);
  });
  it('is what the view sends, read through the indexes and with its columns as they were', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), start = source.indexOf('export const ownHomesteadMembers ='), view = source.slice(start, source.indexOf('\n);', start));
    expect(view).toContain('t.array(homestead_guest.rowType)');
    expect(view).toContain('homesteadMembersFor(homesteadForOwner(ctx, ctx.sender)?.spaceId ?? null');
    expect(view).toContain('homestead_guest.by_space.filter(spaceId)');
    expect(view).toContain('homestead_guest.by_guest.filter(accountOf(ctx.sender))');
  });
});
