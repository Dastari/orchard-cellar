import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { holdTables, memoryTable } from './memory-table.fixture.js';
import { moveManifest } from './player-freight.js';
import { boatToTakeUp, hasBoatAboard, mayBoard, stowBoatCargo, waitsForCrew } from './ship-boat.js';
import { ensureShipHold } from './ship-cargo.js';
import { readHoldCells, writeHold, openHold } from './filled-containers.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
const [crew, owner, stranger] = ['a', 'b', 'c'].map(letter => Identity.fromString(letter.repeat(64))) as [Identity, Identity, Identity];
const SHIP = 100n, BOAT = 101n, OTHER = 102n;
type Db = Parameters<typeof stowBoatCargo>[0] & Parameters<typeof boatToTakeUp>[0];
function sea() {
  const db = { ...holdTables(), ship_boat: memoryTable('boatId', {}, ['shipId']), world_npc: memoryTable('id'), inventory_overflow: memoryTable('id'), inventory_overflow_retry: memoryTable('identity') } as unknown as Db;
  ensureShipHold(db, SHIP, 'orchard_sloop', owner); ensureShipHold(db, BOAT, 'boat', crew);
  return db;
}
const out = (db: Db) => db.ship_boat.insert({ boatId: BOAT, shipId: SHIP, crew });
const apples = (index: number, quantity: number) => ({ index, itemKind: 'apple', quantity, durability: 0, lit: false });

it('keeps the ship and its boat for the people who are ashore', () => {
  const db = sea(); for (const who of [crew, owner, stranger]) expect(mayBoard(db, SHIP, who)).toBe(true);
  expect(hasBoatAboard(db, SHIP)).toBe(true);
  out(db); for (const id of [SHIP, BOAT]) expect([crew, owner, stranger].map(who => mayBoard(db, id, who))).toEqual([true, true, false]);
  expect(hasBoatAboard(db, SHIP)).toBe(false);
  expect(mayBoard(db, OTHER, stranger)).toBe(true);
  // An empty one cannot be sunk; one with somebody in it can.
  expect([{ id: SHIP, rider: undefined }, { id: BOAT, rider: undefined }, { id: BOAT, rider: crew }, { id: OTHER, rider: undefined }].map(boat => waitsForCrew(db, boat))).toEqual([true, true, false, false]);
});
it('takes the boat up again, unless somebody else sits in it', () => {
  const db = sea(), boat = (rider?: Identity) => ({ id: BOAT, rider }) as never; expect(boatToTakeUp(db, SHIP, crew)).toBeNull();
  out(db); expect(boatToTakeUp(db, SHIP, crew), 'a boat that is gone').toBe(BOAT);
  db.world_npc.insert(boat()); expect(boatToTakeUp(db, SHIP, crew)).toBe(BOAT);
  db.world_npc.id.update(boat(crew)); expect(boatToTakeUp(db, SHIP, crew)).toBe(BOAT); expect(boatToTakeUp(db, SHIP, owner)).toBe('out');
});
it('stows what lay in the boat, and loses nothing when the ship is full', () => {
  const db = sea(), hold = (id: bigint) => db.ship_hold.boatId.find(id)!, cells = (id: bigint) => readHoldCells(db, hold(id)).map(({ index, quantity }) => [index, quantity]);
  writeHold(db, openHold(db, hold(BOAT)), [apples(0, 3), apples(5, 4)]); stowBoatCargo(db, BOAT, SHIP); expect(cells(BOAT), 'not into the hold of somebody else').toEqual([[0, 3], [5, 4]]);
  db.ship_hold.id.update({ ...hold(SHIP), owner: crew }); writeHold(db, openHold(db, hold(SHIP)), Array.from({ length: 15 }, (_, i) => apples(i === 0 ? 15 : i, 1)));
  stowBoatCargo(db, BOAT, SHIP); expect(cells(SHIP).filter(([, quantity]) => quantity !== 1)).toEqual([[0, 3]]); expect(cells(SHIP)).toHaveLength(16); expect(cells(BOAT)).toEqual([[5, 4]]);
});
it('carries a shipment on in the ship when all of it came over', () => {
  const freight = (db: Db) => db as unknown as Parameters<typeof moveManifest>[0], lot = { kind: 'commercial_shipment', lotId: 'shipment/1', ownerId: crew.toHexString(), status: 'aboard_ship', itemKind: 'apple', quantity: 2, boatId: String(BOAT), holdId: '9' };
  for (const [taken, boatId] of [[2, SHIP], [1, BOAT]] as const) {
    const db = Object.assign(sea(), { freight_lot: memoryTable('id') }), hold = db.ship_hold.boatId.find(SHIP)!; db.ship_hold.id.update({ ...hold, owner: crew });
    db.freight_lot.insert({ id: 'manifest/' + crew.toHexString(), ledger: JSON.stringify({ lotId: lot.lotId, collected: false }) }); db.freight_lot.insert({ id: lot.lotId, ledger: JSON.stringify(lot) });
    moveManifest(freight(db), BOAT, SHIP, [apples(0, taken)]);
    expect(JSON.parse(String(db.freight_lot.id.find(lot.lotId)!['ledger']))).toEqual({ ...lot, boatId: String(boatId), holdId: boatId === SHIP ? String(hold.id) : '9' });
  }
});
