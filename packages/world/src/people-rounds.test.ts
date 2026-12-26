import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, personStopAt, roomPlanCollisionForSpace, type NpcContentDefinition } from '@orchard/sim';
import { houseDoors, seenBy, stepRounds, unwatchedPlace, type RoundsMoment, type WalkingPerson } from './people-rounds.js';
import { site } from './resident-route.js';

const STRIDE = 42;
const field = (width = 24, height = 12) => ({ width, height, blocked: new Uint8Array(width * height), obstacles: [] });
const shepherd = { id: 'npc:test', runtimeId: '5', home: { spaceId: 0, tileX: 2, tileY: 2 }, rounds: [
  { from: 6, to: 20, act: 'work', stayTicks: 400, stops: [{ tileX: 3, tileY: 3, facing: 'left' }, { tileX: 9, tileY: 6, act: 'talk' }] },
  { from: 20, to: 6, act: 'sleep', stayTicks: 400, stops: [{ tileX: 2, tileY: 2 }] }] } as unknown as NpcContentDefinition;
const at = (tileX: number, tileY: number, id = 0n): WalkingPerson => { const { spaceId, x, y } = site(0, tileX, tileY); return { id, spaceId, x, y, facing: 'down', moving: false, wanderDirection: 'stand' }; };
const moment = (tick: bigint, more: Partial<RoundsMoment> = {}): RoundsMoment => ({ tick, hour: 12, map: field(), stride: STRIDE, watched: () => true, ...more });

describe('the rounds of people who live outdoors', () => {
  it('goes to the stop that the clock says, works there, and goes on to the next', () => {
    let person = at(2, 2), tick = 0n; const steps: number[] = [], seen = new Set<string>();
    for (; tick < 800n; tick++) { const next = stepRounds(shepherd, person, moment(tick)); if (next === null) continue; steps.push(Math.abs(next.x - person.x) + Math.abs(next.y - person.y)); person = { ...person, ...next }; seen.add(person.wanderDirection); }
    expect(person).toMatchObject({ ...at(9, 6), facing: person.facing, wanderDirection: 'talk', moving: false });
    expect(seen).toEqual(new Set(['walking', 'work', 'talk']));
    // Two thirds of what a player walks, whatever that is.
    expect(Math.max(...steps)).toBe(28);
  });
  it('lets a child run as fast as a player walks when it is far, and stroll the rest', () => {
    const child = { ...shepherd, child: true } as unknown as NpcContentDefinition, step = (from: WalkingPerson) => { const next = stepRounds(child, from, moment(400n, { hour: 17 }))!; return [Math.abs(next.x - from.x) + Math.abs(next.y - from.y), next.wanderDirection]; };
    expect([step(at(2, 2)), step(at(7, 6))]).toEqual([[STRIDE, 'running'], [28, 'walking']]);
  });
  it('changes nothing while they stay, so that nothing is sent', () => {
    const there = { ...at(3, 3), facing: 'left', wanderDirection: 'work' };
    expect(stepRounds(shepherd, there, moment(10n))).toBeNull();
    expect(unwatchedPlace(shepherd, there, moment(10n, { watched: () => false }))).toBeNull();
  });
  it('lets somebody look round who has heard or seen something, and turns them back when that is over', () => {
    const looks = { ...at(3, 3), facing: 'right', wanderDirection: 'work' };
    expect(stepRounds(shepherd, looks, moment(10n, { turned: true }))).toBeNull(); expect(stepRounds(shepherd, looks, moment(10n))).toMatchObject({ facing: 'left' });
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toMatch(/stepRounds\(walker, npc, \{[^\n]*turned: ctx\.db\.npc_doubt\.npcId\.find\(npc\.id\) !== null/u);
  });
  it('turns the way the stop says', () => { expect(stepRounds(shepherd, at(3, 3), moment(10n))).toMatchObject({ facing: 'left', wanderDirection: 'work' }); });
  it('waits before a wall while a player looks, and is there when nobody does', () => {
    const map = field(); for (let y = 0; y < 12; y++) map.blocked[y * 24 + 6] = 1;
    const person = at(3, 3, 7n), tick = 400n - (7n * 137n) % 400n;
    expect(personStopAt(shepherd, 7n, tick, 12)!.stop.tileX).toBe(9 * Number((tick + 959n) / 400n % 2n) + 3 * Number(1n - (tick + 959n) / 400n % 2n));
    const other = [tick, tick + 400n].find(now => personStopAt(shepherd, 7n, now, 12)!.stop.tileX === 9)!;
    expect(stepRounds(shepherd, person, moment(other, { map }))).toBeNull();
    expect(stepRounds(shepherd, person, moment(other, { map, watched: () => false }))).toMatchObject({ x: at(9, 6).x, wanderDirection: 'talk' });
  });
  it('is asleep at home at night', () => { expect(unwatchedPlace(shepherd, at(9, 6), moment(5n, { hour: 23, watched: () => false }))).toMatchObject({ x: at(2, 2).x, wanderDirection: 'sleep' }); });
  it('is put down on the ground, not on a deck, by whatever moves them at once', () => {
    const up = { ...at(9, 6), deck: true };
    expect(unwatchedPlace(shepherd, up, moment(5n, { hour: 23, watched: () => false }))).toMatchObject({ x: at(2, 2).x, deck: false });
    expect(unwatchedPlace(shepherd, at(9, 6), moment(5n, { hour: 23, watched: () => false }))).not.toHaveProperty('deck');
  });
  it('counts only players of the same place who are near', () => {
    const { x, y } = at(3, 3), sees = seenBy([{ x, y, spaceId: 0 }]);
    expect(sees(at(9, 6))).toBe(true); expect(sees(at(23, 3))).toBe(false); expect(seenBy([{ x, y, spaceId: 2 }])(at(3, 3))).toBe(false);
  });

  describe('somebody whose round names a house', () => {
    const registry = bootstrapContentRegistry(), lodger = registry.npcs.get('npc:quay_night_buyer')!, doors = houseDoors(registry), room = lodger.rounds!.find(({ act }) => act === 'sleep')!.spaceId!;
    const rooms = roomPlanCollisionForSpace(registry, room)!, quay = field(640, 640), bed = lodger.rounds!.find(({ act }) => act === 'sleep')!.stops[0]!, post = lodger.rounds!.find(({ act }) => act !== 'sleep')!.stops[0]!;
    const mapOf = (spaceId: number) => spaceId === 0 ? quay : rooms, start = (spaceId: number, tileX: number, tileY: number): WalkingPerson => ({ ...site(spaceId, tileX, tileY), id: BigInt(lodger.runtimeId), facing: 'down', moving: false, wanderDirection: 'stand' });
    const walk = (from: WalkingPerson, hour: number, watched: RoundsMoment['watched'], ticks = 1200n) => { let person = from; const seen: string[] = [];
      for (let tick = 0n; tick < ticks; tick++) { const next = stepRounds(lodger, person, { tick, hour, map: mapOf(person.spaceId), stride: STRIDE, watched, doors }); if (next === null) continue;
        if (next.spaceId === person.spaceId) expect(Math.abs(next.x - person.x) + Math.abs(next.y - person.y), `a step at ${tick}`).toBeLessThanOrEqual(STRIDE); else seen.push(`${person.spaceId}>${next.spaceId}`);
        person = { ...person, ...next }; }
      return { person, seen }; };
    it('walks from the bed through the door to the quay at 22, and back to bed at 5', () => {
      const out = walk(start(room, bed.tileX, bed.tileY), 22, () => true);
      expect(out.seen).toEqual([`${room}>0`]); expect(out.person).toMatchObject({ ...site(0, post.tileX, post.tileY), moving: false, wanderDirection: 'stand' });
      const home = walk(out.person, 5, () => true);
      expect(home.seen).toEqual([`0>${room}`]); expect(home.person).toMatchObject({ ...site(room, bed.tileX, bed.tileY), moving: false, wanderDirection: 'sleep' });
    });
    it('gets through also when somebody stands in the narrow door: people are no walls for each other', () => {
      // Whoever stands in the step door is seen by the walk and sees it, and is not on the map of what is solid.
      const guest = { spaceId: room, ...(({ x, y }) => ({ x, y }))(site(room, 22, 24)) }, sees = seenBy([guest]);
      expect(sees(start(room, bed.tileX, bed.tileY))).toBe(true);
      expect(walk(start(room, bed.tileX, bed.tileY), 22, sees).person).toMatchObject(site(0, post.tileX, post.tileY));
      expect(walk(start(0, post.tileX, post.tileY), 5, sees).person).toMatchObject(site(room, bed.tileX, bed.tileY));
    });
    it('is there at once when nobody looks, and comes out of the door when somebody waits on the quay', () => {
      const asleep = start(room, bed.tileX, bed.tileY), unseen = { tick: 0n, watched: () => false, doors };
      expect(unwatchedPlace(lodger, asleep, { ...unseen, hour: 22 })).toMatchObject({ ...site(0, post.tileX, post.tileY), wanderDirection: 'stand' });
      expect(unwatchedPlace(lodger, start(0, post.tileX, post.tileY), { ...unseen, hour: 5 })).toMatchObject({ ...site(room, bed.tileX, bed.tileY), wanderDirection: 'sleep' });
      expect(unwatchedPlace(lodger, asleep, { ...unseen, hour: 22, watched: ({ spaceId }) => spaceId === 0 })).toMatchObject(doors(room)!.exit.to);
    });
  });
});
