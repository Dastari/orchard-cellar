import { describe, expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, emptyMachine } from '@orchard/sim/automation';
import { bootstrapContentRegistry } from '@orchard/sim';
import { CAR_CARRIER, lookInside, UI_LOOK_ACTIONS, uiFreightCommand } from '@orchard/ui/game';
import { freightAction, freightFacts, freightSubject, hasFreePlace, railRefusal, type FreightCar, type FreightSurroundings } from './railway-freight.js';

const catalogue = bootstrapMachineCatalogue(), registry = bootstrapContentRegistry(), close = vi.fn(), refresh = vi.fn();
const tile = (tileX: number, tileY: number) => ({ spaceId: 1, tileX, tileY });
const machine = (id: number, kind: string, tileX: number, tileY: number, direction: 'north' | 'east' | 'south' | 'west', wood = 0) =>
  ({ ...emptyMachine({ ...tile(tileX, tileY), id, kind, direction }), input: wood ? [{ kind: 'wood', count: wood }] : [] });
const car: FreightCar = { train: 'r1', index: 1, cargo: [{ kind: 'plank', count: 40 }], chests: [], facing: 'east', at: tile(5, 5) };
const around = (more: Partial<FreightSurroundings> = {}): FreightSurroundings => ({
  machines: [machine(1, 'loader', 5, 4, 'south', 50), machine(2, 'loader', 5, 6, 'south', 9), machine(3, 'hopper', 4, 5, 'west'), machine(4, 'bin', 9, 9, 'east')],
  catalogue, ports: true, player: tile(5, 6), bag: [], look: () => undefined, inside: (chest) => lookInside(registry, chest, new Map([[7n, [{ index: 0, itemKind: 'wood', quantity: 12 }]]]), CAR_CARRIER), ...more,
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
  freightSubject({ car: () => odd, around: () => around(), revision: () => 1, send, say, close, refresh }).act('take', { itemKind: 'gravel', quantity: 3 });
  expect(send).not.toHaveBeenCalled();
  expect(say).toHaveBeenCalledWith('Unload that beside a bin or a hopper.');
  expect(railRefusal('rail_rejected')).toBe('That did not work. The car or your bag may be full.');
  // Building is refused for the distance, never for a full bag.
  for (const op of ['place', 'toggle', 'spawn', 'couple']) expect(railRefusal('rail_rejected', op)).toMatch(/^That did not work\. Stand within four tiles/);
  expect(railRefusal('something else')).toBe('something else');
});

it('asks the world to sort the car, and only from beside it while it stands', () => {
  const send = vi.fn(), two = { ...car, cargo: [{ kind: 'wood', count: 3 }, { kind: 'coal', count: 1 }] };
  const subject = (of: FreightCar, more = {}) => freightSubject({ car: () => of, around: () => around(more), revision: () => 1, send, say: vi.fn(), close, refresh });
  subject(car).act('sort'); subject({ ...two, at: null }).act('sort'); subject(two, { player: tile(9, 9) }).act('sort');
  expect(send).not.toHaveBeenCalled();
  subject(two).act('sort');
  expect(send).toHaveBeenCalledExactlyOnceWith({ op: 'sort', train: 'r1', car: 1 });
});

describe('a chest in a car', () => {
  const full = { place: 0, itemKind: 'chest', quantity: 1, contents: 7n }, empty = { place: 3, itemKind: 'chest', quantity: 1 };
  const loaded: FreightCar = { ...car, chests: [full, empty] };
  const open = (more: Partial<FreightSurroundings> = {}, of = loaded) => {
    const send = vi.fn(), closed = vi.fn(), subject = freightSubject({ car: () => of, around: () => around(more), revision: () => 1, send, say: vi.fn(), close: closed, refresh: vi.fn() });
    const { hold } = subject.read()!;
    return { send, closed, subject, press: (at: number) => subject.act('take', hold[at]) };
  };
  it('has one of the places, the last ones, and leaves less room for goods', () => {
    const { hold } = open().subject.read()!;
    expect(hold.map(stack => stack?.itemKind ?? null)).toEqual(['plank', null, null, null, null, null, 'chest', 'chest']);
    const facts = freightFacts({ ...loaded, cargo: Array.from({ length: 6 }, () => ({ kind: 'coal', count: 99 })) }, around());
    expect(uiFreightCommand('put', facts, { itemKind: 'plank', quantity: 5 })).toBeNull();
    expect(facts.beside[0]).toMatchObject({ flow: 'load', stack: null });
    expect([hasFreePlace(loaded), hasFreePlace({ ...loaded, cargo: Array.from({ length: 6 }, () => ({ kind: 'coal', count: 99 })) })]).toEqual([true, false]);
  });
  it('is looked into when it is filled, and taken off with everything in it', () => {
    const { send, closed, subject, press } = open();
    expect(subject.read()!.inside).toBeUndefined(); press(6);
    expect(subject.read()!.inside).toMatchObject({ title: 'Chest in the Car', capacity: 16, takeDisabled: false, cells: [{ itemKind: 'wood', quantity: 12 }],
      look: { note: 'Only to look at. Take the chest off the car to use it.', take: 'Take in my arms' } });
    expect(send).not.toHaveBeenCalled();
    subject.act(UI_LOOK_ACTIONS.close); expect(subject.read()!.inside).toBeUndefined();
    press(6); subject.act(UI_LOOK_ACTIONS.take);
    expect(send).toHaveBeenCalledExactlyOnceWith({ op: 'unstow', train: 'r1', car: 1, place: 0 }); expect(closed).toHaveBeenCalledOnce();
  });
  it('goes into the bag when it is empty', () => {
    const { send, subject, press } = open(); press(7);
    expect(send).toHaveBeenCalledExactlyOnceWith({ op: 'unstow', train: 'r1', car: 1, place: 3 }); expect(subject.read()!.inside).toBeUndefined();
  });
  it('is only looked at from afar, over the edge of a cliff and on the way', () => {
    const level = ({ tileY }: { tileY: number }) => (tileY <= 5 ? 3 : 0);
    for (const far of [open({ player: tile(9, 9) }), open({ level }), open({}, { ...loaded, at: null })]) {
      far.press(7); far.press(6);
      expect(far.subject.read()!.inside).toMatchObject({ takeDisabled: true });
      far.subject.act(UI_LOOK_ACTIONS.take); expect(far.send).not.toHaveBeenCalled(); expect(far.closed).not.toHaveBeenCalled();
    }
  });
  it('closes by itself when somebody else takes it away', () => {
    let now = loaded; const subject = freightSubject({ car: () => now, around: () => around(), revision: () => 1, send: vi.fn(), say: vi.fn(), close, refresh });
    subject.act('take', subject.read()!.hold[6]); expect(subject.read()!.inside).toBeDefined();
    now = { ...loaded, chests: [empty] }; expect(subject.read()!.inside).toBeUndefined();
  });
});

it('says why somebody cannot get on or off', () => {
  expect(railRefusal('rail_rejected', 'board')).toContain('stand right beside a car');
  expect(railRefusal('rail_rejected', 'disembark')).toContain('free ground beside the car');
  expect(railRefusal('rail_stale', 'disembark')).toBe('The railway changed. Try again.');
});
