import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { patchPeople, patchWorld } from './long-days/patch.js';
import { fewer, longest, summary, type Count } from './long-days/summary.js';

const world = readFileSync(new URL('../packages/world/src/index.ts', import.meta.url), 'utf8'), levers = readFileSync(new URL('./long-days/levers.txt', import.meta.url), 'utf8'), owner = 'a'.repeat(64);
const count = (more: Partial<Count> = {}): Count => ({ tick: 0, calendar: 0, day: 0, season: 'spring', dayMinutes: 200, hour: 6, bronze: 10, tills: { inn: 10 }, stores: {}, people: 1, urgent: 0,
  needs: { satiety: { lowest: 800, average: 800, below: 0, who: '1' } }, farms: 1, animals: 2, hungry: 0, care: 1, hay: 9, crops: 0, farmhands: 0, workshops: 0, ...more });

it('finds every place of the module that it changes, and keeps the rest', () => {
  const patched = patchWorld(world, levers, owner);
  expect(patched).toContain('worldTimers.closing(rehearsalStep = (ctx: any) => {'); expect(patched).toContain(`REHEARSAL_OWNER = '${owner}'`); expect(patched.endsWith(levers)).toBe(true);
  expect(() => patchWorld(world.replace('activePresenceCount === 0n', 'nobody'), levers, owner)).toThrow('not found once: if (activePresenceCount');
  for (const [file, change] of Object.entries(patchPeople)) expect(change(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), 4)).toContain('elapsed > 4 && !stable');
  expect(() => patchWorld(world, levers, 'somebody')).toThrow('owner_identity_unexpected');
});
it('says which tables lost rows, and knows those that come and go', () => {
  expect(fewer({ player_wallet: 3, connection_audit: 9, world_crop: 4 }, { player_wallet: 2, connection_audit: 0, world_crop: 5 })).toEqual([
    { table: 'player_wallet', before: 3, after: 2, passing: false }, { table: 'connection_audit', before: 9, after: 0, passing: true }]);
});
it('calls a village good that keeps its money and eats, and points at one that does not', () => {
  const run = { minutes: 200, days: 1, stride: 4, realMinutes: 1 }, good = [count(), ...Array.from({ length: 12 }, (_, at) => count({ calendar: 4_600 * (at + 1) }))];
  expect(summary(good, { player_wallet: 1 }, { player_wallet: 1 }, run)).not.toContain('LOOK');
  const poor = good.map((one, at) => at === 0 ? one : { ...one, bronze: 9, tills: { inn: 0 }, needs: { satiety: { lowest: 40, average: 60, below: 1, who: '7' } } });
  const text = summary([...poor, ...poor.slice(1)], { player_wallet: 1 }, {}, { ...run, days: 2 }); for (const word of ['`player_wallet` 1 → 0', '10 bronze at the start, 9 at the end', 'Till `inn` stood empty', 'the lowest anybody came was 40', 'villager 7']) expect(text).toContain(word);
  expect(longest(poor, ({ bronze }) => bronze === 9)).toBe(12);
});
