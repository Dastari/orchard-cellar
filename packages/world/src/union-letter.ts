import type { ContentRegistry } from '@orchard/sim';
import { farmersUnion } from '@orchard/sim/farmers-union';
import { accountOf } from './account-characters.js';
import { duesBill, duesPaidByLetter } from './farmers-union.js';
import type { WorldReducerContext as Context } from './index.js';
import { billState, sendWorldLetter, withdrawBill } from './mail.js';

/** The bill of the Farmers' Union in the mailbox (wiki Roadmap/Guilds/Farmers' Union). Dues are never a debt: a bill is there only
 * while they can still be paid in time, and it is taken back as soon as they were paid elsewhere or the membership rests. */
type Member = Context['sender'];
type World = Pick<Context, 'db' | 'timestamp'>;
const KIND = 'union_dues';

/** Sends the bill a member should have now, and takes back any other that nobody has paid. A deleted character is asked for nothing. */
export function keepDuesLetter(ctx: World, registry: ContentRegistry, member: Member): void {
  const rules = farmersUnion(registry), account = accountOf(member), gone = ctx.db.account_character.identity.find(member)?.deletedAt !== undefined;
  const bill = gone ? null : duesBill(ctx, registry, member), mine = `${KIND}:${member.toHexString()}:`;
  for (const { billKey } of [...ctx.db.letter.by_recipient.filter(account)]) if (billKey.startsWith(mine) && billKey !== bill?.key) withdrawBill(ctx.db, account, billKey);
  if (rules === null || bill === null || billState(ctx.db, account, bill.key) !== null) return;
  const farmer = ctx.db.player_public.identity.find(member)?.displayName ?? '';
  sendWorldLetter(ctx, registry, { recipient: account, letter: KIND, words: { farmer, days: String(rules.duesDays) }, bill });
}

/** The same for everybody the union has a row of: also for those who are away, and for those who left and still have a bill. */
export function keepDuesLetters(ctx: World, registry: ContentRegistry): void {
  const guild = farmersUnion(registry)?.guild;
  for (const row of [...ctx.db.player_guild.iter()]) if (row.guildId === guild) keepDuesLetter(ctx, registry, row.identity);
}

/** A bill in a letter was paid. The coins are gone already; the member it names has one more period for them. */
export function duesLetterPaid(ctx: World, registry: ContentRegistry, key: string): void {
  const member = [...ctx.db.player_guild.iter()].find(({ identity }) => key.startsWith(`${KIND}:${identity.toHexString()}:`))?.identity;
  if (member !== undefined) duesPaidByLetter(ctx, registry, member);
}
