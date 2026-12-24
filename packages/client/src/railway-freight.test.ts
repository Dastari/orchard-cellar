import { expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, emptyMachine } from '@orchard/sim/automation';
import { uiFreightCommand } from '@orchard/ui/game';
import { freightAction, freightFacts, freightSubject, railRefusal, type FreightCar, type FreightSurroundings } from './railway-freight.js';

const catalogue = bootstrapMachineCatalogue();
const tile = (tileX: number, tileY: number) => ({ spaceId: 1, tileX, tileY });
const machine = (id: number, kind: string, tileX: number, tileY: number, direction: 'north' | 'east' | 'south' | 'west', wood = 0) =>
  ({ ...emptyMachine({ ...tile(tileX, tileY), id, kind, direction }), input: wood ? [{ kind: 'wood', count: wood }] : [] });
const car: FreightCar = { train: 'r1', index: 1, cargo: [{ kind: 'plank', count: 40 }], facing: 'east', at: tile(5, 5) };
const around = (more: Partial<FreightSurroundings> = {}): FreightSurroundings => ({
  machines: [machine(1, 'loader', 5, 4, 'south', 50), machine(2, 'loader', 5, 6, 'south', 9), machine(3, 'hopper', 4, 5, 'west'), machine(4, 'bin', 9, 9, 'east')],
  catalogue, ports: true, player: tile(5, 6), bag: [], look: () => undefined, ...more,
});

it('finds the loader that faces the car and the hopper that turns its back to it', () => {
  const { beside, near, standing } = freightFacts(car, around());
  expect(beside).toEqual([
    { id: 1, name: 'Loader', flow: 'load', stack: { itemKind: 'wood', quantity: 32 } },
    { id: 3, name: 'Hopper', flow: 'unload', stack: { itemKind: 'plank', quantity: 32 } },
  ]);
  expect([near, standing]).toEqual([true, true]);
  expect(freightFacts(car, around({ ports: false })).beside).toEqual([]);
  expect(freightFacts(car, around({ player: tile(6, 6) })).near).toBe(false);
  expect(freightFacts({ ...car, at: null }, around())).toMatchObject({ standing: false, near: false, beside: [] });
});

it('sends what the world asks for: a port with its side, or goods from the hand', () => {
  const facts = freightFacts(car, around());
  expect(freightAction(car, uiFreightCommand('port:1', facts)!, around(), 7)).toEqual({
    op: 'workshop', train: 'r1', car: 1, flow: 'load', port: { ...tile(5, 4), direction: 'south' }, stack: { kind: 'wood', count: 32 }, workshopRevision: 7 });
  expect(freightAction(car, uiFreightCommand('put', facts, { itemKind: 'coal', quantity: 5 })!, around(), 7)).toEqual({ op: 'load', train: 'r1', car: 1, item: 'coal', count: 5 });
});

it('says why goods that no hand may take stay in the car', () => {
  const send = vi.fn(), say = vi.fn(), odd = { ...car, cargo: [{ kind: 'gravel', count: 3 }] };
  freightSubject({ car: () => odd, around: () => around(), revision: () => 1, send, say }).act('take', { itemKind: 'gravel', quantity: 3 });
  expect(send).not.toHaveBeenCalled();
  expect(say).toHaveBeenCalledWith('Unload that beside a bin or a hopper.');
  expect(railRefusal('rail_rejected')).toBe('That did not work. The car or your bag may be full.');
  expect(railRefusal('something else')).toBe('something else');
});

it('asks the world to sort the car, and only from beside it while it stands', () => {
  const send = vi.fn(), two = { ...car, cargo: [{ kind: 'wood', count: 3 }, { kind: 'coal', count: 1 }] };
  const subject = (of: FreightCar, more = {}) => freightSubject({ car: () => of, around: () => around(more), revision: () => 1, send, say: vi.fn() });
  subject(car).act('sort'); subject({ ...two, at: null }).act('sort'); subject(two, { player: tile(9, 9) }).act('sort');
  expect(send).not.toHaveBeenCalled();
  subject(two).act('sort');
  expect(send).toHaveBeenCalledExactlyOnceWith({ op: 'sort', train: 'r1', car: 1 });
});
