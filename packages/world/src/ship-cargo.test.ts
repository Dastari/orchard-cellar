import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { ensureShipHold, pilotHold, recoverShipCargo } from './ship-cargo.js';

type Db = Parameters<typeof ensureShipHold>[0];
type Hold = NonNullable<ReturnType<Db['ship_hold']['boatId']['find']>>;
const owner = Identity.fromString('a'.repeat(64));
const visitor = Identity.fromString('b'.repeat(64));
const boat = { id: 100n, health: 10, rider: owner };

function fixture(kind = 'boat') {
  const rows = new Map<bigint, Hold>();
  let next = 0n;
  const overflow = vi.fn();
  const retry = vi.fn();
  const db = {
    ship_hold: {
      boatId: { find: (id: bigint) => [...rows.values()].find(row => row.boatId === id) ?? null },
      insert: (row: Hold) => rows.set(++next, { ...row, id: next }),
      id: { delete: (id: bigint) => rows.delete(id), update: (row: Hold) => rows.set(row.id, row) },
    },
    inventory_overflow: { insert: overflow },
    inventory_overflow_retry: { identity: { find: () => ({}), delete: retry } },
  } as unknown as Db;
  ensureShipHold(db, boat.id, kind, owner);
  return { db, overflow, retry };
}

it('requires both current piloting and ownership, including after a different rider boards', () => {
  const { db } = fixture();
  const hold = pilotHold(db, owner, boat)!;
  expect(hold.capacity).toBe(8);
  ensureShipHold(db, boat.id, 'boat', visitor);
  expect(pilotHold(db, visitor, { ...boat, rider: visitor })).toBeNull();
  expect(pilotHold(db, owner, { ...boat, rider: visitor })).toBeNull();
  expect(pilotHold(db, owner, { ...boat, rider: undefined })).toBeNull();
  expect(pilotHold(db, owner, { ...boat, health: 0 })).toBeNull();
  expect(pilotHold(db, owner, null)).toBeNull();
  expect(pilotHold(db, owner, boat)).toEqual(hold);
});

it('recovers each stack once for its owner and never reuses the address of a lost hold', () => {
  const { db, overflow, retry } = fixture();
  const hold = pilotHold(db, owner, boat)!;
  const tool = { itemKind: 'axe', quantity: 1, durability: 14, lit: false };
  const fruit = { itemKind: 'apple', quantity: 8, durability: 0, lit: false };
  hold.cells.push({ index: 2, ...tool }, { index: 7, ...fruit });
  recoverShipCargo(db, boat.id);
  recoverShipCargo(db, boat.id);
  expect(overflow.mock.calls).toEqual([[{ id: 0n, identity: owner, ...tool }], [{ id: 0n, identity: owner, ...fruit }]]);
  expect(retry).toHaveBeenCalledExactlyOnceWith(owner);
  expect(pilotHold(db, owner, boat)).toBeNull();
  ensureShipHold(db, boat.id, 'orchard_sloop', visitor);
  const replacement = pilotHold(db, visitor, { ...boat, rider: visitor })!;
  expect(replacement.id).not.toBe(hold.id);
  expect(replacement.cells).toEqual([]);
  expect(replacement.capacity).toBe(16);
  expect(pilotHold(db, owner, boat)).toBeNull();
});

it('keeps the sixteenth sloop cell across reboarding and recovers it once on sinking', () => {
  const { db, overflow } = fixture('orchard_sloop');
  const hold = pilotHold(db, owner, boat)!;
  const stack = { itemKind: 'apple', quantity: 12, durability: 0, lit: false };
  hold.cells.push({ index: 15, ...stack });
  ensureShipHold(db, boat.id, 'orchard_sloop', visitor);
  expect(pilotHold(db, visitor, { ...boat, rider: visitor })).toBeNull();
  ensureShipHold(db, boat.id, 'orchard_sloop', owner);
  expect(pilotHold(db, owner, boat)).toMatchObject({ id: hold.id, capacity: 16, cells: [{ index: 15, ...stack }] });
  recoverShipCargo(db, boat.id);
  recoverShipCargo(db, boat.id);
  expect(overflow).toHaveBeenCalledExactlyOnceWith({ id: 0n, identity: owner, ...stack });
});

it.each([[0, 16], [1, 18], [3, 22]])('Stowage rank %i gives a sloop %i slots, and only its owner', (rank, slots) => {
  const { db } = fixture('orchard_sloop');
  ensureShipHold(db, boat.id, 'orchard_sloop', visitor, 3);
  expect(pilotHold(db, owner, boat)!.capacity).toBe(16);
  ensureShipHold(db, boat.id, 'orchard_sloop', owner, rank);
  expect(pilotHold(db, owner, boat)!.capacity).toBe(slots);
});

it('loses no cargo when the skill is unlearned: filled slots stay until they are emptied', () => {
  const { db } = fixture();
  ensureShipHold(db, boat.id, 'boat', owner, 3);
  const hold = pilotHold(db, owner, boat)!;
  const apples = { index: 11, itemKind: 'apple', quantity: 3, durability: 0, lit: false };
  db.ship_hold.id.update({ ...hold, cells: [apples] });
  ensureShipHold(db, boat.id, 'boat', owner);
  expect(pilotHold(db, owner, boat)).toMatchObject({ capacity: 12, cells: [apples] });
  db.ship_hold.id.update({ ...pilotHold(db, owner, boat)!, cells: [] });
  ensureShipHold(db, boat.id, 'boat', owner);
  expect(pilotHold(db, owner, boat)!.capacity).toBe(8);
});
