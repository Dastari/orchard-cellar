import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, villageBoards, villageWorkKey } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { giveToVillage, raiseVillageWorks, villageThanksRows } from './village-gifts.js';

const registry = bootstrapContentRegistry(), board = villageBoards(registry)[0]!, { gifts, thanks } = board.fields, cost = BigInt(gifts[0]!.costBronze);
const person = (number: bigint) => new Identity((0xc200n << 240n) + number), ann = person(1n), ben = person(2n), world_ = person(99n);
type Row = Record<string, unknown>;
const same = (left: unknown, right: unknown) => left instanceof Identity ? right instanceof Identity && left.isEqual(right) : left === right;
function table(key: string, rows: Row[] = []) {
  return { rows, iter: () => [...rows], insert: (row: Row) => { rows.push(row); return row; },
    [key]: { find: (id: unknown) => rows.find((row) => same(row[key], id)) ?? null, update: (row: Row) => { rows[rows.findIndex((old) => same(old[key], row[key]))] = row; return row; } } };
}
function village() {
  const tables = { village_work: table('id'), village_gift: table('account'), world_placeable: table('id'), account_active_character: table('account'),
    player_public: table('identity', [{ identity: ann, displayName: 'Ann' }, { identity: ben, displayName: 'Ben' }]) };
  const ctx = { db: tables, databaseIdentity: world_, timestamp: { microsSinceUnixEpoch: 5n } } as unknown as WorldReducerContext;
  const give = (account: Identity, amountBronze: bigint, change: Row = {}) => giveToVillage(ctx, registry, { account, board: board.id, amountBronze, balanceBronze: 1n << 50n,
    place: { spaceId: 0, tileX: board.fields.tileX, tileY: board.fields.tileY + 1 }, ...change }, (code) => { throw new Error(code); });
  return { tables, ctx, give };
}

describe('gifts in the world', () => {
  it('add up for everybody and for each account', () => {
    const { tables, give } = village();
    expect(give(ann, 1_000n)).toBe((1n << 50n) - 1_000n); give(ben, 2_000n); give(ann, 500n);
    expect(tables.village_work.rows).toEqual([{ id: villageWorkKey(board, gifts[0]!), givenBronze: 3_500n, doneMicros: undefined, standing: false }]);
    expect(tables.village_gift.rows.map(({ totalBronze }) => totalBronze)).toEqual([1_500n, 2_000n]);
  });
  it('are given at the board, by somebody who has the coins; else nothing changes', () => {
    const { tables, give } = village();
    expect(() => give(ann, 1_000n, { place: { spaceId: 0, tileX: board.fields.tileX, tileY: board.fields.tileY + board.fields.reachTiles + 1 } })).toThrow('board_out_of_reach');
    expect(() => give(ann, 1_000n, { place: { spaceId: 3, tileX: board.fields.tileX, tileY: board.fields.tileY } })).toThrow('board_out_of_reach');
    expect(() => give(ann, 1_000n, { board: 'balance:nothing' })).toThrow('board_out_of_reach');
    expect(() => give(ann, 1_000n, { balanceBronze: 999n })).toThrow('insufficient_funds');
    expect([tables.village_work.rows, tables.village_gift.rows]).toEqual([[], []]);
  });
  it('put up what is paid once, for good, and only when its place is free', () => {
    const { tables, ctx, give } = village(), [first] = gifts;
    give(ann, cost - 1_000n); raiseVillageWorks(ctx, registry, () => true); expect(tables.world_placeable.rows).toEqual([]);
    give(ben, 1_000n); raiseVillageWorks(ctx, registry, (_space, tileX) => tileX !== first!.things[0]!.tileX); expect(tables.world_placeable.rows).toEqual([]);
    // Whoever writes to the givers hears of it once.
    const heard: string[] = [], stands = ({ name }: { readonly name: string }) => { heard.push(name); };
    raiseVillageWorks(ctx, registry, () => true, stands); raiseVillageWorks(ctx, registry, () => true, stands); expect(heard).toEqual([first!.name]);
    expect(tables.world_placeable.rows.map(({ definitionId, tileX, tileY, spaceId }) => ({ object: definitionId, tileX, tileY, spaceId }))).toEqual(first!.things.map((thing) => ({ ...thing, spaceId: 0 })));
    // Of the world, not of the last giver.
    expect(tables.world_placeable.rows.every(({ placedBy }) => placedBy === world_)).toBe(true);
  });
  it('bring a title that stays, and the first to have it stands first', () => {
    const { tables, ctx, give } = village(), rows = () => villageThanksRows(ctx.db).map(({ name, rank }) => [name, rank]);
    give(ann, 1_000n); expect(rows()).toEqual([]);
    give(ben, BigInt(thanks[0]!.givenBronze)); (ctx.timestamp as unknown as Row)['microsSinceUnixEpoch'] = 9n; give(ann, BigInt(thanks[0]!.givenBronze));
    expect(rows()).toEqual([['Ben', 1], ['Ann', 1]]);
    give(ann, BigInt(thanks[1]!.givenBronze)); expect(rows()).toEqual([['Ann', 2], ['Ben', 1]]);
    // How much somebody gave is nobody else's business.
    expect(Object.keys(villageThanksRows(ctx.db)[0]!).sort()).toEqual(['identity', 'name', 'place', 'rank']);
    tables.village_gift.rows[1] = { ...tables.village_gift.rows[1]!, rank: 4 }; const at = tables.village_gift.rows[1]!['account'] as Identity;
    give(at, 1_000n); expect(tables.village_gift.rows[1]!['rank']).toBe(4);
  });
});
