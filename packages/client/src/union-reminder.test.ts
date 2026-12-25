import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS as DAY, farmersUnion, type UnionMember } from '@orchard/sim/farmers-union';
import { UnionReminder } from './union-reminder.js';

const registry = bootstrapContentRegistry(), rules = farmersUnion(registry)!, NOW = 1_800_000_000_000_000n;
const member = (days: number): UnionMember[] => [{ guildId: rules.guild, state: 'member', rank: 1, paidUntilMicros: NOW + BigInt(days) * DAY }];

it('tells a member once when the dues run out, are late and when the membership begins to rest', () => {
  const reminder = new UnionReminder(), at = (days: number, scope = 'a') => reminder.observe(registry, scope, member(days), NOW);
  expect(at(rules.remindDays + 1)).toBeNull();
  expect(at(rules.remindDays)).toMatch(/run out in 3 days/u); expect(at(rules.remindDays - 1)).toBeNull();
  expect(at(-1)).toMatch(/late/u); expect(at(-2)).toBeNull();
  expect(at(-rules.graceDays)).toMatch(/rests/u); expect(at(-90)).toBeNull();
  // Paid again, nothing is said.
  expect(at(14)).toBeNull();
});
it('does not bother those who are not members, or who let it rest long ago', () => {
  const reminder = new UnionReminder();
  expect(reminder.observe(registry, 'a', [], NOW)).toBeNull(); expect(reminder.observe(registry, 'a', member(-90), NOW)).toBeNull();
  expect(reminder.observe(registry, 'b', member(-90), NOW)).toBeNull(); expect(reminder.observe(registry, null, member(1), NOW)).toBeNull();
  // Another character on the same screen hears it for itself.
  expect(reminder.observe(registry, 'c', member(1), NOW)).toMatch(/1 day\b/u); expect(reminder.observe(registry, 'd', member(1), NOW)).toMatch(/1 day\b/u);
});
