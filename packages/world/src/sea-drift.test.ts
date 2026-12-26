import { bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { drawnRecipe } from '@orchard/sim/drawings';
import { DIVE_TICKS, GOODS_LAST, WRECK_DIVES } from '@orchard/sim/sea-drift';
import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { holdTables, memoryTable } from './memory-table.fixture.js';
import { sailPastDrift } from './sea-drift.js';
import { ensureShipHold, pilotHold } from './ship-cargo.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
type Db = Parameters<typeof ensureShipHold>[0] & Parameters<typeof sailPastDrift>[0];
const owner = Identity.fromString('a'.repeat(64)), registry = bootstrapContentRegistry(), boat = { id: 100n, kind: 'orchard_sloop', health: 10, rider: owner };
const water: CollisionMap = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) }, land: CollisionMap = { ...water, blocked: new Uint8Array(832 * 832).fill(1) };
const at = (x: number, y: number) => ({ x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED });
function sail() {
  const drift = memoryTable('id', { by_space: row => row['spaceId'] });
  const db = { ...holdTables(), chance_key: { id: { find: () => null } }, ship_outfit: memoryTable('boatId'), sea_drift: Object.assign(drift, { count: () => BigInt(drift.all().length) }), inventory_overflow: { insert: vi.fn() }, inventory_overflow_retry: { identity: { find: () => ({}), delete: vi.fn() } } } as unknown as Db;
  ensureShipHold(db, boat.id, boat.kind, owner);
  const step = (place: ReturnType<typeof at>, tick: bigint, speed = 100, from = place, map = water) => sailPastDrift(db, registry, boat, 24, { ...place, heading: 0, speed }, { spaceId: 0, ...from }, map, { weather: 'clear', calendarTick: 0n, tick });
  const put = (kind: string, place = at(400, 600), left = 1) => db.sea_drift.insert({ id: 0n, spaceId: 0, chunkX: 0, chunkY: 0, ...place, kind, left, sinksAtTick: 10_000n, diveTick: 0n });
  const cells = () => pilotHold(db, owner, boat)!.cells;
  return { db, step, put, cells, rows: () => drift.all() };
}

it('hauls goods aboard once, into the hold, and shows it from outside', () => {
  const { db, step, put, cells, rows } = sail(); put('chest');
  step(at(400, 604), 1n); expect(rows()).toHaveLength(1); expect(cells()).toEqual([]);
  step(at(400, 601), 2n); expect(rows()).toHaveLength(0); expect(cells().length).toBeGreaterThan(0); expect(db.ship_outfit.boatId.find(100n)?.load).toBe(1);
  const before = cells(); step(at(400, 601), 3n); expect(cells()).toEqual(before);
});
it('leaves goods in the water when nothing fits', () => {
  const { db, step, put, rows } = sail(); put('crate');
  db.ship_hold.id.update({ ...db.ship_hold.boatId.find(100n)!, cells: Array.from({ length: 16 }, (_, index) => ({ index, itemKind: 'daybreak_book', quantity: 1, durability: 0, lit: false })) });
  step(at(400, 600), 1n); expect(rows()).toHaveLength(1);
});
it('keeps on a drawing what it teaches, and never lays two different ones together', () => {
  const { db, step, put, cells } = sail(), sheets = () => cells().filter(({ itemKind }) => itemKind.startsWith('drawing_'));
  for (let tick = 1n; tick < 1_500n; tick += 1n) {
    put('chest'); step(at(400, 600), tick);
    // Only the drawings stay aboard, so that there is always room.
    db.ship_hold.id.update({ ...db.ship_hold.boatId.find(100n)!, cells: sheets() });
  }
  expect(sheets().length).toBeGreaterThan(2);
  for (const { itemKind, label } of sheets()) expect(drawnRecipe(registry, itemKind, label), label).not.toBeNull();
  expect(new Set(sheets().map(({ label }) => label)).size).toBe(sheets().length);
});
it('works a wreck only from a ship that lies still, dive by dive, until it is empty', () => {
  const { step, put, cells, rows } = sail(); put('wreck', at(400, 600), WRECK_DIVES);
  for (let tick = 1n; tick < DIVE_TICKS * 3n; tick += 1n) step(at(403, 600), tick, 40);
  expect(cells()).toEqual([]);
  let dives = 0;
  for (let tick = 1_000n; tick < 1_000n + DIVE_TICKS * 6n && rows().length > 0; tick += 1n) { const left = rows()[0]!['left']; step(at(403, 600), tick, 0); if (rows()[0]?.['left'] !== left) dives += 1; }
  expect(dives).toBe(WRECK_DIVES); expect(rows()).toHaveLength(0); expect(cells().length).toBeGreaterThan(1);
});
it('puts something ahead now and then on new water, never on land, and what nobody takes sinks', () => {
  const run = (map: CollisionMap) => { const one = sail(); for (let tick = 0; tick < 600; tick += 1) one.step(at(400, 700 - tick % 60 * 8), BigInt(tick), 100, at(400, 708 - tick % 60 * 8), map); return one; };
  const open = run(water); expect(open.rows().length).toBeGreaterThan(1); expect(open.rows().length).toBeLessThanOrEqual(24); expect(run(land).rows()).toHaveLength(0);
  open.step(at(10, 10), 600n + GOODS_LAST * 20n); expect(open.rows()).toHaveLength(0);
});
