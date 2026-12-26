import { expect, it } from 'vitest';
import { bootstrapContentRegistry, localStanding, parseTownLawDefinition, standingDiscount, standingRules, standingWord, townLawOf } from './index.js';

const registry = bootstrapContentRegistry();
const town = standingRules(registry)[0]!, castle = standingRules(registry)[1]!, farmers = standingRules(registry)[2]!;
const work = { kind: 'work', town: 'willowharbour' } as const;
it('uses five words, with a shared daily allowance for all good turns and no spending', () => {
  expect([-1, 0, town.known, town.friend, town.ours].map(score => standingWord(town, score))).toEqual(['Unwelcome', 'Stranger', 'Known', 'Friend', 'One of ours']);
  let row = localStanding(town, 1, undefined, { kind: 'quest', id: 'quest:the_second_watch' });
  expect(row.score).toBe(town.quest);
  for (let i = 0; i < 20; ++i) row = localStanding(town, 1, row, work);
  expect(row.score).toBe(town.daily);
  const after = localStanding(town, 1, row, { kind: 'crime', crime: 'struck_guard', what: '' });
  expect(localStanding(town, 1, after, work)).toEqual(after);
  expect(localStanding(town, 2, row, work).score).toBe(row.score + town.work);
  expect(standingDiscount(town, 'Friend')).toBeGreaterThan(0);
  expect(standingDiscount(town, 'Unwelcome')).toBe(0);
});
it('forgives only up to Stranger, even after long absences, and welcomes work', () => {
  const bad = localStanding(town, 1, undefined, { kind: 'crime', crime: 'took_hand', what: '' });
  expect(bad.score).toBeLessThan(0);
  expect(localStanding(town, 1, bad, work).score).toBeGreaterThan(bad.score);
  expect(localStanding(town, 200, bad).score).toBe(0);
  expect(localStanding(town, 200, { ...bad, score: 12 }).score).toBe(12);
});
it('credits local orders and substantial help, and keeps the watch and growers distinct', () => {
  const help = { kind: 'help', board: 'balance:village_board', bronze: BigInt(castle.giftBronze) } as const;
  expect(localStanding(castle, 1, undefined, help).score).toBe(castle.help);
  expect(localStanding(castle, 1, undefined, { ...help, bronze: 1n }).score).toBe(0);
  expect(localStanding(farmers, 1, undefined, { kind: 'order', npc: 'npc:willow_cook' }).score).toBe(farmers.order);
  expect(localStanding(castle, 1, undefined, work).score).toBe(0);
  expect(standingRules({ ...registry, guilds: new Map() })).toEqual([town, castle]);
  expect(() => parseTownLawDefinition({ ...townLawOf(registry), standing: [{ ...town, friend: town.known }] })).toThrow();
});
