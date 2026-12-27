import { isTableFood, oneHelping, realDay, townGood } from '@orchard/sim';
import { SenderError } from 'spacetimedb/server';
import type { WorldReducerContext as Context } from './index.js';
import { noteDeed } from './known-crimes.js';
import { forgetOldDays, handsBefore, nowOf, putUnderCoat, tickOf, type TownServices } from './town-law.js';

/**
 * Somebody steps up to a table and eats, or takes it along. Everybody has a copy of each piece for themselves, once a real day. A laid table gives one
 * piece a day of all that is on it. Anything else belongs to somebody: whoever sees it in the next moment says so, and if nobody does, nothing has happened.
 */
export function takeTableFood(ctx: Context, services: TownServices, id: string, eat: boolean): void {
  const { law, good } = handsBefore(ctx, services, rules => {
    const one = townGood(rules, id);
    return one !== null && isTableFood(services.registry(ctx), one) ? one : null;
  }, true);
  const day = realDay(nowOf(ctx)), had = new Set([...ctx.db.town_taken.by_identity.filter(ctx.sender)].filter(row => row.day === day).map(row => row.good));
  if (had.has(id)) throw new SenderError('town_taken_today');
  if (oneHelping(law, good).some(one => had.has(one.id))) throw new SenderError('town_table_once');
  const kind = good.item.slice('item:'.length);
  if (eat) services.eat(ctx, kind);
  else if (!services.give(ctx, kind)) throw new SenderError('inventory_full');
  forgetOldDays(ctx, ctx.sender);
  putUnderCoat(ctx, ctx.sender, id, good.item, false);
  if (good.owner !== undefined) noteDeed(ctx, ctx.sender, 'took_food', tickOf(ctx), { what: id });
}
