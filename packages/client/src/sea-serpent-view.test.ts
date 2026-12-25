import { enemyAttackPhaseAt } from '@orchard/sim/combat-actions';
import { HUNT_TICKS, huntWarning } from '@orchard/sim/sea-serpent';
import { USUAL_TRAVEL_PACE as pace } from '@orchard/sim/travel-pace';
import { describe, expect, it } from 'vitest';
import coil from '../../assets/props/sea_serpent_coil.sprite.json' with { type: 'json' };
import head from '../../assets/props/sea_serpent_head.sprite.json' with { type: 'json' };
import tail from '../../assets/props/sea_serpent_tail.sprite.json' with { type: 'json' };
import { SerpentCalls, SerpentView, ramLine, type HuntRow } from './sea-serpent-view.js';

const row = (some: Partial<HuntRow> = {}): HuntRow => ({ npcId: 1n, boatId: 2n, spaceId: 0, phase: 'circle', sinceTick: 100n, fromX: 0, fromY: 0, toX: 0, toY: 0, maximumHealth: 260, ...some });
const swim = (view: SerpentView, way: (step: number) => readonly [number, number], steps = 120, some: Partial<HuntRow> = {}) => {
  let last: ReturnType<SerpentView['sights']> = []; for (let step = 0; step <= steps; step += 1) { const [x, y] = way(step / 8); last = view.sights(row(some), { x, y }, 200, step / 60); } return last;
};
describe('the serpent on the screen', () => {
  it('lays head, coils and tail along the way it came', () => {
    const [first, ...body] = swim(new SerpentView(), far => [far, 0]); expect(first).toMatchObject({ asset: 'sea_serpent_head', group: 'swim_e', x: 15 });
    expect(body.map(({ asset }) => asset)).toEqual([...Array.from({ length: 4 }, () => 'sea_serpent_coil'), 'sea_serpent_tail']);
    expect(body.every(({ y }) => Math.abs(y) < .01)).toBe(true); for (let at = 1; at < body.length; at += 1) expect(body[at - 1]!.x - body[at]!.x).toBeGreaterThan(1.2);
  });
  it('bends its body round a corner', () => {
    const sights = swim(new SerpentView(), far => far < 12 ? [far, 0] : [12, far - 12]); expect(sights[0]).toMatchObject({ group: 'swim_s' });
    expect(sights.some(({ x, y }) => x === 12 && y > .5)).toBe(true); expect(sights.at(-1)!.x).toBeLessThan(11); expect(sights.at(-1)!.y).toBeCloseTo(0, 5);
  });
  it('looks along its ram while it warns and rams, and hangs its head after', () => {
    const ram = { fromX: 0, fromY: 0, toX: 0, toY: 900 }, group = (phase: string) => new SerpentView().sights(row({ ...ram, phase }), { x: 0, y: 0 }, 110, 0)[0]!.group;
    expect([group('warn'), group('ram'), group('dazed').split('_')[0]]).toEqual(['rear_s', 'ram_s', 'dazed']);
  });
  it('comes up and sinks', () => {
    const alpha = (phase: string, tick: number) => new SerpentView().sights(row({ phase }), { x: 0, y: 0 }, tick, 0)[0]?.alpha ?? 0;
    expect(alpha('rise', 100)).toBe(0); expect(alpha('rise', 106)).toBeLessThan(1); expect(alpha('rise', 100 + HUNT_TICKS.rise)).toBe(1); expect(alpha('dive', 100)).toBe(1); expect(alpha('dive', 100 + HUNT_TICKS.dive)).toBe(0); expect(alpha('gone', 100)).toBe(0);
  });
  it('has a picture for everything it may ask for', () => {
    for (const mood of ['swim', 'rear', 'ram', 'dazed']) for (const way of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) expect(Object.keys(head.frames)).toContain(`${mood}_${way}`);
    const groups = new Set(Array.from({ length: 16 }, (_, at) => swim(new SerpentView(), far => [Math.cos(at / 16 * Math.PI * 2) * far, Math.sin(at / 16 * Math.PI * 2) * far])).flat().filter(({ asset }) => asset !== 'sea_serpent_head').map(({ group }) => group));
    for (const group of groups) expect([...Object.keys(coil.frames), ...Object.keys(tail.frames)]).toContain(group); expect(groups.size).toBeGreaterThanOrEqual(12);
  });
  it('forgets the way of one that has gone, and does not stretch after a leap', () => {
    const view = new SerpentView(); swim(view, far => [far, 0]); const leapt = view.sights(row(), { x: 200, y: 200 }, 200, 0); expect(Math.max(...leapt.map(({ x }) => Math.abs(x - 200)))).toBeLessThan(9);
    view.keep(new Set()); expect(view.sights(row(), { x: 3, y: 3 }, 200, 0)[0]).toMatchObject({ group: 'swim_w' });
  });
});
it('shows its ram as every enemy shows a charge: first the warning, then the blow', () => {
  const warning = huntWarning(pace); expect(ramLine(row(), pace)).toBeNull(); const line = ramLine(row({ phase: 'warn' }), pace)!, blow = ramLine(row({ phase: 'ram', sinceTick: 100n + BigInt(warning) }), pace)!;
  expect(enemyAttackPhaseAt(line, 100n + BigInt(warning) - 1n)).toBe('tell'); expect(enemyAttackPhaseAt(blow, 100n + BigInt(warning))).toBe('active'); expect(blow.startedTick).toBe(line.startedTick);
});
it('calls out each turn of a hunt once', () => {
  const calls = new SerpentCalls(), tell = (phase: string, missed = 0) => calls.tell({ ...row({ phase }), missed, struck: false }, 'Sea Serpent');
  expect(tell('rise')).toContain('Sea Serpent'); expect(tell('rise')).toBeNull(); expect(tell('circle')).toBeNull(); expect(tell('warn')).toContain('Steer'); expect(tell('ram')).toBeNull(); expect(tell('dazed', 1)).toContain('shoot'); expect(tell('circle', 1)).toBeNull(); expect(tell('warn', 1)).toBeNull();
  expect(tell('dazed', 4)).toBeNull(); expect(tell('dive', 4)).toContain('had enough'); expect(calls.tell(null, '')).toBeNull();
});
