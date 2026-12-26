import { describe, expect, it, vi } from 'vitest';
import { mailFields, TILE_SIZE_FIXED, villageBoards } from '@orchard/sim';
import { ownParcelRows } from './parcels.js';
import type { MemoryTable } from './memory-table.fixture.js';
import { alice, bob, registry, storageWorld, type Who } from './storage-world.fixture.js';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

// The real reducers of index.ts, over tables in memory.
const board = villageBoards(registry)[0]!, post = board.fields.post!, THERE = 1n + BigInt(post.travelMinutes) * 60_000_000n;
const byIdentity = (table: unknown) => (table as { readonly identity: MemoryTable['id'] }).identity;
function village() {
  const w = storageWorld(), stand = (who: Who, tileX = board.fields.tileX, tileY = board.fields.tileY + 1) => (
    byIdentity(w.db.player_position).update({ ...byIdentity(w.db.player_position).find(who)!, x: tileX * TILE_SIZE_FIXED + 5, y: tileY * TILE_SIZE_FIXED + 5 }));
  for (const [who, displayName] of [[alice, 'Alice'], [bob, 'Bob']] as const) {
    stand(who); w.db.player_wallet.insert({ identity: who, balanceBronze: 1_000n }); byIdentity(w.db.player_public).update({ ...byIdentity(w.db.player_public).find(who)!, displayName });
  }
  w.db.player_friend.insert({ id: 1n, asker: bob, asked: alice, sinceMicros: 1n });
  w.give(alice, 'hotbar', 2, { itemKind: 'leek', quantity: 24 });
  const send = (change: object = {}) => w.call(alice, 'sendParcel', { board: board.id, friend: bob, inventoryContainer: 'hotbar', inventoryIndex: 2, itemKind: 'leek', quantity: 24, express: false, ...change });
  const take = (who: Who, id: unknown = w.db.parcel.all()[0]!['id'], change: object = {}) => w.call(who, 'takeParcel', { board: board.id, id, ...change });
  const purse = (who: Who) => byIdentity(w.db.player_wallet).find(who)!['balanceBronze'];
  /** The clock of the fixture stands still at 1: a parcel arrives by being sent long ago. */
  const arrive = () => { for (const row of w.db.parcel.all()) w.db.parcel.id.update({ ...row, arrivesMicros: 1n }); };
  return { w, stand, send, take, purse, arrive };
}

describe('the post at the notice board', () => {
  it('keeps the recipe on a drawing collected by the recipient or taken back by the sender', () => {
    for (const taker of [bob, alice]) {
      const { w, send, take, arrive } = village(), itemKind = 'drawing_uncommon', label = 'recipe:travellers_pack';
      w.give(alice, 'hotbar', 0, { itemKind, quantity: 1, label });
      send({ inventoryIndex: 0, itemKind, quantity: 1 });
      expect(ownParcelRows(w.db as never, bob as never)).toMatchObject([{ itemKind, label }]);
      arrive(); take(taker);
      expect(w.db.player_container_cell.all().filter(cell => cell['itemKind'] === itemKind)).toMatchObject([{ identity: taker, label, quantity: 1 }]);
    }
  });
  it('takes a stack from one bag to the other, for its postage', () => {
    const { w, send, take, purse, arrive } = village(), before = w.goods(); send();
    expect(w.db.parcel.all()).toMatchObject([{ itemKind: 'leek', quantity: 24, sentMicros: 1n, arrivesMicros: THERE }]);
    expect([w.goods(), purse(alice), purse(bob)]).toEqual([before, 1_000n - BigInt(post.postageBronze), 1_000n]);
    expect(() => take(bob)).toThrow('parcel_on_the_way'); arrive(); take(bob);
    expect([w.db.parcel.all(), w.goods()]).toEqual([[], before]);
    expect(w.db.player_container_cell.all().filter((cell) => cell['itemKind'] === 'leek').map((cell) => (cell['identity'] as Who).toHexString())).toEqual([bob.toHexString()]);
  });
  it('keeps the stars of the goods on the way there and on the way back', () => {
    for (const taker of [bob, alice]) {
      const { w, send, take, arrive } = village(), cells = w.db.player_container_cell;
      cells.id.update({ ...cells.all().find((cell) => cell['itemKind'] === 'leek')!, label: '4' });
      send(); expect(w.db.parcel.all()).toMatchObject([{ itemKind: 'leek', label: '4' }]); expect(ownParcelRows(w.db as never, bob as never)).toMatchObject([{ label: '4' }]);
      arrive(); take(taker);
      expect(w.db.player_container_cell.all().filter((cell) => cell['itemKind'] === 'leek')).toMatchObject([{ quantity: 24, label: '4' }]);
    }
  });
  it('gives a parcel back to who sent it until the other has it, and to nobody else', () => {
    const { w, send, take, purse } = village(), before = w.goods(); send(); const id = w.db.parcel.all()[0]!['id'];
    take(alice); expect([w.db.parcel.all(), w.goods()]).toEqual([[], before]);
    // The postage is spent, and there is nothing left to take.
    expect(purse(alice)).toBe(1_000n - BigInt(post.postageBronze)); expect(() => take(alice, id)).toThrow('parcel_not_found'); expect(() => take(bob, id)).toThrow('parcel_not_found');
    w.db.parcel.insert({ id: 77n, sender: { toHexString: () => 'c3', isEqual: () => false }, recipient: { toHexString: () => 'd4', isEqual: () => false }, itemKind: 'wood', quantity: 1, durability: 0, lit: true, arrivesMicros: 0n });
    expect(() => take(bob, 77n)).toThrow('parcel_not_found');
  });
  it('changes nothing when it says no', () => {
    const { w, send, take, stand, purse, arrive } = village(), before = w.goods();
    const no = (run: () => unknown, code: string) => { expect(run).toThrow(code); expect([w.goods(), w.db.parcel.all().length, purse(alice)]).toEqual([before, 0, 1_000n]); };
    no(() => send({ quantity: 23 }), 'trade_item_unavailable'); no(() => send({ itemKind: 'wood' }), 'trade_item_unavailable'); no(() => send({ inventoryIndex: 3 }), 'trade_item_unavailable');
    no(() => send({ inventoryContainer: 'equipment' }), 'trade_slot_inaccessible'); no(() => send({ friend: alice }), 'parcel_only_to_friends'); no(() => send({ board: 'balance:nothing' }), 'board_out_of_reach');
    stand(alice, board.fields.tileX, board.fields.tileY + board.fields.reachTiles + 1); no(send, 'board_out_of_reach'); stand(alice);
    w.db.player_friend.id.update({ ...w.db.player_friend.all()[0]!, sinceMicros: undefined }); no(send, 'parcel_only_to_friends');
    w.db.player_friend.id.update({ ...w.db.player_friend.all()[0]!, sinceMicros: 1n });
    // A full bag: the parcel waits.
    send(); arrive(); const after = w.goods();
    for (const container of ['hotbar', 'backpack'] as const) for (let index = 0; index < 60; index += 1) w.give(bob, container, index, { itemKind: 'wood', quantity: 1, durability: index });
    const full = w.goods(); expect(() => take(bob)).toThrow('parcel_no_room'); expect(w.goods()).toEqual(full); expect(full.length).toBeGreaterThan(after.length); expect(w.db.parcel.all()).toHaveLength(1);
  });
  it('goes by express for a good deal more, and is there sooner', () => {
    const { w, send, purse } = village(), mail = mailFields(registry)!, price = BigInt(post.postageBronze + mail.expressBronze); send({ express: true });
    expect(w.db.parcel.all()).toMatchObject([{ arrivesMicros: 1n + BigInt(mail.expressMinutes) * 60_000_000n }]); expect(purse(alice)).toBe(1_000n - price);
    const poor = village(), wallet = byIdentity(poor.w.db.player_wallet); wallet.update({ ...wallet.find(alice)!, balanceBronze: price - 1n });
    expect(() => poor.send({ express: true })).toThrow('insufficient_funds'); expect(poor.w.db.parcel.all()).toEqual([]); poor.send(); expect(poor.w.db.parcel.all()).toHaveLength(1);
  });
  it('goes in at a post box and comes out at any mailbox', () => {
    const { w, send, take, arrive } = village(), { tileX, tileY } = board.fields; w.placed(501n, 'village_post_box', { tileX, tileY }); w.placed(502n, 'mailbox_red', { tileX, tileY });
    expect(() => send({ board: 'mailbox:502' })).toThrow('parcel_only_at_post'); send({ board: 'mailbox:501' }); arrive();
    take(bob, undefined, { board: 'mailbox:502' }); expect(w.db.parcel.all()).toEqual([]);
    for (const wrong of ['mailbox:40', 'mailbox:77', 'mailbox:x', 'mailbox:99999999999999999999']) expect(() => take(bob, 1n, { board: wrong }), wrong).toThrow('mailbox_out_of_reach');
  });
  it('takes no filled bag and nothing that may not change hands', () => {
    const { w, send } = village(); w.give(alice, 'hotbar', 0, w.filled('quiver_hunter', 1n, [{ itemKind: 'arrow', quantity: 20 }]));
    expect(() => send({ inventoryIndex: 0, itemKind: 'quiver_hunter', quantity: 1 })).toThrow('container_not_empty');
    const pack = [...registry.items.values()].find((item) => item.retired !== true && item.tags.includes('container.backpack'))!.id.slice('item:'.length); w.give(alice, 'hotbar', 1, { itemKind: pack });
    expect(() => send({ inventoryIndex: 1, itemKind: pack, quantity: 1 })).toThrow('item_not_tradeable'); expect(w.db.parcel.all()).toEqual([]);
  });
  it('shows both sides their own parcels, and nobody else any', () => {
    const { w, send } = village(); send(); const seen = (who: Who) => ownParcelRows(w.db as never, who as never).map(({ incoming, name, itemKind, quantity }) => ({ incoming, name, itemKind, quantity }));
    expect(seen(alice)).toEqual([{ incoming: false, name: 'Bob', itemKind: 'leek', quantity: 24 }]); expect(seen(bob)).toEqual([{ incoming: true, name: 'Alice', itemKind: 'leek', quantity: 24 }]);
    expect(seen({ toHexString: () => 'c3', isEqual: () => false } as never)).toEqual([]);
  });
});
