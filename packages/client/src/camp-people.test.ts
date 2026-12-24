import { Identity, Timestamp } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { skillExperienceForLevel } from '@orchard/sim';
import { campPeople, heroOf, lastPlayed, nameIsTaken, refusalWords, seenWords } from './camp-people.js';
import type { CampRows } from './net/camp-connection.js';

const NOW = Date.UTC(2027, 0, 20), DAY = 86_400_000, at = (ms: number) => new Timestamp(BigInt(ms) * 1000n), who = (n: number) => new Identity(BigInt(n + 1));
type Character = CampRows['characters'][number];
const character = (number: number, displayName: string, more: Partial<Character> = {}): Character =>
  ({ identity: who(number), number, displayName, nameChosen: true, played: false, createdAt: at(NOW - 90 * DAY), lastEnteredAt: undefined, deletedAt: undefined, ...more });
const track = (n: number, name: string, level: number): CampRows['skillTracks'][number] =>
  ({ id: `${n}:${name}`, identity: who(n), track: name, experience: skillExperienceForLevel(level), spentPoints: 0, bonusPoints: 0, respecCount: 0 });
const rows: CampRows = {
  characters: [
    character(3, 'Odette', { deletedAt: at(NOW - 18.5 * DAY) }), character(4, 'Long gone', { deletedAt: at(NOW - 31 * DAY) }),
    character(0, 'Wren', { played: true, lastEnteredAt: at(NOW - 2 * 3_600_000) }), character(1, 'Tam', { lastEnteredAt: at(NOW - 3 * DAY) }), character(2, 'New Farmer', { nameChosen: false }),
  ],
  appearances: [{ identity: who(0), hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'brown', visibleGear: '', hairColour: '', skin: 'light', eyes: 'natural', beard: 'none' }],
  sheets: [{ identity: who(0), health: 86, healthMax: 100, vigour: 64, vigourMax: 90, hunger: 71, hungerMax: 100, balanceBronze: 128n, place: 'farm',
    held: [{ slot: 2, itemKind: 'hoe', quantity: 1 }], worn: [{ slot: 4, itemKind: 'backpack' }] }],
  skillTracks: [track(0, 'farming', 14), track(0, 'combat', 3), track(1, 'magic', 5), track(1, 'industry', 6)],
};

describe('the people at the camp', () => {
  it('lists who can be played, then who can be brought back, and nobody who was never named or is gone for good', () => {
    const people = campPeople(rows, false, NOW);
    expect(people.map(({ name }) => name)).toEqual(['Wren', 'Tam', 'Odette']);
    expect(people.map(({ level, title }) => `${level} ${title}`)).toEqual(['14 Farmer', '6 Engineer', '0 Farmer']);
    expect(people[2]?.daysLeft).toBe(12);
    expect(people[0]).toMatchObject({ where: 'On the farm', seen: '2 hours ago', looks: { hairKind: 'flicked_bob', hairColour: 'ginger', skin: 'light', eyes: 'natural', beard: 'none' } });
    expect(people[0]?.sheet?.held[2]).toEqual({ itemKind: 'hoe', quantity: 1 }); expect(people[0]?.sheet?.held[0]).toBeNull();
    expect(people[0]?.sheet?.worn.find(({ slot }) => slot === 'backpack')?.stack?.itemKind).toBe('backpack');
    // at the fire they stand in what they wear, with the first thing at hand
    expect(people[0]?.looks).toMatchObject({ worn: ['backpack'], held: ['hoe'] }); expect(people[1]?.looks.worn).toBeUndefined();
    expect(people[1]?.sheet).toBeUndefined();
  });
  it('knows who plays elsewhere, and who was in the world last', () => {
    expect(campPeople(rows, true, NOW).map(({ away }) => away)).toEqual([true, undefined, undefined]);
    expect(lastPlayed(rows)).toBe(0);
    expect(lastPlayed({ ...rows, characters: rows.characters.filter(({ number }) => number === 2) })).toBeUndefined();
  });
  it('says when, where to and what went wrong in plain words', () => {
    expect([1, 5, 90, 60 * 30, 60 * 24 * 9, 60 * 24 * 70].map(minutes => seenWords(NOW - minutes * 60_000, NOW)))
      .toEqual(['Just now', '5 minutes ago', 'An hour ago', 'Yesterday', '9 days ago', '2 months ago']);
    const [wren, tam] = campPeople(rows, false, NOW);
    expect(heroOf(wren!).line).toBe('To the farm'); expect(heroOf(tam!).line).toBe('To your island'); expect(heroOf({ ...tam!, where: 'Willow Creek' }).line).toBe('To Willow Creek'); expect(heroOf({ ...tam!, where: 'The Quays' }).line).toBe('To the Quays');
    expect(nameIsTaken(new Error('display_name_taken'))).toBe(true);
    expect(refusalWords(new Error('combat_recovery'))).toContain('fight'); expect(refusalWords(new Error('odd'))).toBe('Something went wrong. Please try again.');
  });
});
