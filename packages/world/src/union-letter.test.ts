vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { DUES_DAY_MICROS as DAY, farmersUnion } from '@orchard/sim/farmers-union';
import { payDues } from './farmers-union.js';
import { leavePlayerGuild } from './guilds.js';
import { payLetterBill } from './mail.js';
import { memoryTable } from './memory-table.fixture.js';
import { duesLetterPaid, keepDuesLetter, keepDuesLetters } from './union-letter.js';

const registry = bootstrapContentRegistry(), rules = farmersUnion(registry)!, TAVI = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId);
const PERIOD = BigInt(rules.duesDays) * DAY, DUES = BigInt(rules.duesByRank[0]!), ANN = new Identity((0xc200n << 240n) + 1n), BEN = new Identity((0xc200n << 240n) + 2n);
const refuse = (code: string): never => { throw new Error(code); };

function world() {
  const time = { now: 1_000_000_000_000_000n }, people = [ANN, BEN], own = { by_identity: (row: Record<string, unknown>) => row['identity'] };
  const db = { player_guild: memoryTable('id', own), guild_clock: memoryTable('id'), account_character: memoryTable('identity'), player_wallet: memoryTable('identity'), player_public: memoryTable('identity'), letter: memoryTable('id', { by_recipient: (row) => row['recipient'] }) };
  people.forEach((identity, index) => { db.player_wallet.insert({ identity, balanceBronze: 5_000n }); db.player_public.insert({ identity, displayName: ['Ann', 'Ben'][index] }); });
  const of = (sender: Identity) => ({ sender, db, get timestamp() { return { microsSinceUnixEpoch: time.now }; } }) as never;
  const until = (who: Identity) => db.player_guild.all().find((row) => who.isEqual(row['identity'] as Identity))!['paidUntilMicros'] as bigint;
  return { time, db, of, until, join: (who: Identity, periods = 1) => { payDues(of(who), registry, TAVI, periods); }, letters: () => db.letter.all(), sweep: () => { keepDuesLetters(of(ANN), registry); } };
}

describe('the bill of the union in the mailbox', () => {
  it('comes once to each member whose dues run out, with the name and the price, and to nobody else', () => {
    const { time, join, letters, sweep } = world();
    join(ANN); join(BEN, 3); sweep(); expect(letters()).toEqual([]);
    time.now += PERIOD - DAY; sweep(); sweep();
    expect(letters()).toMatchObject([{ recipient: ANN, sender: undefined, from: rules.guild, billBronze: DUES }]);
    expect(letters()[0]!['text']).toMatch(/^Ann, your dues/u); expect(letters()[0]!['text']).toContain(`next ${rules.duesDays} days`);
    // Late, but in the days of grace: still the same letter.
    time.now += DAY * 2n; sweep(); expect(letters()).toHaveLength(1);
  });

  it('gives one more period to the member it names when it is paid, and takes the price once', () => {
    const { time, of, until, join, letters, sweep } = world();
    join(ANN); time.now += PERIOD - DAY; sweep(); const before = until(ANN), [{ id }] = letters() as [{ id: bigint }]; time.now += DAY / 2n;
    const paid = payLetterBill(of(ANN), ANN, id, 5_000n, refuse); expect(paid.balanceBronze).toBe(5_000n - DUES);
    duesLetterPaid(of(ANN), registry, paid.key); expect(until(ANN)).toBe(before + PERIOD);
    sweep(); expect(letters()).toHaveLength(1);
    // The next time they run out there is a new letter.
    time.now += PERIOD; sweep(); expect(letters()).toHaveLength(2);
  });

  it('is taken back when the dues were paid at a shop, when the membership rests, and when somebody leaves', () => {
    const { time, of, join, letters, sweep } = world(), ask = () => { sweep(); expect(letters()).toHaveLength(1); };
    join(ANN); time.now += PERIOD - DAY; ask(); join(ANN); keepDuesLetter(of(ANN), registry, ANN); expect(letters()).toEqual([]);
    time.now += PERIOD; ask(); time.now += DAY * BigInt(rules.graceDays + 2); sweep(); expect(letters()).toEqual([]);
    join(ANN); time.now += PERIOD - DAY; ask(); leavePlayerGuild(of(ANN), ANN, rules.guild, true); sweep(); expect(letters()).toEqual([]);
  });

  it('does not come to a character that was deleted, and one that has come goes with it', () => {
    const { time, db, join, letters, sweep } = world();
    join(ANN); join(BEN); db.account_character.insert({ identity: ANN, account: ANN, deletedAt: 1n }); time.now += PERIOD - DAY; sweep(); expect(letters()).toMatchObject([{ recipient: BEN }]);
    db.account_character.insert({ identity: BEN, account: BEN, deletedAt: 1n }); sweep(); expect(letters()).toEqual([]);
  });

  it('is asked for in the world: when dues are paid at a shop, once a minute, and when a bill is paid', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(source).toContain('const billsPaid: BillsPaid = { union_dues: duesLetterPaid };');
    expect(source).toMatch(/payDues\([^;]*;\n\s*keepDuesLetter\(ctx, contentRegistry\(ctx\), ctx\.sender\);/u);
    expect(source).toContain('% 1_200n === 0n) keepDuesLetters(ctx, contentRegistry(ctx));');
  });
});
