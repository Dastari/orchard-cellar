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

it('gives nothing over the edge of a cliff, and says so', () => {
  // The car stands on a hill, the loader north of it too. The hopper and the player are on low ground.
  const level = ({ tileX, tileY }: { tileX: number; tileY: number }) => (tileX >= 5 && tileY <= 5 ? 3 : 0), facts = freightFacts(car, around({ level }));
  expect(facts).toMatchObject({ standing: true, near: false, across: true });
  expect(facts.beside).toEqual([
    { id: 1, name: 'Loader', flow: 'load', stack: { itemKind: 'wood', quantity: 32 } },
    { id: 3, name: 'Hopper', flow: 'unload', stack: null, across: true },
  ]);
  for (const action of ['take', 'put', 'port:3']) expect(uiFreightCommand(action, facts, { itemKind: 'plank', quantity: 5 }), action).toBeNull();
  const top = freightFacts(car, around({ level: () => 3 }));
  expect([top.near, top.across, top.beside]).toEqual([true, undefined, freightFacts(car, around()).beside]);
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
it('says why somebody cannot get on or off', () => {
  expect(railRefusal('rail_rejected', 'board')).toContain('stand right beside a car');
  expect(railRefusal('rail_rejected', 'disembark')).toContain('free ground beside the car');
  expect(railRefusal('rail_stale', 'disembark')).toBe('The railway changed. Try again.');
});
