import { describe, expect, it } from 'vitest';
import { createResident, stepResident, type DecisionContext, type Opportunity } from './intentions.js';
import { hourTicks, needs } from './needs.js';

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
    expect(state.levels).toMatchObject({ satiety: 758, energy: 752, toilet: 710, hydration: 735 });
    expect(state.mood).toBeLessThan(60);
    expect(state.happiness).toBeGreaterThan(79);
    expect(state.happiness).toBeLessThan(80);
  });

  it('sleeps by elapsed ticks and holds relief through 350', () => {
    const bed: Opportunity = { id: 'bed', activity: 'sleep', durationTicks: hourTicks };
    let state = createResident(1, { energy: 100 });
    for (let i = 0; i <= hourTicks; i++) {
      state = stepResident(state, { day, offers: [bed, shift] }).resident;
    }
    // The first tick was awake, before selecting sleep.
    expect(state.levels.energy * hourTicks + state.remainder.energy).toBe(225 * hourTicks - 48);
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
});
