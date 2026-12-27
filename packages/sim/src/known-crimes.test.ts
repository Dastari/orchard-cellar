import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, CRIME_KINDS, isFirstStay, openDeeds, parseTownLawDefinition, settlement, townLawOf, type KnownDeed } from './index.js';

const law = townLawOf(bootstrapContentRegistry())!, MINUTE = 60_000_000n;
const deed = (kind: string, more: Partial<KnownDeed> = {}): KnownDeed => ({ kind, what: '', owedBronze: 0, untilMicros: 100n * MINUTE, waived: false, ...more });

describe('the price list', () => {
  it('is the one the owner decided', () => {
    expect(CRIME_KINDS.map(kind => [kind, law.crimes[kind].bronze, law.crimes[kind].seconds / 60, law.crimes[kind].remembersMinutes / 60])).toEqual([
      ['would_not_leave', 50, .5, 1], ['took_food', 25, .5, 1], ['took_small', 100, 1, 24], ['took_hand', 200, 1, 24], ['took_large', 300, 1.5, 24], ['took_heavy', 500, 2, 24],
      ['picked_iron', 50, .5, 24], ['picked_brass', 150, 1, 24], ['picked_steel', 400, 1.5, 24], ['broke_iron', 100, 1, 24], ['broke_brass', 300, 1.5, 24], ['broke_steel', 800, 2.5, 24],
      ['ran_away', 200, 1, 24], ['broke_out', 300, 1, 24], ['struck_guard', 1_500, 5, 168],
    ]);
  });
  it('takes the price of food from today for a law from before food lay on tables', () => {
    const { took_food: price, ...crimes } = law.crimes, { meal, ...words } = law.words, old = parseTownLawDefinition({ ...law, crimes, words });
    expect(old.crimes.took_food).toEqual(price); expect(old.words.meal).toEqual(meal);
  });
  it('needs a price for every deed the town can know, and takes others beside them', () => {
    const less = Object.fromEntries(Object.entries(law.crimes).filter(([kind]) => kind !== 'struck_guard')), sung = { bronze: 5, seconds: 10, remembersMinutes: 10, says: 'Sang at night' };
    expect(() => parseTownLawDefinition({ ...law, crimes: less })).toThrow(/struck_guard/u);
    expect(parseTownLawDefinition({ ...law, crimes: { ...law.crimes, sang: sung } }).crimes['sang']).toEqual(sung);
  });
});

describe('settling the whole list', () => {
  const list = [deed('took_hand', { owedBronze: 840 }), deed('picked_brass'), deed('would_not_leave')];
  it('costs what the accepted page says for its example', () => {
    expect(settlement(law, list, 'pay', 5_000)).toEqual({ bronze: 1_240, seconds: 0 });
    expect(settlement(law, list, 'sit', 5_000)).toEqual({ bronze: 840, seconds: 150 });
  });
  it('takes what somebody has, and a minute for every 300 that are missing', () => {
    expect(settlement(law, list, 'pay', 640)).toEqual({ bronze: 640, seconds: 120 });
    expect(settlement(law, list, 'sit', 240)).toEqual({ bronze: 240, seconds: 270 });
    expect(settlement(law, [deed('took_small')], 'pay', 0)).toEqual({ bronze: 0, seconds: 20 });
  });
  it('lets nobody sit longer than ten minutes, however much is on it', () => {
    const many = Array.from({ length: 9 }, () => deed('struck_guard')); expect([settlement(law, many, 'sit', 0).seconds, settlement(law, many, 'pay', 0).seconds]).toEqual([600, 600]);
  });
  it('costs nothing for a deed that has no price any more', () => { expect(settlement(law, [deed('sang')], 'sit', 10)).toEqual({ bronze: 0, seconds: 0 }); });
});

it('forgets a deed after its time, and does not count one that was waived', () => {
  const now = 50n * MINUTE, list = [deed('ran_away'), deed('ran_away', { untilMicros: now }), deed('would_not_leave', { waived: true })]; expect(openDeeds(list, now)).toEqual([list[0]]);
});
it('shows the door for the first time that somebody would not leave, and only for that', () => {
  const stay = deed('would_not_leave'), before = deed('would_not_leave', { waived: true });
  expect([[stay], [before, stay], [stay, deed('took_small')], [before], [deed('ran_away')], []].map(isFirstStay)).toEqual([true, false, false, false, false, false]);
});
