import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { rehearseShifts, whoCanServe, willowharbourShifts, type WorkplaceShift } from './shifts.js';

const tile = (tileX: number, spaceId = 0) => ({ spaceId, tileX, tileY: 3 });
const shift: WorkplaceShift = {
  town: 'a', id: 'early', station: { id: 'counter', ...tile(3) }, start: 5, end: 9,
  worker: { runtimeId: '11', depart: 2, path: [tile(1), tile(2), tile(3)] },
};
const relief: WorkplaceShift = { ...shift, id: 'late', start: 9, end: 13,
  worker: { ...shift.worker!, runtimeId: '12', depart: 7 } };
const block = { town: 'a', shift: 'early', tick: 4, kind: 'block' } as const;
const resume = { ...block, tick: 6, kind: 'resume' } as const;
const needs = { ...block, tick: 7, kind: 'needs', events: { energy: -800 } } as const;
const at = (run: ReturnType<typeof rehearseShifts>, tick: number) => whoCanServe(run, 'a', 'counter', tick);

describe('offline staffed shifts', () => {
  it('walks a reversible route and hands over only at the half-open boundary', () => {
    const run = rehearseShifts([relief, shift], [], 16);
    expect(run.transitions.filter(e => e.shift === 'early').map(e => [e.tick, e.kind, e.position])).toEqual([
      [2, 'depart', tile(1)], [3, 'waypoint', tile(2)], [4, 'arrive', tile(3)], [5, 'serve', tile(3)],
      [9, 'leave', tile(3)], [10, 'waypoint', tile(2)], [11, 'returned', tile(1)],
    ]);
    expect([4, 5, 8, 9, 12, 13].map(t => at(run, t))).toEqual([null, '11', '11', '12', '12', null]);
    expect(run.transitions).toContainEqual(expect.objectContaining({ tick: 9, kind: 'handover', runtimeId: '12' }));
  });

  it('leaves a gap for late arrival and retraces only the walked prefix after a miss', () => {
    const late = rehearseShifts([shift], [block, resume], 12);
    expect(at(late, 5)).toBeNull();
    expect(at(late, 6)).toBe('11');
    const missed = rehearseShifts([shift, relief], [block, { ...resume, tick: 11 }], 16);
    expect(missed.coverage).toHaveLength(1);
    expect(missed.transitions.filter(e => e.shift === 'early').slice(-3).map(e => [e.kind, e.position])).toEqual([
      ['leave', tile(2)], ['resumed', tile(2)], ['returned', tile(1)],
    ]);
    expect(missed.transitions.some(e => e.kind === 'missed')).toBe(true);
    expect(missed.transitions.some(e => e.kind === 'handover')).toBe(false);
  });

  it('ends service immediately for urgent needs and resumes identically through JSON', () => {
    const plan = [shift, relief];
    const commands = [block, resume, needs];
    const run = rehearseShifts(plan, commands, 16);
    expect(at(run, 6)).toBe('11');
    expect(at(run, 7)).toBeNull();
    expect(run.transitions).toContainEqual(expect.objectContaining({ tick: 7, kind: 'interrupted' }));
    for (const tick of [3, 5, 6, 7, 8, 9, 14]) {
      const { save } = rehearseShifts(plan, commands.filter(c => c.tick <= tick), tick);
      expect(rehearseShifts(plan, commands.filter(c => c.tick > tick), 16, JSON.parse(JSON.stringify(save))))
        .toEqual(run);
    }
  });

  it('keeps vacancies and interruptions local even with reused IDs', () => {
    const run = rehearseShifts([shift, { ...shift, town: 'b' }, { ...shift, town: 'c', worker: null }], [needs], 10);
    expect(at(run, 7)).toBeNull();
    expect(whoCanServe(run, 'b', 'counter', 7)).toBe('11');
    expect(whoCanServe(run, 'c', 'counter', 7)).toBeNull();
    expect(run.transitions.filter(e => e.town === 'c')).toMatchObject([{ kind: 'vacant', position: null }]);
  });

  it('never projects future events or grants service for a tired commuter', () => {
    const plan = [{ ...shift, worker: { ...shift.worker!, levels: { energy: 100 } } }];
    const partial = rehearseShifts(plan, [], 2);
    expect(partial.transitions.every(e => e.tick <= 2)).toBe(true);
    expect(() => at(partial, 5)).toThrow();
    const run = rehearseShifts(plan, [], 10, partial.save);
    expect(run.coverage).toEqual([]);
    expect(run.transitions).toContainEqual(expect.objectContaining({ tick: 5, kind: 'vacant' }));
  });

  it('keeps a stranded former worker off duty and waits for the replacement', () => {
    const hold = { ...block, tick: 9 };
    const wait = { ...block, shift: 'late', tick: 8 };
    const first = rehearseShifts([shift, relief], [hold, wait], 10);
    expect(at(first, 9)).toBeNull();
    expect(first.transitions.some(e => e.kind === 'returned')).toBe(false);
    const run = rehearseShifts([shift, relief], [
      { ...resume, tick: 11, shift: 'late' }, { ...resume, tick: 20 },
    ], 21, first.save);
    expect(at(run, 11)).toBeNull();
    expect(at(run, 12)).toBe('12');
    expect(run.transitions.some(e => e.kind === 'handover')).toBe(false);
    expect(run.transitions.at(-1)).toMatchObject({ kind: 'returned', tick: 21, runtimeId: '11' });
  });

  it('rejects wrong endpoints, double bookings and invalid replay boundaries', () => {
    const { save } = rehearseShifts([shift], [block], 5);
    expect(() => rehearseShifts([shift], [block], 6, save)).toThrow(/boundary/);
    expect(() => rehearseShifts([relief], [], 6, save)).toThrow(/Stale/);
    expect(() => rehearseShifts([{ ...shift, station: { ...shift.station, spaceId: 1 } }], [], 8)).toThrow(/commute/);
    expect(() => rehearseShifts([shift, { ...shift, id: 'other' }], [], 8)).toThrow(/Station/);
    expect(() => rehearseShifts([shift, { ...relief, worker: shift.worker }], [], 8)).toThrow(/Resident/);
  });

  it('uses registry identities at the fish landing, courier receiving point and inn kitchen', () => {
    const registry = bootstrapContentRegistry();
    const plan = willowharbourShifts(registry, {
      landing: { position: tile(2), path: [tile(1), tile(2)] },
      courier: { position: tile(4), path: [1, 2, 3, 4].map(x => tile(x)) },
      kitchen: { position: tile(4, 1), path: [tile(3, 1), tile(4, 1)] },
    });
    const atHour = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
    const run = rehearseShifts(plan, [], atHour(21) + 10);
    const names = new Map([...registry.npcs.values()].map(actor => [actor.runtimeId, actor.displayName]));
    // Verify each registry worker serves their station at shift start (13:00 Otto, 14:00 Wren, 07:00 Nell);
    // Nell's 07:00-21:00 kitchen shift spans 26.8 real minutes, so uninterrupted rehearsal leaves early on urgent needs.
    expect(plan.map(s => names.get(whoCanServe(run, s.town, s.id, s.start)!))).toEqual(['Otto', 'Wren', 'Nell']);
    expect(run.transitions.filter(e => e.kind === 'returned')).toHaveLength(3);
  });
});
