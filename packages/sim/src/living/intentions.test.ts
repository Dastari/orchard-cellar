import { describe, expect, it } from 'vitest';
import { createResident, stepResident, type DecisionContext, type Opportunity } from './intentions.js';
import { calendarHourTicks, hourTicks, needs, type Needs } from './needs.js';
import { derivePersonality } from './social.js';

const fish: Opportunity = { id: 'pier', activity: 'fish', durationTicks: 30 };
const visit: Opportunity = { id: 'otto', activity: 'visit', durationTicks: 10, social: 50 };
const meal: Opportunity = { id: 'inn', activity: 'meal', durationTicks: 2 };
const shift: Opportunity = { id: 'morning', activity: 'service', durationTicks: 50, commitment: 100 };
const water: Opportunity = { id: 'well', activity: 'drink', durationTicks: 1 };
const day = 1;

function replay(reverse: boolean, missed: boolean, raining: boolean) {
  let state = createResident(42, { satiety: 450 });
  const frames: DecisionContext[] = [
    {
      day,
      offers: [fish, visit],
      desires: [{ horizon: 'wish', target: 'pier', urgency: 100, expiresTick: 3 }],
    },
    { day, offers: [fish, visit], raining },
    { day, offers: [meal, shift], events: missed ? { satiety: -320 } : {} },
    { day, offers: [shift, { ...meal, blocked: 'kitchen closed' }] },
    { day, offers: [meal, shift] },
    { day, offers: [meal, shift] },
    { day, offers: [shift] },
    { day, offers: [{ ...shift, id: 'evening' }] },
    { day, offers: [water, shift], events: { hydration: -700 } },
    { day, offers: [shift] },
  ];
  return frames.map((frame) => {
    const result = stepResident(state, {
      ...frame,
      offers: reverse ? frame.offers.toReversed() : frame.offers,
    });
    state = result.resident;
    return result;
  });
}

describe('offline resident decisions', () => {
  it('replays a missed meal, weather, interruption, relief and a shift boundary', () => {
    const trace = replay(false, true, true);
    expect(trace).toEqual(replay(true, true, true));
    expect(trace.map((r) => r.resident.current?.offer.id)).toEqual([
      'pier',
      'otto',
      'inn',
      undefined,
      'inn',
      'inn',
      'morning',
      'evening',
      'well',
      'morning',
    ]);
    expect(trace[1]?.rejected).toContainEqual({ id: 'pier', reason: 'rain' });
    expect(trace[3]?.rejected).toContainEqual({ id: 'inn', reason: 'kitchen closed' });
    expect(trace[3]?.interrupted).toBe('inn');
    expect(trace[6]?.resident.levels.satiety).toBe(480);
    expect(trace[7]?.interrupted).toBe('morning');
    expect(trace[8]?.reason).toBe('urgent');
    expect(trace[9]?.completed).toBe('well');
    expect(replay(false, false, false)[1]?.resident.current?.offer.id).toBe('pier');
    expect(replay(false, false, true)[2]?.resident.current?.offer.id).toBe('morning');
  });

  it('carries fractions and separates immediate mood from durable happiness', () => {
    let state = createResident(3);
    expect(needs).toHaveLength(12);
    for (let i = 0; i < hourTicks; i++) {
      state = stepResident(state, { day, offers: [], experiences: 0 }).resident;
    }
    // Bodily needs drain per real hour (hourTicks=750); energy drains per calendar hour (calendarHourTicks=2300, World-D4).
    const expectedEnergy = 800 - Math.trunc((48 * hourTicks) / calendarHourTicks);
    expect(state.levels).toMatchObject({ satiety: 758, energy: expectedEnergy, toilet: 710, hydration: 735 });
    expect(state.mood).toBeLessThan(60);
    expect(state.happiness).toBeGreaterThan(79);
    expect(state.happiness).toBeLessThan(80);
  });

  it('sleeps by elapsed ticks and holds relief through 350', () => {
    const bed: Opportunity = { id: 'bed', activity: 'sleep', durationTicks: calendarHourTicks };
    let state = createResident(1, { energy: 100 });
    for (let i = 0; i <= calendarHourTicks; i++) {
      state = stepResident(state, { day, offers: [bed, shift] }).resident;
    }
    // The first tick was awake, before selecting sleep.
    expect(state.levels.energy * calendarHourTicks + state.remainder.energy).toBe(225 * calendarHourTicks - 48);
    const edge = stepResident(state, { day, offers: [shift], events: { energy: 125 } });
    expect(edge.resident.current).toBeNull();
    expect(
      stepResident(edge.resident, { day, offers: [shift], events: { energy: 1 } }).resident.current?.offer.id,
    ).toBe('morning');
  });

  it('switches only at a twelve point advantage and resolves ties independently of order', () => {
    const start = createResident(2);
    const other = { ...fish, id: 'lake' };
    const decide = (offers: Opportunity[]) => stepResident(start, { day, offers });
    expect(decide([fish, other])).toEqual(decide([other, fish]));
    const winners = Array.from({ length: 16 }, (_, seed) =>
      stepResident(createResident(seed), { day, offers: [fish, other] }).resident.current?.offer.id,
    );
    expect(new Set(winners)).toEqual(new Set(['pier', 'lake']));
    const state = decide([fish]).resident;
    const compete = (commitment: number) =>
      stepResident(state, { day, offers: [fish, { ...other, commitment }] });
    expect(compete(59).reason).toBe('continue');
    expect(compete(60).interrupted).toBe('pier');
  });

  it('produces demonstrably different discretionary choices by personality, friendship and rivalry', () => {
    const gregarious = derivePersonality(101, {
      sociability: 90,
      warmth: 85,
      curiosity: 25,
      diligence: 45,
      frankness: 45,
      temperament: 'gregarious',
    });
    const inquisitive = derivePersonality(102, {
      sociability: 30,
      warmth: 50,
      curiosity: 92,
      diligence: 45,
      frankness: 45,
      temperament: 'inquisitive',
    });
    const reserved = derivePersonality(103, {
      sociability: 15,
      warmth: 35,
      curiosity: 20,
      diligence: 50,
      frankness: 35,
      temperament: 'reserved',
    });

    const baseLevels: Partial<Needs> = { belonging: 600, enjoyment: 600, comfort: 600 };
    const neutralOffers: Opportunity[] = [
      { id: 'visit', activity: 'visit', durationTicks: 20, social: 40, affinity: 0 },
      { id: 'read', activity: 'read', durationTicks: 20 },
      { id: 'rest', activity: 'rest', durationTicks: 20 },
    ];

    const pick = (
      personality: ReturnType<typeof derivePersonality>,
      offers = neutralOffers,
      levels: Partial<Needs> = baseLevels,
    ) => stepResident(createResident(5, levels), { day, offers, personality });

    expect(pick(gregarious).resident.current?.offer.id).toBe('visit');
    expect(pick(inquisitive).resident.current?.offer.id).toBe('read');
    expect(pick(reserved).resident.current?.offer.id).toBe('rest');
    // Order independence holds with personality weighting active.
    expect(pick(inquisitive, neutralOffers.toReversed()).resident.current?.offer.id).toBe('read');

    // A close friendship pulls even a reserved resident to visit; a rivalry drives a gregarious resident away.
    const friendOffers: Opportunity[] = [
      { id: 'visit', activity: 'visit', durationTicks: 20, social: 70, affinity: 65, counterpart: 'ally' },
      { id: 'read', activity: 'read', durationTicks: 20 },
      { id: 'rest', activity: 'rest', durationTicks: 20 },
    ];
    expect(pick(reserved, friendOffers).resident.current?.offer.id).toBe('visit');

    const rivalOffers: Opportunity[] = [
      { id: 'visit', activity: 'visit', durationTicks: 20, social: 40, affinity: -60, counterpart: 'foe' },
      { id: 'rest', activity: 'rest', durationTicks: 20 },
    ];
    const rivalDecision = pick(gregarious, rivalOffers);
    expect(rivalDecision.resident.current?.offer.id).toBe('rest');
    expect(rivalDecision.rejected).toContainEqual({ id: 'visit', reason: 'avoiding rival' });

    // Urgent physical needs and mandatory shift commitment still outrank friendship.
    const hungry = pick(gregarious, [...friendOffers, meal], { ...baseLevels, satiety: 100 });
    expect(hungry.resident.current?.offer.id).toBe('inn');
    const onShift = pick(gregarious, [shift, ...friendOffers]);
    expect(onShift.resident.current?.offer.id).toBe('morning');
    expect(onShift.rejected).toContainEqual({ id: 'visit', reason: 'on duty' });
  });

  it('never interrupts a private activity for a casual social visit', () => {
    const gregarious = derivePersonality(12, { sociability: 95, warmth: 90, temperament: 'gregarious' });
    const washing: Opportunity = { id: 'wash', activity: 'wash', durationTicks: 20, privacy: 'private' };
    const start = stepResident(createResident(12, { hygiene: 500, belonging: 500 }), {
      day,
      offers: [washing],
      personality: gregarious,
    }).resident;
    expect(start.current?.offer.id).toBe('wash');

    const next = stepResident(start, {
      day,
      offers: [
        washing,
        { id: 'visit', activity: 'visit', durationTicks: 20, social: 100, affinity: 95 },
      ],
      personality: gregarious,
    });
    expect(next.resident.current?.offer.id).toBe('wash');
    expect(next.rejected).toContainEqual({ id: 'visit', reason: 'privacy' });
  });
});
