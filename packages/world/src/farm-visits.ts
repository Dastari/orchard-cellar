import { SenderError, table, t } from 'spacetimedb/server';
import type { ContentRegistry } from '@orchard/sim/content/registry';
import { answered, farmDoorState, farmVisitRules, farmWay, knocked, knockRefusal, mayComeIn, type FarmAnswer, type FarmWay } from '@orchard/sim/farm-visits';
import { accountOf } from './account-characters.js';
import type { WorldReducerContext as Context } from './index.js';

/** Who knocks at which farm, and who has been let in for a while (`farm-visits.ts` of the sim). Private: it says where somebody
 * wanted to go. The owner sees the rows of the farm and everybody their own, through `own_farm_visits`. */
export const farm_visit = table(
  { name: 'farm_visit', indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }, { accessor: 'by_account', algorithm: 'btree', columns: ['account'] }] },
  { id: t.string().primaryKey(), spaceId: t.u16(), account: t.identity(), name: t.string(), state: t.string(), untilTick: t.u64() },
);
type Identity = Context['sender'];
type Home = NonNullable<ReturnType<Context['db']['homestead']['spaceId']['find']>>;
const visitId = (spaceId: number, account: Identity): string => `${spaceId}:${account.toHexString()}`;
const tickNow = (ctx: Pick<Context, 'db'>): bigint => ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
const visitOf = (ctx: Pick<Context, 'db'>, home: Home, identity: Identity) => ctx.db.farm_visit.id.find(visitId(home.spaceId, accountOf(identity)));

/** `belongs`: the land rules let this role onto a closed farm. */
export const mayEnterFarm = (ctx: Context, home: Home, identity: Identity, role: string | null, belongs: boolean): boolean =>
  mayComeIn(farmWay(home), role, belongs, visitOf(ctx, home, identity), tickNow(ctx));

/** Somebody at the gate of a farm that is closed to them asks to come in. */
export function knockAtFarm(ctx: Context, registry: ContentRegistry, home: Home, name: string, ownerHears: boolean): void {
  const rules = farmVisitRules(registry), tick = tickNow(ctx), account = accountOf(ctx.sender), before = visitOf(ctx, home, ctx.sender);
  const refusal = knockRefusal(rules, before, ownerHears, tick);
  if (refusal !== null || rules === null) throw new SenderError(refusal ?? 'homestead_private');
  // Every knock sweeps away what has run out, so nothing is kept of old visits.
  for (const old of [...ctx.db.farm_visit.by_space.filter(home.spaceId)]) if (tick >= old.untilTick) ctx.db.farm_visit.id.delete(old.id);
  ctx.db.farm_visit.insert({ id: visitId(home.spaceId, account), spaceId: home.spaceId, account, name, ...knocked(rules, tick) });
}
/** The owner answers somebody who knocked, or sends a visitor of today away again. Answers whether there was anybody. */
export function answerVisitor(ctx: Context, registry: ContentRegistry, home: Home, visitor: Identity, answer: FarmAnswer): void {
  const rules = farmVisitRules(registry), row = visitOf(ctx, home, visitor), tick = tickNow(ctx);
  if (rules === null || row === null || tick >= row.untilTick) throw new SenderError('farm_visitor_gone');
  ctx.db.farm_visit.id.update({ ...row, ...answered(rules, answer, tick) });
}
export const forgetVisit = (ctx: Context, home: Home, visitor: Identity): void => { ctx.db.farm_visit.id.delete(visitId(home.spaceId, accountOf(visitor))); };
export const chooseFarmWay = (ctx: Context, home: Home, way: FarmWay): void => { ctx.db.homestead.spaceId.update({ ...home, ...farmDoorState(way) }); };

/** The rows of the farms of this account, and its own rows on the farms of others. */
export function ownFarmVisitRows(ctx: Pick<Context, 'db' | 'sender'>) {
  const account = accountOf(ctx.sender);
  return [...[...ctx.db.homestead.by_owner.filter(account)].flatMap(({ spaceId }) => [...ctx.db.farm_visit.by_space.filter(spaceId)]), ...ctx.db.farm_visit.by_account.filter(account)];
}
