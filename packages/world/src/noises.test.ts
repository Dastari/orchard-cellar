vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { noiseReach } from '@orchard/sim';
import { memoryTable, textOf } from './memory-table.fixture.js';
import { makeNoise, noisesNow } from './noises.js';

const person = (name: string) => ({ toHexString: () => name }) as never;
const hazel = person('hazel'), rowan = person('rowan'), door = { spaceId: 0, x: 512, y: 768 };
function list() {
  const table = memoryTable('id', { by_maker: row => textOf(row['maker']) });
  return { table, db: { world_noise: table } as never };
}

describe('the list of noises', () => {
  it('holds a place, a reach and a moment, and lets go of them after a quarter of a second', () => {
    const { table, db } = list();
    makeNoise(db, hazel, door, 'door', 100n);
    expect(table.all()).toEqual([{ id: 1n, maker: hazel, ...door, reach: noiseReach('door'), madeTick: 100n, wildLock: false, lure: 0, fromX: door.x, fromY: door.y }]);
    expect(noisesNow(db, 100n)).toEqual([]); // The one who looks in this tick has had their turn.
    for (let tick = 101n; tick <= 105n; tick += 1n) expect(noisesNow(db, tick), String(tick)).toHaveLength(1);
    expect(noisesNow(db, 106n)).toEqual([]); expect(table.all()).toEqual([]);
  });
  it('is not filled by somebody who opens and shuts one door all the time', () => {
    const { table, db } = list();
    for (let tick = 100n; tick < 103n; tick += 1n) makeNoise(db, hazel, door, 'door', tick);
    makeNoise(db, hazel, door, 'rope', 103n); makeNoise(db, rowan, door, 'door', 103n); makeNoise(db, hazel, { ...door, spaceId: 4 }, 'door', 103n);
    expect(table.all().map(({ reach, madeTick }) => [reach, madeTick])).toEqual([[noiseReach('door'), 103n], [noiseReach('door'), 103n], [noiseReach('door'), 103n]]);
  });
});
