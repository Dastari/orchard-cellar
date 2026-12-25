import { cartHoldNumber, type FrameContentDefinition, type ShipCargo } from '@orchard/sim';
import { expect, it } from 'vitest';
import { shipInventoryFrame } from './ship-cargo.js';

const source = { title: 'Inventory', panes: [] } as unknown as FrameContentDefinition;
const hold = (boatId: bigint): ShipCargo => ({ id: boatId, boatId, capacity: 12, cells: [] });
const words = (boatId: bigint): readonly unknown[] => { const { title, panes } = shipInventoryFrame()(source, hold(boatId)); return [title, ...panes.map(pane => (pane as { label?: string }).label)]; };

it('calls the load of a cart a load, and only that of a ship a cargo hold', () => {
  expect(words(7n)).toEqual(['Ship inventory', 'Cargo hold']);
  expect(words(cartHoldNumber(7n))).toEqual(['Cart', 'Load']);
});
