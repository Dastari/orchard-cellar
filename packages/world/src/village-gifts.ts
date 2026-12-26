import { besideBoard, planVillageGift, SURVIVAL_CHUNK_TILES, villageBoards, villageWorkByKey, type ContentRegistry } from '@orchard/sim';
import { playedCharacter } from './account-characters.js';
import type { WorldReducerContext } from './index.js';

/** Gifts to a village: what the world stores about them, and how a wish that is paid comes to stand there. The rules
 * are in `@orchard/sim` (`village-gifts.ts`), wishes, prices and titles in the content row of the notice board. */

type Identity = WorldReducerContext['sender'];
type Db = WorldReducerContext['db'];

/** Takes a gift. The caller has checked who gives, and takes the coins: it gets the new purse. Throws the reason when it cannot be. */
export function giveToVillage(ctx: Pick<WorldReducerContext, 'db' | 'timestamp'>, registry: ContentRegistry, input: {
  readonly account: Identity; readonly board: string; readonly amountBronze: bigint; readonly balanceBronze: bigint;
  readonly place: { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
}, refuse: (code: string) => never): bigint {
  const board = villageBoards(registry).find(({ id }) => id === input.board);
  if (board === undefined || registry.spaces.get(board.fields.space)?.spaceId !== input.place.spaceId || !besideBoard(board, input.place)) return refuse('board_out_of_reach');
  const nowMicros = ctx.timestamp.microsSinceUnixEpoch, before = ctx.db.village_gift.account.find(input.account);
  const plan = planVillageGift({ board, works: [...ctx.db.village_work.iter()], nowMicros, amountBronze: input.amountBronze, balanceBronze: input.balanceBronze, givenBefore: before?.totalBronze ?? 0n });
  if (!plan.ok) return refuse(plan.code);
  for (const work of plan.works) {
    if (ctx.db.village_work.id.find(work.id) === null) ctx.db.village_work.insert({ ...work, standing: false });
    else ctx.db.village_work.id.update({ ...work, standing: false });
  }
  // A title once given stays, also when the content asks more for it later.
  const rank = Math.max(before?.rank ?? 0, plan.rank);
  const row = { account: input.account, totalBronze: plan.totalBronze, rank, rankMicros: before !== null && before.rank === rank ? before.rankMicros : nowMicros };
  if (before === null) ctx.db.village_gift.insert(row); else ctx.db.village_gift.account.update(row);
  return plan.nextBalanceBronze;
}

/** Puts up what is paid, once, when nothing and nobody is in the way. The world owns it, like the street lamps, so nobody can take it. */
export function raiseVillageWorks(ctx: Pick<WorldReducerContext, 'db' | 'databaseIdentity'>, registry: ContentRegistry, free: (spaceId: number, tileX: number, tileY: number) => boolean, stands?: (gift: { readonly name: string }) => void): void {
  for (const work of ctx.db.village_work.iter()) {
    if (work.standing || work.doneMicros === undefined) continue;
    const found = villageWorkByKey(registry, work.id), spaceId = found === null ? undefined : registry.spaces.get(found.board.fields.space)?.spaceId;
    if (found === null || spaceId === undefined || !found.gift.things.every(({ tileX, tileY }) => free(spaceId, tileX, tileY))) continue;
    for (const { object, tileX, tileY } of found.gift.things) ctx.db.world_placeable.insert({
      id: 0n, kind: object.slice('object:'.length), tileX, tileY, chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES), spaceId,
      placedBy: ctx.databaseIdentity, facing: 'down', open: false, lit: true, carriedBy: undefined, smeltStartTick: undefined, barrelSealedTick: undefined, barrelSealedBy: undefined,
      cookStartTick: undefined, cookStartedBy: undefined, cookInputKind: undefined, processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined,
      definitionId: object, stateJson: '{}',
    });
    ctx.db.village_work.id.update({ ...work, standing: true });
    stands?.(found.gift);
  }
}

/** Everybody with a title, the highest first and among equals who had it first, by the character they play. How much each gave stays between them and the village. */
export function villageThanksRows(db: Db) {
  return [...db.village_gift.iter()].filter(({ rank }) => rank > 0)
    .sort((left, right) => right.rank - left.rank || (left.rankMicros < right.rankMicros ? -1 : left.rankMicros > right.rankMicros ? 1 : 0))
    .flatMap(({ account, rank }, place) => {
      const identity = playedCharacter(db, account), known = db.player_public.identity.find(identity);
      return known === null ? [] : [{ identity, name: known.displayName, rank, place }];
    });
}
